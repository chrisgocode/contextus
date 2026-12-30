import { getImageProps } from "next/image";

const uploads = `${process.env.NEXT_PUBLIC_CONVEX_URL}/api/storage/`;

/**
 * The address to load a player's picture from. Uploads can be photos of up to
 * 1 MB, so they come through Next's image route at the size the app shows.
 * Everything else, such as a Google picture or a local preview, is left alone.
 */
export function avatarSrc(src: string) {
  if (!src.startsWith(uploads)) return src;
  // 80 CSS pixels at most, so this 256-pixel version covers a 3x screen. One
  // size everywhere means each picture is made and downloaded once.
  return getImageProps({ src, alt: "", width: 128, height: 128 }).props.src;
}
