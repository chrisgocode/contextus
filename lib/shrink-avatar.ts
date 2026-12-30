// Avatars show at 80 CSS pixels at most, so 256 covers a 3x screen.
const AVATAR_PIXELS = 256;
const QUALITY = 0.85;

/**
 * Shrinks a chosen profile picture to the size the app shows, so a Room's
 * players don't each download the original photo. Crops to the centre square,
 * as `object-cover` does for display.
 *
 * Returns the original when shrinking can't help: GIFs, which would lose their
 * animation, pictures the browser can't decode, and files already smaller.
 */
export async function shrinkAvatar(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const pixels = Math.min(side, AVATAR_PIXELS);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = pixels;
    const context = canvas.getContext("2d");
    if (context === null) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      pixels,
      pixels,
    );
    let shrunk = await encode(canvas, "image/webp");
    // Safari can't write WebP and answers with a PNG, several times larger
    // than a JPEG of the same photo. Other types may have transparency.
    if (shrunk?.type !== "image/webp" && file.type === "image/jpeg") {
      shrunk = await encode(canvas, "image/jpeg");
    }
    return shrunk !== null && shrunk.size < file.size ? shrunk : file;
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, QUALITY),
  );
}
