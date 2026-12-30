import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Account } from "@/app/(app)/(home)/_components/account";
import { act, render, screen } from "./test-utils";

// Each test is its own page load: the module remembers whether this one has
// used the server's answer.
let control: typeof import("@/app/(app)/(home)/_components/AccountControl");
beforeEach(async () => {
  vi.resetModules();
  control = await import("@/app/(app)/(home)/_components/AccountControl");
});

type Viewer = ComponentProps<typeof control.AccountControl>;
const loading: Viewer = {
  isLoading: true,
  isAuthenticated: false,
  user: undefined,
};
const connected: Viewer = {
  isLoading: false,
  isAuthenticated: true,
  user: undefined,
};
const alex = { isAnonymous: false, username: "alex" };
const guest = { isAnonymous: true, username: null };
const profile: Account = { kind: "profile", username: "alex" };

const shows = () => screen.queryByRole("link")?.textContent ?? "nothing";

async function open(account: Promise<Account> | null, viewer = loading) {
  const page = (sent: typeof account, viewer: Viewer | null) => (
    <control.ServerAccountProvider account={sent}>
      {viewer && <control.AccountControl {...viewer} />}
    </control.ServerAccountProvider>
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(page(account, viewer));
  });
  return (viewer: Viewer | null, sent = account) =>
    act(async () => view.rerender(page(sent, viewer)));
}

it("shows the server's answer until the browser has its own", async () => {
  const update = await open(Promise.resolve(profile));
  expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
    "href",
    "/user/alex",
  );
  await update(connected);
  expect(shows()).toBe("Profile");

  await update({ ...connected, user: guest });
  expect(shows()).toBe("Sign in");
  await update(loading);
  expect(shows()).toBe("nothing");
});

it("keeps the server's answer through a router refresh, which sends none", async () => {
  const update = await open(Promise.resolve(profile));
  await update(loading, null);
  expect(shows()).toBe("Profile");
});

it("doesn't reuse the server's answer after leaving Home", async () => {
  const update = await open(Promise.resolve<Account>({ kind: "signIn" }));
  expect(shows()).toBe("Sign in");
  await update(null);
  await update(connected);
  expect(shows()).toBe("nothing");
  await update({ ...connected, user: alex });
  expect(shows()).toBe("Profile");
});

it("doesn't wait for a slow server once the browser knows", async () => {
  const update = await open(new Promise(() => {}));
  expect(shows()).toBe("nothing");
  await update({ ...connected, user: alex });
  expect(shows()).toBe("Profile");
});

it("offers nothing for a stale session", async () => {
  const update = await open(Promise.resolve(null));
  await update({ ...connected, user: null });
  expect(shows()).toBe("nothing");
});
