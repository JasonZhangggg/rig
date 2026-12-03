import { useEffect, useRef, useState } from "react";
import { useActions } from "../state";
import { useHere, useMyRecording, useRecorder } from "../pages/logs/Recorder";
import { useNow } from "../pages/logs/RecordingCard";
import { clock } from "../pages/logs/words";
import { useModal } from "./modal";

/**
 * A recording the background log keeps goes on while Rig is closed. One the app keeps itself (where the log isn't on,
 * as for a recording asked for from another device) pauses when Rig's window closes, so this asks first.
 */
export function CloseGuard() {
  const { host } = useActions();
  const here = useHere();
  const rec = useRecorder();
  const { active } = useMyRecording();
  // A recording the background log keeps goes on without Rig, so closing needs no warning.
  const running = here && active?.state === "recording" && active.kept !== "log" ? active : undefined;
  const now = useNow(!!running);
  const latest = useRef(running);
  latest.current = running;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, open);

  useEffect(() => host.closing?.onRequest(() => {
    if (!latest.current) return false;
    setOpen(true);
    return true;
  }), [host]);
  useEffect(() => { if (open && !running) setOpen(false); }, [open, running]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); setOpen(false); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);

  if (!open || !running || !host.closing) return null;
  const left = Math.max(1, Math.ceil(((running.endsAt ?? now) - now) / 60_000));
  const logOn = !!rec?.status.service && rec.status.service === "running";
  return (
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="sheet rc-close" role="dialog" aria-modal="true" aria-labelledby="rc-close-h" aria-describedby="rc-close-p">
        <div className="sheet-head">
          <h2 id="rc-close-h">Your recording will pause</h2>
          <p id="rc-close-p" className="muted">
            Rig only records while it's open. Your recording has {left} min left. Reopen Rig before {clock(running.endsAt ?? now)} and it picks up where it left off.
            {rec ? (logOn ? " The background log keeps going." : " The background log is off, so nothing is kept while Rig is closed.") : ""}
          </p>
        </div>
        <div className="sheet-foot">
          <button type="button" className="btn ghost" onClick={() => void host.closing?.close()}>Close anyway</button>
          <button type="button" className="btn primary" autoFocus onClick={() => setOpen(false)}>Keep Rig open</button>
        </div>
      </div>
    </div>
  );
}
