import type { NameKey } from "../../../lib/src/index.js";
import {
  NO_RECOGNITION,
  type Recognition,
} from "../../view-model/recognized-keys.js";

/** The keys of a view's signed names (ADR-0051 §3, §4): mine, what each
 * signed among the annotations, the one brought forward. Set by the
 * wiring (`mine`), the annotations panel (`signed`) and a mark's details
 * (`chosen`); read by `SignatureMark` through the context its panel is
 * mounted with, by the panel and by the bar's `KeyNav`. */
export class SignerKeys {
  /** My keys' fingerprints, in hexadecimal (ADR-0050 §2). */
  mine = $state.raw<ReadonlySet<string>>(new Set());
  /** By a key's fingerprint, in hexadecimal: the annotations it signed,
   * itself or one of its replies, in the panel's order. */
  signed = $state.raw<ReadonlyMap<string, readonly string[]>>(new Map());
  /** The key whose annotations are brought forward, if any (§4). */
  chosen = $state.raw<NameKey | undefined>(undefined);
  /** The keys mine and recognized for a name, as the cards were drawn
   * with (ADR-0081 CR8); set by the panel. */
  recognition = $state.raw<Recognition>(NO_RECOGNITION);
  /** Recognizes `fingerprint` for `name`, or no longer (ADR-0081 CR7):
   * written into « Mes documents »; set by the wiring, used only while
   * `recognition.available`. */
  recognize?: (fingerprint: string, name: string, recognized: boolean) => void;
}

/** The key of the context `SignerKeys` is given under. */
export const SIGNER_KEYS = Symbol("signer-keys");
