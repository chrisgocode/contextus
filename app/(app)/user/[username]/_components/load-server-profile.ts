import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import type { ServerProfile } from "./server-profile";

// The page can't start its own queries until this settles, so past this it is
// better off without an answer.
export const SERVER_PROFILE_LIMIT_MS = 1000;

/**
 * Reads a profile for the page's first HTML, as the viewer may see it. Resolves
 * to null when Convex is slow or any of the queries fails, which leaves it all
 * to the browser. Never rejects.
 */
export async function loadServerProfile(
  username: string,
): Promise<ServerProfile | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const token = await convexAuthNextjsToken();
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, SERVER_PROFILE_LIMIT_MS, null);
    });
    const answers = await Promise.race([
      Promise.all([
        fetchQuery(api.users.getByUsername, { username }, { token }),
        fetchQuery(api.users.getActivityGraph, { username }, { token }),
        fetchQuery(api.achievements.listForProfile, { username }, { token }),
      ]),
      late,
    ]);
    if (answers === null) return null;
    const [profile, activityGraph, achievementState] = answers;
    return {
      "users:getByUsername": profile,
      "users:getActivityGraph": activityGraph,
      "achievements:listForProfile": achievementState,
    };
  } catch (err) {
    console.error("Could not read the profile for its first HTML.", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
