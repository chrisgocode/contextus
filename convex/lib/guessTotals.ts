import { v, type Infer } from "convex/values";
import { classifyDistance } from "./distanceColor";

// Running totals over a Game's log of Guesses and Hints. Each row carries the
// totals up to and including itself, so the newest row answers "how many", "how
// close" and "is my copy complete" without reading the rest or rewriting a
// shared document on every Guess.
export const guessTotals = v.object({
  // Rows in the log, Guesses and Hints together.
  count: v.number(),
  // Real Guesses across all players.
  real: v.number(),
  best: v.number(),
  green: v.number(),
  yellow: v.number(),
});

export type GuessTotals = Infer<typeof guessTotals>;

type LoggedGuess = { distance: number; source: "guess" | "hint" };

export function advanceTotals(
  previous: GuessTotals | null,
  { distance, source }: LoggedGuess,
): GuessTotals {
  const color = classifyDistance(distance);
  return {
    count: (previous?.count ?? 0) + 1,
    real: (previous?.real ?? 0) + (source === "guess" ? 1 : 0),
    best: Math.min(previous?.best ?? distance, distance),
    green: (previous?.green ?? 0) + (color === "green" ? 1 : 0),
    yellow: (previous?.yellow ?? 0) + (color === "yellow" ? 1 : 0),
  };
}
