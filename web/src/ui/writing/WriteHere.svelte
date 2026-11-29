<!-- « Write here » (ADR-0075, OD3): on a narrow view, while one doesn't
write, at the bottom of what scrolls; a tap puts the caret where one reads
and brings the formatting line back. Named beside its icon: a touch screen
has no tooltip. Last in the text's column (`format-toolbar.ts`); held at the
bottom, and shown on a narrow view only, by the view's styles (page.css). -->
<script lang="ts">
import { t } from "../../i18n/index.js";
import Icon from "../Icon.svelte";

const { onWrite }: { onWrite: () => void } = $props();
let shown = $state(true);

/** Over the editor only: not over the preview, nor in History. */
export function setShown(next: boolean): void {
  shown = next;
}
</script>

<div class="write-here-place" hidden={!shown}>
  <button class="write-here" title={t().writeHereHelp} onclick={onWrite}><Icon name="format" /><span>{t().writeHere}</span></button>
</div>

<style>
  .write-here {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    border-radius: 999px;
    box-shadow: var(--shadow);
  }
</style>
