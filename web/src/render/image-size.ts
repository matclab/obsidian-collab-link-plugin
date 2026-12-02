/** An image's size, written at the end of its text as Obsidian does
 * (ADR-0078): `|300`, `|300x200`, its bar escaped or not. Pure: the
 * preview reads it on an image's text, the editor on its source. */
export interface ImageSize {
  width: number;
  height?: number;
}

const SUFFIX = /\\?\|([1-9]\d{0,3})(?:x([1-9]\d{0,3}))?$/;

/** The text without its size, and the size; the text as it is if it ends
 * with no size (TI1). */
export function imageSize(alt: string): { alt: string; size?: ImageSize } {
  const found = SUFFIX.exec(alt);
  if (!found) return { alt };
  const width = Number(found[1]);
  const height = found[2] === undefined ? undefined : Number(found[2]);
  return {
    alt: alt.slice(0, found.index),
    size: height === undefined ? { width } : { width, height },
  };
}
