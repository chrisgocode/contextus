import { convexAuthNextjsMiddleware } from "@convex-dev/auth/nextjs/server";
import type { NextFetchEvent, NextRequest } from "next/server";

const authMiddleware = convexAuthNextjsMiddleware(undefined, {
  cookieConfig: { maxAge: 60 * 60 * 24 * 30 },
});

export default async function proxy(
  request: NextRequest,
  event: NextFetchEvent,
) {
  if (request.method === "POST" && request.nextUrl.pathname === "/api/auth") {
    const body = await request
      .clone()
      .json()
      .catch(() => null);
    if (
      body?.action === "auth:signIn" &&
      body.args?.refreshToken !== undefined
    ) {
      const response = await authMiddleware(request, event);
      // Convex Auth clears the OAuth verifier on every token refresh. A late
      // refresh must not erase the verifier from an in-progress Google sign-in.
      if (response) {
        const cookies = response.headers
          .getSetCookie()
          .filter(
            (cookie) => !/^(?:__Host-)?__convexAuthOAuthVerifier=/.test(cookie),
          );
        response.headers.delete("set-cookie");
        response.headers.delete("x-middleware-set-cookie");
        for (const cookie of cookies)
          response.headers.append("set-cookie", cookie);
      }
      return response;
    }
  }
  return authMiddleware(request, event);
}

export const config = {
  // The following matcher runs middleware on all routes except static assets,
  // content-only pages, the version check every open tab polls, and the
  // Sentry and PostHog tunnels. None of those use auth or are OAuth landing pages, so
  // skipping them saves a middleware hop. The session check must not refresh
  // the token (see its route).
  matcher: [
    "/((?!.*\\..*|_next|how-to-play|word-games-with-friends|games-like-contexto|opengraph-image|privacy|monitoring|ingest|api/version|api/auth/session).*)",
    "/",
    "/api/((?!version$|auth/session$).*)",
  ],
};
