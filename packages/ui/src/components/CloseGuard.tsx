import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useActions, type KeepWatch } from "../state";
import { useHere, useMyRecording, useRecorder } from "../pages/logs/Recorder";
import { useNow } from "../pages/logs/RecordingCard";
import { clock } from "../pages/logs/words";
import { useModal } from "./modal";

type Asking = "recording" | "keep";
/** How long the question waits to hear whether Rig starts with Windows. */
const AUTO_MS = 300;

/**
 * What Rig asks when its window closes. The first time, whether to keep watching with the window closed; the answer is
 * kept, and Settings changes it. After that only where quitting would pause a recording: one the background log keeps
 * goes on without Rig, but one the app keeps itself (where the log isn't on, as for a recording asked for from another
 * device) only runs while Rig does.
 */
export function CloseGuard() {
  const { host } = useActions();
  const here = useHere();
  const rec = useRecorder();
  const { active } = useMyRecording();
  const running = here && active?.state === "recording" && active.kept !== "log" ? active : undefined;
  const now = useNow(!!running);
  const latest = useRef(running);
  latest.current = running;
  const [open, setOpen] = useState<Asking | null>(null);
  const shown = useRef(open);
  shown.current = open;
  const keep = host.closing?.keep;
  const auto = host.autostart;
  // Starting with Windows is offered beside the question only where it's off; the question opens once that's known.
  const [offer, setOffer] = useState(false);

  useEffect(() => host.closing?.onRequest((why) => {
    // Closing again with the question up is an answer: just close.
    if (why === "close" && shown.current === "keep") return false;
    if (why === "close" && keep && keep.get() === null && keep.able()) {
      const quick = new Promise<boolean>((ok) => setTimeout(() => ok(true), AUTO_MS));
      void Promise.race([auto?.get().catch(() => true) ?? true, quick]).then((on) => { setOffer(!on); setOpen("keep"); });
      return true;
    }
    if (!latest.current) return false;
    setOpen("recording");
    return true;
  }), [host, keep, auto]);
  useEffect(() => { if (open === "recording" && !running) setOpen(null); }, [open, running]);
  useEffect(() => { keep?.hold(!!running); }, [keep, !!running]);

  if (!open || !host.closing) return null;
  const minutes = running ? Math.max(1, Math.ceil(((running.endsAt ?? now) - now) / 60_000)) : 0;
  if (open === "keep" && keep) return <KeepAsk keep={keep} recording={!!running} offer={offer} close={() => setOpen(null)} />;
  if (!running) return null;
  const logOn = !!rec?.status.service && rec.status.service === "running";
  return (
    <Ask
      title="Your recording will pause"
      body={<>
        Rig only records while it's open. Your recording has {minutes} min left. Reopen Rig before {clock(running.endsAt ?? now)} and it picks up where it left off.
        {rec ? (logOn ? " The background log keeps going." : " The background log is off, so nothing is kept while Rig is closed.") : ""}
      </>}
      close={() => setOpen(null)}
    >
      <button type="button" className="btn ghost" onClick={() => void host.closing?.close()}>Close anyway</button>
      <button type="button" className="btn primary" autoFocus onClick={() => setOpen(null)}>Keep Rig open</button>
    </Ask>
  );
}

/** The first time the window closes. Starting with Windows is asked beside it, since a crash can only be told of once Rig is back. */
function KeepAsk({ keep, recording, offer, close }: { keep: KeepWatch; recording: boolean; offer: boolean; close: () => void }) {
  const { host } = useActions();
  // Never ticked for them.
  const [start, setStart] = useState(false);
  // An answer that can't be saved still counts for this time; Rig asks again the next.
  const watch = async () => {
    close();
    await keep.set("watch").catch(() => {});
    if (start) await host.autostart?.set(true).catch(() => {});
    await keep.tuck();
  };
  const quit = async () => {
    close();
    await keep.set("quit").catch(() => {});
    await host.closing?.close();
  };
  return (
    <Ask
      title="Keep watching for heat and crashes when Rig is closed?"
      body={`Rig stays as a small icon by the clock and tells you if something needs a look.${recording ? " Your recording goes on too. Quitting pauses it." : ""} You can pause or quit it there, and change this in Settings.`}
      close={close}
      more={offer && <label className="keep-start"><input type="checkbox" checked={start} onChange={(e) => setStart(e.target.checked)} /> Start Rig with Windows, so it also watches after a restart</label>}
    >
      <button type="button" className="btn ghost" onClick={() => void quit()}>Quit</button>
      <button type="button" className="btn primary" autoFocus onClick={() => void watch()}>Keep watching</button>
    </Ask>
  );
}

/** One question over the window. Escape and a press beside it leave Rig open. */
function Ask({ title, body, more, close, children }: { title: string; body: ReactNode; more?: ReactNode; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useModal(box, true);
  const leave = useRef(close);
  leave.current = close;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); leave.current(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet rc-close" role="dialog" aria-modal="true" aria-labelledby={`${id}h`} aria-describedby={`${id}p`}>
        <div className="sheet-head">
          <h2 id={`${id}h`}>{title}</h2>
          <p id={`${id}p`} className="muted">{body}</p>
        </div>
        {more}
        <div className="sheet-foot">{children}</div>
      </div>
    </div>
  );
}
