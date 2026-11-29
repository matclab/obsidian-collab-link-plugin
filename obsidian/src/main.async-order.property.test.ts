// @vitest-environment jsdom
//
// A linked note's tab shows another note while its document still opens
// (docs/phase-14-plugin-obsidian.md, analysis 14c; AGENTS.md §1.6): under
// every order of the tabs' gestures, of the openings' ends, of the crypto
// and of the timers, one opening per document, its own note's, each note
// its own document's. In a file of its own: in `main.test.ts`, what the
// tests before it left running (a timer, a connection of a plugin
// unloaded) ran into its gate and its timers, and Hegel's draws stopped
// replaying.
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ActivityCount } from "../../web/lib/src/transport/test-support/activity-count.js";
import { cryptoGate } from "../../web/lib/src/transport/test-support/crypto-gate.js";
import type { DocumentLeafView } from "./leaf-view.js";
import type { LiveViews } from "./live-views.js";
import {
  type WorkspaceLeaf,
  notices,
  setFakeLanguage,
} from "./test-support/obsidian.js";
import {
  loadedPlugins,
  twoNotes,
} from "./test-support/plugin-harness.tests.js";

// The end of each encryption and decryption, a choice of the scenario
// that asks for it (`cryptoGate.start`); transparent for the others.
vi.mock("../../web/lib/src/crypto/aead.js", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../../web/lib/src/crypto/aead.js")>();
  const { cryptoGate } = await import(
    "../../web/lib/src/transport/test-support/crypto-gate.js"
  );
  return {
    ...real,
    encrypt: cryptoGate.wrap("encrypt", real.encrypt),
    decrypt: cryptoGate.wrap("decrypt", real.decrypt),
  };
});

/** One turn of the event loop's tasks. */
const flushTasks = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  document.body.innerHTML = "";
  notices.length = 0;
  setFakeLanguage("en");
});
afterEach(() => {
  for (const plugin of loadedPlugins.splice(0).reverse()) plugin.unload();
  vi.restoreAllMocks();
});

