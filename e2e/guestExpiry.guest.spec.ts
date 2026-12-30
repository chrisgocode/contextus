import type { BrowserContext } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { createRoom, expect, test } from "./fixtures";

// A guest's access token stays valid for up to an hour after expiry cleanup
// deletes its session. The backend must treat it as signed out, and so must
// the page, without waiting for the auth cookie to go.

async function accessToken(context: BrowserContext) {
  const cookies = await context.cookies();
  return cookies.find((c) => c.name === "__convexAuthJWT")?.value;
}

test("an open page treats an expired Guest as signed out and can start a new one", async ({
  context,
  page,
}) => {
  await createRoom(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Your active rooms" }),
  ).toBeVisible();
  const token = await accessToken(context);
  if (!token) throw new Error("Missing guest access token");

  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) throw new Error("Missing NEXT_PUBLIC_CONVEX_URL");
  const client = new ConvexHttpClient(convexUrl);
  client.setAuth(token);
  await client.mutation(api.e2eCleanup.expireCurrentGuest, {});

  await expect(client.mutation(api.rooms.create, {})).rejects.toMatchObject({
    data: { code: "notAuthenticated" },
  });

  await expect(page.getByRole("button", { name: "Friends" })).toBeHidden();
  await expect(page.getByText("Your active rooms")).toBeHidden();

  await page.getByRole("button", { name: "Create room" }).click();
  await expect(page).toHaveURL(/\/r\/[A-Z0-9]{6}$/);
  await expect(page.getByRole("button", { name: "Start game" })).toBeVisible();
  expect(await accessToken(context)).not.toBe(token);
});
