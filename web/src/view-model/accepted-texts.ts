import type { LoroDoc } from "loro-crdt";
import { changeText } from "../../lib/src/index.js";

/** Whether an accepted suggestion was accepted with another text than
 * the one it proposed (ADR-0068 DP8, O-46): the winning change's text
 * against the annotation's. Bytes alike — what the official client copies
 * or makes again of the same text — say nothing more; bytes that differ
 * are decoded once, on a copy of the history (`changeText`), the verdict
 * kept for those two changes of that annotation. */
export class AcceptedTexts {
  private readonly verdicts = new Map<
    string,
    { proposed: Uint8Array; accepted: Uint8Array; other: boolean }
  >();

  constructor(private readonly contentDoc: LoroDoc) {}

  otherThanProposed(
    annotation: { id: string; change?: Uint8Array },
    accepted: Uint8Array,
  ): boolean {
    const proposed = annotation.change;
    if (!proposed || sameBytes(proposed, accepted)) return false;
    const known = this.verdicts.get(annotation.id);
    if (
      known &&
      sameBytes(known.proposed, proposed) &&
      sameBytes(known.accepted, accepted)
    ) {
      return known.other;
    }
    const was = changeText(this.contentDoc, annotation.id, proposed);
    const is = changeText(this.contentDoc, annotation.id, accepted);
    const other = was !== undefined && is !== undefined && was !== is;
    this.verdicts.set(annotation.id, { proposed, accepted, other });
    return other;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
