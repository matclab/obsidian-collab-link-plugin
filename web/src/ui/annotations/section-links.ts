// A link to a section in an annotation's text (ADR-0070, SL3, SL4): one
// listener on the view for every card — margin, panel, Review, sheet —,
// before the card's own: the address never changes (ADR-0021 §3), the
// card isn't chosen by it, and the view goes to the heading.

/** Listens on `root`, in the capture phase; returns how to stop. */
export function followSectionLinks(
  root: EventTarget,
  options: {
    /** Goes to the section `id` names; false when there is none. */
    follow(id: string): boolean;
    notFound(): void;
  },
): () => void {
  const onClick = (event: Event) => {
    const link = (event.target as Element | null)?.closest?.("a.heading-link");
    const href = link?.getAttribute("href");
    if (!href?.startsWith("#")) return;
    event.preventDefault();
    event.stopPropagation();
    let id = href.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // a malformed escape: the id as written
    }
    if (!options.follow(id)) options.notFound();
  };
  root.addEventListener("click", onClick, true);
  return () => root.removeEventListener("click", onClick, true);
}
