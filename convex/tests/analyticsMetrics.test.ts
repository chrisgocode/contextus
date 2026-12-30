import { afterEach, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { posthog } from "../posthog";
import { contextoOracle } from "../contexto";
import {
  asUser,
  fakeWordOracle,
  seedUser,
  setupTest,
} from "../testHelpers.test";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function game() {
  const t = setupTest();
  const host = await seedUser(t);
  const { roomId } = await asUser(t, host).mutation(api.rooms.create, {});
  const { gameId } = await asUser(t, host).mutation(api.games.start, {
    roomId,
    contextoGameId: 1336,
  });
  vi.stubEnv("POSTHOG_PROJECT_TOKEN", "test-token");
  vi.stubEnv("POSTHOG_ENVIRONMENT", "production");
  const capture = vi.spyOn(posthog, "capture").mockResolvedValue(undefined);
  return { t, host, gameId, capture };
}

test("turn and oracle metrics distinguish cache hits, duplicates, and unknown words", async () => {
  fakeWordOracle({ guesses: { 1336: { orange: 42 } } });
  const { t, host, gameId, capture } = await game();

  await asUser(t, host).action(api.guesses.submit, { gameId, word: "orange" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "orange" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "zzz" });

  const events = capture.mock.calls.map(([, event]) => event);
  expect(
    events.filter((event) => event.event === "contexto_request"),
  ).toMatchObject([
    { properties: { endpoint: "distance", outcome: "ok", cache: "miss" } },
    { properties: { endpoint: "distance", outcome: "ok", cache: "hit" } },
    {
      properties: {
        endpoint: "distance",
        outcome: "unknown_word",
        cache: "miss",
      },
    },
  ]);
  expect(
    events.filter((event) => event.event === "turn_completed"),
  ).toMatchObject([
    { properties: { kind: "guess", outcome: "recorded" } },
    { properties: { kind: "guess", outcome: "duplicate" } },
    { properties: { kind: "guess", outcome: "unknown_word" } },
  ]);
  for (const event of events.filter((event) =>
    ["contexto_request", "turn_completed"].includes(event.event),
  )) {
    expect(event.properties?.duration_ms).toBeGreaterThanOrEqual(0);
    expect(event.distinctId).toBe(host);
  }
});

test("an empty unknown-word message is still an unknown-word outcome", async () => {
  vi.spyOn(contextoOracle, "distance").mockResolvedValue({
    ok: false,
    error: "",
  });
  const { t, host, gameId, capture } = await game();
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "zzz" });
  expect(
    capture.mock.calls.find(
      ([, event]) => event.event === "turn_completed",
    )?.[1],
  ).toMatchObject({ properties: { outcome: "unknown_word" } });
});

test.each([
  {
    respond: () => Promise.reject(new TypeError("private network detail")),
    outcome: "unavailable",
    category: "contexto_unavailable",
    message: "Contexto is unavailable, please try again",
  },
  {
    respond: () =>
      Promise.resolve(
        new Response("<html>bad gateway</html>", { status: 502 }),
      ),
    outcome: "unavailable",
    category: "contexto_unavailable",
    message: "Contexto is unavailable, please try again",
  },
  {
    respond: () =>
      Promise.resolve(
        new Response(JSON.stringify({ lemma: 42 }), { status: 200 }),
      ),
    outcome: "unexpected_payload",
    category: "contexto_unexpected_payload",
    message: "Contexto returned an unexpected response",
  },
])(
  "a failed oracle request reports $outcome without the raw error",
  async ({ respond, outcome, category, message }) => {
    const oracle = fakeWordOracle({});
    const { t, host, gameId, capture } = await game();
    oracle.distance.mockRestore();
    vi.stubGlobal("fetch", vi.fn(respond));
    await expect(
      asUser(t, host).action(api.guesses.submit, { gameId, word: "orange" }),
    ).rejects.toThrow(message);
    const events = capture.mock.calls.map(([, event]) => event);
    expect(
      events.filter((event) => event.event === "contexto_request"),
    ).toMatchObject([{ properties: { outcome } }]);
    expect(
      events.filter((event) => event.event === "turn_failed"),
    ).toMatchObject([
      {
        properties: {
          kind: "guess",
          outcome: "failed",
          error_category: category,
        },
      },
    ]);
  },
);

test("a walked hint reports tips tried", async () => {
  // Rank 2's tip was guessed at another rank, as if guessed mid-walk.
  fakeWordOracle({
    guesses: { 1336: { close: 1, second: 1002 } },
    tips: { 1336: { 2: "second", 3: "third" } },
  });
  const { t, host, gameId, capture } = await game();
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "close" });
  await asUser(t, host).action(api.guesses.submit, { gameId, word: "second" });
  await asUser(t, host).action(api.hints.hostHint, { gameId });
  expect(
    capture.mock.calls
      .map(([, event]) => event)
      .findLast((event) => event.event === "turn_completed"),
  ).toMatchObject({
    properties: { kind: "hint", outcome: "recorded", tips_tried: 2 },
  });
});

test("a cache write failure is not reported as Contexto being unavailable", async () => {
  // Contexto answers, but the malformed distance fails the cache write.
  vi.spyOn(contextoOracle, "distance").mockResolvedValue({
    ok: true,
    lemma: "orange",
    distance: "42" as unknown as number,
  });
  const { t, host, gameId, capture } = await game();
  await expect(
    asUser(t, host).action(api.guesses.submit, { gameId, word: "orange" }),
  ).rejects.toThrow("Validator error: Expected `number`");
  const events = capture.mock.calls.map(([, event]) => event);
  expect(
    events.filter((event) => event.event === "contexto_request"),
  ).toMatchObject([{ properties: { outcome: "ok", cache: "miss" } }]);
  expect(events.filter((event) => event.event === "turn_failed")).toMatchObject(
    [{ properties: { outcome: "failed", error_category: "unexpected" } }],
  );
});

test("a turn by a non-member reports a rejected turn", async () => {
  fakeWordOracle({ guesses: { 1336: { orange: 42 } } });
  const { t, gameId, capture } = await game();
  const stranger = await seedUser(t);
  await expect(
    asUser(t, stranger).action(api.guesses.submit, { gameId, word: "orange" }),
  ).rejects.toMatchObject({ data: { code: "notMember" } });
  expect(
    capture.mock.calls.find(([, event]) => event.event === "turn_failed")?.[1],
  ).toMatchObject({
    distinctId: stranger,
    properties: { outcome: "rejected", error_category: "not_member" },
  });
});

test("a turn schedules its metrics together and waits for all of them", async () => {
  fakeWordOracle({ guesses: { 1336: { orange: 42 } } });
  const { t, host, gameId, capture } = await game();
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  capture.mockImplementation(async (_ctx, event) => {
    if (event.event === "contexto_request") await pending;
  });

  let finished = false;
  const submit = asUser(t, host)
    .action(api.guesses.submit, { gameId, word: "orange" })
    .finally(() => {
      finished = true;
    });
  try {
    await vi.waitFor(() =>
      expect(capture.mock.calls.map(([, event]) => event.event)).toContain(
        "turn_completed",
      ),
    );
    // Long enough for a turn that isn't waiting to finish.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(finished).toBe(false);
  } finally {
    release();
  }
  await expect(submit).resolves.toMatchObject({ distance: 42 });
});
