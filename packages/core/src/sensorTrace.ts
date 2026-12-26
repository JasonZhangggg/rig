// Each sensor's lowest, average and highest since Rig opened, and its last five minutes, for the Sensors tab. Fed with every
// snapshot as it comes in and kept in memory only: nothing is stored, and closing Rig or Reset starts it over. The website
// has none, because a PC sends it a reading now and then, not every second.

import type { Snapshot } from "./telemetry";

/** How far back the line goes, and how many readings that is at one a second, with a few to spare for ones that came late. */
export const TRACE_MS = 5 * 60_000;
const KEEP = 310;
/** The most one reading counts for in an average. While Rig's window is hidden they come a minute apart, and nobody measured a longer gap. */
const MOST_MS = 90_000, FIRST_MS = 1_000;
/** Longer than this with no reading, and the line breaks: nobody knows what the sensor did then. */
export const TRACE_GAP_MS = 15_000;
/** An earlier reading this close to one Rig took itself says nothing new. */
const NEAR_MS = 2_500;

export interface SensorTrace {
  min: number;
  /** Over time, so a busy hour with few readings counts as an hour. */
  avg: number;
  max: number;
  /** How many readings are behind them. */
  count: number;
  /** The last five minutes, oldest first. `v` is null where the sensor gave nothing, and once in a stretch with no readings. */
  points: { t: number; v: number | null }[];
}

/** What a client gives a page (RigClient.traces). */
export interface SensorTraces {
  /** When it began: Rig's first reading, or the last Reset. Null before the first. */
  readonly since: number | null;
  /** One sensor's, by its id (Reading.id). Undefined until it has given a value. */
  get(id: string): SensorTrace | undefined;
  /** What a sensor that answers in words said at a value it had: a trace keeps only the number. */
  words(id: string, value: number | null): string | undefined;
  /** Starts every sensor over, as GPU-Z's Reset does. */
  reset(): void;
  /** Called after each new reading and after a reset. Returns a stop function. */
  subscribe(fn: () => void): () => void;
}

/** `made`: what `get` gave for the reading `at`, so a page that asks again before the next one gets the same. */
interface Line { min: number; max: number; sum: number; ms: number; count: number; v: Float32Array; made?: { at: number; trace: SensorTrace } }
const newLine = (): Line => ({ min: Infinity, max: -Infinity, sum: 0, ms: 0, count: 0, v: new Float32Array(KEEP).fill(NaN) });
type Taken = Pick<Snapshot, "at" | "sensors">;

/** Bounded: 310 numbers a sensor, whatever the time. */
export class TraceKeeper implements SensorTraces {
  since: number | null = null;
  private lines = new Map<string, Line>();
  /** When each kept reading was taken, a ring the sensors' own rings line up with. */
  private times = new Float64Array(KEEP);
  private next = 0;
  private kept = 0;
  private last: number | null = null;
  /** Goes up with everything that changes a line. */
  private turn = 0;
  /** The last reading before a Reset: nothing from before it comes back. */
  private floor = -Infinity;
  private listeners = new Set<() => void>();
  private said = new Map<string, Map<number, string>>();

  /**
   * Readings taken before Rig's own, as the background recorder held them, put where the lines have none: in front of the
   * first, or in the time the window was hidden. Only the lines get them. The lowest, average and highest are Rig's own, since
   * it opened.
   */
  before(readings: readonly Taken[]): void {
    const now = this.last ?? Math.max(...readings.map((r) => r.at));
    const own = Array.from({ length: this.kept }, (_, i) => (this.next - this.kept + i + KEEP) % KEEP).map((at) => ({ t: this.times[at], at }));
    const fresh = readings.filter((r) => r.at > this.floor && r.at < now + 1 && now - r.at < TRACE_MS && !own.some((o) => Math.abs(o.t - r.at) < NEAR_MS));
    if (!fresh.length) return;
    const all = [...own.map((o) => ({ ...o, from: null })), ...fresh.map((r) => ({ t: r.at, at: -1, from: r }))].sort((a, b) => a.t - b.t).slice(-KEEP);
    const was = new Map([...this.lines].map(([id, l]) => [id, l.v]));
    for (const l of this.lines.values()) l.v = new Float32Array(KEEP).fill(NaN);
    this.times = new Float64Array(KEEP);
    all.forEach((x, i) => {
      this.times[i] = x.t;
      if (!x.from) { for (const [id, v] of was) this.lines.get(id)!.v[i] = v[x.at]; return; }
      for (const s of x.from.sensors) {
        if (s.value == null || !Number.isFinite(s.value)) continue;
        let l = this.lines.get(s.id);
        if (!l) this.lines.set(s.id, l = newLine());
        l.v[i] = s.value;
      }
    });
    this.next = all.length % KEEP;
    this.kept = all.length;
    this.tell();
  }

  add(s: Taken): void {
    // The same reading twice, or a clock set back: the line starts over, and what was counted stays.
    if (this.last != null && s.at === this.last) return;
    if (this.last != null && s.at < this.last) { this.kept = 0; this.last = null; this.floor = -Infinity; }
    const ms = this.last == null ? FIRST_MS : Math.min(s.at - this.last, MOST_MS);
    this.since ??= s.at;
    this.last = s.at;
    const at = this.next;
    this.times[at] = s.at;
    for (const l of this.lines.values()) l.v[at] = NaN;
    for (const x of s.sensors) {
      if (x.value == null || !Number.isFinite(x.value)) continue;
      if (x.text !== undefined) { let w = this.said.get(x.id); if (!w) this.said.set(x.id, w = new Map()); w.set(x.value, x.text); }
      let l = this.lines.get(x.id);
      if (!l) this.lines.set(x.id, l = newLine());
      if (x.value < l.min) l.min = x.value;
      if (x.value > l.max) l.max = x.value;
      l.sum += x.value * ms;
      l.ms += ms;
      l.count++;
      l.v[at] = x.value;
    }
    this.next = (at + 1) % KEEP;
    this.kept = Math.min(KEEP, this.kept + 1);
    this.tell();
  }

  get(id: string): SensorTrace | undefined {
    const l = this.lines.get(id);
    if (!l?.count) return undefined;
    if (l.made?.at === this.turn) return l.made.trace;
    const points: SensorTrace["points"] = [];
    let before = 0;
    for (let i = this.kept; i > 0; i--) {
      const at = (this.next - i + KEEP) % KEEP, t = this.times[at], v = l.v[at];
      if (this.last! - t >= TRACE_MS) continue;
      // The recorder keeps only some sensors, so the others' lines start where they do.
      if (Number.isNaN(v) && !points.length) continue;
      if (points.length && t - before > TRACE_GAP_MS) points.push({ t: before + 1, v: null });
      points.push({ t, v: Number.isNaN(v) ? null : v });
      before = t;
    }
    const trace = { min: l.min, avg: l.sum / l.ms, max: l.max, count: l.count, points };
    l.made = { at: this.turn, trace };
    return trace;
  }

  words(id: string, value: number | null): string | undefined { return value === null ? undefined : this.said.get(id)?.get(value); }

  reset(): void {
    this.lines.clear();
    this.kept = 0;
    this.floor = this.last ?? this.floor;
    this.since = this.last = null;
    this.tell();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private tell() { this.turn++; for (const fn of [...this.listeners]) fn(); }
}
