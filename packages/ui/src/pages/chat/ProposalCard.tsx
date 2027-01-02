import { machineWord, type Proposal } from "@rig/core";
import { ChangeCards } from "../../components/change";
import { useActions, useAppSelector, useStillPC } from "../../state";

/** Back to the message box, for the next question, without moving the page. */
export const toComposer = () => document.getElementById("ask-chat")?.focus({ preventScroll: true });

/** A change Rig or Claude proposed, reviewed and approved here like any other. */
export function ProposalCard({ p }: { p: Proposal }) {
  const { client, ask, review, declineProposal, commandStep, skipStep, undoCard, toggleChange } = useActions();
  const pc = useStillPC();
  const fixes = p.steps.filter((s) => s.kind === "fix");
  const reviewing = useAppSelector((c) => c.ui.review?.proposalId === p.id);
  return (
    <ChangeCards proposal={p} previews={p.previews} outcomes={p.outcomes} tainted={p.tainted} outside={p.outside} pcName={pc.name} word={machineWord(pc.kind)} canApply={client.caps.applyChanges} reviewing={reviewing}
      onReviewFixes={() => review(fixes, { title: p.title, by: "rig", why: p.why, proposalId: p.id })}
      onDecline={() => { declineProposal(p.id); toComposer(); }}
      onUndoFixes={() => (p.changeId ? toggleChange(p.changeId) : undefined)}
      onCommandStep={(index, act) => commandStep(p.id, index, act)}
      onSkip={(index) => skipStep(p.id, index)}
      onUndoAll={() => undoCard(p.id)}
      onSteps={() => ask("Show me the steps to do this myself.")} />
  );
}
