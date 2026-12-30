import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  env,
  internalMutation,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { EventProperties } from "./analytics";
import { contextoOracle } from "./contexto";
import { e2eWordOracle } from "./e2eWordOracle";
import { appErrorData } from "./lib/errors";

export type ScoredLemma = { lemma: string; distance: number };

export type DistanceResult =
  | ({ ok: true } & ScoredLemma)
  | {
      ok: false;
      error: string;
    };

// Internal protocol: failures never qualify for either cache. The production
// adapter keeps its existing DistanceResult contract.
type CacheSource = "hit" | "miss" | "bypass";
export type DistanceOutcome =
  | { kind: "known"; score: ScoredLemma; cache: CacheSource }
  | { kind: "unknown"; message: string; cache: CacheSource }
  | { kind: "failure"; error: unknown };

function distanceOutcome(
  result: DistanceResult,
  cache: CacheSource,
): DistanceOutcome {
  return result.ok
    ? {
        kind: "known",
        score: { lemma: result.lemma, distance: result.distance },
        cache,
      }
    : { kind: "unknown", message: result.error, cache };
}

// Answers questions about a Contexto puzzle's answer. Transport and
// payload failures throw a user-facing ConvexError; an unknown word is an
// expected result, not an error.
export type WordOracle = {
  distance(contextoGameId: number, word: string): Promise<DistanceResult>;
  tip(contextoGameId: number, distance: number): Promise<ScoredLemma>;
  answer(contextoGameId: number): Promise<{ lemma: string }>;
};

// The word oracle for one Contexto puzzle, with distances served from the
// wordDistances and unknownWords caches when the caller found them there. Cache provenance stays
// internal; app-facing turn results keep their existing shape.
export type ContextoRequest = EventProperties<"contexto_request">;

type DistanceLookup = {
  // What `findCachedDistance` found, and how long that took.
  cached: DistanceResult | null;
  lookupMs: number;
  // Runs before a word is sent to Contexto, and may throw to prevent it.
  beforeRequest: () => Promise<void>;
};

export function puzzleWordOracle(
  ctx: ActionCtx,
  contextoGameId: number,
  onRequest: (request: ContextoRequest) => void,
) {
  // Times and classifies only the Contexto call itself, so cache reads and
  // writes neither inflate its latency nor count as Contexto being down.
  async function timed<T>(
    endpoint: ContextoRequest["endpoint"],
    call: () => Promise<T>,
    classify: (result: T) => ContextoRequest["outcome"] = () => "ok",
  ): Promise<T> {
    const startedAt = Date.now();
    let outcome: ContextoRequest["outcome"] = "unavailable";
    try {
      const result = await call();
      outcome = classify(result);
      return result;
    } catch (error) {
      if (appErrorData(error)?.code === "contextoUnexpectedPayload") {
        outcome = "unexpected_payload";
      }
      throw error;
    } finally {
      onRequest({
        endpoint,
        duration_ms: Math.max(0, Date.now() - startedAt),
        outcome,
        // Cache hits never reach Contexto, so a timed distance is a miss.
        ...(endpoint === "distance" ? { cache: "miss" as const } : {}),
      });
    }
  }
  // E2E deployments use a deterministic fake and bypass the cache, so fake
  // and real Contexto scores never mix on a shared deployment.
  if (env.E2E_TEST === "1") {
    return {
      distance: async (
        word: string,
        { beforeRequest }: DistanceLookup,
      ): Promise<DistanceOutcome> => {
        await beforeRequest();
        return distanceOutcome(
          await e2eWordOracle.distance(contextoGameId, word),
          "bypass",
        );
      },
      tip: (distance: number) => e2eWordOracle.tip(contextoGameId, distance),
      answer: () => e2eWordOracle.answer(contextoGameId),
    };
  }
  return {
    async distance(
      word: string,
      { cached, lookupMs, beforeRequest }: DistanceLookup,
    ): Promise<DistanceOutcome> {
      if (cached !== null) {
        onRequest({
          endpoint: "distance",
          duration_ms: lookupMs,
          outcome: cached.ok ? "ok" : "unknown_word",
          cache: "hit",
        });
        return distanceOutcome(cached, "hit");
      }
      await beforeRequest();
      let result: DistanceResult;
      try {
        result = await timed(
          "distance",
          () => contextoOracle.distance(contextoGameId, word),
          (result) => (result.ok ? "ok" : "unknown_word"),
        );
      } catch (error) {
        return { kind: "failure", error };
      }
      // A known word is cached by `_apply`, so the player doesn't wait on a
      // mutation of its own for it.
      if (!result.ok) {
        await ctx.runMutation(internal.wordOracle._cacheUnknownWord, {
          contextoGameId,
          word,
          error: result.error,
        });
      }
      return distanceOutcome(result, "miss");
    },

    async tip(distance: number): Promise<ScoredLemma> {
      const tip = await timed("tip", () =>
        contextoOracle.tip(contextoGameId, distance),
      );
      await ctx.runMutation(internal.wordOracle._cacheDistance, {
        contextoGameId,
        input: tip.lemma,
        lemma: tip.lemma,
        distance: tip.distance,
      });
      return tip;
    },

    async answer(): Promise<{ lemma: string }> {
      return await timed("answer", () => contextoOracle.answer(contextoGameId));
    },
  };
}

