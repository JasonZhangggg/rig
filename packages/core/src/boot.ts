// How long Windows takes to start, from Windows' own start-up records (event 100 in Diagnostics-Performance), which
// the helper reads into the facts (helper/RigHelper/Boots.cs). Windows only times some starts, so a PC can have none.

/** One start Windows timed: when it finished, the whole time, and its two parts, in milliseconds. */
export interface BootTime {
  t: number;
  ms: number;
  /** Until the desktop showed and could be used. */
  mainMs?: number;
  /** After the desktop showed, until the PC settled down. */
  postMs?: number;
}

export interface BootSummary {
  /** The newest start Windows timed. */
  last: BootTime;
  /** The middle of the last few starts, so one slow start after an update doesn't count as the usual. */
  typicalMs: number;
  /** The same for the time until the desktop showed, when Windows recorded it. */
  typicalDesktopMs?: number;
  /** How many starts the typical times come from. */
  count: number;
}

/** How many of the newest starts the typical time comes from. */
export const BOOT_TYPICAL_OF = 5;
/** A desktop slower than this most starts is worth a look. */
export const BOOT_SLOW_DESKTOP_MS = 45_000;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/** Only well-formed starts, newest first. */
export function cleanBoots(boots: readonly BootTime[] | undefined): BootTime[] {
  return (boots ?? []).filter((b) => Number.isFinite(b.t) && Number.isFinite(b.ms) && b.ms > 0).sort((a, b) => b.t - a.t);
}

export function bootSummary(boots: readonly BootTime[] | undefined): BootSummary | undefined {
  const list = cleanBoots(boots);
  if (!list.length) return undefined;
  const recent = list.slice(0, BOOT_TYPICAL_OF);
  const desk = recent.map((b) => b.mainMs).filter((x): x is number => x != null && x > 0);
  return { last: list[0], typicalMs: median(recent.map((b) => b.ms)), ...(desk.length ? { typicalDesktopMs: median(desk) } : {}), count: recent.length };
}

/** "38 seconds", "1 minute 12 seconds", "14 minutes". */
export function durationWords(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} ${s === 1 ? "second" : "seconds"}`;
  const m = Math.floor(s / 60), r = s % 60;
  const mins = `${m} ${m === 1 ? "minute" : "minutes"}`;
  return m >= 10 || r === 0 ? mins : `${mins} ${r} ${r === 1 ? "second" : "seconds"}`;
}

/** One line for a person: how long a start usually takes to reach the desktop, or in all. */
export function bootLine(s: BootSummary): string {
  return s.typicalDesktopMs != null
    ? `Windows usually takes ${durationWords(s.typicalDesktopMs)} to reach the desktop`
    : `Windows usually takes ${durationWords(s.typicalMs)} to start`;
}

/** The starts that finished in a time window, for comparing before and after a change. */
export function bootsBetween(boots: readonly BootTime[] | undefined, from: number, to: number): BootTime[] {
  return cleanBoots(boots).filter((b) => b.t >= from && b.t < to);
}
