// Setting up a brand-new empty drive: the native op `diskSetup`, made by the helper's own code
// (helper/RigHelper/DiskSetup.cs) through Windows' storage interface, the one Initialize-Disk, New-Partition and
// Format-Volume use. It is the one narrow door to those three: the rows for them in rules/commands.json stay on the never
// list, so a command Claude writes can still never partition or format anything.
//
// The op names the disk by Windows' number and pins it by its serial number. The helper reads the disk again when the card
// reads it, before it runs and inside the run itself, and refuses unless it is still that drive and still empty: no
// partitions (a reserved one Windows makes on its own aside), never set up or set up with nothing on it, not the drive
// Windows starts from, not a removable stick or card, and the size the card showed. A drive Windows calls never set up
// (RAW) must also show no file system or partition table of any kind at its start, like one from Linux or a Mac. Then it
// makes it GPT, one partition over the whole drive with a letter, and formats it with the name the person chose.
// There is nothing to undo: the drive was empty.

import type { NativeRule } from "./change";
import type { DriveMap } from "./model";
import { spaceText } from "./space";

export type DiskFs = "ntfs" | "exfat";

/** Setting up one empty drive. Everything else (what's checked, how it's made) is the helper's own code. */
export interface DiskSetupOp {
  name: "diskSetup";
  /** Windows' disk number, as Disk Management shows it. */
  disk: number;
  /** The drive's serial number as Windows reads it: the disk must still have it when Rig runs. */
  serial: string;
  /** Always GPT: every PC that runs Windows 10 or 11 reads it, and it has no 2 TB limit. */
  style: "gpt";
  fs: DiskFs;
  /** The name File Explorer shows, like "Data". May be empty. */
  label: string;
  /** The drive letter, one capital from D to Z. Left out: Windows gives the next free one. */
  letter?: string;
}

/** The longest name each file system takes. */
export const LABEL_MAX: Record<DiskFs, number> = { ntfs: 32, exfat: 11 };
export const FS_NAME: Record<DiskFs, string> = { ntfs: "NTFS", exfat: "exFAT" };

/** The words for each file system on the choices, one line each. */
export const FS_WHY: Record<DiskFs, string> = {
  ntfs: "Best for a drive that stays in this PC: games, apps and big files.",
  exfat: "For a drive you move between PCs or to a Mac. Some games won't install on it.",
};

/** A name's characters: printable ASCII without the ones Windows refuses in a drive's name. */
const LABEL = /^[\x20-\x7e]*$/;
const LABEL_BAD = /["*/:<>?\\|]/;
const SERIAL = /^[\x21-\x7e](?:[\x20-\x7e]{0,62}[\x21-\x7e])?$/;
const LETTER = /^[D-Z]$/;

export const DISK_SETUP_WORDS = {
  tier: "It sets up a drive from empty: Windows writes a new partition and file system on it.",
  checked: "Rig checked the drive is empty, and checks again right before it runs. It never sets up a drive with anything on it.",
  noUndo: "Nothing to undo: the drive was empty. To start over, Windows' Disk Management can delete the partition.",
  head: "This sets up the drive from empty, and there's nothing to undo.",
  chip: "Sets up a drive",
  word: "set up",
  noSerial: "Windows doesn't report this drive's serial number, so Rig can't be sure it would set up the right drive.",
} as const;

/** The op as the helper keeps it, or what is wrong with it. helper/RigHelper/DiskSetup.cs Parse gives the same answer. */
export function canonicalDiskSetup(raw: Record<string, unknown>): DiskSetupOp | string {
  const disk = raw.disk;
  if (typeof disk !== "number" || !Number.isInteger(disk) || disk < 0 || disk > 255) return "disk must be Windows' disk number, like 1.";
  const serial = typeof raw.serial === "string" ? raw.serial.trim() : "";
  if (!SERIAL.test(serial)) return `${DISK_SETUP_WORDS.noSerial} serial must be the drive's serial number as Windows reads it.`;
  if (raw.style !== undefined && raw.style !== "gpt") return "style must be gpt: Rig sets up a drive as GPT only.";
  if (raw.fs !== "ntfs" && raw.fs !== "exfat") return "fs must be ntfs or exfat.";
  if (raw.label !== undefined && typeof raw.label !== "string") return "label must be the drive's name.";
  const label = typeof raw.label === "string" ? raw.label.trim() : "";
  if (!LABEL.test(label) || LABEL_BAD.test(label)) return "The name can use letters, numbers, spaces and most punctuation, but not \" * / : < > ? \\ or |.";
  if (label.length > LABEL_MAX[raw.fs]) return `The name can be at most ${LABEL_MAX[raw.fs]} characters with ${FS_NAME[raw.fs]}.`;
  let letter: string | undefined;
  if (raw.letter !== undefined && raw.letter !== null && raw.letter !== "") {
    letter = typeof raw.letter === "string" ? raw.letter.trim().replace(/:$/, "").toUpperCase() : "";
    if (!LETTER.test(letter)) return "letter must be one drive letter from D to Z.";
  }
  return { name: "diskSetup", disk, serial, style: "gpt", fs: raw.fs, label, ...(letter ? { letter } : {}) };
}

// ----- What the helper reads (DiskSetup.cs Preview), one line -----

/** A volume on the disk as the helper reads it. */
export interface DiskVolume { letter: string | null; label: string; fs: string; freeGb: number; sizeGb: number }

/** The helper's one line on the disk, read. */
export interface DiskLine {
  disk: number;
  model: string;
  /** raw: never set up. gpt or mbr: set up with no partitions. set: it has a volume now. parts: partitions Rig doesn't describe. */
  state: "raw" | "gpt" | "mbr" | "set" | "parts";
  bytes: number;
  serial: string;
  volume?: DiskVolume;
}

const LINE = /^Disk (\d+) \((.*)\): (.+); (\d+) bytes; serial (.*)$/;
const VOLUME = /^(?:([A-Z]): )?"([^"]*)", ([A-Za-z0-9]+), ([\d.]+) GB free of ([\d.]+) GB$/;

