import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  GUESS_ACTIVITY_INTERVAL_MS,
  IDLE_TIMEOUT_MS,
} from "../lib/roomMembership";
import {
  asUser,
  fakeWordOracle,
  finishScheduledFunctions,
  seedUser,
  setupTest,
} from "../testHelpers.test";

type Test = ReturnType<typeof setupTest>;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const PUZZLE = 1336;

async function startedGame(t: Test) {
  const host = await seedUser(t, { name: "Host" });
  const other = await seedUser(t, { name: "Other" });
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId,
    contextoGameId: PUZZLE,
  });
  return { host, other, roomId, code, gameId };
}

function submit(
  t: Test,
  userId: Id<"users">,
  gameId: Id<"games">,
  word: string,
) {
  return asUser(t, userId).action(api.guesses.submit, { gameId, word });
}

function legacyGuess(
  t: Test,
  row: {
    gameId: Id<"games">;
    userId: Id<"users">;
    lemma: string;
    distance: number;
    source?: "guess" | "hint";
    createdAt: number;
  },
) {
  return t.run((ctx) =>
    ctx.db.insert("gameGuesses", { source: "guess", ...row }),
  );
}

test("the newest row counts the log, and since fills in the rest", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { [PUZZLE]: { a: 2000, b: 1000, c: 200 } } });
  const { host, other, gameId } = await startedGame(t);
  expect(await t.query(api.guesses.latest, { gameId })).toBeNull();

  await submit(t, host, gameId, "a");
  const seen = await t.query(api.guesses.latest, { gameId });
  expect(seen).toMatchObject({ lemma: "a", userId: host, count: 1 });
  await submit(t, other, gameId, "b");
  await submit(t, host, gameId, "c");
  expect(await t.query(api.guesses.latest, { gameId })).toMatchObject({
    lemma: "c",
    count: 3,
  });

  const all = await asUser(t, host).query(api.guesses.since, {
    gameId,
    after: 0,
  });
  expect(all.entries.map((g) => g.lemma)).toEqual(["a", "b", "c"]);
  expect(all.players.map((p) => p.name).sort()).toEqual(["Host", "Other"]);
  expect(all.isDone).toBe(true);
  const missed = await asUser(t, host).query(api.guesses.since, {
    gameId,
    after: seen!.createdAt,
  });
  expect(missed.entries.map((g) => g.lemma)).toEqual(["a", "b", "c"]);
});

test("since shows an ex-member nothing", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { [PUZZLE]: { a: 2000 } } });
  const { host, other, roomId, gameId } = await startedGame(t);
  await submit(t, host, gameId, "a");
  await asUser(t, other).mutation(api.rooms.leave, { roomId });
  expect(
    await asUser(t, other).query(api.guesses.since, { gameId, after: 0 }),
  ).toEqual({ entries: [], players: [], isDone: true });
});

test("a Guess leaves the Game's document alone until it ends the Game", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { [PUZZLE]: { far: 2000, mid: 1000, near: 20, answer: 0 } },
    tips: { [PUZZLE]: { 10: "hinted" } },
  });
  const { host, other, roomId, gameId } = await startedGame(t);
  const game = () => t.run((ctx) => ctx.db.get("games", gameId));
  const started = await game();
  await submit(t, host, gameId, "far");
  await submit(t, other, gameId, "mid");
  await submit(t, host, gameId, "near");
  await asUser(t, host).action(api.hints.hostHint, { gameId });
  expect(await game()).toEqual(started);

  await submit(t, other, gameId, "answer");
  const [finished] = await asUser(t, host).query(api.games.listFinished, {
    roomId,
  });
  expect(finished).toMatchObject({
    status: "won",
    totals: { count: 5, real: 4, best: 0, green: 3, yellow: 1 },
  });
});

