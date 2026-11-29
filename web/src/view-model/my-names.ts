/** The names I go by in the text (ADR-0074 PT6, PT7): ticked by default
 * from who I am, then by hand. Only ever to rank what awaits me. */
import type { SignatureView } from "../../lib/src/index.js";
import type { StoredNames } from "../storage/record.js";
import { type Me, entryOwner } from "./awaiting.js";

/** Ticked by default (PT6): my name now, and the names of the peers table
 * whose record a key of mine signed, or my account attested — never a
 * name by itself. */
export function autoNames(
  me: Me,
  peers: ReadonlyMap<string, string>,
  signatures: SignatureView,
): Set<string> {
  const names = new Set([me.pseudonym]);
  for (const [peer, name] of peers) {
    const verdict = signatures.of("peer", peer);
    if (verdict.signed && entryOwner({ author: name }, verdict, me) === "me") {
      names.add(name);
    }
  }
  return names;
}

export interface CheckedNames {
  names: ReadonlySet<string>;
  /** « Unknown author » ticked. */
  unknown: boolean;
}

/** What the hand changed (PT7): kept in the page's local record, never in
 * the document. */
export class MyNames {
  version = 0;
  private readonly added: Set<string>;
  private readonly removed: Set<string>;
  private unknown: boolean;
  private readonly listeners = new Set<() => void>();
  private last:
    | { auto: ReadonlySet<string>; version: number; checked: CheckedNames }
    | undefined;

  constructor(stored?: StoredNames) {
    this.added = new Set(stored?.added);
    this.removed = new Set(stored?.removed);
    this.unknown = stored?.unknown ?? false;
  }

  /** The names ticked, from those ticked by default: the same object
   * while neither changes. */
  checked(auto: ReadonlySet<string>): CheckedNames {
    const last = this.last;
    if (last && last.auto === auto && last.version === this.version) {
      return last.checked;
    }
    const names = new Set([...auto, ...this.added]);
    for (const name of this.removed) names.delete(name);
    const checked = { names, unknown: this.unknown };
    this.last = { auto, version: this.version, checked };
    return checked;
  }

  /** Ticks or unticks `name`, `auto` the names ticked by default now. */
  set(name: string, on: boolean, auto: ReadonlySet<string>): void {
    if (this.checked(auto).names.has(name) === on) return;
    if (on) {
      this.removed.delete(name);
      if (!auto.has(name)) this.added.add(name);
    } else {
      this.added.delete(name);
      if (auto.has(name)) this.removed.add(name);
    }
    this.changed();
  }

  setUnknown(on: boolean): void {
    if (this.unknown === on) return;
    this.unknown = on;
    this.changed();
  }

  /** What the record keeps; nothing while nothing was changed. */
  stored(): StoredNames | undefined {
    if (this.added.size === 0 && this.removed.size === 0 && !this.unknown) {
      return undefined;
    }
    return {
      added: [...this.added],
      removed: [...this.removed],
      ...(this.unknown && { unknown: true }),
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}
