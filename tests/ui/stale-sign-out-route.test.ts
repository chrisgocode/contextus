import { type NextFetchEvent, NextRequest, NextResponse } from "next/server";
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/stale/route";

const auth = vi.hoisted(() => ({
  middleware: vi.fn(),
}));

vi.mock("@convex-dev/auth/nextjs/server", () => ({
  convexAuthNextjsMiddleware: () => auth.middleware,
}));

const { default: proxy } = await import("@/proxy");

const event = {} as NextFetchEvent;

// Tabs opened before the page stopped asking reload once this succeeds.
it("answers an old tab's stale sign-out without touching its cookies", async () => {
  const response = POST();

  expect(response.status).toBe(204);
  expect(response.headers.getSetCookie()).toEqual([]);
});

it("passes other requests to Convex Auth", async () => {
  const request = new NextRequest("https://contextus.test/r/ABC123");

  await proxy(request, event);

  expect(auth.middleware).toHaveBeenCalledWith(request, event);
});

it.each(["", "__Host-"])(
  "keeps the OAuth verifier when a %s token refresh completes",
  async (prefix) => {
    const response = NextResponse.json({ tokens: { token: "new" } });
    response.cookies.set(`${prefix}__convexAuthJWT`, "new");
    response.cookies.set(`${prefix}__convexAuthRefreshToken`, "refresh");
    response.cookies.set(`${prefix}__convexAuthOAuthVerifier`, "", {
      expires: new Date(0),
    });
    auth.middleware.mockResolvedValue(response);

    const result = await proxy(
      new NextRequest("http://localhost:3100/api/auth", {
        method: "POST",
        body: JSON.stringify({
          action: "auth:signIn",
          args: { refreshToken: "dummy" },
        }),
      }),
      event,
    );

    expect(result?.headers.getSetCookie()).toEqual([
      expect.stringContaining(`${prefix}__convexAuthJWT=new`),
      expect.stringContaining(`${prefix}__convexAuthRefreshToken=refresh`),
    ]);
    expect(result?.headers.has("x-middleware-set-cookie")).toBe(false);
  },
);

function verifierCleared(response: NextResponse) {
  response.cookies.set("__convexAuthJWT", "new");
  response.cookies.set("__convexAuthOAuthVerifier", "", {
    expires: new Date(0),
  });
  auth.middleware.mockResolvedValue(response);
}

it("keeps the OAuth verifier when loading a page refreshes the token", async () => {
  verifierCleared(NextResponse.next());

  const result = await proxy(
    new NextRequest("http://localhost:3100/r/ABC123"),
    event,
  );

  expect(result?.headers.getSetCookie()).toEqual([
    expect.stringContaining("__convexAuthJWT=new"),
  ]);
});

it.each([
  [
    "a code exchange",
    () => NextResponse.redirect("http://localhost:3100/"),
    new NextRequest("http://localhost:3100/?code=123"),
  ],
  [
    "signing out",
    () => NextResponse.json(null),
    new NextRequest("http://localhost:3100/api/auth", {
      method: "POST",
      body: JSON.stringify({ action: "auth:signOut" }),
    }),
  ],
])("still clears the OAuth verifier after %s", async (_, response, request) => {
  verifierCleared(response());

  const result = await proxy(request, event);

  expect(result?.headers.getSetCookie()).toContainEqual(
    expect.stringContaining("__convexAuthOAuthVerifier=;"),
  );
});
