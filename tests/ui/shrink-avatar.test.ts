import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { shrinkAvatar } from "@/lib/shrink-avatar";

const drawImage = vi.fn();
const close = vi.fn();
const encoded: string[] = [];
// What the browser's encoder answers with, by requested type.
let encoder: (type: string) => Blob | null;

const picture = (type: string, bytes = 900_000) =>
  new File([new Uint8Array(bytes)], "avatar", { type });

function decodesTo(width: number, height: number) {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width, height, close })),
  );
}

beforeEach(() => {
  drawImage.mockClear();
  close.mockClear();
  encoded.length = 0;
  encoder = (type) => new Blob([new Uint8Array(15_000)], { type });
  decodesTo(3000, 2000);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as unknown as null);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (done, type = "image/png") => {
      encoded.push(type);
      done(encoder(type));
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("crops the centre square and shrinks it to 256 pixels", async () => {
  const shrunk = await shrinkAvatar(picture("image/jpeg"));
  expect(shrunk.type).toBe("image/webp");
  expect(shrunk.size).toBe(15_000);
  expect(drawImage.mock.calls[0].slice(1)).toEqual([
    500, 0, 2000, 2000, 0, 0, 256, 256,
  ]);
  expect(close).toHaveBeenCalledOnce();
});

it("never enlarges a small picture", async () => {
  decodesTo(100, 120);
  await shrinkAvatar(picture("image/png"));
  expect(drawImage.mock.calls[0].slice(1)).toEqual([
    0, 10, 100, 100, 0, 0, 100, 100,
  ]);
});

it.each([
  ["image/jpeg", "image/jpeg"],
  // A PNG may be transparent, which JPEG can't store.
  ["image/png", "image/png"],
])(
  "stores a %s as %s when the browser can't write WebP",
  async (source, stored) => {
    encoder = (type) =>
      new Blob([new Uint8Array(20_000)], {
        type: type === "image/webp" ? "image/png" : type,
      });
    expect((await shrinkAvatar(picture(source))).type).toBe(stored);
  },
);

it("keeps a GIF as it is, so it stays animated", async () => {
  const gif = picture("image/gif");
  expect(await shrinkAvatar(gif)).toBe(gif);
  expect(encoded).toEqual([]);
});

it.each<[string, () => void]>([
  ["is already smaller", () => decodesTo(256, 256)],
  [
    "can't be decoded",
    () =>
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async () => {
          throw new DOMException("undecodable", "InvalidStateError");
        }),
      ),
  ],
  ["can't be encoded", () => (encoder = () => null)],
])("keeps the original when it %s", async (_, arrange) => {
  arrange();
  const original = picture("image/jpeg", 9_000);
  expect(await shrinkAvatar(original)).toBe(original);
});
