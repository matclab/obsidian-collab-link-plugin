import {
  type EditorState,
  type Extension,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import type {
  AnnotationIndex,
  Presence,
  RemotePresence,
} from "../../lib/src/index.js";
import { t } from "../i18n/index.js";
import { count } from "../perf/index.js";
import { liveReveal, revealSource } from "./live-reveal.js";

/** How long a name shows after its page last changed what it shows, or
 * after going to it (ADR-0072 EC2, EC5). */
export const NAME_SHOWN_MS = 3_000;

const setCursors = StateEffect.define<{
  others: Shown[];
  now: number;
  goneTo: ReadonlyMap<string, number>;
}>();
/** The names whose time is up fold into their flag (ADR-0072 EC2). */
const foldNames = StateEffect.define<number>();

/** How a presence is named on its caret. */
export interface CursorNames {
  name(other: RemotePresence): { name: string; attested: boolean };
  subscribe(listener: () => void): () => void;
}

/** Per view: its cursors' refresh, how they are named, and when one was
 * last gone to (ADR-0072 EC5). */
const named = new WeakMap<
  EditorView,
  {
    refresh: () => void;
    names?: CursorNames | undefined;
    goneTo: Map<string, number>;
    schedule: () => void;
  }
>();

/** A caret, its flag, and the name above it: attested, or the one chosen;
 * shown until `until` (ADR-0072 EC2), folded into the flag after. */
class Caret extends WidgetType {
  constructor(
    readonly key: string,
    readonly name: string,
    readonly color: string,
    readonly attested: boolean,
    readonly until: number,
    readonly shown: boolean,
  ) {
    super();
  }

  folded(): Caret {
    return new Caret(
      this.key,
      this.name,
      this.color,
      this.attested,
      this.until,
      false,
    );
  }

  override eq(other: Caret): boolean {
    return (
      other.name === this.name &&
      other.color === this.color &&
      other.attested === this.attested &&
      other.shown === this.shown
    );
  }

  toDOM(): HTMLElement {
    // A bar of no width, the name floating above it: the text doesn't
    // move (index.html).
    const caret = document.createElement("span");
    caret.className = this.shown
      ? "cm-remote-caret cm-remote-named"
      : "cm-remote-caret";
    caret.style.borderLeftColor = this.color;
    // Not read in the text: who is here, the list of those present says
    //.
    caret.setAttribute("aria-hidden", "true");
    // Hovered, it shows the name (ADR-0072 EC1, EC3).
    const flag = document.createElement("span");
    flag.className = "cm-remote-flag";
    flag.style.backgroundColor = this.color;
    flag.title = this.attested
      ? t().cursorVerified(this.name)
      : t().cursorNotVerified(this.name);
    const label = document.createElement("span");
    label.className = isBright(this.color)
      ? "cm-remote-name cm-remote-name-bright"
      : "cm-remote-name";
    label.style.backgroundColor = this.color;
    label.textContent = this.name;
    caret.append(flag, label);
    return caret;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** A presence as its caret shows it: the attested name, if it is. */
type Shown = RemotePresence & { attested?: boolean };

function build(
  others: Shown[],
  length: number,
  now: number,
  goneTo: ReadonlyMap<string, number>,
): DecorationSet {
  const ranges = [];
  for (const { key, name, color, anchor, head, attested, shownAt } of others) {
    if (head === undefined) continue; // not resolvable yet (R-P4)
    const at = Math.min(head, length);
    if (anchor !== undefined && anchor !== head) {
      const from = Math.min(anchor, at, length);
      const to = Math.min(Math.max(anchor, at), length);
      if (to > from) {
        ranges.push(
          Decoration.mark({
            class: "cm-remote-selection",
            attributes: { style: `background-color: ${color}33` },
          }).range(from, to),
        );
      }
    }
    const until =
      Math.max(shownAt, goneTo.get(key) ?? Number.NEGATIVE_INFINITY) +
      NAME_SHOWN_MS;
    ranges.push(
      Decoration.widget({
        widget: new Caret(
          key,
          name,
          color,
          attested ?? false,
          until,
          now < until,
        ),
        side: 1,
      }).range(at),
    );
  }
  return Decoration.set(ranges, true);
}

/** A decoration's caret, if it is one (a selection's mark is not). */
function caretOf(decoration: Decoration): Caret | undefined {
  const { widget } = decoration.spec as { widget?: unknown };
  return widget instanceof Caret ? widget : undefined;
}

/** `cursors`, the names whose time is up at `now` folded; the same set if
 * none is. */
function fold(cursors: DecorationSet, now: number): DecorationSet {
  const ranges = [];
  let changed = false;
  for (let at = cursors.iter(); at.value; at.next()) {
    const widget = caretOf(at.value);
    if (widget?.shown && widget.until <= now) {
      changed = true;
      ranges.push(
        Decoration.widget({ widget: widget.folded(), side: 1 }).range(at.from),
      );
    } else {
      ranges.push(at.value.range(at.from, at.to));
    }
  }
  return changed ? Decoration.set(ranges, true) : cursors;
}

/** When the first name shown in `cursors` folds, if one is. */
function nextFold(cursors: DecorationSet): number | undefined {
  let next: number | undefined;
  for (let at = cursors.iter(); at.value; at.next()) {
    const widget = caretOf(at.value);
    if (widget?.shown) {
      next = next === undefined ? widget.until : Math.min(next, widget.until);
    }
  }
  return next;
}

/** Whether black reads better than white on `color` (`#rrggbb`), by the
 * contrast of WCAG: the name's text on its caret's color. */
export function isBright(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05);
}

/** A box on the screen, as `getBoundingClientRect` gives it. */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Whether a name's box meets a caret's (ADR-0072 EC4): a caret on the
 * line below the name, its own, doesn't. */
export function covers(label: Box, caret: Box): boolean {
  return (
    caret.left <= label.right &&
    caret.right >= label.left &&
    caret.top < label.bottom &&
    caret.bottom > label.top
  );
}

/** A name shown yields while it meets one of the reader's carets
 * (ADR-0072 EC4), measured after each layout of the editor. */
const yieldToCarets = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {
      this.request();
    }

    update(): void {
      this.request();
    }

    request(): void {
      const cursors = this.view.state.field(field, false);
      if (!cursors || nextFold(cursors) === undefined) return;
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          count("presence.cover");
          const carets = view.state.selection.ranges.flatMap((range) => {
            const box = view.coordsAtPos(range.head);
            return box ? [box] : [];
          });
          return Array.from(
            view.contentDOM.querySelectorAll<HTMLElement>(".cm-remote-named"),
            (caret) => {
              const label = caret.querySelector(".cm-remote-name");
              const box = label?.getBoundingClientRect();
              return {
                caret,
                covering:
                  box !== undefined && carets.some((at) => covers(box, at)),
              };
            },
          );
        },
        write: (names) => {
          for (const { caret, covering } of names) {
            caret.classList.toggle("cm-remote-yield", covering);
          }
        },
      });
    }
  },
);

