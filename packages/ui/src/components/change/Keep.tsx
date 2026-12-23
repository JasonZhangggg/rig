// "Keep these settings? Going back in 15 s", under a screen change once it's made, as Windows' own Settings asks. Keep
// tells the helper to let it stand; Go back is the card's own Undo, and so is the countdown reaching 0. If the app can't
// answer at all, the helper puts the change back itself a little later (Commands.cs). A card drawn again after its time
// is up (the chat reopened, the app started again) never counts down again: that change was already kept or put back.

import { useEffect, useRef, useState } from "react";
import { useActions, useAppSelector } from "../../state";
import { useHoldSheet } from "../sheetHold";

/** What the person chose for each change in this run of the app, so a card drawn again doesn't ask twice. */
const chosen = new Map<string, "kept" | "back">();

/** Whether a change still waits for Keep or Go back: not chosen yet in this run, and its time isn't up. */
export const keepAsking = (keep: { id: string; seconds: number; at: number } | undefined, now = Date.now()) =>
  !!keep && !chosen.has(keep.id) && now < keep.at + keep.seconds * 1000;

export function KeepBar({ keep, onBack, onKept }: { keep: { id: string; seconds: number; at: number }; onBack: () => void; onKept?: () => void }) {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const leftAt = (now: number) => Math.ceil((keep.at + keep.seconds * 1000 - now) / 1000);
  const [left, setLeft] = useState(() => leftAt(Date.now()));
  const [state, setState] = useState<"asking" | "kept" | "back">(() => chosen.get(keep.id) ?? "asking");
  // Only a card that was counting when it was drawn goes back at 0.
  const counting = useRef(left > 0);
  useHoldSheet(state === "asking" && counting.current);
  const back = () => {
    chosen.set(keep.id, "back");
    setState("back");
    onBack();
  };
  useEffect(() => {
    if (state !== "asking" || !counting.current) return;
    const t = setInterval(() => {
      const l = leftAt(Date.now());
      setLeft(Math.max(0, l));
      if (l <= 0) { clearInterval(t); back(); }
    }, 250);
    return () => clearInterval(t);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const keepIt = async () => {
    chosen.set(keep.id, "kept");
    setState("kept");
    onKept?.();
    const said = await client.keepScreenChange?.(pcId, keep.id).catch(() => "unknown" as const);
    // The helper had already put it back: the card's Undo fetches what that came to.
    if (said === "reverted") back();
  };

  if (state === "kept") return <p className="cc-keep-done" role="status">Kept. Undo still puts it back.</p>;
  if (state === "back" || !counting.current) return null;
  const share = Math.max(0, Math.min(1, left / keep.seconds));
  return (
    <div className="cc-keep" role="alertdialog" aria-labelledby={`keep-${keep.id}`} aria-describedby={`keep-${keep.id}-t`}>
      <svg className="cc-keep-ring" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="cc-keep-track" />
        <circle cx="18" cy="18" r="15" className="cc-keep-fill" pathLength="100" strokeDasharray={`${share * 100} 100`} />
        <text x="18" y="22.5" textAnchor="middle">{left}</text>
      </svg>
      <div className="cc-keep-words">
        <p id={`keep-${keep.id}`} className="cc-keep-head">Keep these settings?</p>
        <p id={`keep-${keep.id}-t`} className="faint" role="timer">Going back in {left} s, unless you keep them.</p>
      </div>
      <div className="cc-keep-acts">
        <button type="button" className="btn primary sm" onClick={() => void keepIt()}>Keep</button>
        <button type="button" className="btn sm" onClick={back}>Go back</button>
      </div>
    </div>
  );
}
