import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUserId, tryMemberByRoom } from "./access";
import {
  APP_PLACE,
  closeSession,
  expireSession,
  onlineIn,
  openSession,
  renewSession,
} from "./lib/presence";

// Marks the caller online: on a Room's page as one of its members, or without
// `roomId` as a registered user with Contextus open, for Friend status. Returns
// the lease the tab renews and closes, or null when the caller can't be there.
export const connect = mutation({
  args: { roomId: v.optional(v.id("rooms")) },
  handler: async (ctx, { roomId }): Promise<Id<"presenceLeases"> | null> => {
    if (roomId !== undefined) {
      const access = await tryMemberByRoom(ctx, { roomId });
      if (access === null) return null;
      return await openSession(ctx, access.userId, roomId, Date.now());
    }
    const userId = await getCurrentUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get("users", userId);
    if (user === null || user.isAnonymous === true) return null;
    return await openSession(ctx, userId, APP_PLACE, Date.now());
  },
});

// No access check on renew and disconnect: only the tab that connected knows
// its lease id, and all it can do is keep or end that one session.
export const renew = mutation({
  args: { leaseId: v.id("presenceLeases") },
  handler: async (ctx, { leaseId }) => {
    return await renewSession(ctx, leaseId, Date.now());
  },
});

export const disconnect = mutation({
  args: {
    leaseId: v.optional(v.id("presenceLeases")),
    // From tabs loaded before leases.
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, { leaseId }) => {
    if (leaseId !== undefined) await closeSession(ctx, leaseId);
    return null;
  },
});

// The users on a Room's page, for its members. Room ids appear in responses to
// non-members, so one isn't enough to see who is there.
export const online = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }): Promise<Id<"users">[]> => {
    const access = await tryMemberByRoom(ctx, { roomId });
    if (access === null) return [];
    return [...(await onlineIn(ctx, roomId))];
  },
});

export const _expire = internalMutation({
  args: { leaseId: v.id("presenceLeases") },
  handler: async (ctx, { leaseId }) => {
    await expireSession(ctx, leaseId, Date.now());
    return null;
  },
});

// Tabs loaded before leases still call the three functions below every 10
// seconds until they reload. These answer without touching the database, in the
// shape those tabs expect. Remove them, and `sessionToken` above, once no such
// tab can be open.
export const heartbeat = mutation({
  args: {
    roomId: v.string(),
    userId: v.string(),
    sessionId: v.string(),
    interval: v.number(),
  },
  handler: async () => ({ roomToken: "", sessionToken: "" }),
});

export const appHeartbeat = mutation({
  args: { sessionId: v.string(), interval: v.number() },
  handler: async () => null,
});

export const list = query({
  args: { roomToken: v.string() },
  handler: async () => [],
});
