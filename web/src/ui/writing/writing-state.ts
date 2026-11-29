/** Whether one is writing in a view (ADR-0075, OD2, OD4, OD5; ADR-0076). */
export interface WritingState {
  writing(): boolean;
  destroy(): void;
}

/** Writing while the focus is where `writes` says (the editor, the
 * formatting line): told on `root` by `data-writing`, which the styles of
 * a narrow view read (OD2, OD4). Decided from where the focus goes: in
 * its event, or, when a press moved it, at the press's release (ADR-0076):
 * the click's target is set by then, and nothing has moved under the
 * pointer or the finger. The window losing the focus to another
 * application changes nothing. As the state changes, what is over the text
 * changes height: what holds the view scrolls by as much, and what the
 * focus went to stays where it was on the screen (OD5): the text
 * (`anchor`), or the control that took it. */
export function trackWriting(options: {
  root: HTMLElement;
  writes: (target: EventTarget | null) => boolean;
  anchor: Element;
  /** Scrolls what holds the view (default: its nearest ancestor that
   * scrolls, else the document). */
  scrollBy?: (dy: number) => void;
  windowFocused?: () => boolean;
}): WritingState {
  const { root, writes, anchor } = options;
  const scrollBy =
    options.scrollBy ?? ((dy) => scrollerOf(root).scrollBy(0, dy));
  const windowFocused =
    options.windowFocused ?? (() => root.ownerDocument.hasFocus());
  let writing = false;
  /** A press in the view, not yet released: the focus it moves waits. */
  let pressed = false;
  let pending: { to: EventTarget | null } | undefined;
  const set = (to: EventTarget | null) => {
    const next = writes(to);
    if (next === writing) return;
    writing = next;
    const still = !next && to instanceof Element ? to : anchor;
    const before = still.getBoundingClientRect().top;
    root.toggleAttribute("data-writing", next);
    const moved = still.getBoundingClientRect().top - before;
    if (moved !== 0) scrollBy(moved);
  };
  const change = (to: EventTarget | null) => {
    if (pressed) pending = { to };
    else set(to);
  };
  const onIn = (event: FocusEvent) => change(event.target);
  const onOut = (event: FocusEvent) => {
    // To no element: a tap on nothing, or the window left.
    if (event.relatedTarget === null && !windowFocused()) return;
    change(event.relatedTarget);
  };
  // A press's mouse events, a tap's too (sent after the touch's): its
  // focus moves on `mousedown`, before its listeners know it.
  const onPress = () => {
    pressed = true;
  };
  // Released anywhere: the document's.
  const onRelease = () => {
    if (!pressed) return;
    pressed = false;
    const waiting = pending;
    pending = undefined;
    if (waiting) set(waiting.to);
  };
  const doc = root.ownerDocument;
  root.addEventListener("focusin", onIn);
  root.addEventListener("focusout", onOut);
  root.addEventListener("mousedown", onPress, true);
  doc.addEventListener("mouseup", onRelease, true);
  return {
    writing: () => writing,
    destroy() {
      root.removeEventListener("focusin", onIn);
      root.removeEventListener("focusout", onOut);
      root.removeEventListener("mousedown", onPress, true);
      doc.removeEventListener("mouseup", onRelease, true);
      writing = false;
      root.removeAttribute("data-writing");
    },
  };
}

/** The nearest ancestor that scrolls (Obsidian's view), else the
 * document's scrolling element (the page). */
function scrollerOf(element: Element): Element {
  const view = element.ownerDocument.defaultView;
  for (let at = element.parentElement; at && view; at = at.parentElement) {
    const { overflowY } = view.getComputedStyle(at);
    if (
      /auto|scroll|overlay/.test(overflowY) &&
      at.scrollHeight > at.clientHeight
    )
      return at;
  }
  return (
    element.ownerDocument.scrollingElement ??
    element.ownerDocument.documentElement
  );
}
