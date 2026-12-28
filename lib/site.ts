import type { Metadata } from "next";

export const SITE_URL = "https://www.contextus.sh";

/** Reading pages meant to be found through search, in the order they're linked. */
export const guides = [
  { path: "/how-to-play", label: "How to play" },
  { path: "/word-games-with-friends", label: "Word games with friends" },
  { path: "/games-like-contexto", label: "Games like Contexto" },
] as const;

/** The card drawn by `app/opengraph-image.tsx`. */
export const openGraphImage = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "Contextus: play Contexto with friends. Guesses ranked by how close they are to the hidden word.",
};

/** Metadata for a guide. A page's `openGraph` replaces the root layout's, so
 * every field is repeated here. */
export function guideMetadata({
  path,
  title,
  description,
}: {
  path: (typeof guides)[number]["path"];
  title: string;
  description: string;
}): Metadata {
  const fullTitle = `${title} | Contextus`;
  return {
    title: fullTitle,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: "Contextus",
      type: "article",
      images: [openGraphImage],
    },
  };
}
