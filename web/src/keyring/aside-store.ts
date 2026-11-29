/** What a person set aside, for the views of a tab (ADR-0073, MC7 – MC12;
 * docs/protocol/05-keyring.md, §5.13): the values the views put, merged
 * with the set-aside list the keyring names, written after a short delay,
 * read again when asked. One per tab — one per vault in the plugin —, with
 * at most one request to a list at a time. The list is created only to
 * write a value (KR-55); others the keyring names are merged into the one
 * in use, then forgotten and deleted (KR-54). Nothing is lost here: what
 * the server doesn't take stays in `values`, written at the next
 * synchronisation. */
import type { LoroDoc } from "loro-crdt";
import {
  type AsideList,
  type AsideValue,
  type KeyringCredentials,
  type KeyringTransport,
  MAX_KEYRING_BYTES,
  addAsideList,
  asideLists,
  decryptKeyring,
  encryptKeyring,
  mergeAsideLists,
  readAsideList,
  removeAsideList,
  retireAside,
  sameAsideList,
  withoutDocument,
  writeAsideList,
} from "../../lib/src/index.js";
import { KEYRING_SYNC_DELAY_MS, type KeyringStatus } from "./session.js";

/** What the store asks of the tab's keyring (`KeyringSession`). */
export interface AsideKeyring {
  readonly doc: LoroDoc;
  change(edit: (doc: LoroDoc) => void): Promise<"saved" | "superseded">;
  sync(): Promise<KeyringStatus>;
}

export interface AsideStoreOptions {
  /** The tab's keyring as it is now: an association replaces it. */
  keyring(): Promise<AsideKeyring | undefined>;
  /** A list, at the server of keyrings. */
  transport(credentials: KeyringCredentials): KeyringTransport;
  /** A keyring created at that server (KR-5). */
  create(): Promise<KeyringCredentials>;
  remove(credentials: KeyringCredentials): Promise<"deleted" | "missing">;
  /** A timer: injected, so that a test decides when it fires. */
  setTimer(run: () => void, ms: number): () => void;
}

export type AsideStatus =
  /** The list holds every value here, and here every value of the list. */
  | "synced"
  /** No keyring, or nothing to share and no list yet. */
  | "none"
  /** A server couldn't be reached, or the keyring not written. */
  | "offline"
  /** The list doesn't read (KR-49): nothing written over it. */
  | "unreadable"
  /** The list would exceed a keyring's limit (KR-53). */
  | "full"
  /** Other devices kept writing first. */
  | "busy";

/** What a view says of its document. */
export interface AsideFollower {
  /** KR-52: whether a value still applies, its document read. */
  applies?(annotationId: string, value: AsideValue): boolean;
  /** A value of the document changed. */
  onChange?(): void;
}

const NONE: ReadonlyMap<string, AsideValue> = new Map();
const ATTEMPTS = 5;

/** Raised to leave a round: its status. */
class Stop extends Error {
  constructor(readonly status: AsideStatus) {
    super(status);
  }
}

export class AsideStore {
  private list: AsideList = new Map();
  private readonly followers = new Map<string, Set<AsideFollower>>();
  /** KR-52: documents to leave the list, until a write took them out. */
  private readonly forgotten = new Set<string>();
  /** KR-54: lists taken out of the keyring, not yet deleted. */
  private readonly retiring = new Map<string, KeyringCredentials>();
  private syncing: Promise<AsideStatus> | undefined;
  private again = false;
  private cancelTimer: (() => void) | undefined;
  private closed = false;

  constructor(private readonly options: AsideStoreOptions) {}

  /** A document's values as known here. */
  values(documentId: string): ReadonlyMap<string, AsideValue> {
    return this.list.get(documentId) ?? NONE;
  }

  /** Merges a view's values (MC9); written after the grouping delay. */
  put(documentId: string, values: ReadonlyMap<string, AsideValue>): void {
    if (this.closed) return;
    this.adopt(mergeAsideLists(this.list, new Map([[documentId, values]])));
    this.schedule(KEYRING_SYNC_DELAY_MS);
  }

