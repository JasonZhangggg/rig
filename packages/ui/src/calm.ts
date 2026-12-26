// The numbers as the screens say them: the average of the last three seconds, so a clock or a load that flickers with every
// reading can be read. Only what flickers. Temperatures, sizes and fans are said as they come. The charts, the lowest and
// highest, alerts and everything Rig records keep every reading as it was.
import type { Reading } from "@rig/core";

const FLICKERS = new Set<Reading["type"]>(["clock", "load", "power", "throughput", "current", "voltage"]);
const OVER_MS = 3000;

export class Calm {
  private was = new Map<string, { t: number; v: number }[]>();

  /** The readings to say, from the ones taken at `t`. */
  of(readings: readonly Reading[], t: number): Reading[] {
    const next = new Map<string, { t: number; v: number }[]>();
    const out = readings.map((r) => {
      if (r.value == null || r.text !== undefined || !FLICKERS.has(r.type)) return r;
      const kept = [...(this.was.get(r.id) ?? []).filter((p) => p.t < t && t - p.t < OVER_MS), { t, v: r.value }];
      next.set(r.id, kept);
      // One that stopped or just came on is said at once: an average with 0 would show work it isn't doing.
      if (kept.length < 2 || r.value === 0 || kept.some((p) => p.v === 0)) return r;
      const p = 10 ** Math.max(1, (String(r.value).split(".")[1] ?? "").length);
      return { ...r, value: Math.round((kept.reduce((a, x) => a + x.v, 0) / kept.length) * p) / p };
    });
    this.was = next;
    return out;
  }
}
