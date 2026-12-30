import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import type { ActiveRoom } from "./ActiveRooms";
import { SERVER_ACCOUNT_LIMIT_MS } from "./load-server-account";

/**
 * Reads the viewer's active Rooms for the page's first HTML. Only a viewer
 * with an auth token costs a query. Resolves to null when Convex is slow or
 * fails, which leaves it to the browser. Never rejects.
 */
export async function loadServerRooms(): Promise<ActiveRoom[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const token = await convexAuthNextjsToken();
    if (token === undefined) return null;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, SERVER_ACCOUNT_LIMIT_MS, null);
    });
    const rooms = await Promise.race([
      fetchQuery(api.rooms.listMine, {}, { token }),
      late,
    ]);
    return rooms?.map(({ _id, code }) => ({ _id, code })) ?? null;
  } catch (err) {
    console.error("Could not read the viewer's active rooms for Home.", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
