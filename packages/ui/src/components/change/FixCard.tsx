import { useState } from "react";
import { askTitle, type DiffRow, type Proposal } from "@rig/core";

export interface FixCardProps {
  title: string;
  rows: DiffRow[];
  /** How many fixes the card makes. */
  count: number;
  status: Proposal["status"];
  onReview: () => Promise<void> | void;
  onDecline: () => void;
}

/**
 * Rig's own fixes, in one line: what they'd do and what they touch. Review opens the sheet with the current and new
 * values, read from the PC, so the table is shown once, where it's approved. Once applied the title says what was done.
 */
export function FixCard({ title, rows, count, status, onReview, onDecline }: FixCardProps) {
  const [reading, setReading] = useState(false);
  const names = rows.map((r) => r[0]);
  const what = names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return (
    <div className="proposal">
      <div className="proposal-head">
        <h3>{status === "applied" ? title : status === "declined" ? askTitle(title) : `${askTitle(title)}?`}</h3>
        {status === "applied" ? <span className="chip ok">Applied</span> : status === "declined" ? <span className="chip">Not now</span> : <span className="chip info">Waiting for you</span>}
      </div>
      {what && <p className="faint proposal-what">{what}</p>}
      <div className="proposal-foot">
        <span className="faint">{count === 1 ? "1 change" : `${count} changes`} · undo anytime</span>
        {status === "applied" ? <a className="btn ghost sm" href="#changes">View in Changes</a> : status === "declined" ? null : (
          <>
            <button className="btn ghost sm" type="button" disabled={reading} onClick={onDecline}>Not now</button>
            <button className="btn primary sm" type="button" disabled={reading} onClick={() => { setReading(true); void Promise.resolve(onReview()).finally(() => setReading(false)); }}>{reading ? "Reading settings…" : "Review"}</button>
          </>
        )}
      </div>
    </div>
  );
}
