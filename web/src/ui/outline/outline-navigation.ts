// Going to a heading, and which one is read (docs/phase-16-plan-du-document.md,
// decision 6): in the editor when it is shown, else in the preview.
import { EditorView } from "@codemirror/view";
import type { Place } from "../../navigation/jump-history.js";
import { headingForFragment } from "../../outline/fragment.js";
import type { OutlineIndex } from "../../outline/outline-index.js";
import type { OutlineHeading } from "../../outline/outline.js";
import { type HeadingTarget, resolveHeading } from "../../outline/resolve.js";

/** Where the text is read. */
export interface ReadingSurfaces {
  view: EditorView;
  /** The rendering: its top-level blocks carry their source lines
   * (`data-line`). */
  previewRoot: HTMLElement;
  /** The editor scrolls in its own column (side by side), not with the
   * view. */
  ownColumn(): boolean;
  /** Where the reading area starts, in the window's pixels: under the
   * view's header, which stays at the top, and the block that sticks under
   * it (ADR-0075, OD6). */
  readingTop(): number;
  /** Where the view's header ends, in the window's pixels: what sticks
   * beside the text (the outline's column) stops there (default: the
   * reading area's top). */
  headerBottom?(): number;
  /** Told before a jump (ADR-0069, JH1): where the reader is, kept. */
  leaving?(): void;
}

/** Room left above a heading brought to the top. */
const ROOM = 8;
/** How far below the reading area's top a line still counts as read. */
const READ_BELOW = 16;

const editorShown = (surfaces: ReadingSurfaces) => !surfaces.view.dom.hidden;

function previewBlocks(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(":scope > [data-line]"));
}

/** Room above what is brought to the top: under the view's header, unless
 * the editor scrolls in its own column. */
const topMargin = (surfaces: ReadingSurfaces) =>
  (surfaces.ownColumn() ? 0 : Math.max(0, surfaces.readingTop())) + ROOM;

/** The margin to give CodeMirror for a line brought to `wanted` pixels
 * under the top of what scrolls: it already keeps its scroll margins
 * clear (`coverMargins`, the covers' heights, ADR-0075 OD6) and adds
 * them to the margin given. */
function editorMargin(view: EditorView, wanted: number): number {
  let covered = 0;
  for (const margins of view.state.facet(EditorView.scrollMargins)) {
    covered = Math.max(covered, margins(view)?.top ?? 0);
  }
  return Math.max(0, wanted - covered);
}

/** Brings the preview's block that holds source line `line` (from 0) to
 * the top of what is read. */
function showPreviewLine(
  surfaces: ReadingSurfaces,
  line: number,
  margin: number,
): void {
  const { previewRoot } = surfaces;
  let block: HTMLElement | undefined;
  for (const candidate of previewBlocks(previewRoot)) {
    if (Number(candidate.dataset.line) > line) break;
    block = candidate;
  }
  previewRoot.style.setProperty("--reading-top", `${margin}px`);
  block?.scrollIntoView?.({ block: "start" });
}

/** Brings `heading` to the top of what is read: the editor's caret on it,
 * the editor focused; or the preview's block that holds its line. A jump
 * (ADR-0069, JH1). */
export function goToHeading(
  surfaces: ReadingSurfaces,
  heading: OutlineHeading,
): void {
  surfaces.leaving?.();
  const margin = topMargin(surfaces);
  if (editorShown(surfaces)) {
    const { view } = surfaces;
    view.dispatch({
      selection: { anchor: heading.from },
      effects: EditorView.scrollIntoView(heading.from, {
        y: "start",
        yMargin: editorMargin(view, margin),
      }),
      userEvent: "select",
    });
    view.focus();
    return;
  }
  showPreviewLine(surfaces, heading.line, margin);
}

/** Brings position `at` into view, centred, the caret where it is: a
 * person's (phase 43, decision 3). A jump (ADR-0069, JH1). */
