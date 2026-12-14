// The processor as it runs now, for its close-up: each core's load, and its clock and temperature where the chip reports
// them per core, with the fastest clock now beside the chip's base speed and a line on how the work is spread.
import type { Reading } from "./model";
import { coreLoad, coresOf } from "./sensors";

export interface CpuCoreNow {
  /** "Core 3", "P-core 3", "E-core 1". */
  label: string;
  /** What fits in a cell: "3", "P3", "E1". */
  short: string;
  /** Percent busy now, 0 to 100. Null when the chip doesn't say for this core. */
  load: number | null;
  /** °C now, on chips that read each core (Intel's). */
  temp?: number;
  /** MHz now. */
  mhz?: number;
}

export interface CpuLive {
  cores: CpuCoreNow[];
  /** The fastest core's clock now, MHz. */
  mhz?: number;
  /** The chip's base (rated) speed, MHz, when known. Cores boost above it, so it is no ceiling. */
  baseMhz?: number;
  /** A line on how the work is spread across the cores, when there's something worth saying. */
  spread?: string;
}

const round = (v: number | null | undefined) => (v == null ? undefined : Math.round(v));

/**
 * How the processor runs now, from its readings. One core far busier than the rest is how games and most apps run;
 * every core busy is long work like a video export. Anything in between needs no comment.
 */
export function cpuLive(readings: readonly Reading[], opts: { baseMhz?: number } = {}): CpuLive {
  const cores: CpuCoreNow[] = coresOf(readings).map((c) => {
    const load = coreLoad(c);
    const temp = round(c.temp?.value);
    const mhz = round(c.clock?.value);
    return {
      label: c.label, short: c.label.replace(/^([PE])-core (\d+)$/, "$1$2").replace(/^Core (\d+)$/, "$1"),
      load: load == null ? null : Math.round(Math.min(100, Math.max(0, load))),
      ...(temp !== undefined ? { temp } : {}), ...(mhz !== undefined ? { mhz } : {}),
    };
  });
  const clocks = cores.map((c) => c.mhz).filter((m): m is number => m !== undefined);
  const loads = cores.map((c) => c.load).filter((l): l is number => l !== null);
  let spread: string | undefined;
  if (loads.length >= 4) {
    const sorted = [...loads].sort((a, b) => b - a);
    const rest = sorted.slice(1).reduce((a, b) => a + b, 0) / (sorted.length - 1);
    if (sorted.at(-1)! >= 85) spread = "Every core is busy, as with a video export or a big install.";
    else if (sorted[0] >= 80 && rest <= 35) spread = "One core does most of the work, which is how games and most apps run. A core's speed matters more here than how many there are.";
  }
  return {
    cores,
    ...(clocks.length ? { mhz: Math.max(...clocks) } : {}),
    ...(opts.baseMhz ? { baseMhz: opts.baseMhz } : {}),
    ...(spread ? { spread } : {}),
  };
}
