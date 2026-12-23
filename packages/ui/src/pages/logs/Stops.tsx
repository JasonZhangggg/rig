// The times the PC turned off without shutting down, in a line above the log on the Events page: how many and how it
// stands since. Pressing it says what to check, in order, and lets the person say which ones they can explain
// (components/FindingDetail.tsx), as Home's finding does.

import { stopsMatter } from "@rig/core";
import { openDetail } from "../../components/DetailSheet";
import { useStops } from "../../components/FindingDetail";
import { useAppSelector } from "../../state";
import { FINDING } from "../shared";

export function StopsSummary() {
  const { view } = useStops();
  const found = useAppSelector((c) => c.pc.issues?.find((i) => i.id.startsWith("shutdowns"))?.id, Object.is);
  if (!view || !(view.since.fixed || found || stopsMatter(view, Date.now()))) return null;
  return (
    <section className={view.since.fixed ? "cz is-windows" : "cz"} aria-labelledby="st-h">
      <h2 id="st-h" className="cz-head"><span>Sudden shutdowns</span><b>{view.title} in 30 days</b></h2>
      <p className="st-since">{view.since.line}</p>
      <div className="cz-acts"><button type="button" className="btn sm st-go" aria-haspopup="dialog" onClick={() => openDetail(FINDING, found ?? "shutdowns")}>{view.since.fixed ? "See what they were" : "See what to do"}</button></div>
    </section>
  );
}
