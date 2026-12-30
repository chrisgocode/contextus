// Game turn module: every way a Game changes state (a Guess, a Host hint, a
// Host give-up, approving a Pending request) goes through `performTurn`.
//
// Pipeline: `_prepare` (authorize, early checks) -> word oracle -> `_apply`.
// `_apply` re-runs authorization and the Pending request check in the same
// transaction that changes the Game, so no caller can skip them.
//
// Guesses are by far the most common turn, so they replace `_prepare` with
// `_lookUp`, which reads only the Game and the cached distance. A cached word
// goes straight to `_apply`; any other is first admitted by `_admitGuess`, so
// Contexto is only ever asked on behalf of someone who can play.
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireLiveHostByGame, requireLiveMemberByGame } from "./access";
import { recordAcceptedGuessForAchievements } from "./achievements";
import {
  analyticsEnabled,
  type AnalyticsEvent,
  type EventProperties,
  track,
} from "./analytics";
import { upsertHistory } from "./games";
import type { AchievementId } from "./lib/achievements";
import { decideGiveup, decideGuess } from "./lib/gameTransitions";
import { type AppErrorCode, appError, appErrorData } from "./lib/errors";
import { recordGuestGameCompletion } from "./lib/guestEngagement";
import { appendGuess, latestGuess, totalsThrough } from "./lib/guessLog";
import type { GuessTotals } from "./lib/guessTotals";
import { beginHintSearch, decideHint } from "./lib/hint";
import { isLive } from "./lib/pendingRequests";
import { enforceRateLimit } from "./lib/rateLimits";
import { noteGuessActivity, touchRoomActivity } from "./lib/roomMembership";
import {
  cacheDistance,
  type ContextoRequest,
  type DistanceResult,
  findCachedDistance,
  puzzleWordOracle,
  type ScoredLemma,
} from "./wordOracle";

const ALREADY_GUESSED_MESSAGE = "The word was already guessed.";
// Well past any word Contexto knows, so longer input never reaches it.
export const MAX_WORD_LENGTH = 32;

type TurnKind = "guess" | "hint" | "giveup";

export type GuessResult = {
  message?: string;
  lemma?: string;
  distance?: number;
  won: boolean;
  alreadyGuessed?: true;
  unlockedAchievementIds: AchievementId[];
};

// The app-facing GuessResult remains compatible; internal orchestration never
// infers an outcome from optional message/alreadyGuessed fields.
type GuessOutcome =
  | { kind: "unknown_word"; message: string }
  | { kind: "duplicate"; score: ScoredLemma }
  | {
      kind: "recorded" | "won";
      score: ScoredLemma;
      unlockedAchievementIds: AchievementId[];
    };

function guessResult(outcome: GuessOutcome): GuessResult {
  switch (outcome.kind) {
    case "unknown_word":
      return {
        message: outcome.message,
        won: false,
        unlockedAchievementIds: [],
      };
    case "duplicate":
      return {
        ...outcome.score,
        won: false,
        alreadyGuessed: true,
        message: ALREADY_GUESSED_MESSAGE,
        unlockedAchievementIds: [],
      };
    case "recorded":
    case "won":
      return {
        ...outcome.score,
        won: outcome.kind === "won",
        unlockedAchievementIds: outcome.unlockedAchievementIds,
      };
  }
}

type ApplyResult = {
  status: "recorded" | "duplicate";
  won: boolean;
  unlockedAchievementIds: AchievementId[];
};

// Guesses are open to any room member; everything else is Host only.
async function authorize(
  ctx: QueryCtx | MutationCtx,
  gameId: Id<"games">,
  kind: TurnKind,
) {
  return kind === "guess"
    ? await requireLiveMemberByGame(ctx, { gameId })
    : await requireLiveHostByGame(ctx, { gameId });
}

// A turn may resolve a Pending request only if it is still live, belongs to
// this Game, and asks for this kind of turn.
async function requirePendingRequest(
  ctx: QueryCtx | MutationCtx,
  gameId: Id<"games">,
  kind: TurnKind,
  requestId: Id<"pendingRequests"> | undefined,
): Promise<Doc<"pendingRequests"> | null> {
  if (requestId === undefined) return null;
  const req = await ctx.db.get("pendingRequests", requestId);
  if (
    req === null ||
    !isLive(req, Date.now()) ||
    req.gameId !== gameId ||
    req.type !== kind
  ) {
    throw appError("requestHandled");
  }
  return req;
}

