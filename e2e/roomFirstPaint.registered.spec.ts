import type { Page } from "@playwright/test";
import { testIds } from "../lib/test-ids";
import { e2eAccountEmail } from "./accounts";
import { purgeAccount } from "./convex";
import {
  createRoom,
  expect,
  guessRow,
  leaveRoom,
  openAssist,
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
  // Nothing answers a press on these yet, so they don't invite one.
  const menu = page.getByRole("button", { name: "Room menu" });
  const help = page.getByRole("button", { name: "Need help?" });
  await expect(menu).toBeDisabled();
  await expect(help).toBeDisabled();

  release();
  await expect(menu).toBeEnabled();
  await expect(help).toBeEnabled();
  await page.getByRole("button", { name: "Guess" }).click();
  await expect(guessRow(page, "water")).toBeVisible();
  expect((await screens()).join(" ")).toMatch(/^(skeleton )?room$/);
  expect(problems).toEqual([]);
});

test("a member's reload catches up with what changed before its JavaScript ran", async ({
  createRegisteredUser,
}) => {
  const host = await createRegisteredUser();
  const member = await createRegisteredUser();
  const url = await createRoom(host.page);
  await member.page.goto(url);
  await expect(roomMemberItems(host.page)).toHaveCount(2);
  await host.page.getByRole("button", { name: "Start game" }).click();
  await host.page.getByPlaceholder("Type a word…").fill("house");
  await host.page.getByRole("button", { name: "Guess" }).click();
  await expect(guessRow(host.page, "house")).toBeVisible();

  // A second tab of the member's: its HTML is about to be out of date.
  const tab = await member.page.context().newPage();
  const openHeld = async () => {
    const release = await holdScripts(tab);
    await tab.goto(url, { waitUntil: "commit" });
    await expect(guessRow(tab, "house")).toBeVisible();
    return release;
  };

  await test.step("a new guess, and the Host left", async () => {
    const release = await openHeld();
    await expect(roomMemberItems(tab)).toHaveCount(2);
    await host.page.getByPlaceholder("Type a word…").fill("water");
    await host.page.getByRole("button", { name: "Guess" }).click();
    await expect(guessRow(host.page, "water")).toBeVisible();
    await leaveRoom(host.page);
    await expect(host.page).toHaveURL("/");
    await expect(guessRow(tab, "water")).toHaveCount(0);

    release();
    await expect(guessRow(tab, "water")).toBeVisible();
    await expect(roomMemberItems(tab)).toHaveCount(1);
    await expect(roomMemberItems(tab).getByText("host")).toBeVisible();
    await tab.unrouteAll({ behavior: "wait" });
  });

  await test.step("the Game ended in the member's other tab", async () => {
    const release = await openHeld();
    await openAssist(member.page);
    await member.page
      .getByRole("button", { name: "Give up", exact: true })
      .click();
    await expect(
      member.page.getByRole("button", { name: "Start game" }),
    ).toBeVisible();
    await expect(guessRow(tab, "house")).toBeVisible();

    release();
    await expect(tab.getByRole("button", { name: "Start game" })).toBeVisible();
    await expect(guessRow(tab, "house")).toHaveCount(0);
  });
});

test("a visitor's join in one tab brings the prompt in another along", async ({
  createRegisteredUser,
  context,
  page,
}) => {
  const host = await createRegisteredUser();
  const url = await createRoom(host.page);
  const otherTab = await context.newPage();
  for (const tab of [page, otherTab]) {
    await tab.goto(url);
    await expect(
      tab.getByRole("button", { name: "Join as guest" }),
    ).toBeVisible();
  }

  await page.getByRole("button", { name: "Join as guest" }).click();
  await expect(roomMemberItems(page)).toHaveCount(2);
  await expect(roomMemberItems(otherTab)).toHaveCount(2);
  // One Guest, not one for each tab.
  await expect(roomMemberItems(host.page)).toHaveCount(2);
});

test("a visitor who signs in from the prompt comes back into the Room", async ({
  createRegisteredUser,
  page,
}) => {
  test.skip(
    process.env.E2E_GOOGLE_ISSUER === undefined,
    "Needs E2E_GOOGLE_ISSUER",
  );
  const host = await createRegisteredUser();
  const url = await createRoom(host.page);
  // A second account: `createRegisteredUser` took the first. Global teardown
  // purges it.
  const email = e2eAccountEmail(test.info().parallelIndex, 1);
  await purgeAccount(email);

  await page.goto(url);
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.getByLabel("Account").fill(email.split("@")[0]);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(url);
  await expect(roomMemberItems(page)).toHaveCount(2);
  await expect(roomMemberItems(host.page)).toHaveCount(2);
});
