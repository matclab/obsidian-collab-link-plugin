/** The tiers of what awaits my reply, kept up to date (ADR-0074 PT17):
 * above `AwaitingIndex`, which says what awaits; this says in what order.
 * Who wrote a range is read once, then followed through the text's edits
 * — read again only for a range an edit touches, its anchor resolved by
 * itself: a keystroke elsewhere reads nothing and resolves nothing. Off,
 * nothing is read at all. Told at most once per microtask. */
import {
  type Annotation,
  type AnnotationIndex,
  type SignatureIndex,
  type SignatureView,
  annotationAnchor,
  resolveRange,
} from "../../lib/src/index.js";
import { loroDeltaToChangeSpec } from "../crdt-binding/binding.js";
import { AuthorNames } from "../history/author-names.js";
import {
  type AuthorRun,
  UNKNOWN_PERSON,
  authorRuns,
  personOf,
  personOrder,
} from "../history/authorship.js";
import { count } from "../perf/index.js";
import type { AwaitingIndex, MeSource } from "./awaiting-index.js";
import {
  type Tier,
  followSpan,
  hasWordOfMine,
  rankOwners,
  readSpan,
  tierOf,
} from "./awaiting-tiers.js";
import { threadOf } from "./awaiting.js";
import { type CheckedNames, type MyNames, autoNames } from "./my-names.js";

/** By priority, or in the text's order (PT11). */
export interface TiersSwitch {
  readonly on: boolean;
  subscribe(listener: () => void): () => void;
}

const ALWAYS_ON: TiersSwitch = { on: true, subscribe: () => () => {} };

const UNSIGNED_VIEW: SignatureView = {
  of: () => ({ signed: false }),
  version: () => "",
  settled: true,
};

type Range = { start: number; end: number };

/** Who wrote what a range holds, as read. */
interface Read {
  range: Range;
  span: { from: number; to: number };
  slice: string;
  runs: AuthorRun[];
}

interface Entry {
  annotation: Annotation;
  /** As the last full pass, or the last edit followed, left it; `null`:
   * none. */
  range: Range | null;
  /** The range is where its anchor resolves now. */
  fresh: boolean;
  /** `null`: read, and no range — nothing an edit can touch. */
  read?: Read | null;
}

export class AwaitingTiers {
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribes: (() => void)[];
  private readonly names: AuthorNames;
  private readonly ownNames: boolean;
  private readonly entries = new Map<string, Entry>();
  private scheduled = false;
  /** Moves with each change of the annotations' map. */
  private threads = 0;
  /** Moves when an edit touched what was read. */
  private touched = 0;
  /** What the entries were made from. */
  private made: { awaiting: ReadonlySet<string>; threads: number } | undefined;
  private autoKey:
    | {
        me: unknown;
        peers: string;
        names: unknown;
        auto: ReadonlySet<string>;
      }
    | undefined;
  private last:
    | {
        key: unknown[];
        result: ReadonlyMap<string, Tier>;
      }
    | undefined;

  constructor(
    private readonly options: {
      awaiting: AwaitingIndex;
      annotations: AnnotationIndex;
      signatures?: SignatureIndex;
      me: MeSource;
      myNames: MyNames;
      /** The names the text is shown under; default: its own. */
      names?: AuthorNames;
      /** Default: always on. */
      switch?: TiersSwitch;
    },
  ) {
    const { annotations } = options;
    this.ownNames = options.names === undefined;
    this.names = options.names ?? new AuthorNames(annotations.annotationsDoc);
    const notify = () => this.notify();
    this.unsubscribes = [
      options.awaiting.subscribe(notify),
      annotations.annotationsDoc.subscribe((batch) => {
        if (batch.events.some((event) => event.path[0] === "annotations")) {
          this.threads++;
          this.notify();
        }
      }),
      annotations.contentDoc
        .getText("content")
        .subscribe((batch) => this.follow(batch.events)),
      options.me.subscribe(notify),
      options.myNames.subscribe(notify),
      this.names.subscribe(notify),
      ...(options.signatures ? [options.signatures.subscribe(notify)] : []),
      this.switch.subscribe(() => {
        if (!this.switch.on) this.entries.clear();
        this.made = undefined;
        this.notify();
      }),
    ];
  }

  private get switch(): TiersSwitch {
    return this.options.switch ?? ALWAYS_ON;
  }

  /** By priority (PT11). */
  get on(): boolean {
    return this.switch.on;
  }

  /** The names ticked by default (PT6), for the menu that ticks them. */
  auto(): ReadonlySet<string> {
    const { me, signatures } = this.options;
    const now = me.current();
    const view = signatures?.current() ?? UNSIGNED_VIEW;
    const peers = view.version("peer");
    const names = this.names.current();
    const key = this.autoKey;
    if (key && key.me === now && key.peers === peers && key.names === names) {
      return key.auto;
    }
    const auto = autoNames(now, names, view);
    this.autoKey = { me: now, peers, names, auto };
    return auto;
  }

  /** The names the text is written under, in the order of their colors
   * (ADR-0059 §3): read when the menu that ticks them opens. */
  textNames(): string[] {
    return personOrder(
      this.options.annotations.contentDoc,
      this.names.current(),
    ).map((key) => key.slice(1));
  }

  /** The names I go by now (PT6, PT7). */
  checked(): CheckedNames {
    return this.options.myNames.checked(this.auto());
  }

