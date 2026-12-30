"use client";

import { memo, useMemo } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { Id } from "@/convex/_generated/dataModel";
import { testIds } from "@/lib/test-ids";
import { type GuessEntry, type GuessPlayer, useGuessLog } from "./guess-log";
import { GuessListSkeleton } from "./RoomSkeleton";

// Rendering more rows than this slows the page down for no benefit.
const MAX_LISTED = 500;

export function GuessList({
  gameId,
  revision,
  members,
  duplicate,
}: {
  gameId: Id<"games">;
  revision: number;
  members: GuessPlayer[];
  duplicate: string | null;
}) {
  const log = useGuessLog(gameId, revision, members);
  const { sorted, latest } = useMemo(() => {
    const entries = [...(log?.entries.values() ?? [])];
    return {
      latest: entries.reduce<GuessEntry | null>(
        (newest, g) =>
          newest === null || g.createdAt >= newest.createdAt ? g : newest,
        null,
      ),
      sorted: entries
        .sort((a, b) => a.distance - b.distance)
        .slice(0, MAX_LISTED),
    };
  }, [log?.entries]);
  if (log === undefined) return <GuessListSkeleton />;
  // Members first, so a new name or avatar shows on earlier guesses too.
  const playerOf = (g: GuessEntry): GuessPlayer =>
    members.find((member) => member.id === g.userId) ??
    log.players.get(g.userId) ?? {
      id: g.userId,
      name: "Player",
      image: null,
      isGuest: false,
      exists: false,
    };
  const repeated =
    duplicate === null
      ? null
      : ([...log.entries.values()].find((g) => g.lemma === duplicate) ?? null);
  // The duplicate can be confirmed before its row arrives; the lemma is all we
  // know until then.
  const repeatedLoading = duplicate !== null && repeated === null;
  if (sorted.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">No guesses yet. Type one!</p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {(repeated || repeatedLoading) && (
        <div role="status" aria-label="Already guessed">
          {repeated ? (
            <Row g={repeated} player={playerOf(repeated)} duplicate />
          ) : (
            <div className="rounded-md bg-neutral-900/60 px-3 py-2.5 font-semibold text-white">
              {duplicate}
              <span className="ml-2 text-sm font-normal">
                (already guessed)
              </span>
            </div>
          )}
        </div>
      )}
      {repeated && !sorted.some((g) => g._id === repeated._id) && (
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
            Earlier guess
          </p>
          <Row g={repeated} player={playerOf(repeated)} highlight />
        </div>
      )}
      {latest && (
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
            Latest
          </p>
          <Row g={latest} player={playerOf(latest)} highlight />
        </div>
      )}
      <div className="flex flex-col gap-1" data-testid={testIds.guessList}>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          All guesses (closest first)
        </p>
        {sorted.map((g) => (
          <Row
            key={g._id}
            g={g}
            player={playerOf(g)}
            inList
            highlight={g._id === latest?._id || g._id === repeated?._id}
          />
        ))}
      </div>
    </div>
  );
}

export function barWidthPct(distance: number): number {
  // exponential decay: rank 0 = 100%, ~rank 500 = 37%, far ranks taper to ~3%
  return Math.max(3, 100 * Math.exp(-distance / 500));
}

export function barColor(distance: number): string {
  if (distance <= 300) return "rgb(76 175 121)"; // green
  if (distance <= 1500) return "rgb(232 144 84)"; // orange
  return "rgb(220 70 110)"; // pink/red
}

// Memoized, so a new Guess renders its own rows and not the whole list again.
const Row = memo(function Row({
  g,
  player,
  highlight,
  duplicate,
  inList,
}: {
  g: GuessEntry;
  player: GuessPlayer;
  highlight?: boolean;
  duplicate?: boolean;
  // Only rows in the list of all guesses carry the row test id, so it is
  // unique on the page; the Latest and Earlier copies repeat a Guess.
  inList?: boolean;
}) {
  const rank = g.distance + 1;
  const width = barWidthPct(g.distance);
  const color = barColor(g.distance);
  return (
    <div
      data-testid={inList ? testIds.guessRow(g.lemma) : undefined}
      // A data attribute, not ARIA: aria-current and aria-selected mean the
      // current item or a selection, and these rows aren't selectable; the
      // highlight marks the latest or an already-guessed Guess.
      data-highlighted={highlight ? "true" : undefined}
      // Contained, so typing or a new Guess doesn't make the browser prepare
      // every row for painting again. The ring is the row's own, so it isn't
      // clipped.
      className={`relative rounded-md overflow-hidden contain-content bg-neutral-900/60 ${
        highlight ? "ring-2 ring-foreground" : ""
      }`}
    >
      <div
        className="absolute inset-y-0 left-0"
        style={{ width: `${width}%`, background: color }}
      />
      <div className="relative flex items-center gap-2 px-3 py-2.5 text-white">
        <span className="flex-1 font-semibold truncate">
          {g.lemma}
          {duplicate && (
            <span className="ml-2 text-sm font-normal">(already guessed)</span>
          )}
        </span>
        {!duplicate && g.source === "hint" && (
          <span className="rounded bg-black/30 px-1.5 py-0.5 text-xs">
            hint
          </span>
        )}
        {!duplicate && (
          <Avatar className="h-5 w-5 ring-1 ring-black/30">
            {player.image && (
              <AvatarImage src={player.image} alt={player.name} />
            )}
            <AvatarFallback className="text-[10px]">
              {player.name.slice(0, 1).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        )}
        <span className="font-mono text-sm tabular-nums opacity-90 min-w-[3ch] text-right">
          {rank}
        </span>
      </div>
    </div>
  );
});
