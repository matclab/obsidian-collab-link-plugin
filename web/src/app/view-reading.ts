import { StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { anchorHeadings } from "../editor/anchor-menu.js";
import { anchorFollowers, jumpWatchers } from "../editor/link-click.js";
import { pastedLinks } from "../editor/pasted-link.js";
import { t } from "../i18n/index.js";
import type { DocumentKeyring } from "../keyring/hooks.js";
import type { Jumps } from "../navigation/jumps.js";
import { followEditor } from "../outline/follow-editor.js";
import { OutlineIndex } from "../outline/outline-index.js";
import type { OutlineHeading } from "../outline/outline.js";
import type { HeadingTarget } from "../outline/resolve.js";
import {
  type OutlineColumn,
  createOutlineColumn,
} from "../ui/outline/outline-column.js";
import {
  type ReadingSurfaces,
  goToAnchor,
  goToPlace,
  goToPosition,
  placeOf,
  revealHeading,
} from "../ui/outline/outline-navigation.js";
import { coverMargins, readingTop } from "../ui/reading/reading-top.js";
import { stickUnder } from "../ui/reading/stick-under.js";
import type { ViewWidths } from "../ui/view-width.js";
import type { ViewFrame } from "./document-view.js";
import type { WiredClient } from "./wire-client.js";

/** How a view is read, once its editor is wired: the outline,
 * the host's or a column of the view's; `[t](#x)` leading to a heading
 *; a full link pasted made keyless; the jumps kept, to go back
 * (ADR-0069). */
export function wireReading(
  client: Pick<WiredClient, "editor" | "views">,
  options: {
    frame: Pick<ViewFrame, "topbar" | "outline" | "workspace">;
    widths: Pick<ViewWidths, "narrow" | "wide">;
    /** Who shows the outline: the view's own column, or the host's. */
    outline: "page" | "host" | undefined;
    preferences: Storage | undefined;
    apiBase: string;
    keyring: DocumentKeyring | undefined;
    showNotice(text: string, action?: { label: string; run: () => void }): void;
    /** The view's jumps: from now on, where they leave is kept. */
    jumps: Jumps;
    stops: (() => void)[];
  },
): {
  reveal(target: HeadingTarget): boolean;
  anchor(id: string): boolean;
  /** Brings a position into view, the caret where it is: a jump. */
  reach(at: number): void;
  /** The document's headings now, offered in an annotation's field. */
  headings(): readonly OutlineHeading[];
  column?: OutlineColumn;
} {
  const { frame, widths, keyring, showNotice } = options;
  const keyringFailed = (error: unknown) => console.warn("keyring", error);
  const outline = new OutlineIndex(client.editor.view.state.doc);
  followEditor(client.editor.view, outline);
  const { jumps } = options;
  // What covers the text's top as it scrolls (ADR-0075, OD1, OD6).
  const covers = { header: frame.topbar, head: client.views.head };
  options.stops.push(stickUnder(client.views.head, frame.topbar));
  const surfaces: ReadingSurfaces = {
    view: client.editor.view,
    previewRoot: client.views.preview.root,
    ownColumn: () => client.views.sideBySide(),
    readingTop: () => readingTop(covers),
    headerBottom: () =>
      Math.max(0, frame.topbar.getBoundingClientRect().bottom),
    leaving: () => jumps.leaving(),
  };
  jumps.attach({
    here: () => placeOf(surfaces),
    show: (place) => goToPlace(surfaces, place),
  });
  client.views.preview.onJump(() => jumps.leaving());
  const reveal = (target: HeadingTarget) =>
    revealHeading(outline, surfaces, target);
  // `[t](#x)`, in the preview or the editor: a heading.
  const anchor = (id: string) => goToAnchor(outline, surfaces, id);
  const toAnchor = (id: string) => void anchor(id);
  client.views.preview.onAnchor(toAnchor);
  client.editor.view.dispatch({
    effects: [
      StateEffect.appendConfig.of(anchorFollowers.of(toAnchor)),
      // A footnote's way there and back: a jump.
      StateEffect.appendConfig.of(jumpWatchers.of(() => jumps.leaving())),
      // What is kept follows every change of the text (JH3).
      StateEffect.appendConfig.of(
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            jumps.map((pos) => update.changes.mapPos(pos));
          }
        }),
      ),
      // The caret it follows kept out from under them (OD6).
      StateEffect.appendConfig.of(
        coverMargins(covers, () => client.views.sideBySide()),
      ),
      // Its headings, offered after `](#` and `[[#`.
      StateEffect.appendConfig.of(anchorHeadings.of(() => outline.current())),
      // A full link pasted: its keyless address.
      pastedLinks({
        origin: new URL(options.apiBase).origin,
        titleOf: (id) => keyring?.titleOf(id),
        converted: (link, keep) => {
          void keyring?.given(link).catch(keyringFailed);
          // Kept only where there is a list: else, said.
          void (keyring?.available() ?? Promise.resolve(false))
            .catch(() => false)
            .then((kept) =>
              showNotice(
                kept ? t().pastedLinkConverted : t().pastedLinkNotKept,
                {
                  label: t().keepFullLink,
                  run: () => {
                    if (!keep()) showNotice(t().pastedLinkGone);
                  },
                },
              ),
            );
        },
      }),
    ],
  });
  const reach = (at: number) => goToPosition(surfaces, at);
  const headings = () => outline.current();
  if (options.outline === "host") return { reveal, anchor, reach, headings };
  const column = createOutlineColumn(frame.outline, {
    index: outline,
    surfaces,
    views: client.views,
    workspace: frame.workspace,
    narrow: widths.narrow,
    wide: widths.wide,
    preferences: options.preferences,
  });
  options.stops.push(() => column.destroy());
  return { reveal, anchor, reach, headings, column };
}
