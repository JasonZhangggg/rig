import type { OutsideKind, PreviewReply, Proposal, Step, StepOutcome } from "@rig/core";
import { ChatCard, ChatTrack } from "./ChatStep";
import { FixCard } from "./FixCard";
import { waitingOn } from "./order";
import { Settle } from "./Settle";

/** `read` has the helper read the current settings and check the step; the card shows its preview. `forceUndo` puts it back even though something else changed it since. */
export type CommandAct = "read" | "apply" | "undo" | "forceUndo";

export interface ChangeCardsProps {
  proposal: Proposal;
  /** The helper's preview of each step, by the step's place in `proposal.steps`. Fix steps have none. */
  previews?: (PreviewReply | null | undefined)[];
  /** What happened to each command or native step once it was applied. */
  outcomes?: (StepOutcome | null | undefined)[];
  pcName: string;
  /** "PC" or "laptop", for the machine the cards change. */
  word?: string;
  /** False on the website, where changes can't be made. */
  canApply: boolean;
  tainted?: boolean;
  /** What kinds of outside text were read (Proposal.outside). */
  outside?: OutsideKind[];
  /** Opens the review sheet for the proposal's catalog fixes. */
  onReviewFixes: () => Promise<void> | void;
  onDecline: () => void;
  /** The review sheet for the proposal's fixes is open. */
  reviewing?: boolean;
  /** Undoes the applied fixes, the same as Undo on their change in Changes. */
  onUndoFixes?: () => Promise<void> | void;
  /** The one way a command or native step is read, applied or undone. */
  onCommandStep: (index: number, act: CommandAct) => Promise<void> | void;
  /** The person asked for steps to do a refused change themselves. */
  onSteps: (index: number) => void;
  /** Leaves out the step that's next, so the ones after it can run. */
  onSkip?: (index: number) => void;
  /** Undoes every command step the card made, newest first. */
  onUndoAll?: () => Promise<void> | void;
}

/** The card for one proposal: Rig's own fixes as rows, then its other steps on one card that goes through them in order. */
export function ChangeCards({ proposal: given, previews = [], outcomes = [], pcName, word, canApply, tainted, outside, reviewing, onReviewFixes, onDecline, onUndoFixes, onCommandStep, onSteps, onSkip, onUndoAll }: ChangeCardsProps) {
  const p: Proposal = { ...given, previews: given.steps.map((_, i) => previews[i] ?? null), outcomes: given.steps.map((_, i) => outcomes[i] ?? null) };
  const at = p.steps.flatMap((s, i) => (s.kind === "fix" ? [] : [i]));
  // A change applied and then undone goes back to waiting, keeping the id of the change it made.
  const fixCard = at.length < p.steps.length && <Settle><FixCard title={p.title} rows={p.rows} status={p.status} undone={p.status === "waiting" && !!p.changeId} reviewing={reviewing}
    onReview={onReviewFixes} onDecline={onDecline} onUndo={canApply && p.changeId ? onUndoFixes : undefined} /></Settle>;
  if (!at.length) return fixCard || null;
  const stepProps = (i: number) => {
    const w = waitingOn(p, i);
    return {
      step: p.steps[i] as Exclude<Step, { kind: "fix" }>, preview: p.previews![i], outcome: p.outcomes![i], pcName, word, canApply, tainted, outside, looks: p.looks, declined: p.status === "declined",
      // Rig's own fixes are on a card of their own, and go first.
      waitsFor: w && p.steps[w.index].kind === "fix" ? { label: "Rig's fixes above", failed: w.failed } : undefined,
      onRead: () => onCommandStep(i, "read"), onApply: () => onCommandStep(i, "apply"), onUndo: (force?: boolean) => onCommandStep(i, force ? "forceUndo" : "undo"), onDecline, onSteps: () => onSteps(i),
      onSkip: at.length > 1 && onSkip ? () => onSkip(i) : undefined,
    };
  };
  return (
    <div className="step-cards">
      {fixCard}
      <Settle>{at.length > 1 ? <ChatTrack proposal={p} at={at} stepProps={stepProps} canApply={canApply} onDecline={onDecline} onUndoAll={onUndoAll} /> : <ChatCard {...stepProps(at[0])} />}</Settle>
    </div>
  );
}
