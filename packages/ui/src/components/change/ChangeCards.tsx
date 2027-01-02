import type { PreviewReply, Proposal, StepOutcome } from "@rig/core";
import { FixCard } from "./FixCard";
import { waitingOn } from "./order";
import { Settle } from "./Settle";
import { StepCard } from "./StepCard";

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

/** The cards for one proposal: Rig's own fixes as rows, and each command or native step as its own card for its tier. Each card is keyed by its preview, so a fresh read starts it over. Steps run in order. */
export function ChangeCards({ proposal: p, previews = [], outcomes = [], pcName, word, canApply, tainted, reviewing, onReviewFixes, onDecline, onUndoFixes, onCommandStep, onSteps }: ChangeCardsProps) {
  const fixes = p.steps.filter((s) => s.kind === "fix").length;
  // A change applied and then undone goes back to waiting, keeping the id of the change it made.
  const fixCard = fixes > 0 && <FixCard title={p.title} rows={p.rows} status={p.status} undone={p.status === "waiting" && !!p.changeId} reviewing={reviewing}
    onReview={onReviewFixes} onDecline={onDecline} onUndo={canApply && p.changeId ? onUndoFixes : undefined} />;
  if (fixes === p.steps.length) return fixCard ? <Settle>{fixCard}</Settle> : null;
  const helped = p.steps.length - fixes;
  const places = p.steps.map((_, i) => (helped > 1 ? `${p.steps.slice(0, i + 1).filter((s) => s.kind !== "fix").length} of ${helped}` : undefined));
  const waits = (i: number) => {
    const w = waitingOn({ ...p, outcomes }, i);
    return w && { label: p.steps[w.index].kind === "fix" ? "Rig's fixes above" : places[w.index] ?? "the step before", failed: w.failed };
  };
  const nonce = (i: number) => { const v = previews[i]; return v?.outcome === "ready" ? v.nonce : v ? "refused" : "none"; };
  return (
    <div className="step-cards">
      {fixCard && <Settle>{fixCard}</Settle>}
      {/* The card's place stays put across a fresh read, so it eases to the new card's height. */}
      {p.steps.map((s, i) => s.kind !== "fix" && (
        <Settle key={i}><StepCard key={nonce(i)} step={s} preview={previews[i]} outcome={outcomes[i]} pcName={pcName} word={word} canApply={canApply} tainted={tainted} looks={p.looks}
          declined={p.status === "declined"} place={places[i]} waitsFor={waits(i) ?? undefined}
          onRead={() => onCommandStep(i, "read")} onApply={() => onCommandStep(i, "apply")} onUndo={(force) => onCommandStep(i, force ? "forceUndo" : "undo")} onDecline={onDecline} onSteps={() => onSteps(i)} /></Settle>
      ))}
    </div>
  );
}
