"use client";

import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { advanceTotals, type GuessTotals } from "@/convex/lib/guessTotals";
import { runMutation } from "@/lib/report-error";

const COLORS = {
  green: "rgb(76 175 121)",
  yellow: "rgb(232 184 64)",
  red: "rgb(220 70 110)",
} as const;

const ACCOUNT_MESSAGES = [
  "Nice run—create an account to keep your progress.",
  "Three more games down. Save your stats and achievements.",
  "Your guest streak is growing. Create an account to make it permanent.",
] as const;

export function EndGameBanner({
  status,
  answerLemma,
  gameId,
  totals,
}: {
  status: "won" | "given_up";
  answerLemma: string | null | undefined;
  gameId: Id<"games">;
  totals: GuessTotals | undefined;
}) {
  // Games that ended before they kept totals are counted from their guesses.
  const data = useQuery(
    api.guesses.listForGame,
    totals === undefined && status === "won" ? { gameId } : "skip",
  );
  const { count, real, green, yellow } = totals ??
    data?.sorted.reduce<GuessTotals | null>(advanceTotals, null) ?? {
      count: 0,
      real: 0,
      green: 0,
      yellow: 0,
    };
  const guessCount = real;
  const hintCount = count - real;
  const guessNoun = guessCount === 1 ? "guess" : "guesses";

  if (status === "given_up") {
    return (
      <>
        <section className="rounded-lg border-2 border-amber-500/60 bg-amber-500/10 p-6 text-center flex flex-col items-center gap-3">
          <h2 className="text-2xl font-bold">Game given up</h2>
          <p className="text-lg">
            The answer was{" "}
            <span className="font-mono font-bold">{answerLemma ?? "?"}</span>
          </p>
        </section>
        <GuestAccountPrompt />
      </>
    );
  }

  return (
    <>
      <section className="rounded-lg border-2 border-amber-500/60 bg-neutral-900 p-6 text-center flex flex-col items-center gap-4">
        <h2 className="text-2xl font-bold">Congrats!</h2>
        <p className="text-lg">
          {hintCount > 0 ? (
            <>
              You got it in <strong>{guessCount}</strong> {guessNoun} and{" "}
              <strong>{hintCount}</strong> {hintCount === 1 ? "hint" : "hints"}.
            </>
          ) : (
            <>
              You got it in <strong>{guessCount}</strong> {guessNoun}.
            </>
          )}
        </p>
        {count > 0 && (
          <div className="flex flex-col gap-1.5 items-start">
            <BucketRow color={COLORS.green} count={green} />
            <BucketRow color={COLORS.yellow} count={yellow} />
            <BucketRow color={COLORS.red} count={count - green - yellow} />
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          The answer was{" "}
          <span className="font-mono font-bold">{answerLemma ?? "?"}</span>
        </p>
      </section>
      <GuestAccountPrompt />
    </>
  );
}

function GuestAccountPrompt() {
  const prompt = useQuery(api.users.getGuestAccountPrompt, {});
  const dismissPrompt = useMutation(api.users.dismissGuestAccountPrompt);
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);

  type Acknowledgement =
    | { phase: "ready" }
    | { phase: "saving" | "acknowledged"; milestone: number };
  const [acknowledgement, setAcknowledgement] = useState<Acknowledgement>({
    phase: "ready",
  });
  const saving = useRef(false);
  const milestone = prompt?.completedGames;
  const acknowledged =
    acknowledgement.phase === "acknowledged" &&
    acknowledgement.milestone === milestone;
  const visible = prompt != null && !acknowledged;

  async function dismiss() {
    if (saving.current || milestone === undefined || acknowledged) return false;
    saving.current = true;
    const dialog = dialogRef.current;
    setAcknowledgement({ phase: "saving", milestone });
    const result = await runMutation(() => dismissPrompt({}), {
      context: "guestPrompt.dismiss",
      fallback: "Could not dismiss this message. Try again.",
    });
    saving.current = false;
    // Close while still connected so native modal focus restoration runs.
    // A different milestone has its own dialog and cannot be closed here.
    if (result.ok && dialog?.open) dialog.close();
    setAcknowledgement(
      result.ok ? { phase: "acknowledged", milestone } : { phase: "ready" },
    );
    return result.ok;
  }

  // Visibility follows the persisted milestone, never a dismissal timer.
  // Closing before removal also lets the browser restore the previous focus.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (visible && dialog?.open !== true) dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [visible, milestone]);

  if (!visible || prompt == null) return null;
  return (
    <dialog
      key={milestone}
      ref={dialogRef}
      aria-labelledby="guest-account-title"
      className="m-auto max-w-sm rounded-lg border bg-background p-6 text-foreground shadow-xl backdrop:bg-black/60"
      onCancel={(event) => {
        event.preventDefault();
        void dismiss();
      }}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 id="guest-account-title" className="text-lg font-semibold">
            Save your progress
          </h2>
          <p className="text-sm text-muted-foreground">
            {ACCOUNT_MESSAGES[prompt.messageIndex]}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={async () => {
              if (!(await dismiss())) return;
              const redirectTo = window.location.pathname;
              router.push(
                `/signin?redirectTo=${encodeURIComponent(redirectTo)}`,
              );
            }}
          >
            Create account
          </Button>
          <Button variant="outline" onClick={() => void dismiss()}>
            Not now
          </Button>
        </div>
      </div>
    </dialog>
  );
}

function BucketRow({ color, count }: { color: string; count: number }) {
  if (count === 0) return null;
  const blocks = Math.min(3, Math.max(1, Math.ceil(count / 5)));
  return (
    <div className="flex items-center gap-2">
      <div className="flex gap-0.5">
        {Array.from({ length: blocks }).map((_, i) => (
          <div
            key={i}
            className="h-5 w-5 rounded-sm"
            style={{ background: color }}
          />
        ))}
      </div>
      <span className="font-mono text-sm tabular-nums">{count}</span>
    </div>
  );
}
