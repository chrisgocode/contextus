import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import { type Account, accountOf } from "./account";

// The response stays open until this settles, and by then the browser is close
// to having its own answer.
export const SERVER_ACCOUNT_LIMIT_MS = 1000;

/**
 * Reads what the home header offers for the page's first HTML. Only a viewer
 * with an auth token costs a query. Resolves to null when Convex is slow or
 * fails, which leaves it to the browser. Never rejects.
 */
export async function loadServerAccount(): Promise<Account> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const token = await convexAuthNextjsToken();
    if (token === undefined) return { kind: "signIn" };
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, SERVER_ACCOUNT_LIMIT_MS, null);
    });
    return accountOf(
      await Promise.race([fetchQuery(api.users.getUser, {}, { token }), late]),
    );
  } catch (err) {
    console.error("Could not read the viewer for the home header.", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
