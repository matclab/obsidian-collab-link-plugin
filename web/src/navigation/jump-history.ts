// The places a view jumped from (ADR-0069): numbered as the tab's history
// entries are, so that the number an entry carries says where to go,
// whatever order the browser announces it in (§5). Pure.

/** Where the reader is (JH2): the editor's selection and the start of the
 * first line read, as positions in the text; and how far that line stood
 * from the top of what scrolls, in pixels, to put it back there. */
export interface Place {
  anchor: number;
  head: number;
  top: number;
  offset?: number;
}

/** At most this many places kept (JH4). */
export const JUMP_LIMIT = 100;

export class JumpHistory {
  readonly #places = new Map<number, Place>();
  #at: number;
  readonly #limit: number;

  /** Numbered from `start`, the tab's current entry. */
  constructor(start: number, limit = JUMP_LIMIT) {
    this.#at = start;
    this.#limit = limit;
  }

  /** The current number. */
  get at(): number {
    return this.#at;
  }

  has(n: number): boolean {
    return this.#places.has(n);
  }

  /** Before a jump: keeps `here` under the current number, forgets what
   * was ahead; the new current number. */
  leave(here: Place): number {
    this.#places.set(this.#at, here);
    for (const n of this.#places.keys()) {
      if (n > this.#at) this.#places.delete(n);
    }
    this.#at++;
    this.#trim();
    return this.#at;
  }

  /** Goes to number `n`, `here` kept under the one left: its place, if
   * known (JH7: else none, and `n` is current all the same). Without
   * `here` (no reader yet), nothing is kept. */
  go(n: number, here: Place | undefined): Place | undefined {
    if (here) this.#places.set(this.#at, here);
    this.#at = n;
    this.#trim();
    return this.#places.get(n);
  }

  /** The oldest forgotten, beyond the limit. */
  #trim(): void {
    while (this.#places.size > this.#limit) {
      this.#places.delete(Math.min(...this.#places.keys()));
    }
  }

  /** Forgets every place, `at` kept. */
  clear(): void {
    this.#places.clear();
  }

  /** Every place through `move`: a change of the text (JH3). */
  map(move: (pos: number) => number): void {
    for (const [n, place] of this.#places) {
      this.#places.set(n, {
        ...place,
        anchor: move(place.anchor),
        head: move(place.head),
        top: move(place.top),
      });
    }
  }
}
