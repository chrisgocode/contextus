import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, render, screen } from "./test-utils";

const upload = "https://happy-otter-1.convex.cloud/api/storage/abc-123";
let loading: FakeImage[] = [];

// Radix loads the picture with `new Image()` before showing it.
class FakeImage extends EventTarget {
  src = "";
  complete = false;
  naturalWidth = 0;
  constructor() {
    super();
    loading.push(this);
  }
}

let ui: typeof import("@/components/ui/avatar");
beforeEach(async () => {
  loading = [];
  vi.stubGlobal("Image", FakeImage);
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://happy-otter-1.convex.cloud");
  vi.resetModules();
  ui = await import("@/components/ui/avatar");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const finish = (event: "load" | "error") =>
  act(async () => {
    const image = loading.at(-1)!;
    image.complete = true;
    image.naturalWidth = event === "load" ? 256 : 0;
    image.dispatchEvent(new Event(event));
  });

async function show() {
  await act(async () => {
    render(
      <ui.Avatar>
        <ui.AvatarImage src={upload} alt="Alex" />
        <ui.AvatarFallback>A</ui.AvatarFallback>
      </ui.Avatar>,
    );
  });
}

it("shows the small version of an uploaded picture", async () => {
  await show();
  await finish("load");
  expect(screen.getByAltText("Alex").getAttribute("src")).toContain(
    "/_next/image?url=",
  );
});

it("shows the original when the small version can't be loaded", async () => {
  await show();
  await finish("error");
  expect(loading.at(-1)!.src).toBe(upload);
  await finish("load");
  expect(screen.getByAltText("Alex")).toHaveAttribute("src", upload);
});

it("shows the initial when the original can't be loaded either", async () => {
  await show();
  await finish("error");
  await finish("error");
  expect(screen.queryByAltText("Alex")).toBeNull();
  expect(screen.getByText("A")).toBeVisible();
});
