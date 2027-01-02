// Rig's background recorder, as the app sees it. The recorder is a Windows
// service (helper/RigHelper/RecorderService.cs) that keeps a log whether or
// not the app is open; the desktop shell reads its lines (apps/desktop/src-
// tauri/src/recorder.rs) and this file turns them into what the Logs screen
// already shows: Windows events, and recordings with readings and moments.
// It stays on this PC: nothing here is uploaded to the account.

import {
  RIG_EVENT, captureKinds, cleanEvents, cleanProcesses, sampleFrom, summarise,
  type Limits, type PCEvent, type RawEvent, type Recording, type RecordingSample, type SensorRef,
} from "./recordings";
import type { HardwareKind, Sensor, SensorType, Snapshot } from "./telemetry";
import { oneEach } from "./oneEach";
import { readBattery } from "./battery";
import { wakeName, type SleepLog } from "./sleeps";
import type { ProbeSpec, ProbeStatus } from "./probes";
import { cleanEventFacts } from "./logReads";

/** Where the next read carries on: a log file and a byte offset in it. */
export interface RecorderCursor { file: string; offset: number }

export interface RecorderStatus {
  /** False where there's no recorder (not Windows). */
  supported: boolean;
  /** The service's state from Windows, or null when it isn't installed. */
  service?: "running" | "stopped" | "starting" | "stopping" | "unknown" | null;
  /** What the recorder itself last said: "running", "asleep" or "stopped". */
  state?: string | null;
  version?: string | null;
  startedAt?: number | null;
  /** When it last wrote, in milliseconds. */
  lastT?: number | null;
  /** Size of the whole log, and how many days it holds. */
  bytes?: number;
  days?: number;
  /** The oldest day kept, as YYYY-MM-DD. */
  oldest?: string | null;
  /** The custom logs it's running, for every Windows account on the PC. */
  probes?: { list: ProbeStatus[]; problems?: string[] } | null;
  /** The Windows account whose custom logs this app can read, so it shows only its own. */
  mine?: string | null;
}

/** A recording kept by the background log: started or stopped through Rig's helper, which writes record.json for the recorder. */
export type RecordEdit = { op: "start"; id: string; minutes: number } | { op: "stop"; id: string };

/** Changes to the custom logs, made through Rig's helper for the Windows account the app runs as. */
export type ProbeEdit =
  | { op: "list" }
  | { op: "add"; probe: ProbeSpec }
  /** A script that runs as the person. The person's own press of Approve in Rig, never the chat. */
  | { op: "approve"; probe: ProbeSpec }
  | { op: "remove" | "pause" | "resume"; id: string };

/** The desktop shell's view of the recorder. */
export interface RecorderLink {
  status(): Promise<RecorderStatus>;
  read(fromMs: number, cursor: RecorderCursor | null): Promise<{ records: unknown[]; cursor: RecorderCursor | null; more: boolean }>;
  /** Turns it on or off. Windows asks for permission. */
  set(on: boolean): Promise<void>;
  /** Starts or stops a recording the background log keeps. Missing on an older app. */
  record?(req: RecordEdit): Promise<unknown>;
  /**
   * The last five minutes as the recorder holds them in memory, five seconds apart: the log itself has one every half minute.
   * `ask` asks for them afresh; later calls give `lines`, in the log's own shape, once it has answered. Null where there's no
   * recorder to ask. Missing on an older app.
   */
  recent?(ask: boolean): Promise<{ lines?: unknown[] } | null>;
  /** Adds, changes or lists custom logs. Returns this account's list. */
  probes?(req: ProbeEdit): Promise<ProbeSpec[]>;
  /** Approves a script that runs as admin, behind Windows' own permission prompt. */
  approveAdmin?(probe: ProbeSpec): Promise<ProbeSpec[]>;
  /** What the custom logs wrote, read the same way as the main log. */
  readCustom?(fromMs: number, cursor: RecorderCursor | null): Promise<{ records: unknown[]; cursor: RecorderCursor | null; more: boolean }>;
}

/** How far back the app keeps the recorder's readings in memory. The log on disk keeps 30 days. */
export const BACKGROUND_DAYS = 7;
/** A closer look includes this much from before what started it. */
export const LEAD_MS = 5 * 60_000;
const DAY = 864e5;
const SOURCE = "Rig recorder";
/** The background log keeps the battery's charge this often, enough to read a sleep's two ends. */
const CHARGE_EVERY_MS = 2 * 60_000;

