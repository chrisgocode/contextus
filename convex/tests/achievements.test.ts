import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expireGuest } from "../lib/accountLifecycle";
import {
  asUser,
  fakeWordOracle,
  finishScheduledFunctions,
  resetRateLimit,
  seedUser,
  setupTest,
} from "../testHelpers.test";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function startedGame(
  t: ReturnType<typeof setupTest>,
  contextoGameId = 1336,
  users?: { host?: Id<"users">; other?: Id<"users"> },
) {
  const host = users?.host ?? (await seedUser(t, { name: "Host" }));
  const other = users?.other ?? (await seedUser(t, { name: "Other" }));
  const { roomId, code } = await asUser(t, host).mutation(api.rooms.create, {});
  await asUser(t, other).mutation(api.rooms.join, { code });
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId,
    contextoGameId,
  });
  return { host, other, roomId, gameId };
}

async function achievementIds(
  t: ReturnType<typeof setupTest>,
  userId: Id<"users">,
) {
  const rows = await t.run(async (ctx) =>
    ctx.db
      .query("userAchievements")
      .withIndex("by_user_achievement", (q) => q.eq("userId", userId))
      .collect(),
  );
  return rows.map((row) => row.achievementId).sort();
}

async function statsFor(t: ReturnType<typeof setupTest>, userId: Id<"users">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("userAchievementStats")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique(),
  );
}

test("submitted real guesses unlock the matching first color achievements", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: {
      1336: { ember: 2000, amber: 1000, moss: 300 },
    },
  });
  const { host, gameId } = await startedGame(t);

  await asUser(t, host).action(api.guesses.submit, { gameId, word: "ember" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "amber" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "moss" });

  await expect(achievementIds(t, host)).resolves.toEqual(
    expect.arrayContaining([
      "youll_get_there",
      "getting_warmer",
      "hot_on_the_trail",
    ]),
  );
});

test("already unlocked achievements are not returned again", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { ember: 2000, cinder: 2100 } },
  });
  const { host, gameId } = await startedGame(t);

  await asUser(t, host).action(api.guesses.submit, { gameId, word: "ember" });
  const res = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "cinder",
  });

  expect(res.unlockedAchievementIds).toEqual([]);
});

test("duplicate guesses and hints do not unlock or increment achievements", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { ember: 2000 } },
    tips: { 1336: { 299: "amber" } },
  });
  const { host, other, gameId } = await startedGame(t);

  await asUser(t, host).action(api.guesses.submit, { gameId, word: "ember" });
  await asUser(t, other).action(api.guesses.submit, { gameId, word: "ember" });
  await asUser(t, host).action(api.hints.hostHint, { gameId });

  await expect(achievementIds(t, host)).resolves.toContain("youll_get_there");
  await expect(achievementIds(t, host)).resolves.not.toContain(
    "getting_warmer",
  );
  await expect(achievementIds(t, other)).resolves.toEqual([]);
  await expect(statsFor(t, host)).resolves.toMatchObject({
    redGuesses: 1,
    yellowGuesses: 0,
    greenGuesses: 0,
  });
});

test("lifetime color counters unlock at threshold boundaries", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { red: 2000, yellow: 301, green: 300 } },
  });
  const { host, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    await ctx.db.insert("userAchievementStats", {
      userId: host,
      redGuesses: 249,
      yellowGuesses: 99,
      greenGuesses: 49,
      uniqueSolves: 0,
    });
  });

  await asUser(t, host).action(api.guesses.submit, { gameId, word: "red" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "yellow" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "green" });

  await expect(achievementIds(t, host)).resolves.toEqual(
    expect.arrayContaining(["it_happens", "the_mellow_yellow", "green_thumb"]),
  );
});

test("a winning guess credits the winner quality achievements and active guessers", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { opener: 500, answer: 0 } },
  });
  const { host, other, gameId } = await startedGame(t);

  await asUser(t, other).action(api.guesses.submit, { gameId, word: "opener" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "answer" });

  await expect(achievementIds(t, host)).resolves.toEqual(
    expect.arrayContaining([
      "bullseye",
      "sharp_mind",
      "mind_reader",
      "psychic",
    ]),
  );
  await expect(achievementIds(t, host)).resolves.not.toContain(
    "no_backtracking",
  );
  await expect(achievementIds(t, other)).resolves.toEqual(
    expect.arrayContaining([
      "bullseye",
      "sharp_mind",
      "mind_reader",
      "psychic",
    ]),
  );
  await expect(achievementIds(t, other)).resolves.not.toContain("one_and_done");
  await expect(achievementIds(t, other)).resolves.not.toContain(
    "no_backtracking",
  );
  await expect(achievementIds(t, other)).resolves.not.toContain("comeback_kid");
  await expect(achievementIds(t, other)).resolves.not.toContain("lucky_shot");
  await expect(statsFor(t, other)).resolves.toMatchObject({ uniqueSolves: 1 });
});

