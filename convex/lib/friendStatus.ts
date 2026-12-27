// Friend status module: what a Friend shows as, from where they are present.
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { APP_PLACE, type Place, placesOf } from "./presence";
import { isLiveMember, lastRoomActivityAt } from "./roomMembership";

export type FriendStatus =
  | { kind: "online" }
  | { kind: "inRoom"; code: string }
  | { kind: "offline" };

type StatusCtx = Pick<QueryCtx, "db">;

export function onlineFirst(a: FriendStatus, b: FriendStatus): number {
  return Number(a.kind === "offline") - Number(b.kind === "offline");
}

export async function statusOf(
  ctx: StatusCtx,
  friend: Doc<"users">,
): Promise<FriendStatus> {
  if (friend.appearOffline === true) return { kind: "offline" };
  const places = await placesOf(ctx, friend._id);
  const room = await mostRecentlyActiveRoom(ctx, friend._id, places);
  if (room !== null) return { kind: "inRoom", code: room.code };
  return places.includes(APP_PLACE) ? { kind: "online" } : { kind: "offline" };
}

async function mostRecentlyActiveRoom(
  ctx: StatusCtx,
  userId: Id<"users">,
  places: Place[],
): Promise<Doc<"rooms"> | null> {
  const present = await Promise.all(
    places.map(async (place) => {
      if (place === APP_PLACE) return null;
      const room = await ctx.db.get("rooms", place);
      return room !== null && (await isLiveMember(ctx, room, userId))
        ? room
        : null;
    }),
  );
  const rooms = present.filter((room) => room !== null);
  // Activity changes while people play, so only read it to break a tie.
  if (rooms.length <= 1) return rooms[0] ?? null;
  const activity = await Promise.all(
    rooms.map((room) => lastRoomActivityAt(ctx, room._id)),
  );
  return rooms[activity.indexOf(Math.max(...activity))];
}
