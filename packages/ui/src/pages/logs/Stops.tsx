// The times the PC turned off without shutting down, on the card over the log on the Events page: how many and how it
// stands since. Its button says what to check, in order, and lets the person say which ones they can explain
// (components/FindingDetail.tsx), as Home's finding does.

import { stopsMatter } from "@rig/core";
import { openDetail } from "../../components/DetailSheet";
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

export function StopsRow({ stops: { view, id }, main }: { stops: NonNullable<ReturnType<typeof useStopsSummary>>; /** The page's filled button. */ main: boolean }) {
  return (
    <OpenRow title={view.title} line={view.since.line} look={!view.since.fixed}
      action={<button type="button" className={main ? "btn primary sm" : "btn sm"} aria-haspopup="dialog" onClick={() => openDetail(FINDING, id)}>{view.since.fixed ? "See what they were" : "See what to do"}</button>} />
  );
}