// What a Guess needs before the oracle. It doesn't check the caller's access;
// `_admitGuess` and `_apply` do.
export const _lookUp = internalQuery({
  args: { gameId: v.id("games"), word: v.string() },
  handler: async (
    ctx,
    { gameId, word },
  ): Promise<{ contextoGameId: number; cached: DistanceResult | null }> => {
    const game = await ctx.db.get("games", gameId);
    if (game === null) throw appError("gameNotFound");
    if (game.status !== "in_progress") throw appError("gameEnded");
    const { contextoGameId } = game;
    return {
      contextoGameId,
      cached: await findCachedDistance(ctx, contextoGameId, word),
    };
  },
});

// Authorizes a Guess that has to go to Contexto, and spends a token for it.
export const _admitGuess = internalMutation({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }) => {
    const { userId } = await authorize(ctx, gameId, "guess");
    await enforceRateLimit(ctx, "guess", userId);
    return null;
  },
});

export const _prepare = internalQuery({
  args: {
    gameId: v.id("games"),
    kind: v.union(v.literal("hint"), v.literal("giveup")),
    requestId: v.optional(v.id("pendingRequests")),
  },
  handler: async (ctx, { gameId, kind, requestId }) => {
    const { game, userId } = await authorize(ctx, gameId, kind);
    await requirePendingRequest(ctx, gameId, kind, requestId);
    if (game.status !== "in_progress") {
      throw appError("gameEnded");
    }
    let best: number | null = null;
    let walkFrom = 2;
    if (kind === "hint") {
      const totals = await totalsThrough(ctx, await latestGuess(ctx, gameId));
      best = totals?.best ?? null;
      if (best === 1) walkFrom = await firstUnguessedRank(ctx, gameId);
    }
    return { contextoGameId: game.contextoGameId, best, walkFrom, userId };
  },
});

// The closest rank from 2 up that no Guess or hint holds yet, so a walking
// hint starts there instead of re-asking Contexto for ranks already taken.
// Reads the whole log, which only a hint on a Game at distance 1 asks for.
async function firstUnguessedRank(ctx: QueryCtx, gameId: Id<"games">) {
  const taken = new Set<number>();
  for await (const guess of ctx.db
    .query("gameGuesses")
    .withIndex("by_game_created", (q) => q.eq("gameId", gameId))) {
    taken.add(guess.distance);
  }
  let rank = 2;
  while (taken.has(rank)) rank++;
  return rank;
}

export const _apply = internalMutation({
  args: {
    gameId: v.id("games"),
    turn: v.union(
      v.object({
        kind: v.literal("guess"),
        lemma: v.string(),
        distance: v.number(),
        // The word as typed, when Contexto had to be asked for its distance.
        uncachedInput: v.optional(v.string()),
      }),
      v.object({
        kind: v.literal("hint"),
        lemma: v.string(),
        distance: v.number(),
      }),
      v.object({ kind: v.literal("giveup"), answerLemma: v.string() }),
    ),
    requestId: v.optional(v.id("pendingRequests")),
  },
  handler: async (ctx, { gameId, turn, requestId }): Promise<ApplyResult> => {
    const { userId, game } = await authorize(ctx, gameId, turn.kind);
    const request = await requirePendingRequest(
      ctx,
      gameId,
      turn.kind,
      requestId,
    );
    // Duplicates are cached too: the word may be a new alias of a guessed lemma.
    if (turn.kind === "guess" && turn.uncachedInput !== undefined) {
      await cacheDistance(ctx, {
        contextoGameId: game.contextoGameId,
        input: turn.uncachedInput,
        lemma: turn.lemma,
        distance: turn.distance,
      });
    }
    const outcome =
      turn.kind === "giveup"
        ? await applyGiveup(ctx, game, turn.answerLemma, userId)
        : await applyScoredLemma(ctx, game, {
            // An approved hint belongs to the member who asked for it.
            userId: request?.requesterUserId ?? userId,
            lemma: turn.lemma,
            distance: turn.distance,
            source: turn.kind,
          });
    if (turn.kind === "hint" && outcome.status === "recorded") {
      await track(ctx, userId, {
        name: "hint_given",
        properties: { game_id: gameId, source: request ? "request" : "host" },
      });
    }
    if (request !== null && outcome.status === "recorded") {
      await ctx.db.patch("pendingRequests", request._id, {
        status: "approved",
        ...(turn.kind === "hint"
          ? { hint: { lemma: turn.lemma, distance: turn.distance } }
          : {}),
      });
      await track(ctx, userId, {
        name: "request_approved",
        properties: {
          request_id: request._id,
          game_id: gameId,
          request_type: request.type,
        },
      });
    }
    return outcome;
  },
});

