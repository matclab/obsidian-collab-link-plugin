/** By priority, or in the text's order (ADR-0074 PT11): a preference of
 * this device, kept only when off. */
import type { TiersSwitch } from "../../view-model/awaiting-tiers-index.js";

export const AWAITING_TIERS_KEY = "obsidian-collab:awaiting-tiers";

export class StoredTiersSwitch implements TiersSwitch {
  on: boolean;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: Storage | undefined) {
    let kept: string | null | undefined;
    try {
      kept = storage?.getItem(AWAITING_TIERS_KEY);
    } catch {
      // Unreadable: on.
    }
    this.on = kept !== "off";
  }

  set(on: boolean): void {
    if (this.on === on) return;
    this.on = on;
    try {
      if (on) this.storage?.removeItem(AWAITING_TIERS_KEY);
      else this.storage?.setItem(AWAITING_TIERS_KEY, "off");
    } catch {
      // Not kept: for this view only.
    }
    for (const listener of [...this.listeners]) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
