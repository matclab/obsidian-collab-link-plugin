/** A proposal to tick or untick a task's box (ADR-0079 PC1): an open
 * substitution of the one character between a task marker's brackets by
 * the other state. Recognised from the text and the annotation, nothing
 * added to it; pure, for the cards and the editor alike. */

export interface TaskProposal {
  /** Ticking (a space proposed as `x`), or unticking. */
  tick: boolean;
  /** Where the marker's `[` is. */
  marker: number;
}

/** What a task's marker may follow on its line: a list item's mark, in
 * quotes or not, indented or not. */
const ITEM = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+$/;

export function taskProposal(
  text: string,
  annotation: {
    type: string;
    status: string;
    range: { start: number; end: number } | null;
  },
  /** Its proposed text, once decoded (ADR-0018). */
  proposed: string | undefined,
): TaskProposal | undefined {
  const { range } = annotation;
  if (annotation.type !== "substitution" || annotation.status !== "open")
    return undefined;
  if (!range || range.end !== range.start + 1) return undefined;
  const { start, end } = range;
  if (text[start - 1] !== "[" || text[end] !== "]") return undefined;
  const now = text[start];
  if (now !== " " && now !== "x" && now !== "X") return undefined;
  const tick = now === " ";
  if (tick ? proposed !== "x" && proposed !== "X" : proposed !== " ")
    return undefined;
  // After the marker, a space or a tab: at its line's end, the editor's
  // parser finds no task (found by the property).
  const next = text[end + 1];
  if (next !== " " && next !== "\t") return undefined;
  const line = text.lastIndexOf("\n", start - 2) + 1;
  if (!ITEM.test(text.slice(line, start - 1))) return undefined;
  return { tick, marker: start - 1 };
}

/** A task's text: its line after the marker at `marker` (`[`). */
export function taskText(text: string, marker: number): string {
  const end = text.indexOf("\n", marker);
  return text.slice(marker + 3, end < 0 ? text.length : end).trim();
}
