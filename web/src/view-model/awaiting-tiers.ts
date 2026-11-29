/** The tiers of what awaits my reply (ADR-0074): an order, never a filter —
 * on my text, then the threads I wrote in, then the rest. Pure. */
import type { Annotation } from "../../lib/src/index.js";
import type { ThreadEntry } from "./awaiting.js";

export type Tier = 1 | 2 | 3;

/** How far around an insertion's point its word is looked for (PT3): a
 * longer word is cut there. */
export const WORD_WINDOW = 64;

/** A word: letters, digits and marks, and what binds them inside one (an
 * apostrophe, a hyphen) between two of them. */
const WORD = /[\p{L}\p{N}\p{M}]+(?:['’-][\p{L}\p{N}\p{M}]+)*/gu;

/** What of the text to read for a range: the range, or the window around
 * an insertion's point (PT3). */
export function readSpan(
  range: { start: number; end: number },
  length: number,
): { from: number; to: number } {
  if (range.end > range.start) return { from: range.start, to: range.end };
  return {
    from: Math.max(0, range.start - WORD_WINDOW),
    to: Math.min(length, range.start + WORD_WINDOW),
  };
}

/** Whether `[from, to)` holds a word of mine (PT3): every one of its
 * characters in the range mine. An empty range: the word that touches its
 * point, before it, else after it — the whole word. `slice` is the text
 * from `offset`, holding the range (or its window); `mine` takes a
 * position in the text. */
export function hasWordOfMine(
  slice: string,
  offset: number,
  from: number,
  to: number,
  mine: (pos: number) => boolean,
): boolean {
  const all = (start: number, end: number) => {
    for (let at = start; at < end; at++) if (!mine(at)) return false;
    return true;
  };
  if (to > from) {
    const within = slice.slice(from - offset, to - offset);
    for (const word of within.matchAll(WORD)) {
      const start = from + word.index;
      if (all(start, start + word[0].length)) return true;
    }
    return false;
  }
  let after: { start: number; end: number } | undefined;
  for (const word of slice.matchAll(WORD)) {
    const start = offset + word.index;
    const end = start + word[0].length;
    if (start < from && end >= from) return all(start, end);
    if (start === from) after = { start, end };
  }
  return after !== undefined && all(after.start, after.end);
}

/** An annotation's tier (PT3 – PT5), from whether each entry of its thread
 * is mine to rank it (PT2): `onMyText` read only when its first entry is
 * not mine. */
export function tierOf(
  owners: readonly boolean[],
  onMyText: () => boolean,
): Tier {
  if (!owners[0] && onMyText()) return 1;
  return owners.some(Boolean) ? 2 : 3;
}

/** Whether each entry of the thread is mine to rank it (PT2): mine as
 * ADR-0050 §2 says, or written under one of the names I ticked. Only
 * ever an order: what awaits me stays by my keys. */
export function rankOwners(
  annotation: Annotation,
  thread: readonly ThreadEntry[],
  names: ReadonlySet<string>,
): boolean[] {
  const authors = [
    annotation.author,
    ...annotation.replies.map((r) => r.author),
  ];
  return thread.map(
    (entry, at) => entry.owner === "me" || names.has(authors[at] ?? ""),
  );
}

/** An edit of the text, in the positions of the text before it. */
export interface Edit {
  from: number;
  to: number;
  insert: string;
}

/** Where `span` stands after `edits` (ascending, in the old text's
 * positions, as `loroDeltaToChangeSpec` gives them), its text unchanged;
 * or `undefined` if one of them touches it — inside, or at either edge,
 * where an insertion may join it. */
export function followSpan(
  span: { from: number; to: number },
  edits: readonly Edit[],
): { from: number; to: number } | undefined {
  let shift = 0;
  for (const { from, to, insert } of edits) {
    if (from > span.to) break;
    if (to < span.from) shift += insert.length - (to - from);
    else return undefined;
  }
  return { from: span.from + shift, to: span.to + shift };
}
