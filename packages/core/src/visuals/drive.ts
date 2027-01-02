// "What's filling up my C: drive?": one drive's space by kind, from Rig's look through its folders, the same one the
// Storage page draws.

import { appLink } from "../appLink";
import { driveLetters } from "../driveCare";
import { driveMaps } from "../drives";
import { machineWord } from "../machineWord";
import type { DriveMap } from "../model";
import { spaceText } from "../space";
import { none, textOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import type { SpaceVisual } from "./types";
import { day, visualText } from "./words";

/** The biggest things named in each part. */
const TOP = 3;
/** Rig looks again every day, so an older look means the PC has been off or Rig closed. */
const OLD = 2 * 864e5;

/** The drives as the Storage page has them. Without them, what Windows says of each one's space. */
export const drivesOf = (d: VisualData): DriveMap[] => d.view.drives ?? (d.inventory ? driveMaps(d.inventory, null) : []);
export const sizeOf = (m: DriveMap) => m.fills.reduce((n, f) => n + f.gb, 0) || m.sizeGb;
export const freeOf = (m: DriveMap) => m.freeGb ?? m.fills.find((f) => f.kind === "free")?.gb ?? 0;
export const lettersOf = (m: DriveMap) => driveLetters(m).map((l) => `${l}:`).join(", ");

function build(input: VisualInput, d: VisualData): Built {
  // A drive with no volumes has no space to show, and an Optane module holds no files.
  const drives = drivesOf(d).filter((m) => m.volumes.length && sizeOf(m) > 0 && m.optane !== "module"), word = machineWord(d.view.kind);
  if (!drives.length) return none(`Rig hasn't read this ${word}'s drives yet. It does that when Rig is open on the ${word}.`);
  const asked = textOf(input.drive), letter = /^([a-z])\b/i.exec(asked)?.[1].toUpperCase();
  const m = asked ? drives.find((x) => !!letter && driveLetters(x).includes(letter)) : drives.reduce((a, b) => (freeOf(b) / sizeOf(b) < freeOf(a) / sizeOf(a) ? b : a));
  const all = drives.map((x) => `${lettersOf(x) || x.model}, ${spaceText(freeOf(x))} free of ${spaceText(sizeOf(x))}`).join("; ");
  if (!m) return none(letter ? `This ${word} has no ${letter}: drive.` : "Rig couldn't tell which drive was meant.", `drive is a letter. The drives: ${all}.`);

  const looked = m.fills.some((f) => f.kind !== "other" && f.kind !== "free"), at = m.scannedAt ? Date.parse(m.scannedAt) : NaN;
  const note = looked ? (d.now - at > OLD ? `Rig last looked through this drive on ${day(at, d)}.` : undefined)
    : m.scanning ? "Rig is looking through this drive now, so it can't say yet what's using the space. Ask again in a few minutes."
    : `Rig hasn't looked through this drive yet, so it can't say what's using the space. It does that in the background while Rig is open on the ${word}. To start it now, open the drive in Storage and press Measure again.`;
  const visual: SpaceVisual = {
    kind: "space", title: lettersOf(m) ? `${lettersOf(m)} drive` : m.model, ...(lettersOf(m) ? { sub: m.model } : {}), total: sizeOf(m), free: freeOf(m),
    parts: m.fills.filter((f) => f.kind !== "free" && f.gb > 0).map((f) => ({
      name: !looked ? "In use" : f.kind === "other" ? "Everything else" : f.label, gb: f.gb,
      ...(f.top?.length ? { top: f.top.slice(0, TOP).map((t) => ({ name: t.name, gb: t.gb })) } : {}),
    })),
    ...(note ? { note } : {}),
    open: appLink({ kind: "part", part: "ssd", tab: "drives" }),
  };
  return { visual, says: `${visualText(visual, d)}${drives.length > 1 ? `\nAll the drives: ${all}.` : ""}` };
}

export const drive: VisualKind = {
  what: "drive",
  answers: "What's filling up my C: drive? How full is my drive? (One drive and what takes its space. To list every drive, use table.)",
  fields: ["drive"],
  takes: "drive: its letter, like C. Leave out for the fullest one.",
  build,
};
