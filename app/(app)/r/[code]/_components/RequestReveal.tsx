"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useMediaQuery } from "@/app/_components/use-media-query";
import { barColor, barWidthPct } from "./GuessList";
import type { RequestKind } from "./PendingRequests";
import { HintTag, type Player, PlayerAvatar } from "./PlayerAvatar";

// The scramble a requested hint shows while it waits, and the reveal that
// settles it into the word. Shared by the requester's and the Host's rows so
// both see the same animation.

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
// The real word's length isn't known until the Host approves.
const SCRAMBLE_LENGTH = 8;
const SCRAMBLE_MS = 170;
const REVEAL_SCRAMBLE_MS = 140;
const REVEAL_LETTER_MS = 200;

// Matches the Guess row the hint becomes, which is credited to the requester.
export function RevealRow({
  lemma,
  distance,
  player,
  onSettled,
}: {
  lemma: string;
  distance: number;
  player: Player;
  onSettled?: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const [settled, setSettled] = useState(0);
  const locked = reduced ? lemma.length : settled;
  const done = locked >= lemma.length;
  const tick = useTick(REVEAL_SCRAMBLE_MS, !done);
  useEffect(() => {
    if (done) return;
    const id = setTimeout(() => setSettled((n) => n + 1), REVEAL_LETTER_MS);
    return () => clearTimeout(id);
  }, [done, settled]);
  const settle = useEffectEvent(() => onSettled?.());
  useEffect(() => {
    if (done) settle();
  }, [done]);
  const unsettled = Array.from(lemma.slice(locked), (_, i) =>
    scrambleLetter(tick, locked + i),
  ).join("");

  return (
    <div
      className={`relative overflow-hidden rounded-md bg-neutral-900/60 ${
        done ? "ring-2 ring-emerald-400" : "ring-1 ring-white/30"
      }`}
    >
      <div
        className="absolute inset-y-0 left-0 motion-safe:transition-[width] motion-safe:duration-1000 motion-safe:ease-out"
        style={{
          width: done ? `${barWidthPct(distance)}%` : "0%",
          background: barColor(distance),
        }}
      />
      <div className="relative flex items-center gap-2 px-3 py-2.5 text-white">
        <span className="flex-1 truncate font-semibold tracking-wide">
          {done ? (
            lemma
          ) : (
            <>
              <span className="sr-only">{lemma}</span>
              <span aria-hidden>
                {lemma.slice(0, locked)}
                <span className="text-white/45">{unsettled}</span>
              </span>
            </>
          )}
        </span>
        <HintTag />
        <PlayerAvatar player={player} />
        <span className="min-w-[3ch] text-right font-mono text-sm tabular-nums">
          {done ? distance + 1 : "?"}
        </span>
      </div>
    </div>
  );
}

// Holds the place of a waiting request's result: shuffling letters for a
// hint, a hidden answer for a give-up. `label` is read in place of the
// letters.
export function WaitingRow({
  type,
  request,
  player,
  label,
}: {
  type: RequestKind;
  request: { expiresAt?: number };
  player: Player;
  label: string;
}) {
  if (type === "giveup") {
    return (
      <div className="relative overflow-hidden rounded-md border border-dashed border-destructive/60 bg-neutral-900/60">
        <div className="flex items-center gap-2 px-3 py-2.5 text-white">
          <span className="sr-only">{label}</span>
          <span className="flex flex-1 items-center gap-1" aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <span
                key={i}
                className="inline-block h-4 w-3 bg-white/25 motion-safe:animate-pulse"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </span>
          <TimeLeft request={request} />
          <PlayerAvatar player={player} />
          <span className="min-w-[3ch] text-right font-mono text-sm">1</span>
        </div>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-md border border-dashed border-white/30 bg-neutral-900/60">
      <div className="absolute inset-y-0 w-1/3 bg-linear-to-r from-transparent via-emerald-400/25 to-transparent motion-safe:animate-request-shimmer motion-reduce:hidden" />
      <div className="relative flex items-center gap-2 px-3 py-2.5 text-white">
        <span className="flex-1 truncate font-semibold tracking-wide text-white/45">
          <span className="sr-only">{label}</span>
          <Scramble />
        </span>
        <TimeLeft request={request} />
        <HintTag />
        <PlayerAvatar player={player} />
        <span className="min-w-[3ch] text-right font-mono text-sm text-white/60">
          ?
        </span>
      </div>
    </div>
  );
}

// The line above a request's row: what it is, and what can be done about it.
export function RowLabel({
  label,
  action,
}: {
  label: string;
  action: React.ReactNode;
}) {
  return (
    <div className="mb-1 flex min-h-6 items-center justify-between gap-2">
      <p className="truncate text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      {action}
    </div>
  );
}

export function Scramble() {
  const tick = useTick(SCRAMBLE_MS, true);
  return (
    <span aria-hidden>
      {Array.from({ length: SCRAMBLE_LENGTH }, (_, i) =>
        scrambleLetter(tick, i),
      ).join("")}
    </span>
  );
}

// Each position steps through the alphabet at its own rate, so the letters
// don't move in lockstep.
function scrambleLetter(tick: number, i: number) {
  return LETTERS[(tick * (i * 7 + 3) + i * 11) % LETTERS.length];
}

// Time until the request expires. Its clock starts when it mounts, which is
// when the request appears, so it never counts from a stale time.
export function TimeLeft({ request }: { request: { expiresAt?: number } }) {
  const now = useNow();
  const ms = (request.expiresAt ?? now) - now;
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return (
    <span className="text-xs tabular-nums text-white/60" aria-hidden>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function useTick(ms: number, active: boolean) {
  const reduced = usePrefersReducedMotion();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active || reduced) return;
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms, active, reduced]);
  return tick;
}

function usePrefersReducedMotion() {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}
