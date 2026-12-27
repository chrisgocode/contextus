export type ColorBucket = "green" | "yellow" | "red";

export function classifyDistance(distance: number): ColorBucket {
  if (distance <= 300) return "green";
  if (distance <= 1500) return "yellow";
  return "red";
}
