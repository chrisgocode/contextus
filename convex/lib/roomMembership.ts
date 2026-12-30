// Room membership module: who is in a Room, who hosts it, and how both
// change. Nothing else writes `roomMembers`, `rooms.hostUserId`,
// `rooms.status` or `roomActivity`.
//
// The Host invariant holds after every function here: the Host is a live
// member, or the Room is ended.
import { type JoinSource, track } from "../analytics";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import { latestGuess } from "./guessLog";
import { endInvite, endInvitesForRoom } from "./invites";
import { withdrawAllFor } from "./pendingRequests";
import { isOnlineIn, onlineIn } from "./presence";

type ReadCtx = Pick<QueryCtx, "db">;
type WriteCtx = Pick<MutationCtx, "db">;

// A Room nobody is online in ends after this long without activity.
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

const MAX_GUEST_ACTIVE_ROOMS = 3;

// How far a Room's recorded activity may lag behind its latest Guess.
export const GUESS_ACTIVITY_INTERVAL_MS = 5 * 60 * 1000;

export async function findMembership(
  ctx: ReadCtx,
  roomId: Id<"rooms">,
  userId: Id<"users">,
): Promise<Doc<"roomMembers"> | null> {
  return await ctx.db
    .query("roomMembers")
    .withIndex("by_room_user", (q) =>
      q.eq("roomId", roomId).eq("userId", userId),
    )
    .unique();
}

// Effective membership includes the Room's status, not just the row's flag.
// Retained memberships can read an ended Room and are restored by reopenRoom.
// Missing `active` remains live in active Rooms until #172's backfill lands.
type MembershipState = "absent" | "retained" | "inactive" | "live";

function membershipState(
  room: Doc<"rooms">,
  membership: Doc<"roomMembers"> | null,
): MembershipState {
  if (membership === null) return "absent";
  if (room.status === "ended") return "retained";
  return membership.active === false ? "inactive" : "live";
}

function canHost(state: MembershipState): boolean {
  return state === "live" || state === "retained";
}

export function isLiveMembership(
  room: Doc<"rooms">,
  membership: Doc<"roomMembers"> | null,
): boolean {
  return membershipState(room, membership) === "live";
}

export async function isLiveMember(
  ctx: ReadCtx,
  room: Doc<"rooms">,
  userId: Id<"users">,
): Promise<boolean> {
  if (room.status !== "active") return false;
  return isLiveMembership(room, await findMembership(ctx, room._id, userId));
}

// When the Room was last active, for ordering Rooms. It can lag behind a Game's
// Guesses by up to GUESS_ACTIVITY_INTERVAL_MS.
export async function lastRoomActivityAt(
  ctx: ReadCtx,
  roomId: Id<"rooms">,
): Promise<number> {
  const activity = await ctx.db
    .query("roomActivity")
    .withIndex("by_room", (q) => q.eq("roomId", roomId))
    .unique();
  return activity?.lastActivityAt ?? 0;
}

export async function touchRoomActivity(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  now: number,
): Promise<void> {
  const existing = await ctx.db
    .query("roomActivity")
    .withIndex("by_room", (q) => q.eq("roomId", roomId))
    .unique();
  if (existing === null) {
    await ctx.db.insert("roomActivity", { roomId, lastActivityAt: now });
  } else {
    await ctx.db.patch("roomActivity", existing._id, { lastActivityAt: now });
  }
}

// Records a Guess at `now` as Room activity, given when the Game's previous one
// landed. Writes once per interval of play: the first Guess of each interval
// moves the recorded time, and the rest are within it.
export async function noteGuessActivity(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  previousAt: number | null,
  now: number,
): Promise<void> {
  const interval = (at: number) => Math.floor(at / GUESS_ACTIVITY_INTERVAL_MS);
  if (previousAt !== null && interval(previousAt) === interval(now)) return;
  await touchRoomActivity(ctx, roomId, now);
}

// Whether nothing has happened in the Room for the idle timeout. The latest
// Guess is only read when the recorded activity alone would end the Room.
async function isPastIdleTimeout(
  ctx: ReadCtx,
  roomId: Id<"rooms">,
  now: number,
): Promise<boolean> {
  if (now - (await lastRoomActivityAt(ctx, roomId)) <= IDLE_TIMEOUT_MS) {
    return false;
  }
  const game = await ctx.db
    .query("games")
    .withIndex("by_room_started", (q) => q.eq("roomId", roomId))
    .order("desc")
    .first();
  const guess = game === null ? null : await latestGuess(ctx, game._id);
  return guess === null || now - guess.createdAt > IDLE_TIMEOUT_MS;
}

async function requireGuestRoomSlot(ctx: ReadCtx, userId: Id<"users">) {
  const user = await ctx.db.get("users", userId);
  if (user?.isAnonymous !== true) return;
  const activeMemberships = await ctx.db
    .query("roomMembers")
    .withIndex("by_user_and_active", (q) =>
      q.eq("userId", userId).eq("active", true),
    )
    .take(MAX_GUEST_ACTIVE_ROOMS);
  if (activeMemberships.length >= MAX_GUEST_ACTIVE_ROOMS) {
    throw appError("guestRoomLimit");
  }
}

