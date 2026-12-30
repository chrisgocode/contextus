"use client";

// Loads the page's code before anything on the page hydrates. Convex Auth
// settles as soon as the providers above hydrate, and if React can't hydrate
// the Room right then, it throws away the server's HTML and shows the skeleton
// again.
import "../page";
import { type ServerRoom, ServerRoomContext } from "./server-room";

export function ServerRoomProvider({
  room,
  children,
}: {
  room: Promise<ServerRoom | null> | null;
  children: React.ReactNode;
}) {
  return <ServerRoomContext value={room}>{children}</ServerRoomContext>;
}
