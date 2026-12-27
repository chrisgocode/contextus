"use client";

import { useQuery } from "convex/react";
import { usePresenceLease } from "@/app/_components/use-presence-lease";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Keeps the viewer present in the Room and says who else is. */
export function usePresenceSet(
  roomId: Id<"rooms">,
  viewerUserId: string | null,
): Set<string> {
  usePresenceLease(viewerUserId, roomId);
  return new Set(useQuery(api.presence.online, { roomId }));
}
