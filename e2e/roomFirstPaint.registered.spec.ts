import type { Page } from "@playwright/test";
import { testIds } from "../lib/test-ids";
import {
  createRoom,
  expect,
  guessRow,
  roomMemberItems,
  test,
} from "./fixtures";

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

// Every screen the Room page shows from here on, without repeats.
async function recordScreens(page: Page) {
  await page.addInitScript((membersId) => {
    const screens: string[] = [];
    Object.assign(window, { screens });
    const look = () => {
      const main = document.querySelector("main");
      const now = main?.querySelector(`[data-testid="${membersId}"]`)
        ? "room"
        : main?.querySelector("form")
          ? "prompt"
          : "skeleton";
      if (main && screens.at(-1) !== now) screens.push(now);
      requestAnimationFrame(look);
    };
    look();
  }, testIds.roomMembers);
  return () =>
    page.evaluate(() => (window as unknown as { screens: string[] }).screens);
}

test("a shared link offers to join before any JavaScript, and keeps the press", async ({
  createRegisteredUser,
  page,
}) => {
  const host = await createRegisteredUser();
  const url = await createRoom(host.page);

  const screens = await recordScreens(page);
  const release = await holdScripts(page);
  await page.goto(url, { waitUntil: "commit" });
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    `/signin?redirectTo=${encodeURIComponent(new URL(url).pathname)}`,
  );
  // Twice, since nothing on the page answers the first press yet.
  await page.getByRole("button", { name: "Join as guest" }).click();
  await page.getByRole("button", { name: "Join as guest" }).click();
  await expect(roomMemberItems(host.page)).toHaveCount(1);

  release();
  await expect(roomMemberItems(page)).toHaveCount(2);
  await expect(roomMemberItems(host.page)).toHaveCount(2);
  // The prompt stays until the Guest is signed in.
  expect((await screens()).join(" ")).toMatch(
    /^(skeleton )?prompt (skeleton )?room$/,
  );
});

test("a member's reload shows the Room before any JavaScript, and keeps it", async ({
  createRegisteredUser,
}) => {
  const { page } = await createRegisteredUser();
  const url = await createRoom(page);
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByPlaceholder("Type a word…").fill("house");
  await page.getByRole("button", { name: "Guess" }).click();
  await expect(guessRow(page, "house")).toBeVisible();

  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const screens = await recordScreens(page);
  const release = await holdScripts(page);
  await page.goto(url, { waitUntil: "commit" });
  await expect(
    page.getByRole("heading", { name: new URL(url).pathname.slice(3) }),
  ).toBeVisible();
  await expect(roomMemberItems(page)).toHaveCount(1);
  await expect(guessRow(page, "house")).toBeVisible();
  await page.getByPlaceholder("Type a word…").fill("water");

  release();
  await page.getByRole("button", { name: "Guess" }).click();
  await expect(guessRow(page, "water")).toBeVisible();
  expect((await screens()).join(" ")).toMatch(/^(skeleton )?room$/);
  expect(problems).toEqual([]);
});
