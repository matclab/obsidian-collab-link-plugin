/** Before the header goes to a second line, « Partager », « Document »
 * and the identity chip fold to their icons (class `compact`,
 * `Header.svelte`, ADR-0082); they unfold
 * as soon as they fit again. */

interface Span {
  top: number;
  bottom: number;
}

/** No item starts below another's bottom: one line. An empty item (the
 * spacer, an empty place) counts for nothing. */
export function onOneLine(items: readonly Span[]): boolean {
  const full = items.filter((item) => item.bottom > item.top);
  return full.every((a) => full.every((b) => b.top < a.bottom));
}

/** The check, to run at each change of the bar or of its content: with
 * the labels first, then without them if the items wrap. Synchronous,
 * before the frame is drawn: never seen unfolded. */
export function compactWhenWrapped(bar: HTMLElement): () => void {
  const fits = () =>
    onOneLine(Array.from(bar.children, (item) => item.getBoundingClientRect()));
  return () => {
    bar.classList.remove("compact");
    if (!fits()) bar.classList.add("compact");
  };
}
