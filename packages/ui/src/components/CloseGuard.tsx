import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useActions, useAppSelector, useData, useMachineWord, type KeepWatch } from "../state";
import { useComputer } from "../computer";
import { useHere, useMyRecording, useRecorder } from "../pages/logs/Recorder";
import { useNow } from "../pages/logs/RecordingCard";
import { clock } from "../pages/logs/words";
import { useModal } from "./modal";

type Asking = "recording" | "keep" | "change" | "work";
const never = () => () => {};
/** How long the question waits to hear whether Rig starts with Windows. */
const AUTO_MS = 300;

/**
 * What Rig asks when its window closes. The first time, whether to keep watching with the window closed; the answer is
 * kept, and Settings changes it. After that only where something would be lost. Quitting while a change is being made
 * loses how it ended. Quitting pauses a recording the app keeps itself (where the background log isn't on, as for one
 * asked for from another device). Hiding the window stops an answer and Rig using an app, since nobody would see it.
 */
export function CloseGuard() {
  const { client, host, stopAll } = useActions();
  const here = useHere();
  const word = useMachineWord();
  const { answering } = useData("answering");
  const { s: apps } = useComputer();
  const work = { answering, using: apps?.driving ?? null, asks: !!apps?.prompts.length };
  const busy = answering || !!work.using || work.asks;
  const making = useSyncExternalStore(client.making?.subscribe ?? never, useCallback(() => !!client.making?.get(), [client]));
  const rec = useRecorder();
  const { active } = useMyRecording();
  const running = here && active?.state === "recording" && active.kept !== "log" ? active : undefined;
  const now = useNow(!!running);
  const latest = useRef({ running, making, busy });
  latest.current = { running, making, busy };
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
    if (why === "hide") {
      if (latest.current.busy) setOpen("work"); else stopAll();
      return latest.current.busy;
    }
    if (why === "close" && keep && keep.get() === null && keep.able()) {
      const quick = new Promise<boolean>((ok) => setTimeout(() => ok(true), AUTO_MS));
      void Promise.race([auto?.get().catch(() => true) ?? true, quick]).then((on) => { setOffer(!on); setOpen("keep"); });
      return true;
    }
    if (!latest.current.making && !latest.current.running) return false;
    setOpen(latest.current.making ? "change" : "recording");
    return true;
  }), [host, keep, auto, stopAll]);
  // What the question was about is over, so it goes.
  const over = (open === "recording" && !running) || (open === "change" && !making) || (open === "work" && !busy);
  useEffect(() => { if (over) setOpen(null); }, [over]);
  const holds = !!running || making;
  useEffect(() => { keep?.hold(holds); }, [keep, holds]);

  // Behind the icon Rig only watches: nothing it does by itself goes on where nobody sees it.
  const tuck = async () => { stopAll(); await keep?.tuck(); };

  if (!open || over || !host.closing) return null;
  const minutes = running ? Math.max(1, Math.ceil(((running.endsAt ?? now) - now) / 60_000)) : 0;
  if (open === "keep" && keep) return <KeepAsk keep={keep} tuck={tuck} busy={busy} recording={!!running} offer={offer} close={() => setOpen(null)} quit={() => { if (making) setOpen("change"); else void host.closing?.close(); }} />;
  if (open === "work") return (
    <Ask
      title={work.using ? `Rig is using ${work.using}` : work.asks ? "Rig is waiting for your answer" : "Rig is still answering"}
      body={`With its window closed, Rig only watches this ${word}, so this stops.${answering ? " What it wrote so far stays in Ask." : ""}`}
      close={() => setOpen(null)}
    >
      <button type="button" className="btn ghost" onClick={() => { setOpen(null); void tuck(); }}>Stop and close</button>
      <button type="button" className="btn primary" autoFocus onClick={() => setOpen(null)}>Keep Rig open</button>
    </Ask>
  );
  if (open === "change") return (
    <Ask
      title="Rig is still making a change"
      body={`If you quit now, it may be left half done, with nothing in Changes to undo it.${running ? " Your recording pauses too." : ""}`}
      close={() => setOpen(null)}
    >
      <button type="button" className="btn ghost" onClick={() => void host.closing?.close()}>Quit anyway</button>
      <button type="button" className="btn primary" autoFocus onClick={() => setOpen(null)}>Keep Rig open</button>
    </Ask>
  );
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
function KeepAsk({ keep, tuck, busy, recording, offer, close, quit: leave }: { keep: KeepWatch; tuck: () => Promise<void>; busy: boolean; recording: boolean; offer: boolean; close: () => void; quit: () => void }) {
  const { host } = useActions();
  const sends = useSends();
  // Never ticked for them.
  const [start, setStart] = useState(false);
  // An answer that can't be saved still counts for this time; Rig asks again the next.
  const watch = async () => {
    close();
    await keep.set("watch").catch(() => {});
    if (start) await host.autostart?.set(true).catch(() => {});
    await tuck();
  };
  const quit = async () => {
    close();
    await keep.set("quit").catch(() => {});
    leave();
  };
  return (
    <Ask
      title="Keep watching for heat and crashes when Rig is closed?"
      body={`Rig stays as a small icon by the clock and tells you if something needs a look.${busy ? " Rig stops what it's doing in Ask." : ""}${recording ? " Your recording goes on too. Quitting pauses it." : ""} You can pause or quit it there, and change this in Settings.${sends}`}
      close={close}
      more={offer && <label className="keep-start"><input type="checkbox" checked={start} onChange={(e) => setStart(e.target.checked)} /> Start Rig with Windows, so it also watches after a restart</label>}
    >
      <button type="button" className="btn ghost" onClick={() => void quit()}>Quit</button>
      <button type="button" className="btn primary" autoFocus onClick={() => void watch()}>Keep watching</button>
    </Ask>
  );
}

/** For someone signed in: what goes to their account while the window is closed (LocalClient's quietSyncEveryMs). */
export function useSends(): string {
  return useAppSelector((c) => !!c.data.account) ? " Rig also sends readings to your account every half hour." : "";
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