export function goToPosition(surfaces: ReadingSurfaces, at: number): void {
  surfaces.leaving?.();
  const { view } = surfaces;
  const pos = Math.max(0, Math.min(at, view.state.doc.length));
  if (editorShown(surfaces)) {
    view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
    return;
  }
  const line = view.state.doc.lineAt(pos).number - 1;
  showPreviewLine(surfaces, line, topMargin(surfaces));
}

/** Where the reader is (ADR-0069, JH2): the editor's selection, and the
 * start of the first line read — the editor's, or the preview's. */
export function placeOf(surfaces: ReadingSurfaces): Place {
  const { view } = surfaces;
  const { doc, selection } = view.state;
  const top = doc.line(Math.min(topLine(surfaces) + 1, doc.lines)).from;
  const { anchor, head } = selection.main;
  if (!editorShown(surfaces)) return { anchor, head, top };
  // Where that line stands under what scrolls: the window, or the
  // editor's own column.
  const scrolled = surfaces.ownColumn()
    ? view.scrollDOM.getBoundingClientRect().top
    : 0;
  const offset = view.documentTop + view.lineBlockAt(top).top - scrolled;
  return { anchor, head, top, offset };
}

/** Brings the reader back to `place`: its selection, and its first line
 * at the top of what is read; within the text, which may have shrunk. */
export function goToPlace(surfaces: ReadingSurfaces, place: Place): void {
  const { view } = surfaces;
  const length = view.state.doc.length;
  const within = (pos: number) => Math.max(0, Math.min(pos, length));
  const top = within(place.top);
  const margin = topMargin(surfaces);
  if (editorShown(surfaces)) {
    // Where it stood, never under the view's header.
    const yMargin = editorMargin(
      view,
      Math.max(margin, place.offset ?? margin),
    );
    view.dispatch({
      selection: { anchor: within(place.anchor), head: within(place.head) },
      effects: EditorView.scrollIntoView(top, { y: "start", yMargin }),
      userEvent: "select",
    });
    return;
  }
  view.dispatch({
    selection: { anchor: within(place.anchor), head: within(place.head) },
  });
  showPreviewLine(surfaces, view.state.doc.lineAt(top).number - 1, margin);
}

/** Goes to the heading `target` names in the text now; false when there
 * is none (decision 8). */
export function revealHeading(
  index: OutlineIndex,
  surfaces: ReadingSurfaces,
  target: HeadingTarget,
): boolean {
  const headings = index.current();
  const found = resolveHeading(headings, target);
  if (found === undefined) return false;
  goToHeading(surfaces, headings[found] as OutlineHeading);
  return true;
}

/** Goes to the heading an in-document link, `[t](#id)`, leads to; false when it
 * leads to none. */
export function goToAnchor(
  index: OutlineIndex,
  surfaces: ReadingSurfaces,
  id: string,
): boolean {
  const headings = index.current();
  const found = headingForFragment(headings, id);
  if (found === undefined) return false;
  goToHeading(surfaces, headings[found] as OutlineHeading);
  return true;
}

/** The source line at the top of what is read, from 0. */
export function topLine(surfaces: ReadingSurfaces): number {
  const reading = surfaces.readingTop();
  if (editorShown(surfaces)) {
    const { view } = surfaces;
    const top = Math.max(view.scrollDOM.getBoundingClientRect().top, reading);
    const y = top + READ_BELOW - view.documentTop;
    if (y <= 0) return 0;
    const block = view.lineBlockAtHeight(y);
    return view.state.doc.lineAt(block.from).number - 1;
  }
  const { previewRoot } = surfaces;
  const top =
    Math.max(previewRoot.getBoundingClientRect().top, reading) + READ_BELOW;
  let line = 0;
  for (const block of previewBlocks(previewRoot)) {
    if (block.getBoundingClientRect().top > top) break;
    line = Number(block.dataset.line);
  }
  return line;
}

/** The heading whose section `line` is in: the last one at or above it. */
export function currentHeading(
  headings: readonly OutlineHeading[],
  line: number,
): number | undefined {
  let current: number | undefined;
  for (let i = 0; i < headings.length; i++) {
    if ((headings[i] as OutlineHeading).line > line) break;
    current = i;
  }
  return current;
}
