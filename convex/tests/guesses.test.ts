import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { rateLimits } from "../lib/rateLimits";
import { MAX_WORD_LENGTH } from "../turns";
import { findCachedDistance } from "../wordOracle";
import {
  asUser,
  fakeWordOracle,
  seedUser,
  setupTest,
} from "../testHelpers.test";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function startedGame(t: ReturnType<typeof setupTest>) {
  const host = await seedUser(t, { name: "Host" });
  const other = await seedUser(t, { name: "Other" });
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId,
    contextoGameId: 1336,
  });
  return { host, other, roomId, gameId };
}

test("submit: unknown words reach Contexto once per puzzle", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({ guesses: { 1336: {} } });
  const { host, other, gameId } = await startedGame(t);
  for (const userId of [host, other]) {
    await expect(
      asUser(t, userId).action(api.guesses.submit, { gameId, word: "zzz" }),
    ).resolves.toEqual({
      message: "I'm sorry, I don't know this word",
      won: false,
      unlockedAchievementIds: [],
    });
  }
  const cached = await t.run(async (ctx) =>
    ctx.db.query("wordDistances").collect(),
  );
  expect(cached).toEqual([]);
  expect(oracle.distance).toHaveBeenCalledTimes(1);
});

test("submit: rejects overlong words without asking Contexto", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({ guesses: { 1336: {} } });
  const { host, gameId } = await startedGame(t);
  await expect(
    asUser(t, host).action(api.guesses.submit, {
      gameId,
      word: "a".repeat(MAX_WORD_LENGTH + 1),
    }),
  ).rejects.toMatchObject({ data: { code: "wordTooLong" } });
  expect(oracle.distance).not.toHaveBeenCalled();
});

test("submit: rate limits each player's guesses", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({ guesses: { 1336: {} } });
  const { host, other, gameId } = await startedGame(t);
  for (let i = 0; i < rateLimits.guess.capacity; i++) {
    await asUser(t, host).action(api.guesses.submit, {
      gameId,
      word: `word${i}`,
    });
  }
  await expect(
    asUser(t, host).action(api.guesses.submit, { gameId, word: "another" }),
  ).rejects.toMatchObject({ data: { code: "rateLimited" } });
  expect(oracle.distance).toHaveBeenCalledTimes(rateLimits.guess.capacity);
  await expect(
    asUser(t, other).action(api.guesses.submit, { gameId, word: "another" }),
  ).resolves.toMatchObject({ won: false });
});

test("submit: updates roomActivity", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { hello: 42591 } } });
  const { host, roomId, gameId } = await startedGame(t);
  const before = await t.run(async (ctx) =>
    ctx.db
      .query("roomActivity")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .unique(),
  );
  vi.setSystemTime(new Date("2026-01-01T00:00:01.000Z"));
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "hello" });
  const after = await t.run(async (ctx) =>
    ctx.db
      .query("roomActivity")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .unique(),
  );
  expect(after).not.toBeNull();
  expect(after!.lastActivityAt).toBeGreaterThan(before!.lastActivityAt);
});

test("submit: success returns distance and writes guess + cache", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { hello: 42591 } } });
  const { host, gameId } = await startedGame(t);
  const res = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "hello",
  });
  expect(res).toEqual({
    lemma: "hello",
    distance: 42591,
    won: false,
    unlockedAchievementIds: ["youll_get_there"],
  });
  const rows = await t.run(async (ctx) =>
    ctx.db
      .query("gameGuesses")
      .withIndex("by_game_created", (q) => q.eq("gameId", gameId))
      .collect(),
  );
  expect(rows.map((r) => r.lemma)).toEqual(["hello"]);
  const cache = await t.run(async (ctx) =>
    ctx.db
      .query("wordDistances")
      .withIndex("by_game_lemma", (q) =>
        q.eq("contextoGameId", 1336).eq("lemma", "hello"),
      )
      .unique(),
  );
  expect(cache?.distance).toBe(42591);
});

