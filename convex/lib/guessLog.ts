// Guess log module: a Game's Guesses and Hints in the order they landed.
// Rows are only ever appended while a Game is played, and every append reads
// the newest row, so two turns can't build on the same totals.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { NewGuess } from "./gameTransitions";
import { advanceTotals, type GuessTotals } from "./guessTotals";

type ReadCtx = Pick<QueryCtx, "db">;
type WriteCtx = Pick<MutationCtx, "db">;

export async function latestGuess(
  ctx: ReadCtx,
  gameId: Id<"games">,
): Promise<Doc<"gameGuesses"> | null> {
  return await ctx.db
    .query("gameGuesses")
    .withIndex("by_game_created", (q) => q.eq("gameId", gameId))
    .order("desc")
    .first();
}

// The log's totals as of `latest`, its newest row. Rows from before totals
// existed are added up once; the next append carries the result forward.
export async function totalsThrough(
  ctx: ReadCtx,
  latest: Doc<"gameGuesses"> | null,
): Promise<GuessTotals | null> {
  if (latest === null) return null;
  if (latest.totals !== undefined) return latest.totals;
  let totals: GuessTotals | null = null;
  for await (const row of ctx.db
    .query("gameGuesses")
    .withIndex("by_game_created", (q) => q.eq("gameId", latest.gameId))) {
    totals = advanceTotals(totals, row);
  }
  return totals;
}

// Appends to the log after `latest` and returns the new totals. Creation times
// strictly increase, so a reader can resume from the last one it saw.
export async function appendGuess(
  ctx: WriteCtx,
  latest: Doc<"gameGuesses"> | null,
  guess: NewGuess,
): Promise<GuessTotals> {
  const totals = advanceTotals(await totalsThrough(ctx, latest), guess);
  await ctx.db.insert("gameGuesses", {
    ...guess,
    createdAt: Math.max(guess.createdAt, (latest?.createdAt ?? 0) + 1),
    totals,
  });
  return totals;
}