// Creates an active Room with its Host as the first member.
export async function openRoom(
  ctx: WriteCtx,
  room: { code: string; hostUserId: Id<"users"> },
  now: number,
): Promise<Id<"rooms">> {
  await requireGuestRoomSlot(ctx, room.hostUserId);
  const roomId = await ctx.db.insert("rooms", { ...room, status: "active" });
  await ctx.db.insert("roomMembers", {
    roomId,
    userId: room.hostUserId,
    joinedAt: now,
    active: true,
  });
  await touchRoomActivity(ctx, roomId, now);
  return roomId;
}

// Adds the user to an active Room, ending any Invite they had to it however
// they came in. Returns false when they were already in.
export async function admit(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  userId: Id<"users">,
  now: number,
): Promise<boolean> {
  await endInvite(ctx, roomId, userId);
  const existing = await findMembership(ctx, roomId, userId);
  if (existing === null) {
    await requireGuestRoomSlot(ctx, userId);
    await ctx.db.insert("roomMembers", {
      roomId,
      userId,
      joinedAt: now,
      active: true,
    });
  }
  await touchRoomActivity(ctx, roomId, now);
  return existing === null;
}

// Records that `userId` joined, after `admit` let them in, whichever way
// they came.
export async function trackJoin(
  ctx: Pick<MutationCtx, "db" | "scheduler">,
  roomId: Id<"rooms">,
  userId: Id<"users">,
  via: JoinSource,
): Promise<void> {
  // Capped like playAgain's Room size limit; 101 means "over 100".
  const memberCount = (
    await ctx.db
      .query("roomMembers")
      .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
      .take(101)
  ).length;
  await track(ctx, userId, {
    name: "room_joined",
    properties: { room_id: roomId, member_count: memberCount, via },
  });
}

// Room status and membership `active` flags move together: an ended Room
// holds no active memberships, and reopening one restores them all.

// Returns the memberships it deactivated.
export async function closeRoom(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
): Promise<Doc<"roomMembers">[]> {
  await ctx.db.patch("rooms", roomId, { status: "ended" });
  await endInvitesForRoom(ctx, roomId);
  const members = await ctx.db
    .query("roomMembers")
    .withIndex("by_room_user", (q) => q.eq("roomId", roomId))
    .collect();
  for (const member of members) {
    await ctx.db.patch("roomMembers", member._id, { active: false });
  }
  return members;
}

// `members` is every membership of the ended Room, and `next.hostUserId` is
// one of them.
export async function reopenRoom(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  next: { code: string; hostUserId: Id<"users"> },
  members: Doc<"roomMembers">[],
  now: number,
): Promise<void> {
  await ctx.db.patch("rooms", roomId, { ...next, status: "active" });
  for (const member of members) {
    await ctx.db.patch("roomMembers", member._id, { active: true });
  }
  await seatHost(ctx, roomId, next.hostUserId);
  await touchRoomActivity(ctx, roomId, now);
}

// Why a Room may need a new Host:
// - `left`: the member left the Room.
// - `expired`: the member was a Guest who expired.
// - `merged`: the member was a Guest who signed in. Their membership, and
//   the Host if they held it, move to the account `into`.
// - `idle`: nobody left, but the Host, or everyone, has gone offline.
export type Departure =
  | { reason: "left" | "expired"; userId: Id<"users"> }
  | { reason: "merged"; userId: Id<"users">; into: Id<"users"> }
  | { reason: "idle" };

export type DepartureOutcome = {
  wasMember: boolean;
  // An active Room got a different Host and is still active.
  hostMoved: boolean;
  // An active Room ended.
  roomEnded: boolean;
  // Memberships read to pick a successor, for callers that batch departures
  // within transaction limits. Zero when the Host did not need replacing.
  membersScanned: number;
};

export async function depart(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  departure: Departure,
  now: number,
): Promise<DepartureOutcome> {
  const wasMember = await vacate(ctx, roomId, departure);
  const room = await ctx.db.get("rooms", roomId);
  if (room === null) {
    return { wasMember, hostMoved: false, roomEnded: false, membersScanned: 0 };
  }
  const { settled, membersScanned } = await settleHost(
    ctx,
    room,
    departure,
    now,
  );
  const wasActive = room.status === "active";
  const stillActive = wasActive && settled !== "ended";
  // Only a member acting in the Room counts as activity.
  if (departure.reason === "left" && wasMember && stillActive) {
    await touchRoomActivity(ctx, roomId, now);
  }
  return {
    wasMember,
    hostMoved: stillActive && settled === "moved",
    roomEnded: wasActive && !stillActive,
    membersScanned,
  };
}

