/** What I set aside (ADR-0050 §4, ADR-0073): an annotation's id → the id
 * of its last entry when I did, whether set aside or put back, and the
 * click's order (MC4). Kept in the page's local record (ADR-0022), never
 * in the document; merged with what the tab's store knows, which shares it
 * with my other devices. */
import { type AsideValue, asideN, mergeAside } from "../../lib/src/index.js";
import type { SetAsideSource } from "./awaiting-index.js";

/** As the record keeps it: a pair from before ADR-0073 (set aside, n 0),
 * or the whole value. */
export type StoredAside =
  | readonly [string, string]
  | readonly [string, string, boolean, number];

export class SetAside implements SetAsideSource {
  version = 0;
  private readonly entries = new Map<string, AsideValue>();
  private readonly listeners = new Set<() => void>();

  constructor(
    stored: readonly StoredAside[] = [],
    private readonly options: {
      /** The clock of a click (Unix milliseconds). */
      now?: () => number;
      /** A change of mine: for the tab's store. */
      onLocal?: (values: ReadonlyMap<string, AsideValue>) => void;
    } = {},
  ) {
    for (const [id, entry, aside = true, n = 0] of stored) {
      this.entries.set(id, { entry, aside, n });
    }
  }

  get(annotationId: string): string | undefined {
    const value = this.entries.get(annotationId);
    return value?.aside ? value.entry : undefined;
  }

  /** Sets `annotationId` aside until an entry follows `lastEntry`. */
  set(annotationId: string, lastEntry: string): void {
    const held = this.entries.get(annotationId);
    if (held?.aside && held.entry === lastEntry) return;
    this.write(annotationId, lastEntry, true);
  }

  /** Puts it back (MC5): written, so that an older copy doesn't set it
   * aside again. */
  clear(annotationId: string, lastEntry: string): void {
    if (!this.entries.get(annotationId)?.aside) return;
    this.write(annotationId, lastEntry, false);
  }

  /** What the tab's store knows of this document (MC3). */
  merge(values: ReadonlyMap<string, AsideValue>): void {
    let changed = false;
    for (const [id, value] of values) {
      const held = this.entries.get(id);
      const kept = held ? mergeAside(held, value) : value;
      if (kept === held) continue;
      if (
        held &&
        kept.entry === held.entry &&
        kept.aside === held.aside &&
        kept.n === held.n
      ) {
        continue;
      }
      this.entries.set(id, kept);
      changed = true;
    }
    if (changed) this.changed();
  }

  /** Every value known here. */
  values(): ReadonlyMap<string, AsideValue> {
    return this.entries;
  }

  /** What the record keeps: the values of the annotations `keep` says. */
  stored(
    keep: (annotationId: string) => boolean,
  ): [string, string, boolean, number][] {
    return [...this.entries]
      .filter(([id]) => keep(id))
      .map(([id, { entry, aside, n }]) => [id, entry, aside, n]);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private write(annotationId: string, entry: string, aside: boolean): void {
    const now = this.options.now ?? Date.now;
    this.entries.set(annotationId, {
      entry,
      aside,
      n: asideN(this.entries.get(annotationId), now()),
    });
    this.changed();
    this.options.onLocal?.(this.entries);
  }

  private changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}
