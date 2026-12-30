import {
  convexAuthNextjsMiddleware,
  convexAuthNextjsToken,
} from "@convex-dev/auth/nextjs/server";
import { type NextFetchEvent, NextRequest, NextResponse } from "next/server";

const authMiddleware = convexAuthNextjsMiddleware(undefined, {
  cookieConfig: { maxAge: 60 * 60 * 24 * 30 },
});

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
  if (request.nextUrl.pathname === "/api/auth/stale") {
    return signOutStaleSession(request, event);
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

// A page whose session is gone asks to sign it out. Convex Auth's sign-out
// uses the auth cookie, which every tab shares, so once another tab has signed
// in it holds a different session. Sign out only when the cookie still holds
// the page's session; otherwise leave the cookie alone and let the page reload
// to pick it up. A sign-in response that lands between this check and the
// sign-out response still has its cookies cleared, since a response can't clear
// cookies conditionally; the page's delay before asking keeps that unlikely.
async function signOutStaleSession(
  request: NextRequest,
  event: NextFetchEvent,
) {
  if (request.method !== "POST") {
    return new Response("Invalid method", { status: 405 });
  }
  const body: unknown = await request.json().catch(() => null);
  const sessionId =
    typeof body === "object" && body !== null && "sessionId" in body
      ? body.sessionId
      : undefined;
  const cookieToken = await convexAuthNextjsToken();
  if (
    typeof sessionId !== "string" ||
    cookieToken === undefined ||
    sessionOf(cookieToken) !== sessionId
  ) {
    return new Response(null, { status: 204 });
  }
  return authMiddleware(
    new NextRequest(new URL("/api/auth", request.url), {
      method: "POST",
      body: JSON.stringify({ action: "auth:signOut" }),
    }),
    event,
  );
}

// Convex Auth access tokens carry `userId|sessionId` as their subject.
function sessionOf(token: string) {
  try {
    const payload: { sub?: unknown } = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    if (typeof payload.sub !== "string") return null;
    return payload.sub.split("|")[1] ?? null;
  } catch {
    return null;
  }
}

export const config = {
  // The following matcher runs middleware on all routes except static assets,
  // content-only pages, the version check every open tab polls, and the
  // Sentry and PostHog tunnels. None of those use auth or are OAuth landing pages, so
  // skipping them saves a middleware hop.
  matcher: [
    "/((?!.*\\..*|_next|how-to-play|word-games-with-friends|games-like-contexto|opengraph-image|privacy|monitoring|ingest|api/version).*)",
    "/",
    "/api/((?!version$).*)",
    // Addresses the first one skips but that can hold a malformed escape.
    "/(user|r|ingest)/(.*%.*)",
  ],
};
