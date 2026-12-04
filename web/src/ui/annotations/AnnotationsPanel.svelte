<!-- The annotations (ADR-0016): a card each, open ones, closed
ones or both, as the filter says (ADR-0052 §1); an error from a decision
above them. Shows what
`annotations-panel.ts` gives it; acts through its callbacks, never on the
docs itself. Creating goes through the selection toolbar. -->
<script lang="ts">
import { flushSync, getContext } from "svelte";
import type { Reply } from "../../../lib/src/index.js";
import { t } from "../../i18n/index.js";
import Icon from "../Icon.svelte";
import AnnotationCard from "./AnnotationCard.svelte";
import RetractDialog from "./RetractDialog.svelte";
import type { AnnotationTexts } from "./annotation-texts.js";
import type { ReattachState } from "./annotations-panel.js";
import { tierName } from "./awaiting-nav.js";
import type { CardModel, CardReply, ThenText } from "./card-model.js";

import type { Layout } from "./panel-layout.js";
import { SIGNER_KEYS, type SignerKeys } from "./signer-keys.svelte.js";

interface Props {
  role: "read" | "suggest" | "edit";
  texts: AnnotationTexts;
  onSelect: (id: string) => void;
  onAction: (id: string, action: "accept" | "reject" | "resolve") => void;
  onReply: (id: string, text: string) => string | undefined;
  /** Retracts, once confirmed (ADR-0067). */
  onRetract: (id: string, reply?: Reply) => void;
  /** « Nothing to add », or put back (ADR-0050 §4). */
  onSetAside: (id: string, aside: boolean) => void;
  onResize: () => void;
  /** The annotated text of a card, at its click (ADR-0052 §4), and
   * whether its place in today's text is marked. */
  onSeeText?: (id: string) => { text: ThenText; located: boolean };
  /** That text hidden: by its button (`back`: the page goes back where it
   * was), or by a redraw of its card. */
  onHideText?: (id: string, back: boolean) => void;
  /** The cards say what awaits my reply (ADR-0050): the review may walk
   * it. Without (tests, a panel alone), a reviewer walks every open one. */
  marked?: boolean;
  /** « Reattach… » (ADR-0068 DP9): looks for where a card's text went,
   * shows the next place, reattaches there or on the selection (an error
   * to show, if none), or gives up. */
  onReattach?: {
    find: (id: string) => ReattachState;
    next: (id: string) => ReattachState | undefined;
    here: (id: string) => void;
    selection: (id: string) => string | undefined;
    cancel: (id: string) => void;
  };
}
const {
  role,
  texts,
  onSelect,
  onAction,
  onReply,
  onRetract,
  onSetAside,
  onResize,
  onSeeText,
  onHideText,
  marked = false,
  onReattach,
}: Props = $props();

let cards = $state.raw<CardModel[]>([]);
let active = $state<string | undefined>(undefined);
let error = $state("");
let layout = $state<Layout>("list");
let sheetOpen = $state(false);
let sheetAll = $state(false);
let review = $state(false);
// Which annotations show (ADR-0052 §1): the view's, never written.
let filter = $state<"open" | "closed" | "all">("open");
function listAll(): void {
  sheetAll = !sheetAll;
  flushSync();
}
// Drawn at once, and the margin placed again.
function choose(next: "open" | "closed" | "all"): void {
  filter = next;
  flushSync();
  onResize();
}
// What the review walks through (ADR-0050 §5): an editor chooses, what is
// to decide by default; a reviewer, what awaits its reply.
// biome-ignore lint/style/useConst: assigned in the template.
let walkKind = $state<"decide" | "awaiting">("decide");
// biome-ignore lint/style/useConst: assigned by bind:this in the template.
let list = $state<HTMLElement>();

/** What is being retracted, until confirmed or cancelled (ADR-0067 §4):
 * its card as it stands now, given again at each rendering; the reply as
 * read at the click. Gone meanwhile: the dialog closes. */
let retracting = $state.raw<{ id: string; reply?: Reply }>();
const retractCard = $derived(
  retracting && cards.find((card) => card.id === retracting?.id),
);
const retractStill = $derived(
  retractCard !== undefined &&
    (!retracting?.reply ||
      retractCard.replies.some(
        (entry) =>
          entry.source === retracting?.reply ||
          (entry.source.id === retracting?.reply?.id &&
            entry.source.author === retracting?.reply?.author &&
            entry.source.createdAt === retracting?.reply?.createdAt &&
            entry.source.body === retracting?.reply?.body),
      )),
);
function askRetract(card: CardModel, reply?: CardReply): void {
  retracting = { id: card.id, ...(reply && { reply: reply.source }) };
  flushSync();
}
function confirmRetract(): void {
  const asked = retracting;
  retracting = undefined;
  if (asked) onRetract(asked.id, asked.reply);
  flushSync();
}
function cancelRetract(): void {
  retracting = undefined;
  flushSync();
}