  /** A view of `documentId`, until the function returned is called. */
  follow(documentId: string, follower: AsideFollower): () => void {
    const set = this.followers.get(documentId) ?? new Set();
    set.add(follower);
    this.followers.set(documentId, set);
    return () => {
      set.delete(follower);
      if (set.size === 0) this.followers.delete(documentId);
    };
  }

  /** KR-52: a document removed from the keyring, or found deleted. */
  forget(documentId: string): void {
    if (this.closed) return;
    this.forgotten.add(documentId);
    this.adopt(withoutDocument(this.list, documentId));
    this.schedule(KEYRING_SYNC_DELAY_MS);
  }

  /** Reads the list now, and writes what it lacks (MC8). One at a time:
   * asked meanwhile, it runs again after. Never rejects. */
  refresh(): Promise<AsideStatus> {
    if (this.closed) return Promise.resolve("none");
    if (this.syncing) {
      this.again = true;
      return this.syncing;
    }
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    this.syncing = (async () => {
      let status: AsideStatus;
      do {
        this.again = false;
        try {
          status = await this.syncOnce();
        } catch (stop) {
          status = stop instanceof Stop ? stop.status : "offline";
        }
      } while (this.again && !this.closed);
      this.syncing = undefined;
      return status;
    })();
    return this.syncing;
  }

  /** Resolves once no synchronisation runs (tests). */
  async idle(): Promise<void> {
    while (this.syncing) await this.syncing;
  }

  close(): void {
    this.closed = true;
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    this.followers.clear();
  }

  private schedule(ms: number): void {
    if (this.closed) return;
    if (this.syncing) {
      this.again = true;
      return;
    }
    this.cancelTimer?.();
    this.cancelTimer = this.options.setTimer(() => {
      this.cancelTimer = undefined;
      void this.refresh();
    }, ms);
  }

  /** `next` as the list here, its followers told of what changed. */
  private adopt(next: AsideList): void {
    const before = this.list;
    this.list = next;
    if (this.closed) return;
    for (const [documentId, set] of [...this.followers]) {
      const a = before.get(documentId) ?? NONE;
      const b = next.get(documentId) ?? NONE;
      if (sameAsideList(new Map([["", a]]), new Map([["", b]]))) continue;
      for (const follower of [...set]) follower.onChange?.();
    }
  }

  /** The list here, merged with `remote`, without what no longer
   * applies (KR-52). */
  private merged(remote: AsideList): AsideList {
    let out = mergeAsideLists(remote, this.list);
    for (const documentId of this.forgotten) {
      out = withoutDocument(out, documentId);
    }
    for (const [documentId, set] of this.followers) {
      for (const follower of set) {
        if (!follower.applies) continue;
        out = retireAside(out, documentId, (id, value) =>
          follower.applies ? follower.applies(id, value) : true,
        );
      }
    }
    return out;
  }

  private async syncOnce(): Promise<AsideStatus> {
    if (this.closed) return "none";
    const keyring = await this.options.keyring();
    if (!keyring) return "none";
    let lists = asideLists(keyring.doc);
    if (lists.length === 0) {
      // A list another device created, perhaps (MC8).
      if ((await keyring.sync()) !== "synced") return "offline";
      lists = asideLists(keyring.doc);
    }
    if (lists.length === 0) {
      if (this.list.size === 0) return "none";
      lists = [await this.createList(keyring)];
    }
    for (let round = 0; round < ATTEMPTS; round++) {
      if (this.closed) return "none";
      const [inUse, ...others] = lists as [
        KeyringCredentials,
        ...KeyringCredentials[],
      ];
      const transport = this.options.transport(inUse);
      const stored = await this.read(transport, inUse);
      if (stored === "missing") {
        lists = await this.listsAgain(keyring, inUse);
        continue;
      }
      // KR-54: the others merged into the one in use.
      let remote = stored.list;
      for (const other of others) {
        const read = await this.read(this.options.transport(other), other);
        if (read !== "missing") remote = mergeAsideLists(remote, read.list);
      }
      // Closed while it read: nothing more written.
      if (this.closed) return "none";
      const written = this.merged(remote);
      this.adopt(written);
      if (!sameAsideList(written, stored.list)) {
        const blob = await encryptKeyring(inUse.key, writeAsideList(written));
        if (blob.length > MAX_KEYRING_BYTES) return "full";
        const outcome = await transport.write(stored.version, blob);
        if (outcome === "missing") {
          lists = await this.listsAgain(keyring, inUse);
          continue;
        }
        if ("stale" in outcome) continue;
      }
      // A value put while this one went out: in the next round.
      if (!sameAsideList(this.merged(written), written)) continue;
      for (const documentId of [...this.forgotten]) {
        if (!written.has(documentId)) this.forgotten.delete(documentId);
      }
      await this.retireOthers(keyring, others);
      return "synced";
    }
    return "busy";
  }

