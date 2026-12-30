"use client";

import { useQuery } from "convex/react";
import { createContext, Suspense, use, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { useUntilLive } from "@/lib/use-until-live";

export type ActiveRoom = { _id: string; code: string };

const ServerRoomsContext = createContext<Promise<ActiveRoom[] | null> | null>(
  null,
);

export function ServerRoomsProvider({
  rooms,
  children,
}: {
  rooms: Promise<ActiveRoom[] | null> | null;
  children: React.ReactNode;
}) {
  return <ServerRoomsContext value={rooms}>{children}</ServerRoomsContext>;
}

// As in AccountControl: going back to Home can replay the payload it first
// loaded with, so only the first Home of a page load may use it.
let spent = false;

/** The active Rooms the viewer can return to. */
export function ActiveRooms({
  isLoading,
  isAuthenticated,
}: {
  isLoading: boolean;
  isAuthenticated: boolean;
}) {
  // Subscribed out here, so waiting for the server doesn't delay it.
  const mine = useQuery(api.rooms.listMine, isAuthenticated ? {} : "skip");
  const live = isAuthenticated ? mine : [];
  return (
    // Only this waits for the server's answer. The rest of Home doesn't.
    <Suspense fallback={null}>
      <RoomList live={isLoading ? undefined : live} />
    </Suspense>
  );
}

function RoomList({ live }: { live: ActiveRoom[] | undefined }) {
  const pending = use(ServerRoomsContext);
  const ready = live !== undefined;
  // Don't wait for the server once the browser has its own answer.
  const sent = ready || spent || pending === null ? null : use(pending);
  // Kept, because a router refresh replaces the server's answer with none.
  const [server] = useState(sent);
  useEffect(
    () => () => {
      spent = true;
    },
    [],
  );

  const rooms = useUntilLive(server ?? [], live ?? [], ready);

  if (rooms.length === 0) return null;
  return (
    <section className="rounded-lg border p-6 flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Your active rooms</h2>
      <ul className="flex flex-col gap-3">
        {rooms.map((r) => (
          <li
            key={r._id}
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="border-l-2 border-primary/70 pl-3 font-mono text-base tracking-widest">
              {r.code}
            </span>
            <Button asChild className="h-11 w-full sm:w-auto sm:min-w-36">
              {/* A plain link, so it works before the page's JavaScript has loaded. */}
              <a href={`/r/${r.code}`}>Join</a>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
