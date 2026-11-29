import { type Change, type LoroDoc, VersionVector } from "loro-crdt";
import { type RangeAnchor, resolveRange } from "../../lib/src/index.js";
import { count } from "../perf/index.js";
import { emptied, forkAtPrefix } from "./annotated-text.js";

/** A span of today's text. */
export interface Place {
  start: number;
  end: number;
}

/** Where the text of an annotation whose range is empty today went
 * (ADR-0068 DP9), in the order « Rattacher… » proposes them:
 * 1. the change that emptied its range (ADR-0052 TA2), if it inserted the
 *    same text too — a drop, a line or a section moved: there it went,
 *    whatever else reads the same;
 * 2. otherwise the first later change that inserted it — a paste;
 * 3. then each occurrence of that text today.
 * Its text then, and the places; if the history doesn't say, the
 * occurrences of `quote`, its author's (ADR-0071 CT7), or none. On a
 * click only: the bisection's copies (TA4), and one per change looked
 * into. Pure: reads the content doc, writes nothing. */
export function placesOf(
  contentDoc: LoroDoc,
  anchor: RangeAnchor,
  quote?: string,
): { text: string | undefined; places: Place[] } {
  const then = emptied(contentDoc, anchor);
  if (!then) {
    return quote === undefined
      ? { text: undefined, places: [] }
      : { text: quote, places: occurrences(contentDoc, quote) };
  }
  const { text, changes, index } = then;
  const places: Place[] = [];
  const add = (place: Place | undefined) => {
    if (
      place &&
      !places.some((p) => p.start === place.start && p.end === place.end)
    ) {
      places.push(place);
    }
  };
  const moved = insertedBy(contentDoc, changes, index, text);
  if (moved) add(moved);
  else {
    const later = laterInserting(contentDoc, changes, index, text);
    if (later !== undefined) {
      add(insertedBy(contentDoc, changes, later, text));
    }
  }
  for (const place of occurrences(contentDoc, text)) add(place);
  return { text, places };
}

/** Each occurrence of `text` in today's text, in its order. */
function occurrences(contentDoc: LoroDoc, text: string): Place[] {
  if (text === "") return [];
  const now = contentDoc.getText("content").toString();
  const places: Place[] = [];
  for (let at = now.indexOf(text); at >= 0; at = now.indexOf(text, at + 1)) {
    places.push({ start: at, end: at + text.length });
  }
  return places;
}

/** Where `text`, inserted by `changes[index]`, stands today: an
 * occurrence of it, right after that change, made of characters that
 * change inserted, followed by its cursors to today's text. */
function insertedBy(
  contentDoc: LoroDoc,
  changes: readonly Change[],
  index: number,
  text: string,
): Place | undefined {
  const change = changes[index];
  if (!change || text.length === 0) return undefined;
  count("annotations.placeFork");
  const fork = forkAtPrefix(contentDoc, changes, index + 1);
  try {
    const forked = fork.getText("content");
    const after = forked.toString();
    const insertedHere = (at: number) => {
      const pos = forked.getCursor(at, 0)?.pos();
      return (
        pos !== undefined &&
        pos.peer === change.peer &&
        change.counter <= pos.counter &&
        pos.counter < change.counter + change.length
      );
    };
    for (
      let at = after.indexOf(text);
      at >= 0;
      at = after.indexOf(text, at + 1)
    ) {
      // Its last character's first unit (D-11): two for an emoji.
      const last =
        at + text.length - forked.charAt(at + text.length - 1).length;
      if (!insertedHere(at) || !insertedHere(last)) continue;
      const startCursor = forked.getCursor(at, 0);
      const endCursor = forked.getCursor(last, 0);
      if (!startCursor || !endCursor) continue;
      const range = resolveRange(contentDoc, {
        startCursor,
        endCursor,
        endOnLastChar: true,
      });
      if (range && range.end > range.start) return range;
    }
    return undefined;
  } finally {
    fork.free();
  }
}

/** The first change after `changes[index]`, in their order, with an
 * insertion holding `text` — read from the changes' operations, without a
 * copy. */
function laterInserting(
  contentDoc: LoroDoc,
  changes: readonly Change[],
  index: number,
  text: string,
): number | undefined {
  const reached = new Map<`${number}`, number>();
  for (const change of changes.slice(0, index + 1)) {
    reached.set(change.peer, change.counter + change.length);
  }
  const json = contentDoc.exportJsonUpdates(
    new VersionVector(reached),
    contentDoc.oplogVersion(),
  );
  const inserting = new Set<string>();
  for (const change of json.changes) {
    const [counter, peerIndex] = change.id.split("@");
    const peer = json.peers?.[Number(peerIndex)];
    if (peer === undefined) continue;
    const holds = change.ops.some((op) => {
      const content = op.content as { type?: string; text?: unknown };
      return (
        content.type === "insert" &&
        typeof content.text === "string" &&
        content.text.includes(text)
      );
    });
    if (holds) inserting.add(`${peer}@${counter}`);
  }
  for (let i = index + 1; i < changes.length; i++) {
    const change = changes[i];
    if (change && inserting.has(`${change.peer}@${change.counter}`)) return i;
  }
  return undefined;
}