test("submit: anonymous room member can guess", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { guestword: 1234 } } });
  const host = await seedUser(t, { name: "Host" });
  const guest = await seedUser(t, {
    name: "Guest",
    isAnonymous: true,
  });
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, guest).mutation(api.rooms.join, { code });
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId,
    contextoGameId: 1336,
  });

  const res = await asUser(t, guest).action(api.guesses.submit, {
    gameId,
    word: "guestword",
  });

  expect(res).toMatchObject({ lemma: "guestword", distance: 1234 });
  const rows = await t.run(async (ctx) =>
    ctx.db
      .query("gameGuesses")
      .withIndex("by_game_created", (q) => q.eq("gameId", gameId))
      .collect(),
  );
  expect(rows.map((r) => r.userId)).toEqual([guest]);
});

test("guest account prompt is due after every third completed game", async () => {
  const t = setupTest();
  const guest = await seedUser(t, { isAnonymous: true });
  const { roomId } = await asUser(t, guest).mutation(api.rooms.create, {});
  fakeWordOracle({
    guesses: Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [i + 1, { winner: 0 }]),
    ),
  });

  for (let contextoGameId = 1; contextoGameId <= 3; contextoGameId++) {
    const { gameId } = await asUser(t, guest).mutation(api.games.start, {
      roomId,
      contextoGameId,
    });
    await asUser(t, guest).action(api.guesses.submit, {
      gameId,
      word: "winner",
    });
  }

  await expect(
    asUser(t, guest).query(api.users.getGuestAccountPrompt, {}),
  ).resolves.toMatchObject({ completedGames: 3, messageIndex: 0 });
  await asUser(t, guest).mutation(api.users.dismissGuestAccountPrompt, {});
  await expect(
    asUser(t, guest).query(api.users.getGuestAccountPrompt, {}),
  ).resolves.toBeNull();

  for (let contextoGameId = 4; contextoGameId <= 6; contextoGameId++) {
    const { gameId } = await asUser(t, guest).mutation(api.games.start, {
      roomId,
      contextoGameId,
    });
    await asUser(t, guest).action(api.guesses.submit, {
      gameId,
      word: "winner",
    });
  }
  await expect(
    asUser(t, guest).query(api.users.getGuestAccountPrompt, {}),
  ).resolves.toMatchObject({ completedGames: 6, messageIndex: 1 });
});

test("submit: duplicate lemma in same game returns already guessed result", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { hello: 42591 } } });
  const { host, other, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "hello" });
  const res = await asUser(t, other).action(api.guesses.submit, {
    gameId,
    word: "hello",
  });
  expect(res).toEqual({
    lemma: "hello",
    distance: 42591,
    won: false,
    alreadyGuessed: true,
    message: "The word was already guessed.",
    unlockedAchievementIds: [],
  });
});

test("submit: second player hits cache, no second fetch call", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({ guesses: { 1336: { hello: 42591 } } });
  const { host, other, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "hello" });
  expect(oracle.distance).toHaveBeenCalledTimes(1);
  // dedup returns without asking the oracle because the distance is cached.
  const res = await asUser(t, other).action(api.guesses.submit, {
    gameId,
    word: "hello",
  });
  expect(res.alreadyGuessed).toBe(true);
  expect(oracle.distance).toHaveBeenCalledTimes(1);
});

test("submit: distance 0 ends game with winner", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { persimmon: 0 } } });
  const { host, gameId } = await startedGame(t);
  const res = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "persimmon",
  });
  expect(res.won).toBe(true);
  const game = await t.run(async (ctx) => ctx.db.get("games", gameId));
  expect(game?.status).toBe("won");
  expect(game?.winnerUserId).toBe(host);
  expect(game?.answerLemma).toBe("persimmon");
  expect(game?.endedAt).toBeTypeOf("number");
});

test("submit: rejected on ended game", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { persimmon: 0, apple: 5 } },
  });
  const { host, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "persimmon",
  });
  await expect(
    asUser(t, host).action(api.guesses.submit, { gameId, word: "apple" }),
  ).rejects.toMatchObject({ data: { code: "gameEnded" } });
});

