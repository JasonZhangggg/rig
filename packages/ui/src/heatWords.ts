import { HOT_MARGIN, hotFrom, runsHot, type PC } from "@rig/core";

/**
 * How a close-up says a temperature, from the line Rig's own findings warn at (`hot`, HOT_MARGIN under the limit unless
 * given; Infinity where the limit is only a guess): amber (`look`) only once it's near its limit. The 3D views' colors
 * run on their own scale (heatLevel in heat.ts).
 */
export function heatWords({ temp, limit, hot = hotFrom(limit) }: { temp: number; limit: number; hot?: number }): { text: string; look: boolean } {
  if (temp >= hot) return { text: temp >= limit ? "At its limit" : "Near its limit", look: true };
  const line = Number.isFinite(hot) ? hot : hotFrom(limit);
  if (temp < line - HOT_MARGIN) return { text: "Well within its limit", look: false };
  return { text: temp < limit ? "Warm, within its limit" : "Warm", look: false };
}

/** Where the processor counts as hot from now: never while it works hard at a limit it's built to run at, as Home and Logs say, unless Things to look at flags it. */
export function cpuHotFrom(pc: Pick<PC, "kind" | "issues" | "parts">): number {
  const cpu = pc.parts?.cpu;
  if (!cpu?.limit) return Infinity;
  const asBuilt = !runsHot(cpu.limit, cpu.limit, { cpu: cpu.name, kind: pc.kind, load: cpu.load }) && !pc.issues?.some((i) => i.id === "cpu-hot");
  return asBuilt ? Infinity : hotFrom(cpu.limit, cpu.limitGuess);
}
