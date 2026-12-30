// A player's running stats for the Game they are guessing in live on their
// `userAchievementStats` row, which every Guess updates anyway. Their
// `gamePlayerStats` row marks them as a participant from their first Guess and
// receives the numbers when they move to another Game or their account merges.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type DbCtx = Pick<MutationCtx, "db">;

export async function findAchievementStats(
  ctx: Pick<QueryCtx, "db">,
  userId: Id<"users">,
) {
  return await ctx.db
    .query("userAchievementStats")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

export async function findPlayerStats(
  ctx: DbCtx,
  gameId: Id<"games">,
  userId: Id<"users">,
) {
  return await ctx.db
    .query("gamePlayerStats")
    .withIndex("by_game_user", (q) =>
      q.eq("gameId", gameId).eq("userId", userId),
    )
    .unique();
}

// Writes the running stats back to their Game's row. The caller replaces or
// clears `currentGame`.
export async function storeCurrentGame(
  ctx: DbCtx,
  { userId, currentGame }: Doc<"userAchievementStats">,
): Promise<void> {
  if (currentGame === undefined) return;
  const { gameId, ...stats } = currentGame;
  const row = await findPlayerStats(ctx, gameId, userId);
  if (row !== null) await ctx.db.patch("gamePlayerStats", row._id, stats);
}

// Makes the user's `gamePlayerStats` rows complete, for a merge to combine.
export async function settleCurrentGame(
  ctx: DbCtx,
  userId: Id<"users">,
): Promise<void> {
  const row = await findAchievementStats(ctx, userId);
  if (row?.currentGame === undefined) return;
  await storeCurrentGame(ctx, row);
  await ctx.db.patch("userAchievementStats", row._id, {
    currentGame: undefined,
  });
}
