import { EASE, HOT_MARGIN, hotFrom, runsHot, type Part, type PC } from "@rig/core";

/**
 * How a close-up says a temperature, from the line Rig's own findings warn at (`hot`, HOT_MARGIN under the limit unless
 * given; past the limit where that's only a guess, or Infinity): amber (`look`) only once it's near its limit, or hotter
 * than any part like it should be. The 3D views' colors
 * run on their own scale (heatLevel in heat.ts).
 */
export function heatWords({ temp, limit, hot = hotFrom(limit) }: { temp: number; limit: number; hot?: number }): { text: string; look: boolean } {
  const own = hot <= limit;
  if (temp >= hot) return { text: !own ? "Hotter than it should be" : temp >= limit ? "At its limit" : "Near its limit", look: true };
  const line = own ? hot : hotFrom(limit);
  if (temp < line - HOT_MARGIN) return { text: "Well within its limit", look: false };
  return { text: temp < limit ? "Warm, within its limit" : "Warm", look: false };
}

/** No reading is coming in, because they paused or the PC is off: what a close-up shows is the last one, not how warm it is now. */
export const lastOnly = (pc: Partial<Pick<PC, "online" | "pausedSince">>) => pc.online === false || !!pc.pausedSince;

/**
 * The part that was hot at the last reading, for a PC whose readings stopped: its findings from live readings are gone
 * by then, so this goes by the temperature itself. A processor at a limit it's built to run at isn't hot, as when it's live.
 */
export function hotAtLast(pc: Pick<PC, "kind" | "parts"> & Partial<Pick<PC, "online" | "pausedSince">>): Part | undefined {
  if (!lastOnly(pc)) return undefined;
  return Object.entries(pc.parts ?? {}).find(([id, p]) => p.temp != null && !!p.limit && (p.warn
    || (id === "cpu" || id === "gpu" ? runsHot(p.temp, p.limit, { guess: p.limitGuess, ...(id === "cpu" ? { cpu: p.name, kind: pc.kind, load: p.load } : {}) }) : p.temp >= p.limit)))?.[1];
}

/**
 * The line a close-up counts as near the limit from (`hot`), as Things to look at has it: a little lower while one of
 * `findings` is up, so the two agree until it ends, and never from readings that stopped.
 */
export function hotNow(pc: Partial<Pick<PC, "online" | "pausedSince" | "issues">>, hot: number, ...findings: string[]): number {
  if (lastOnly(pc)) return Infinity;
  return pc.issues?.some((i) => findings.includes(i.id)) ? hot - EASE : hot;
}

/** Where the processor counts as hot from now: never while it works hard at a limit it's built to run at, as Home and Logs say, unless Things to look at flags it. */
export function cpuHotFrom(pc: Pick<PC, "kind" | "issues" | "parts"> & Partial<Pick<PC, "online" | "pausedSince">>): number {
  const cpu = pc.parts?.cpu;
  if (!cpu?.limit) return Infinity;
  const asBuilt = !runsHot(cpu.limit, cpu.limit, { cpu: cpu.name, kind: pc.kind, load: cpu.load }) && !pc.issues?.some((i) => i.id === "cpu-hot");
  return asBuilt ? Infinity : hotNow(pc, hotFrom(cpu.limit, cpu.limitGuess), "cpu-warm", "cpu-hot");
}
