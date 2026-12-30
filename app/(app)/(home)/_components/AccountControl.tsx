"use client";

import Link from "next/link";
import { createContext, Suspense, use, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useUntilLive } from "@/lib/use-until-live";
import { type Account, accountOf } from "./account";

const ServerAccountContext = createContext<Promise<Account> | null>(null);

export function ServerAccountProvider({
  account,
  children,
}: {
  account: Promise<Account> | null;
  children: React.ReactNode;
}) {
  return (
    <ServerAccountContext value={account}>{children}</ServerAccountContext>
  );
}

// Going back to Home can replay the payload it first loaded with, and the
// viewer may have signed in since. So only the first Home of a page load may
// use what the server sent.
let spent = false;

type AccountControlProps = {
  isLoading: boolean;
  isAuthenticated: boolean;
  user: Parameters<typeof accountOf>[0] | undefined;
};

/** The home header's Profile or Sign in link. */
export function AccountControl(props: AccountControlProps) {
  return (
    // Only this waits for the server's answer. The rest of Home doesn't.
    <Suspense fallback={null}>
      <AccountLink {...props} />
    </Suspense>
  );
}

function AccountLink({
  isLoading,
  isAuthenticated,
  user,
}: AccountControlProps) {
  const pending = use(ServerAccountContext);
  const ready = !isLoading && (!isAuthenticated || user !== undefined);
  // Don't wait for the server once the browser has its own answer.
  const sent = ready || spent || pending === null ? null : use(pending);
  // Kept, because a router refresh replaces the server's answer with none.
  const [server] = useState(sent);
  useEffect(
    () => () => {
      spent = true;
    },
    [],
  );

  let live: Account = null;
  if (ready)
    live = isAuthenticated ? accountOf(user ?? null) : { kind: "signIn" };
  const account = useUntilLive(server, live, ready);

  if (account === null) return null;
  if (account.kind === "signIn")
    return (
      <Button asChild variant="outline">
        <Link href="/signin">Sign in</Link>
      </Button>
    );
  // Links, so they work before the page's JavaScript has loaded.
  return account.username === null ? (
    <Button variant="outline" disabled>
      Profile
    </Button>
  ) : (
    <Button asChild variant="outline">
      <Link href={`/user/${account.username}`}>Profile</Link>
    </Button>
  );
}
