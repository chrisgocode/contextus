import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, mutation, query } from "./_generated/server";
import {
  getCurrentUserId,
  requireHostByRoom,
  requireRegisteredUser,
  requireUser,
} from "./access";
import { generateRoomCode } from "./lib/code";
import { appError } from "./lib/errors";
import { track } from "./analytics";
import { loadPlayers } from "./lib/player";
import { MAX_INVITES_AT_ONCE } from "./lib/inviteLimits";
import { invite } from "./lib/invites";
import { enforceRateLimit } from "./lib/rateLimits";
import {
  admit,
  closeRoom,
  depart,
  findMembership,
  openRoom,
  reopenRoom,
  trackJoin,
} from "./lib/roomMembership";

const MAX_CODE_RETRIES = 10;
// ponytail: scans 100 memberships; add a per-user recent-group index if users outgrow it.
const MAX_RECENT_MEMBERSHIPS = 100;
// listMine ranks at most this many of the newest active memberships. Idle
// rooms end after 30 minutes, so hitting this needs 50+ live rooms at once.
const MAX_ACTIVE_MEMBERSHIPS = 50;

async function generateUniqueRoomCode(ctx: Pick<MutationCtx, "db">) {
  for (let i = 0; i < MAX_CODE_RETRIES; i++) {
    const candidate = generateRoomCode();
    const existing = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", candidate))
      .unique();
    if (existing === null) return candidate;
  }
  throw new ConvexError("Could not generate unique room code");
}

// Given Friends to invite, this is Play with friends: the Room and every
// Invite land together, or nothing does.
export const create = mutation({
  args: { invite: v.optional(v.array(v.id("users"))) },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    const friendIds =
      args.invite === undefined ? [] : [...new Set(args.invite)];
    if (args.invite !== undefined) {
      const user = await ctx.db.get("users", userId);
      if (user === null || user.isAnonymous === true) {
        throw appError("friendsNeedAccount");
      }
      if (friendIds.length === 0) throw appError("noFriendsPicked");
      if (friendIds.length > MAX_INVITES_AT_ONCE) {
        throw appError("tooManyFriendsPicked");
      }
    }
    await enforceRateLimit(ctx, "createRoom", userId);
    const code = await generateUniqueRoomCode(ctx);
    const now = Date.now();
    const roomId = await openRoom(ctx, { code, hostUserId: userId }, now);
    for (const friendId of friendIds) {
      await invite(ctx, userId, friendId, roomId, now);
    }
    await track(ctx, userId, {
      name: "room_created",
      properties: { room_id: roomId, invited_count: friendIds.length },
    });
    return { code, roomId };
  },
});

export const join = mutation({
  args: { code: v.string(), via: v.optional(v.literal("friend_status")) },
  handler: async (ctx, { code, via }) => {
    const userId = await requireUser(ctx);
    const normalized = code.toUpperCase().trim();
    const room = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", normalized))
      .unique();
    if (room === null || room.status !== "active") {
      throw appError("roomNotFound");
    }
    if (await admit(ctx, room._id, userId, Date.now())) {
      await trackJoin(ctx, room._id, userId, via ?? "code");
    }
    return { roomId: room._id };
  },
});

export const leave = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const userId = await requireUser(ctx);
    const { wasMember, hostMoved, roomEnded } = await depart(
      ctx,
      roomId,
      { reason: "left", userId },
      Date.now(),
    );
    if (wasMember) {
      await track(ctx, userId, {
        name: "room_left",
        properties: {
          room_id: roomId,
          host_moved: hostMoved,
          room_ended: roomEnded,
        },
      });
    }
    return null;
  },
});

export const endRoom = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const { userId, room } = await requireHostByRoom(ctx, { roomId });
    if (room.status !== "active") return null;
    const members = await closeRoom(ctx, roomId);
    await track(ctx, userId, {
      name: "room_ended",
      properties: { room_id: roomId, member_count: members.length },
    });
    return null;
  },
});

export const playAgain = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const userId = await requireRegisteredUser(ctx);
    const room = await ctx.db.get("rooms", roomId);
    if (room === null) throw appError("roomNotFound");
    const membership = await findMembership(ctx, roomId, userId);
    if (membership === null) throw new ConvexError("Not a room member");
    if (room.status === "active") return { roomId, code: room.code };

    const members = await ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
      .take(101);
    if (members.length < 2) throw new ConvexError("Group not found");
    if (members.length > 100) throw new ConvexError("Room is too large");
    const users = await Promise.all(
      members.map((member) => ctx.db.get("users", member.userId)),
    );
    if (users.some((user) => user === null || user.isAnonymous === true)) {
      throw new ConvexError("Registered accounts required");
    }

    const code = await generateUniqueRoomCode(ctx);
    await reopenRoom(
      ctx,
      roomId,
      { code, hostUserId: userId },
      members,
      Date.now(),
    );
    return { roomId, code };
  },
});

