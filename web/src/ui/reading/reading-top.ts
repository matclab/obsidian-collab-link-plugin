import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** What covers the top of the text as it scrolls (ADR-0075, OD6): the
 * view's header, which sticks at the top of what scrolls, and the block
 * that sticks under it (the bar, the legend). */
export interface Covers {
  header: Element;
  head: Element;
}

/** Where the text read starts, in the window's pixels: under the header
 * and the block that sticks under it. */
export function readingTop({ header, head }: Covers): number {
  return (
    Math.max(0, header.getBoundingClientRect().bottom) +
    head.getBoundingClientRect().height
  );
}

/** The editor's caret, followed as one types or moves, kept out from under
 * what covers the text: their heights, whatever the top of what scrolls;
 * none when the editor scrolls in its own column (side by side). */
export function coverMargins(
  covers: Covers,
  ownColumn: () => boolean,
): Extension {
  return EditorView.scrollMargins.of(() => ({
    top: ownColumn()
      ? 0
      : covers.header.getBoundingClientRect().height +
        covers.head.getBoundingClientRect().height,
  }));
}
