// The plugin loaded in a fake Obsidian, its documents on a fake server, and
// what its tests ask of it: shared by `main.test.ts` and the scenarios
// that run in a file of their own (each file its own worker: nothing of
// another test runs into theirs). Tests only: named as the community
// directory's scanner names a test (`*.tests.*`), which vitest doesn't run.
import { EditorView } from "@codemirror/view";
import {
  createDocument,
  documentLinks,
  openLink,
} from "../../../web/lib/src/index.js";
import { ActivityCount } from "../../../web/lib/src/transport/test-support/activity-count.js";
import { eventually } from "../../../web/lib/src/transport/test-support/eventually.js";
import { FakeServer } from "../../../web/lib/src/transport/test-support/fake-server.js";
import { openDocument } from "../../../web/src/embed.js";
import { DocumentLeafView } from "../leaf-view.js";
import CollabLink from "../main.js";
import { readHeader } from "../note-header.js";
import { FakeApp, type TFile, type WorkspaceLeaf } from "./obsidian.js";

/** Unloaded after each test: each wraps `setViewState` (decision 15). */
export const loadedPlugins: CollabLink[] = [];

export const ORIGIN = "https://collab.test";

export async function newLinks(id: string) {
  const created = await createDocument(ORIGIN, async () =>
    Response.json({ document_id: id }),
  );
  return documentLinks(
    `${ORIGIN}/`,
    id,
    created.keyMaterial,
    created.editSecret,
  );
}

export type Opened = Awaited<ReturnType<typeof openDocument>>;

/** The plugin, loaded in a fake Obsidian, its documents on a fake server;
 * a name already chosen (no dialog). */
export async function loaded({
  named = true,
  app = new FakeApp(),
  server = new FakeServer(),
  data = undefined as unknown,
  before = (_plugin: CollabLink) => {},
} = {}) {
  const plugin = new CollabLink(app as never, { id: "collab-link" } as never);
  // What runs out of the test's hands, counted (AGENTS.md §1.6): the
  // plugin's timers and its documents' connections; its requests apart,
  // « Mes documents » keeping far timers (a token's end) a test can't wait
  // for.
  const activity = new ActivityCount();
  const requests = new ActivityCount();
  plugin.setTimer = activity.timers(plugin.setTimer);
  (plugin as unknown as { data: unknown }).data =
    data ??
    (named ? { preferences: { "obsidian-collab:pseudonym": "alice" } } : null);
  const opened: {
    options: Parameters<typeof openDocument>[0];
    document: Opened;
  }[] = [];
  plugin.openDocument = async (options) => {
    const document = await openDocument({
      ...options,
      socketFactory: () => server.connect(),
      activity,
    });
    opened.push({ options, document });
    return document;
  };
  plugin.exportDelayMs = 10;
  // The server's creation, and the brief connection of a share.
  const created: string[] = [];
  plugin.request = async (param) => {
    // The server's configuration, read for its push key (ADR-0060 §5):
    // none here, and not a creation.
    if (param.url.endsWith("/config.json")) {
      return { status: 404, headers: {}, text: "", json: null } as never;
    }
    created.push(JSON.stringify(param));
    const id = `shared-${created.length}`;
    return {
      status: 200,
      headers: {},
      text: JSON.stringify({ document_id: id }),
      json: { document_id: id },
      arrayBuffer: new ArrayBuffer(0),
    } as never;
  };
  plugin.connect = (url) =>
    openLink(url, { socketFactory: () => server.connect() });
  before(plugin);
  plugin.request = requests.counted(plugin.request);
  await plugin.onload();
  loadedPlugins.push(plugin);
  const command = (id: string) => {
    const found = (
      plugin as unknown as {
        commands: {
          id: string;
          name: string;
          callback?: () => void;
          checkCallback?: (checking: boolean) => boolean | undefined;
        }[];
      }
    ).commands.find((c) => c.id === id);
    if (!found) throw new Error(`no command ${id}`);
    return found;
  };
  /** Runs "Open a link" with `text` pasted, and waits for its note's view
   * to show the document, unless that waits for the user. */
  const paste = async (text: string, { shown = true } = {}) => {
    command("open-link").callback?.();
    const modal = document.querySelector<HTMLElement>(".modal");
    const input = modal?.querySelector<HTMLInputElement>("input");
    if (!input) throw new Error("no field for the link");
    input.value = text;
    modal?.querySelector<HTMLButtonElement>("button")?.click();
    await plugin.settled();
    if (shown) await Promise.all(views(app).map((view) => view.ready()));
  };
  /** Runs "Share this note" on the active note, and answers its dialog. */
  const share = async (answer: "confirm" | "cancel" = "confirm") => {
    command("share-note").checkCallback?.(false);
    const modal = document.querySelector<HTMLElement>(".modal");
    if (!modal) return undefined;
    const text = modal.textContent ?? "";
    modal
      .querySelector<HTMLButtonElement>(
        answer === "confirm" ? "button.mod-cta" : "button:not(.mod-cta)",
      )
      ?.click();
    await plugin.settled();
    await Promise.all(views(app).map((view) => view.ready()));
    return text;
  };
  /** Resolves once nothing runs: no timer of the plugin's pending, no
   * request, no task it was asked, nothing of its documents'
   * connections. */
  const rest = async () => {
    do {
      await activity.settled();
      await requests.settled();
      await plugin.settled();
    } while (activity.inProgress > 0 || requests.inProgress > 0);
  };
  /** Resolves once no request of the plugin's runs. */
  const answered = () => requests.settled();
  return {
    app,
    server,
    plugin,
    opened,
    command,
    paste,
    share,
    created,
    rest,
    answered,
  };
}