/** The card being reattached, the place shown, and what went wrong
 * (ADR-0068 DP9); folded when its card is no longer offered it. */
let reattach = $state.raw<ReattachState & { error?: string }>();
function reattachDo(
  card: CardModel,
  how: "find" | "next" | "here" | "selection" | "cancel",
): void {
  if (!onReattach) return;
  const id = card.id;
  if (how === "find") reattach = onReattach.find(id);
  else if (how === "next") reattach = onReattach.next(id) ?? reattach;
  else if (how === "selection") {
    const failed = onReattach.selection(id);
    reattach = failed && reattach ? { ...reattach, error: failed } : undefined;
  } else {
    if (how === "here") onReattach.here(id);
    else onReattach.cancel(id);
    reattach = undefined;
  }
  flushSync();
  onResize();
}
const reattachOf = (card: CardModel) =>
  reattach?.id === card.id && card.canReattach ? reattach : undefined;

/** The card whose annotated text is shown, as it was drawn: a redraw (a
 * new model) folds it (ADR-0052 §4). Placed in the margin, by its text,
 * if that is marked. */
let seen = $state.raw<{ card: CardModel; text: ThenText; located: boolean }>();
function seeText(card: CardModel): void {
  const id = card.id;
  if (seen?.card.id === id) {
    seen = undefined;
    onHideText?.(id, true);
  } else {
    if (seen) onHideText?.(seen.card.id, false);
    const shown = onSeeText?.(id);
    seen = shown && { card, ...shown };
  }
  flushSync();
  onResize();
}
const then = (card: CardModel) =>
  seen?.card === card ? { text: seen.text } : undefined;

export function show(next: CardModel[]): void {
  cards = next;
  if (seen && !next.includes(seen.card)) {
    const id = seen.card.id;
    seen = undefined;
    onHideText?.(id, false);
  }
}
/** The annotated text folded, its mark gone (another card chosen). */
export function fold(): void {
  seen = undefined;
}
export function setActive(id: string | undefined): void {
  active = id;
}
export function fail(message: string): void {
  error = message;
}
export function setLayout(next: Layout): void {
  layout = next;
  if (next !== "sheet") sheetOpen = false;
}
/** In the sheet layout: shows it, on the active card. */
export function openSheet(): void {
  sheetOpen = true;
}
/** Hides the sheet, to show the text (a link to a section followed,
 * ADR-0070 §3); not the review's walk, which is the mode. */
export function closeSheet(): void {
  if (!review) sheetOpen = false;
}
/** The review: one card at a time, deciding goes on. */
export function setReview(on: boolean): void {
  review = on;
  sheetAll = false;
  if (on) sheetOpen = true;
}
/** The card the sheet shows, if any. */
export function shown(): CardModel | undefined {
  return shownInSheet;
}
/** Decides on the card shown: `accept` resolves a comment. */
export function act(action: "accept" | "reject"): void {
  const card = shownInSheet;
  if (!card) return;
  const chosen =
    action === "accept" && card.actions.includes("resolve")
      ? "resolve"
      : action;
  if (card.actions.includes(chosen)) decide(card.id, chosen);
}
export function openList(): HTMLElement | undefined {
  return list;
}

export function step(by: number): void {
  const at = walk.findIndex((card) => card.id === active);
  const next = walk[(Math.max(at, 0) + by + walk.length) % walk.length];
  if (next) onSelect(next.id);
}

// In the review, deciding goes on to the next card still to decide.
function decide(id: string, action: "accept" | "reject" | "resolve"): void {
  const before = walk.findIndex((card) => card.id === id);
  onAction(id, action);
  if (!review) return;
  const next = walk[Math.min(Math.max(before, 0), walk.length - 1)];
  if (next) onSelect(next.id);
}

// In the walk of what awaits me, answering or setting aside goes on to
// the next card, as deciding does.
function goOn(id: string): void {
  const at = walk.findIndex((card) => card.id === id);
  const next = walk[at + 1] ?? walk[at - 1];
  if (next) onSelect(next.id);
}
function reply(id: string, text: string): string | undefined {
  const problem = onReply(id, text);
  if (problem === undefined && walking === "awaiting") goOn(id);
  return problem;
}
function setAside(id: string, aside: boolean): void {
  if (aside && walking === "awaiting") goOn(id);
  onSetAside(id, aside);
}

/** A key brought forward (ADR-0051 §4): its cards stand out, the others
 * are dimmed. */