/** "Disk 1 (Samsung SSD 990 EVO 1TB): not set up; 1000204886016 bytes; serial S7GC…": the line as its parts, or null. */
export function diskLine(text: string | undefined): DiskLine | null {
  const m = LINE.exec(text?.trim() ?? "");
  if (!m) return null;
  const [, n, model, said, bytes, serial] = m;
  const base = { disk: Number(n), model, bytes: Number(bytes), serial };
  if (said === "not set up") return { ...base, state: "raw" };
  if (said === "set up as GPT, no partitions") return { ...base, state: "gpt" };
  if (said === "set up as MBR, no partitions") return { ...base, state: "mbr" };
  const v = VOLUME.exec(said);
  if (v) return { ...base, state: "set", volume: { letter: v[1] ?? null, label: v[2], fs: v[3], freeGb: Number(v[4]), sizeGb: Number(v[5]) } };
  return { ...base, state: "parts" };
}

/** Windows' bytes in File Explorer's gigabytes. */
export const bytesGb = (bytes: number) => bytes / 1024 ** 3;

/** The state in a few words for the card: "Not set up", "E: Data, NTFS". */
export function diskStateWords(line: DiskLine | null): string | null {
  if (!line) return null;
  switch (line.state) {
    case "raw": return "Not set up";
    case "gpt": case "mbr": return "Empty, no partitions";
    case "set": return volumeWords(line.volume!);
    case "parts": return "Has partitions";
  }
}

/** "E: Data, NTFS" for a volume. */
export const volumeWords = (v: Pick<DiskVolume, "letter" | "label" | "fs">) =>
  `${v.letter ? `${v.letter}:` : "No letter,"} ${v.label ? `${v.label}, ` : ""}${v.fs}`;

/** What the op will make, in the card's words: "E: Data, NTFS", or "Next free letter" in place of one. */
export function plannedWords(op: Pick<DiskSetupOp, "letter" | "label" | "fs">): string {
  return `${op.letter ? `${op.letter}:` : "Next free letter,"}${op.label ? ` ${op.label},` : ""} ${FS_NAME[op.fs]}`;
}

/** What the person sees after it ran: "Disk 1 is now E: Data, NTFS, with 931 GB free. It shows in File Explorer." */
export function doneWords(op: DiskSetupOp, after: string | undefined): string {
  const line = diskLine(after);
  if (line?.state === "set" && line.volume) {
    const v = line.volume;
    return `Disk ${op.disk} is now ${volumeWords(v)}, with ${spaceText(v.freeGb)} free.${v.letter ? " It shows in File Explorer." : ""}`;
  }
  return `Rig set up Disk ${op.disk} as ${plannedWords(op)}.`;
}

export const diskSetupRule: NativeRule<DiskSetupOp> = {
  canonical: canonicalDiskSetup,
  tier: () => 3,
  admin: true,
  reasons: () => [DISK_SETUP_WORDS.tier, DISK_SETUP_WORDS.checked],
  title: (op) => `Set up Disk ${op.disk} as ${op.letter ? `${op.letter}:` : "a new drive"}${op.label ? ` (${op.label})` : ""}`,
  rows: (op, before, after) => [[`Disk ${op.disk}`, diskStateWords(diskLine(before)) ?? "Not set up", diskStateWords(diskLine(after)) ?? plannedWords(op)]],
};

// ----- The storage map's choices -----

/** The letters in use on this PC, from the drives' volumes ("C: Windows" is C). */
export function lettersInUse(drives: Pick<DriveMap, "volumes">[]): Set<string> {
  return new Set(drives.flatMap((d) => d.volumes.map((v) => /^([A-Za-z]):/.exec(v)?.[1]?.toUpperCase()).filter((l): l is string => !!l)));
}

/** The letters the person can pick, D to Z, without those in use. The first is the default. */
export function freeLetters(drives: Pick<DriveMap, "volumes">[]): string[] {
  const used = lettersInUse(drives);
  return "DEFGHIJKLMNOPQRSTUVWXYZ".split("").filter((l) => !used.has(l));
}

/** The op for a drive on the map with the person's choices, or what is wrong with them. */
export function diskSetupOp(d: Pick<DriveMap, "blank">, choice: { fs: DiskFs; label: string; letter?: string }): DiskSetupOp | string {
  if (!d.blank) return "This drive is already set up.";
  return canonicalDiskSetup({ name: "diskSetup", disk: d.blank.disk, serial: d.blank.serial, style: "gpt", ...choice });
}