describe("a linked note's tab shows another note while its document still opens", () => {
  // Every source of order a choice of the test (AGENTS.md §1.6): each
  // case its own plugin and server, so that a case replays alone; the
  // end of each encryption and decryption held until the test lets it
  // through (`cryptoGate`), as each opening is; a tab's close not
  // waited for. Before, the cases shared one plugin and nothing held the
  // crypto: once in about 1 500 cases, a view of doc2 stayed empty, and
  // the case Hegel kept didn't fail alone.
  test("whatever the order of the tabs' gestures, of the openings' ends and of the crypto: one opening per document, its own note's, each note its own document's", async () => {
    const DOCS = ["doc1", "doc2"] as const;
    const TEXT = { doc1: "one", doc2: "two" };
    await hegel.testAsync(
      async (tc) => {
        const s = await twoNotes();
        // Each opening held back until the scenario lets it through.
        const inner = s.plugin.openDocument;
        const holding = new Set<string>();
        const waiting = new Map<string, (() => void)[]>();
        const problems: string[] = [];
        s.plugin.openDocument = async (options) => {
          const id = options.documentId;
          if (holding.has(id)) {
            await new Promise<void>((go) =>
              waiting.set(id, [...(waiting.get(id) ?? []), go]),
            );
          }
          const document = await inner(options);
          // At every moment, not only at rest.
          if (s.opened(id) > 1) problems.push(`${id} opened twice`);
          return document;
        };
        const release = (id: string) => {
          holding.delete(id);
          for (const go of waiting.get(id)?.splice(0) ?? []) go();
        };
        const holders = (
          s.plugin as unknown as { views: LiveViews<DocumentLeafView> }
        ).views;
        const seen = new Set<DocumentLeafView>();
        const closing: Promise<void>[] = [];
        const leaves: (WorkspaceLeaf | undefined)[] = [undefined, undefined];
        /** WebCrypto's calls, counted: those the gate doesn't hold
         * (a key imported, a digest) end on their own. */
        const subtle = new ActivityCount();
        const restoreSubtle = subtle.countCrypto();
        /** Until nothing runs that the test doesn't time: no WebCrypto
         * call running, and nothing moving — IndexedDB answers in
         * tasks of its own, a few turns each. */
        const settle = async () => {
          let last = "";
          for (let stable = 0; stable < 3; ) {
            await flushTasks();
            const now = `${cryptoGate.running}|${cryptoGate.held.length}|${vi.getTimerCount()}|${subtle.inProgress}|${[...waiting.values()].flat().length}`;
            const still = cryptoGate.running === 0 && subtle.inProgress === 0;
            if (still && now === last) stable++;
            else stable = 0;
            last = now;
          }
        };
        /** `work` done, what the test holds let through in order
         * meanwhile: the crypto first, then the next timer. */
        const until = async <T>(work: Promise<T>): Promise<T> => {
          let outcome: { value: T } | { error: unknown } | undefined;
          work.then(
            (value) => {
              outcome = { value };
            },
            (error: unknown) => {
              outcome = { error };
            },
          );
          for (let i = 0; i < 10_000; i++) {
            await settle();
            if (outcome) {
              if ("error" in outcome) throw outcome.error;
              return outcome.value;
            }
            const held = cryptoGate.held[0];
            if (held) cryptoGate.release(held);
            else if (vi.getTimerCount() > 0) vi.advanceTimersToNextTimer();
            else throw new Error("waits for nothing the test holds");
          }
          throw new Error("never done");
        };
        /** Until `condition` holds, as `until` lets things through. */
        const reached = (condition: () => boolean) =>
          until(
            new Promise<void>((resolve) => {
              const check = () => {
                if (condition()) resolve();
                else setImmediate(check);
              };
              check();
            }),
          );
        const idle = () => {
          for (const id of DOCS) release(id);
          return until(
            Promise.all([
              ...closing,
              ...[...seen].map((view) => view.idle()),
            ]).then(() => {}),
          );
        };
        cryptoGate.start();
        // Every timer the test's: `setImmediate` stays real, IndexedDB's.
        vi.useFakeTimers({
          toFake: [
            "setTimeout",
            "clearTimeout",
            "setInterval",
            "clearInterval",
          ],
        });
        try {
          // Rounds on the same plugin, each ended with its tabs closed:
          // a document opened, closed and opened again.
          const rounds = tc.draw(gs.integers({ minValue: 1, maxValue: 3 }));
          for (let round = 0; round < rounds; round++) {
            if (round > 0) {
              for (const [at, leaf] of leaves.entries()) {
                if (leaf) closing.push(leaf.detach());
                leaves[at] = undefined;
              }
              await idle();
            }
            const steps = tc.draw(gs.integers({ minValue: 1, maxValue: 8 }));
            for (let i = 0; i < steps; i++) {
              const moves = ["show", "hold", "release", "close"];
              if (cryptoGate.held.length > 0) moves.push("crypto", "crypto");
              if (vi.getTimerCount() > 0) moves.push("timer");
              const move = tc.draw(gs.sampledFrom(moves));
              if (move === "show") {
                const at = tc.draw(gs.integers({ minValue: 0, maxValue: 1 }));
                const id = tc.draw(gs.sampledFrom(DOCS));
                const leaf = leaves[at] ?? s.app.workspace.getLeaf("tab");
                leaves[at] = leaf;
                seen.add(await until(s.show(leaf, id)));
              } else if (move === "hold") {
                holding.add(tc.draw(gs.sampledFrom(DOCS)));
              } else if (move === "release") {
                release(tc.draw(gs.sampledFrom(DOCS)));
              } else if (move === "timer") {
                vi.advanceTimersToNextTimer();
              } else if (move === "crypto") {
                const held =
                  cryptoGate.held[
                    tc.draw(
                      gs.integers({
                        minValue: 0,
                        maxValue: cryptoGate.held.length - 1,
                      }),
                    )
                  ];
                if (held) cryptoGate.release(held);
              } else {
                const at = tc.draw(gs.integers({ minValue: 0, maxValue: 1 }));
                const leaf = leaves[at];
                leaves[at] = undefined;
                if (leaf) closing.push(leaf.detach());
              }
              await settle();
            }
            await idle();
            expect(problems).toEqual([]);
            for (const id of DOCS) {
              const holder = holders.live(id);
              if (!holder) {
                expect(s.opened(id)).toBe(0);
                continue;
              }
              // Held by a tab that shows its note: never one that moved on.
              expect(
                leaves.some((leaf) => (leaf?.view as unknown) === holder),
              ).toBe(true);
              expect(holder.file?.path).toBe(s.path(id));
              expect(s.opened(id)).toBe(1);
              await reached(() => s.shows(holder, TEXT[id]));
            }
            await reached(
              () =>
                JSON.stringify(s.exported()) ===
                JSON.stringify([
                  ["doc1", "one"],
                  ["doc2", "two"],
                ]),
            );
          }
        } finally {
          for (const leaf of leaves) if (leaf) closing.push(leaf.detach());
          await idle().catch(() => {});
          vi.useRealTimers();
          cryptoGate.stop();
          restoreSubtle();
          s.plugin.unload();
          loadedPlugins.splice(loadedPlugins.indexOf(s.plugin), 1);
        }
      },
      { testCases: 400 },
    );
  }, 600_000);
});
