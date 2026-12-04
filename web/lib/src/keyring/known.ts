/** The keys a person recognized for a name (docs/protocol/05-keyring.md,
 * KR-56; ADR-0081 CR1, CR5): one entry per pair, under
 * `<public key>:<name>`, so that two devices recognizing the same pair
 * write the same key. Added and removed on the person's request only.
 * Pure. */
import type { LoroDoc } from "loro-crdt";
import { base64UrlToBytes, bytesToBase64Url } from "../crypto/role-secrets.js";

const ROOT = "known";

/** A key recognized for a name, and when (Unix milliseconds). */
export interface RecognizedKey {
  publicKey: Uint8Array;
  /** The name exactly as the signed objects carry it. */
  name: string;
  at: number;
}

/** The pair an entry names, or `null` (KR-56: 32 bytes, a colon, a name,
 * under an integer). */
function readEntry(
  entry: string,
  value: unknown,
): { publicKey: Uint8Array; name: string } | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null;
  const colon = entry.indexOf(":");
  if (colon < 0) return null;
  try {
    const publicKey = base64UrlToBytes(entry.slice(0, colon));
    return publicKey.length === 32
      ? { publicKey, name: entry.slice(colon + 1) }
      : null;
  } catch {
    return null;
  }
}

const pairOf = (publicKey: Uint8Array, name: string) =>
  `${bytesToBase64Url(publicKey)}:${name}`;

/** The entries of `doc` that name the pair, under any spelling (K-2). */
function entriesOf(doc: LoroDoc, pair: string): string[] {
  const entries: string[] = [];
  for (const [entry, value] of doc.getMap(ROOT).entries()) {
    const read = readEntry(entry, value);
    if (read && pairOf(read.publicKey, read.name) === pair) entries.push(entry);
  }
  return entries;
}

/** The pairs recognized, each once, in the order of their entries'
 * keys (code units). */
export function recognizedKeys(doc: LoroDoc): RecognizedKey[] {
  const entries = [...doc.getMap(ROOT).entries()].sort(([x], [y]) =>
    x < y ? -1 : x > y ? 1 : 0,
  );
  const seen = new Set<string>();
  const recognized: RecognizedKey[] = [];
  for (const [entry, value] of entries) {
    const read = readEntry(entry, value);
    if (!read) continue;
    const pair = pairOf(read.publicKey, read.name);
    if (seen.has(pair)) continue;
    seen.add(pair);
    recognized.push({ ...read, at: value as number });
  }
  return recognized;
}

/** Recognizes `publicKey` for `name`, at `at` (Unix milliseconds), and
 * commits; `false`, writing nothing, if it is recognized already or isn't
 * 32 bytes. */
export function recognizeKey(
  doc: LoroDoc,
  publicKey: Uint8Array,
  name: string,
  at: number,
): boolean {
  if (publicKey.length !== 32) return false;
  const pair = pairOf(publicKey, name);
  if (entriesOf(doc, pair).length > 0) return false;
  doc.getMap(ROOT).set(pair, at);
  doc.commit();
  return true;
}

/** No longer recognizes `publicKey` for `name`: removes its entries,
 * every spelling, and commits; `false`, writing nothing, if there was
 * none. */
export function forgetKey(
  doc: LoroDoc,
  publicKey: Uint8Array,
  name: string,
): boolean {
  if (publicKey.length !== 32) return false;
  const entries = entriesOf(doc, pairOf(publicKey, name));
  if (entries.length === 0) return false;
  const map = doc.getMap(ROOT);
  for (const entry of entries) map.delete(entry);
  doc.commit();
  return true;
}
