import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { guides } from "@/lib/site";

// Shell for the static guides: a way back, the article, a way into a game, and
// links to the other guides so readers and crawlers can reach all of them.
export function GuidePage({
  path,
  title,
  children,
}: {
  path: (typeof guides)[number]["path"];
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-4 py-6 sm:p-8">
      <Link className="text-sm underline underline-offset-4" href="/">
        ← Back to Contextus
      </Link>
      <article className="flex flex-col gap-6 leading-relaxed">
        <h1 className="text-3xl font-bold">{title}</h1>
        {children}
      </article>
      <Button asChild className="h-11 self-start px-5">
        <Link href="/">Create a room and play free</Link>
      </Button>
      <footer className="flex flex-col gap-3 border-t pt-6 text-sm text-muted-foreground">
        <nav
          aria-label="More guides"
          className="flex flex-wrap gap-x-5 gap-y-2"
        >
          {guides
            .filter((guide) => guide.path !== path)
            .map((guide) => (
              <Link
                key={guide.path}
                className="underline underline-offset-4"
                href={guide.path}
              >
                {guide.label}
              </Link>
            ))}
        </nav>
        <p>Contextus is a fan project and is not affiliated with Contexto.</p>
      </footer>
    </main>
  );
}

export function GuideSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function GuideLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link className="underline underline-offset-4" href={href}>
      {children}
    </Link>
  );
}
