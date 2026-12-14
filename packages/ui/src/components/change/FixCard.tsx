import { useLayoutEffect, useRef, useState } from "react";
import { askTitle, type DiffRow, type Proposal } from "@rig/core";
import { StatusChip } from "../common";

export interface FixCardProps {
  title: string;
  rows: DiffRow[];
  status: Proposal["status"];
  /** Applied once, then undone: the old values are back. */
  undone?: boolean;
  /** The review sheet for these fixes is open. */
  reviewing?: boolean;
  onReview: () => Promise<void> | void;
  onDecline: () => void;
  /** Puts the old values back, the same as Undo in Changes. Without it the applied card only links there. */
  onUndo?: () => Promise<void> | void;
}

/** The names a card lists in full before "and N more". */
const NAMED = 5;

/** "Steam, Discord and Spotify", or the first five and how many more. */
export function namesLine(names: string[]) {
  if (names.length <= 1) return names.join("");
  if (names.length <= NAMED) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`;
}

/** Where focus can't stay once a button it was on is gone: the page itself. */
const focusLost = () => { const a = document.activeElement; return !a || a === document.body || a.tagName === "MAIN"; };

/**
 * Rig's own fixes, in one line: what they'd do and what they touch, with the buttons beside them. Review opens the sheet
 * with the current and new values, read from the PC, so the table is shown once, where it's approved. Once applied the title says what was done,
 * with Undo beside it; once undone, or turned down, Review again opens the same sheet.
 */
export function FixCard({ title, rows, status, undone, reviewing, onReview, onDecline, onUndo }: FixCardProps) {
  const [reading, setReading] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const what = namesLine(rows.map((r) => r[0]));
  const state = status === "applied" ? "applied" : status === "declined" ? "declined" : undone ? "undone" : "waiting";
  // When the sheet closes, or the button that was pressed is gone (Apply in the sheet, Undo), focus goes to what this
  // card offers next, never to the page: Review after Cancel, Undo after Apply, Review again after Undo.
  const next = useRef<HTMLElement | null>(null);
  const toNext = (el: HTMLElement | null) => { next.current = el; };
  const was = useRef({ state, reviewing });
  useLayoutEffect(() => {
    const moved = was.current.state !== state || (was.current.reviewing && !reviewing);
    was.current = { state, reviewing };
    if (moved && !reviewing && focusLost()) next.current?.focus({ preventScroll: true });
  }, [state, reviewing]);
  // The button stays focusable while Rig reads the settings, so the sheet hands focus back to it when it closes.
  const review = () => {
    if (reading) return;
    setReading(true);
    void Promise.resolve(onReview()).finally(() => setReading(false));
  };
  const undo = () => {
    if (undoing || !onUndo) return;
    setUndoing(true);
    void Promise.resolve(onUndo()).finally(() => setUndoing(false));
  };
  const reviewBtn = (label: string, first?: boolean) => (
    <button ref={first ? toNext : undefined} className="btn primary sm" type="button" aria-disabled={reading || undefined} onClick={review}>{reading ? "Reading settings…" : label}</button>
  );
  const said = state === "undone" ? "You undid this. The old values are back." : state === "declined" ? "Nothing here was changed." : null;
  return (
    <div className="proposal fix-row">
      <div className="cc-row-line">
        <div className="cc-row-text">
          <h3>
            {state === "applied" ? title : state === "waiting" ? `${askTitle(title)}?` : askTitle(title)}
            {state === "applied" ? <StatusChip status="applied" /> : state === "undone" ? <StatusChip status="undone" /> : state === "declined" && <span className="chip quiet">Not now</span>}
          </h3>
          {(what || said) && <p className="cc-row-sub">{what && <span className="cc-row-change">{what}</span>}{said && <span>{said}</span>}</p>}
        </div>
        <div className="cc-row-acts">
          {state === "applied" ? (
            <>
              {onUndo && <button ref={toNext} className="btn sm" type="button" aria-disabled={undoing || undefined} onClick={undo}>{undoing ? "Undoing…" : "Undo"}</button>}
              <a ref={onUndo ? undefined : toNext} className="btn ghost sm" href="#changes">View in Changes</a>
            </>
          ) : state === "undone" ? reviewBtn("Review again", true) : state === "declined" ? (
            <button ref={toNext} className="btn ghost sm" type="button" aria-disabled={reading || undefined} onClick={review}>{reading ? "Reading settings…" : "Review after all"}</button>
          ) : (
            <>
              <button className="btn ghost sm" type="button" aria-disabled={reading || undefined} onClick={() => { if (!reading) onDecline(); }}>Not now</button>
              {reviewBtn("Review", true)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
