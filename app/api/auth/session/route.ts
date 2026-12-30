import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { sessionOf } from "@/lib/session-of";

// Which session the shared auth cookie holds, for a tab whose own session is
// gone. It only reads: `proxy.ts` skips this path, since refreshing the token
// here could clear the cookies of a sign-in that is just landing.
export async function GET() {
  return Response.json(
    { sessionId: sessionOf(await convexAuthNextjsToken()) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
