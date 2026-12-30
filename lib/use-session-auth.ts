"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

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
 */
export function useSessionAuth(): {
  isLoading: boolean;
  isAuthenticated: boolean;
} {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const staleSession = useQuery(
    api.users.staleSession,
    isAuthenticated ? {} : "skip",
  );
  if (!isAuthenticated) return { isLoading, isAuthenticated };
  return {
    isLoading: isLoading || staleSession === undefined,
    isAuthenticated: staleSession === null,
  };
}
