// Whether the PC's files and Windows can be recovered: restore points, drive encryption and what a dead drive would
// cost, as the helper read them (helper/RigHelper/Recovery.cs) beside the backup facts and drive sizes. Only reads, and
// never a BitLocker recovery key: the helper reports which kinds of key protect a drive and whether Windows saved the
// recovery key to a Microsoft account, nothing more.

import type { DriveMap, PC } from "./model";
import type { SafetyRow, SecurityFacts } from "./safety";
import { machineWord } from "./machineWord";
import { backupView } from "./backups";
import { spaceText } from "./space";

/** How an encrypted drive unlocks: Win32_EncryptableVolume's key protector types. `recovery-key` is the 48-digit recovery password. */
export type KeyProtector = "tpm" | "tpm-pin" | "tpm-startup-key" | "tpm-pin-startup-key" | "recovery-key" | "startup-key" | "password" | "certificate" | "account" | "other";

export interface EncryptedVolume {
  /** "C:". */
  drive: string;
  /** paused: encrypted, but its key sits in the clear until protection resumes. */
  state: "on" | "off" | "paused";
  /** Missing: Windows didn't say, so Rig can't tell whether there's a recovery key. */
  protectors?: KeyProtector[];
  /** True: Windows logged saving the recovery key to a Microsoft account. Anything else is not knowing, since the log is in Windows' own language. */
  microsoftAccount?: boolean;
}

/** One restore point, as Windows' SystemRestore class lists it. */
export interface RestorePointItem {
  /** Windows' number for it, which only goes up. Rig's changes name the one they can fall back on by it. */
  seq: number;
  /** When it was made, in milliseconds. */
  at: number;
  /** Its description, written by whatever made it (Windows Update, an installer, Rig): shown, never given to the model. */
  name: string;
  /** Windows' RestorePointType: 0 an install, 1 an uninstall, 7 Windows' own checkpoint, 10 a driver, 12 a settings change, 18 an update. */
  type?: number;
}

/** The space Windows sets aside for restore points on the system drive (its shadow copy storage). */
export interface RestorePointSpace {
  /** What restore points use now. */
  usedBytes: number;
  /** The most they may use. Missing with `noLimit`: Windows set no limit. */
  maxBytes?: number;
  noLimit?: true;
  /** The drive's size, to say the limit as a share of it. */
  driveBytes?: number;
}

export interface RestorePointFacts {
  /** How many restore points Windows keeps. Missing: couldn't be read. */
  count?: number;
  /** When the newest was made, in milliseconds. */
  newestAt?: number;
  /** System Protection per fixed drive. Missing: couldn't be read. */
  drives?: { drive: string; on: boolean }[];
  /** Each restore point, newest first, at most 30. Missing from helpers before it was read. */
  points?: RestorePointItem[];
  /** Space on the system drive. Missing: couldn't be read, or System Protection never set any aside. */
  space?: RestorePointSpace;
  /**
   * SystemRestorePointCreationFrequency, in minutes, when it's set: Windows skips a new restore point made sooner than
   * this after the last one. Missing: Windows' own 24 hours. 0: no wait.
   */
  everyMinutes?: number;
}

/** Read with the safety facts. Each part is missing when Windows didn't answer. */
export interface RecoveryFacts {
  restorePoints?: RestorePointFacts;
  /** One per volume BitLocker knows. Empty: none can be encrypted. */
  encryption?: EncryptedVolume[];
}

export type RecoveryId = "restore" | "encryption" | "drive";
export type RecoveryRow = Omit<SafetyRow, "id"> & { id: RecoveryId };

