import { machineWord, type Proposal } from "@rig/core";
import { ChangeCards } from "../../components/change";
import { useActions, useStillPC } from "../../state";

/** A change Rig or Claude proposed, reviewed and approved here like any other. */
export function ProposalCard({ p }: { p: Proposal }) {
  const { client, ask, review, declineProposal, commandStep } = useActions();
  const pc = useStillPC();
  return (
    <ChangeCards proposal={p} previews={p.previews} outcomes={p.outcomes} tainted={p.tainted} pcName={pc.name} word={machineWord(pc.kind)} canApply={client.caps.applyChanges}
      onReviewFixes={() => review(p.steps.filter((s) => s.kind === "fix"), { title: p.title, by: "rig", why: p.why, proposalId: p.id })}
      onDecline={() => declineProposal(p.id)}
      onCommandStep={(index, act) => commandStep(p.id, index, act)}
      onSteps={() => ask("Show me the steps to do this myself.")} />
  );
}
