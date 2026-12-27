// Presence module: which users are online, and in which Rooms. A tab opens a
// session for a place, renews its lease every few minutes and closes it on the
// way out. A tab that dies without closing goes offline when its lease lapses.
//
// Only opening and closing touch `presenceSessions`, so subscriptions rerun
// when someone comes or goes and at no other time.
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { PRESENCE_LEASE_MS } from "./presenceTiming";

type ReadCtx = Pick<QueryCtx, "db">;
type WriteCtx = Pick<MutationCtx, "db" | "scheduler">;

export type Place = Doc<"presenceSessions">["place"];

// The app-wide place, for Friend status.
export const APP_PLACE = "app";

// Bounds one user's open tabs, and a Room's.
const MAX_SESSIONS = 500;

export async function openSession(
  ctx: WriteCtx,
  userId: Id<"users">,
  place: Place,
  now: number,
): Promise<Id<"presenceLeases">> {
  const sessionId = await ctx.db.insert("presenceSessions", { userId, place });
  const leaseId = await ctx.db.insert("presenceLeases", {
    sessionId,
    expiresAt: now + PRESENCE_LEASE_MS,
  });
  await ctx.scheduler.runAfter(PRESENCE_LEASE_MS, internal.presence._expire, {
    leaseId,
  });
  return leaseId;
}

// Returns false when the lease is gone, so the tab has to open a new session.
export async function renewSession(
  ctx: WriteCtx,
  leaseId: Id<"presenceLeases">,
  now: number,
): Promise<boolean> {
  if ((await ctx.db.get("presenceLeases", leaseId)) === null) return false;
  await ctx.db.patch("presenceLeases", leaseId, {
    expiresAt: now + PRESENCE_LEASE_MS,
  });
  return true;
}

export async function closeSession(
  ctx: WriteCtx,
  leaseId: Id<"presenceLeases">,
): Promise<void> {
  const lease = await ctx.db.get("presenceLeases", leaseId);
  if (lease === null) return;
  await ctx.db.delete("presenceLeases", leaseId);
  // Already gone when its user was deleted or merged.
  if ((await ctx.db.get("presenceSessions", lease.sessionId)) !== null) {
    await ctx.db.delete("presenceSessions", lease.sessionId);
  }
}

// Closes the session if its lease has lapsed, and otherwise checks again when
// it next could.
export async function expireSession(
  ctx: WriteCtx,
  leaseId: Id<"presenceLeases">,
  now: number,
): Promise<void> {
  const lease = await ctx.db.get("presenceLeases", leaseId);
  if (lease === null) return;
  if (lease.expiresAt <= now) {
    await closeSession(ctx, leaseId);
    return;
  }
  await ctx.scheduler.runAfter(
    lease.expiresAt - now,
    internal.presence._expire,
    { leaseId },
  );
}

export async function onlineIn(
  ctx: ReadCtx,
  roomId: Id<"rooms">,
): Promise<Set<Id<"users">>> {
  const sessions = await ctx.db
    .query("presenceSessions")
    .withIndex("by_place_and_userId", (q) => q.eq("place", roomId))
    .take(MAX_SESSIONS);
  return new Set(sessions.map((session) => session.userId));
}

export async function isOnlineIn(
  ctx: ReadCtx,
  roomId: Id<"rooms">,
  userId: Id<"users">,
): Promise<boolean> {
  const session = await ctx.db
    .query("presenceSessions")
    .withIndex("by_place_and_userId", (q) =>
      q.eq("place", roomId).eq("userId", userId),
    )
    .first();
  return session !== null;
}

export async function placesOf(
  ctx: ReadCtx,
  userId: Id<"users">,
): Promise<Place[]> {
  const sessions = await ctx.db
    .query("presenceSessions")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .take(MAX_SESSIONS);
  return [...new Set(sessions.map((session) => session.place))];
}