test("team guess achievements count real guesses beyond the first 500 rows", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: {
      1336: { one: 5, two: 4, three: 3, four: 2, five: 1, answer: 0 },
    },
  });
  const { host, gameId } = await startedGame(t);
  await t.run(async (ctx) => {
    for (let i = 0; i < 500; i++) {
      await ctx.db.insert("gameGuesses", {
        gameId,
        userId: host,
        lemma: `hint${i}`,
        distance: 1000 + i,
        source: "hint",
        createdAt: i,
      });
    }
  });

  for (const word of ["one", "two", "three", "four", "five", "answer"]) {
    await asUser(t, host).action(api.guesses.submit, { gameId, word });
  }

  await expect(achievementIds(t, host)).resolves.toEqual(
    expect.arrayContaining(["sharp_mind", "mind_reader"]),
  );
  await expect(achievementIds(t, host)).resolves.not.toContain("psychic");
});

test("team guess achievements still count an expired Guest's real guesses", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { one: 4, two: 3, three: 2, four: 1, answer: 0 } },
  });
  const { host, other, gameId } = await startedGame(t);
  await asUser(t, other).action(api.guesses.submit, { gameId, word: "one" });
  await asUser(t, other).action(api.guesses.submit, { gameId, word: "two" });
  await t.run(async (ctx) => {
    while (!(await expireGuest(ctx, other, 100)).done);
  });

  for (const word of ["three", "four", "answer"]) {
    await asUser(t, host).action(api.guesses.submit, { gameId, word });
  }

  await expect(achievementIds(t, host)).resolves.toContain("mind_reader");
  await expect(achievementIds(t, host)).resolves.not.toContain("psychic");
});

test("a teammate without a real guess gets no win achievements", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { answer: 0 } } });
  const { host, other, gameId } = await startedGame(t);

  await asUser(t, host).action(api.guesses.submit, { gameId, word: "answer" });

  await expect(achievementIds(t, other)).resolves.toEqual([]);
});

test("winning guesses can return multiple new achievement ids for the submitter", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { answer: 0 } },
  });
  const { host, gameId } = await startedGame(t);

  const res = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "answer",
  });

  expect(res.unlockedAchievementIds).toEqual(
    expect.arrayContaining([
      "hot_on_the_trail",
      "bullseye",
      "lucky_shot",
      "scorching_hot",
      "one_and_done",
      "sharp_mind",
      "mind_reader",
      "psychic",
    ]),
  );
});

test("the same contexto puzzle only counts once for lifetime solve totals", async () => {
  const t = setupTest();
  const host = await seedUser(t, { name: "Host" });
  const other = await seedUser(t, { name: "Other" });
  fakeWordOracle({
    guesses: { 1336: { answer: 0, repeat: 0 } },
  });
  const first = await startedGame(t, 1336, { host, other });
  const second = await startedGame(t, 1336, { host, other });

  await asUser(t, host).action(api.guesses.submit, {
    gameId: first.gameId,
    word: "answer",
  });
  await asUser(t, host).action(api.guesses.submit, {
    gameId: second.gameId,
    word: "repeat",
  });

  await expect(statsFor(t, host)).resolves.toMatchObject({ uniqueSolves: 1 });
  const unlocked = await achievementIds(t, host);
  expect(unlocked.filter((id) => id === "bullseye")).toHaveLength(1);
});

test("first-attempt achievements require the user's first-ever attempt for that contexto puzzle", async () => {
  const t = setupTest();
  const host = await seedUser(t, { name: "Host" });
  const other = await seedUser(t, { name: "Other" });
  fakeWordOracle({
    guesses: { 1336: { cold: 2000, second: 1, answer: 0 } },
  });
  const first = await startedGame(t, 1336, { host, other });
  const retry = await startedGame(t, 1336, { host, other });

  await asUser(t, host).action(api.guesses.submit, {
    gameId: first.gameId,
    word: "cold",
  });
  await asUser(t, host).action(api.guesses.submit, {
    gameId: retry.gameId,
    word: "second",
  });
  await asUser(t, host).action(api.guesses.submit, {
    gameId: retry.gameId,
    word: "answer",
  });

  const unlocked = await achievementIds(t, host);
  expect(unlocked).not.toContain("lucky_shot");
  expect(unlocked).not.toContain("scorching_hot");
  expect(unlocked).not.toContain("so_close");
  expect(unlocked).not.toContain("one_and_done");
});

