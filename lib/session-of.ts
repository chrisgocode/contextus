/** The session a Convex Auth access token belongs to, without verifying it. */
export function sessionOf(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    // The subject is `userId|sessionId`.
    const payload: { sub?: unknown } = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    if (typeof payload.sub !== "string") return null;
    return payload.sub.split("|")[1] ?? null;
  } catch {
    return null;
  }
}
