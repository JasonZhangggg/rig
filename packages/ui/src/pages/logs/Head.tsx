import type { ReactNode } from "react";
import type { Route } from "@rig/core";
import { useActions, useUI } from "../../state";
import { RecordMenu } from "./Recorder";

/** The views of the Logs page, each its own address so a link opens the right one. The older "#history" opens Readings. */
export const logViews: [Route, string][] = [["logs", "Readings"], ["running", "Right now"], ["events", "Events"], ["recorded", "Recordings"], ["games", "Games"]];
const viewOf = (r: Route): Route => (r === "history" ? "logs" : r);
export const isLogView = (r: Route) => logViews.some(([v]) => v === viewOf(r));

/** Recordings started from Logs say so; the state before it says whether it's running. */
const REASON = "Started from Logs.";

/**
 * The Logs page head, shared by its views, so it stays put as you switch: the title and a row to switch views, with
 * Record at its end in every view. On a phone the views take the row first, with Record a small dot and chevron after
 * them, and the head under them holds only a view's own tools, like Games'.
 */
export function LogsHead({ right }: { right?: ReactNode }) {
  const ui = useUI();
  const { set } = useActions();
  return (
    <div className="lg-head">
      <div className="page-head">
        <div><h1>Logs</h1></div>
        <span className="lg-head-acts">
          {right}
          <button type="button" className="btn sm ghost lg-share" onClick={() => set({ shareReport: true })}>Share a report…</button>
        </span>
      </div>
      <div className="lg-views-row">
        <nav className="lg-views" aria-label="Logs">
          {logViews.map(([r, label]) => <a key={r} href={`#${r}`} aria-current={viewOf(ui.route) === r ? "page" : undefined}>{label}</a>)}
        </nav>
        <RecordMenu reason={REASON} />
      </div>
    </div>
  );
}
