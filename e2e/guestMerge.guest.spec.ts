import type { BrowserContext, Page, Request } from "@playwright/test";
import { api } from "../convex/_generated/api";
import { e2eAccountEmail } from "./accounts";
import { authToken, clientFor, purgeAccount } from "./convex";
import { createRoom, endRoom, expect, test } from "./fixtures";

// Production signs in with Google, which runs the `userOAuth` branch of
// `auth:store`; e2e runs point it at `e2e/oidc-mock.mjs`. Password sign-in
// runs the `signIn` branch instead.

async function playAsGuest(page: Page) {
  const roomUrl = await createRoom(page);
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByPlaceholder("Type a word…").fill("house");
  await page.getByRole("button", { name: "Guess" }).click();
  await expect(page.getByText("house", { exact: true })).toHaveCount(2);
  return roomUrl;
}

// Holds the first token refresh any tab sends once `arm` resolves, until
// `release`; `held` resolves to its request. Tabs share a lock around
// refreshes, and a tab skips its own refresh when another tab's lands while it
// waits for the lock, so the held refresh may not be the signing-in page's.
// `arm` first waits out refreshes already sent, since one of those could make
// the page skip its refresh while none is held (#191).
async function holdTokenRefresh(context: BrowserContext) {
  const isRefresh = (request: Request) =>
    request.url().endsWith("/api/auth") &&
    request.postDataJSON()?.args?.refreshToken !== undefined;
  const inFlight = new Set<Request>();
  const settle = (request: Request) => inFlight.delete(request);
  context.on("requestfinished", settle);
  context.on("requestfailed", settle);
  let armed = false;
  let release!: () => void;
  let onHeld!: (request: Request) => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const held = new Promise<Request>((resolve) => (onHeld = resolve));
  await context.route("**/api/auth", async (route) => {
    const request = route.request();
    if (!isRefresh(request)) return route.fallback();
    if (!armed) {
      inFlight.add(request);
      return route.fallback();
    }
    armed = false;
    const response = await route.fetch();
    onHeld(request);
    await released;
    await route.fulfill({ response });
  });
  return {
    arm: async () => {
      // Tabs refresh one at a time, so this can outlast the expect timeout;
      // the test's timeout still bounds it.
      await expect.poll(() => inFlight.size, { timeout: 0 }).toBe(0);
      armed = true;
    },
    held,
    release,
  };
}

// Another tab left open as the Guest. Once the merge deletes the Guest it
// must pick up the new account, not sign out the session the shared cookie
// now holds (#139).
async function openGuestTab(context: BrowserContext) {
  const tab = await context.newPage();
  await tab.goto("/");
  await expect(tab.getByText("Your active rooms")).toBeVisible();
  return tab;
}

async function expectGuestDataKept(
  context: BrowserContext,
  page: Page,
  email: string,
  roomUrl: string,
) {
  const account = await clientFor(context);
  if (account === null) throw new Error("Signed out after sign-in");
  // The merge runs in scheduled batches after sign-in.
  await expect
    .poll(async () => {
      const [user, graph] = await Promise.all([
        account.query(api.users.getUser, {}),
        account.query(api.users.getActivityGraph, {}),
      ]);
      return {
        email: user?.email,
        played: graph?.days.reduce((sum, day) => sum + day.count, 0),
      };
    })
    .toEqual({ email, played: 1 });

  await page.goto(roomUrl);
  await expect(page.getByText("house", { exact: true })).toHaveCount(2);
  await endRoom(page);
}

async function expectSignedIn(
  context: BrowserContext,
  tabs: Page[],
  email: string,
) {
  for (const tab of tabs) {
    await expect(tab.getByRole("button", { name: "Profile" })).toBeVisible();
  }
  const account = await clientFor(context);
  expect((await account?.query(api.users.getUser, {}))?.email).toBe(email);
}

for (const { authorize, returning } of [
  { authorize: "after a login page", returning: false },
  // The page that started sign-in stays loaded through the redirects.
  { authorize: "straight back", returning: true },
]) {
  test(`a Guest who signs in with Google keeps their room and activity (redirect ${authorize})`, async ({
    context,
    page,
  }) => {
    const issuer = process.env.E2E_GOOGLE_ISSUER;
    test.skip(issuer === undefined, "Needs E2E_GOOGLE_ISSUER");
    // A fresh account, as `registerContext` gives the password test. Global
    // teardown purges it.
    const email = e2eAccountEmail(test.info().parallelIndex, 0);
    const name = email.split("@")[0];
    await purgeAccount(email);
    // Before any page loads, so every refresh goes through it.
    const refresh = await holdTokenRefresh(context);
    const roomUrl = await test.step("play as a Guest", () => playAsGuest(page));
    const guestToken = await authToken(context);
    const otherTab = await openGuestTab(context);

    await test.step("sign in with Google", async () => {
      // The mock signs in whichever account is typed or set in its `account`
      // cookie, as `${account}@example.com`.
      if (returning) {
        await context.addCookies([
          { name: "account", value: name, url: issuer },
        ]);
      }
      await refresh.arm();
      await page.goto("/signin");
      const refreshResponse = (await refresh.held).response();
      const signInResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/auth") &&
          response.request().postDataJSON()?.args?.provider === "google",
      );
      const click = page
        .getByRole("button", { name: "Continue with Google" })
        .click();
      try {
        await signInResponse;
      } finally {
        refresh.release();
      }
      await refreshResponse;
      await click;
      if (!returning) {
        await page.getByLabel("Account").fill(name);
        await page.getByRole("button", { name: "Sign in" }).click();
      }
      await page.waitForURL("/");
      expect(await authToken(context)).not.toBe(guestToken);
    });

    await test.step("the account keeps the Guest's room and activity", () =>
      expectGuestDataKept(context, page, email, roomUrl));

    await test.step("both tabs stay signed in to the account", () =>
      expectSignedIn(context, [page, otherTab], email));
  });
}

