// Each sensor's lowest, average and highest since Rig opened, and its last five minutes, for the Sensors tab. Fed with every
// snapshot as it comes in and kept in memory only: nothing is stored, and closing Rig or Reset starts it over. The website
// has none, because a PC sends it a reading now and then, not every two seconds.

import type { Snapshot } from "./telemetry";

/** How far back the line goes, and how many readings that is at one every two seconds. */
export const TRACE_MS = 5 * 60_000;
const KEEP = 150;
/** The most one reading counts for in an average. While Rig's window is hidden they come a minute apart, and nobody measured a longer gap. */
const MOST_MS = 90_000, FIRST_MS = 2_000;

export interface SensorTrace {
  min: number;
  /** Over time, so a busy hour with few readings counts as an hour. */
  avg: number;
  max: number;
  /** How many readings are behind them. */
  count: number;
  /** The last five minutes, oldest first. `v` is null where the sensor gave nothing. */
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

interface Line { min: number; max: number; sum: number; ms: number; count: number; v: Float32Array }

/** Bounded: 150 numbers a sensor, whatever the time. */
export class TraceKeeper implements SensorTraces {
  since: number | null = null;
  private lines = new Map<string, Line>();
  /** When each kept reading was taken, a ring the sensors' own rings line up with. */
  private times = new Float64Array(KEEP);
  private next = 0;
  private kept = 0;
  private last: number | null = null;
  private listeners = new Set<() => void>();
  private said = new Map<string, Map<number, string>>();

  add(s: Pick<Snapshot, "at" | "sensors">): void {
    // The same reading twice, or a clock set back: the line starts over, and what was counted stays.
    if (this.last != null && s.at === this.last) return;
    if (this.last != null && s.at < this.last) { this.kept = 0; this.last = null; }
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
      if (!l) this.lines.set(x.id, l = { min: x.value, max: x.value, sum: 0, ms: 0, count: 0, v: new Float32Array(KEEP).fill(NaN) });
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
    if (!l) return undefined;
    const points: SensorTrace["points"] = [];
    for (let i = this.kept; i > 0; i--) {
      const at = (this.next - i + KEEP) % KEEP, t = this.times[at], v = l.v[at];
      if (this.last! - t < TRACE_MS) points.push({ t, v: Number.isNaN(v) ? null : v });
    }
    return { min: l.min, avg: l.sum / l.ms, max: l.max, count: l.count, points };
  }

  words(id: string, value: number | null): string | undefined { return value === null ? undefined : this.said.get(id)?.get(value); }

  reset(): void {
    this.lines.clear();
    this.kept = 0;
    this.since = this.last = null;
    this.tell();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private tell() { for (const fn of [...this.listeners]) fn(); }
}
