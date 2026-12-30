import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { appError } from "./lib/errors";
import { findMembership, isLiveMembership } from "./lib/roomMembership";

type DbCtx = Pick<QueryCtx, "db" | "auth"> | Pick<MutationCtx, "db" | "auth">;

// The caller's user, or null when signed out. Convex Auth reads the user from
// the access token alone, so a token outlives its session by up to an hour, and
// the session row is checked here. Whatever ends a user (Guest expiry, a merge,
// deletion) must end their sessions first or in the same transaction: the user
// document isn't read, since every query, mutation and Guess would pay for it.
export async function getCurrentUserId(
  ctx: DbCtx,
): Promise<Id<"users"> | null> {
  const [userId, rawSessionId] = await Promise.all([
    getAuthUserId(ctx),
    getAuthSessionId(ctx),
  ]);
  if (userId === null || rawSessionId === null) return null;
  const sessionId = ctx.db.normalizeId("authSessions", rawSessionId);
  if (sessionId === null) return null;
  const session = await ctx.db.get("authSessions", sessionId);
  if (
    session === null ||
    session.userId !== userId ||
    session.expirationTime <= Date.now()
  ) {
    return null;
  }
  return userId;
}

export async function requireUser(ctx: DbCtx): Promise<Id<"users">> {
  const userId = await getCurrentUserId(ctx);
  if (userId === null) {
    throw appError("notAuthenticated");
  }
  return userId;
}

export async function requireRegisteredUser(ctx: DbCtx): Promise<Id<"users">> {
  const userId = await getCurrentUserId(ctx);
  if (userId === null) {
    throw appError("notAuthenticated");
  }
  const user = await ctx.db.get("users", userId);
  if (user === null || user.isAnonymous === true) {
    throw new ConvexError("Registered account required");
  }
  return userId;
}

type ByGame = { gameId: Id<"games"> };
type ByRoom = { roomId: Id<"rooms"> };

export type RoomAccess = {
  userId: Id<"users">;
  room: Doc<"rooms">;
  membership: Doc<"roomMembers">;
};

export type GameAccess = RoomAccess & {
  game: Doc<"games">;
};

async function loadByGame(
  ctx: DbCtx,
  { gameId }: ByGame,
): Promise<{
  userId: Id<"users"> | null;
  game: Doc<"games"> | null;
  room: Doc<"rooms"> | null;
}> {
  const [userId, game] = await Promise.all([
    getCurrentUserId(ctx),
    ctx.db.get("games", gameId),
  ]);
  const room = game === null ? null : await ctx.db.get("rooms", game.roomId);
  return { userId, game, room };
}

async function loadByRoom(
  ctx: DbCtx,
  { roomId }: ByRoom,
): Promise<{ userId: Id<"users"> | null; room: Doc<"rooms"> | null }> {
  const [userId, room] = await Promise.all([
    getCurrentUserId(ctx),
    ctx.db.get("rooms", roomId),
  ]);
  return { userId, room };
}

// A Host who has left the room keeps no Host privileges.
async function requireHost(
  ctx: DbCtx,
  room: Doc<"rooms">,
  userId: Id<"users">,
): Promise<Doc<"roomMembers">> {
  const membership =
    room.hostUserId === userId
      ? await findMembership(ctx, room._id, userId)
      : null;
  if (membership === null) throw appError("hostOnly");
  return membership;
}

export async function requireMemberByGame(
  ctx: DbCtx,
  args: ByGame,
): Promise<GameAccess> {
  const { userId, game, room } = await loadByGame(ctx, args);
  if (userId === null) throw appError("notAuthenticated");
  if (game === null) throw appError("gameNotFound");
  if (room === null) throw appError("roomNotFound");
  const membership = await findMembership(ctx, room._id, userId);
  if (membership === null) throw appError("notMember");
  return { userId, room, membership, game };
}

export async function tryMemberByGame(
  ctx: DbCtx,
  args: ByGame,
): Promise<GameAccess | null> {
  const { userId, game, room } = await loadByGame(ctx, args);
  if (userId === null || game === null || room === null) return null;
  const membership = await findMembership(ctx, room._id, userId);
  if (membership === null) return null;
  return { userId, room, membership, game };
}

export async function tryMemberByRoom(
  ctx: DbCtx,
  args: ByRoom,
): Promise<RoomAccess | null> {
  const { userId, room } = await loadByRoom(ctx, args);
  if (userId === null || room === null) return null;
  const membership = await findMembership(ctx, room._id, userId);
  if (membership === null) return null;
  return { userId, room, membership };
}

export async function requireHostByGame(
  ctx: DbCtx,
  args: ByGame,
): Promise<GameAccess> {
  const { userId, game, room } = await loadByGame(ctx, args);
  if (userId === null) throw appError("notAuthenticated");
  if (game === null) throw appError("gameNotFound");
  if (room === null) throw appError("roomNotFound");
  const membership = await requireHost(ctx, room, userId);
  return { userId, room, membership, game };
}

export async function requireHostByRoom(
  ctx: DbCtx,
  args: ByRoom,
): Promise<RoomAccess> {
  const { userId, room } = await loadByRoom(ctx, args);
  if (userId === null) throw appError("notAuthenticated");
  if (room === null) throw appError("roomNotFound");
  const membership = await requireHost(ctx, room, userId);
  return { userId, room, membership };
}

// Turns and Pending requests need a live member. An ended Room keeps its
// in_progress Game so playAgain can resume it, and this freezes the Game
// until then.
function requireLive({ room, membership }: RoomAccess): void {
  if (!isLiveMembership(room, membership)) throw appError("roomNotFound");
}

export async function requireLiveMemberByGame(
  ctx: DbCtx,
  args: ByGame,
): Promise<GameAccess> {
  const access = await requireMemberByGame(ctx, args);
  requireLive(access);
  return access;
}

export async function requireLiveHostByGame(
  ctx: DbCtx,
  args: ByGame,
): Promise<GameAccess> {
  const access = await requireHostByGame(ctx, args);
  requireLive(access);
  return access;
}