test("a Guest who signs in with a password keeps their room and activity", async ({
  context,
  page,
  registerContext,
}) => {
  const roomUrl = await test.step("play as a Guest", () => playAsGuest(page));
  const guestToken = await authToken(context);
  const otherTab = await openGuestTab(context);

  // Signing up outside the page leaves it open as the Guest. The merge ends the
  // Guest's session, and the page then reloads to pick up the account. Wait for
  // that reload: a navigation that overlaps it is aborted.
  const [{ email }] = await Promise.all([
    test.step("sign up from the Guest's browser", async () => {
      const user = await registerContext(context);
      expect(await authToken(context)).not.toBe(guestToken);
      return user;
    }),
    test.step("the Guest's page reloads as the account", () =>
      page.waitForEvent("load")),
  ]);

  await test.step("the account keeps the Guest's room and activity", () =>
    expectGuestDataKept(context, page, email, roomUrl));

  await test.step("the Guest's other tab stays signed in to the account", () =>
    expectSignedIn(context, [otherTab], email));
});

// A tab whose session is gone must not clear the auth cookie every tab shares:
// its response could land after another tab signs in and sign that out (#158).
for (const provider of ["password", "Google"]) {
  test(`a stale Guest tab can't undo a ${provider} sign-in in another tab`, async ({
    context,
    page,
    registerContext,
  }) => {
    const issuer = process.env.E2E_GOOGLE_ISSUER;
    test.skip(
      provider === "Google" && issuer === undefined,
      "Needs E2E_GOOGLE_ISSUER",
    );
    // Holds anything the stale tab sends about its session until `release`.
    let release!: () => void;
    let onHeld!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const held = new Promise<void>((resolve) => (onHeld = resolve));
    await page.route("**/api/auth/**", async (route) => {
      const response = await route.fetch();
      onHeld();
      await released;
      await route.fulfill({ response });
    });
    await createRoom(page);
    await page.goto("/");
    const friends = page.getByRole("button", { name: "Friends" });
    await expect(friends).toBeVisible();
    const guest = await clientFor(context);
    await guest?.mutation(api.e2eCleanup.expireCurrentGuest, {});
    await Promise.race([held, expect(friends).toBeHidden()]);

    let email: string;
    if (provider === "password") {
      email = (await registerContext(context)).email;
    } else {
      email = e2eAccountEmail(test.info().parallelIndex, 0);
      await purgeAccount(email);
      await context.addCookies([
        { name: "account", value: email.split("@")[0], url: issuer },
      ]);
      const tab = await context.newPage();
      await tab.goto("/signin");
      await tab.getByRole("button", { name: "Continue with Google" }).click();
      await tab.waitForURL("/");
      await expectSignedIn(context, [tab], email);
    }
    release();
    await page.unrouteAll({ behavior: "wait" });

    const account = await clientFor(context);
    expect((await account?.query(api.users.getUser, {}))?.email).toBe(email);
    await page.reload();
    await expectSignedIn(context, [page], email);
  });
}

// Going back can replay a page from before the sign-in, with the Guest's token.
for (const screen of ["Home", "a Room"]) {
  test(`going back to ${screen} after signing in never looks signed out`, async ({
    context,
    page,
    registerContext,
  }) => {
    const roomUrl = await playAsGuest(page);
    const signedOut: string[] = [];
    await page.exposeFunction("sawSignedOut", (text: string) =>
      signedOut.push(text),
    );
    await page.addInitScript(() => {
      const { sawSignedOut } = window as unknown as {
        sawSignedOut: (text: string) => void;
      };
      const look = () => {
        for (const control of document.querySelectorAll("a, button")) {
          const text = control.textContent ?? "";
          if (/^(Sign in|Join as guest)$/.test(text)) sawSignedOut(text);
        }
        requestAnimationFrame(look);
      };
      look();
    });
    const guest = await clientFor(context);
    await page.goto(screen === "Home" ? "/" : roomUrl);
    await expect(
      screen === "Home"
        ? page.getByRole("heading", { name: "Your active rooms" })
        : page.getByText("house", { exact: true }).first(),
    ).toBeVisible();
    // A static page outside the app's layout, without a page load.
    await page.evaluate(() =>
      (
        window as unknown as { next: { router: { push(url: string): void } } }
      ).next.router.push("/how-to-play"),
    );
    await expect(page).toHaveURL("/how-to-play");

    const { email } = await registerContext(context);
    await expect.poll(() => guest?.query(api.users.getUser, {})).toBeNull();
    signedOut.length = 0;
    await page.goBack();

    if (screen === "Home") await expectSignedIn(context, [page], email);
    else
      await expect(
        page.getByText("house", { exact: true }).first(),
      ).toBeVisible();
    expect(signedOut).toEqual([]);
    await page.goto(roomUrl);
    await endRoom(page);
  });
}
