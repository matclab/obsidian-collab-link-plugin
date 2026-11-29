import type { Transaction } from "@codemirror/state";

/** A span of the text, `[start, end)`. */
export interface TextSpan {
  start: number;
  end: number;
}

/** Text moved in one transaction: deleted at `from`, in the text before
 * it, and inserted, the same, at `to`, in the text after it. */
export interface TextMove {
  from: TextSpan;
  to: TextSpan;
}

/** What a transaction moved (ADR-0068 DP3, DP4):
 * - `moved`: a drop, a line moved, or the undo or redo of one;
 * - `cut`: text cut, remembered for the next paste;
 * - `pasted`: the first paste after a cut, of the same text — where it was
 *   cut (in the text before the cut) and where it is now. */
export type MoveEvent =
  | { kind: "moved"; moves: TextMove[] }
  | { kind: "cut"; range: TextSpan }
  | { kind: "pasted"; cut: TextSpan; to: TextSpan };

interface Piece extends TextSpan {
  text: string;
}

/** Reads the moves of an editor's own transactions, one by one, in their
 * order: it remembers the last cut until the next paste or cut. Reads only
 * the transactions CodeMirror marks as moving text (`move.drop`,
 * `move.line`), their undo and redo, a cut and a paste — never a pair of
 * identical texts in any other transaction: a formatting command that
 * takes marks off one place and puts them at another moves nothing. Pure:
 * no view, no Loro. */
export class MoveReader {
  private lastCut: Piece | undefined;

  read(tr: Transaction): MoveEvent | undefined {
    if (!tr.docChanged) return undefined;
    const deleted: Piece[] = [];
    const inserted: Piece[] = [];
    tr.changes.iterChanges((fromA, toA, fromB, toB, text) => {
      if (toA > fromA) {
        const start = fromA;
        deleted.push({
          start,
          end: toA,
          text: tr.startState.sliceDoc(fromA, toA),
        });
      }
      if (text.length > 0) {
        inserted.push({ start: fromB, end: toB, text: text.toString() });
      }
    });
    if (
      tr.isUserEvent("move") ||
      tr.isUserEvent("undo") ||
      tr.isUserEvent("redo")
    ) {
      const moves = pair(deleted, inserted);
      return moves.length > 0 ? { kind: "moved", moves } : undefined;
    }
    if (tr.isUserEvent("delete.cut")) {
      const [cut] = deleted;
      this.lastCut =
        deleted.length === 1 && inserted.length === 0 ? cut : undefined;
      return (
        this.lastCut && {
          kind: "cut",
          range: { start: this.lastCut.start, end: this.lastCut.end },
        }
      );
    }
    if (tr.isUserEvent("input.paste")) {
      const cut = this.lastCut;
      this.lastCut = undefined;
      const [pasted] = inserted;
      if (!cut || inserted.length !== 1 || pasted?.text !== cut.text) {
        return undefined;
      }
      return {
        kind: "pasted",
        cut: { start: cut.start, end: cut.end },
        to: { start: pasted.start, end: pasted.end },
      };
    }
    return undefined;
  }
}

/** Pairs each deleted piece with an inserted one of the same text — or
 * of the same text but for a gap of blank space that changed sides: a
 * line moved (`moveLine` deletes "\n" + the neighbouring line and inserts
 * it + "\n", or the reverse), a section moved (its text and the blank
 * lines after it, put back on the other side of them). The text moved; its
 * gap stayed. */
function pair(
  deleted: readonly Piece[],
  inserted: readonly Piece[],
): TextMove[] {
  const used = new Set<Piece>();
  const moves: TextMove[] = [];
  for (const d of deleted) {
    for (const i of inserted) {
      if (used.has(i)) continue;
      const move = matched(d, i);
      if (!move) continue;
      used.add(i);
      moves.push(move);
      break;
    }
  }
  return moves;
}

function matched(d: Piece, i: Piece): TextMove | undefined {
  if (d.text === i.text) {
    return {
      from: { start: d.start, end: d.end },
      to: { start: i.start, end: i.end },
    };
  }
  if (d.text.length !== i.text.length) return undefined;
  // gap + T deleted, T + gap inserted…
  const leading = blankRun(d.text, "start");
  for (let gap = leading; gap > 0; gap--) {
    const moved = d.text.slice(gap);
    if (moved.length > 0 && i.text === moved + d.text.slice(0, gap)) {
      return {
        from: { start: d.start + gap, end: d.end },
        to: { start: i.start, end: i.end - gap },
      };
    }
  }
  // … T + gap deleted, gap + T inserted.
  const trailing = blankRun(d.text, "end");
  for (let gap = trailing; gap > 0; gap--) {
    const moved = d.text.slice(0, -gap);
    if (moved.length > 0 && i.text === d.text.slice(-gap) + moved) {
      return {
        from: { start: d.start, end: d.end - gap },
        to: { start: i.start + gap, end: i.end },
      };
    }
  }
  return undefined;
}

/** How many blank characters (spaces, tabs, line breaks) `text` starts or
 * ends with. */
function blankRun(text: string, side: "start" | "end"): number {
  const match = side === "start" ? /^\s*/.exec(text) : /\s*$/.exec(text);
  return match?.[0].length ?? 0;
}
