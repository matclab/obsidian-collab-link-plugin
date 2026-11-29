// A link to a heading typed in a plain text field — an annotation's, a
// reply's (ADR-0070, SL5): what the editor's menu does (`anchor-menu.ts`),
// on a field's value and caret. Pure.
import type { AnchorChoice, AnchorForm } from "./anchor-choices.js";

/** Where the # is, and the link's form. */
export interface FieldAnchor {
  from: number;
  form: AnchorForm;
}

const OPENING: Record<AnchorForm, string> = { link: "](", wikilink: "[[" };
const CLOSING: Record<AnchorForm, string> = { link: ")", wikilink: "]]" };
/** What, typed after the #, ends the link or makes it another. */
const ENDS: Record<AnchorForm, RegExp> = {
  link: /[#()[\]<>\n]/,
  wikilink: /[#[\]|\n]/,
};

/** Inside inline code: an odd number of backticks before, on its line. */
function inCode(value: string, at: number): boolean {
  const line = value.slice(value.lastIndexOf("\n", at - 1) + 1, at);
  return (line.match(/`/g)?.length ?? 0) % 2 === 1;
}

/** A # just typed at `caret - 1`, right after `](` or `[[` (not `![[`),
 * out of code: where it is, and the link's form. */
export function openedInField(
  value: string,
  caret: number,
): FieldAnchor | null {
  const at = caret - 1;
  if (at < 2 || value[at] !== "#") return null;
  const before = value.slice(Math.max(0, at - 3), at);
  const form: AnchorForm | null = before.endsWith(OPENING.link)
    ? "link"
    : before.endsWith(OPENING.wikilink) && before !== "![["
      ? "wikilink"
      : null;
  if (!form || inCode(value, at)) return null;
  return { from: at, form };
}

/** What was typed after the #, up to the caret; null once the link is
 * ended, the # gone, or the caret out of it. */
export function queryInField(
  value: string,
  caret: number,
  open: FieldAnchor,
): string | null {
  const { from, form } = open;
  if (value.slice(from - 2, from + 1) !== `${OPENING[form]}#`) return null;
  if (caret <= from) return null;
  const query = value.slice(from + 1, caret);
  return ENDS[form].test(query) ? null : query;
}

/** The value once `choice` is made: what was typed after the # replaced
 * by its fragment, the link closed if what follows doesn't, the caret
 * after it. */
export function chooseInField(
  value: string,
  caret: number,
  open: FieldAnchor,
  choice: AnchorChoice,
): { value: string; caret: number } {
  const closing = CLOSING[open.form];
  const closed = value.startsWith(closing, caret);
  const before = value.slice(0, open.from + 1) + choice.fragment + closing;
  const after = value.slice(closed ? caret + closing.length : caret);
  return { value: before + after, caret: before.length };
}