test("a Game already under way picks its totals up from rows without them", async () => {
  const t = setupTest();
  const oracle = fakeWordOracle({
    guesses: { [PUZZLE]: { fresh: 1200 } },
    tips: { [PUZZLE]: { 20: "hinted" } },
  });
  const { host, other, gameId } = await startedGame(t);
  const legacy = { gameId, userId: host };
  await legacyGuess(t, { ...legacy, lemma: "x", distance: 40, createdAt: 1 });
  await legacyGuess(t, {
    ...legacy,
    lemma: "y",
    distance: 5000,
    source: "hint",
    createdAt: 2,
  });
  expect(await t.query(api.guesses.latest, { gameId })).toMatchObject({
    lemma: "y",
    count: null,
  });

  await asUser(t, host).action(api.hints.hostHint, { gameId });
  expect(oracle.tip).toHaveBeenCalledWith(PUZZLE, 20);
  await submit(t, other, gameId, "fresh");
  const totals = await t.run(async (ctx) =>
    (
      await ctx.db
        .query("gameGuesses")
        .withIndex("by_game_created", (q) => q.eq("gameId", gameId))
        .collect()
    ).map((row) => row.totals ?? null),
  );
  expect(totals).toEqual([
    null,
    null,
    { count: 3, real: 1, best: 20, green: 2, yellow: 0 },
    { count: 4, real: 2, best: 20, green: 2, yellow: 1 },
  ]);
});

test("simultaneous Guesses each get their own place in the log", async () => {
  const t = setupTest();
  const words = Array.from({ length: 6 }, (_, i) => `w${i}`);
  fakeWordOracle({
    guesses: {
      [PUZZLE]: Object.fromEntries(words.map((w, i) => [w, 100 + i])),
    },
  });
  const { host, other, gameId } = await startedGame(t);
  await Promise.all(
    words.map((word, i) => submit(t, i % 2 ? host : other, gameId, word)),
  );
  const { entries } = await asUser(t, host).query(api.guesses.since, {
    gameId,
    after: 0,
  });
  expect(entries.map((g) => g.count)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(new Set(entries.map((g) => g.createdAt)).size).toBe(6);
});

test("a Room people are guessing in doesn't time out on lagging activity", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // The start of an interval, so every Guess below falls inside it.
  const start =
    Math.ceil(Date.now() / GUESS_ACTIVITY_INTERVAL_MS) *
    GUESS_ACTIVITY_INTERVAL_MS;
  vi.setSystemTime(start);
  const t = setupTest();
  fakeWordOracle({ guesses: { [PUZZLE]: { a: 2000, b: 1000 } } });
  const { host, roomId, gameId } = await startedGame(t);
  await submit(t, host, gameId, "a");
  const lastGuessAt = start + GUESS_ACTIVITY_INTERVAL_MS - 1000;
  await t.run(async (ctx) => {
    for (const s of await ctx.db.query("authSessions").collect())
      await ctx.db.patch("authSessions", s._id, { expirationTime: Infinity });
  });
  vi.setSystemTime(lastGuessAt);
  await submit(t, host, gameId, "b");
  const activity = await t.run((ctx) =>
    ctx.db
      .query("roomActivity")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .unique(),
  );
  expect(activity?.lastActivityAt).toBeLessThan(start + 1000);

  const status = async () => {
    await t.mutation(internal.cleanup._cleanupRoom, { roomId });
    return (await t.run((ctx) => ctx.db.get("rooms", roomId)))?.status;
  };
  vi.setSystemTime(lastGuessAt + IDLE_TIMEOUT_MS);
  expect(await status()).toBe("active");
  vi.setSystemTime(lastGuessAt + IDLE_TIMEOUT_MS + 1000);
  expect(await status()).toBe("ended");
});

test("a merge in a running Game tells clients to reload its log", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { [PUZZLE]: { a: 2000 } } });
  const host = await seedUser(t);
  const guest = await seedUser(t, { isAnonymous: true });
  const account = await seedUser(t);
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, guest).mutation(api.rooms.join, { code });
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId,
    contextoGameId: PUZZLE,
  });
  await submit(t, guest, gameId, "a");
  await asUser(t, guest).mutation(internal.auth.store, {
    args: { type: "signIn", userId: account, generateTokens: false },
  });
  await finishScheduledFunctions(t);

  const active = await asUser(t, host).query(api.games.getActive, { roomId });
  expect(active?.logRevision).toBe(1);
  const { entries } = await asUser(t, host).query(api.guesses.since, {
    gameId,
    after: 0,
  });
  expect(entries.map((g) => g.userId)).toEqual([account]);
});
