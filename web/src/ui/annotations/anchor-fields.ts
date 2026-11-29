// The headings offered in an annotation's field and a reply's (ADR-0070,
// SL5): a # typed right after `](` or `[[` lists them, as the editor's
// menu does (`editor/anchor-menu.ts`); what follows filters them; ↑ ↓
// choose, Enter or Tab insert, Escape closes, the text as typed. One
// listener on the view for every field, before the card's own keys; the
// options take no focus, the field keeps it.
import { t } from "../../i18n/index.js";
import {
  type AnchorChoice,
  anchorChoices,
  anchorMatches,
} from "../../outline/anchor-choices.js";
import {
  type FieldAnchor,
  chooseInField,
  openedInField,
  queryInField,
} from "../../outline/anchor-field.js";
import type { OutlineHeading } from "../../outline/outline.js";

/** The fields that take an annotation's text or a reply. */
const FIELDS = "textarea.composer-text, textarea.reply-text";
/** Ten at most, a window that follows the active one. */
const SHOWN = 10;

let lists = 0;

interface Open extends FieldAnchor {
  field: HTMLTextAreaElement;
  matches: readonly AnchorChoice[];
  active: number;
}

/** Listens on `root`; returns how to stop. */
export function offerAnchorFields(
  root: HTMLElement,
  options: { headings(): readonly OutlineHeading[] },
): () => void {
  // Of the view's own document: Obsidian's popout windows have theirs.
  const list = root.ownerDocument.createElement("ul");
  list.className = "anchor-field-menu";
  list.setAttribute("role", "listbox");
  list.id = `oc-anchor-field-${++lists}`;
  let open: Open | null = null;

  const matchesFor = (anchor: FieldAnchor, query: string) =>
    anchorMatches(anchorChoices(options.headings(), anchor.form), query);

  const close = () => {
    if (!open) return;
    const { field } = open;
    for (const name of [
      "aria-autocomplete",
      "aria-haspopup",
      "aria-controls",
      "aria-activedescendant",
    ]) {
      field.removeAttribute(name);
    }
    field.ownerDocument.removeEventListener("scroll", close, true);
    list.remove();
    open = null;
  };

  const choose = (choice: AnchorChoice | undefined) => {
    if (!open || !choice) return;
    const { field } = open;
    const made = chooseInField(field.value, field.selectionStart, open, choice);
    close();
    field.value = made.value;
    field.setSelectionRange(made.caret, made.caret);
    // The component's binding hears it as typing.
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const render = () => {
    if (!open) return;
    const { field, matches, active } = open;
    list.setAttribute("aria-label", t().anchorMenu);
    const first = Math.max(
      0,
      Math.min(active - SHOWN + 1, matches.length - SHOWN),
    );
    list.replaceChildren(
      ...matches.slice(first, first + SHOWN).map((choice, offset) => {
        const index = first + offset;
        const option = root.ownerDocument.createElement("li");
        option.id = `${list.id}-${index}`;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(index === active));
        option.setAttribute("aria-setsize", String(matches.length));
        option.setAttribute("aria-posinset", String(index + 1));
        option.dataset.level = String(choice.level);
        option.textContent = choice.text;
        option.addEventListener("mousedown", (event) => {
          event.preventDefault();
          choose(choice);
        });
        return option;
      }),
    );
    field.setAttribute("aria-autocomplete", "list");
    field.setAttribute("aria-haspopup", "listbox");
    field.setAttribute("aria-controls", list.id);
    field.setAttribute("aria-activedescendant", `${list.id}-${active}`);
    // Under the field, over what follows it; closed on a scroll.
    const box = field.getBoundingClientRect();
    list.style.top = `${box.bottom}px`;
    list.style.left = `${box.left}px`;
    list.style.minWidth = `${box.width}px`;
    if (!list.isConnected) {
      field.after(list);
      field.ownerDocument.addEventListener("scroll", close, true);
    }
  };

  const onInput = (event: Event) => {
    const field = event.target as HTMLTextAreaElement | null;
    if (!field?.matches?.(FIELDS)) return;
    const caret = field.selectionStart;
    if (open && open.field === field) {
      const query = queryInField(field.value, caret, open);
      const matches = query === null ? [] : matchesFor(open, query);
      if (matches.length === 0) {
        close();
        return;
      }
      open = { ...open, matches, active: 0 };
      render();
      return;
    }
    close();
    const data = (event as InputEvent).data;
    if (data !== "#") return;
    const anchor = openedInField(field.value, caret);
    if (!anchor) return;
    const matches = matchesFor(anchor, "");
    if (matches.length === 0) return;
    open = { ...anchor, field, matches, active: 0 };
    render();
  };

  const onKey = (raw: Event) => {
    const event = raw as KeyboardEvent;
    if (!open || event.target !== open.field || event.isComposing) return;
    const { matches } = open;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const by = event.key === "ArrowDown" ? 1 : -1;
      open = {
        ...open,
        active: (open.active + by + matches.length) % matches.length,
      };
      render();
    } else if (event.key === "Enter" || event.key === "Tab") {
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      choose(matches[open.active]);
    } else if (event.key === "Escape") {
      close();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      // The caret moved out of what was typed: closed after it moves.
      queueMicrotask(() => {
        if (!open) return;
        const { field } = open;
        if (queryInField(field.value, field.selectionStart, open) === null) {
          close();
        }
      });
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onFocusOut = (event: Event) => {
    if (open && event.target === open.field) close();
  };

  root.addEventListener("input", onInput);
  root.addEventListener("keydown", onKey, true);
  root.addEventListener("focusout", onFocusOut);
  return () => {
    close();
    root.removeEventListener("input", onInput);
    root.removeEventListener("keydown", onKey, true);
    root.removeEventListener("focusout", onFocusOut);
  };
}
