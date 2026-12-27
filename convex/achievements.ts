import { getOrCreateHistory } from "./lib/playerHistory";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import { getCurrentUserId } from "./access";
import {
  type AcceptedGuessEvent,
  type AchievementId,
  type AchievementRepository,
  type AchievementStats,
  achievementDefinitions,
  createAchievementService,
} from "./lib/achievements";
import {
  advanceProgress,
  advanceRealGuess,
  firstAttempt,
  firstSolve,
} from "./lib/achievementTransitions";
import {
  type CounterRuleId,
  counterAchievementRules,
} from "./lib/achievementRules";
import { findPlayerStats, storeCurrentGame } from "./lib/playerGameStats";

type DbCtx = Pick<MutationCtx, "db">;

const INITIAL_STATS: AchievementStats = {
  redGuesses: 0,
  yellowGuesses: 0,
  greenGuesses: 0,
  uniqueSolves: 0,
};

export const listForProfile = query({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const user = await getUserByUsername(ctx, username.trim());
    if (user === null) return null;

    const currentUserId = await getCurrentUserId(ctx);
    const isCurrentUser = currentUserId === user._id;
    const [unlocks, progressRows, stats] = await Promise.all([
      ctx.db
        .query("userAchievements")
        .withIndex("by_user_achievement", (q) => q.eq("userId", user._id))
        .collect(),
      ctx.db
        .query("userAchievementProgress")
        .withIndex("by_user_achievement", (q) => q.eq("userId", user._id))
        .collect(),
      isCurrentUser ? getStatsRow(ctx, user._id) : null,
    ]);
    const counted = countedProgress(stats);

    const unlockByAchievement = new Map(
      unlocks.map((row) => [row.achievementId, row]),
    );
    const progressByAchievement = new Map(
      progressRows.map((row) => [row.achievementId, row]),
    );

    const achievements = achievementDefinitions.map((definition) => {
      const unlock = unlockByAchievement.get(definition.id);
      const unlocked = unlock !== undefined;
      const progress = progressByAchievement.get(definition.id);
      const masked = definition.hidden && !unlocked;
      const includeProgress = isCurrentUser && !masked && !unlocked;

      return {
        achievementId: definition.id,
        hidden: definition.hidden,
        masked,
        unlocked,
        unlockedAt: unlock?.unlockedAt ?? null,
        progress: includeProgress
          ? {
              current: advanceProgress(
                progress?.current,
                counted.get(definition.id) ?? 0,
                definition.target,
              ),
              target: definition.target,
            }
          : null,
        target: definition.target,
      };
    });

    return {
      isCurrentUser,
      achievements,
      unlockedCount: unlocks.length,
    };
  },
});

// Progress towards achievements that count something `userAchievementStats`
// already totals. Rows in `userAchievementProgress` cover the rest, and may
// hold older observations of these.
function countedProgress(
  stats: Doc<"userAchievementStats"> | null,
): Map<AchievementId, number> {
  const progress = new Map<AchievementId, number>();
  if (stats === null) return progress;
  const totals: Partial<Record<CounterRuleId, number>> = statsFromRow(stats);
  for (const rule of counterAchievementRules) {
    const total = totals[rule.counterId];
    if (total !== undefined) progress.set(rule.achievementId, total);
  }
  return progress;
}

export async function recordAcceptedGuessForAchievements(
  ctx: MutationCtx,
  event: AcceptedGuessEvent,
): Promise<AchievementId[]> {
  const service = createAchievementService({
    repo: createConvexAchievementRepository(ctx),
  });
  return await service.recordAcceptedGuess(event);
}

export async function applyCounterAchievements(
  ctx: DbCtx,
  userId: Id<"users">,
  counterId: CounterRuleId,
  value: number,
  now: number,
) {
  const service = createAchievementService({
    repo: createConvexAchievementRepository(ctx),
  });
  await service.applyCounter(userId, counterId, value, now);
}

