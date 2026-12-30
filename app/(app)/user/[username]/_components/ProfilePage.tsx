"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { Suspense } from "react";
import { api } from "@/convex/_generated/api";
import ProfileNotFound from "../../not-found";
import { ProfileClient, ProfileSkeleton } from "./ProfileClient";
import {
  type ServerProfile,
  ServerProfileContext,
  useSentProfile,
} from "./server-profile";

type ProfilePageProps = {
  username: string;
  // Null when the browser has to load the profile by itself.
  serverProfile: Promise<ServerProfile | null> | null;
};

export function ProfilePage(props: ProfilePageProps) {
  // ProfileClient's own queries, also asked here so that the browser doesn't
  // wait for a slow server first. Convex runs them once.
  const { username } = props;
  const { isLoading } = useConvexAuth();
  const answers = [
    useQuery(api.users.getByUsername, { username }),
    useQuery(api.users.getActivityGraph, { username }),
    useQuery(api.achievements.listForProfile, { username }),
  ];
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <SentProfile
        key={username}
        {...props}
        isLive={!isLoading && !answers.includes(undefined)}
      />
    </Suspense>
  );
}

function SentProfile({
  username,
  serverProfile,
  isLive,
}: ProfilePageProps & { isLive: boolean }) {
  const sent = useSentProfile(serverProfile, isLive);
  // Not `notFound()`, which can't put its page in the HTML once the response
  // has started.
  if (sent !== null && Object.values(sent).includes(null))
    return <ProfileNotFound />;
  return (
    <ServerProfileContext value={sent}>
      <ProfileClient username={username} />
    </ServerProfileContext>
  );
}