const keys = getContext<SignerKeys | undefined>(SIGNER_KEYS);
const forward = $derived.by(() => {
  const chosen = keys?.chosen;
  return chosen ? new Set(keys?.signed.get(chosen.fingerprint)) : undefined;
});
const standing = (id: string) =>
  forward === undefined ? undefined : forward.has(id) ? "forward" : "dimmed";

// A closed card whose text is marked stands in the margin, by it.
const placed = $derived(
  layout === "margin" && seen?.located && !seen.card.open
    ? seen.card
    : undefined,
);
const open = $derived(cards.filter((card) => card.open));
const closed = $derived(cards.filter((card) => !card.open));
const listed = $derived(closed.filter((card) => card !== placed));
const showsOpen = $derived(filter !== "closed");
// Closed cards in a list, never placed in the margin; in the sheet, with
// every card only.
const showsClosed = $derived(
  filter !== "open" && (layout !== "sheet" || sheetAll),
);
const showsFilter = $derived(
  cards.length > 0 && (layout !== "sheet" || sheetAll),
);
// What the review walks: for an editor, its choice; for a reviewer, what
// awaits its reply; for a reader, every open card. Out of the review,
// every open card.
const walking = $derived(
  !review || role === "read"
    ? "open"
    : role === "edit"
      ? marked
        ? walkKind
        : "decide"
      : marked
        ? "awaiting"
        : "open",
);
const walk = $derived(
  walking === "decide"
    ? open.filter((card) => card.actions.length > 0)
    : walking === "awaiting"
      ? // By tier, then as the panel orders (ADR-0074 PT15).
        open
          .filter((card) => card.awaiting === "awaiting")
          .sort((x, y) => (x.tier ?? 1) - (y.tier ?? 1))
      : open,
);
// The sheet shows the active card, else the first of its walk.
const shownInSheet = $derived(
  walk.find((card) => card.id === active) ?? walk[0],
);
const position = $derived(shownInSheet ? walk.indexOf(shownInSheet) + 1 : 0);
// In the walk of what awaits me by tier, where it stands in its section.
const section = $derived.by(() => {
  const tier = shownInSheet?.tier;
  if (walking !== "awaiting" || !shownInSheet || tier === undefined) {
    return undefined;
  }
  const same = walk.filter((card) => card.tier === tier);
  return t().tierStep(
    tierName(tier),
    same.indexOf(shownInSheet) + 1,
    same.length,
  );
});
</script>

<div
  class="annotations-panel layout-{layout}"
  class:all={sheetAll}
  hidden={layout === "sheet" && !sheetOpen}
  role={layout === "sheet" ? "dialog" : undefined}
  aria-label={layout === "sheet" ? t().annotations : undefined}
