import type { Page } from "@playwright/test";
import { api } from "../convex/_generated/api";
import { clientFor } from "./convex";
import { expect, test } from "./fixtures";

// Keeps the page's JavaScript from arriving until released, and then lets it in
// one file at a time, as on a slow phone. The page may hydrate in parts, with
// Convex Auth settling in between. Inline scripts still run: React uses them to
// put streamed HTML in place.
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

// Every screen the profile page shows from here on, without repeats, and the
// errors it reports. React reports a hydration mismatch as one.
async function watch(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const screens: string[] = [];
    Object.assign(window, { screens });
    const look = () => {
      const heading = document.querySelector("main h2")?.textContent;
      const now = heading === undefined ? "skeleton" : heading;
      if (document.querySelector("main") && screens.at(-1) !== now)
        screens.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
  return {
    errors,
    screens: () =>
      page.evaluate(() => (window as unknown as { screens: string[] }).screens),
  };
}

test("a profile is on screen before any JavaScript, and stays", async ({
  createRegisteredUser,
  page: visitor,
}) => {
  // Far from the server's time zone and locale.
  const player = await createRegisteredUser({
    timezoneId: "Pacific/Kiritimati",
    locale: "de-DE",
  });
  const client = await clientFor(player.page.context());
  const user = await client?.query(api.users.getUser, {});
  const path = `/user/${user?.username}`;

  await test.step("a visitor sees it without the player's controls", async () => {
    const seen = await watch(visitor);
    const release = await holdScripts(visitor);
    await visitor.goto(path, { waitUntil: "commit" });
    await expect(
      visitor.getByRole("heading", { name: player.name }),
    ).toBeVisible();
    // Within main: the server's HTML waits outside it for a moment first.
    await expect(
      visitor.getByRole("main").getByText("Activity", { exact: true }),
    ).toBeVisible();
    await expect(
      visitor.getByRole("heading", { name: "Achievements" }),
    ).toBeVisible();
    await expect(
      visitor.getByRole("button", { name: "Edit Profile" }),
    ).toHaveCount(0);

    // Nothing answers this press until the JavaScript arrives.
    await visitor.getByRole("tab", { name: /^Silver/ }).click();

    release();
    await expect(
      visitor.getByRole("heading", { name: "Silver" }),
    ).toBeVisible();
    expect((await seen.screens()).filter((s) => s !== "skeleton")).toEqual([
      player.name,
    ]);
    expect((await seen.screens()).at(-1)).toBe(player.name);
    expect(seen.errors).toEqual([]);
  });

  await test.step("the player can edit it, even with an early press", async () => {
    const seen = await watch(player.page);
    const release = await holdScripts(player.page);
    // The live profile arrives while the player is typing.
    let connect = () => {};
    const connected = new Promise<void>((resolve) => (connect = resolve));
    await player.page.routeWebSocket(/\/sync$/, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => server.send(message));
      server.onMessage(async (message) => {
        await connected;
        socket.send(message);
      });
    });
    await player.page.goto(path, { waitUntil: "commit" });
    await player.page.getByRole("button", { name: "Edit Profile" }).click();

    release();
    const name = player.page.getByLabel("Name", { exact: true });
    await name.fill("Half typed");
    connect();
    await expect(player.page.getByLabel("Email")).toHaveValue(player.email);
    // Saving needs the live connection, so by then the live profile is in use.
    await player.page.getByRole("button", { name: "Save" }).click();
    await expect(
      player.page.getByRole("heading", { name: "Half typed" }),
    ).toBeVisible();
    expect(seen.errors).toEqual([]);
  });
});

test("an unknown username says so before any JavaScript", async ({ page }) => {
  const seen = await watch(page);
  const release = await holdScripts(page);
  await page.goto("/user/nobodyatall", { waitUntil: "commit" });
  const notFound = page.getByRole("heading", { name: "Profile not found" });
  await expect(notFound).toBeVisible();
  release();
  await page.waitForLoadState("networkidle");
  await expect(notFound).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test("a username in capitals leads to its profile's own address", async ({
  createRegisteredUser,
  page,
}) => {
  const { name, page: playerPage } = await createRegisteredUser();
  const client = await clientFor(playerPage.context());
  const user = await client?.query(api.users.getUser, {});
  await page.goto(`/user/${user?.username?.toUpperCase()}`);
  await expect(page).toHaveURL(`/user/${user?.username}`);
  await expect(page.getByRole("heading", { name })).toBeVisible();
});
