/** The set-aside list (docs/protocol/05-keyring.md, §5.13; ADR-0073): what
 * a person set aside, by document and annotation, kept in a keyring of its
 * own that the person's keyring names in `aside`. Merged by state, never by
 * history: its size is what it holds. Pure: no network, no storage, no
 * clock (callers pass the time). */
import type { LoroDoc } from "loro-crdt";
import {
  type KeyringCredentials,
  formatKeyringLink,
  parseKeyringLink,
} from "./crypto.js";

/** An annotation's value (KR-49): its thread's last entry at the click,
 * whether set aside (`true`) or put back (`false`), and its order (KR-51). */
export interface AsideValue {
  entry: string;
  aside: boolean;
  n: number;
}

/** Document → annotation → value. Never mutated: each change gives a new
 * list. */
export type AsideList = ReadonlyMap<string, ReadonlyMap<string, AsideValue>>;

const ROOT = "aside";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readValue(value: unknown): AsideValue | null {
  if (!isObject(value)) return null;
  const { e, aside, n } = value;
  if (typeof e !== "string" || e === "") return null;
  if (typeof aside !== "boolean") return null;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return null;
  return { entry: e, aside, n };
}

/** KR-49: the list a plaintext holds, its values of another shape left
 * out; `null` if it isn't a list of version 1 — a client then writes
 * nothing over it. */
export function readAsideList(plaintext: Uint8Array): AsideList | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(plaintext),
    );
  } catch {
    return null;
  }
  if (!isObject(parsed) || parsed.v !== 1 || !isObject(parsed.docs)) {
    return null;
  }
  const list = new Map<string, Map<string, AsideValue>>();
  for (const [documentId, annotations] of Object.entries(parsed.docs)) {
    if (!isObject(annotations)) continue;
    const read = new Map<string, AsideValue>();
    for (const [annotationId, value] of Object.entries(annotations)) {
      const kept = readValue(value);
      if (kept) read.set(annotationId, kept);
    }
    if (read.size > 0) list.set(documentId, read);
  }
  return list;
}

/** KR-49: the plaintext of a list. */
export function writeAsideList(list: AsideList): Uint8Array {
  // Without a prototype: an id `__proto__` is a member like any other.
  const docs = Object.create(null) as Record<string, Record<string, unknown>>;
  for (const [documentId, annotations] of list) {
    if (annotations.size === 0) continue;
    const out = Object.create(null) as Record<string, unknown>;
    for (const [annotationId, { entry, aside, n }] of annotations) {
      out[annotationId] = { e: entry, aside, n };
    }
    docs[documentId] = out;
  }
  return new TextEncoder().encode(JSON.stringify({ v: 1, docs }));
}

/** KR-50: the value that wins of two: the greater `n`; equal, the one put
 * back; then the smaller entry, by code units. */
export function mergeAside(a: AsideValue, b: AsideValue): AsideValue {
  if (a.n !== b.n) return a.n > b.n ? a : b;
  if (a.aside !== b.aside) return a.aside ? b : a;
  return a.entry <= b.entry ? a : b;
}

/** KR-50: the union of two lists, each annotation's value by `mergeAside`. */
export function mergeAsideLists(a: AsideList, b: AsideList): AsideList {
  const out = new Map<string, Map<string, AsideValue>>();
  for (const [documentId, annotations] of a) {
    out.set(documentId, new Map(annotations));
  }
  for (const [documentId, annotations] of b) {
    const into = out.get(documentId) ?? new Map<string, AsideValue>();
    for (const [annotationId, value] of annotations) {
      const held = into.get(annotationId);
      into.set(annotationId, held ? mergeAside(held, value) : value);
    }
    out.set(documentId, into);
  }
  return out;
}

/** KR-51: the `n` of a click at `now` (Unix milliseconds), over the value
 * known: later than it, even with a clock gone back. */
export function asideN(known: AsideValue | undefined, now: number): number {
  return Math.max(Math.floor(now), known ? known.n + 1 : 0);
}

/** `list` with `value` for that annotation, in place of what it held. */
export function withAside(
  list: AsideList,
  documentId: string,
  annotationId: string,
  value: AsideValue,
): AsideList {
  const out = new Map(list);
  const annotations = new Map(list.get(documentId));
  annotations.set(annotationId, value);
  out.set(documentId, annotations);
  return out;
}

/** KR-52: `list` keeping, for the document read, only the values that
 * still apply; the other documents as they are. */
export function retireAside(
  list: AsideList,
  documentId: string,
  applies: (annotationId: string, value: AsideValue) => boolean,
): AsideList {
  const annotations = list.get(documentId);
  if (!annotations) return list;
  const kept = new Map(
    [...annotations].filter(([annotationId, value]) =>
      applies(annotationId, value),
    ),
  );
  if (kept.size === annotations.size) return list;
  const out = new Map(list);
  if (kept.size > 0) out.set(documentId, kept);
  else out.delete(documentId);
  return out;
}

/** KR-52: `list` without a document removed from the keyring (KR-23) or
 * found deleted. */
export function withoutDocument(
  list: AsideList,
  documentId: string,
): AsideList {
  if (!list.has(documentId)) return list;
  const out = new Map(list);
  out.delete(documentId);
  return out;
}

/** Whether two lists hold the same values: a merge that changes nothing
 * isn't written (KR-53). */
export function sameAsideList(a: AsideList, b: AsideList): boolean {
  const count = (l: AsideList) =>
    [...l.values()].reduce((sum, annotations) => sum + annotations.size, 0);
  if (count(a) !== count(b)) return false;
  for (const [documentId, annotations] of a) {
    for (const [annotationId, x] of annotations) {
      const y = b.get(documentId)?.get(annotationId);
      if (!y || y.entry !== x.entry || y.aside !== x.aside || y.n !== x.n) {
        return false;
      }
    }
  }
  return true;
}

/** KR-48: the lists the keyring names, the one in use (the smallest
 * identifier) first; a value that isn't a keyring link of its key's
 * identifier is ignored. */
export function asideLists(doc: LoroDoc): KeyringCredentials[] {
  const lists: KeyringCredentials[] = [];
  for (const [keyringId, value] of doc.getMap(ROOT).entries()) {
    if (typeof value !== "string") continue;
    let credentials: KeyringCredentials;
    try {
      credentials = parseKeyringLink(value);
    } catch {
      continue;
    }
    if (credentials.keyringId === keyringId) lists.push(credentials);
  }
  return lists.sort((a, b) =>
    a.keyringId < b.keyringId ? -1 : a.keyringId > b.keyringId ? 1 : 0,
  );
}

/** KR-55: names a list created; commits. */
export function addAsideList(
  doc: LoroDoc,
  credentials: KeyringCredentials,
): void {
  doc.getMap(ROOT).set(credentials.keyringId, formatKeyringLink(credentials));
  doc.commit();
}

/** KR-54: forgets a list merged into the one in use; commits. */
export function removeAsideList(doc: LoroDoc, keyringId: string): void {
  if (doc.getMap(ROOT).get(keyringId) === undefined) return;
  doc.getMap(ROOT).delete(keyringId);
  doc.commit();
}
