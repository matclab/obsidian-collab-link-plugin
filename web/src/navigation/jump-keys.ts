// The keys that go back and forward (ADR-0069, JH5): Alt+← and Alt+→,
// ⌃- and ⌃⇧- on a Mac, where ⌥← moves by a word and ⌘[ outdents.
// Heard on the view before what is inside it: CodeMirror's Alt+← (a
// syntactic move) is given up in the view.
import type { Jumps } from "./jumps.js";

/** The step `event` asks for, if any. */
export function jumpStep(event: KeyboardEvent, mac: boolean): -1 | 1 | 0 {
  if (event.isComposing) return 0;
  if (mac) {
    if (!event.ctrlKey || event.metaKey || event.altKey) return 0;
    if (event.code !== "Minus") return 0;
    return event.shiftKey ? 1 : -1;
  }
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return 0;
  }
  if (event.key === "ArrowLeft") return -1;
  if (event.key === "ArrowRight") return 1;
  return 0;
}

/** Listens on `target`, in the capture phase; returns how to stop. */
export function listenJumpKeys(
  target: EventTarget,
  jumps: Pick<Jumps, "back" | "forward">,
  mac: boolean,
): () => void {
  const onKey = (raw: Event) => {
    const step = jumpStep(raw as KeyboardEvent, mac);
    if (step === 0) return;
    raw.preventDefault();
    raw.stopPropagation();
    if (step < 0) jumps.back();
    else jumps.forward();
  };
  target.addEventListener("keydown", onKey, true);
  return () => target.removeEventListener("keydown", onKey, true);
}