const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(cursors, transaction) {
    // Between two resolutions, the carets follow the text like any
    // decoration: through local typing and remote changes alike.
    let next = cursors.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setCursors)) {
        next = build(
          effect.value.others,
          transaction.state.doc.length,
          effect.value.now,
          effect.value.goneTo,
        );
      } else if (effect.is(foldNames)) {
        next = fold(next, effect.value);
      }
    }
    return next;
  },
  provide: (self) => EditorView.decorations.from(self),
});

const noPositions: readonly number[] = [];
const positionsOf = new WeakMap<DecorationSet, readonly number[]>();

/** Where the others' carets and selections stand in `state` (ADR-0055
 * §12): the same array while they don't move. */
export function remoteCaretPositions(state: EditorState): readonly number[] {
  const cursors = state.field(field, false);
  if (!cursors || cursors.size === 0) return noPositions;
  let positions = positionsOf.get(cursors);
  if (!positions) {
    const found: number[] = [];
    cursors.between(0, state.doc.length, (from, to) => {
      found.push(from, to);
    });
    positions = found;
    positionsOf.set(cursors, positions);
  }
  return positions;
}

/** Shows the others' cursors in `view` (ADR-0025 §7). They are resolved
 * when a state arrives that changes what they show (R-P7), and after a
 * change of the docs (`index`: never the editor's own typing) only while
 * one doesn't resolve yet (R-P4). Returns a stop. */
export function attachRemoteCursors(
  view: EditorView,
  presence: Presence,
  index: Pick<AnnotationIndex, "subscribe">,
): () => void {
  let unresolved = false;
  let shown: number | undefined;
  const goneTo = new Map<string, number>();
  // One timer per view, set for the first name to fold (ADR-0072 EC2).
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const schedule = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    const next = nextFold(view.state.field(field));
    if (next === undefined) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        // Early (the clock set back): nothing folds, set again.
        view.dispatch({ effects: foldNames.of(Date.now()) });
        schedule();
      },
      Math.max(0, next - Date.now()),
    );
  };
  const refresh = () => {
    count("presence.resolve");
    shown = presence.shown();
    const others = presence.others();
    unresolved = others.some((other) => other.head === undefined);
    for (const key of goneTo.keys()) {
      if (!others.some((other) => other.key === key)) goneTo.delete(key);
    }
    const names = named.get(view)?.names;
    view.dispatch({
      effects: setCursors.of({
        others: names
          ? others.map((other) => ({ ...other, ...names.name(other) }))
          : others,
        now: Date.now(),
        goneTo,
      }),
    });
    schedule();
  };
  named.set(view, { refresh, goneTo, schedule });
  view.dispatch({
    effects: StateEffect.appendConfig.of([
      field as Extension,
      yieldToCarets,
      // Live formatting keeps each caret and selection in sight.
      liveReveal.compute([field], (state) =>
        revealSource(state.field(field), () => "cursor"),
      ),
    ]),
  });
  const stops = [
    presence.subscribe(() => {
      if (presence.shown() !== shown) refresh();
    }),
    index.subscribe(() => {
      if (unresolved) refresh();
    }),
  ];
  return () => {
    stopped = true;
    schedule();
    for (const stop of stops) stop();
  };
}

/** Shows the name on `key`'s caret for a while, as when it moves
 * (ADR-0072 EC5): someone gone to from the list of those present. */
export function showRemoteName(view: EditorView, key: string): void {
  const entry = named.get(view);
  if (!entry) return;
  entry.goneTo.set(key, Date.now());
  entry.refresh();
}

/** Names the cursors of `view` by `names`: the attested
 * name of a presence that is, as the list of those present shows it;
 * shown again whenever `names` changes. Returns a stop. */
export function nameRemoteCursors(
  view: EditorView,
  names: CursorNames,
): () => void {
  const entry = named.get(view);
  if (!entry) return () => {};
  entry.names = names;
  const stop = names.subscribe(() => entry.refresh());
  entry.refresh();
  return () => {
    stop();
    if (entry.names === names) entry.names = undefined;
  };
}
