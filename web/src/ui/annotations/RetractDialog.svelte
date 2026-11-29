<!-- The confirmation of a retraction (ADR-0067 §4): what goes, as it
stands while open (its card, given again at each rendering); what is seen
and what stays; the accepted text that stays; how to really erase it.
« Cancel » first, focused: Enter retracts nothing by mistake. Nothing is
written before « Retract for good ». -->
<script lang="ts">
import { onMount } from "svelte";
import type { Reply } from "../../../lib/src/index.js";
import { t } from "../../i18n/index.js";
import type { CardModel } from "./card-model.js";

interface Props {
  card: CardModel;
  /** A reply of it, as read at the click; none: the annotation. */
  reply?: Reply | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}
const { card, reply, onConfirm, onCancel }: Props = $props();
const uid = $props.id();

/** At most this much of what goes, as text. */
const SHOWN = 200;
const cut = (text: string) =>
  text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text;

const what = $derived(
  cut(
    reply?.body ??
      card.body ??
      card.note ??
      card.excerpt ??
      card.proposal?.text ??
      "",
  ),
);
// The replies of others that go with the annotation (RT2), by name.
const others = $derived(
  reply ? [] : card.replies.filter((entry) => !entry.mine),
);
const names = $derived([...new Set(others.map((entry) => entry.author))]);
// An accepted suggestion: its text stays in the document (RT7).
const accepted = $derived(
  !reply &&
    card.type !== "comment" &&
    (card.state === "accepted" || card.state === "confirmed-accept"),
);

// biome-ignore lint/style/useConst: assigned by bind:this in the template.
let element = $state<HTMLDialogElement>();
// biome-ignore lint/style/useConst: assigned by bind:this in the template.
let cancel = $state<HTMLButtonElement>();
let confirmed = false;
onMount(() => {
  // Every browser the page targets has it; jsdom doesn't: merely open.
  if (typeof element?.showModal === "function") element.showModal();
  else element?.setAttribute("open", "");
  cancel?.focus();
});
function close(): void {
  if (typeof element?.close === "function") element.close();
  else if (element?.hasAttribute("open")) {
    element.removeAttribute("open");
    element.dispatchEvent(new Event("close"));
  }
}
function confirm(): void {
  confirmed = true;
  close();
  onConfirm();
}
</script>

<!-- Escape, ×, a click outside: cancelled, as the page's dialogs. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  class="dialog retract-dialog"
  bind:this={element}
  aria-labelledby="{uid}-title"
  onclose={() => {
    if (!confirmed) onCancel();
  }}
  onclick={(event) => {
    if (event.target === element) close();
  }}
>
  <header>
    <h2 id="{uid}-title">{reply ? t().retractReplyTitle : t().retractAnnotationTitle}</h2>
    <button class="icon-button dialog-close" aria-label={t().close} onclick={close}>×</button>
  </header>
  <div class="dialog-body">
    {#if what}<blockquote class="retract-what">{what}</blockquote>{/if}
    {#if others.length > 0}<p class="retract-others">{t().retractOthers(others.length, names.join(", "))}</p>{/if}
    {#if accepted}<p class="retract-accepted">{t().retractAccepted}</p>{/if}
    <p>{t().retractSeen}</p>
    <p>{t().retractKept}</p>
    <p class="retract-final">{t().retractFinal}</p>
    <details class="retract-how">
      <summary>{t().retractHow}</summary>
      <p>{t().retractHowLead}</p>
      <ol>
        <li>{t().retractStepExport}</li>
        <li>{t().retractStepEdit}</li>
        <li>{t().retractStepImport}</li>
        <li>{t().retractStepShare}</li>
        <li>{t().retractStepDelete}</li>
      </ol>
      <p>{t().retractHowLoses}</p>
      <p>{t().retractHowCannot}</p>
    </details>
    <div class="dialog-actions">
      <button class="retract-cancel" bind:this={cancel} onclick={close}>{t().cancel}</button>
      <button class="danger retract-confirm" onclick={confirm}>{t().retractConfirm}</button>
    </div>
  </div>
</dialog>

<style>
  .retract-what {
    margin: 0 0 0.75rem;
    padding: 0.4rem 0.6rem;
    border-left: 3px solid var(--rule);
    color: var(--muted);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0 0 0.6rem;
  }
  .retract-final {
    font-weight: 600;
  }
  .retract-how {
    margin: 0.25rem 0 0;
  }
  .retract-how summary {
    cursor: pointer;
    color: var(--pencil);
  }
  .retract-how ol {
    margin: 0.4rem 0 0.6rem;
    padding-left: 1.4rem;
  }
</style>
