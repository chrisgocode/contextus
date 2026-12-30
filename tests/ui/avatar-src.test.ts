import { afterEach, beforeEach, expect, it, vi } from "vitest";

let avatarSrc: typeof import("@/lib/avatar-src").avatarSrc;
beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://happy-otter-1.convex.cloud");
  vi.resetModules();
  ({ avatarSrc } = await import("@/lib/avatar-src"));
});
afterEach(() => vi.unstubAllEnvs());

it("loads an uploaded picture at the size the app shows", () => {
  const upload = "https://happy-otter-1.convex.cloud/api/storage/abc-123";
  const src = new URL(avatarSrc(upload), "https://contextus.example");
  expect(src.pathname).toBe("/_next/image");
  expect(src.searchParams.get("url")).toBe(upload);
  expect(src.searchParams.get("w")).toBe("256");
});

it.each([
  "https://lh3.googleusercontent.com/a/photo=s96-c",
  "blob:https://contextus.example/1",
  "https://other-app-2.convex.cloud/api/storage/abc-123",
])("leaves %s alone", (src) => {
  expect(avatarSrc(src)).toBe(src);
});
