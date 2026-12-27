"use client";

import { useConvex, useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PRESENCE_RENEW_MS } from "@/convex/lib/presenceTiming";

const RETRY_MS = 10_000;
// How long a hidden tab stays on a Room's page, so looking something up in
// another tab doesn't take the player offline and back.
export const HIDDEN_GRACE_MS = 60_000;

/**
 * Keeps `userId` online while the calling component is mounted: on a Room's
 * page given `roomId`, and otherwise as having Contextus open. Does nothing
 * while `userId` is null.
 *
 * Opens one session, renews its lease every few minutes, and closes it on
 * unmount or when the page goes away. A Room's session also closes once its tab
 * has been hidden for a while; an app-wide one stays, so a background tab still
 * counts as open.
 */
export function usePresenceLease(
  userId: string | null,
  roomId?: Id<"rooms">,
): void {
  const connect = useMutation(api.presence.connect);
  const renew = useMutation(api.presence.renew);
  const disconnect = useMutation(api.presence.disconnect);
  const convexUrl = useConvex().url;

  useEffect(() => {
    if (userId === null) return;
    // Each open stretch of the session. Results that arrive for an earlier one
    // are released instead of adopted.
    let stretch = 0;
    let open = false;
    let leaseId: Id<"presenceLeases"> | null = null;
    let dueAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

    const release = (id: Id<"presenceLeases">) => {
      void disconnect({ leaseId: id }).catch(() => {});
    };
    const beatAfter = (ms: number) => {
      clearTimeout(timer);
      dueAt = Date.now() + ms;
      timer = setTimeout(() => void beat(), ms);
    };
    const beat = async () => {
      const startedIn = stretch;
      // Runs again only once this one settles, so a tab never opens two.
      clearTimeout(timer);
      dueAt = Infinity;
      let next = PRESENCE_RENEW_MS;
      try {
        const held = leaseId;
        if (held === null || !(await renew({ leaseId: held }))) {
          if (startedIn !== stretch) return;
          leaseId = null;
          const opened = await connect(roomId === undefined ? {} : { roomId });
          if (startedIn !== stretch) {
            if (opened !== null) release(opened);
            return;
          }
          leaseId = opened;
        }
      } catch {
        next = RETRY_MS;
      }
      if (startedIn === stretch) beatAfter(next);
    };

    const start = () => {
      if (open) return;
      open = true;
      stretch++;
      void beat();
    };
    const stop = (send: (id: Id<"presenceLeases">) => void) => {
      if (!open) return;
      open = false;
      stretch++;
      clearTimeout(timer);
      const held = leaseId;
      leaseId = null;
      if (held !== null) send(held);
    };

    const onVisibility = () => {
      clearTimeout(hiddenTimer);
      if (document.hidden) {
        if (roomId !== undefined) {
          hiddenTimer = setTimeout(() => stop(release), HIDDEN_GRACE_MS);
        }
      } else if (!open) start();
      // A suspended tab's timers stop, so its lease may have lapsed.
      else if (Date.now() >= dueAt) void beat();
    };
    const onPageHide = () => {
      clearTimeout(hiddenTimer);
      // Requests from a closing page are dropped, except beacons.
      stop((id) => {
        navigator.sendBeacon(
          `${convexUrl}/api/mutation`,
          new Blob(
            [
              JSON.stringify({
                path: "presence:disconnect",
                args: { leaseId: id },
              }),
            ],
            { type: "application/json" },
          ),
        );
      });
    };

    start();
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    // A page can come back from the back/forward cache.
    window.addEventListener("pageshow", start);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", start);
      clearTimeout(hiddenTimer);
      stop(release);
    };
  }, [userId, roomId, connect, renew, disconnect, convexUrl]);
}
