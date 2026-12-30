"use client";

import { useConvex } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { roomPath } from "@/lib/room-code";

// Lets a Room open from Home without its page, code and data each waiting for
// the one before. All of it is best-effort: whatever isn't here in time, or
// fails, loads during the navigation as usual.

// Room codes never contain a 0, so this is no Room's page. The page's code is
// the same for every Room, and its server response holds no Room data.
const ANY_ROOM = "/r/0";

/**
 * Downloads the Room page's code. It waits for auth to settle, so it doesn't
 * compete with what the current page still has to load.
 */
export function usePreloadRoomPage(isAuthLoading: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (isAuthLoading) return;
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean };
    };
    if (connection?.saveData) return;
    router.prefetch(ANY_ROOM, { kind: "full" });
  }, [isAuthLoading, router]);
}

/** Returns a function that starts loading a Room the viewer is about to open. */
export function usePreloadRoom() {
  const convex = useConvex();
  return useCallback(
    (code: string) =>
      convex.prewarmQuery({ query: api.rooms.getByCode, args: { code } }),
    [convex],
  );
}

/**
 * Returns a function to call with a code as it is typed. Once it is complete,
 * its Room and page start loading before Join is pressed.
 */
export function usePreloadTypedRoom() {
  const router = useRouter();
  const preloadRoom = usePreloadRoom();
  return useCallback(
    (typed: string) => {
      const code = typed.toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) return;
      router.prefetch(roomPath(code), { kind: "full" });
      preloadRoom(code);
    },
    [preloadRoom, router],
  );
}
