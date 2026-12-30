"use client";

import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { useAuthToken } from "@convex-dev/auth/react";
import { ConvexReactClient, useQuery } from "convex/react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { PostHogIdentity } from "@/components/PostHogIdentity";
import { liveWebSocket } from "@/lib/live-web-socket";
import { api } from "@/convex/_generated/api";
import { sessionOf } from "@/lib/session-of";
import { EndedSessionContext } from "@/lib/use-session-auth";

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

  // Gets a new token for whichever session the auth cookie holds.
  async refreshToken() {
    await this.#auth?.[0]({ forceRefreshToken: true });
  }
}

const convex = new SessionConvexClient(process.env.NEXT_PUBLIC_CONVEX_URL!, {
  webSocketConstructor: liveWebSocket(),
});

async function cookieSession(): Promise<string | null> {
  const response = await fetch("/api/auth/session", { cache: "no-store" });
  if (!response.ok) throw new Error(`Session check: ${response.status}`);
  const { sessionId }: { sessionId: string | null } = await response.json();
  return sessionId;
}

// Keeps the Convex client on the viewer's newest session.
function SessionProvider({ children }: { children: ReactNode }) {
  const token = useAuthToken();
  const sessionId = sessionOf(token);
  const staleSession = useQuery(
    api.users.staleSession,
    token === null ? "skip" : {},
  );
  const [endedSession, setEndedSession] = useState<string | null>(null);

  // A new session may come from this tab or, through storage, from another.
  const previous = useRef(sessionId);
  useEffect(() => {
    const replaced =
      previous.current !== null &&
      sessionId !== null &&
      previous.current !== sessionId;
    previous.current = sessionId;
    if (replaced) convex.sendCurrentToken();
  }, [sessionId]);

  // The page can hold a deleted session while the cookie has a newer one: going
  // back can replay a page from before a sign-in, or bring back a frozen one.
  const isStale = sessionId !== null && staleSession === sessionId;
  useEffect(() => {
    if (!isStale) return;
    let current = true;
    const check = async () => {
      try {
        const inCookie = await cookieSession();
        // Refreshing is safe only for another session. For this one it would
        // fail and clear the cookies, which a sign-in may be about to set.
        if (current && inCookie !== null && inCookie !== sessionId)
          await convex.refreshToken();
      } catch {
        // Offline, most likely. Go by the backend until it can be checked.
      }
      if (current) setEndedSession(sessionId);
    };
    void check();
    const recheck = () => void check();
    window.addEventListener("pageshow", recheck);
    window.addEventListener("online", recheck);
    return () => {
      current = false;
      window.removeEventListener("pageshow", recheck);
      window.removeEventListener("online", recheck);
    };
  }, [isStale, sessionId]);

  return (
    <EndedSessionContext value={endedSession}>{children}</EndedSessionContext>
  );
}

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ConvexAuthNextjsProvider client={convex}>
      <SessionProvider>
        {process.env.NEXT_PUBLIC_POSTHOG_ENVIRONMENT &&
          process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && <PostHogIdentity />}
        {children}
      </SessionProvider>
    </ConvexAuthNextjsProvider>
  );
}
