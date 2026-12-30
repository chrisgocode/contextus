import type { BrowserContext, Page } from "@playwright/test";
import { api } from "../convex/_generated/api";
import { testIds } from "../lib/test-ids";
import { clientFor } from "./convex";
import { expect, test } from "./fixtures";

// The home header's Profile or Sign in link comes with the page's HTML.

const profileLink = (page: Page) => page.getByRole("link", { name: "Profile" });
const signInLink = (page: Page) => page.getByRole("link", { name: "Sign in" });

// Keeps the page's JavaScript from arriving until released, and then lets it in
// one file at a time, as on a slow phone.
async function holdScripts(page: Page) {
  let release = () => {};
  let turn = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/**/*.js", async (route) => {
    const mine = turn;
    turn = mine.then(() => new Promise((resolve) => setTimeout(resolve, 100)));
    await mine;
    await route.continue();
  });
  return release;
}

// Every state of the home header's link from here on, across navigations.
async function recordLinks(page: Page) {
  const links: string[] = [];
  await page.exposeFunction("recordLink", (link: string) => links.push(link));
  await page.addInitScript((homeId) => {
    const { recordLink } = window as unknown as {
      recordLink: (link: string) => void;
    };
    let last: string | undefined;
    const look = () => {
      const header = document.querySelector(
        `[data-testid="${homeId}"] > header`,
      );
      const now = header
        ? (header.querySelector("a")?.textContent ?? "none")
        : undefined;
      if (now !== undefined && now !== last) recordLink(now);
      last = now;
      requestAnimationFrame(look);
    };
    look();
  }, testIds.homeContent);
  return links;
}

async function signInAsGuest(context: BrowserContext) {
  const response = await context.request.post("/api/auth", {
    data: {
      action: "auth:signIn",
      args: { provider: "anonymous", params: {} },
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function homeHtml(context: BrowserContext) {
  const response = await context.request.get("/", {
    headers: { accept: "text/html" },
  });
  return await response.text();
}

test("a registered user has Profile before any JavaScript, and keeps it", async ({
  createRegisteredUser,
}) => {
  const { page } = await createRegisteredUser();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const links = await recordLinks(page);
  const release = await holdScripts(page);

  await page.goto("/", { waitUntil: "commit" });
  await expect(profileLink(page)).toHaveAttribute("href", /^\/user\/[^/]+$/);

  release();
  // Shown once the browser is connected and knows the viewer.
  await expect(
    page.getByRole("button", { name: "Play with friends" }),
  ).toBeVisible();
  // It can stream in just after the heading, but never goes away.
  expect(links.join(" ")).toMatch(/^(none )?Profile$/);
  expect(problems).toEqual([]);
});

test("a Guest has Sign in before any JavaScript, and keeps it", async ({
  context,
  page,
}) => {
  await signInAsGuest(context);
  const guest = await clientFor(context);
  await guest!.mutation(api.rooms.create, {});
  const links = await recordLinks(page);
  const release = await holdScripts(page);

  await page.goto("/", { waitUntil: "commit" });
  await expect(signInLink(page)).toHaveAttribute("href", "/signin");

  release();
  // Shown once the browser is connected as the Guest.
  await expect(
    page.getByRole("heading", { name: "Your active rooms" }),
  ).toBeVisible();
  expect(links.join(" ")).toMatch(/^(none )?Sign in$/);
});

test("a player's active rooms are there before any JavaScript, and stay until one ends", async ({
  context,
  page,
}) => {
  await signInAsGuest(context);
  const guest = await clientFor(context);
  const { code, roomId } = await guest!.mutation(api.rooms.create, {});
  const room = page.getByRole("link", { name: "Join", exact: true });
  const release = await holdScripts(page);

  await page.goto("/", { waitUntil: "commit" });
  await expect(room).toHaveAttribute("href", `/r/${code}`);
  // Counts every frame without the room from here on.
  await page.evaluate((href) => {
    const seen = window as unknown as { missing: number };
    seen.missing = 0;
    const look = () => {
      const links = document.querySelectorAll(`a[href="${href}"]`);
      if (![...links].some((link) => link.checkVisibility())) seen.missing++;
      requestAnimationFrame(look);
    };
    look();
  }, `/r/${code}`);
  release();
  // Shown once the browser is connected as the Guest.
  await expect(page.getByRole("button", { name: "Friends" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(
    await page.evaluate(
      () => (window as unknown as { missing: number }).missing,
    ),
  ).toBe(0);

  await guest!.mutation(api.rooms.endRoom, { roomId });
  await expect(room).toBeHidden();
});

test("Profile and Sign in work before any JavaScript", async ({
  createRegisteredUser,
  page,
}) => {
  const user = await createRegisteredUser();
  await holdScripts(user.page);
  await user.page.goto("/", { waitUntil: "commit" });
  await profileLink(user.page).click();
  await expect(user.page).toHaveURL(/\/user\/[^/]+$/);

  await holdScripts(page);
  await page.goto("/", { waitUntil: "commit" });
  await signInLink(page).click();
  await expect(page).toHaveURL("/signin");
});

test("the HTML has Sign in when signed out, and neither for a stale session", async ({
  context,
}) => {
  expect(await homeHtml(context)).toContain('href="/signin"');

  await signInAsGuest(context);
  const guest = await clientFor(context);
  await guest!.mutation(api.e2eCleanup.expireCurrentGuest, {});
  const html = await homeHtml(context);
  expect(html).toContain("Create room");
  expect(html).not.toContain('href="/signin"');
  expect(html).not.toContain('href="/user/');
});

for (const [how, returnHome] of [
  [
    "by a link",
    (page: Page) =>
      page.getByRole("link", { name: "← Back to Contextus" }).click(),
  ],
  // The router replays the payload Home first loaded with.
  ["by going back", (page: Page) => page.goBack()],
] as const) {
  test(`a Guest who signs in and returns to Home ${how} never sees the Guest's header`, async ({
    context,
    page,
    registerContext,
  }) => {
    await signInAsGuest(context);
    const guest = await clientFor(context);
    const links = await recordLinks(page);
    await page.goto("/");
    await expect(signInLink(page)).toBeVisible();
    await page.getByRole("link", { name: "Learn how to play" }).click();
    await expect(page).toHaveURL("/how-to-play");

    await registerContext(context);
    // The merge deletes the Guest. Until then the page may still be the Guest's.
    await expect.poll(() => guest!.query(api.users.getUser, {})).toBeNull();
    links.length = 0;
    await returnHome(page);
    await expect(profileLink(page)).toBeVisible();
    expect(links).not.toContain("Sign in");
  });
}
