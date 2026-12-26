// What Storage's list, its picked drive and the parts list all say about a drive: its letters, where it sits, its space.
import { useMemo } from "react";
import { drivesNow, spaceText, type DriveMap, type DriveNow } from "@rig/core";
import { heatWords, lastOnly } from "../../heatWords";
import { useAppSelector } from "../../state";
import { useBoardShape } from "../board/boardStage";

/** How each kind of drive connects, which says where to look for it in the PC. */
const kindName: Record<DriveMap["media"], string> = { nvme: "M.2 NVMe SSD", ssd: "SATA SSD", hdd: "SATA hard drive", unknown: "Drive" };
/** Past this share used, the used part of a drive's bar needs a look. */
const FULL = 0.9;

export const freeOf = (d: DriveMap) => d.freeGb ?? d.fills.find((f) => f.kind === "free")?.gb ?? 0;
export const totalOf = (d: DriveMap) => d.fills.reduce((n, f) => n + f.gb, 0) || d.sizeGb;
export const usedOf = (d: DriveMap) => d.usedGb ?? totalOf(d) - freeOf(d);
export const isFull = (d: DriveMap) => totalOf(d) > 0 && usedOf(d) / totalOf(d) > FULL;

/** A drive's detail, by Windows' disk number where Rig knows it, so a finding about one opens it too. */
export const driveDetail = (d: DriveMap, i: number) => `drive:${d.disk ?? `at-${i}`}`;

/** "C:", or "D:, E:" for a drive with two. Empty for one Windows gave no letter. */
export const lettersOf = (d: DriveMap) => d.volumes.map((v) => v.match(/^[A-Z]:/i)?.[0].toUpperCase()).filter(Boolean).join(", ");

/** "FireCuda 520": without its size, which stands over it. One with no other name keeps it: "4 TB hard drive". */
export const briefName = (d: DriveMap, now?: DriveNow) => { const s = now?.short ?? d.model; return s.replace(/(?<=\S) \d+(\.\d+)? ?[GT]B(?=$| \(| in )/, ""); };

/** What the person or Windows named them: "Windows", "Data". */
export const labelsOf = (d: DriveMap) => d.volumes.map((v) => v.replace(/^[A-Z]:\s*/i, "")).filter(Boolean).join(", ");

/** How it connects, and with `now` where it sits: "M.2 NVMe SSD, slot M2_1". */
export function kindOf(d: DriveMap, now?: DriveNow): string {
  if (d.external) return `USB ${d.media === "hdd" ? "hard drive" : d.media === "unknown" ? "drive" : "SSD"}`;
  if (now?.slot === "Drive bay") return `${kindName[d.media]}, in the drive bay`;
  if (!now?.slot || /slot/i.test(now.slot)) return kindName[d.media];
  return `${kindName[d.media]}, ${now.offBoard ? "" : "slot "}${now.slot}`;
}

/** The Storage page's verdict: free space across the drives, and whether they're healthy. "2.6 TB free of 5.6 TB, both drives healthy". */
export function drivesLine(all: DriveMap[]) {
  // An Optane cache module holds no files, so it's left out of the space. It's still a drive in the list, so its health counts.
  const drives = all.filter((d) => d.optane !== "module");
  // A new drive that isn't set up has no space to count yet; it's named at the end instead.
  const fresh = drives.filter((d) => d.blank).length;
  const set = drives.filter((d) => !d.blank);
  const free = set.reduce((n, d) => n + freeOf(d), 0), total = set.reduce((n, d) => n + totalOf(d), 0);
  const sick = all.filter((d) => d.health.sev === "warn" || d.health.sev === "bad");
  // A drive that gives no health reading (many USB ones) isn't sick, and isn't called healthy either.
  const unread = all.filter((d) => d.health.sev === "info").length, well = all.length - unread;
  const health = !sick.length && unread ? (well ? `${well === 1 ? "1 drive" : `${well} drives`} healthy, ${unread} with no health reading` : "no health reading")
    : sick.length ? `${sick.length === 1 ? sick[0].model : `${sick.length} drives`} ${sick.length === 1 ? "needs" : "need"} a look`
    : all.length === 1 ? "healthy" : all.length === 2 ? "both drives healthy" : `all ${all.length} drives healthy`;
  return `${spaceText(free)} free of ${spaceText(total)}, ${health}${fresh ? `, ${fresh === 1 ? "a new drive" : `${fresh} new drives`} to set up` : ""}`;
}

/** Each drive as it is now: its slot, heat and link. By its place in the list. */
export function useDrivesNow(): Map<number, DriveNow> {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const board = useBoardShape();
  return useMemo(() => new Map(drivesNow(drives ?? [], board).map((d) => [d.index, d])), [drives, board]);
}

/** Whether a drive is warm enough to say so. Not from an old reading. */
export function useWarm(): (now?: DriveNow) => boolean {
  const last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  return (now) => now?.temp != null && !last && heatWords({ temp: now.temp, limit: now.limit }).look;
}
