import { useSyncExternalStore, type ReactNode } from "react";
import type { Route } from "@rig/core";
import { useUI } from "../../state";
import { RecordMenu } from "./Recorder";

/** The views of the Logs page, each its own address so a link opens the right one. The older "#history" opens Readings. */
export const logViews: [Route, string][] = [["logs", "Readings"], ["events", "Events"], ["recorded", "Recordings"], ["games", "Games"]];
const viewOf = (r: Route): Route => (r === "history" ? "logs" : r);
export const isLogView = (r: Route) => logViews.some(([v]) => v === viewOf(r));

const PHONE = "(max-width: 760px)";
const onWidth = (changed: () => void) => {
  const m = typeof window === "undefined" ? undefined : window.matchMedia?.(PHONE);
  m?.addEventListener?.("change", changed);
  return () => m?.removeEventListener?.("change", changed);
};
/** A phone-width screen, kept current as the window is resized. */
const usePhone = () => useSyncExternalStore(onWidth, () => typeof window !== "undefined" && !!window.matchMedia?.(PHONE).matches, () => false);

const REASON = "A recording you started from Logs.";

/**
 * The Logs page head, shared by its views, so it stays put as you switch: the title and a row to switch views, with
 * Record at its end. On a phone the views take the whole row, first, so all four fit, and Record sits with the view's own
 * controls: in the head with Games' tools or as Recordings' filled button, else in the view's bar (ViewRecord).
 */
export function LogsHead({ right }: { right?: ReactNode }) {
  const ui = useUI();
  const phone = usePhone();
  const recorded = viewOf(ui.route) === "recorded";
  // Filled on Recordings, where starting one is the view's next step.
  const record = <RecordMenu reason={REASON} primary={recorded} />;
  return (
    <div className="lg-head">
      <div className="page-head">
        <div><h1>Logs</h1></div>
        {right}
        {phone && (recorded || right != null) && record}
      </div>
      <div className="lg-views-row">
        <nav className="lg-views" aria-label="Logs">
          {logViews.map(([r, label]) => <a key={r} href={`#${r}`} aria-current={viewOf(ui.route) === r ? "page" : undefined}>{label}</a>)}
        </nav>
        {!phone && record}
      </div>
    </div>
  );
}

/** Record in a view's own bar, on a phone. */
export function ViewRecord() {
  return usePhone() ? <RecordMenu reason={REASON} /> : null;
}