export const getByCode = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const normalized = code.toUpperCase().trim();
    const room = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", normalized))
      .unique();
    if (room === null) return null;
    const viewerId = await getCurrentUserId(ctx);
    const viewerMembership =
      viewerId === null ? null : await findMembership(ctx, room._id, viewerId);
    // A guest merge moves the membership to the account before it ends the
    // Guest's session, so a Guest still here hasn't left.
    const viewerIsMerging =
      viewerId !== null &&
      viewerMembership === null &&
      (await ctx.db
        .query("guestMerges")
        .withIndex("by_guest_user", (q) => q.eq("guestUserId", viewerId))
        .first()) !== null;
    const members =
      viewerMembership === null
        ? []
        : await ctx.db
            .query("roomMembers")
            .withIndex("by_room_user", (q) => q.eq("roomId", room._id))
            .collect();
    const players = await loadPlayers(
      ctx,
      members.map((m) => m.userId),
    );
    const memberDocs = members.map((m) => ({
      userId: m.userId,
      player: players.get(m.userId)!,
      joinedAt: m.joinedAt,
      isHost: m.userId === room.hostUserId,
    }));
    memberDocs.sort((a, b) => a.joinedAt - b.joinedAt);
    return {
      room,
      members: memberDocs,
      viewerUserId: viewerId,
      viewerIsMerging,
      isViewerHost: viewerId !== null && viewerId === room.hostUserId,
    };
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getCurrentUserId(ctx);
    if (userId === null) return [];
    // Memberships created before the `active` flag have no value; newer
    // writes always set it, so that set can't grow.
    const byActive = (active: true | undefined) =>
      ctx.db
        .query("roomMembers")
        .withIndex("by_user_and_active", (q) =>
          q.eq("userId", userId).eq("active", active),
        )
        .order("desc")
        .take(MAX_ACTIVE_MEMBERSHIPS);
    const memberships = (
      await Promise.all([byActive(true), byActive(undefined)])
    ).flat();
    const fetched = await Promise.all(
      memberships.map((m) => ctx.db.get("rooms", m.roomId)),
    );
    const rooms = fetched.filter(
      (r): r is Doc<"rooms"> => r !== null && r.status === "active",
    );
    const activities = await Promise.all(
      rooms.map((r) =>
        ctx.db
          .query("roomActivity")
          .withIndex("by_room", (q) => q.eq("roomId", r._id))
          .unique(),
      ),
    );
    const withActivity = rooms.map((r, i) => ({
      room: r,
      lastActivityAt: activities[i]?.lastActivityAt ?? 0,
    }));
    withActivity.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    return withActivity.slice(0, 10).map((w) => w.room);
  },
});

export const listRecentGroups = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireRegisteredUser(ctx);
    const memberships = await ctx.db
      .query("roomMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(MAX_RECENT_MEMBERSHIPS);
    // Members come first because they rule out solo Rooms and Rooms with a
    // Guest, whose Room and activity then never need reading.
    const memberRows = (
      await Promise.all(
        memberships.map(({ roomId }) =>
          ctx.db
            .query("roomMembers")
            .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
            .take(101),
        ),
      )
    ).filter((rows) => rows.length >= 2 && rows.length <= 100);
    const players = await loadPlayers(
      ctx,
      memberRows.flat().map((member) => member.userId),
    );
    const groups = memberRows.filter((rows) =>
      rows.every(({ userId }) => {
        const player = players.get(userId)!;
        return player.exists && !player.isGuest;
      }),
    );
    const rooms = await Promise.all(
      groups.map(async (rows) => {
        const { roomId } = rows[0];
        const [room, activity] = await Promise.all([
          ctx.db.get("rooms", roomId),
          ctx.db
            .query("roomActivity")
            .withIndex("by_room", (q) => q.eq("roomId", roomId))
            .unique(),
        ]);
        if (room === null) return null;
        return {
          roomId,
          lastActivityAt: activity?.lastActivityAt ?? room._creationTime,
          members: rows
            .map(({ userId, joinedAt }) => ({
              userId,
              player: players.get(userId)!,
              joinedAt,
            }))
            .sort((a, b) => a.joinedAt - b.joinedAt),
        };
      }),
    );
    const unique = new Map<string, NonNullable<(typeof rooms)[number]>>();
    for (const room of rooms
      .filter((candidate) => candidate !== null)
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)) {
      const participantKey = room.members
        .map((member) => member.userId)
        .sort()
        .join(":");
      if (!unique.has(participantKey)) unique.set(participantKey, room);
    }
    return [...unique.values()].slice(0, 3);
  },
});
