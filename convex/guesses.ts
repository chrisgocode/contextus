import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { action, query } from "./_generated/server";
import { tryMemberByGame } from "./access";
import { latestGuess } from "./lib/guessLog";
import { loadPlayers, type Player } from "./lib/player";
import { performTurn, type GuessResult } from "./turns";

export const submit = action({
  args: { gameId: v.id("games"), word: v.string() },
  handler: async (ctx, { gameId, word }): Promise<GuessResult> => {
    return await performTurn(ctx, { gameId, turn: { kind: "guess", word } });
  },
});

// A row of the guess log as clients hold it.
function logEntry(row: Doc<"gameGuesses">) {
  return {
    _id: row._id,
    userId: row.userId,
    lemma: row.lemma,
    distance: row.distance,
    source: row.source,
    createdAt: row.createdAt,
    // How many rows the log holds up to this one. Null on rows from before
    // totals existed.
    count: row.totals?.count ?? null,
  };
}

// The newest row of a Game's guess log: what clients subscribe to while they
// play, adding each new row to the copy they loaded with `since`.
//
// Unlike every other Game query this has no membership check, so one execution
// serves every player in the Room instead of one per player per Guess. A Game's
// id is random and only members are ever given it, so holding one means having
// been in the Room. Someone who leaves mid-Game could keep watching that Game.
export const latest = query({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }) => {
    const row = await latestGuess(ctx, gameId);
    return row === null ? null : logEntry(row);
  },
});

const SINCE_PAGE_SIZE = 1000;

// The guess log from `after` on, oldest first, and the players in it. Clients
// call this once when they open a Game and again only if they miss a row, never
// as a subscription. The row at `after` comes back too, since rows from before
// totals existed can share a creation time.
export const since = query({
  args: { gameId: v.id("games"), after: v.number() },
  handler: async (ctx, { gameId, after }) => {
    const access = await tryMemberByGame(ctx, { gameId });
    if (access === null) return { entries: [], players: [], isDone: true };
    const rows = await ctx.db
      .query("gameGuesses")
      .withIndex("by_game_created", (q) =>
        q.eq("gameId", gameId).gte("createdAt", after),
      )
      .take(SINCE_PAGE_SIZE);
    const players = await loadPlayers(
      ctx,
      rows.map((row) => row.userId),
    );
    return {
      entries: rows.map(logEntry),
      players: [...players.values()],
      isDone: rows.length < SINCE_PAGE_SIZE,
    };
  },
});

const LISTED_GUESSES = 500;

// For tabs loaded before `latest` and `since`, and for the end screen of Games
// that ended before they had totals. It rereads the Game on every Guess, so
// nothing new should subscribe to it while a Game is played.
export const listForGame = query({
  args: { gameId: v.id("games") },
  handler: async (
    ctx,
    { gameId },
  ): Promise<{
    sorted: Doc<"gameGuesses">[];
    latest: Doc<"gameGuesses"> | null;
    players: Record<string, Player>;
  }> => {
    const access = await tryMemberByGame(ctx, { gameId });
    if (access === null) return { sorted: [], latest: null, players: {} };
    // The closest Guesses can be anywhere in the log, so this reads all of it.
    const rows: Doc<"gameGuesses">[] = [];
    for await (const row of ctx.db
      .query("gameGuesses")
      .withIndex("by_game_created", (q) => q.eq("gameId", gameId))) {
      rows.push(row);
    }
    const latest = rows.at(-1) ?? null;
    const sorted = rows
      .toSorted((a, b) => a.distance - b.distance)
      .slice(0, LISTED_GUESSES);
    const players = await loadPlayers(ctx, [
      ...sorted.map((g) => g.userId),
      ...(latest === null ? [] : [latest.userId]),
    ]);
    return { sorted, latest, players: Object.fromEntries(players) };
  },
});

// For tabs loaded before `latest` and `since`, like `listForGame`. Looks up a
// repeated guess outside its 500 closest.
export const findByLemma = query({
  args: { gameId: v.id("games"), lemma: v.string() },
  handler: async (ctx, { gameId, lemma }) => {
    const access = await tryMemberByGame(ctx, { gameId });
    if (access === null) return null;
    const guess = await ctx.db
      .query("gameGuesses")
      .withIndex("by_game_lemma", (q) =>
        q.eq("gameId", gameId).eq("lemma", lemma),
      )
      .unique();
    if (guess === null) return null;
    const players = await loadPlayers(ctx, [guess.userId]);
    return { ...guess, player: players.get(guess.userId)! };
  },
});
