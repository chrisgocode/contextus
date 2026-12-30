import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import type { ServerRoom } from "./server-room";

// The page can't start its own queries until this settles, so past this it is
// better off without an answer.
export const SERVER_ROOM_LIMIT_MS = 1000;

/**
 * Reads the Room for the page's first HTML: the join prompt's data for a
 * signed-out visitor, or the Room and its Game for a member. Resolves to null
 * when the browser should work it out alone, as it does for anyone who still
 * has to join, for a token whose session is gone, and when Convex is slow or
 * fails. Never rejects.
 */
export async function loadServerRoom(code: string): Promise<ServerRoom | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, SERVER_ROOM_LIMIT_MS, undefined);
  });
  const inTime = <T>(query: Promise<T>) =>
    Promise.race([query, late]).catch((err: unknown) => {
      console.error("Could not read the Room for its first HTML.", err);
      return undefined;
    });
  try {
    const token = await convexAuthNextjsToken();
    const isAuthenticated = token !== undefined;
    const data = await inTime(
      fetchQuery(api.rooms.getByCode, { code }, { token }),
    );
    if (data === undefined) return null;
    if (data === null || !isAuthenticated)
      return { code, isAuthenticated, data };
    // Only members are sent the member list.
    if (data.members.length === 0) return null;
    const activeGame = await inTime(
      fetchQuery(api.games.getActive, { roomId: data.room._id }, { token }),
    );
    if (!activeGame) return { code, isAuthenticated, data };
    const guesses = await inTime(
      fetchQuery(
        api.guesses.since,
        { gameId: activeGame._id, after: 0 },
        { token },
      ),
    );
    return {
      code,
      isAuthenticated,
      data,
      activeGame,
      guesses: guesses?.isDone ? guesses : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}