async function applyScoredLemma(
  ctx: MutationCtx,
  game: Doc<"games">,
  event: {
    userId: Id<"users">;
    lemma: string;
    distance: number;
    source: "guess" | "hint";
  },
): Promise<ApplyResult> {
  const existingGuess = await ctx.db
    .query("gameGuesses")
    .withIndex("by_game_lemma", (q) =>
      q.eq("gameId", game._id).eq("lemma", event.lemma),
    )
    .unique();
  const decision = decideGuess({ game, existingGuess, now: Date.now() }, event);
  if (decision.kind === "reject") {
    if (decision.reason === "not_in_progress") {
      throw appError("gameEnded");
    }
    await track(ctx, event.userId, {
      name: "guess_recorded",
      properties: {
        game_id: game._id,
        lemma: event.lemma,
        distance: event.distance,
        duplicate: true,
        source: event.source,
      },
    });
    return { status: "duplicate", won: false, unlockedAchievementIds: [] };
  }

  const previous = await latestGuess(ctx, game._id);
  const totals = await appendGuess(ctx, previous, decision.insertGuess);
  if (decision.gamePatch !== null) {
    await ctx.db.patch("games", game._id, { ...decision.gamePatch, totals });
  }
  await noteGuessActivity(
    ctx,
    game.roomId,
    previous?.createdAt ?? null,
    decision.lastActivityAt,
  );
  // A real Guess's history is recorded with its achievements.
  if (event.source === "hint") {
    await upsertHistory(
      ctx,
      decision.upsertHistoryForUserId,
      game.contextoGameId,
    );
  }
  const unlockedAchievementIds = await recordAcceptedGuessForAchievements(ctx, {
    gameId: game._id,
    contextoGameId: game.contextoGameId,
    userId: event.userId,
    distance: event.distance,
    source: event.source,
    won: decision.won,
    teamGuessCount: totals.real,
    now: decision.lastActivityAt,
  });
  if (decision.won) {
    await recordGuestGameCompletion(ctx, game._id);
  }
  await track(ctx, event.userId, {
    name: "guess_recorded",
    properties: {
      game_id: game._id,
      lemma: event.lemma,
      distance: event.distance,
      duplicate: false,
      source: event.source,
    },
  });
  if (decision.won) {
    await trackGameOutcome(
      ctx,
      game,
      event.userId,
      "game_won",
      totals,
      decision.lastActivityAt,
    );
  }
  return { status: "recorded", won: decision.won, unlockedAchievementIds };
}

async function applyGiveup(
  ctx: MutationCtx,
  game: Doc<"games">,
  answerLemma: string,
  userId: Id<"users">,
): Promise<ApplyResult> {
  const decision = decideGiveup({ game, now: Date.now() }, { answerLemma });
  if (decision.kind === "reject") {
    throw appError("gameEnded");
  }
  const totals = await totalsThrough(ctx, await latestGuess(ctx, game._id));
  await ctx.db.patch("games", game._id, {
    ...decision.gamePatch,
    ...(totals === null ? {} : { totals }),
  });
  await touchRoomActivity(ctx, game.roomId, decision.lastActivityAt);
  await recordGuestGameCompletion(ctx, game._id);
  await trackGameOutcome(
    ctx,
    game,
    userId,
    "game_given_up",
    totals,
    decision.lastActivityAt,
  );
  return { status: "recorded", won: false, unlockedAchievementIds: [] };
}

async function trackGameOutcome(
  ctx: MutationCtx,
  game: Doc<"games">,
  userId: Id<"users">,
  event: "game_won" | "game_given_up",
  totals: GuessTotals | null,
  endedAt: number,
) {
  if (!analyticsEnabled()) return;
  // Capped like playAgain's Room size limit; 101 means "over 100".
  const members = await ctx.db
    .query("roomMembers")
    .withIndex("by_room_user", (q) => q.eq("roomId", game.roomId))
    .take(101);
  const guessCount = totals?.real ?? 0;
  await track(ctx, userId, {
    name: event,
    properties: {
      game_id: game._id,
      guess_count: guessCount,
      hint_count: (totals?.count ?? 0) - guessCount,
      member_count: members.filter((member) => member.active !== false).length,
      duration_ms: Math.max(0, endedAt - game.startedAt),
    },
  });
}