/** The power events, updates, installs and service changes the recorder's week is listed with. A busy day of updates has a hundred. */
const BACKGROUND_INFO_MAX = 2000;

export interface BackgroundSample extends RecordingSample {
  /** Written during a closer look, every few seconds. */
  detail?: boolean;
}

export interface Anomaly { t: number; why: string; text: string }

/** A finished day, kept thinned to what its recording shows. Its full readings are let go, but for those around a closer look. */
export interface SettledDay { day: number; first: number; last: number; samples: RecordingSample[]; intervalMs: number }

/** How long after a closer look starts its full readings are kept once its day is over. A closer look lasts minutes. */
export const LOOK_KEEP_MS = 2 * 3_600_000;

type Rec = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const dayClock = (t: number) => new Date(t).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

/** What the recorder's log holds for the last few days, decoded line by line as it's read. */
export class BackgroundLog {
  samples: BackgroundSample[] = [];
  /** Windows events and the recorder's own (sleep, wake, battery, stopping suddenly). */
  events: RawEvent[] = [];
  anomalies: Anomaly[] = [];
  /** Recordings someone asked the recorder for (record.json), by id: from when to when it reads up close. A stop moves `until`. */
  asks = new Map<string, { from: number; until: number }>();
  /** Finished days, thinned, by the time their day starts. A week of full readings with their app lists would hold tens of MB. */
  settled = new Map<number, SettledDay>();
  /** Each finished day's recording, with what it was made from, so a new line today doesn't redo the week. */
  dayRecs = new Map<number, { key: string; rec: Recording }>();
  /** Sleeps and wakes, what Windows says woke it, and the battery's charge every few minutes, for how much each sleep used. */
  sleep: SleepLog = { moments: [], wokeBy: [], charge: [] };
  /** Every sensor the recorder has named, in the order first seen. Each reading's `all` lines up with it. */
  sensors: SensorRef[] = [];
  private where = new Map<string, number>();
  /** The sensor list the next readings refer to, and where each of its sensors sits in `sensors`. */
  private header: Omit<Sensor, "value">[] | null = null;
  private slots: number[] = [];

