// Recordings and the background log, kept quiet. A recording is one you or the chat start: it runs for a set time and is
// the only thing drawn in red. The background log is Rig's Windows service: it keeps every sensor every 30 seconds even
// while Rig is closed, and keeps recordings too, so they go on when Rig closes. Where the log is off, Record asks to turn
// it on. Its switch is in Settings; the sidebar mentions it only if it stops.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { RecorderLink, RecorderStatus, RecordingInfo } from "@rig/core";
import { openMenu, arrowKeys } from "../../components/modal";
import { useActions, useAppSelector, useData } from "../../state";
import { useNow } from "./RecordingCard";
import { minutes } from "./words";

type Link = Pick<RecorderLink, "status" | "set">;
interface Snap { status: RecorderStatus | null; busy: boolean }

/** One shared read of the background recorder, kept current every 30 seconds while anything on screen shows it. */
class RecorderStore {
  snap: Snap = { status: null, busy: false };
  private subs = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(private rec: Link) {}
  private put(p: Partial<Snap>) { this.snap = { ...this.snap, ...p }; this.subs.forEach((f) => f()); }
  read = () => { void this.rec.status().then((status) => this.put({ status }), () => this.put({ status: { supported: false } })); };
  subscribe = (f: () => void) => {
    this.subs.add(f);
    if (this.subs.size === 1) { this.read(); this.timer = setInterval(this.read, 30_000); }
    return () => { this.subs.delete(f); if (!this.subs.size && this.timer) { clearInterval(this.timer); this.timer = null; } };
  };
  get = () => this.snap;
  /** Turns it on, or starts it again after it stopped. Windows asks for permission; nothing already written is lost. */
  async turnOn() {
    if (this.snap.busy) return;
    this.put({ busy: true });
    try { await this.rec.set(true); } finally { this.put({ busy: false }); this.read(); }
  }
}
const stores = new WeakMap<object, RecorderStore>();
export const recorderStore = (rec: Link) => { let s = stores.get(rec); if (!s) stores.set(rec, (s = new RecorderStore(rec))); return s; };
const none = { subscribe: () => () => {}, get: (): Snap => ({ status: null, busy: false }) };
const noneSnap = none.get();

/** True when the PC on screen is the one this Rig app runs on. The website and other PCs on the account are elsewhere. */
export function useHere(): boolean {
  const { host, client } = useActions();
  const id = useAppSelector((c) => c.pc.id, Object.is);
  // The demo stands in for the app on its own PC.
  return host.thisPC ? host.thisPC() === id : client.kind === "demo";
}

/** The background recorder on this PC, or null where it can't be seen from here. */
export function useRecorder(): (Snap & { status: RecorderStatus; turnOn: () => Promise<void> }) | null {
  const { host } = useActions();
  const here = useHere();
  const store = host.recorder && here ? recorderStore(host.recorder) : null;
  const snap = useSyncExternalStore(store?.subscribe ?? none.subscribe, store?.get ?? (() => noneSnap));
  if (!store || !snap.status?.supported) return null;
  return { ...snap, status: snap.status, turnOn: () => store.turnOn() };
}

/** Recordings someone started: not the background log's days and closer looks, and not custom logs. */
export const isMine = (r: RecordingInfo) => !r.background && !r.custom && !r.id.startsWith("bg-");

/** True when the background log is installed but not writing, so nothing is kept while Rig is closed. */
const logStopped = (s: RecorderStatus) => !!s.service && s.service !== "running" && s.service !== "starting";

type MarkKind = "rec" | "wait" | "done" | "stop";
const markWords: Record<MarkKind, string> = { rec: "Recording", wait: "Waiting to start", done: "Recording done", stop: "Background log stopped" };

/** The symbols: a small red dot only for a recording that's running. */
function Mark({ kind, quiet }: { kind: MarkKind; /** Beside words that already say it. */ quiet?: boolean }) {
  return (
    <svg className={`rc-mark ${kind}`} viewBox="0 0 16 16" width="16" height="16" {...(quiet ? { "aria-hidden": true } : { role: "img", "aria-label": markWords[kind] })}>
      {kind === "rec" && <circle cx="8" cy="8" r="4" />}
      {kind === "wait" && <circle cx="8" cy="8" r="4" fill="none" strokeWidth="1.6" />}
      {kind === "done" && <circle cx="8" cy="8" r="4" />}
      {kind === "stop" && <><circle cx="8" cy="8" r="5" fill="none" strokeWidth="1.6" /><path d="M4.6 11.4 11.4 4.6" strokeWidth="1.6" strokeLinecap="round" /></>}
    </svg>
  );
}

const lengths = [15, 30, 60];

/**
 * Record, with a menu of how long, at the end of the Logs views row. Recordings only: the background log has its own
 * switch. While one waits or runs, the same place says so and opens it, so the row never changes shape.
 */
