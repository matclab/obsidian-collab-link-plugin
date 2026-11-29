import type { LoroDoc } from "loro-crdt";
import {
  type FollowedAnnotation,
  followMoves,
  listAnnotations,
  reanchorAnnotations,
  resolveAnnotation,
} from "../../lib/src/index.js";
import type { MoveEvent, TextSpan } from "../editor/moves.js";

/** What the editor's `onMove` does for an editor (ADR-0068 DP1 to DP5): the
 * open annotations entirely in the moved text read on the text before the
 * move, then re-anchored onto the same characters at their new place, in
 * one commit, right after the text's own. A cut: the annotations entirely
 * in the cut text remembered, with their ranges then; the paste of the
 * same text that follows re-anchors those still open and still detached
 * (their text not given back meanwhile, by an undo). A move with nothing
 * in it costs one resolution of the ranges, and writes nothing. */
export function followMovedText(
  contentDoc: LoroDoc,
  annotationsDoc: LoroDoc,
): (event: MoveEvent) => (() => void) | undefined {
  let lastCut: { range: TextSpan; inside: FollowedAnnotation[] } | undefined;
  const openNow = () =>
    listAnnotations(contentDoc, annotationsDoc, { closedRanges: false });
  return (event) => {
    if (event.kind === "cut") {
      const range = event.range;
      const listed = openNow();
      const ids = new Set(
        followMoves(listed, [{ from: range, to: range }]).map((f) => f.id),
      );
      lastCut = { range, inside: listed.filter((a) => ids.has(a.id)) };
      return undefined;
    }
    if (event.kind === "pasted") {
      const cut = lastCut;
      lastCut = undefined;
      if (!cut || cut.inside.length === 0) return undefined;
      return () => {
        const still = cut.inside.filter((then) => {
          const now = resolveAnnotation(contentDoc, annotationsDoc, then.id);
          const range = now?.range;
          return (
            now?.status === "open" &&
            range != null &&
            (now.type === "addition" || range.end === range.start)
          );
        });
        const followed = followMoves(still, [
          { from: event.cut, to: event.to },
        ]);
        if (followed.length > 0) {
          reanchorAnnotations(contentDoc, annotationsDoc, followed);
        }
      };
    }
    const followed = followMoves(openNow(), event.moves);
    if (followed.length === 0) return undefined;
    return () => reanchorAnnotations(contentDoc, annotationsDoc, followed);
  };
}