  /** Adds lines from the log, in the order they were written. Lines it doesn't know are skipped. `chip`: the graphics card's name (cardChip). */
  ingest(lines: unknown[], chip?: string) {
    for (const raw of lines) {
      const r = raw as Rec | null;
      if (!r || typeof r !== "object") continue;
      const t = num(r.t);
      if (t == null) continue;
      switch (r.k) {
        case "sensors": {
          const list = Array.isArray(r.list) ? r.list : [];
          this.header = list.filter((x): x is unknown[] => Array.isArray(x) && x.length >= 5)
            .map(([id, hw, hwName, type, name]) => ({ id: str(id), hw: str(hw) as HardwareKind, hwName: str(hwName), type: str(type) as SensorType, name: str(name) }));
          this.slots = this.header.map((h) => {
            let i = this.where.get(h.id);
            if (i == null) { i = this.sensors.length; this.where.set(h.id, i); this.sensors.push(h); }
            return i;
          });
          break;
        }
        case "s": {
          const v = Array.isArray(r.v) ? r.v : null;
          if (!this.header || !v || v.length !== this.header.length) break;
          const snap: Snapshot = { at: t, sensors: this.header.map((h, i) => ({ ...h, value: num(v[i]) })), game: null, elevated: true };
          const s: BackgroundSample = sampleFrom(snap, captureKinds, Array.isArray(r.top) ? cleanProcesses(r.top, undefined, chip) : undefined, chip);
          delete s.game;
          if (r.d) s.detail = true;
          const all: (number | null)[] = new Array(this.sensors.length).fill(null);
          this.slots.forEach((slot, i) => { const x = num(v[i]); all[slot] = x == null ? null : Math.round(x * 10) / 10; });
          s.all = all;
          this.samples.push(s);
          this.charge(t, snap);
          break;
        }
        case "e": {
          const facts = cleanEventFacts(r.facts);
          this.events.push({ t, log: r.log === "Application" ? "Application" : "System", source: str(r.source), id: num(r.id) ?? 0, level: r.level as RawEvent["level"], message: str(r.message), ...(facts && { facts }) });
          break;
        }
        case "power": {
          const pct = num(r.pct);
          const charge = pct != null ? ` (${pct}% charged)` : "";
          const ev = (id: number, message: string) => this.events.push({ t, log: "System", source: SOURCE, id, level: "info", message });
          if (r.atStart) break;
          if (r.what === "sleep" || r.what === "wake") {
            // The service's word and Windows' Modern Standby event (win) for the same moment are one.
            const what = r.what, ac = typeof r.ac === "boolean" ? r.ac : null;
            const same = this.sleep.moments.find((m) => m.what === what && Math.abs(m.t - t) <= 2 * 60_000);
            if (same) { same.pct ??= pct; same.ac ??= ac; break; }
            this.sleep.moments.push({ t, what, pct, ac });
            // Right as it wakes, Windows can still report the charge from before it slept, so the wake's row doesn't say it.
            if (what === "sleep") ev(RIG_EVENT.sleep, `Went to sleep${charge}.`);
            else ev(RIG_EVENT.wake, "Woke up.");
          } else if (r.what === "wokeBy") {
            const by = str(r.by).slice(0, 80);
            if (!by) break;
            this.sleep.wokeBy.push({ t, by });
            // The Logs row for that wake says what woke it. Windows logs it a little after waking.
            const woke = this.events.filter((e) => e.source === SOURCE && e.id === RIG_EVENT.wake && e.t >= t - 5 * 60_000 && e.t <= t + 60_000).sort((a, b) => b.t - a.t)[0];
            if (woke && !/What woke it/.test(woke.message)) woke.message = `${woke.message} What woke it: ${wakeName(by)}.`;
          } else if (r.what === "ac") ev(RIG_EVENT.plugged, `Plugged in${charge}.`);
          else if (r.what === "battery") ev(RIG_EVENT.battery, `Unplugged, running on battery${charge}.`);
          break;
        }
        case "start": {
          // The recorder writes its state every minute and "stopped" when Windows shuts down. If the last state it
          // wrote was still running (or asleep), the PC stopped without warning: power loss, a freeze or a crash.
          const prev = r.prev as Rec | undefined;
          const at = num(prev?.t);
          if (!prev || prev.clean !== false || at == null) break;
          const asleep = prev.state === "asleep";
          // Windows started before the recorder's last word: only the recorder stopped (an update, a crash of its own), not the PC.
          const boot = num(r.boot);
          if (boot != null && boot < at - 60_000) break;
          this.events.push({
            t: at, log: "System", source: SOURCE, id: RIG_EVENT.unclean, level: "critical",
            facts: { restarted: String(Math.round(boot ?? t)), ...(asleep ? { asleep: "1" } : {}) },
            message: asleep
              ? `It was asleep at ${dayClock(at)} and next started fresh at ${dayClock(t)}, so it lost power while asleep (a flat battery, or it was unplugged).`
              : `Rig's recorder last wrote at ${dayClock(at)} and Windows next started at ${dayClock(t)} without shutting down: it lost power, froze or crashed then.`,
          });
          break;
        }
        case "anomaly":
          this.anomalies.push({ t, why: str(r.why), text: str(r.text) });
          break;
        case "rec": {
          const id = str(r.id), from = num(r.from), until = num(r.until);
          if (id && from != null && until != null && until >= from) this.asks.set(id, { from, until });
          break;
        }
      }
    }
  }

  /** The readings from one stretch, in order: what a recording kept by the log holds. */
  between(from: number, to: number): BackgroundSample[] { return sorted(this.samples.filter((x) => x.t >= from && x.t <= to)); }

  /** When the newest reading read so far was taken, or null before the first. */
  get lastT(): number | null { let t: number | null = null; for (const x of this.samples) if (t == null || x.t > t) t = x.t; return t; }

  /** Keeps the battery's charge from a reading: one every few minutes, and every time it moves between the charger and the battery. */
  private charge(t: number, snap: Snapshot) {
    const b = readBattery(snap);
    if (b?.level == null) return;
    const onBattery = b.state == null ? null : b.state === "discharging";
    const list = this.sleep.charge, last = list[list.length - 1];
    if (last && t - last.t < CHARGE_EVERY_MS && last.onBattery === onBattery && t >= last.t) return;
    list.push({ t, pct: Math.round(b.level * 10) / 10, onBattery });
  }

