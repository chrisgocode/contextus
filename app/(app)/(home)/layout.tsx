import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";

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

export default function HomeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-4 py-6 sm:p-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      {children}
    </main>
  );
}
