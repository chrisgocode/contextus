import type { Metadata } from "next";
import { headers } from "next/headers";
import { loadServerRoom } from "./_components/load-server-room";
import { ServerRoomProvider } from "./_components/ServerRoomProvider";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function RoomLayout({
  children,
  params,
}: LayoutProps<"/r/[code]">) {
  const { code } = await params;
  // Only a page load has HTML to fill. The router also renders this layout,
  // for navigations and refreshes, but by then the browser is connected to
  // Convex and gets the Room sooner by itself.
  const isPageLoad = (await headers()).get("accept")?.includes("text/html");
  return (
    // Not awaited: the page waits for it under loading.tsx's skeleton, so a
    // slow answer doesn't hold back the first byte.
    <ServerRoomProvider
      room={isPageLoad ? loadServerRoom(code.toUpperCase()) : null}
    >
      {children}
    </ServerRoomProvider>
  );
}