  /** Drops what's older than a time. */
  trim(fromMs: number) {
    this.sleep = {
      moments: this.sleep.moments.filter((m) => m.t >= fromMs), wokeBy: this.sleep.wokeBy.filter((w) => w.t >= fromMs), charge: this.sleep.charge.filter((c) => c.t >= fromMs),
    };
    this.samples = this.samples.filter((s) => s.t >= fromMs);
    this.events = this.events.filter((e) => e.t >= fromMs);
    this.anomalies = this.anomalies.filter((a) => a.t >= fromMs);
    for (const [id, a] of this.asks) if (a.until < fromMs) this.asks.delete(id);
    for (const [day, d] of this.settled) {
      if (d.last < fromMs) { this.settled.delete(day); this.dayRecs.delete(day); continue; }
      if (d.first >= fromMs) continue;
      const samples = d.samples.filter((x) => x.t >= fromMs);
      this.settled.set(day, { ...d, samples, first: samples[0]?.t ?? fromMs });
      this.dayRecs.delete(day);
    }
  }

  /**
   * Thins every day that ended before today and lets its full readings go, keeping only those a closer look shows: from a few
   * minutes before one starts to a couple of hours after. Readings that arrive late for a settled day still count towards it.
   */
  settle(now: number) {
    const today = startOfDay(now);
    const looks = [...this.anomalies.map((a) => [a.t - LEAD_MS, a.t + LOOK_KEEP_MS] as const), ...[...this.asks.values()].map((a) => [a.from, a.until + 60_000] as const)];
    const near = (t: number) => looks.some(([a, b]) => t >= a && t <= b);
    const byDay = new Map<number, BackgroundSample[]>();
    for (const x of this.samples) {
      const day = startOfDay(x.t);
      if (day >= today) continue;
      const settled = this.settled.get(day);
      if (settled && x.t <= settled.last) continue;
      (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(x);
    }
    if (!byDay.size) return;
    for (const [day, list] of byDay) {
      const had = this.settled.get(day);
      const all = sorted(had ? [...had.samples as BackgroundSample[], ...list] : list);
      const thin = thinned(all, day, day + DAY);
      this.settled.set(day, { day, first: all[0].t, last: all[all.length - 1].t, samples: thin.samples, intervalMs: thin.intervalMs });
      this.dayRecs.delete(day);
    }
    this.samples = this.samples.filter((x) => startOfDay(x.t) >= today || near(x.t));
  }

  /**
   * The recorder's events, cleaned and labelled: problems kept apart from info events (power, updates and installs) so a busy
   * week of sleep and wake can't push out a crash. An info event Rig can't name is left out: it isn't a problem.
   */
  cleanEvents(): { problems: PCEvent[]; info: PCEvent[] } {
    const info = cleanEvents(this.events.filter((e) => e.level === "info"), BACKGROUND_INFO_MAX).filter((e) => e.kind === "power" || e.kind === "change");
    return { problems: cleanEvents(this.events.filter((e) => e.level !== "info")), info };
  }
}

/** The recorder's last readings (RecorderLink.recent) as snapshots, oldest first. */
export function recentReadings(lines: unknown[]): Snapshot[] {
  const log = new BackgroundLog();
  log.ingest(lines);
  return sorted(log.samples).map((s) => ({ at: s.t, elevated: true, sensors: log.sensors.map((x, i) => ({ ...x, value: s.all?.[i] ?? null })) }));
}

const sorted = <T extends { t: number }>(xs: T[]) => [...xs].sort((a, b) => a.t - b.t);
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** One recording for each closer look, and one for each day, newest first. Settles the days that are over first (see BackgroundLog.settle). */
export function backgroundRecordings(log: BackgroundLog, pcId: string, limits: Limits, now: number): Recording[] {
  log.settle(now);
  const samples = sorted(log.samples);
  const events = oneEach(cleanEvents(log.events.filter((e) => e.level !== "info"), 1000));
  const out: Recording[] = [];

  // Closer looks: from a few minutes before what started it to the last reading taken up close. Ones that overlap are one.
  let open: { from: number; to: number; texts: string[]; at: number } | null = null;
  const close = () => {
    if (!open) return;
    const { from, to, texts, at } = open;
    out.push(make(`bg-a-${at}`, texts[0] + (texts.length > 1 ? `, and ${texts.length - 1} more` : ""), from, to, samples.filter((s) => s.t >= from && s.t <= to), events, pcId, limits, at, log.sensors));
    open = null;
  };
  for (const a of sorted(log.anomalies)) {
    let to = a.t;
    for (const s of samples) { if (s.t < a.t) continue; if (!s.detail && s.t > a.t + 10_000) break; to = s.t; }
    to = Math.max(to, Math.min(now, a.t + 60_000));
    if (open && a.t <= open.to + 30_000) { open.to = Math.max(open.to, to); open.texts.push(a.text); continue; }
    close();
    open = { from: a.t - LEAD_MS, to, texts: [a.text], at: a.t };
  }
  close();

  // A day at a time, in the person's own days, with readings thinned to what a recording holds. Finished days were thinned once,
  // and their recordings are made again only when an event in them or the limits change.
  const label = (day: number) => `Background log for ${new Date(day).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}`;
  const limitsKey = JSON.stringify(limits);
  for (const [day, d] of log.settled) {
    if (!d.samples.length) continue;
    const inside = events.filter((e) => e.t >= d.first - 60_000 && e.t <= d.last + 60_000);
    const key = `${limitsKey}|${pcId}|${d.first}|${d.last}|${d.samples.length}|${inside.length}|${inside.map((e) => e.t).join()}|${log.sensors.length}`;
    let got = log.dayRecs.get(day);
    if (got?.key !== key) log.dayRecs.set(day, (got = { key, rec: make(`bg-d-${dayId(day)}`, label(day), d.first, d.last, d.samples, inside, pcId, limits, day, log.sensors, d.intervalMs, true) }));
    out.push(got.rec);
  }
  const byDay = new Map<number, BackgroundSample[]>();
  for (const s of samples) {
    const k = startOfDay(s.t);
    if (log.settled.has(k)) continue;
    (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(s);
  }
  for (const [day, list] of byDay) {
    const thin = thinned(list, day, day + DAY);
    out.push(make(`bg-d-${dayId(day)}`, label(day), list[0].t, list[list.length - 1].t, thin.samples, events, pcId, limits, day, log.sensors, thin.intervalMs, true));
  }
  return out.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
}

const dayId = (t: number) => { const d = new Date(t); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };

/** At most 360 readings for a day: each stretch keeps its highest temperatures and loads, and the busiest apps from its busiest reading. */
export function thinned(list: BackgroundSample[], from: number, to: number, max = 360): { samples: RecordingSample[]; intervalMs: number } {
  const base = 30_000;
  if (list.length <= max) return { samples: list.map(strip), intervalMs: base };
  const width = Math.ceil((to - from) / max / 1000) * 1000;
  const buckets = new Map<number, BackgroundSample[]>();
  for (const s of list) { const k = Math.floor((s.t - from) / width); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(s); }
  const keys = ["cpu", "gpu", "cpuLoad", "gpuLoad", "mem", "fan"] as const;
  const samples = [...buckets.values()].map((b) => {
    const out: RecordingSample = { t: b[0].t };
    for (const k of keys) {
      const vs = b.map((s) => s[k]).filter((v): v is number => v != null);
      if (vs.length) out[k] = Math.max(...vs); else if (b.some((s) => s[k] === null)) out[k] = null;
    }
    const busiest = b.filter((s) => s.top).sort((x, y) => (y.cpuLoad ?? 0) - (x.cpuLoad ?? 0))[0];
    if (busiest?.top) out.top = busiest.top;
    // Every other sensor keeps its highest reading in the stretch too, so a spike still shows.
    const width = Math.max(0, ...b.map((s) => s.all?.length ?? 0));
    if (width) {
      const all: (number | null)[] = new Array(width).fill(null);
      for (const s of b) s.all?.forEach((v, i) => { if (v != null && (all[i] == null || v > all[i]!)) all[i] = v; });
      out.all = all;
    }
    return out;
  });
  return { samples, intervalMs: width };
}

function strip(s: BackgroundSample): RecordingSample { const { detail: _d, ...rest } = s; return rest; }

function make(id: string, reason: string, from: number, to: number, samples: RecordingSample[], events: PCEvent[], pcId: string, limits: Limits, created: number, sensors: SensorRef[], intervalMs = 5000, daily = false): Recording {
  // Events a minute either side: Windows writes some a little after the fact.
  const inside = events.filter((e) => e.t >= from - 60_000 && e.t <= to + 60_000);
  const span = Math.max(0, to - from);
  const minutes = daily ? Math.max(60, Math.round(span / 3_600_000) * 60) : Math.max(1, Math.round(span / 60_000));
  const r: Recording = {
    id, reason, question: "", minutes, capture: captureKinds, by: "rig", createdAt: new Date(created).toISOString(),
    pcId, state: "done", intervalMs, startedAt: from, endsAt: to, finishedAt: to, sampleCount: samples.length, eventCount: inside.length,
    samples: samples.map(strip), events: inside, background: true,
  };
  if (r.samples.some((x) => x.all)) r.sensors = sensors.slice();
  r.headline = summarise(r, limits).headline;
  return r;
}

export const isBackground = (id: string) => id.startsWith("bg-");