>
  {#if layout === "sheet"}
    <div class="sheet-head">
      {#if review && role === "edit" && marked}
        <div class="segmented walk-choice" role="group" aria-label={t().walkChoice}>
          <button aria-pressed={walkKind === "decide"} onclick={() => (walkKind = "decide")}>{t().walkDecide}</button>
          <button aria-pressed={walkKind === "awaiting"} onclick={() => (walkKind = "awaiting")}>{t().walkAwaiting}</button>
        </div>
      {/if}
      {#if walk.length > 0 && !sheetAll}
        <button class="icon-button" aria-label={t().previous} onclick={() => step(-1)}><Icon name="left" /></button>
        <span class="sheet-count">{section ?? t().countOf(position, walk.length)}</span>
        <button class="icon-button" aria-label={t().next} onclick={() => step(1)}><Icon name="right" /></button>
      {/if}
      <span class="spacer"></span>
      {#if (open.length > 1 || closed.length > 0) && !review}
        <!-- Every card listed, with the filter; or back to one at a time:
        its label says what it does (not « Toutes » twice). -->
        <button class="quiet sheet-all" onclick={listAll}>{sheetAll ? t().oneAtATime : t().allCount(open.length)}</button>
      {/if}
      <button class="icon-button sheet-close" aria-label={t().close} onclick={() => (sheetOpen = false)}>×</button>
    </div>
  {/if}
  {#if showsFilter}
    <div class="segmented annotations-filter" role="group" aria-label={t().annotationsFilter}>
      <button data-filter="open" aria-pressed={filter === "open"} onclick={() => choose("open")}>{t().filterOpen(open.length)}</button>
      <button data-filter="closed" aria-pressed={filter === "closed"} onclick={() => choose("closed")}>{t().filterClosed(closed.length)}</button>
      <button data-filter="all" aria-pressed={filter === "all"} onclick={() => choose("all")}>{t().filterAll(cards.length)}</button>
    </div>
  {/if}
  {#if error}<p class="panel-error" role="alert">{error}</p>{/if}
  {#if filter === "closed" && showsClosed}
    {#if closed.length === 0}<p class="panel-empty">{t().noClosed}</p>{/if}
  {:else if open.length === 0 && (filter === "open" || closed.length === 0 || !showsClosed)}
    <p class="panel-empty">{role === "read" || review ? t().noOpenRead : t().noOpen}</p>
  {:else if review && walk.length === 0}
    <p class="panel-empty review-done" role="status">{walking === "awaiting" ? t().nothingLeftToAnswer : t().nothingLeft}</p>
  {/if}
  <!-- The open cards, which the margin places; empty when hidden. -->
  <div class="annotations-list open-list" bind:this={list}>
    {#if showsOpen || (layout === "sheet" && !sheetAll)}
      {#each open as card (card.id)}
        {#if layout !== "sheet" || sheetAll || card === shownInSheet}
          <AnnotationCard {card} {texts} active={card.id === active} standing={standing(card.id)} {onSelect} onAction={decide} onReply={reply} onRetract={askRetract} onSetAside={setAside} {onResize} then={then(card)} onSeeText={onSeeText && seeText} reattach={reattachOf(card)} onReattach={onReattach && reattachDo} />
        {/if}
      {/each}
    {/if}
    {#if placed}
      <AnnotationCard card={placed} {texts} active={placed.id === active} standing={standing(placed.id)} {onSelect} {onAction} {onReply} onRetract={askRetract} onSetAside={setAside} {onResize} then={then(placed)} onSeeText={onSeeText && seeText} reattach={reattachOf(placed)} onReattach={onReattach && reattachDo} />
    {/if}
  </div>
  {#if showsClosed && listed.length > 0}
    <div class="annotations-list closed-list">
      {#each listed as card (card.id)}
        <AnnotationCard {card} {texts} active={card.id === active} standing={standing(card.id)} {onSelect} {onAction} {onReply} onRetract={askRetract} onSetAside={setAside} {onResize} then={then(card)} onSeeText={onSeeText && seeText} reattach={reattachOf(card)} onReattach={onReattach && reattachDo} />
      {/each}
    </div>
  {/if}
  {#if retracting && retractCard && retractStill}
    {#key retracting}
      <RetractDialog card={retractCard} reply={retracting.reply} onConfirm={confirmRetract} onCancel={cancelRetract} />
    {/key}
  {/if}
</div>

<style>
  .annotations-panel {
    display: grid;
    gap: 0.75rem;
  }
  .annotations-list {
    display: grid;
    gap: 0.6rem;
  }
  .panel-error {
    margin: 0;
    color: var(--del);
  }
  .panel-empty {
    margin: 0;
    color: var(--muted);
    font-size: 0.9rem;
  }
  /* In the margin, cards are placed by margin.ts; only the active one
     unfolds, the others say who and which passage (decision 7), not when. */
  .layout-margin > .open-list {
    position: relative;
    display: block;
  }
  .layout-margin > .open-list > :global(.annotation-item) {
    position: absolute;
    left: 0;
    right: 0;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) :is(.card-when, .card-body, .card-note, .annotation-actions, .card-thread, .card-reply-box, .card-retract-row, .card-reattach-row)) {
    display: none;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .reply-count) {
    display: block;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-latest) {
    display: inline;
  }
  /* A folded card's head on one line (ADR-0080): the verb cut short
     first, then the name; the marks and the date whole. */
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head-line) {
    flex-wrap: nowrap;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head-line > *) {
    flex: none;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head-line > .card-head) {
    flex: 0 1 auto;
    flex-wrap: nowrap;
    overflow: hidden;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head > *) {
    flex: none;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head > :is(strong, .verb)) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head > strong) {
    flex: 0 1 auto;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-head > .verb) {
    flex: 0 1000 auto;
  }
  /* The keys' alert: their number beside the key, unframed (ADR-0080 §2);
     revoked and late keep their word. */
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .signature.keys .signature-alert-word) {
    display: none;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .signature.keys .signature-alert-count) {
    display: inline;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .signature.keys .signature-mark) {
    border-color: transparent;
  }
  .layout-margin > .open-list > :global(.annotation-item:not(.active) .card-quote) {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .layout-sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    max-height: 40vh;
    overflow: auto;
    padding: 0 0.75rem 0.75rem;
    border-top: 1px solid var(--rule);
    border-radius: 14px 14px 0 0;
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .layout-sheet.all {
    max-height: 70vh;
  }
  /* Wide, with the margin hidden: as wide as the text's column. */
  @container document-view (width > 56.25rem) {
    .layout-sheet {
      left: 50%;
      right: auto;
      width: min(var(--column), calc(100vw - 2rem));
      transform: translateX(-50%);
    }
  }
  .sheet-head {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.5rem 0;
    background: var(--paper);
  }
  .sheet-count {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .spacer {
    flex: 1;
  }
  .sheet-close {
    font-size: 1.4rem;
  }
</style>
