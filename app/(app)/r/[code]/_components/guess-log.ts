"use client";

import { useConvex, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useEffectEvent, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportClientError } from "@/lib/report-error";
import { useServerRoom } from "./server-room";

// The browser's copy of a Game's guess log. The server only pushes the newest
// row; this adds it to the copy, and loads rows it doesn't have when the page
// opens or a push is missed. Subscribing to the whole list instead would reread
// every Guess for every player each time anyone guesses.

type Page = FunctionReturnType<typeof api.guesses.since>;
export type GuessEntry = Page["entries"][number];
export type GuessPlayer = Page["players"][number];

type GuessLog = {
  gameId: Id<"games">;
  // The Game's `logRevision` this copy was loaded at.
  revision: number;
  entries: ReadonlyMap<string, GuessEntry>;
  // Everyone seen in the Game, so a player who leaves keeps their name.
  players: ReadonlyMap<string, GuessPlayer>;
};

function emptyLog(gameId: Id<"games">, revision: number): GuessLog {
  return { gameId, revision, entries: new Map(), players: new Map() };
}

function extendLog(
  log: GuessLog,
  entries: GuessEntry[],
  players: GuessPlayer[],
): GuessLog {
  return {
    ...log,
    entries: new Map([
      ...log.entries,
      ...entries.map((entry) => [entry._id, entry] as const),
    ]),
    players: new Map([
      ...log.players,
      ...players.map((player) => [player.id, player] as const),
    ]),
  };
}

// Whether `latest` is the only row the copy is missing. Rows from before
// totals existed have no count, so those are always loaded.
function isNextEntry(log: GuessLog, latest: GuessEntry): boolean {
  return !log.entries.has(latest._id) && latest.count === log.entries.size + 1;
}

function newestCreatedAt(log: GuessLog): number {
  let newest = 0;
  for (const entry of log.entries.values()) {
    newest = Math.max(newest, entry.createdAt);
  }
  return newest;
}

// The log on screen, kept here so the guess input can read it on submit without
// rendering again on every Guess.
let shownLog: GuessLog | undefined;

/**
 * The lemma of `word` if the log on screen shows it was already guessed. Rows
 * never leave a Game's log, so a match holds even in an outdated copy. Null
 * only means the server has to answer: "dogs" doesn't match a logged "dog".
 */
export function loggedLemma(gameId: Id<"games">, word: string): string | null {
  if (shownLog?.gameId !== gameId) return null;
  // As `performGuess` reads the word.
  const input = word.trim().toLowerCase();
  for (const { lemma } of shownLog.entries.values()) {
    if (lemma === input) return lemma;
  }
  return null;
}

/**
 * The Game's guess log and everyone in it, or undefined until the first load.
 * `members` names the authors of rows as they arrive.
 */
export function useGuessLog(
  gameId: Id<"games">,
  revision: number,
  members: GuessPlayer[],
): GuessLog | undefined {
  const convex = useConvex();
  const latest = useQuery(api.guesses.latest, { gameId });
  const server = useServerRoom();
  const [stored, setLog] = useState(() => {
    const empty = emptyLog(gameId, revision);
    return server?.guesses && server.activeGame?._id === gameId
      ? extendLog(empty, server.guesses.entries, server.guesses.players)
      : empty;
  });
  const log = stored.gameId === gameId ? stored : emptyLog(gameId, revision);
  const outdated = log.revision !== revision;

  if (latest && !outdated && isNextEntry(log, latest)) {
    setLog(extendLog(log, [latest], members));
  }

  useEffect(() => {
    shownLog = log;
    return () => {
      shownLog = undefined;
    };
  }, [log]);

  const missing =
    latest != null &&
    (outdated || (!log.entries.has(latest._id) && !isNextEntry(log, latest)));
  const latestId = latest?._id;
  // How the last load ended. One that got nowhere names the row it was after,
  // and the next attempt waits for a newer one.
  const [lastLoad, setLastLoad] = useState<{ stuckAt?: string }>({});
  const stuck = lastLoad.stuckAt !== undefined && lastLoad.stuckAt === latestId;
  // Read when a load starts and not a reason to start over: rows that land
  // during a load must not cancel it, or a fast Game would never catch up.
  const startingPoint = useEffectEvent(() => ({
    wanted: latestId,
    known: outdated ? emptyLog(gameId, revision).entries : log.entries,
    after: outdated ? 0 : newestCreatedAt(log),
  }));
  useEffect(() => {
    if (!missing || stuck) return;
    let abandoned = false;
    const { wanted, known, after } = startingPoint();
    const load = async () => {
      const entries: GuessEntry[] = [];
      const players: GuessPlayer[] = [];
      let from = after;
      while (true) {
        const page = await convex.query(api.guesses.since, {
          gameId,
          after: from,
        });
        if (abandoned) return;
        entries.push(...page.entries);
        players.push(...page.players);
        const last = page.entries.at(-1);
        if (page.isDone || last === undefined) break;
        from = last.createdAt;
      }
      if (entries.every((entry) => known.has(entry._id))) {
        setLastLoad({ stuckAt: wanted });
        return;
      }
      setLog((current) =>
        extendLog(
          // An outdated copy is replaced whole, and shown until then.
          current.gameId === gameId && current.revision === revision
            ? current
            : emptyLog(gameId, revision),
          entries,
          players,
        ),
      );
      // Runs this effect again, for rows that landed during the load.
      setLastLoad({});
    };
    load().catch((error) => {
      if (abandoned) return;
      setLastLoad({ stuckAt: wanted });
      reportClientError(error, {
        context: "guesses.load",
        userMessage: "Could not load guesses. Refresh to try again.",
      });
    });
    return () => {
      abandoned = true;
    };
  }, [convex, gameId, revision, missing, stuck, lastLoad]);

  if (latest !== null && log.entries.size === 0) return undefined;
  return log;
}
