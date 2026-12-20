// How Windows starts: UEFI or the older legacy BIOS mode (CSM), and the
// partition style of the disk it starts from. Secure Boot and Windows 11 need
// UEFI, and UEFI needs a GPT disk, so a PC that starts in legacy mode from an
// MBR disk has its disk converted first, with Windows' own mbr2gpt, and its
// BIOS switched to UEFI after.
//
// The read is part of the helper's firmware read (read_pc kind firmware). When
// Windows starts in legacy mode from an MBR disk, it runs `mbr2gpt /validate`,
// which only checks, and says the result in Rig's own words. The conversion is
// a native op (convertToGpt) the helper makes with admin rights behind
// Windows' prompt: it checks again, converts by System32's full path, and reads
// the disk back as GPT. It can't be undone.

import type { DiffRow } from "./model";

export type BootMode = "uefi" | "legacy" | "not known";
export type DiskStyle = "gpt" | "mbr" | "raw" | "not known";

export interface SystemDisk {
  /** Windows' disk number, as Disk Management shows it. */
  number: number;
  style: DiskStyle;
  /** The disk's serial number as Windows reads it, so the change is to this very disk. Empty when it has none. */
  serial: string;
  /** Windows' name for the disk, like "Samsung SSD 860 EVO 500GB". */
  name?: string;
}

/** What `mbr2gpt /validate` found, in Rig's words for its exit code. */
export interface GptCheck { ok: boolean; code: number; says: string }

export interface BootDiskRead {
  bootMode: BootMode;
  disk?: SystemDisk;
  /** Only when Windows starts in legacy mode from an MBR disk, and the helper could run the check. */
  gptCheck?: GptCheck;
  /** "on", "off" or "not known": BitLocker or device encryption on the system drive. */
  encryption?: string;
  /** Whether Windows' memory test is set for the next restart. */
  memoryTest?: "set" | "not set" | "not known";
  /** "on", "off", "not supported" or "not known", from the same read. */
  secureBoot?: string;
}

const MODES = new Set(["uefi", "legacy", "not known"]);
const STYLES = new Set(["gpt", "mbr", "raw", "not known"]);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, max) : "");

/** The `boot` part of the helper's firmware read, or null when it has none (a helper from before it). */
export function parseBootDisk(json: string | Record<string, unknown> | null | undefined): BootDiskRead | null {
  let read: Record<string, unknown>;
  try { read = typeof json === "string" ? JSON.parse(json) : json ?? {}; } catch { return null; }
  const o = read && typeof read === "object" ? (read.boot as Record<string, unknown> | undefined) : undefined;
  if (!o || typeof o !== "object" || typeof o.mode !== "string" || !MODES.has(o.mode)) return null;
  const out: BootDiskRead = { bootMode: o.mode as BootMode };
  const d = o.systemDisk as Record<string, unknown> | undefined;
  if (d && typeof d === "object" && Number.isSafeInteger(d.number) && (d.number as number) >= 0 && (d.number as number) < 64 && typeof d.style === "string" && STYLES.has(d.style)) {
    out.disk = { number: d.number as number, style: d.style as DiskStyle, serial: text(d.serial, 64), ...(text(d.name, 80) ? { name: text(d.name, 80) } : {}) };
  }
  const c = o.gptCheck as Record<string, unknown> | undefined;
  if (c && typeof c === "object" && typeof c.ok === "boolean" && Number.isSafeInteger(c.code)) out.gptCheck = { ok: c.ok, code: c.code as number, says: text(c.says, 300) };
  if (typeof read.driveEncryption === "string") out.encryption = read.driveEncryption;
  if (typeof read.secureBoot === "string") out.secureBoot = read.secureBoot;
  if (o.memoryTest === "set" || o.memoryTest === "not set" || o.memoryTest === "not known") out.memoryTest = o.memoryTest;
  return out;
}

/**
 * Where the PC stands for Secure Boot and Windows 11, in four steps of a track: the disk, the BIOS, then Secure Boot.
 * ready: UEFI from a GPT disk. convert: legacy from MBR, and the check passed (or couldn't run: the helper checks again).
 * blocked: legacy from MBR, and Windows' check says the disk can't be converted. switch: the disk is GPT, and the BIOS
 * still starts it the legacy way. unknown: Rig couldn't tell.
 */