test("personal puzzle achievements use the user's own real guess sequence", async () => {
  const t = setupTest();
  const guesses: Record<string, number> = {};
  for (let i = 1; i <= 49; i += 1) {
    guesses[`word${i}`] = 2000 + i;
  }
  guesses.word50 = 200;
  guesses.step3 = 30;
  guesses.step2 = 20;
  guesses.step1 = 0;
  fakeWordOracle({ guesses: { 1336: guesses, 1337: guesses } });
  const { host, gameId } = await startedGame(t, 1336);
  const second = await startedGame(t, 1337, { host });

  for (let i = 1; i <= 50; i += 1) {
    await resetRateLimit(t, "guess", host);
    await asUser(t, host).action(api.guesses.submit, {
      gameId,
      word: `word${i}`,
    });
  }
  await asUser(t, host).action(api.guesses.submit, {
    gameId: second.gameId,
    word: "step3",
  });
  await asUser(t, host).action(api.guesses.submit, {
    gameId: second.gameId,
    word: "step2",
  });
  await asUser(t, host).action(api.guesses.submit, {
    gameId: second.gameId,
    word: "step1",
  });

  await expect(achievementIds(t, host)).resolves.toEqual(
    expect.arrayContaining(["rabbit_hole", "no_backtracking"]),
  );
});

test("comeback kid unlocks when the winner solves after more than 100 own guesses", async () => {
  const t = setupTest();
  const guesses: Record<string, number> = {};
  for (let i = 1; i <= 100; i += 1) {
    guesses[`miss${i}`] = 2000 + i;
  }
  guesses.answer = 0;
  fakeWordOracle({ guesses: { 1336: guesses } });
  const { host, gameId } = await startedGame(t, 1336);

  for (let i = 1; i <= 100; i += 1) {
    await resetRateLimit(t, "guess", host);
    await asUser(t, host).action(api.guesses.submit, {
      gameId,
      word: `miss${i}`,
    });
  }
  await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "answer",
  });

  await expect(achievementIds(t, host)).resolves.toContain("comeback_kid");
});

test("listForProfile exposes public unlocks but not progress", async () => {
  const t = setupTest();
  const user = await seedUser(t, {
    username: "publicuser",
    displayUsername: "PublicUser",
  });

  await t.run(async (ctx) => {
    await ctx.db.insert("userAchievements", {
      userId: user,
      achievementId: "youll_get_there",
      unlockedAt: 123,
    });
    await ctx.db.insert("userAchievementProgress", {
      userId: user,
      achievementId: "it_happens",
      current: 100,
      target: 250,
      hidden: false,
      updatedAt: 124,
    });
  });

  const result = await t.query(api.achievements.listForProfile, {
    username: "PUBLICUSER",
  });
  const first = result?.achievements.find(
    (achievement) => achievement.achievementId === "youll_get_there",
  );
  const partial = result?.achievements.find(
    (achievement) => achievement.achievementId === "it_happens",
  );

  expect(result?.unlockedCount).toBe(1);
  expect(first).toMatchObject({
    unlocked: true,
    unlockedAt: 123,
    progress: null,
  });
  expect(partial).toMatchObject({
    unlocked: false,
    progress: null,
  });
});

test("listForProfile exposes owner progress and masks locked hidden achievements", async () => {
  const t = setupTest();
  const user = await seedUser(t, {
    username: "owneruser",
    displayUsername: "OwnerUser",
  });

  await t.run(async (ctx) => {
    await ctx.db.insert("userAchievementProgress", {
      userId: user,
      achievementId: "it_happens",
      current: 100,
      target: 250,
      hidden: false,
      updatedAt: 124,
    });
    await ctx.db.insert("userAchievementProgress", {
      userId: user,
      achievementId: "rabbit_hole",
      current: 25,
      target: 50,
      hidden: true,
      updatedAt: 125,
    });
  });

  const result = await asUser(t, user).query(api.achievements.listForProfile, {
    username: "OwnerUser",
  });
  const visible = result?.achievements.find(
    (achievement) => achievement.achievementId === "it_happens",
  );
  const hidden = result?.achievements.find(
    (achievement) => achievement.achievementId === "rabbit_hole",
  );

  expect(result?.isCurrentUser).toBe(true);
  expect(visible).toMatchObject({
    masked: false,
    progress: { current: 100, target: 250 },
  });
  expect(hidden).toMatchObject({
    masked: true,
    progress: null,
  });
});

