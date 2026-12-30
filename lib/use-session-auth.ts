"use client";

import { useAuthToken } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";
import { createContext, use } from "react";
import { api } from "@/convex/_generated/api";
import { sessionOf } from "./session-of";

/**
 * The deleted session that the auth cookie still holds too, if any. Until the
 * cookie has been checked, a deleted session may be one that a newer sign-in
 * replaced. `ConvexClientProvider` does the checking.
 */
export const EndedSessionContext = createContext<string | null>(null);

/**
 * Whether the viewer is signed in. Use this instead of `useConvexAuth`.
 *
 * An access token outlives its session by up to an hour. Once guest expiry or
 * a guest merge deletes the session, the backend treats the token as signed
 * out while the client still holds it, so this does too.
 *
 * Nothing clears the auth cookie then. Every tab shares it, and a response
 * that clears it could land after a sign-in in another tab and sign that out.
 * Convex Auth replaces or clears it when it next refreshes the token.
 *
 * `sessionEnded` is set while the session is known to be deleted and the cookie
 * is being checked for a newer one.
 */
export function useSessionAuth(): {
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionEnded?: boolean;
} {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const token = useAuthToken();
  // Asked as soon as there is a token, not once Convex accepts it, which would
  // cost another round trip. Convex sends the token ahead of its queries, so
  // the answer is never a signed-out client's.
  const staleSession = useQuery(
    api.users.staleSession,
    token === null ? "skip" : {},
  );
  const endedSession = use(EndedSessionContext);
  if (!isAuthenticated) return { isLoading, isAuthenticated };
  if (staleSession === null) return { isLoading, isAuthenticated: true };
  // The answer can still be about the session before this token's.
  if (staleSession === undefined || staleSession !== sessionOf(token))
    return { isLoading: true, isAuthenticated: false };
  if (staleSession !== endedSession)
    return { isLoading: true, isAuthenticated: false, sessionEnded: true };
  return { isLoading, isAuthenticated: false };
}