  /** A list's version and values; a rejection of the network leaves the
   * round, as does a list that doesn't read (KR-49, KR-19). */
  private async read(
    transport: KeyringTransport,
    credentials: KeyringCredentials,
  ): Promise<{ version: number; list: AsideList } | "missing"> {
    let stored: Awaited<ReturnType<KeyringTransport["read"]>>;
    try {
      stored = await transport.read();
    } catch {
      throw new Stop("offline");
    }
    if (stored === "missing") return "missing";
    if (stored.blob.length === 0) {
      return { version: stored.version, list: new Map() };
    }
    let list: AsideList | null;
    try {
      list = readAsideList(await decryptKeyring(credentials.key, stored.blob));
    } catch {
      list = null;
    }
    if (!list) throw new Stop("unreadable");
    return { version: stored.version, list };
  }

  /** KR-54: the keyring synced again, the lists it names now — `gone`
   * forgotten if it still names it; none, one created (KR-55). */
  private async listsAgain(
    keyring: AsideKeyring,
    gone: KeyringCredentials,
  ): Promise<KeyringCredentials[]> {
    if ((await keyring.sync()) !== "synced") throw new Stop("offline");
    let lists = asideLists(keyring.doc);
    if (lists.some((list) => list.keyringId === gone.keyringId)) {
      await keyring.change((doc) => removeAsideList(doc, gone.keyringId));
      if ((await keyring.sync()) !== "synced") throw new Stop("offline");
      lists = asideLists(keyring.doc);
    }
    return lists.length > 0 ? lists : [await this.createList(keyring)];
  }

  /** KR-55: a list created, named in the keyring, written there; if the
   * keyring can't be written, the list deleted and not named. */
  private async createList(keyring: AsideKeyring): Promise<KeyringCredentials> {
    let created: KeyringCredentials;
    try {
      created = await this.options.create();
    } catch {
      throw new Stop("offline");
    }
    await keyring.change((doc) => addAsideList(doc, created));
    if ((await keyring.sync()) !== "synced") {
      await keyring.change((doc) => removeAsideList(doc, created.keyringId));
      await this.options.remove(created).catch(() => {});
      throw new Stop("offline");
    }
    const lists = asideLists(keyring.doc);
    // Another device named one meanwhile: the smallest is in use.
    return lists[0] ?? created;
  }

  /** KR-54: the lists merged in, forgotten by the keyring, then deleted
   * once the keyring is written. Until then they are held, and tried
   * again at each synchronisation: a keyring not written would name them
   * still. */
  private async retireOthers(
    keyring: AsideKeyring,
    others: readonly KeyringCredentials[],
  ): Promise<void> {
    if (others.length > 0) {
      await keyring.change((doc) => {
        for (const other of others) removeAsideList(doc, other.keyringId);
      });
      for (const other of others) this.retiring.set(other.keyringId, other);
    }
    if (this.retiring.size === 0) return;
    if ((await keyring.sync()) !== "synced") return;
    for (const [keyringId, other] of [...this.retiring]) {
      // Named again meanwhile — a copy that never saw the removal — : it
      // is taken out again at the next round that finds it.
      if (asideLists(keyring.doc).some((l) => l.keyringId === keyringId)) {
        this.retiring.delete(keyringId);
        continue;
      }
      try {
        await this.options.remove(other);
      } catch {
        continue;
      }
      this.retiring.delete(keyringId);
    }
  }
}
