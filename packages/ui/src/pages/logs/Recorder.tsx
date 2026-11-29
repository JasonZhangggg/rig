// The two things that keep readings, kept apart everywhere they show. A recording is one you or the chat start: it runs
// for a set time, only while Rig is open, and is the only thing drawn in red. The background log is Rig's Windows
// service: it keeps every sensor every 30 seconds even while Rig is closed, and is drawn as a ring in ink.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RecorderLink, RecorderStatus, RecordingInfo } from "@rig/core";
import { focusFirstItem, arrowKeys } from "../../components/modal";
import { useActions, useAppSelector, useData, useMachineWord, useStillPC } from "../../state";
import { useNow } from "./RecordingCard";
import { clock, minutes } from "./words";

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
/** A closer look the background log is taking now. */
export const lookNow = (list: RecordingInfo[], now: number) =>
  list.find((r) => r.id.startsWith("bg-a-") && r.finishedAt != null && r.finishedAt > now - 90_000);

const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86_400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86_400)} days ago`;
};

export type MarkKind = "rec" | "wait" | "done" | "on" | "look" | "off" | "stop";
const markWords: Record<MarkKind, string> = { rec: "Recording", wait: "Waiting to start", done: "Recording done", on: "Background log on", look: "Background log taking a closer look", off: "Background log off", stop: "Background log stopped" };

/** The symbols: red for a recording, rings in ink for the background log. */
export function Mark({ kind }: { kind: MarkKind }) {
  return (
    <svg className={`rc-mark ${kind}`} viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={markWords[kind]}>
      {kind === "rec" && <circle cx="8" cy="8" r="5" />}
      {kind === "wait" && <circle cx="8" cy="8" r="5.5" fill="none" strokeWidth="1.8" />}
      {kind === "done" && <><circle cx="8" cy="8" r="6.5" /><path d="M5 8.2 7 10.2 11 6" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></>}
      {(kind === "on" || kind === "look") && <circle cx="8" cy="8" r="5.5" fill="none" strokeWidth="1.8" />}
      {kind === "look" && <circle cx="8" cy="8" r="2.2" className="fill" />}
      {kind === "off" && <circle cx="8" cy="8" r="5.5" fill="none" strokeWidth="1.6" strokeDasharray="2 2.4" />}
      {kind === "stop" && <><circle cx="8" cy="8" r="5.5" fill="none" strokeWidth="1.8" /><path d="M4.2 11.8 11.8 4.2" strokeWidth="1.8" strokeLinecap="round" /></>}
    </svg>
  );
}

/** Where the background log stands, in the same words wherever it shows. */
export function logView(status: RecorderStatus, recordings: RecordingInfo[], now: number): { kind: MarkKind; title: string; short: string; line: string } {
  if (!status.service) return { kind: "off", title: "Background log is off", short: "Off", line: "Turn on to keep a record while Rig is closed, so a crash overnight leaves a trace." };
  if (status.service !== "running" && status.service !== "starting") {
    return { kind: "stop", title: "Background log stopped", short: "Stopped", line: status.lastT ? `It last wrote ${ago(status.lastT, now)}, so nothing is kept while Rig is closed.` : "It isn't writing, so nothing is kept while Rig is closed." };
  }
  const look = lookNow(recordings, now);
  if (look) return { kind: "look", title: "Background log: closer look", short: "Closer look", line: `${look.reason}. A reading every 5 s for a few minutes, then back to every 30 s.` };
  const wrote = status.lastT ? ` · last wrote ${ago(status.lastT, now)}` : status.service === "starting" ? " · starting" : "";
  const kept = status.days ? ` · kept ${status.days} ${status.days === 1 ? "day" : "days"}` : "";
  return { kind: "on", title: "Background log is on", short: "On", line: `Even when Rig is closed · every 30 s${wrote}${kept}` };
}

const lengths = [15, 30, 60];

/** Record, with a menu of how long. Recordings only: the background log has its own switch. */
export function RecordMenu({ reason, up, primary }: { reason: string; up?: boolean; primary?: boolean }) {
  const { startRecording, toast } = useActions();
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
  return (
    <div className="rc-rec-menu" ref={box}>
      <button type="button" className={`btn sm rc-rec-btn${primary ? " primary" : ""}`} aria-haspopup="menu" aria-expanded={open} disabled={starting} onClick={() => setOpen(!open)}>
        {starting ? "Starting…" : "Record"}
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="m6 8 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className={`sh-menu rc-menu${up ? " up" : ""}`} role="menu" aria-label="Start a recording" ref={focusFirstItem} onKeyDown={arrowKeys("menuitem")}>
          <div className="sh-menu-head" role="presentation"><b>Start a recording</b><span>Runs while Rig is open</span></div>
          {lengths.map((m) => <button key={m} type="button" role="menuitem" onClick={() => start(m)}>{minutes(m)}</button>)}
        </div>
      )}
    </div>
  );
}

/** Minutes left on a recording, at least one while it runs. */
const leftOf = (r: RecordingInfo, now: number) => Math.max(1, Math.ceil(((r.endsAt ?? now) - now) / 60_000));

function Bar({ r, now }: { r: RecordingInfo; now: number }) {
  if (r.startedAt == null || r.endsAt == null) return null;
  const done = Math.min(1, Math.max(0, (now - r.startedAt) / (r.endsAt - r.startedAt)));
  return <div className="rc-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)} aria-label="Recording progress"><i style={{ transform: `translateX(${done * 100 - 100}%)` }} /></div>;
}

/** The recording someone started, if one is waiting or running. */
export function useMyRecording() {
  const data = useData("recordings");
  const mine = data.recordings.filter(isMine);
  return { active: mine.find((r) => r.state === "recording" || r.state === "pending"), mine, all: data.recordings };
}

function StopButton({ r, label = "Stop", ghost }: { r: RecordingInfo; label?: string; ghost?: boolean }) {
  const { stopRecording } = useActions();
  const [stopping, setStopping] = useState(false);
  return <button type="button" className={`btn sm${ghost ? " ghost" : " primary"}`} disabled={stopping} onClick={() => { setStopping(true); void stopRecording(r.id).finally(() => setStopping(false)); }}>{stopping ? "Stopping…" : label}</button>;
}

/** The left card on Logs: a recording you start. */
function RecordingSide() {
  const { openRecording } = useActions();
  const pc = useStillPC();
  const word = useMachineWord();
  const here = useHere();
  const { active, mine } = useMyRecording();
  const now = useNow(!!active);
  const open = here ? "Rig is open" : `Rig is open on ${pc.name}`;
  // A recording that finished in the last hour stays here with what it found.
  const recent = !active ? mine.find((r) => r.state === "done" && r.finishedAt != null && now - r.finishedAt < 36e5) : undefined;
  let body;
  if (active?.state === "pending") {
    body = (
      <div className="rc-row">
        <Mark kind="wait" />
        <div className="rc-txt"><b>Waiting for {pc.name} to start recording</b><span>You asked for {minutes(active.minutes)}. It starts once Rig is open on {pc.name}, within about five minutes while the {word} is on.</span></div>
        <div className="rc-acts"><StopButton r={active} label="Cancel" ghost /></div>
      </div>
    );
  } else if (active) {
    body = (
      <>
        <div className="rc-row">
          <Mark kind="rec" />
          <div className="rc-txt"><b>Recording · {leftOf(active, now)} min left</b><span>Only while {open} · ends {clock(active.endsAt ?? now)} · {active.sampleCount} {active.sampleCount === 1 ? "reading" : "readings"} so far</span></div>
          <div className="rc-acts"><button type="button" className="btn sm" onClick={() => openRecording(active.id)}>Watch it</button><StopButton r={active} /></div>
        </div>
        <Bar r={active} now={now} />
      </>
    );
  } else if (recent) {
    body = (
      <div className="rc-row">
        <Mark kind="done" />
        <div className="rc-txt"><b>Recording done · {clock(recent.startedAt ?? now)} to {clock(recent.finishedAt!)}</b><span>{recent.headline ?? "Rig has the readings."}</span></div>
        <div className="rc-acts"><button type="button" className="btn sm" onClick={() => openRecording(recent.id)}>See it</button><RecordMenu reason="A recording you started from Logs." /></div>
      </div>
    );
  } else {
    body = (
      <div className="rc-row idle">
        <div className="rc-txt"><b>No recording</b><span>15 min, 30 min or 1 hour. Keep {here ? "Rig" : `Rig on ${pc.name}`} open while it runs.</span></div>
        <div className="rc-acts"><RecordMenu reason="A recording you started from Logs." /></div>
      </div>
    );
  }
  return (
    <section className="rc-col" aria-labelledby="rc-rec-h">
      <p className="rc-cap" id="rc-rec-h"><b>Recording</b> · runs while Rig is open</p>
      <div className={`rc-card${active?.state === "recording" ? " on" : ""}`}>{body}</div>
    </section>
  );
}

/** The right card on Logs: Rig's background log, on this PC only. */
function LogSide() {
  const { go, toast } = useActions();
  const rec = useRecorder();
  const all = useData("recordings").recordings;
  const now = useNow(!!rec);
  if (!rec) return null;
  const v = logView(rec.status, all, now);
  const turnOn = () => void rec.turnOn().catch((e: unknown) => toast(`Couldn't change that. ${e instanceof Error ? e.message : String(e)} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim()));
  return (
    <section className="rc-col" aria-labelledby="rc-log-h">
      <p className="rc-cap" id="rc-log-h"><b>Background log</b> · runs even when Rig is closed</p>
      <div className="rc-card log">
        <div className="rc-row">
          <Mark kind={v.kind} />
          <div className="rc-txt"><b>{v.title}</b><span>{v.line}</span></div>
          <div className="rc-acts">
            {v.kind === "off" || v.kind === "stop"
              ? <button type="button" className="btn sm primary" disabled={rec.busy} onClick={turnOn}>{rec.busy ? "Waiting for Windows…" : v.kind === "off" ? "Turn on" : "Restart"}</button>
              : v.kind === "on" && <button type="button" className="btn sm ghost" onClick={() => go("settings")}>Settings</button>}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The top of Logs: a recording on the left, the background log on the right, never mixed. */
export function RecorderCards() {
  const rec = useRecorder();
  return (
    <div className={`rc-pair${rec ? "" : " one"}`}>
      <RecordingSide />
      <LogSide />
    </div>
  );
}

/** The foot of the sidebar: the same two, on every page. */
export function RecorderBlock() {
  const { toast } = useActions();
  const pc = useStillPC();
  const rec = useRecorder();
  const { active, all } = useMyRecording();
  const now = useNow(!!active || !!rec);
  const v = rec ? logView(rec.status, all, now) : null;
  // A collapsed sidebar shows just the symbol: a recording if one runs, otherwise the background log.
  const miniKind: MarkKind | null = active ? (active.state === "pending" ? "wait" : "rec") : v?.kind ?? null;
  const mini = miniKind && <a href="#logs" className="fp-rec-mini" title={active ? (active.state === "pending" ? "Waiting to start recording" : `Recording · ${leftOf(active, now)} min left`) : v!.title}><Mark kind={miniKind} /></a>;
  const turnOn = () => void rec?.turnOn().catch((e: unknown) => toast(`Couldn't change that. ${e instanceof Error ? e.message : String(e)} Try again, and choose Yes if Windows asks for permission.`.replace(/\s+/g, " ").trim()));
  return (
    <>
    {mini}
    <div className="fp-rec" aria-label="Recorder" role="group">
      <div className="fp-rec-sec">
        <p className="rc-cap"><b>Recording</b> · while Rig is open</p>
        {active?.state === "recording" ? (
          <>
            <div className="fp-rec-row"><Mark kind="rec" /><a href="#logs"><b>{leftOf(active, now)} min left</b></a><StopButton r={active} ghost /></div>
            <Bar r={active} now={now} />
            <span className="fp-rec-sub">Ends {clock(active.endsAt ?? now)} · {active.sampleCount} {active.sampleCount === 1 ? "reading" : "readings"}</span>
          </>
        ) : active ? (
          <div className="fp-rec-row"><Mark kind="wait" /><a href="#logs"><b>Waiting for {pc.name}</b></a><StopButton r={active} label="Cancel" ghost /></div>
        ) : (
          <div className="fp-rec-row idle"><a href="#logs">None running</a><RecordMenu reason="A recording you started." up /></div>
        )}
      </div>
      {rec && v && (
        <div className="fp-rec-sec log">
          <p className="rc-cap"><b>Background log</b> · even when closed</p>
          <div className="fp-rec-row"><Mark kind={v.kind} /><a href="#logs"><b>{v.short}</b></a>
            {(v.kind === "off" || v.kind === "stop") && <button type="button" className="btn sm ghost" disabled={rec.busy} onClick={turnOn}>{rec.busy ? "Waiting…" : v.kind === "off" ? "Turn on" : "Restart"}</button>}
          </div>
          <span className="fp-rec-sub">{v.kind === "on" ? v.line.replace("Even when Rig is closed · ", "").replace(/ · kept .*$/, "") : v.kind === "off" ? "Turn on to keep a record while Rig is closed" : v.kind === "stop" ? v.line.replace(/, so .*$/, "") : "Every 5 s for a few minutes"}</span>
        </div>
      )}
    </div>
    </>
  );
}

/** On a phone, the top bar's small sign that a recording runs, with the minutes left. */
export function RecordingChip() {
  const { active } = useMyRecording();
  const now = useNow(active?.state === "recording");
  if (active?.state !== "recording") return null;
  return <a href="#logs" className="fp-rec-chip" aria-label={`Recording, ${leftOf(active, now)} minutes left`}><Mark kind="rec" />{leftOf(active, now)} min</a>;
}
