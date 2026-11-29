/** ‹ › over what awaits my reply (ADR-0050 §5): in the text's order, an
 * annotation without a passage last; around at both ends, as the review's
 * walk. */
import { flushSync, mount, unmount } from "svelte";
import type { AnnotationIndex } from "../../../lib/src/index.js";
import { t } from "../../i18n/index.js";
import { count } from "../../perf/index.js";
import type { ActiveAnnotation } from "../../view-model/active-annotation.js";
import type {
  AwaitingIndex,
  MeSource,
} from "../../view-model/awaiting-index.js";
import type {
  AwaitingTiers,
  TiersSwitch,
} from "../../view-model/awaiting-tiers-index.js";
import type { Tier } from "../../view-model/awaiting-tiers.js";
export type { Tier };
import type { MyNames } from "../../view-model/my-names.js";
import AwaitingNav from "./AwaitingNav.svelte";

/** A name the menu offers to tick (ADR-0074 PT13). */
export interface NavName {
  name: string;
  checked: boolean;
  /** Why it is ticked by default. */
  why?: "now" | "key";
}

/** What the count, its tiers and the menu show. */
export interface NavState {
  count: number;
  /** Per tier; none when walking in the text's order. */
  tiers?: { counts: [number, number, number]; current?: Tier; limit?: Tier };
  on: boolean;
  names: NavName[];
  unknown: boolean;
  /** Said once a step reaches another tier. */
  said: string;
}

interface Placed {
  id: string;
  start: number;
  /** Its tier (ADR-0074): 1 when none. */
  tier?: number;
}

const byText = (x: Placed, y: Placed) =>
  x.start - y.start || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

/** One queue (PT8): by tier, then in the text's order. */
const byQueue = (x: Placed, y: Placed) =>
  (x.tier ?? 1) - (y.tier ?? 1) || byText(x, y);

/** The annotation to go to: the first of the queue (`by` 0), or the next
 * or previous from the active one, around; from where it stands in the
 * text if it isn't in the queue, among the first tier there is (PT9).
 * Without tiers, or all at 1: in the text's order. */
export function stepAwaiting(
  items: readonly Placed[],
  active: Placed | undefined,
  by: -1 | 0 | 1,
): string | undefined {
  const queue = [...items].sort(byQueue);
  if (queue.length === 0) return undefined;
  if (by === 0 || !active) return (by === -1 ? queue.at(-1) : queue[0])?.id;
  const at = queue.findIndex((item) => item.id === active.id);
  if (at >= 0) {
    return queue[(at + by + queue.length) % queue.length]?.id;
  }
  const first = queue[0]?.tier ?? 1;
  const sorted = queue.filter((item) => (item.tier ?? 1) === first);
  if (by === 1) {
    return (sorted.find((item) => byText(item, active) > 0) ?? sorted[0])?.id;
  }
  const before = sorted.filter((item) => byText(item, active) < 0);
  return (before.at(-1) ?? sorted.at(-1))?.id;
}

/** A tier's name (ADR-0074 PT12, PT15). */
export function tierName(tier: Tier): string {
  return tier === 1
    ? t().tierName1
    : tier === 2
      ? t().tierName2
      : t().tierName3;
}

/** What a card's mark says of its tier (PT14). */
export function tierMark(tier: Tier | undefined): string {
  return tier === 1 ? t().tierMark1 : tier === 2 ? t().tierMark2 : t().awaiting;
}

const NOWHERE = Number.MAX_SAFE_INTEGER;

/** F8 and Shift+F8, as the platform writes them: the help and the
 * arrows' titles say them. */
export function awaitingKeys(mac: boolean): { next: string; previous: string } {
  return { next: "F8", previous: mac ? "⇧F8" : `${t().keyShift}+F8` };
}

/** The count and the arrows, in `host` (the header, beside the modes),
 * and F8 / Shift+F8 in `keys`: the annotation reached becomes the active
 * one, as a click on its card — its passage comes into view. */