const DAY = 864e5;
const dayWords = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** Whole days between two moments by the local calendar, so last night is yesterday, not today. */
const calendarDays = (t: number, now: number) => Math.max(0, Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY));
const agoWords = (days: number) => (days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const letter = (volume: string) => /^[A-Z]:/i.exec(volume)?.[0].toUpperCase();

/** The drive Windows is on, as a letter: from the storage map, or C: when it isn't known. */
const systemDrive = (drives: DriveMap[] | undefined) => drives?.filter((d) => d.system).flatMap((d) => d.volumes.map(letter)).find(Boolean) ?? "C:";

function restore(r: RestorePointFacts | undefined, sys: string, w: string): Omit<RecoveryRow, "id" | "title"> {
  const action = "Ask about restore points";
  if (!r || (r.count == null && r.drives == null)) {
    return { state: "unknown", short: "Not read", line: "Rig couldn't read restore points", why: "Windows didn't say whether it keeps restore points.", action, ask: `How do I check that restore points are on for my ${w}?` };
  }
  const on = (r.drives ?? []).filter((d) => d.on).map((d) => d.drive);
  const sysOn = r.drives?.find((d) => d.drive === sys)?.on;
  if (sysOn === false) {
    return {
      state: "look", chip: "Off", short: "Off", todo: { title: "Restore points are off", line: "A bad driver or update can't be rolled back.", action: "Turn them on" }, line: `System Protection is off for ${sys}`,
      why: `Windows makes no restore points for ${sys}, so a bad driver or update can't be rolled back.`,
      steps: `Open Start, search for Create a restore point, select drive ${sys}, choose Configure, then Turn on system protection.`,
      action: "Ask what to do", ask: `System Protection is off for ${sys} on my ${w}, so it has no restore points. Should I turn it on, and how much space does it take?`,
    };
  }
  const where = on.length ? `System Protection on for ${list(on)}` : "";
  if (r.count === 0) {
    return {
      state: "look", chip: "None yet", short: "None yet", todo: { title: "There's no restore point yet", line: "Without one, a bad driver or update can't be rolled back.", action: "Make one" }, line: `No restore points yet.${where ? ` ${where}` : ""}`,
      why: "System Protection is on, but Windows has no restore point to go back to yet.",
      steps: `Open Start, search for Create a restore point, and choose Create.`,
      action: "Ask what to do", ask: `My ${w} has System Protection on but no restore points. How do I make one?`,
    };
  }
  const newest = r.newestAt != null ? `Newest ${dayWords(r.newestAt)}` : "";
  const n = r.count ?? 0;
  return {
    state: r.count != null ? "ok" : "unknown", short: r.count == null ? "Not read" : newest ? `${n}, newest ${dayWords(r.newestAt!)}` : String(n), line: [newest, where].filter(Boolean).join(". ") || `${n} restore points`,
    why: r.count != null ? `Windows keeps ${n === 1 ? "1 restore point" : `${n} restore points`}, so a bad driver or update can be rolled back.` : "Windows didn't say how many restore points it keeps.",
    action, ask: `Are my restore points enough to undo a bad update on my ${w}?`,
  };
}

function encryption(vs: EncryptedVolume[] | undefined, w: string): Omit<RecoveryRow, "id" | "title"> {
  const action = "Ask about encryption";
  if (!vs) {
    return { state: "unknown", short: "Not read", line: "Rig couldn't read drive encryption", why: "BitLocker didn't answer, so Rig can't say whether your drives are encrypted.", action, ask: `How do I check whether drive encryption is on for my ${w}?` };
  }
  const enc = vs.filter((v) => v.state !== "off");
  const off = vs.filter((v) => v.state === "off").map((v) => v.drive);
  const offWords = off.length && enc.length ? ` ${list(off)} ${off.length === 1 ? "isn't" : "aren't"} encrypted.` : "";
  if (!enc.length) {
    return {
      state: "none", short: "Off", line: "Off",
      why: `Your drives aren't encrypted, so anyone who takes one out of this ${w} can read your files. Nothing can lock you out of them either.`,
      action, ask: `Should I turn on drive encryption on my ${w}?`,
    };
  }
  const paused = enc.find((v) => v.state === "paused");
  if (paused) {
    return {
      state: "look", chip: "Paused", short: "Paused", todo: { title: `Drive encryption is paused for ${paused.drive}`, line: "Its key isn't protected until encryption resumes. A restart often does it.", action: "See how" }, line: `Paused for ${paused.drive}`,
      why: `${paused.drive} is encrypted, but its key isn't protected until encryption resumes. Windows pauses it for some updates and resumes after a restart.${offWords}`,
      steps: "Restart. If it stays paused, open Manage BitLocker in Control Panel and choose Resume protection.",
      action: "Ask what to do", ask: `Drive encryption is paused for ${paused.drive} on my ${w}. Is that safe, and how do I resume it?`,
    };
  }
  const drives = list(enc.map((v) => v.drive));
  const keyless = enc.find((v) => v.protectors && !v.protectors.includes("recovery-key"));
  if (keyless) {
    return {
      state: "look", chip: "No recovery key", short: "No recovery key", todo: { title: `${keyless.drive} has no recovery key`, line: "If Windows ever asks for one, the files on it can't be opened.", action: "See how" }, line: `On for ${keyless.drive}, with no recovery key`,
      why: `If Windows ever asks for the recovery key, after a firmware update or a new part, the files on ${keyless.drive} can't be opened.${offWords}`,
      steps: "Open Manage BitLocker in Control Panel, choose Back up your recovery key, and save it to your Microsoft account.",
      action: "Ask what to do", ask: `Drive ${keyless.drive} on my ${w} is encrypted with no recovery key. How do I add one safely?`,
    };
  }
  const unread = enc.filter((v) => !v.protectors).map((v) => v.drive);
  if (unread.length) {
    return {
      state: "unknown", short: `On for ${drives}`, line: `On for ${drives}. Rig couldn't tell whether ${unread.length === 1 ? "it has a recovery key" : `${list(unread)} have recovery keys`}.`,
      why: `Windows didn't say how ${list(unread)} ${unread.length === 1 ? "unlocks" : "unlock"}. Make sure you know where the recovery key is before a firmware update.${offWords}`,
      action, ask: `Drive encryption is on for ${drives} on my ${w}. How do I check that I have the recovery key?`,
    };
  }
  const saved = enc.every((v) => v.microsoftAccount === true);
  const keys = enc.length === 1 ? "The recovery key is" : "The recovery keys are";
  return {
    state: "ok", short: `On for ${drives}`, line: saved ? `On for ${drives}. ${keys} saved to your Microsoft account.` : `On for ${drives}. Rig couldn't tell where the recovery key is kept.`,
    why: `Anyone who takes a drive out can't read it.${saved ? " If Windows asks for the key, sign in at account.microsoft.com/devices/recoverykey." : " Make sure you know where the recovery key is before a firmware update."}${offWords}`,
    action, ask: `Drive encryption is on for ${drives} on my ${w}. What should I know before a firmware update?`,
  };
}

function deadDrive(s: SecurityFacts | undefined, drives: DriveMap[] | undefined, now: number, w: string): Omit<RecoveryRow, "id" | "title"> {
  const action = "Ask about it";
  const inside = (drives ?? []).filter((d) => !d.external && d.volumes.some(letter));
  if (!inside.length) {
    return { state: "unknown", short: "Not read", line: "Rig hasn't measured the drives yet", why: "Rig needs the drive sizes to say what a failed drive would cost.", action, ask: `If a drive in my ${w} died, what would I lose?` };
  }
  const files = inside.every((d) => d.fills.some((f) => f.kind === "files"));
  const sizes = inside.map((d) => ({ drive: letter(d.volumes.find(letter)!)!, gb: Math.round(files ? d.fills.filter((f) => f.kind === "files").reduce((a, f) => a + f.gb, 0) : d.usedGb ?? 0) })).filter((d) => d.gb > 0);
  if (!sizes.length) {
    return { state: "ok", short: "No files", line: "No files on the drives", why: "Windows, apps and games can be put back.", action, ask: `If a drive in my ${w} died, what would I lose?` };
  }
  const [first, ...rest] = sizes;
  const line = `${spaceText(first.gb)} ${files ? "of your files" : "used"} on ${first.drive}${rest.length ? ` and ${list(rest.map((d) => `${spaceText(d.gb)} on ${d.drive}`))}` : ""}`;
  const ask = `If a drive in my ${w} died, what would I lose? It has ${line}.`;
  // Whether the files come back is the backup card's own judgement (backupView), so the two never disagree.
  const v = backupView(s, now), oneDrive = s?.backup?.oneDrive ?? [];
  const back = "Windows, apps and games can be put back.";
  if (v.verdict === "unknown") return { state: "unknown", short: line, line, why: `${back} ${v.head.replace(/are backed up$/, "would be")}. ${v.line}`, action, ask };
  if (v.verdict === "backedUp") return { state: "ok", short: line, line, why: `${back} File History copied your files ${agoWords(calendarDays(s!.backup!.fileHistoryAt!, now))}, so you'd lose only what changed since.`, action, ask };
  return { state: v.verdict === "partly" ? "part" : "none", short: line, line, why: `${back} ${oneDrive.length ? `OneDrive keeps ${list(oneDrive)}. ` : ""}${v.line}`, action, ask };
}

const TITLES: Record<RecoveryId, string> = { restore: "Restore points", encryption: "Drive encryption", drive: "If a drive died" };

/** Restore points, drive encryption and what a dead drive would cost, in order. With nothing read, all three say so. */
export function recoveryRows(s: SecurityFacts | undefined, drives: DriveMap[] | undefined, now = Date.now(), kind?: PC["kind"]): RecoveryRow[] {
  const w = machineWord(kind);
  const r = s?.recovery;
  const rows: [RecoveryId, Omit<RecoveryRow, "id" | "title">][] = [
    ["restore", restore(r?.restorePoints, systemDrive(drives), w)],
    ["encryption", encryption(r?.encryption, w)],
    ["drive", deadDrive(s, drives, now, w)],
  ];
  return rows.map(([id, c]) => ({ id, title: TITLES[id], ...c }));
}
