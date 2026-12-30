"use client";

import { Suspense } from "react";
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
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <SentProfile key={props.username} {...props} />
    </Suspense>
  );
}

function SentProfile({ username, serverProfile }: ProfilePageProps) {
  const sent = useSentProfile(serverProfile);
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
