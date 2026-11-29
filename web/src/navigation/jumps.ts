// Back to the previous position (ADR-0069): the view's jumps, its keys,
// and, on the page, the tab's history, which announces later where it
// arrived (`popstate`, §5). The view never works out where it arrives: it
// goes to the number the entry carries. Pure: the reader and the tab are
// given.
import { JumpHistory, type Place } from "./jump-history.js";

/** The tab's history (JH6): entries at the same address, each carrying a
 * number; the page's, never the plugin's. */
export interface TabHistory {
  /** The current entry's number; none for an entry not the page's. */
  current(): number | undefined;
  /** A new entry after the current one, carrying `n`. */
  push(n: number): void;
  back(): void;
  forward(): void;
  /** Called with the number of the entry arrived at, once the tab is
   * there; none for an entry not the page's. Returns how to stop. */
  listen(arrived: (n: number | undefined) => void): () => void;
}

/** Where the reader is, and how to bring it somewhere. */
export interface JumpSurface {
  here(): Place;
  show(place: Place): void;
}

export interface Jumps {
  /** The reading surfaces are there: from now on jumps are kept. */
  attach(surface: JumpSurface): void;
  /** Before a jump (JH1): where the reader is, kept. */
  leaving(): void;
  /** Alt+←, Alt+→ (JH5), a host's commands. */
  back(): void;
  forward(): void;
  /** A change of the text, through which every kept place moves (JH3). */
  map(move: (pos: number) => number): void;
  /** The current number. */
  readonly at: number;
  destroy(): void;
}

/** The page's opening, numbered by the tab's history. */
const OPENING = 0;

export function createJumps(history?: TabHistory): Jumps {
  const places = new JumpHistory(history?.current() ?? OPENING);
  let surface: JumpSurface | undefined;
  /** The steps asked of the tab and not yet announced, in order: a second
   * Alt+← before the first arrives goes on from where the first leads,
   * and so does a jump made meanwhile, after which the tab applies them. */
  const asked: (-1 | 1)[] = [];
  /** On an entry not the page's: the tab's entries no longer follow the
   * numbers kept, which a jump from here would make wrong. */
  let away = false;
  const arrive = (n: number) => {
    const place = places.go(n, surface?.here());
    if (place) surface?.show(place);
  };
  const stop = history?.listen((n) => {
    asked.shift();
    // An entry not the page's (another address typed): left alone.
    away = n === undefined;
    if (n !== undefined) arrive(n);
  });
  const step = (by: -1 | 1) => {
    if (!surface || away) return;
    const to = asked.reduce((sum, step) => sum + step, places.at) + by;
    // Only to a place kept: Alt+← never leaves the page.
    if (!places.has(to)) return;
    if (!history) {
      arrive(to);
      return;
    }
    asked.push(by);
    if (by < 0) history.back();
    else history.forward();
  };
  return {
    attach(given) {
      surface = given;
    },
    leaving() {
      if (!surface) return;
      // From an entry not the page's: what is behind it isn't ours to
      // count on.
      if (away) places.clear();
      away = false;
      const n = places.leave(surface.here());
      history?.push(n);
    },
    back: () => step(-1),
    forward: () => step(1),
    map: (move) => places.map(move),
    get at() {
      return places.at;
    },
    destroy() {
      stop?.();
    },
  };
}
