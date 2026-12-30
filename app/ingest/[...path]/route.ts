import type { NextRequest } from "next/server";
import { pickHeaders } from "@/lib/pick-headers";

// First-party proxy for PostHog, like the Sentry /monitoring tunnel, so ad
// blockers don't drop events. A plain rewrite would forward every request
// header, including the Convex Auth session cookies, so only the headers
// PostHog needs are passed on.
const API_HOST = "https://us.i.posthog.com";
const ASSET_HOST = "https://us-assets.i.posthog.com";
const REQUEST_HEADERS = [
  "accept",
  "content-encoding",
  "content-type",
  "user-agent",
  "x-forwarded-for",
];
const RESPONSE_HEADERS = ["cache-control", "content-type"];

async function proxy(request: NextRequest) {
  const segments = request.nextUrl.pathname.split("/").slice(2);
  const host = segments[0] === "static" ? ASSET_HOST : API_HOST;
  // Re-encode each segment so the path can't reach the upstream URL's host,
  // query, or fragment.
  let path: string;
  try {
    path = segments
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
      .join("/");
  } catch {
    // A malformed escape like `%ZZ` can't be decoded.
    return new Response(null, { status: 400 });
  }
  const query = request.nextUrl.search.slice(1);
  // Prefix the host rather than resolving against it: `new URL("//evil.test",
  // host)` would swap the host out.
  const upstream = await fetch(
    new URL(`${host}/${path}${query ? `?${query}` : ""}`),
    {
      method: request.method,
      headers: pickHeaders(request.headers, REQUEST_HEADERS),
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.arrayBuffer(),
    },
  );
  return new Response(upstream.body, {
    status: upstream.status,
    headers: pickHeaders(upstream.headers, RESPONSE_HEADERS),
  });
}

export const GET = proxy;
export const POST = proxy;
