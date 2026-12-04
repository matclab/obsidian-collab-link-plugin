/** The keys recognized for a name, combined with the verdicts (ADR-0081
 * CR2, CR3, CR8, CR10; docs/protocol/06-identity.md, ID-43): a name whose
 * every key is mine or recognized for it isn't said to have several keys;
 * « revoked » and « late » are said all the same. The signature index
 * doesn't change: it knows nothing of « Mes documents ». Pure, but for
 * `RecognitionIndex`, which follows its sources. */
import {
  type RecognizedKey,
  type Verdict,
  count,
  fingerprintOf,
  knownKey,
} from "../../lib/src/index.js";
import type { MeSource } from "./awaiting-index.js";

/** What I know of the keys of names. */
export interface Recognition {
  /** My keys' fingerprints (ID-5), in hexadecimal (CR2). */
  mine: ReadonlySet<string>;
  /** By name, exactly as signed, the fingerprints of the keys I
   * recognized for it (CR1, CR5). */
  known: ReadonlyMap<string, ReadonlySet<string>>;
  /** « Mes documents » is there: recognizing is offered (CR6). */
  available: boolean;
}

export const NO_RECOGNITION: Recognition = {
  mine: new Set(),
  known: new Map(),
  available: false,
};

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function recognitionOf(
  pairs: readonly RecognizedKey[],
  mine: ReadonlySet<string>,
  available: boolean,
): Recognition {
  const known = new Map<string, Set<string>>();
  for (const { publicKey, name } of pairs) {
    const keys = known.get(name) ?? new Set();
    keys.add(toHex(fingerprintOf(publicKey)));
    known.set(name, keys);
  }
  return { mine, known, available };
}

/** What a key of a name is to me (CR8): mine before recognized. */
export type KeyStanding = "mine" | "recognized" | "unknown";

export function keyStanding(
  fingerprint: string,
  name: string,
  recognition: Recognition,
): KeyStanding {
  if (recognition.mine.has(fingerprint)) return "mine";
  return recognition.known.get(name)?.has(fingerprint)
    ? "recognized"
    : "unknown";
}

/** The public key `value` (an entry of `identities`, ID-8) if it is the
 * key of `fingerprint` (hexadecimal): a writer of the document may have
 * put another key under it, which a gesture must never recognize. */
export function keyUnder(
  fingerprint: string,
  value: unknown,
): Uint8Array | undefined {
  const key = knownKey(value);
  return key && toHex(key.fingerprint) === fingerprint
    ? key.publicKey
    : undefined;
}

/** A verdict as a mark shows it: `quiet`, its name's keys are all mine or
 * recognized, and « n keys » isn't said (CR3). */
export type ShownVerdict =
  | Extract<Verdict, { signed: false }>
  | (Extract<Verdict, { signed: true }> & { quiet?: true });

/** `verdict`, for an object carrying `name`: the same object when there
 * is nothing to silence. */
export function shownVerdict(
  verdict: Verdict,
  name: string,
  recognition: Recognition,
): ShownVerdict {
  if (!verdict.signed || !verdict.twoKeys || verdict.attested) return verdict;
  const keys = verdict.nameKeys;
  if (
    !keys ||
    keys.some(
      (key) => keyStanding(key.fingerprint, name, recognition) === "unknown",
    )
  ) {
    return verdict;
  }
  return { ...verdict, quiet: true };
}

/** What a mark says beside the name, the first that applies (ADR-0051
 * §2): its key revoked, its name under several keys unless quiet, its
 * reception late. */
export function markAlert(
  verdict: ShownVerdict,
): "revoked" | "keys" | "late" | undefined {
  if (!verdict.signed) return undefined;
  if (verdict.revokedAt !== undefined) return "revoked";
  if (!verdict.attested && verdict.twoKeys && !verdict.quiet) return "keys";
  return verdict.late ? "late" : undefined;
}

/** The pairs recognized, as « Mes documents » holds them now; `undefined`
 * without it. The same array until it changes. */
export interface KnownSource {
  current(): readonly RecognizedKey[] | undefined;
  subscribe(listener: () => void): () => void;
}

/** The recognition of a view: computed at most once per version of its
 * sources, told at most once per microtask (AGENTS.md §6). */
export class RecognitionIndex {
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribes: (() => void)[];
  private scheduled = false;
  private last:
    | {
        mine: ReadonlySet<string>;
        pairs: readonly RecognizedKey[] | undefined;
        recognition: Recognition;
      }
    | undefined;

  constructor(
    private readonly sources: {
      me: Pick<MeSource, "current" | "subscribe">;
      known?: KnownSource;
    },
  ) {
    const notify = () => this.notify();
    this.unsubscribes = [
      sources.me.subscribe(notify),
      ...(sources.known ? [sources.known.subscribe(notify)] : []),
    ];
  }

  current(): Recognition {
    const mine = this.sources.me.current().keys;
    const pairs = this.sources.known?.current();
    const last = this.last;
    if (last && last.mine === mine && last.pairs === pairs) {
      return last.recognition;
    }
    count("recognition.compute");
    const recognition = recognitionOf(pairs ?? [], mine, pairs !== undefined);
    this.last = { mine, pairs, recognition };
    return recognition;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    for (const stop of this.unsubscribes.splice(0)) stop();
    this.listeners.clear();
  }

  private notify(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      for (const listener of [...this.listeners]) listener();
    });
  }
}
