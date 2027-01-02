// The times the PC turned off without shutting down, on the card over the log on Problems: how many and how it
// stands since. Its button says what to check, in order, and lets the person say which ones they can explain
// (components/FindingDetail.tsx), as Home's finding does.

import { stopsMatter } from "@rig/core";
import { openDetail } from "../../components/DetailSheet";
import { copy } from "../../components/Menu";
import { OpenRow } from "../../components/OpenRows";
import { useStops } from "../../components/FindingDetail";
import { useAppSelector } from "../../state";
import { FINDING } from "../shared";

/** What the card says about them, or null when there's nothing to say. */
export function useStopsSummary() {
  const { view } = useStops();
  const found = useAppSelector((c) => c.pc.issues?.find((i) => i.id.startsWith("shutdowns"))?.id, Object.is);
  return view && (view.since.fixed || found || stopsMatter(view, Date.now())) ? { view, id: found ?? "shutdowns" } : null;
}

export function StopsRow({ stops: { view, id } }: { stops: NonNullable<ReturnType<typeof useStopsSummary>> }) {
  const says = view.since.fixed ? "See what they were" : "See what to do", open = () => openDetail(FINDING, id);
  return <OpenRow title={view.title} line={view.since.line} look={!view.since.fixed} says={says} onOpen={open} menu={[view.title, () => [{ label: says, run: open }, "line", { label: "Copy", run: () => copy(`${view.title}\n${view.since.line}`) }]]} />;
}
