<!-- What awaits my reply (ADR-0050 §5): how many, and ‹ › to go from one to
the next; a click on the count goes to the first. By tier (ADR-0074 PT12,
PT13): a count per tier, one clicked to walk it alone; ▾ to walk by
priority or in the text's order, and to tick the names I write under. -->
<script lang="ts">
import { t } from "../../i18n/index.js";
import Icon from "../Icon.svelte";

import { type NavState, type Tier, tierName } from "./awaiting-nav.js";

interface Props {
  onStep: (by: -1 | 0 | 1) => void;
  onLimit: (tier: Tier | undefined) => void;
  onSwitch: (on: boolean) => void;
  onName: (name: string, on: boolean) => void;
  onUnknown: (on: boolean) => void;
  /** The menu opens: its names are read then. */
  onMenu: () => void;
  /** The keys that do the same, said in the arrows' titles. */
  keys: { next: string; previous: string };
}
const { onStep, onLimit, onSwitch, onName, onUnknown, onMenu, keys }: Props =
  $props();

let nav = $state<NavState>({
  count: 0,
  on: true,
  names: [],
  unknown: false,
  said: "",
});
let menuOpen = $state(false);
// biome-ignore lint/style/useConst: assigned by bind:this in the template.
let menuButton = $state<HTMLButtonElement>();
// biome-ignore lint/style/useConst: assigned by bind:this in the template.
let menu = $state<HTMLElement>();
const id = $props.id();

export function setState(next: NavState): void {
  nav = next;
}

const TIERS: Tier[] = [1, 2, 3];

function toggleMenu(): void {
  if (!menuOpen) onMenu();
  menuOpen = !menuOpen;
}
function leaving(event: FocusEvent): void {
  const to = event.relatedTarget as Node | null;
  if (menuOpen && !menu?.contains(to) && !menuButton?.contains(to)) {
    menuOpen = false;
  }
}
function menuKeys(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  menuOpen = false;
  menuButton?.focus();
}
</script>

<div class="awaiting-nav" role="group" aria-label={t().awaiting} onfocusout={leaving}>
  {#if nav.count > 0}
    <button class="icon-button awaiting-previous" aria-label={t().previousAwaiting} title={t().withShortcut(t().previousAwaiting, keys.previous)} onclick={() => onStep(-1)}><Icon name="left" /></button>
    <button class="quiet awaiting-count" title={t().awaitingCount(nav.count)} onclick={() => onStep(0)}>{t().awaiting}<span class="count" class:total={nav.tiers !== undefined}>{nav.count}</span></button>
    {#if nav.tiers}
      {@const tiers = nav.tiers}
      <span class="tier-counts">
        {#each TIERS as tier (tier)}
          {@const n = tiers.counts[tier - 1] ?? 0}
          {#if n > 0}
            <button class="count tier-count tier-{tier}" class:current={tiers.current === tier} aria-pressed={tiers.limit === tier} aria-label={t().tierCount(tierName(tier), n)} title={t().tierLimit(tierName(tier))} onclick={() => onLimit(tiers.limit === tier ? undefined : tier)}>{n}</button>
          {/if}
        {/each}
      </span>
    {/if}
    <button class="icon-button awaiting-next" aria-label={t().nextAwaiting} title={t().withShortcut(t().nextAwaiting, keys.next)} onclick={() => onStep(1)}><Icon name="right" /></button>
  {:else}
    <span class="awaiting-none">{t().nothingAwaiting}</span>
  {/if}
  <span class="awaiting-menu-anchor">
    <button class="icon-button awaiting-menu-button" bind:this={menuButton} aria-expanded={menuOpen} aria-controls="{id}-menu" aria-label={t().awaitingMenu} title={t().awaitingMenu} onclick={toggleMenu}><Icon name="collapse" /></button>
    {#if menuOpen}
      <!-- Escape from any of its fields closes it: the fields keep their own keys. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="awaiting-menu" id="{id}-menu" role="group" aria-label={t().awaitingMenu} bind:this={menu} onkeydown={menuKeys}>
        <label class="by-priority"><input type="checkbox" checked={nav.on} onchange={(event) => onSwitch(event.currentTarget.checked)} />{t().byPriority}</label>
        <span class="hint">{t().byPriorityHint}</span>
        <fieldset disabled={!nav.on}>
          <legend>{t().knowMyText}</legend>
          {#each nav.names as name (name.name)}
            <label><input type="checkbox" checked={name.checked} onchange={(event) => onName(name.name, event.currentTarget.checked)} /><span class="name">{name.name}</span>{#if name.why}<span class="why">{name.why === "now" ? t().myNameNow : t().myNameSigned}</span>{/if}</label>
          {/each}
          <label><input type="checkbox" class="unknown-author" checked={nav.unknown} onchange={(event) => onUnknown(event.currentTarget.checked)} /><span class="name">{t().unknownAuthor}</span></label>
        </fieldset>
      </div>
    {/if}
  </span>
  <span class="awaiting-said" role="status">{nav.said}</span>
</div>

<style>
  .awaiting-nav {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
  }
  .awaiting-count {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
  }
  .count {
    min-width: 1.35rem;
    padding: 0 0.35rem;
    border-radius: 999px;
    background: var(--pencil);
    color: var(--on-pencil);
    font-size: 0.75rem;
    line-height: 1.35rem;
    text-align: center;
  }
  /* By tier, the total only where the view is narrow (PT12). */
  .count.total {
    display: none;
  }
  .tier-counts {
    display: inline-flex;
    gap: 0.15rem;
  }
  .tier-count {
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .tier-count.current {
    background: var(--pencil);
    color: var(--on-pencil);
  }
  .tier-count[aria-pressed="true"] {
    border-color: var(--pencil);
  }
  @container document-view (max-width: 56.25rem) {
    .tier-counts {
      display: none;
    }
    .count.total {
      display: inline-block;
    }
  }
  .awaiting-none {
    color: var(--muted);
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .awaiting-menu-anchor {
    display: inline-flex;
  }
  .awaiting-menu-button :global(svg) {
    transform: rotate(180deg);
  }
  .awaiting-menu {
    position: absolute;
    z-index: 30;
    top: 100%;
    /* From the group's start: on a narrow view, it starts near the edge. */
    left: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 15rem;
    max-width: min(22rem, calc(100vw - 2rem));
    margin-top: 0.25rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--rule);
    border-radius: var(--radius-m);
    background: var(--paper-2);
    box-shadow: var(--shadow);
    font-size: 0.875rem;
  }
  .awaiting-menu label {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
  }
  .awaiting-menu .hint,
  .awaiting-menu .why {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .awaiting-menu .hint {
    margin-left: 1.5rem;
  }
  .awaiting-menu fieldset {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0.25rem 0 0;
    padding: 0.4rem 0 0;
    border: 0;
    border-top: 1px solid var(--rule);
  }
  .awaiting-menu fieldset:disabled {
    color: var(--muted);
  }
  .awaiting-menu legend {
    padding: 0;
    font-weight: 600;
  }
  .awaiting-menu .name {
    overflow-wrap: anywhere;
  }
  /* Read by a screen reader: the tier a step reaches. */
  .awaiting-said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