  /** The tier of each annotation that awaits my reply; off, 1 for all:
   * the same object while it doesn't change. */
  current(): ReadonlyMap<string, Tier> {
    const { awaiting, signatures, me, myNames } = this.options;
    const ids = awaiting.current();
    const on = this.switch.on;
    const view = signatures?.current() ?? UNSIGNED_VIEW;
    const key = on
      ? [
          ids,
          this.threads,
          this.touched,
          `${view.version("annotation", "reply", "peer")}|${view.settled}`,
          me.current(),
          myNames.version,
          this.names.current(),
        ]
      : [ids];
    const last = this.last;
    if (last && same(last.key, key)) return last.result;
    count("tiers.compute");
    const result = new Map<string, Tier>();
    if (on) {
      this.make(ids);
      const now = me.current();
      const checked = this.checked();
      const names = this.names.current();
      for (const [id, entry] of this.entries) {
        const thread = threadOf(entry.annotation, view, now);
        const owners = rankOwners(entry.annotation, thread, checked.names);
        result.set(
          id,
          tierOf(owners, () => this.onMyText(entry, checked, names)),
        );
      }
    } else {
      for (const id of ids) result.set(id, 1);
    }
    const kept = last && sameTiers(last.result, result) ? last.result : result;
    this.last = { key, result: kept };
    return kept;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    if (this.ownNames) this.names.destroy();
    this.listeners.clear();
  }

  /** The entries, for what awaits now: from the shared index when the
   * list or the threads changed — never for a keystroke, which changes
   * neither. */
  private make(ids: ReadonlySet<string>): void {
    const made = this.made;
    if (made && made.awaiting === ids && made.threads === this.threads) {
      return;
    }
    const { byId } = this.options.annotations.current();
    for (const id of this.entries.keys()) {
      if (!ids.has(id)) this.entries.delete(id);
    }
    for (const id of ids) {
      const annotation = byId.get(id);
      if (!annotation) {
        this.entries.delete(id);
        continue;
      }
      const range = annotation.range ?? null;
      const entry = this.entries.get(id);
      const read =
        entry?.read && range && sameRange(entry.read.range, range)
          ? entry.read
          : entry?.read === null && !range
            ? null
            : undefined;
      this.entries.set(id, {
        annotation,
        range,
        fresh: true,
        ...(read !== undefined && { read }),
      });
    }
    this.made = { awaiting: ids, threads: this.threads };
  }

  /** Whether its range holds a word of mine (PT3): read if it isn't. */
  private onMyText(
    entry: Entry,
    checked: CheckedNames,
    names: ReadonlyMap<string, string>,
  ): boolean {
    const read = entry.read === undefined ? this.read(entry) : entry.read;
    if (!read) return false;
    const mine = new Uint8Array(read.span.to - read.span.from);
    for (const run of read.runs) {
      const person = personOf(run.peer, names);
      const isMine =
        person === UNKNOWN_PERSON
          ? checked.unknown
          : checked.names.has(person.name ?? "");
      if (isMine)
        mine.fill(1, run.from - read.span.from, run.to - read.span.from);
    }
    return hasWordOfMine(
      read.slice,
      read.span.from,
      read.range.start,
      read.range.end,
      (pos) => mine[pos - read.span.from] === 1,
    );
  }

  private read(entry: Entry): Read | undefined {
    const { contentDoc, annotationsDoc } = this.options.annotations;
    if (!entry.fresh) {
      // An edit touched it: its anchor alone resolved.
      const anchor = annotationAnchor(annotationsDoc, entry.annotation.id);
      entry.range =
        (anchor && resolveRange(contentDoc, anchor, undefined, true)) ?? null;
      entry.fresh = true;
    }
    const range = entry.range;
    if (!range) {
      entry.read = null;
      return undefined;
    }
    const text = contentDoc.getText("content");
    const span = readSpan(range, text.length);
    const read: Read = {
      range,
      span,
      slice: text.slice(span.from, span.to),
      runs: authorRuns(text, span.from, span.to),
    };
    entry.read = read;
    return read;
  }

  /** The text's edits: what was read follows them, or is read again. */
  private follow(events: readonly { diff: unknown }[]): void {
    if (this.entries.size === 0) return;
    let touched = false;
    for (const event of events) {
      const diff = event.diff as { type: string; diff?: unknown };
      if (diff.type !== "text") continue;
      const edits = loroDeltaToChangeSpec(
        diff.diff as Parameters<typeof loroDeltaToChangeSpec>[0],
      );
      if (edits.length === 0) continue;
      for (const entry of this.entries.values()) {
        const read = entry.read;
        // Read, and no range: an edit gives it none.
        if (read === null) continue;
        if (!read) {
          // Never read: resolved when it is.
          entry.fresh = false;
          continue;
        }
        const followed = followSpan(read.span, edits);
        if (!followed) {
          entry.read = undefined;
          entry.fresh = false;
          touched = true;
          continue;
        }
        const shift = followed.from - read.span.from;
        read.span = followed;
        read.runs = read.runs.map((run) => ({
          ...run,
          from: run.from + shift,
          to: run.to + shift,
        }));
        read.range = {
          start: read.range.start + shift,
          end: read.range.end + shift,
        };
        entry.range = read.range;
      }
    }
    if (touched) {
      this.touched++;
      this.notify();
    }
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

const same = (x: unknown[], y: unknown[]) =>
  x.length === y.length && x.every((value, i) => value === y[i]);

const sameRange = (x: Range, y: Range) =>
  x.start === y.start && x.end === y.end;

function sameTiers(
  x: ReadonlyMap<string, Tier>,
  y: ReadonlyMap<string, Tier>,
): boolean {
  if (x.size !== y.size) return false;
  for (const [id, tier] of x) if (y.get(id) !== tier) return false;
  return true;
}