export const views = (app: FakeApp) =>
  app.workspace.leaves
    .map((leaf: WorkspaceLeaf): unknown => leaf.view)
    .filter(
      (view): view is DocumentLeafView => view instanceof DocumentLeafView,
    );

/** The linked notes of the vault, by path, with their header. */
export const notes = (app: FakeApp) =>
  app.vault.getMarkdownFiles().map((file: TFile) => ({
    path: file.path,
    ...readHeader(app.vault.text(file.path) ?? ""),
  }));

export function typeIn(view: DocumentLeafView | undefined, text: string) {
  const element = view?.containerEl.querySelector<HTMLElement>(".cm-editor");
  const editor = element && EditorView.findFromDOM(element);
  if (!editor) throw new Error("no editor");
  editor.dispatch({
    changes: { from: editor.state.doc.length, insert: text },
  });
}

/** Whether the server acked all that `document` wrote, its text and its
 * annotations (O-41). A view's close cancels what it hasn't sent yet,
 * which only a device's store keeps (none in these tests): a test that
 * closes a view and opens its document again first waits for this, not
 * only for the note's export — on a busy machine, the encryption late,
 * the next opening read an empty history, or none of the peers' table. */
export const allAcked = ({ connection, contentDoc, annotationsDoc }: Opened) =>
  (
    [
      ["content", contentDoc],
      ["annotations", annotationsDoc],
    ] as const
  ).every(
    ([channel, doc]) =>
      connection.acknowledged(channel, doc.peerIdStr) >=
      (doc.oplogVersion().get(doc.peerIdStr) ?? 0),
  );

/** Two linked notes, "one" and "two", their views closed; the opening of
 * a document held until `go(id)`. */
export async function twoNotes() {
  const s = await loaded();
  await s.paste((await newLinks("doc1")).edit);
  typeIn(views(s.app)[0], "one");
  await s.paste((await newLinks("doc2")).edit);
  typeIn(views(s.app)[1], "two");
  const path = (id: string) =>
    notes(s.app).find(({ header }) => header?.document === id)?.path ?? "";
  // Exported, and on the server (`allAcked`).
  await eventually(
    () =>
      path("doc1") !== "" &&
      notes(s.app).every(
        ({ header, content }) =>
          content === (header?.document === "doc1" ? "one" : "two"),
      ) &&
      s.opened.every(({ document }) => allAcked(document)),
  );
  for (const view of views(s.app)) await view.leaf.detach();
  // Nothing of the views closed still running when a test begins.
  await s.rest();
  const held = new Map<string, () => void>();
  const live = new Map<string, number>();
  const open = s.plugin.openDocument;
  s.plugin.openDocument = async (options) => {
    if (held.has(options.documentId)) {
      await new Promise<void>((go) => held.set(options.documentId, go));
    }
    const document = await open(options);
    // Open until closed: a view's connection, its lock.
    const { documentId } = options;
    live.set(documentId, (live.get(documentId) ?? 0) + 1);
    const close = document.close;
    document.close = () => {
      live.set(documentId, (live.get(documentId) ?? 0) - 1);
      return close();
    };
    return document;
  };
  const hold = (id: string) => held.set(id, () => {});
  // Waited for by the next view of the document: its claim resolves
  // once this opening has ended.
  const go = (id: string) => {
    held.get(id)?.();
    held.delete(id);
  };
  const show = async (leaf: WorkspaceLeaf, id: string) => {
    await leaf.setViewState({
      type: "markdown",
      state: { file: path(id) },
    });
    return leaf.view as unknown as DocumentLeafView;
  };
  const exported = () =>
    notes(s.app)
      .map(({ header, content }) => [header?.document, content])
      .sort();
  // Its history may arrive after it opens (no local record here).
  const shows = (view: View | null | undefined, text: string) =>
    view?.containerEl.querySelector(".cm-content")?.textContent === text;
  const opened = (id: string) => live.get(id) ?? 0;
  return { ...s, hold, go, show, exported, shows, opened, path };
}

export type View = { containerEl: HTMLElement };