type TurnArgs =
  | { gameId: Id<"games">; turn: { kind: "guess"; word: string } }
  | {
      gameId: Id<"games">;
      turn: { kind: "hint" | "giveup" };
      requestId?: Id<"pendingRequests">;
    };

// Performs turn `turn` on Game `gameId` for the calling user, optionally
// resolving Pending request `requestId`.
export async function performTurn(
  ctx: ActionCtx,
  args: {
    gameId: Id<"games">;
    turn: { kind: "guess"; word: string };
  },
): Promise<GuessResult>;
export async function performTurn(
  ctx: ActionCtx,
  args: {
    gameId: Id<"games">;
    turn: { kind: "hint" };
    requestId?: Id<"pendingRequests">;
  },
): Promise<ScoredLemma>;
export async function performTurn(
  ctx: ActionCtx,
  args: {
    gameId: Id<"games">;
    turn: { kind: "giveup" };
    requestId?: Id<"pendingRequests">;
  },
): Promise<{ lemma: string }>;
export async function performTurn(
  ctx: ActionCtx,
  args: TurnArgs,
): Promise<GuessResult | ScoredLemma | { lemma: string }> {
  const { gameId, turn } = args;
  const requestId = "requestId" in args ? args.requestId : undefined;
  const startedAt = Date.now();
  let userId: Id<"users"> | null = null;
  let tipsTried = 0;
  // Oracle metrics wait until the turn is done, so it never waits on them.
  const contextoRequests: ContextoRequest[] = [];
  const send = async (userId: Id<"users">, turnEvent: AnalyticsEvent) => {
    for (const properties of contextoRequests) {
      await track(ctx, userId, { name: "contexto_request", properties });
    }
    await track(ctx, userId, turnEvent);
  };
  try {
    if (turn.kind === "guess") {
      // `_apply` checks the session behind this identity, and membership.
      userId = await getAuthUserId(ctx);
      if (userId === null) throw appError("notAuthenticated");
      const guess = await performGuess(ctx, gameId, turn.word, (request) =>
        contextoRequests.push(request),
      );
      await send(userId, {
        name: "turn_completed",
        properties: {
          game_id: gameId,
          kind: turn.kind,
          outcome: guess.kind,
          duration_ms: Math.max(0, Date.now() - startedAt),
        },
      });
      return guessResult(guess);
    }
    const pre: {
      contextoGameId: number;
      best: number | null;
      walkFrom: number;
      userId: Id<"users">;
    } = await ctx.runQuery(internal.turns._prepare, {
      gameId,
      kind: turn.kind,
      requestId,
    });
    userId = pre.userId;
    // Hints spend their tokens per tip, in performHint.
    if (turn.kind !== "hint") await enforceRateLimit(ctx, turn.kind, userId);
    const oracle = puzzleWordOracle(ctx, pre.contextoGameId, (request) =>
      contextoRequests.push(request),
    );
    let result: ScoredLemma | { lemma: string };
    switch (turn.kind) {
      case "hint": {
        const hintUserId = userId;
        result = await performHint(
          ctx,
          gameId,
          oracle,
          pre.best,
          pre.walkFrom,
          requestId,
          async () => {
            await enforceRateLimit(ctx, "hint", hintUserId);
            tipsTried++;
          },
        );
        break;
      }
      case "giveup": {
        const answer = await oracle.answer();
        await ctx.runMutation(internal.turns._apply, {
          gameId,
          turn: { kind: "giveup", answerLemma: answer.lemma },
          requestId,
        });
        result = answer;
        break;
      }
    }
    await send(userId, {
      name: "turn_completed",
      properties: {
        game_id: gameId,
        kind: turn.kind,
        outcome: "recorded",
        duration_ms: Math.max(0, Date.now() - startedAt),
        ...(turn.kind === "hint" ? { tips_tried: tipsTried } : {}),
      },
    });
    return result;
  } catch (error) {
    userId ??= await getAuthUserId(ctx);
    if (userId !== null) {
      const category = turnErrorCategory(error);
      await send(userId, {
        name: "turn_failed",
        properties: {
          game_id: gameId,
          kind: turn.kind,
          outcome:
            category === "unexpected" || category.startsWith("contexto_")
              ? "failed"
              : "rejected",
          error_category: category,
          duration_ms: Math.max(0, Date.now() - startedAt),
          ...(turn.kind === "hint" ? { tips_tried: tipsTried } : {}),
        },
      });
    }
    throw error;
  }
}