export function attachAwaitingNav(
  host: Element,
  options: {
    awaiting: AwaitingIndex;
    index: AnnotationIndex;
    active: ActiveAnnotation;
    /** By tier (ADR-0074); without, in the text's order. */
    tiers?: {
      index: AwaitingTiers;
      switch: TiersSwitch & { set(on: boolean): void };
      myNames: MyNames;
      me: MeSource;
    };
    keys?: EventTarget;
    /** A Mac's keyboard: Shift+F8 written ⇧F8. */
    mac?: boolean;
    /** Told before each step: a jump (ADR-0069, JH1). */
    leaving?: () => void;
  },
): { step(by: -1 | 0 | 1): void; destroy(): void } {
  const { awaiting, index, active, tiers } = options;
  /** The tier walked alone (PT10): never kept. */
  let limit: Tier | undefined;
  let said = "";
  let names: NavName[] = [];
  /** What the count shows, as last drawn. */
  let drawn: string | undefined;
  const tierOf = (id: string | undefined): Tier | undefined =>
    id === undefined ? undefined : tiers?.index.current().get(id);
  const byPriority = () => tiers?.switch.on === true;
  const step = (by: -1 | 0 | 1) => {
    const { byId } = index.current();
    const ranked = tiers?.index.current();
    const place = (id: string): Placed => ({
      id,
      start: byId.get(id)?.range?.start ?? NOWHERE,
      ...(ranked?.has(id) && { tier: ranked.get(id) }),
    });
    const items = [...awaiting.current()]
      .map(place)
      .filter((item) => !limit || item.tier === limit);
    const from = tierOf(active.id);
    const next = stepAwaiting(
      items,
      active.id === undefined ? undefined : place(active.id),
      by,
    );
    if (!next) return;
    options.leaving?.();
    active.set(next, "card");
    // A step that reaches another tier says it (PT12).
    const reached = tierOf(next);
    if (byPriority() && reached !== undefined && reached !== from) {
      const same = items.filter((item) => item.tier === reached);
      same.sort((x, y) => x.start - y.start || (x.id < y.id ? -1 : 1));
      said = t().tierStep(
        tierName(reached),
        same.findIndex((item) => item.id === next) + 1,
        same.length,
      );
    }
    show();
  };
  const readNames = () => {
    if (!tiers) return;
    const auto = tiers.index.auto();
    const { names: checked } = tiers.index.checked();
    const pseudonym = tiers.me.current().pseudonym;
    const all = [
      ...new Set([pseudonym, ...auto, ...checked, ...tiers.index.textNames()]),
    ];
    names = all.map((name) => ({
      name,
      checked: checked.has(name),
      ...(name === pseudonym
        ? { why: "now" as const }
        : auto.has(name) && { why: "key" as const }),
    }));
  };
  const nav = mount(AwaitingNav, {
    target: host,
    props: {
      onStep: step,
      onLimit(tier: Tier | undefined) {
        limit = tier;
        show();
      },
      onSwitch(on: boolean) {
        tiers?.switch.set(on);
      },
      onName(name: string, on: boolean) {
        if (!tiers) return;
        tiers.myNames.set(name, on, tiers.index.auto());
        readNames();
        show();
      },
      onUnknown(on: boolean) {
        tiers?.myNames.setUnknown(on);
      },
      onMenu() {
        readNames();
        show();
      },
      keys: awaitingKeys(options.mac ?? false),
    },
  }) as { setState(state: NavState): void };
  function show(): void {
    const size = awaiting.current().size;
    const on = byPriority();
    const ranked = on ? tiers?.index.current() : undefined;
    const counts: [number, number, number] = [0, 0, 0];
    for (const tier of ranked?.values() ?? []) {
      counts[tier - 1] = (counts[tier - 1] ?? 0) + 1;
    }
    if (limit && counts[limit - 1] === 0) limit = undefined;
    const current = tierOf(active.id);
    const state: NavState = {
      count: size,
      ...(ranked && {
        tiers: {
          counts,
          ...(current && { current }),
          ...(limit && { limit }),
        },
      }),
      on,
      names: names.map((name) => ({
        ...name,
        checked: tiers?.index.checked().names.has(name.name) ?? false,
      })),
      unknown: tiers?.index.checked().unknown ?? false,
      said,
    };
    // Drawn only for what it shows: the tiers are computed again for a
    // name registered, which changes none (PT17).
    const key = JSON.stringify(state);
    if (key === drawn) return;
    drawn = key;
    count("awaiting.nav");
    flushSync(() => nav.setState(state));
  }
  const unsubscribes = [
    active.subscribe(show),
    // The tiers tell what awaits changed, with their own (PT17): one
    // drawing for both.
    ...(tiers
      ? [
          tiers.index.subscribe(show),
          tiers.switch.subscribe(() => {
            limit = undefined;
            show();
          }),
        ]
      : [awaiting.subscribe(show)]),
  ];
  show();
  const onKey = (raw: Event) => {
    const event = raw as KeyboardEvent;
    if (event.key !== "F8" || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  };
  options.keys?.addEventListener("keydown", onKey);
  return {
    step,
    destroy() {
      for (const unsubscribe of unsubscribes) unsubscribe();
      options.keys?.removeEventListener("keydown", onKey);
      void unmount(nav);
    },
  };
}
