/** Keeps `block` stuck right under `header`, which sticks at the top of
 * what scrolls (ADR-0075, OD1): its `top`, the header's height, at once and
 * at each change of its size — a line more, folded while writing (OD4), a
 * width. Observed in the view's window (Obsidian may open the view in
 * another); without an observer (jsdom), once. Returns how to stop. */
export function stickUnder(
  block: HTMLElement,
  header: HTMLElement,
): () => void {
  const follow = () => {
    block.style.top = `${header.getBoundingClientRect().height}px`;
  };
  follow();
  const Observer = header.ownerDocument.defaultView?.ResizeObserver;
  if (typeof Observer !== "function") return () => {};
  // The size now, read at delivery: the last observation wins.
  const observer = new Observer(follow);
  observer.observe(header);
  return () => observer.disconnect();
}
