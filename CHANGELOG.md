# Changelog

Notable changes to Collab Link, the Obsidian plugin, as its users see them, including what changes in the view it shares with the web page. The whole project's changes: [CHANGELOG.md](https://gitlab.com/matclab/obsidian-collab-link/-/blob/v0.9.5/CHANGELOG.md).

Form: [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). Versions: [SemVer](https://semver.org/), the project's. Each release on GitHub takes its section as notes.

## [Unreleased]

## [0.9.5] - 2026-12-04

### Fixed

- Typing inside the active annotation, with « Who wrote » on, keeps a single frame around its passage instead of one per character typed.

## [0.9.4] - 2026-12-04

### Added

- The document menu's version line links to the source code's repository.
- A key's details offer « I recognize it » once its fingerprint is compared: a name whose keys are all yours or recognized no longer shows « n keys », in all your documents and on your devices sharing « My documents »; a new key brings the alert back.

### Changed

- A folded card in the margin keeps its header and date on one line: its verb is cut short. The « 2 keys » alert shows as the key and the number on a folded card and in replies.
- When the document's header no longer fits on one line, « Share », « Document » and the identity chip show their icon alone before it wraps.

### Fixed

- The outline shows a heading with inline code over a line break as the preview does.
- A key recognized on another device silences « n keys » as soon as « My documents » is read again, even offline.
- A heading reached from the outline or an in-document link comes just under the editor's bar, no longer lower with the end of the section before it in view; the outline marks that heading, not the one before, and no longer scrolls under the pointer at each click.
- After the computer slept past the end of the sign-in, « Identity not confirmed · Try again » (the chip and the home page's button) now opens the sign-in, rather than doing nothing until the page is reloaded.

## [0.9.3] - 2026-12-02

### Added

- A ‹ before the document's title leads back to the « My documents » tab.

### Fixed

- When the document's header lacks room, what doesn't fit goes to a second line instead of leaving the view, and the title no longer vanishes.
- In Obsidian, the « Open your list here » chip leaves an open document as soon as « My documents » opens your list, instead of at the document's next opening.

## [0.9.2] - 2026-12-01

### Added

- A suggestion that ticks or unticks a task box, made from the web page, says so on its card, with the task's text (ADR-0079).
- An image takes the size written in its text, as in Obsidian: `![text|300](…)` for its width, `|300x200` for both (ADR-0078).
- A folded card in the margin shows when its thread last changed: its date, or its latest reply's.

### Changed

- Task boxes are drawn as a thin frame with a tick, closer to the text than the browser's checkboxes.
- In the page's editor, Alt+Shift+Up and Down move a section; Ctrl/Cmd+Shift+Up and Down select again.

## [0.9.1] - 2026-11-29

### Added

- « To answer » walks by priority: annotations on your text, then replies in your threads, then the rest, with a count per tier. ▾ or a command switches back to the text's order; ▾ also picks the names you write under.

### Changed

- On a long document, the bar over the text and the Who wrote legend stay under the view's header as you scroll; the legend's × turns Who wrote off. In a narrow view with the page's editor, the formatting bar shows while you write, the header shrinks, and « Write here » brings them back where you read.
- « Nothing to add » holds on all your devices that share « My documents ».
- Another person's name no longer hides the text: it folds into a small flag of their color a few seconds after they act, and shows on hover.
- The editor shows character references such as `&amp;` as their character, as reading does.
- A note shared from a document is named after its first heading as reading shows it: `# Fish &amp; *Chips*` gives « Fish & Chips ». A note named the old way is renamed.

## [0.9.0] - 2026-11-27

### Added

- An annotation keeps the text it was made on. When that text changes, its card says so and shows the original. Annotations written before this version don't have it, and an older Collab Link shows the new ones as unsigned.
- An annotation follows its text when an editor moves it: drag and drop, « Move line up / down », a section moved, cut and paste within the note. Undoing the move brings it back.
- « Reattach… » on an annotation whose text was deleted: it finds where the text went, or where the same text is now, and reattaches the annotation there.
- A suggestion whose text moved is accepted where the text now is. A closed suggestion says when it was accepted on another text than the one proposed.
- Links to a section in annotations and replies (`[text](#heading)`, `[[#heading]]`), with the document's headings offered as you type.
- Back and forward: Alt+← and Alt+→ (⌃- and ⌃⇧- on a Mac) return to where you were after a link, the outline, ‹ › or F8. Two commands to bind to keys do the same.
- A click on someone's dot, beside the title, shows their cursor.
- Retract your own annotation or reply. The confirmation says it stays in the document's history.

### Changed

- The tooltips of the ‹ › arrows and the help's « Shortcuts » show F8 and Shift+F8.

### Fixed

- Annotating a passage that ends with an emoji works.
- In the margin, a card whose text was deleted comes last instead of out of reach.
- An acceptance no longer waits for ever for an editor's text that never reached the server.

## [0.8.5] - 2026-11-24

### Changed

- Its GitHub repository holds the plugin's source only: of the web page, what the plugin's build reads.

### Fixed

- The view's buttons (a card's head, its key, Reply, the filters and modes not chosen) no longer wear the frame Obsidian draws around its own.

## [0.8.4] - 2026-11-24

No change in the plugin itself: released with the project.

## [0.8.3] - 2026-11-24

### Added

- Licensed under Apache 2.0.
- This changelog; each GitHub release takes its section as notes.

## [0.8.2] - 2026-11-24

### Fixed

- Images: nothing is made nor sent once the view is closed.
- Annotations: a click on a widget makes its annotation active.

## [0.8.1] - 2026-11-22

### Changed

- The choice of view (Formatted, Source, Reading, Side by side) keeps one place: on a wide view, in the header right after the modes; it no longer moves from one view to another.

## [0.8.0] - 2026-11-22

### Added

- Alerts of what awaits your reply (a reply to your comment, a rejected suggestion), in the view and in *My documents*; the plugin reads the server's push key from its `/config.json`.
- A readable outline on a long document: its width set by a handle and kept, its branches folded one by one or by depth, its hierarchy marked.
- Callout types in the `/` menu, searched by family, inserted with a translated title.
- A first visit's banner, per role, and the first hints (markup, diagrams).
- Who wrote: a dotted underline per person.

### Changed

- The preview is called Reading; the views are one control, side by side an option of Source.
- The document menu is a named button, not three dots.

### Fixed

- A double or triple click selects the word or line under the pointer, also where the first press reveals the line's markup; a click on an annotation's mark makes it active at once.
- Footnotes: a reference link whose label is a link's definition stays a link.

## [0.7.0] - 2026-11-19

### Added

- Who wrote: each author's tint in the editor, a bar per block in Reading, a switch and its legend.

### Fixed

- Another's text comes in as they wrote it, never touched by a filter.

## Earlier versions

See the project's history.