test("listForGame returns empty for ex-member after leaving room", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { hello: 42591 } } });
  const { host, other, roomId, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "hello" });
  await asUser(t, other).mutation(api.rooms.leave, { roomId });
  const res = await asUser(t, other).query(api.guesses.listForGame, {
    gameId,
  });
  expect(res).toEqual({ sorted: [], latest: null, players: {} });
});

test("findByLemma returns null for ex-member after leaving room", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { hello: 42591 } } });
  const { host, other, roomId, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "hello" });
  await asUser(t, other).mutation(api.rooms.leave, { roomId });
  const res = await asUser(t, other).query(api.guesses.findByLemma, {
    gameId,
    lemma: "hello",
  });
  expect(res).toBeNull();
});

test("findByLemma returns a guess beyond the 500 closest", async () => {
  const t = setupTest();
  const { host, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    for (let distance = 0; distance <= 500; distance++) {
      await ctx.db.insert("gameGuesses", {
        gameId,
        userId: host,
        lemma: distance === 500 ? "distant" : `word${distance}`,
        distance,
        source: "guess",
        createdAt: distance,
      });
    }
  });

  const u = asUser(t, host);
  const { sorted } = await u.query(api.guesses.listForGame, { gameId });
  expect(sorted).toHaveLength(500);
  expect(sorted.some((g) => g.lemma === "distant")).toBe(false);
  const found = await u.query(api.guesses.findByLemma, {
    gameId,
    lemma: "distant",
  });
  expect(found).toMatchObject({
    lemma: "distant",
    distance: 500,
    player: { name: expect.any(String) },
  });
  expect(
    await u.query(api.guesses.findByLemma, { gameId, lemma: "missing" }),
  ).toBeNull();
});

test("listForGame returns the newest guess as latest beyond the 500 closest", async () => {
  const t = setupTest();
  const { host, other, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    for (let distance = 0; distance <= 500; distance++) {
      await ctx.db.insert("gameGuesses", {
        gameId,
        userId: distance === 500 ? other : host,
        lemma: distance === 500 ? "newest" : `word${distance}`,
        distance,
        source: "guess",
        createdAt: distance,
      });
    }
  });

  const { sorted, latest, players } = await asUser(t, host).query(
    api.guesses.listForGame,
    { gameId },
  );
  expect(sorted.some((g) => g.lemma === "newest")).toBe(false);
  expect(latest).toMatchObject({ lemma: "newest", distance: 500 });
  expect(players[other].name).toBe("Other");
});

test("listForGame keeps the closest guesses however early they landed", async () => {
  const t = setupTest();
  const { host, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    for (let i = 0; i <= 2000; i++) {
      await ctx.db.insert("gameGuesses", {
        gameId,
        userId: host,
        lemma: i === 0 ? "early" : `word${i}`,
        distance: i === 0 ? 1 : 1000 + i,
        source: "guess",
        createdAt: i,
      });
    }
  });
  const { sorted, latest } = await asUser(t, host).query(
    api.guesses.listForGame,
    { gameId },
  );
  expect(sorted).toHaveLength(500);
  expect(sorted[0].lemma).toBe("early");
  expect(latest?.lemma).toBe("word2000");
});

test("listForGame returns sorted asc + latest", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { hello: 42591, apple: 100, peach: 10 } },
  });
  const { host, gameId } = await startedGame(t);
  const u = asUser(t, host);
  await u.action(api.guesses.submit, { gameId, word: "hello" });
  await u.action(api.guesses.submit, { gameId, word: "apple" });
  await u.action(api.guesses.submit, { gameId, word: "peach" });
  const { sorted, latest } = await u.query(api.guesses.listForGame, {
    gameId,
  });
  expect(sorted.map((g) => g.lemma)).toEqual(["peach", "apple", "hello"]);
  expect(latest?.lemma).toBe("peach");
});

test("guesses in the same millisecond still have an order", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { hello: 42591, apple: 100 } } });
  const { host, gameId } = await startedGame(t);
  const u = asUser(t, host);
  await u.action(api.guesses.submit, { gameId, word: "hello" });
  await u.action(api.guesses.submit, { gameId, word: "apple" });

  const { sorted, latest } = await u.query(api.guesses.listForGame, { gameId });
  expect(new Set(sorted.map((g) => g.createdAt)).size).toBe(2);
  expect(latest?.lemma).toBe("apple");
});

