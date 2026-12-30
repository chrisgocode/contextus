import { expect, test } from "./fixtures";

// Most of these routes skip the auth middleware via the proxy.ts matcher, so a
// matcher change could break them without any other spec noticing.

test("serves the deployed version", async ({ request }) => {
  const response = await request.get("/api/version");

  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(await response.json()).toEqual({ version: expect.any(String) });
});

test("serves robots.txt and the sitemap", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toContain("text/plain");
  expect(await robots.text()).toContain("Sitemap:");

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"]).toContain("application/xml");
  expect(await sitemap.text()).toContain("<urlset");
});

test("renders the static content pages", async ({ page }) => {
  await page.goto("/privacy");
  await expect(
    page.getByRole("heading", { level: 1, name: "Privacy" }),
  ).toBeVisible();

  await page.goto("/how-to-play");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "How to play Contexto with friends",
    }),
  ).toBeVisible();

  await page.goto("/word-games-with-friends");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Multiplayer word games to play with friends online",
    }),
  ).toBeVisible();

  await page.goto("/games-like-contexto");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Games like Contexto: 5 word games about meaning",
    }),
  ).toBeVisible();
});

test("gives every page in the sitemap a canonical URL and a preview image", async ({
  request,
}) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(
    ([, url]) => url,
  );
  expect(urls.length).toBeGreaterThan(1);

  for (const url of urls) {
    const html = await (await request.get(new URL(url).pathname)).text();
    const canonical = html.match(/<link rel="canonical" href="(.*?)"/)?.[1];
    expect(canonical && new URL(canonical).href).toBe(url);
    expect(html).not.toMatch(/<meta name="robots" content="noindex/);

    // Absolute and on the production host, so fetch its path from this server.
    const imageUrl = html.match(
      /<meta property="og:image" content="(https:.*?)"/,
    )?.[1];
    expect(imageUrl).toBeDefined();
    const { pathname, search } = new URL(imageUrl!);
    const image = await request.get(pathname + search);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/png");
  }
});

test("shows the not-found page for an unknown route", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");

  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "Page not found" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to Contextus" }),
  ).toHaveAttribute("href", "/");
});

test("shows the profile not-found page for a missing profile", async ({
  page,
}) => {
  await page.goto("/user/doesnotexist");

  await expect(
    page.getByRole("heading", { name: "Profile not found" }),
  ).toBeVisible();
});

test("shows the profile not-found page for unknown profile routes", async ({
  page,
}) => {
  for (const path of ["/user", "/user/someone/extra"]) {
    const response = await page.goto(path);

    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Profile not found" }),
    ).toBeVisible();
  }
});

test("shows a not-found page for a malformed address", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const [path, heading] of [
    ["/user/%E0%A4%A", "Profile not found"],
    ["/user/%E0%A4%A.png", "Profile not found"],
    ["/user/someone/%E0%A4%A", "Profile not found"],
    ["/r/%E0%A4%A", "Page not found"],
    ["/ingest/%E0%A4%A", "Page not found"],
  ]) {
    const response = await page.goto(path);

    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("forbids framing and sends security headers", async ({ request }) => {
  for (const path of ["/", "/r/ABCD", "/privacy", "/api/version"]) {
    const headers = (await request.get(path)).headers();

    expect(headers["content-security-policy"]).toBe("frame-ancestors 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});
