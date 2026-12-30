"use client";

import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { useAuthToken } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { ReactNode, useEffect, useRef } from "react";
import { PostHogIdentity } from "@/components/PostHogIdentity";
import { liveWebSocket } from "@/lib/live-web-socket";

// Convex Auth hands the client a new token only when the viewer goes from
// signed out to signed in, or when the old token is about to expire. A new
// session that replaces another one, such as a new Guest after the last one
// expired, needs its token sent right away.
class SessionConvexClient extends ConvexReactClient {
  #auth: Parameters<ConvexReactClient["setAuth"]> | null = null;

  override setAuth(...auth: Parameters<ConvexReactClient["setAuth"]>) {
    this.#auth = auth;
    super.setAuth(...auth);
  }

  override clearAuth() {
    this.#auth = null;
    super.clearAuth();
  }

  sendCurrentToken() {
    if (this.#auth !== null) super.setAuth(...this.#auth);
  }
}

const convex = new SessionConvexClient(process.env.NEXT_PUBLIC_CONVEX_URL!, {
  webSocketConstructor: liveWebSocket(),
});

// Convex Auth access tokens carry `userId|sessionId` as their subject.
function sessionOf(token: string | null) {
  if (token === null) return null;
  try {
    const payload: { sub?: unknown } = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return typeof payload.sub === "string" ? payload.sub.split("|")[1] : null;
  } catch {
    return null;
  }
}

// The new session may come from this tab or, through storage, from another.
function SessionSwitch() {
  const sessionId = sessionOf(useAuthToken());
  const previous = useRef(sessionId);
  useEffect(() => {
    const replaced =
      previous.current !== null &&
      sessionId !== null &&
      previous.current !== sessionId;
    previous.current = sessionId;
    if (replaced) convex.sendCurrentToken();
  }, [sessionId]);
  return null;
}

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ConvexAuthNextjsProvider client={convex}>
      {process.env.NEXT_PUBLIC_POSTHOG_ENVIRONMENT &&
        process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && <PostHogIdentity />}
      <SessionSwitch />
      {children}
    </ConvexAuthNextjsProvider>
  );
}