export function RecordMenu({ reason }: { reason: string }) {
  const { startRecording, toast, openRecording } = useActions();
  const { active } = useMyRecording();
  const rec = useRecorder();
  // On this PC, where the background log can run but is off: recordings are kept by it, so Record asks to turn it on first.
  const logOff = !!rec && rec.status.service !== "running" && rec.status.service !== "starting";
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); setOpen(false); box.current?.querySelector<HTMLElement>(".rc-rec-btn")?.focus(); } };
    document.addEventListener("click", out);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("click", out); document.removeEventListener("keydown", key, true); };
  }, [open]);
  const start = (m: number) => {
    setOpen(false);
    setStarting(true);
    startRecording(m, reason).catch((e: unknown) => toast(`Couldn't start recording. ${e instanceof Error ? e.message : ""}`.trim())).finally(() => setStarting(false));
  };
  const turnOn = () => void rec?.turnOn().catch((e: unknown) => toast(`Couldn't turn on the background log. ${e instanceof Error ? e.message : String(e)} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim()));
  // One at a time: while one waits or runs, its place says how long is left and opens it; the sidebar line has Stop.
  if (active && !starting) return <RecordingNow r={active} onOpen={() => openRecording(active.id)} />;
  return (
    <div className="rc-rec-menu" ref={box}>
      <button type="button" className="rc-rec-btn" aria-haspopup="menu" aria-expanded={open} disabled={starting} onClick={() => setOpen(!open)}>
        {/* On a phone the word steps aside for a dot, so Record fits after the four views. */}
        <svg className="rc-rec-dot" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="8" cy="8" r="2.5" fill="currentColor" /></svg>
        <span className="rc-rec-word">{starting ? "Starting…" : "Record"}</span>
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="m6 8 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className="sh-menu rc-menu" role="menu" aria-label="Start a recording" ref={openMenu} onKeyDown={arrowKeys("menuitem")}>
          {logOff ? (
            <>
              <div className="sh-menu-head" role="presentation"><b>Start a recording</b><span>Recordings are kept by the background log</span></div>
              <button type="button" role="menuitem" disabled={rec!.busy} onClick={turnOn}>{rec!.busy ? "Waiting…" : "Turn on the background log"}</button>
            </>
          ) : (
            <>
              <div className="sh-menu-head" role="presentation"><b>Start a recording</b></div>
              {lengths.map((m) => <button key={m} type="button" role="menuitem" onClick={() => start(m)}>{minutes(m)}</button>)}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Where Record was, while a recording waits or runs: how long is left, and a way to it. */
function RecordingNow({ r, onOpen }: { r: RecordingInfo; onOpen: () => void }) {
  const now = useNow(r.state === "recording");
  const text = r.state === "recording" ? `Recording, ${leftOf(r, now)} min left` : "Waiting to start";
  return <button type="button" className="rc-rec-now" onClick={onOpen}><Mark kind={r.state === "recording" ? "rec" : "wait"} quiet />{text}</button>;
}

/** Minutes left on a recording, at least one while it runs. */
const leftOf = (r: RecordingInfo, now: number) => Math.max(1, Math.ceil(((r.endsAt ?? now) - now) / 60_000));

/** The recording someone started, if one is waiting or running. */
export function useMyRecording() {
  const data = useData("recordings");
  const mine = data.recordings.filter(isMine);
  return { active: mine.find((r) => r.state === "recording" || r.state === "pending"), mine };
}

function StopButton({ r, label = "Stop" }: { r: RecordingInfo; label?: string }) {
  const { stopRecording } = useActions();
  const [stopping, setStopping] = useState(false);
  return <button type="button" className="fp-rec-act" disabled={stopping} onClick={() => { setStopping(true); void stopRecording(r.id).finally(() => setStopping(false)); }}>{stopping ? "Stopping…" : label}</button>;
}

/**
 * The foot of the sidebar: one quiet line, only when there's something to say. A recording running (time left and
 * Stop), one waiting to start, one that ran to its end in the last hour, or a background log that stopped. Nothing
 * otherwise: a recording someone stopped needs no line, since they just saw it go.
 */
export function RecorderLine() {
  const { openRecording, toast } = useActions();
  const rec = useRecorder();
  const { active, mine } = useMyRecording();
  const now = useNow(!!active || !!rec);
  const recent = !active ? mine.find((r) => r.state === "done" && r.finishedAt != null && now - r.finishedAt < 36e5) : undefined;
  const turnOn = () => void rec?.turnOn().catch((e: unknown) => toast(`Couldn't restart it. ${e instanceof Error ? e.message : String(e)} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim()));

  let kind: MarkKind, text: string, open: (() => void) | undefined, act: ReactNode, mini: string;
  if (active?.state === "recording") {
    const left = leftOf(active, now);
    kind = "rec"; text = `${left} min left`; mini = `${left}m`; open = () => openRecording(active.id);
    act = <StopButton r={active} />;
  } else if (active) {
    kind = "wait"; text = "Waiting to start"; mini = ""; open = () => openRecording(active.id);
    act = <StopButton r={active} label="Cancel" />;
  } else if (recent) {
    kind = "done"; text = "Recording done"; mini = ""; open = undefined;
    act = <button type="button" className="fp-rec-act" onClick={() => openRecording(recent.id)}>See it</button>;
  } else if (rec && logStopped(rec.status)) {
    kind = "stop"; text = "Background log stopped"; mini = ""; open = undefined;
    act = <button type="button" className="fp-rec-act" disabled={rec!.busy} onClick={turnOn}>{rec!.busy ? "Waiting…" : "Restart"}</button>;
  } else return null;

  const title = kind === "rec" ? `Recording, ${text}` : text;
  return (
    <>
      <a href="#recorded" className="fp-rec-mini" title={title} onClick={open ? (e) => { e.preventDefault(); open!(); } : undefined}><Mark kind={kind} />{mini && <span>{mini}</span>}</a>
      <div className="fp-rec" role="group" aria-label="Recorder">
        <Mark kind={kind} />
        {open ? <button type="button" className="fp-rec-txt" onClick={open}>{text}</button> : <span className="fp-rec-txt">{text}</span>}
        {act}
      </div>
    </>
  );
}

/** On a phone, the top bar's small sign that a recording runs, with the minutes left. */
export function RecordingChip() {
  const { active } = useMyRecording();
  const now = useNow(active?.state === "recording");
  if (active?.state !== "recording") return null;
  return <a href="#recorded" className="fp-rec-chip" aria-label={`Recording, ${leftOf(active, now)} minutes left`}><Mark kind="rec" />{leftOf(active, now)} min</a>;
}
