import type { VersionVector } from "loro-crdt";
/** What a document view tells the keyring (docs/protocol/05-keyring.md,
 * KR-23, KR-24; decision 7; TR2), on the tab's session — if there is one:
 * without a keyring, nothing is written and nothing waits. */
import {
  CloseCode,
  type RecognizedKey,
  excludeDocument,
  forgetKey,
  noteCreated,
  noteDeleted,
  noteOpened,
  noteRefused,
  recognizeKey,
  recognizedKeys,
  rememberLink,
} from "../../lib/src/index.js";
import type { KnownSource } from "../view-model/recognized-keys.js";
import type { KeyringSession } from "./session.js";

/** The keys recognized for a name, in « Mes documents » (ADR-0081 CR5):
 * `current()` is `undefined` without it (CR6). */
export interface KnownKeys extends KnownSource {
  /** Recognizes `publicKey` for `name`, or no longer: written into the
   * stored copy, then pushed with the list's next write (CR7). */
  set(publicKey: Uint8Array, name: string, recognized: boolean): Promise<void>;
  /** Reads « Mes documents » again from the server: what another device
   * recognized (the view looked at again). */
  refresh(): Promise<void>;
}

/** The hooks a document view calls (`DocumentTarget.keyring`). */
export interface DocumentKeyring {
  /** The server accepted this link's secret (KR-23). */
  opened(link: string): Promise<void>;
  /** The document's title, kept once per opening (decision 7). */
  title(title: string): Promise<void>;
  /** The server closed with `code`, this link's secret in hand. */
  refused(link: string, code: number): Promise<void>;
  /** A rotation's new edit link: resolves once it is in the stored copy,
   * rejects if it can't be (TR2): the rotation then isn't sent. */
  keep(editLink: string): Promise<void>;
  /** Whether this device has a keyring: without one, nothing to keep. */
  available(): Promise<boolean>;
  /** « Garder ce document dans Mes documents » (KR-24). */
  isKept(): Promise<boolean>;
  setKept(kept: boolean, link: string): Promise<void>;
  /** The tab's list replaced (LA2): what was noted —
   * perhaps in no list at all — noted again in the new one. */
  again(): Promise<void>;
  /** A link of another document the person gave, pasted into the text
   * (KR-23): kept, unless taken out (KR-24). */
  given(link: string): Promise<void>;
  /** The title the list holds of a document, as last read: none before
   * the list is read. Without waiting: a paste can't. */
  titleOf(documentId: string): string | undefined;
  /** The keys recognized for a name (ADR-0081). */
  readonly known?: KnownKeys;
}

export function documentKeyring(
  /** The tab's session as it is now: an association with the identity
   * replaces it. */
  sessionNow: () => Promise<KeyringSession | undefined>,
  documentId: string,
  options: { created?: boolean; now: () => number },
): DocumentKeyring {
  let titled = false;
  /** What this view noted: its latest link, accepted (KR-23), its title. */
  let latest: string | undefined;
  let titleKept: string | undefined;
  /** The session last read, for `titleOf` and `known`. */
  let seen: KeyringSession | undefined;
  // `known` as last read, the same array while it doesn't change.
  const knownListeners = new Set<() => void>();
  const tellKnown = () => {
    for (const listener of [...knownListeners]) listener();
  };
  let stopFollowing = () => {};
  let pairs:
    | {
        of: KeyringSession;
        version: VersionVector;
        text: string;
        read: RecognizedKey[];
      }
    | undefined;
  const read = async () => {
    const next = await sessionNow();
    if (next !== seen) {
      stopFollowing();
      seen = next;
      stopFollowing = next ? next.subscribe(tellKnown) : () => {};
      tellKnown();
    }
    return seen;
  };
  void read().catch(() => {});
  const change = async (edit: Parameters<KeyringSession["change"]>[0]) => {
    const s = await read();
    return s ? s.change(edit) : "saved";
  };
  return {
    async opened(link) {
      latest = link;
      await change((doc) => {
        if (!rememberLink(doc, link, { at: options.now() })) return;
        noteOpened(doc, documentId, options.now());
        if (options.created) noteCreated(doc, documentId);
      });
    },
    async title(title) {
      if (titled) return;
      titled = true;
      titleKept = title;
      await change((doc) => {
        if (doc.getMap("excluded").get(documentId) !== undefined) return;
        noteOpened(doc, documentId, options.now(), title);
      });
    },
    async refused(link, code) {
      await change((doc) => {
        if (code === CloseCode.Deleted)
          noteDeleted(doc, documentId, options.now());
        else if (
          code === CloseCode.Unauthenticated ||
          code === CloseCode.Revoked
        )
          noteRefused(doc, link);
      });
    },
    async keep(editLink) {
      latest = editLink;
      const kept = await change(
        (doc) => void rememberLink(doc, editLink, { at: options.now() }),
      );
      if (kept === "superseded") {
        throw new Error(
          "another keyring is on this device now: reload the page",
        );
      }
    },
    async available() {
      return (await sessionNow()) !== undefined;
    },
    async isKept() {
      const s = await sessionNow();
      return !!s?.entries().some((entry) => entry.documentId === documentId);
    },
    async setKept(kept, link) {
      await change((doc) => {
        if (kept)
          rememberLink(doc, link, { explicit: true, at: options.now() });
        else excludeDocument(doc, documentId, options.now());
      });
    },
    async given(link) {
      await change(
        (doc) => void rememberLink(doc, link, { at: options.now() }),
      );
    },
    known: {
      current() {
        const s = seen;
        if (!s) return undefined;
        // Read again only once the list changed.
        const version = s.doc.oplogVersion();
        if (pairs?.of === s && version.compare(pairs.version) === 0) {
          return pairs.read;
        }
        const read = recognizedKeys(s.doc);
        const text = read
          .map((p) => `${p.publicKey.join(",")}:${p.at}:${p.name}`)
          .join("\n");
        if (pairs?.of !== s || pairs.text !== text) {
          pairs = { of: s, version, text, read };
        } else pairs.version = version;
        return pairs.read;
      },
      subscribe(listener) {
        knownListeners.add(listener);
        return () => knownListeners.delete(listener);
      },
      async set(publicKey, name, recognized) {
        await change((doc) => {
          if (recognized) recognizeKey(doc, publicKey, name, options.now());
          else forgetKey(doc, publicKey, name);
        });
      },
      async refresh() {
        await (await read())?.sync();
      },
    },
    titleOf(id) {
      return (
        seen?.entries().find((entry) => entry.documentId === id)?.title ??
        undefined
      );
    },
    async again() {
      const link = latest;
      if (link === undefined) return;
      await change((doc) => {
        // Taken out of the list, it stays out (KR-24).
        if (!rememberLink(doc, link, { at: options.now() })) return;
        noteOpened(doc, documentId, options.now(), titleKept);
        if (options.created) noteCreated(doc, documentId);
      });
    },
  };
}