test("listForProfile reveals unlocked hidden achievements", async () => {
  const t = setupTest();
  const user = await seedUser(t, {
    username: "hiddenuser",
    displayUsername: "HiddenUser",
  });

  await t.run(async (ctx) => {
    await ctx.db.insert("userAchievements", {
      userId: user,
      achievementId: "rabbit_hole",
      unlockedAt: 456,
    });
  });

  const result = await t.query(api.achievements.listForProfile, {
    username: "hiddenuser",
  });
  const hidden = result?.achievements.find(
    (achievement) => achievement.achievementId === "rabbit_hole",
  );

  expect(hidden).toMatchObject({
    masked: false,
    unlocked: true,
    unlockedAt: 456,
  });
});

test.each([
  ["equal distances", [100, 100, 50, 0]],
  ["a worse guess", [100, 150, 50, 0]],
])(
  "no-backtracking cannot recover after %s within a run",
  async (_, distances) => {
    const t = setupTest();
    fakeWordOracle({
      guesses: {
        1336: Object.fromEntries(distances.map((d, i) => [`word${i}`, d])),
      },
    });
    const { host, gameId } = await startedGame(t);
    for (let i = 0; i < distances.length; i++) {
      const result = await asUser(t, host).action(api.guesses.submit, {
        gameId,
        word: `word${i}`,
      });
      expect(result.unlockedAchievementIds).not.toContain("no_backtracking");
    }
  },
);

test("hints and duplicate guesses leave a strictly improving real-guess run eligible", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { opener: 100, answer: 0 } },
    tips: { 1336: { 50: "hint" } },
  });
  const { host, gameId } = await startedGame(t);
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "opener" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "opener" });
  await asUser(t, host).action(api.hints.hostHint, { gameId });
  const result = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "answer",
  });
  expect(result.unlockedAchievementIds).toContain("no_backtracking");
});

test("credited solve without an own attempt preserves first-attempt eligibility but prevents One and Done", async () => {
  const t = setupTest();
  const host = await seedUser(t);
  // This can arrive through Guest/account reconciliation: solve and attempt
  // milestones are independent, and old credit must not invent an attempt.
  await t.run(async (ctx) => {
    await ctx.db.insert("userGameHistory", {
      userId: host,
      contextoGameId: 1336,
      firstPlayedAt: 1,
      firstSolvedAt: 2,
    });
  });
  fakeWordOracle({ guesses: { 1336: { answer: 0 } } });
  const { gameId } = await startedGame(t, 1336, { host });
  const result = await asUser(t, host).action(api.guesses.submit, {
    gameId,
    word: "answer",
  });
  expect(result.unlockedAchievementIds).toContain("lucky_shot");
  expect(result.unlockedAchievementIds).not.toContain("one_and_done");
});

test("overlapping replay requests credit the first accepted attempt and solve only once", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
  const t = setupTest();
  const host = await seedUser(t, { username: "replayer" });
  const first = await startedGame(t, 1336, { host });
  const replay = await startedGame(t, 1336, { host });
  const oracle = fakeWordOracle({ guesses: { 1336: { answer: 0 } } });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  oracle.distance.mockImplementationOnce(async () => {
    entered.resolve();
    await release.promise;
    return { ok: true, lemma: "late", distance: 0 };
  });
  let firstUnlockedAt: number | null | undefined;
  const pending = asUser(t, host).action(api.guesses.submit, {
    gameId: first.gameId,
    word: "late",
  });
  await entered.promise;
  try {
    const accepted = await asUser(t, host).action(api.guesses.submit, {
      gameId: replay.gameId,
      word: "answer",
    });
    expect(accepted.unlockedAchievementIds).toContain("one_and_done");
    const profile = await asUser(t, host).query(
      api.achievements.listForProfile,
      { username: "replayer" },
    );
    firstUnlockedAt = profile?.achievements.find(
      (a) => a.achievementId === "one_and_done",
    )?.unlockedAt;
    expect(firstUnlockedAt).toBeTypeOf("number");
    vi.setSystemTime(new Date("2026-06-01T12:00:01Z"));
  } finally {
    release.resolve();
  }
  const delayed = await pending;
  expect(delayed.unlockedAchievementIds).not.toContain("one_and_done");
  expect(delayed.unlockedAchievementIds).not.toContain("lucky_shot");
  const profile = await asUser(t, host).query(api.achievements.listForProfile, {
    username: "replayer",
  });
  expect(
    profile?.achievements.find((a) => a.achievementId === "word_explorer")
      ?.progress,
  ).toEqual({ current: 1, target: 10 });
  expect(
    profile?.achievements.find((a) => a.achievementId === "one_and_done")
      ?.unlockedAt,
  ).toBe(firstUnlockedAt);
  expect(
    profile?.achievements.filter(
      (a) => a.achievementId === "one_and_done" && a.unlocked,
    ),
  ).toHaveLength(1);
  await expect(
    asUser(t, host).query(api.games.listMyHistory, {}),
  ).resolves.toEqual([1336]);
});

