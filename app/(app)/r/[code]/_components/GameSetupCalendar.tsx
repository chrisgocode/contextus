"use client";

import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  contextoGameIdForDate,
  launchDate,
  todayLocalMidnight,
} from "@/lib/contexto";
import { runMutation } from "@/lib/report-error";

// Loaded on demand; see calendar-loader.ts for who preloads it. The import
// is written out here rather than reusing loadCalendar so Next can attach its
// preload metadata to this dynamic() call.
const Calendar = dynamic(
  () => import("@/components/ui/calendar").then((mod) => mod.Calendar),
  { loading: () => <Skeleton className="h-[291px] w-62" /> },
);

export function GameSetupCalendar(props: {
  roomId: Id<"rooms">;
  isHost: boolean;
}) {
  return <SetupAttempt key={`${props.roomId}:${props.isHost}`} {...props} />;
}

function SetupAttempt({
  roomId,
  isHost,
}: {
  roomId: Id<"rooms">;
  isHost: boolean;
}) {
  const [date, setDate] = useState<Date | undefined>(todayLocalMidnight());
  const [submission, setSubmission] = useState<
    | { kind: "ready" }
    | { kind: "starting" }
    | { kind: "failed"; message: string }
  >({ kind: "ready" });
  const pending = useRef(false);
  const busy = submission.kind === "starting";
  const error = submission.kind === "failed" ? submission.message : null;
  const start = useMutation(api.games.start);
  // Only the Host sees the calendar, so other members don't load their history.
  const history = useQuery(api.games.listMyHistory, isHost ? {} : "skip");
  const playedSet = new Set(history ?? []);

  if (!isHost) {
    return (
      <section className="rounded-lg border p-6 text-center text-muted-foreground">
        Waiting for the host to start a game.
      </section>
    );
  }

  const today = todayLocalMidnight();
  const min = launchDate();
  const gameId = date ? contextoGameIdForDate(date) : null;
  const isPlayed = (d: Date) => playedSet.has(contextoGameIdForDate(d));

  return (
    <section className="rounded-lg border p-6 flex flex-col items-center gap-4">
      <h2 className="text-lg font-semibold">Pick a Contexto puzzle</h2>
      <Calendar
        mode="single"
        selected={date}
        onSelect={setDate}
        disabled={(d) => d < min || d > today}
        defaultMonth={date}
        modifiers={{ played: isPlayed }}
        modifiersClassNames={{
          played:
            "after:pointer-events-none after:absolute after:bottom-0 after:left-1/2 after:z-[9999] after:-translate-x-1/2 after:size-1 after:rounded-full after:bg-amber-500 after:content-['']",
        }}
        classNames={{
          today:
            "rounded-full bg-muted text-foreground data-[selected=true]:bg-transparent",
        }}
      />
      {gameId !== null && (
        <p className="text-sm text-muted-foreground">
          Game #{gameId} —{" "}
          {`${date!.getFullYear()}-${String(date!.getMonth() + 1).padStart(2, "0")}-${String(date!.getDate()).padStart(2, "0")}`}
          {playedSet.has(gameId) && (
            <span className="ml-2 text-amber-600">(already played)</span>
          )}
        </p>
      )}
      <Button
        disabled={busy || gameId === null}
        onClick={async () => {
          if (gameId === null || pending.current) return;
          pending.current = true;
          setSubmission({ kind: "starting" });
          const result = await runMutation(
            () => start({ roomId, contextoGameId: gameId }),
            {
              context: "game.start",
              fallback: "Could not start the game. Try again.",
              showToast: false,
            },
          );
          setSubmission(
            result.ok
              ? { kind: "ready" }
              : { kind: "failed", message: result.message },
          );
          pending.current = false;
        }}
      >
        {busy ? "Starting…" : "Start game"}
      </Button>
      {error && <p className="text-sm text-rose-400">{error}</p>}
    </section>
  );
}
