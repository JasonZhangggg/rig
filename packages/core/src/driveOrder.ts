// How full a drive is, and the order Storage lists them in.
import type { DriveMap } from "./model";

const room = (d: DriveMap) => ({ free: d.freeGb ?? d.fills.find((f) => f.kind === "free")?.gb ?? 0, all: d.fills.reduce((n, f) => n + f.gb, 0) });
/** How much of it is used, 0 to 1. Undefined for one that holds no files: a new drive, or a cache. */
export function driveFill(d: DriveMap): number | undefined {
  const { free, all } = room(d);
  return d.blank || d.optane === "module" || !(all > 0) ? undefined : Math.min(1, Math.max(0, (all - free) / all));
}
/** Under 10% free: a drive slows down, and Windows starts to complain. */
export const isTight = (d: DriveMap) => (driveFill(d) ?? 0) > 0.9;

/** Each drive's place in the list, one that's failing first. */
export const driveOrder = (drives: readonly DriveMap[]): number[] => {
  const failing = (i: number) => (drives[i].health.sev === "bad" ? 0 : 1);
  return drives.map((_, i) => i).sort((a, b) => failing(a) - failing(b) || a - b);
};