test("submit: canonicalized input is cached, no second fetch call", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({
    guesses: { 1336: { dog: 321 } },
    canonical: { 1336: { dogs: "dog" } },
  });
  const { host, other, gameId } = await startedGame(t);
  const first = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "Dogs",
  });
  expect(first).toMatchObject({ lemma: "dog", distance: 321, won: false });
  expect(first.alreadyGuessed).toBeUndefined();
  expect(oracle.distance).toHaveBeenCalledTimes(1);

  // Both the word as typed and its lemma are cached.
  for (const [user, word] of [
    [host, "Dogs"],
    [other, "dog"],
  ] as const) {
    const res = await asUser(t, user).action(api.guesses.submit, {
      gameId,
      word,
    });
    expect(res).toEqual({
      lemma: "dog",
      distance: 321,
      won: false,
      alreadyGuessed: true,
      message: "The word was already guessed.",
      unlockedAchievementIds: [],
    });
  }
  expect(oracle.distance).toHaveBeenCalledTimes(1);

  const rows = await t.run(async (ctx) =>
    ctx.db
      .query("gameGuesses")
      .withIndex("by_game_created", (q) => q.eq("gameId", gameId))
      .collect(),
  );
  expect(rows.map((r) => r.lemma)).toEqual(["dog"]);
});

test("submit: canonicalized input after canonical already guessed is cached", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({
    guesses: { 1336: { dog: 321 } },
    canonical: { 1336: { dogs: "dog" } },
  });
  const { host, other, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "dog" });
  const first = await asUser(t, other).action(api.guesses.submit, {
    gameId,
    word: "dogs",
  });
  expect(first).toMatchObject({ lemma: "dog", alreadyGuessed: true });
  expect(oracle.distance).toHaveBeenCalledTimes(2);
  const second = await asUser(t, other).action(api.guesses.submit, {
    gameId,
    word: "dogs",
  });
  expect(second).toMatchObject({ lemma: "dog", alreadyGuessed: true });
  expect(oracle.distance).toHaveBeenCalledTimes(2);
});

// A hint can cache the distance of a word that was unknown when it was guessed.
test("submit: a cached distance wins over an unknown-word entry", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({});
  const { host, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    await ctx.db.insert("unknownWords", {
      contextoGameId: 1336,
      word: "apple",
      error: "I'm sorry, I don't know this word",
    });
    await ctx.db.insert("wordDistances", {
      contextoGameId: 1336,
      lemma: "apple",
      distance: 5,
    });
  });
  await expect(
    asUser(t, host).action(api.guesses.submit, { gameId, word: "apple" }),
  ).resolves.toMatchObject({ lemma: "apple", distance: 5 });
  expect(oracle.distance).not.toHaveBeenCalled();
});

test("both word caches are read at the same time", async () => {
  await setupTest().run(async (ctx) => {
    const query = vi.spyOn(ctx.db, "query");
    const lookup = findCachedDistance(ctx, 1336, "apple");
    // Checked before awaiting anything, so neither read has come back yet.
    const started = query.mock.calls.map(([table]) => table);
    await expect(lookup).resolves.toBeNull();
    expect(started).toEqual(["wordDistances", "unknownWords"]);
  });
});

test("submit: legacy cache rows without canonical lemma are served", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({ guesses: { 1336: {} } });
  const { host, gameId } = await startedGame(t);
  await t.run(async (ctx) =>
    ctx.db.insert("wordDistances", {
      contextoGameId: 1336,
      lemma: "legacy",
      distance: 77,
    }),
  );
  const res = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "Legacy",
  });
  expect(res).toMatchObject({ lemma: "legacy", distance: 77, won: false });
  expect(oracle.distance).not.toHaveBeenCalled();
});