function createConvexAchievementRepository(ctx: DbCtx): AchievementRepository {
  return {
    async getOrCreateStats(userId) {
      const row = await getStatsRow(ctx, userId);
      if (row !== null) return statsFromRow(row);
      await ctx.db.insert("userAchievementStats", {
        userId,
        ...INITIAL_STATS,
      });
      return { ...INITIAL_STATS };
    },

    async saveStats(userId, stats) {
      const row = await getStatsRow(ctx, userId);
      if (row === null) {
        await ctx.db.insert("userAchievementStats", { userId, ...stats });
      } else {
        await ctx.db.patch("userAchievementStats", row._id, stats);
      }
    },

    async updateProgress(userId, achievementId, current, target, hidden, now) {
      const row = await getProgressRow(ctx, userId, achievementId);
      const nextCurrent = advanceProgress(row?.current, current, target);
      if (row === null) {
        await ctx.db.insert("userAchievementProgress", {
          userId,
          achievementId,
          current: nextCurrent,
          target,
          hidden,
          updatedAt: now,
        });
      } else {
        // A stale row can hold more than a lowered target allows.
        if (
          nextCurrent === row.current &&
          target === row.target &&
          hidden === row.hidden
        ) {
          return;
        }
        await ctx.db.patch("userAchievementProgress", row._id, {
          current: nextCurrent,
          target,
          hidden,
          updatedAt: now,
        });
      }
    },

    async unlock(userId, achievementId, now) {
      const existing = await ctx.db
        .query("userAchievements")
        .withIndex("by_user_achievement", (q) =>
          q.eq("userId", userId).eq("achievementId", achievementId),
        )
        .unique();
      if (existing === null) {
        await ctx.db.insert("userAchievements", {
          userId,
          achievementId,
          unlockedAt: now,
        });
        return true;
      }
      return false;
    },

    // One read and one write of the player's stats row, unless they just came
    // to this Game.
    async recordRealGuess(event, color) {
      const { gameId, userId } = event;
      const row = await getStatsRow(ctx, userId);
      const lifetime = row === null ? { ...INITIAL_STATS } : statsFromRow(row);
      lifetime[color] += 1;

      const resumed = row?.currentGame?.gameId === gameId;
      let previous = resumed ? row.currentGame : undefined;
      let history = null;
      let isFirstEverAttemptForPuzzle = false;
      if (!resumed) {
        if (row !== null) await storeCurrentGame(ctx, row);
        previous = (await findPlayerStats(ctx, gameId, userId)) ?? undefined;
        history = await getOrCreateHistory(
          ctx,
          userId,
          event.contextoGameId,
          event.now,
        );
        const attempt = firstAttempt(history, event);
        if (attempt.kind === "record") {
          isFirstEverAttemptForPuzzle = true;
          await ctx.db.patch("userGameHistory", history._id, attempt.patch);
        }
      }

      const playerStats = advanceRealGuess(previous ?? null, event.distance);
      const current = { ...playerStats, updatedAt: event.now };
      if (previous === undefined) {
        await ctx.db.insert("gamePlayerStats", { gameId, userId, ...current });
      }
      const next = { ...lifetime, currentGame: { gameId, ...current } };
      if (row === null) {
        await ctx.db.insert("userAchievementStats", { userId, ...next });
      } else {
        await ctx.db.patch("userAchievementStats", row._id, next);
      }
      return {
        colorTotal: lifetime[color],
        playerStats,
        history,
        isFirstEverAttemptForPuzzle,
        resumed,
      };
    },

    async listActiveGuessers(gameId) {
      const userIds: Id<"users">[] = [];
      for await (const row of ctx.db
        .query("gamePlayerStats")
        .withIndex("by_game_user", (q) => q.eq("gameId", gameId))) {
        userIds.push(row.userId);
      }
      return userIds;
    },

    async markSolvedOnce(userId, gameId, contextoGameId, now) {
      const history = await getOrCreateHistory(
        ctx,
        userId,
        contextoGameId,
        now,
      );
      const credit = firstSolve(history, gameId, now);
      if (credit.kind === "unchanged") return false;
      await ctx.db.patch("userGameHistory", history._id, credit.patch);
      return true;
    },

    async getTimeZone(userId) {
      return (await ctx.db.get("users", userId))?.timeZone;
    },

    async recordSolveDay(userId, dayKey) {
      const existing = await ctx.db
        .query("userSolveDays")
        .withIndex("by_user_and_dayKey", (q) =>
          q.eq("userId", userId).eq("dayKey", dayKey),
        )
        .unique();
      if (existing !== null) return false;
      await ctx.db.insert("userSolveDays", { userId, dayKey });
      return true;
    },

    async listSolveDaysThrough(userId, dayKey, limit) {
      const rows = await ctx.db
        .query("userSolveDays")
        .withIndex("by_user_and_dayKey", (q) =>
          q.eq("userId", userId).lte("dayKey", dayKey),
        )
        .order("desc")
        .take(limit);
      return rows.map((row) => row.dayKey);
    },
  };
}

async function getStatsRow(ctx: Pick<QueryCtx, "db">, userId: Id<"users">) {
  return await ctx.db
    .query("userAchievementStats")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

function statsFromRow(row: Doc<"userAchievementStats">): AchievementStats {
  return {
    redGuesses: row.redGuesses,
    yellowGuesses: row.yellowGuesses,
    greenGuesses: row.greenGuesses,
    uniqueSolves: row.uniqueSolves,
  };
}

async function getProgressRow(
  ctx: DbCtx,
  userId: Id<"users">,
  achievementId: AchievementId,
) {
  return await ctx.db
    .query("userAchievementProgress")
    .withIndex("by_user_achievement", (q) =>
      q.eq("userId", userId).eq("achievementId", achievementId),
    )
    .unique();
}

async function getUserByUsername(ctx: Pick<QueryCtx, "db">, username: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_username", (q) => q.eq("username", username.toLowerCase()))
    .unique();
}