// Takes the departing member's membership out of the Room. Returns whether
// they had one.
async function vacate(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  departure: Departure,
): Promise<boolean> {
  if (departure.reason === "idle") return false;
  const membership = await findMembership(ctx, roomId, departure.userId);
  if (departure.reason === "merged") {
    if (membership === null) return false;
    await endInvite(ctx, roomId, departure.into);
    const existing = await findMembership(ctx, roomId, departure.into);
    if (existing === null) {
      await ctx.db.patch("roomMembers", membership._id, {
        userId: departure.into,
      });
    } else {
      await ctx.db.patch("roomMembers", existing._id, {
        joinedAt: Math.min(existing.joinedAt, membership.joinedAt),
      });
      await ctx.db.delete("roomMembers", membership._id);
    }
    return true;
  }
  if (membership !== null) {
    await ctx.db.delete("roomMembers", membership._id);
  }
  await withdrawAllFor(ctx, { roomId, userId: departure.userId });
  return membership !== null;
}

// Host succession. The Host is replaced when they are no longer a live
// member, or, on an idle check, when they are offline while another member is
// online. The successor is the longest-standing live member who is online,
// or the longest-standing live member when nobody is. The Room ends when
// there is no successor, or when an idle check finds nobody online past the
// idle timeout.
async function settleHost(
  ctx: WriteCtx,
  room: Doc<"rooms">,
  departure: Departure,
  now: number,
): Promise<{ settled: "kept" | "moved" | "ended"; membersScanned: number }> {
  const active = room.status === "active";
  const idle = departure.reason === "idle";
  if (idle ? !active : room.hostUserId !== departure.userId) {
    return { settled: "kept", membersScanned: 0 };
  }

  let hostUserId = room.hostUserId;
  if (departure.reason === "merged") {
    hostUserId = departure.into;
    await seatHost(ctx, room._id, hostUserId);
  }
  const host = membershipState(
    room,
    await findMembership(ctx, room._id, hostUserId),
  );
  if (canHost(host) && !idle) {
    const moved = hostUserId !== room.hostUserId;
    return { settled: moved ? "moved" : "kept", membersScanned: 0 };
  }

  // Nearly every idle check ends here, without reading the other members.
  if (idle && canHost(host) && (await isOnlineIn(ctx, room._id, hostUserId))) {
    return { settled: "kept", membersScanned: 0 };
  }

  const memberships = await ctx.db
    .query("roomMembers")
    .withIndex("by_room_user", (q) => q.eq("roomId", room._id))
    .collect();
  const membersScanned = memberships.length;
  const candidates = memberships
    .filter((member) => canHost(membershipState(room, member)))
    .sort((a, b) => a.joinedAt - b.joinedAt);
  const online = active
    ? await onlineIn(ctx, room._id)
    : new Set<Id<"users">>();
  const decision = decideSuccession({
    roomStatus: room.status,
    event: departure,
    host: { userId: hostUserId, membership: host },
    candidates,
    online,
    // Only idle checks can end a populated Room for inactivity. A departure
    // still chooses a successor even when the last activity is old.
    idleDeadlinePassed:
      idle &&
      !candidates.some((member) => online.has(member.userId)) &&
      (await isPastIdleTimeout(ctx, room._id, now)),
  });
  switch (decision.kind) {
    case "keep":
      return { settled: "kept", membersScanned };
    case "close":
      await closeRoom(ctx, room._id);
      return { settled: "ended", membersScanned };
    case "seat":
      await seatHost(ctx, room._id, decision.userId);
      return { settled: "moved", membersScanned };
  }
}

type SuccessionSnapshot = {
  roomStatus: Doc<"rooms">["status"];
  event: Departure;
  host: { userId: Id<"users">; membership: MembershipState };
  // Oldest membership first, excluding inactive members of active Rooms.
  candidates: Doc<"roomMembers">[];
  online: ReadonlySet<Id<"users">>;
  idleDeadlinePassed: boolean;
};

type SuccessionDecision =
  | { kind: "keep" }
  | { kind: "close" }
  | { kind: "seat"; userId: Id<"users"> };

// Decide from one transaction's snapshot; only settleHost applies the writes.
// A returning seated Host wins over other online candidates. With nobody
// online, keep an eligible Host or seat the oldest eligible member. Ended
// Rooms may retain an absent Host when empty, but active Rooms must close.
function decideSuccession(snapshot: SuccessionSnapshot): SuccessionDecision {
  const { roomStatus, event, host, candidates, online, idleDeadlinePassed } =
    snapshot;
  const onlineCandidates = candidates.filter((member) =>
    online.has(member.userId),
  );
  if (
    event.reason === "idle" &&
    onlineCandidates.length === 0 &&
    idleDeadlinePassed
  ) {
    return { kind: "close" };
  }
  if (
    canHost(host.membership) &&
    (online.has(host.userId) || onlineCandidates.length === 0)
  ) {
    return { kind: "keep" };
  }
  const successor = onlineCandidates[0] ?? candidates[0];
  if (successor === undefined) {
    return { kind: roomStatus === "active" ? "close" : "keep" };
  }
  return { kind: "seat", userId: successor.userId };
}

// A Host answers Pending requests instead of asking, so the new Host's own
// requests go away.
async function seatHost(
  ctx: WriteCtx,
  roomId: Id<"rooms">,
  userId: Id<"users">,
) {
  await ctx.db.patch("rooms", roomId, { hostUserId: userId });
  await withdrawAllFor(ctx, { roomId, userId });
}
