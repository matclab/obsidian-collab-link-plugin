import { Facet } from "@codemirror/state";

/** A proposal to tick or untick a task's box, as its box draws it
 * (ADR-0079 PC3): its annotation, which state it proposes, whether its
 * card is the active one. */
export interface TaskBoxProposal {
  id: string;
  tick: boolean;
  active: boolean;
}

/** The open proposal on the box whose marker (`[`) is at `marker`, if any:
 * given by the annotations' layer, read when drawing and at each click. */
export type TaskBoxProposals = (marker: number) => TaskBoxProposal | undefined;

const NONE: TaskBoxProposals = () => undefined;

export const taskBoxProposals = Facet.define<
  TaskBoxProposals,
  TaskBoxProposals
>({ combine: (values) => values[0] ?? NONE });

/** What a click on a box does beyond ticking it (ADR-0079 PC2, PC4): the
 * page's, by its role and mode; none, a box that can't be written is read
 * only. */
export interface TaskBoxActions {
  /** Whether a click suggests rather than writes: a reviewer, an editor
   * in Review. Read at the click. */
  suggesting(): boolean;
  /** Proposes the other state for the box whose marker is at `marker`. */
  propose(marker: number): void;
  /** Accepts a proposal (an editor who writes). */
  accept(id: string): void;
  /** Makes a proposal's card the active one. */
  activate(id: string): void;
}

export const taskBoxActions = Facet.define<
  TaskBoxActions,
  TaskBoxActions | undefined
>({ combine: (values) => values[0] });
