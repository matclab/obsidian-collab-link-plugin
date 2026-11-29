// @vitest-environment jsdom
//
// The harness's own guarantee: `twoNotes` closes its views only once the
// server holds what they wrote. A view's close cancels what it hasn't
// sent yet (no device's store in these tests): on a busy machine, the
// encryption late, the next opening read an empty history, its view the
// welcome text of an empty document — the tab scenarios timed out, and
// Hegel's draws stopped replaying. Encryption slowed here as load slowed
// it there, so that this fails every time without `allAcked`.
import { afterEach, expect, test, vi } from "vitest";
import { loadedPlugins, twoNotes } from "./plugin-harness.tests.js";

vi.mock("../../../web/lib/src/crypto/aead.js", async (importOriginal) => {
  const real =
    await importOriginal<
      typeof import("../../../web/lib/src/crypto/aead.js")
    >();
  return {
    ...real,
    encrypt: async (...args: Parameters<typeof real.encrypt>) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return real.encrypt(...args);
    },
  };
});

afterEach(() => {
  for (const plugin of loadedPlugins.splice(0).reverse()) plugin.unload();
});

test("two notes, their views closed: the server holds each document's text and peers, the encryption slow", async () => {
  const s = await twoNotes();
  for (const id of ["doc1", "doc2"]) {
    expect(
      s.server
        .entries(id)
        .map(({ channel }) => channel)
        .sort(),
    ).toEqual(["annotations", "content"]);
  }
}, 20_000);
