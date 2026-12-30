import { testIds } from "../lib/test-ids";
import { createRoom, endRoom, expect, roomMemberItems, test } from "./fixtures";

test("makes Home inert while a room opens", async ({
  createRegisteredUser,
}) => {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) throw new Error("Missing NEXT_PUBLIC_CONVEX_URL");
  const convexHost = new URL(convexUrl).host;
  const { page } = await createRegisteredUser();
  let createRequestBlocked = false;
  await page.routeWebSocket(
    (url) => url.host === convexHost,
    (webSocket) => {
      const server = webSocket.connectToServer();
      webSocket.onMessage((message) => {
        if (message.toString().includes("rooms:create")) {
          createRequestBlocked = true;
          return;
        }
        server.send(message);
      });
    },
  );
  await page.goto("/");
  // Rendered once auth resolves on the client, so Home has hydrated and the
  // Create button has its handler.
  await expect(
    page.getByRole("button", { name: "Friends", exact: true }),
  ).toBeVisible();

  const createButton = page.getByRole("button", {
    name: "Create room",
    exact: true,
  });
  await createButton.focus();
  await page.keyboard.press("Enter");

  await expect(
    page.getByRole("status", { name: "Opening room" }),
  ).toBeVisible();
  await expect.poll(() => createRequestBlocked).toBe(true);
  await expect(page).toHaveURL("/");
  const inertHome = page.getByTestId(testIds.homeContent);
  await expect(inertHome).toHaveAttribute("inert");
  await expect
    .poll(() =>
      inertHome.evaluate((home) => !home.contains(document.activeElement)),
    )
    .toBe(true);
});

test("plays again with the same registered group", async ({
  createRegisteredUser,
}) => {
  const host = await createRegisteredUser({
    viewport: { width: 390, height: 844 },
  });
  const partner = await createRegisteredUser({
    viewport: { width: 390, height: 844 },
  });

  const originalUrl = await createRoom(host.page);

  await partner.page.goto(originalUrl);
  const members = roomMemberItems(host.page);
  await expect(members).toHaveCount(2);

  await endRoom(host.page);
  await expect(partner.page).toHaveURL("/");

  await host.page
    .getByRole("listitem")
    .filter({ hasText: partner.name })
    .getByRole("button", { name: "Play Contextus" })
    .click();
  await expect(host.page).toHaveURL(/\/r\/[A-Z0-9]{6}$/);
  expect(host.page.url()).not.toBe(originalUrl);

  await partner.page.getByRole("link", { name: "Join", exact: true }).click();
  await expect(partner.page).toHaveURL(host.page.url());
  await expect(members).toHaveCount(2);
});

test("stays signed in across the static How to play page", async ({
  createRegisteredUser,
}) => {
  const { page } = await createRegisteredUser();
  const profileLink = page.getByRole("link", { name: "Profile" });

  await page.goto("/");
  await expect(profileLink).toBeVisible();

  await page.getByRole("link", { name: "Learn how to play" }).click();
  await expect(page).toHaveURL("/how-to-play");
  await page.getByRole("link", { name: "← Back to Contextus" }).click();
  await expect(page).toHaveURL("/");
  await expect(profileLink).toBeVisible();

  await page.goto("/how-to-play");
  await page.getByRole("link", { name: "← Back to Contextus" }).click();
  await expect(page).toHaveURL("/");
  await expect(profileLink).toBeVisible();
});
