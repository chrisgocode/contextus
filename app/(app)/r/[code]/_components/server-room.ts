"use client";

import type { FunctionReturnType } from "convex/server";
import { createContext, use, useEffect, useState } from "react";
import type { api } from "@/convex/_generated/api";

/** The Room as the server read it while answering a page load. */
export type ServerRoom = {
  code: string;
  isAuthenticated: boolean;
  data: FunctionReturnType<typeof api.rooms.getByCode>;
  // Only a Game in progress. Without one the page shows a calendar of the
  // viewer's own days, which the server can't know.
  activeGame?: NonNullable<FunctionReturnType<typeof api.games.getActive>>;
  // That Game's whole guess log, unless it is too long for one page.
  guesses?: FunctionReturnType<typeof api.guesses.since>;
};

export const ServerRoomContext =
  createContext<Promise<ServerRoom | null> | null>(null);

// Going back to a Room page can replay the payload it first loaded with. That
// Room may have changed since, or the viewer may have signed in, so only the
// first Room page of a page load may use it.
let spent = false;

/**
 * The Room the server sent with this page, if any, fixed for as long as the
 * calling component is mounted. Suspends until the server has answered, which
 * keeps the Room skeleton up meanwhile.
 */
export function useServerRoom(): ServerRoom | null {
  const pending = use(ServerRoomContext);
  const sent = pending === null || spent ? null : use(pending);
  const [room] = useState(sent);
  useEffect(
    () => () => {
      spent = true;
    },
    [],
  );
  return room;
}
