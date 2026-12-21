// Backups and recovery on the Safety tab: is anything keeping a copy of this PC, what it covers and what it doesn't,
// and the three things Rig offers, each through its own change machinery.
//
// What's read, with the other safety facts (helper/RigHelper/Security.cs, BackupStatus in safety.ts): File History's
// state and drive (Windows' own FhConfigMgr, as the person), when it last copied, the folders OneDrive keeps (Windows
// Backup's own file backup is OneDrive's folder backup), and any system image Windows Backup and Restore made (a
// WindowsImageBackup folder at the top of a drive; wbadmin stays on the never list, so it's never run). The newest
// restore point comes from the recovery facts. Only reads.
//
// What Rig offers:
// - Turn on File History to a drive: the native op `fileHistory`, made as the person through FhConfigMgr: the drive is
//   checked by Windows (ValidateTarget) before anything changes. Undo turns File History off again; its copies stay.
// - Open Windows Backup: the native op `openWindowsBackup` opens Settings at its backup page. Nothing changes until the
//   person chooses there.
// - Restart into recovery options: the native op `restartToRecovery`, `shutdown /r /o /t 60` by its full path, red, with a
//   minute to Cancel (`shutdown /a`). Like the restart into firmware setup, it's refused while drive encryption is on or
//   not known, since the recovery tools can ask for the BitLocker recovery key. A command with `shutdown /o` stays refused.

import type { NativeRule } from "./change";
import type { DiffRow, DriveMap } from "./model";
import type { BackupStatus, SecurityFacts } from "./safety";

// ----- What's read -----

export type FileHistoryState = "on" | "off" | "policy" | "none";

/** File History as Windows' own configuration says, read as the person. */
export interface FileHistoryFacts {
  /** on: it copies files on its schedule. off: set up once, now off. policy: the organization turned it off. none: never set up. */
  state: FileHistoryState;
  /** The drive or folder it copies to ("E:\"), and the name Windows gives it. */
  target?: string;
  targetName?: string;
}

/** A system image made by Windows Backup and Restore: which drive holds it and when the newest was made. */
export interface SystemImage { drive: string; at: number }

// ----- The view -----

export type CoverState = "yes" | "part" | "no" | "unknown";
export interface CoverRow { what: string; state: CoverState; by: string }
export type BackupVerdict = "backedUp" | "partly" | "not" | "unknown";

export interface BackupView {
  verdict: BackupVerdict;
  head: string;
  line: string;
  /** Your folders, other files, and Windows itself, each with what keeps it. */
  rows: CoverRow[];
  fileHistory?: FileHistoryFacts & { lastAt?: number };
  images: SystemImage[];
  restorePointAt?: number;
}