test("per-Game stats survive guessing in two Games at once", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: {
      1336: { a: 2000, b: 1000, c: 0 },
      1337: { d: 1900, e: 1950 },
    },
  });
  const first = await startedGame(t);
  const { host } = first;
  const second = await startedGame(t, 1337, { host });
  const guess = (gameId: Id<"games">, word: string) =>
    asUser(t, host).action(api.guesses.submit, { gameId, word });

  await guess(first.gameId, "a");
  await guess(second.gameId, "d");
  await guess(first.gameId, "b");
  await guess(second.gameId, "e");
  const won = await guess(first.gameId, "c");

  // Its Guesses got closer every time, whatever happened in the other Game.
  expect(won.unlockedAchievementIds).toContain("no_backtracking");
  await expect(statsFor(t, host)).resolves.toMatchObject({
    redGuesses: 3,
    yellowGuesses: 1,
    greenGuesses: 1,
    currentGame: { gameId: first.gameId, realGuessCount: 3 },
  });
  const other = await t.run((ctx) =>
    ctx.db
      .query("gamePlayerStats")
      .withIndex("by_game_user", (q) =>
        q.eq("gameId", second.gameId).eq("userId", host),
      )
      .unique(),
  );
  expect(other).toMatchObject({
    realGuessCount: 2,
    lastDistance: 1950,
    noBacktrackingSoFar: false,
  });
});

test("a counter already past a threshold unlocks on the next Game", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { ember: 2000 } } });
  const { host, gameId } = await startedGame(t);
  await t.run((ctx) =>
    ctx.db.insert("userAchievementStats", {
      userId: host,
      redGuesses: 400,
      yellowGuesses: 0,
      greenGuesses: 0,
      uniqueSolves: 0,
    }),
  );
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "ember" });
  await expect(achievementIds(t, host)).resolves.toEqual([
    "it_happens",
    "youll_get_there",
  ]);
});

test("the owner's progress follows their lifetime counters", async () => {
  const t = setupTest();
  fakeWordOracle({ guesses: { 1336: { ember: 2000, cinder: 2100 } } });
  const host = await seedUser(t, { username: "ada" });
  const { gameId } = await startedGame(t, 1336, { host });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "ember" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "cinder" });
  const profile = await asUser(t, host).query(api.achievements.listForProfile, {
    username: "ada",
  });
  expect(
    profile?.achievements.find((a) => a.achievementId === "it_happens"),
  ).toMatchObject({ progress: { current: 2, target: 250 } });
});

test("merging mid-Game combines both sides' running stats", async () => {
  const t = setupTest();
  fakeWordOracle({
    guesses: { 1336: { a: 2000, b: 2100, c: 1900, d: 1800 } },
  });
  const guest = await seedUser(t, { isAnonymous: true });
  const { host, gameId } = await startedGame(t, 1336, { other: guest });
  const guess = (user: Id<"users">, word: string) =>
    asUser(t, user).action(api.guesses.submit, { gameId, word });
  await guess(host, "a");
  await guess(host, "b");
  await guess(guest, "c");
  await guess(guest, "d");
  await asUser(t, guest).mutation(internal.auth.store, {
    args: { type: "signIn", userId: host, generateTokens: false },
  });
  await finishScheduledFunctions(t);

  const rows = await t.run((ctx) =>
    ctx.db
      .query("gamePlayerStats")
      .withIndex("by_game_user", (q) => q.eq("gameId", gameId))
      .collect(),
  );
  expect(rows).toEqual([
    expect.objectContaining({
      userId: host,
      realGuessCount: 4,
      bestDistance: 1800,
      noBacktrackingSoFar: false,
    }),
  ]);
  await expect(statsFor(t, host)).resolves.toMatchObject({ redGuesses: 4 });
});