// Codes without an entry here, and errors without a code, are "unexpected".
const turnErrorCategories: Partial<
  Record<AppErrorCode, EventProperties<"turn_failed">["error_category"]>
> = {
  contextoUnavailable: "contexto_unavailable",
  contextoUnexpectedPayload: "contexto_unexpected_payload",
  emptyWord: "empty_word",
  wordTooLong: "word_too_long",
  rateLimited: "rate_limited",
  requestHandled: "request_handled",
  gameEnded: "game_ended",
  notAuthenticated: "not_authenticated",
  notMember: "not_member",
  gameNotFound: "game_not_found",
  roomNotFound: "room_not_found",
  hostOnly: "not_host",
  hintDuplicate: "hint_duplicate",
  hintExhausted: "hint_exhausted",
};

function turnErrorCategory(
  error: unknown,
): EventProperties<"turn_failed">["error_category"] {
  const code = appErrorData(error)?.code;
  return (code && turnErrorCategories[code]) ?? "unexpected";
}

type PuzzleWordOracle = ReturnType<typeof puzzleWordOracle>;

async function performGuess(
  ctx: ActionCtx,
  gameId: Id<"games">,
  word: string,
  onRequest: (request: ContextoRequest) => void,
): Promise<GuessOutcome> {
  const input = word.trim().toLowerCase();
  if (input.length === 0) throw appError("emptyWord");
  if (input.length > MAX_WORD_LENGTH) {
    throw appError("wordTooLong");
  }
  const lookedUpAt = Date.now();
  const found: { contextoGameId: number; cached: DistanceResult | null } =
    await ctx.runQuery(internal.turns._lookUp, { gameId, word: input });
  const oracle = puzzleWordOracle(ctx, found.contextoGameId, onRequest);
  const scored = await oracle.distance(input, {
    cached: found.cached,
    lookupMs: Math.max(0, Date.now() - lookedUpAt),
    beforeRequest: async () => {
      await ctx.runMutation(internal.turns._admitGuess, { gameId });
    },
  });
  if (scored.kind === "failure") throw scored.error;
  if (scored.kind === "unknown") {
    return { kind: "unknown_word", message: scored.message };
  }
  const { lemma, distance } = scored.score;
  const result: ApplyResult = await ctx.runMutation(internal.turns._apply, {
    gameId,
    turn: {
      kind: "guess",
      lemma,
      distance,
      uncachedInput: scored.cache === "miss" ? input : undefined,
    },
  });
  if (result.status === "duplicate") {
    return { kind: "duplicate", score: scored.score };
  }
  return {
    kind: result.won ? "won" : "recorded",
    score: scored.score,
    unlockedAchievementIds: result.unlockedAchievementIds,
  };
}

// Asks for a tip halfway to the best distance. When the best guess is already
// at distance 1, walks outward from the first unguessed rank until Contexto's
// tip is a lemma nobody has guessed.
async function performHint(
  ctx: ActionCtx,
  gameId: Id<"games">,
  oracle: PuzzleWordOracle,
  best: number | null,
  walkFrom: number,
  requestId: Id<"pendingRequests"> | undefined,
  onTip: () => Promise<void>,
): Promise<ScoredLemma> {
  let search = beginHintSearch(best, walkFrom);
  while (true) {
    // Every attempt spends a token before reaching the oracle, including retries.
    await onTip();
    const tip = await oracle.tip(search.target);
    const result: ApplyResult = await ctx.runMutation(internal.turns._apply, {
      gameId,
      turn: { kind: "hint", lemma: tip.lemma, distance: tip.distance },
      requestId,
    });
    const decision = decideHint(search, result.status);
    switch (decision.kind) {
      case "complete":
        return tip;
      case "reject":
        throw appError(decision.reason);
      case "retry":
        search = decision.search;
        break;
    }
  }
}
