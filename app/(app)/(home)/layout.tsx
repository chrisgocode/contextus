import type { Metadata } from "next";
import { headers } from "next/headers";
import { SITE_URL } from "@/lib/site";
import { ServerAccountProvider } from "./_components/AccountControl";
import { ServerRoomsProvider } from "./_components/ActiveRooms";
import { loadServerAccount } from "./_components/load-server-account";
import { loadServerRooms } from "./_components/load-server-rooms";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Tells search engines the site's name and that it is a free browser game.
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "Contextus",
      alternateName: "contextus.sh",
      url: `${SITE_URL}/`,
    },
    {
      "@type": "WebApplication",
      name: "Contextus",
      url: `${SITE_URL}/`,
      description:
        "Free multiplayer game for solving Contexto word puzzles with friends in real time.",
      applicationCategory: "GameApplication",
      operatingSystem: "Any",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
  ],
};

export default async function HomeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Only a page load has HTML to fill. The router also renders this layout,
  // for navigations and refreshes, but the browser knows the viewer by then.
  const isPageLoad = (await headers()).get("accept")?.includes("text/html");
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-4 py-6 sm:p-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      {/* Not awaited, so a slow answer doesn't hold back the page. */}
      <ServerAccountProvider account={isPageLoad ? loadServerAccount() : null}>
        <ServerRoomsProvider rooms={isPageLoad ? loadServerRooms() : null}>
          {children}
        </ServerRoomsProvider>
      </ServerAccountProvider>
    </main>
  );
}
