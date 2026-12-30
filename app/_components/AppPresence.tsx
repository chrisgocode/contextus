"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useSessionAuth } from "@/lib/use-session-auth";
import { usePresenceLease } from "./use-presence-lease";

// Tells Friends a registered user has Contextus open, from any tab, including
// a background one.
export function AppPresence() {
  const { isAuthenticated } = useSessionAuth();
  const currentUser = useQuery(
    api.users.getUser,
    isAuthenticated ? {} : "skip",
  );
  usePresenceLease(
    isAuthenticated && currentUser?.isAnonymous === false
      ? currentUser._id
      : null,
  );
  return null;
}
