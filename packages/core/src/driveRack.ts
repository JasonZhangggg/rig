// How Storage's rack draws each drive: which body it has, how full, and in what order.
import type { DriveMap } from "./model";

/** M.2 stick, a short one, 2.5 inch, 3.5 inch, a drive on a USB cable, a USB stick. */
export type DriveShape = "m2" | "short" | "s25" | "s35" | "usb" | "stick";

/** USB sticks and drives both say little of themselves. Past this size it's a drive on a cable. */
const STICK_GB = 300;
/** `form` is the maker's, or what the drive says: "2.5 inch", "M.2". */
export function driveShape(d: Pick<DriveMap, "media" | "external" | "optane" | "sizeGb">, form?: string): DriveShape {
  if (d.external) return d.media === "unknown" && d.sizeGb < STICK_GB ? "stick" : "usb";
  if (d.optane === "module") return "short";
  if (d.media === "nvme" || /M\.2/.test(form ?? "")) return "m2";
  if (d.media === "hdd") return /2\.5/.test(form ?? "") ? "s25" : "s35";
  return "s25";
}

const room = (d: DriveMap) => ({ free: d.freeGb ?? d.fills.find((f) => f.kind === "free")?.gb ?? 0, all: d.fills.reduce((n, f) => n + f.gb, 0) });
/** How much of it is used, 0 to 1. Undefined for one that holds no files: a new drive, or a cache. */
export function driveFill(d: DriveMap): number | undefined {
  const { free, all } = room(d);
  return d.blank || d.optane === "module" || !(all > 0) ? undefined : Math.min(1, Math.max(0, (all - free) / all));
}
/** Under 10% free: a drive slows down, and Windows starts to complain. */
export const isTight = (d: DriveMap) => (driveFill(d) ?? 0) > 0.9;

/** Each drive's place in the list, one that's failing first. */
export const rackOrder = (drives: readonly DriveMap[]): number[] => {
  const failing = (i: number) => (drives[i].health.sev === "bad" ? 0 : 1);
  return drives.map((_, i) => i).sort((a, b) => failing(a) - failing(b) || a - b);
};