export type BootState = "ready" | "convert" | "blocked" | "switch" | "unknown";

export function bootState(r: BootDiskRead | null | undefined): BootState {
  if (!r || r.bootMode === "not known") return "unknown";
  const style = r.disk?.style;
  if (r.bootMode === "uefi") return style === "mbr" ? "unknown" : "ready";
  if (style === "gpt") return "switch";
  if (style !== "mbr") return "unknown";
  return r.gptCheck && !r.gptCheck.ok ? "blocked" : "convert";
}

/** One plain line for each state, under the boot mode row. */
export function bootDiskLine(state: BootState, word = "PC"): string {
  switch (state) {
    case "ready": return "Starts the modern way (UEFI) from a GPT disk: ready for Secure Boot and Windows 11.";
    case "convert": return `Starts the older way (legacy BIOS, CSM) from an MBR disk. Secure Boot and Windows 11 need UEFI, and UEFI needs a GPT disk.`;
    case "blocked": return "Starts the older way (legacy BIOS, CSM) from an MBR disk, and Windows' own check says this disk can't be converted as it is.";
    case "switch": return `The disk is GPT now. Switch the BIOS to UEFI, and the ${word} starts the modern way.`;
    case "unknown": return "Rig couldn't tell how Windows starts.";
  }
}

/** Windows' memory test as the firmware read says, for the memory page. */
export const bootMemoryTestSet = (r: BootDiskRead | null | undefined) => r?.memoryTest === "set";

// ----- The op -----

/** Converts the system disk from MBR to GPT with Windows' mbr2gpt, keeping every file. It names the disk by number and serial. */
export interface ConvertToGptOp { name: "convertToGpt"; disk: number; serial: string }

export function canonicalConvertToGpt(raw: Record<string, unknown>): ConvertToGptOp | string {
  if (!Number.isSafeInteger(raw.disk) || (raw.disk as number) < 0 || (raw.disk as number) > 63) return "disk must be Windows' number for the system disk.";
  if (typeof raw.serial !== "string" || raw.serial.length > 64 || !/^[\x20-\x7e]*$/.test(raw.serial)) return "serial must be the disk's serial number as Windows reads it.";
  return { name: "convertToGpt", disk: raw.disk as number, serial: raw.serial };
}

export const GPT_WORDS = {
  title: "Converted the system disk to GPT",
  tier: "Changes how the disk Windows starts from is laid out, and it can't be undone. Your files stay.",
  row: ["Disk layout", "MBR", "GPT"] as DiffRow,
  undo: "No. The disk can't go back to MBR. Rig makes a restore point first, but a restore point can't undo this either.",
  /** What a person must know before they press Convert, in order. */
  facts: [
    { tone: "ok", text: "Your files, apps and Windows stay. Nothing is erased." },
    { tone: "bad", text: "Right after, switch the BIOS to UEFI. Until you do, Windows won't start." },
    { tone: "warn", text: "Drive encryption (BitLocker) must be suspended first. Rig won't start while it's on." },
    { tone: "ok", text: "Windows checks the disk again first, and Rig makes a restore point." },
  ],
} as const;

/** The steps after the conversion, in the BIOS. Generic, with the usual names; the board's manual page goes beside them. */
export const UEFI_STEPS = [
  "Restart, and press Del (or F2) as the PC starts to open the BIOS.",
  "Find Boot mode, CSM or Windows OS Configuration, and set it to UEFI (CSM off).",
  "Press F10 to save and restart. Windows now starts the modern way.",
  "Then turn on Secure Boot in the same place: Windows 11 needs it.",
] as const;

/** The board manual's words for the setting, likeliest first, to find its page. */
export const UEFI_MANUAL_WORDS = ["Windows OS Configuration", "Boot Mode Select", "CSM", "UEFI", "Boot mode"] as const;

export function gptRows(op: ConvertToGptOp, before?: string, after?: string): DiffRow[] {
  const style = (line: string | undefined) => /^Disk \d+.*: (MBR|GPT)$/m.exec(line ?? "")?.[1] ?? null;
  return [[`Disk ${op.disk} layout`, style(before) ?? GPT_WORDS.row[1], style(after) ?? GPT_WORDS.row[2]]];
}