const DAY = 864e5;
const calendarDays = (t: number, now: number) => Math.max(0, Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY));
export const agoText = (t: number, now = Date.now()) => { const d = calendarDays(t, now); return d === 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const FOLDERS = ["Documents", "Desktop", "Pictures"] as const;
/** File History hasn't copied in this long: it's set up but not keeping up (its drive is unplugged, most often). */
export const STALE_DAYS = 14;

/** What the Safety tab's backup card says, from the safety facts. Nothing is guessed: a part not read says so. */
export function backupView(s: SecurityFacts | undefined, now = Date.now()): BackupView {
  const b: BackupStatus | undefined = s?.backup;
  const fh = b?.fileHistory;
  const lastAt = b?.fileHistoryAt;
  const images = [...(b?.images ?? [])].sort((x, y) => y.at - x.at);
  const restorePointAt = s?.recovery?.restorePoints?.newestAt;
  const oneDrive = b?.oneDrive;
  // File History is working when it's on, or when it copied lately and nothing says it's off.
  const fhOn = fh ? fh.state === "on" : lastAt != null && now - lastAt < STALE_DAYS * DAY;
  const fhStale = fhOn && lastAt != null && now - lastAt >= STALE_DAYS * DAY;
  const fhBy = fhOn ? `File History${fh?.target ? ` to ${driveOf(fh.target)}` : ""}${lastAt != null ? `, ${agoText(lastAt, now)}` : ""}` : "";
  const unknown = !b || (oneDrive == null && fh == null && lastAt == null);

  const rows: CoverRow[] = FOLDERS.map((f) => {
    const od = oneDrive?.includes(f);
    if (fhOn) return { what: f, state: fhStale ? "part" : "yes", by: od ? `${fhBy} and OneDrive` : fhBy };
    if (od) return { what: f, state: "yes", by: "OneDrive" };
    return { what: f, state: unknown ? "unknown" : "no", by: unknown ? "Not read" : "Nothing" };
  });
  rows.push(fhOn
    ? { what: "Music, Videos and other folders in your user folder", state: fhStale ? "part" : "yes", by: fhBy }
    : { what: "Music, Videos and other folders in your user folder", state: unknown ? "unknown" : "no", by: unknown ? "Not read" : "Nothing" });
  const image = images[0];
  rows.push(image
    ? { what: "Windows, apps and settings", state: "yes", by: `System image on ${driveOf(image.drive)}, ${agoText(image.at, now)}` }
    : restorePointAt != null
      ? { what: "Windows, apps and settings", state: "part", by: `Restore point, ${agoText(restorePointAt, now)}. It can't bring back a failed drive.` }
      : { what: "Windows, apps and settings", state: unknown ? "unknown" : "no", by: unknown ? "Not read" : "Nothing" });

  const folderStates = rows.slice(0, 3).map((r) => r.state);
  const verdict: BackupVerdict = unknown ? "unknown"
    : folderStates.every((x) => x === "yes") && rows[3].state === "yes" ? "backedUp"
      : folderStates.some((x) => x === "yes" || x === "part") ? "partly" : "not";
  const fhText = fh?.state === "policy" ? " Your organization turned File History off on this PC." : "";
  const words: Record<BackupVerdict, [string, string]> = {
    backedUp: ["Your files are backed up", fhStale ? `But File History last copied ${agoText(lastAt!, now)}: plug in its drive so it catches up.` : "A copy lives somewhere else, so a failed drive doesn't take your files with it."],
    partly: ["Some of your files are backed up", `${noCopy(rows)}${fhText}`],
    not: ["Your files are not backed up", `If this drive failed, your files would be gone. Rig didn't see File History, OneDrive or a system image.${fhText}`],
    unknown: ["Rig couldn't tell if your files are backed up", "It reads File History, OneDrive and system images in the Rig app on this PC."],
  };
  return { verdict, head: words[verdict][0], line: words[verdict][1], rows, ...(fh || lastAt != null ? { fileHistory: { ...(fh ?? { state: "on" as const }), ...(lastAt != null ? { lastAt } : {}) } } : {}), images, ...(restorePointAt != null ? { restorePointAt } : {}) };
}

/** What has no copy, in a sentence: "Your other folders and Windows have no copy anywhere else." */
function noCopy(rows: CoverRow[]): string {
  const short = rows.map((r, i) => (r.state !== "no" ? null : i === 3 ? "your other folders" : i === 4 ? "Windows itself" : r.what)).filter((x): x is string => !!x);
  if (!short.length) return "Some of it isn't kept up to date.";
  const said = short.length === 1 ? short[0] : `${short.slice(0, -1).join(", ")} and ${short[short.length - 1]}`;
  return `${said[0].toUpperCase()}${said.slice(1)} ${short.length === 1 && i3(short[0]) ? "have" : short.length === 1 ? "has" : "have"} no copy anywhere else.`;
}
const i3 = (s: string) => s === "your other folders";

/** "E:\" or "E:\FileHistory" as the drive it's on, "E:"; a network place as it is. */
export const driveOf = (target: string) => /^[A-Z]:/i.exec(target)?.[0].toUpperCase() ?? target;

/** A drive File History could copy to: any drive with a letter that isn't the one Windows is on. */
export interface BackupDrive { letter: string; label: string; freeGb?: number; sizeGb: number; external: boolean }

/** The drives File History could use, from the storage map: not the drive Windows is on, roomiest first. */
export function backupDrives(drives: readonly DriveMap[] | undefined): BackupDrive[] {
  const out: BackupDrive[] = [];
  for (const d of drives ?? []) {
    if (d.system || d.blank) continue;
    for (const v of d.volumes) {
      const m = /^([A-Z]):\s*(.*)$/i.exec(v);
      if (!m) continue;
      out.push({ letter: m[1].toUpperCase(), label: m[2].trim() || d.model, ...(d.freeGb != null ? { freeGb: d.freeGb } : {}), sizeGb: d.sizeGb, external: !!d.external });
    }
  }
  return out.sort((a, b) => (b.freeGb ?? 0) - (a.freeGb ?? 0));
}

// ----- The ops -----

/** Turns on File History, copying to the drive with this letter. */
export interface FileHistoryOp { name: "fileHistory"; drive: string }
/** Opens Settings at Windows Backup. It carries nothing. */
export interface OpenWindowsBackupOp { name: "openWindowsBackup" }
/** Restarts this PC in a minute into Windows' recovery options. It takes nothing from the model: the app draws its button. */
export interface RestartRecoveryOp { name: "restartToRecovery" }

export const FILE_HISTORY_WORDS = {
  title: (d: string) => `Turn on File History to ${d}:`,
  done: (d: string) => `Turned on File History to ${d}:`,
  why: "Copies the folders in your user folder to that drive every hour and keeps older versions. Your files don't change. Undo turns File History off; the copies stay on the drive.",
  place: "File History",
  op: "A File History step needs drive: the letter of the drive to copy to, like E. Not the drive Windows is on.",
} as const;

export const OPEN_BACKUP_WORDS = {
  title: "Open Windows Backup",
  done: "Opened Windows Backup",
  why: "Only opens Settings at Windows Backup. Nothing changes until you choose there.",
  place: "Windows Backup",
} as const;

export const RECOVERY_WORDS = {
  tier: "Restarts this PC in one minute into Windows' recovery options: Startup Repair, System Restore, Safe Mode and more. Save your work first; Cancel stops it.",
  title: "Restarted into recovery options",
  row: ["Next restart", "Starts Windows", "Opens recovery options"] as DiffRow,
  button: "Restart into recovery options",
  when: "For when Windows won't start right, or to roll back from outside Windows.",
} as const;

/** "File History: on, to E:\ (Backup)", "File History: off", "File History: never set up", "File History: turned off by your organization". */
export function fileHistoryLine(line: string | undefined): { state: FileHistoryState; target?: string } | null {
  const m = /^File History: (on, to (.+?)(?: \(.*\))?|off|never set up|turned off by your organization)$/m.exec(line ?? "");
  if (!m) return null;
  if (m[2]) return { state: "on", target: m[2] };
  return { state: m[1] === "off" ? "off" : m[1] === "never set up" ? "none" : "policy" };
}

const fhWords = (v: ReturnType<typeof fileHistoryLine>, fallback: string) =>
  !v ? fallback : v.state === "on" ? `On, to ${driveOf(v.target ?? "")}` : v.state === "policy" ? "Off (your organization)" : v.state === "none" ? "Never set up" : "Off";

export const fileHistoryRule: NativeRule<FileHistoryOp> = {
  canonical: (raw) => {
    const d = typeof raw.drive === "string" ? raw.drive.trim().replace(/:\\?$/, "").toUpperCase() : "";
    return /^[A-Z]$/.test(d) ? { name: "fileHistory", drive: d } : FILE_HISTORY_WORDS.op;
  },
  // A setting Rig turns back off on undo; nothing of the person's is touched. The helper gives the same.
  tier: () => 1,
  reasons: () => [FILE_HISTORY_WORDS.why],
  title: (op) => FILE_HISTORY_WORDS.done(op.drive),
  rows: (op, before, after) => [[FILE_HISTORY_WORDS.place, before === undefined ? "As it is now" : fhWords(fileHistoryLine(before), "As it is now"), after === undefined ? `On, to ${op.drive}:` : fhWords(fileHistoryLine(after), `On, to ${op.drive}:`)]],
};

export const openWindowsBackupRule: NativeRule<OpenWindowsBackupOp> = {
  canonical: () => ({ name: "openWindowsBackup" }),
  tier: () => 1,
  reasons: () => [OPEN_BACKUP_WORDS.why],
  title: () => OPEN_BACKUP_WORDS.done,
  rows: (_op, before, after) => [[OPEN_BACKUP_WORDS.place, before === undefined ? "As it is now" : /isn't open/.test(before) ? "Closed" : "Open", after === undefined ? "Open" : /isn't open/.test(after) ? "Closed" : "Open"]],
};

export const restartToRecoveryRule: NativeRule<RestartRecoveryOp> = {
  canonical: () => ({ name: "restartToRecovery" }),
  tier: () => 3,
  admin: true,
  reasons: () => [RECOVERY_WORDS.tier],
  title: () => RECOVERY_WORDS.title,
  rows: () => [RECOVERY_WORDS.row],
};
