import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { loadServerProfile } from "./_components/load-server-profile";
import { ProfilePage } from "./_components/ProfilePage";

export default async function UserProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;

  let decodedUsername: string;
  try {
    decodedUsername = decodeURIComponent(username);
  } catch {
    // A malformed escape like `%E0%A4%A` can't name any user.
    notFound();
  }

  // The form every username is stored in. Redirecting here rather than in the
  // browser keeps the profile from showing twice, with a skeleton in between.
  const storedUsername = decodedUsername.trim().toLowerCase();
  if (storedUsername !== decodedUsername)
    redirect(`/user/${encodeURIComponent(storedUsername)}`);

  // Only a page load has HTML to fill. The router also renders this page, for
  // navigations and refreshes, but by then the browser is connected to Convex
  // and gets the profile sooner by itself.
  const isPageLoad = (await headers()).get("accept")?.includes("text/html");
  return (
    <ProfilePage
      username={decodedUsername}
      // Not awaited: the page waits for it under a skeleton, so a slow answer
      // doesn't hold back the first byte.
      serverProfile={isPageLoad ? loadServerProfile(decodedUsername) : null}
    />
  );
}
