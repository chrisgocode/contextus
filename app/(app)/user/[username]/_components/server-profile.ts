"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { type FunctionReturnType, getFunctionName } from "convex/server";
import { createContext, use, useEffect, useState } from "react";
import type { api } from "@/convex/_generated/api";
import { useUntilLive } from "@/lib/use-until-live";

/**
 * What the profile page's queries returned to the server while it answered a
 * page load, by query name. Null values mean that nobody has the username.
 */
export type ServerProfile = {
  "users:getByUsername": FunctionReturnType<typeof api.users.getByUsername>;
  "users:getActivityGraph": FunctionReturnType<
    typeof api.users.getActivityGraph
  >;
  "achievements:listForProfile": FunctionReturnType<
    typeof api.achievements.listForProfile
  >;
};

type ProfileQuery =
  | typeof api.users.getByUsername
  | typeof api.users.getActivityGraph
  | typeof api.achievements.listForProfile;

export const ServerProfileContext = createContext<ServerProfile | null>(null);

// Going back to a profile can replay the payload it first loaded with, from
// before the player edited it. So only the first profile of a page load may use
// what the server sent.
let spent = false;

/**
 * The server's answer, if it has one, fixed for as long as the calling
 * component is mounted. Suspends until the server has answered, unless the
 * browser already has its own answers.
 */
export function useSentProfile(
  pending: Promise<ServerProfile | null> | null,
  isLive: boolean,
): ServerProfile | null {
  const sent = pending === null || isLive || spent ? null : use(pending);
  const [profile] = useState(sent);
  useEffect(
    () => () => {
      spent = true;
    },
    [],
  );
  return profile;
}

/**
 * Convex's `useQuery` for the profile page's queries, starting with what the
 * server sent. The live answer waits for auth: before that it can be the
 * signed-out one, which would close the player's own editor.
 */
export function useProfileQuery<Query extends ProfileQuery>(
  query: Query,
  args: { username: string },
): FunctionReturnType<Query> | undefined {
  const server = use(ServerProfileContext);
  const { isLoading } = useConvexAuth();
  const live: FunctionReturnType<Query> | undefined = useQuery(
    query as ProfileQuery,
    args,
  );
  const name = getFunctionName(query) as keyof ServerProfile;
  return useUntilLive(server?.[name], live, !isLoading && live !== undefined);
}