export async function findCachedDistance(
  ctx: Pick<QueryCtx, "db">,
  contextoGameId: number,
  word: string,
): Promise<DistanceResult | null> {
  // Read together so a word in neither cache, which still has to go to
  // Contexto, waits for one read instead of two.
  const [row, unknown] = await Promise.all([
    ctx.db
      .query("wordDistances")
      .withIndex("by_game_lemma", (q) =>
        q.eq("contextoGameId", contextoGameId).eq("lemma", word),
      )
      .unique(),
    ctx.db
      .query("unknownWords")
      .withIndex("by_contextoGameId_and_word", (q) =>
        q.eq("contextoGameId", contextoGameId).eq("word", word),
      )
      .unique(),
  ]);
  if (row !== null) {
    return {
      ok: true,
      lemma: row.canonicalLemma ?? row.lemma,
      distance: row.distance,
    };
  }
  if (unknown === null) return null;
  return { ok: false, error: unknown.error };
}

// Unknown words cost one Contexto request to learn again, so a week is plenty.
const UNKNOWN_WORD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const UNKNOWN_WORD_PRUNE_BATCH = 500;

// Deletes a batch of unknown words older than the TTL, then schedules itself
// until none are left.
export const pruneUnknownWords = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - UNKNOWN_WORD_TTL_MS;
    const expired = await ctx.db
      .query("unknownWords")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", cutoff))
      .take(UNKNOWN_WORD_PRUNE_BATCH);
    for (const row of expired) await ctx.db.delete("unknownWords", row._id);
    if (expired.length === UNKNOWN_WORD_PRUNE_BATCH) {
      await ctx.scheduler.runAfter(
        0,
        internal.wordOracle.pruneUnknownWords,
        {},
      );
    }
    return null;
  },
});

export const _cacheUnknownWord = internalMutation({
  args: { contextoGameId: v.number(), word: v.string(), error: v.string() },
  handler: async (ctx, { contextoGameId, word, error }) => {
    const existing = await ctx.db
      .query("unknownWords")
      .withIndex("by_contextoGameId_and_word", (q) =>
        q.eq("contextoGameId", contextoGameId).eq("word", word),
      )
      .unique();
    if (existing === null) {
      await ctx.db.insert("unknownWords", { contextoGameId, word, error });
    }
    return null;
  },
});

// Stores the canonical lemma's distance and, when Contexto canonicalized the
// input (e.g. "dogs" -> "dog"), an alias row keyed by the raw input.
export async function cacheDistance(
  ctx: MutationCtx,
  {
    contextoGameId,
    input,
    lemma,
    distance,
  }: ScoredLemma & { contextoGameId: number; input: string },
) {
  const rows = [
    { lemma, distance },
    ...(input === lemma
      ? []
      : [{ lemma: input, distance, canonicalLemma: lemma }]),
  ];
  for (const row of rows) {
    const existing = await ctx.db
      .query("wordDistances")
      .withIndex("by_game_lemma", (q) =>
        q.eq("contextoGameId", contextoGameId).eq("lemma", row.lemma),
      )
      .unique();
    if (existing === null) {
      await ctx.db.insert("wordDistances", { contextoGameId, ...row });
    }
  }
}

// For hint tips. Guesses are cached by `_apply`.
export const _cacheDistance = internalMutation({
  args: {
    contextoGameId: v.number(),
    input: v.string(),
    lemma: v.string(),
    distance: v.number(),
  },
  handler: async (ctx, args) => {
    await cacheDistance(ctx, args);
    return null;
  },
});
