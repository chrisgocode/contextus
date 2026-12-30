import { convexAuthNextjsMiddleware } from "@convex-dev/auth/nextjs/server";
import {
  type NextFetchEvent,
  type NextRequest,
  NextResponse,
} from "next/server";

const authMiddleware = convexAuthNextjsMiddleware(undefined, {
  cookieConfig: { maxAge: 60 * 60 * 24 * 30 },
});

// Convex Auth clears the OAuth verifier on every token refresh. A late refresh
// must not erase the verifier from an in-progress Google sign-in.
function keepOAuthVerifier(response: Response) {
  const cookies = response.headers
    .getSetCookie()
    .filter(
      (cookie) => !/^(?:__Host-)?__convexAuthOAuthVerifier=/.test(cookie),
    );
  response.headers.delete("set-cookie");
  response.headers.delete("x-middleware-set-cookie");
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
}

// Next answers a malformed escape like `%E0%A4%A` with a 500 in routes that
// take a path parameter, before the route runs. Nothing has such an address, so
// these get the bare section's not-found page instead.
function malformedSection(pathname: string) {
  const section = /^\/(?:user|r|ingest)(?=\/)/.exec(pathname);
  if (section === null) return null;
  try {
    decodeURIComponent(pathname);
    return null;
  } catch {
    return section[0];
  }
}

export default async function proxy(
  request: NextRequest,
  event: NextFetchEvent,
) {
  const section = malformedSection(request.nextUrl.pathname);
  if (section !== null) {
    return NextResponse.rewrite(new URL(section, request.url));
  }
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
      if (response) keepOAuthVerifier(response);
      return response;
    }
  }
  const response = await authMiddleware(request, event);
  // Loading a page also refreshes a token that is about to expire. A redirect
  // is a finished code exchange, which has used up the verifier.
  if (
    response &&
    request.nextUrl.pathname !== "/api/auth" &&
    !response.headers.has("location")
  ) {
    keepOAuthVerifier(response);
  }
  return response;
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
    // Addresses the first one skips but that can hold a malformed escape.
    "/(user|r|ingest)/(.*%.*)",
  ],
};
