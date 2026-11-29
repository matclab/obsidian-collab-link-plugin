import type { Annotation } from "./model.js";

/** Text an editor moved in one gesture (ADR-0068 DP3, DP4): deleted at
 * `from`, in the text before the move, and inserted, identical, at `to`, in
 * the text after it. */
export interface Move {
  from: { start: number; end: number };
  to: { start: number; end: number };
}

export type FollowedAnnotation = Pick<
  Annotation,
  "id" | "type" | "status" | "range"
>;

/** The annotations that follow their moved text, and their range after
 * the move (ADR-0068 DP1, DP2): open, of any type, their range entirely in
 * the moved text — an addition's point strictly inside — at the same
 * offset in it. A range across a boundary, around the moved text, empty
 * already (its text deleted) or unresolved doesn't follow, nor a closed
 * annotation. `annotations` are resolved against the text before the
 * moves. Pure: writes nothing. */
export function followMoves(
  annotations: readonly FollowedAnnotation[],
  moves: readonly Move[],
): { id: string; range: { start: number; end: number } }[] {
  const followed: { id: string; range: { start: number; end: number } }[] = [];
  for (const annotation of annotations) {
    const { range } = annotation;
    if (annotation.status !== "open" || range === null) continue;
    const move = moves.find((m) => holds(m, annotation.type, range));
    if (!move) continue;
    const shift = move.to.start - move.from.start;
    followed.push({
      id: annotation.id,
      range: { start: range.start + shift, end: range.end + shift },
    });
  }
  return followed;
}

function holds(
  { from, to }: Move,
  type: Annotation["type"],
  range: { start: number; end: number },
): boolean {
  if (to.end - to.start !== from.end - from.start) return false;
  if (range.end === range.start) {
    return (
      type === "addition" && from.start < range.start && range.end < from.end
    );
  }
  return from.start <= range.start && range.end <= from.end;
}