test("unknown words are forgotten after a week", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  const t = setupTest();
  const insert = (word: string) =>
    t.run((ctx) =>
      ctx.db.insert("unknownWords", {
        contextoGameId: 1336,
        word,
        error: "I'm sorry, I don't know this word",
      }),
    );
  await insert("old");
  vi.setSystemTime(new Date("2026-01-07T00:00:00.000Z"));
  await insert("recent");
  vi.setSystemTime(new Date("2026-01-08T00:00:01.000Z"));

  await t.mutation(internal.wordOracle.pruneUnknownWords, {});

  const words = await t.run(async (ctx) =>
    (await ctx.db.query("unknownWords").collect()).map((row) => row.word),
  );
  expect(words).toEqual(["recent"]);
});

test("listForGame shares player metadata across guesses", async () => {
  const t = setupTest();
  const { host, other, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("gameGuesses", {
        gameId,
        userId: i === 2 ? other : host,
        lemma: `word${i}`,
        distance: i,
        source: "guess",
        createdAt: i,
      });
  });
  const result = await asUser(t, host).query(api.guesses.listForGame, {
    gameId,
  });
  expect(result).toMatchObject({
    players: {
      [host]: { name: "Host" },
      [other]: { name: "Other" },
    },
  });
  expect(result.sorted).toHaveLength(3);
  expect(result.sorted.every((g) => !("player" in g))).toBe(true);
  expect(result.latest).not.toHaveProperty("player");
});

test("shared players reflect profile changes, guests and deleted users", async () => {
  const t = setupTest();
  const { host, other, gameId } = await startedGame(t);
  const u = asUser(t, host);
  expect(await u.query(api.guesses.listForGame, { gameId })).toEqual({
    sorted: [],
    latest: null,
    players: {},
  });
  await t.run(async (ctx) => {
    await ctx.db.patch("users", other, { isAnonymous: true });
    await ctx.db.insert("gameGuesses", {
      gameId,
      userId: other,
      lemma: "guest",
      distance: 1,
      source: "guess",
      createdAt: 1,
    });
  });
  expect(
    (await u.query(api.guesses.listForGame, { gameId })).players[other],
  ).toMatchObject({ name: "Other", isGuest: true });
  await t.run(async (ctx) => {
    await ctx.db.patch("users", other, {
      name: "Renamed",
      image: "https://example.com/avatar.png",
    });
  });
  expect(
    (await u.query(api.guesses.listForGame, { gameId })).players[other],
  ).toMatchObject({ name: "Renamed", image: "https://example.com/avatar.png" });
  await t.run(async (ctx) => {
    await ctx.db.delete("users", other);
  });
  expect(
    (await u.query(api.guesses.listForGame, { gameId })).players[other],
  ).toMatchObject({
    name: "Player",
    image: null,
    exists: false,
    isGuest: false,
  });
});

test("349 guesses share two players with substantially smaller serialized JSON", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  const t = setupTest();
  const { host, other, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    for (const id of [host, other])
      await ctx.db.patch("users", id, {
        image: `https://example.com/avatars/${"a".repeat(100)}.png`,
      });
    for (let i = 0; i < 349; i++)
      await ctx.db.insert("gameGuesses", {
        gameId,
        userId: i % 2 ? host : other,
        lemma: `word${i}`,
        distance: i,
        source: "guess",
        createdAt: i,
      });
  });
  const result = await asUser(t, host).query(api.guesses.listForGame, {
    gameId,
  });
  const hydrate = (g: (typeof result.sorted)[number]) => ({
    ...g,
    player: result.players[g.userId],
  });
  const oldSize = JSON.stringify({
    sorted: result.sorted.map(hydrate),
    latest: result.latest && hydrate(result.latest),
  }).length;
  const newSize = JSON.stringify(result).length;
  expect(result.sorted).toHaveLength(349);
  expect(Object.keys(result.players)).toHaveLength(2);
  expect(newSize / oldSize).toBeLessThan(0.6);
  process.stdout.write(
    `349-guess JSON characters: ${oldSize} -> ${newSize} (${((1 - newSize / oldSize) * 100).toFixed(1)}% reduction)\n`,
  );
});
