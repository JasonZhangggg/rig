// Drive care: checking a drive for errors and tidying it, from the drive's own row on the storage map.
//
// Two of the three are the native op `driveCare`, made by the helper's own code (helper/RigHelper/DriveCare.cs) through
// Windows' storage interface, the same one Repair-Volume and Optimize-Volume use:
//   scan    Windows' online error scan (Repair-Volume -Scan, chkdsk /scan). It fixes nothing, so there is nothing to undo.
//   retrim  tells an SSD which space is already free (Optimize-Volume -ReTrim). Files don't change: nothing to undo.
//   defrag  moves a hard drive's files so each sits in one piece (Optimize-Volume -Defrag). The card first shows
//           Windows' own analysis of how fragmented it is. Files don't change: nothing to undo.
// The op carries only the drive letter and which of the three: what runs is the helper's own code, never a script.
//
// The third is TRIM itself, a setting: the `trim` recipe in rules/recipes.json, with its value now, its undo and the
// usual approval. Whether Windows sends TRIM, whether its weekly optimize is on and when each drive was last optimized
// are read with one fixed read-only script (driveCareScript), as the person, and need no approval.

import type { NativeRule } from "./change";
import type { DriveMap } from "./model";
import type { RecipeStep } from "./shorthand";

export type DriveCareAction = "scan" | "retrim" | "defrag";
export const DRIVE_CARE_ACTIONS: readonly DriveCareAction[] = ["scan", "retrim", "defrag"];

/** One check or tidy-up of one drive, by its letter. */
export interface DriveCareOp {
  name: "driveCare";
  /** The volume's drive letter, one capital letter: "D". */
  drive: string;
  action: DriveCareAction;
}

const LETTER = /^[A-Z]$/;

/**
 * The words for each action, the same on the card, in the changes log and in Ask. `place` names what the card and the
 * log show before and after. It leaves the drive out: the title and the card's Drive line carry it, and a label ends in
 * a colon of its own, so "Health of D:" would read "Health of D::".
 */
export const DRIVE_CARE_WORDS: Record<DriveCareAction, { title: (d: string) => string; done: (d: string) => string; does: (d: string) => string; why: string; place: string }> = {
  scan: {
    title: (d) => `Scan ${d}: for errors`,
    done: (d) => `Scanned ${d}: for errors`,
    does: (d) => `Has Windows check ${d}: for file system errors while you keep working. It fixes nothing and changes none of your files.`,
    why: "Changes nothing: Windows only looks for errors and notes what it finds. There's nothing to undo.",
    place: "Health",
  },
  retrim: {
    title: (d) => `Optimize ${d}: (retrim)`,
    done: (d) => `Optimized ${d}: (retrim)`,
    does: (d) => `Tells the SSD which space on ${d}: is free, so it stays fast. It's what Windows' own weekly optimize does for an SSD.`,
    why: "Safe: your files don't change, so there's nothing to undo. The drive is a little busier for a minute or two.",
    place: "Last optimized",
  },
  defrag: {
    title: (d) => `Optimize ${d}: (defragment)`,
    done: (d) => `Optimized ${d}: (defragmented)`,
    does: (d) => `Moves the pieces of each file on ${d}: together, so the hard drive reads them faster. It's what Windows' own weekly optimize does for a hard drive.`,
    why: "Your files don't change, so there's nothing to undo. It can take an hour or more on a big drive, and the drive is busy until it's done.",
    place: "Fragmented",
  },
};

/** How a drive gets optimized: an SSD is retrimmed, a hard drive defragmented. Null when Rig can't tell which it is. */
export function optimizeAction(media: DriveMap["media"]): "retrim" | "defrag" | null {
  return media === "nvme" || media === "ssd" ? "retrim" : media === "hdd" ? "defrag" : null;
}

/** Why that one, in plain words. */
export function optimizeWhy(action: "retrim" | "defrag"): string {
  return action === "retrim"
    ? "It's an SSD, so Rig retrims it: the SSD learns which space is free. Defragmenting an SSD only wears it."
    : "It's a hard drive, so Rig defragments it, after Windows checks how fragmented it is.";
}

/** The drive letters of a drive's volumes, from how Windows names them ("C: Windows" is C). */
export const driveLetters = (d: Pick<DriveMap, "volumes">): string[] =>
  d.volumes.map((v) => /^([A-Za-z]):/.exec(v)?.[1]?.toUpperCase()).filter((l): l is string => !!l);

/** The op as the helper keeps it, or what is wrong with it. */
function canonical(raw: Record<string, unknown>): DriveCareOp | string {
  const drive = typeof raw.drive === "string" ? raw.drive.trim().replace(/:$/, "").toUpperCase() : "";
  if (!LETTER.test(drive)) return "drive must be the drive's letter, like D.";
  if (typeof raw.action !== "string" || !(DRIVE_CARE_ACTIONS as readonly string[]).includes(raw.action)) return "action must be scan, retrim or defrag.";
  return { name: "driveCare", drive, action: raw.action as DriveCareAction };
}

// ----- What the helper reads before and after (DriveCare.cs Preview), one line each -----

/** Windows' own health note for a volume, which a scan updates. */
export type ScanState = "healthy" | "scanNeeded" | "spotFix" | "fullRepair" | "unknown";
const SCAN_LINES: Record<Exclude<ScanState, "unknown">, string> = { healthy: "Healthy", scanNeeded: "Scan needed", spotFix: "Spot fix needed", fullRepair: "Full repair needed" };

/** "C: Healthy", "D: Spot fix needed": the scan's line, as its state. */
export function scanState(line: string | undefined): ScanState {
  const said = line?.trim().replace(/^[A-Z]: /, "");
  return (Object.entries(SCAN_LINES).find(([, w]) => w === said)?.[0] as ScanState | undefined) ?? "unknown";
}

/** "C: last optimized 2026-12-14 09:30": when, or null when Windows' log has no optimize of it. */
export function optimizedAt(line: string | undefined): string | null {
  return /last optimized (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(line ?? "")?.[1] ?? null;
}

/** "D: 12% fragmented, Windows suggests optimizing": the analysis, or null when it wasn't read. */
export function fragmentation(line: string | undefined): { percent: number; suggested: boolean } | null {
  const m = /(\d{1,3})% fragmented, Windows (suggests|says it doesn't need) optimizing/.exec(line ?? "");
  return m ? { percent: Number(m[1]), suggested: m[2] === "suggests" } : null;
}

/** A local "2026-12-14 09:30" as the person reads it: "Dec 14". */
export function optimizedWords(at: string | null, now = new Date()): string {
  if (!at) return "Not in Windows' log";
  const d = new Date(at.replace(" ", "T"));
  const days = daysSince(at, now);
  if (days === null) return at;
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** Days since a local "2026-12-14 09:30", by calendar day, or null when it can't be read. */
function daysSince(at: string, now: Date): number | null {
  const d = new Date(at.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : Math.floor((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 864e5);
}

/** Past this, a drive Windows should optimize every week has gone a long time without it. */
export const OPTIMIZED_LONG_AGO_DAYS = 30;

/**
 * The row's status chip for when a drive was last optimized: "Optimized 3 days ago", amber ("look") when it's been over
 * a month, grey ("quiet") when Windows' log doesn't say.
 */
export function optimizedChip(at: string | null | undefined, now = new Date()): { text: string; tone: "ok" | "look" | "quiet" } {
  if (!at) return { text: "Not in Windows' optimize log", tone: "quiet" };
  const w = optimizedWords(at, now);
  const days = daysSince(at, now);
  return { text: `Optimized ${/^(Today|Yesterday)$/.test(w) ? w.toLowerCase() : w}`, tone: days !== null && days > OPTIMIZED_LONG_AGO_DAYS ? "look" : "ok" };
}

/** The row's sentence on when a drive was last optimized. */
export function optimizedLine(at: string | null | undefined, now = new Date()): string {
  if (!at) return "Windows' log doesn't say when it was last optimized.";
  const w = optimizedWords(at, now);
  return `Last optimized ${/^(Today|Yesterday)$/.test(w) ? w.toLowerCase() : /ago$/.test(w) ? w : `on ${w}`}.`;
}

/** The health a scan line gives, in Windows' own words: "Healthy", "Spot fix needed". */
export const scanWords = (line: string | undefined): string => {
  const s = scanState(line);
  return s === "unknown" ? (line?.trim() ? "Not reported" : "As it is now") : SCAN_LINES[s];
};

function rows(op: DriveCareOp, before?: string, after?: string): [string, string, string][] {
  const place = DRIVE_CARE_WORDS[op.action].place;
  switch (op.action) {
    case "scan": return [[place, scanWords(before), after === undefined ? "Unchanged" : scanWords(after)]];
    case "retrim": return [[place, before === undefined ? "As it is now" : optimizedWords(optimizedAt(before)), after === undefined ? "Now" : optimizedWords(optimizedAt(after))]];
    case "defrag": {
      const pct = (line?: string) => { const f = fragmentation(line); return f ? `${f.percent}%` : "Not read"; };
      return [[place, before === undefined ? "As it is now" : pct(before), after === undefined ? "Less" : pct(after)]];
    }
  }
}

export const driveCareRule: NativeRule<DriveCareOp> = {
  canonical,
  // A scan only looks; retrim and defrag keep the drive busy and can't be undone, but change no file. The helper's check gives the same.
  tier: (op) => (op.action === "scan" ? 1 : 2),
  admin: true,
  reasons: (op) => [DRIVE_CARE_WORDS[op.action].why],
  title: (op) => DRIVE_CARE_WORDS[op.action].done(op.drive),
  rows,
};

// ----- What a scan found, and what to do next -----

/** What a scan's result means for the person, and the steps when a fix is needed. Rig never runs the fix itself. */
export function scanNext(state: ScanState, drive: string, system: boolean): { head: string; text: string; steps: string[] } {
  const admin = "Open Start, type cmd, right-click Command Prompt and choose Run as administrator.";
  switch (state) {
    case "healthy":
      return { head: `No errors found on ${drive}:`, text: "Windows checked it and found nothing to fix.", steps: [] };
    case "scanNeeded":
      return { head: `Windows wants another look at ${drive}:`, text: "The scan didn't finish its check. Scan it again in a while.", steps: [] };
    case "spotFix":
      return system
        ? { head: `Windows found errors on ${drive}:`, text: "They can be fixed quickly, but on the drive Windows runs from that happens at the next restart.", steps: ["Save your work and close your apps.", admin, `Type chkdsk ${drive}: /spotfix and press Enter.`, "Type Y when it asks to check at the next restart, then restart. The fix takes a few seconds."] }
        : { head: `Windows found errors on ${drive}:`, text: `They can be fixed in a few seconds. ${drive}: is unavailable while that runs.`, steps: [`Close anything that uses ${drive}:.`, admin, `Type chkdsk ${drive}: /spotfix and press Enter.`] };
    case "fullRepair":
      return {
        head: `${drive}: needs a full repair`,
        text: system ? "The repair runs at the next restart, before Windows starts, and can take an hour or more." : `The repair takes ${drive}: offline while it runs, which can take an hour or more.`,
        steps: [
          `Back up anything important on ${drive}: first, if you can.`, admin, `Type chkdsk ${drive}: /f and press Enter.`,
          ...(system ? ["Type Y when it asks to check at the next restart, then restart and let it finish."] : [`Type Y if it asks to take ${drive}: offline, and wait for it to finish.`]),
        ],
      };
    case "unknown":
      return { head: `Rig couldn't read what the scan found on ${drive}:`, text: "Windows didn't report the drive's health. Scan again, or check the drive in File Explorer: right-click it, Properties, Tools, Check.", steps: [] };
  }
}

// ----- The read on the row: TRIM, Windows' weekly optimize, when each drive was last optimized -----

/** What the row shows without asking anything. Null where Windows didn't say. */
export interface DriveCareRead {
  /** Whether Windows sends TRIM to SSDs (DisableDeleteNotification 0 or unset). */
  trim: "on" | "off" | null;
  /** Whether Windows' weekly optimize (the ScheduledDefrag task) is on. */
  weekly: "on" | "off" | null;
  /** When each drive letter was last optimized, local time "2026-12-14 09:30". */
  last: Record<string, string>;
}

/** The fixed read-only script for the row's read, run as the person. Rig's own, checked as a read like any. */
export const driveCareScript = [
  "Get-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem' -Name 'DisableDeleteNotification' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'DisableDeleteNotification' | ForEach-Object { 'trim=' + $_ }",
  "Get-ScheduledTask -TaskPath '\\Microsoft\\Windows\\Defrag\\' -TaskName 'ScheduledDefrag' -ErrorAction SilentlyContinue | ForEach-Object { 'weekly=' + $_.State }",
  "Get-WinEvent -ProviderName 'Microsoft-Windows-Defrag' -MaxEvents 200 -ErrorAction SilentlyContinue | Where-Object -Property Id -EQ -Value 258 | ForEach-Object { 'opt=' + $_.TimeCreated.Ticks + '|' + $_.Message }",
  "'end=1'",
].join("\n");

/** .NET ticks (100 ns since 0001-01-01, local time as PowerShell prints them) as "2026-12-14 09:30". */
function ticksText(ticks: string): string | null {
  if (!/^\d{15,19}$/.test(ticks)) return null;
  const ms = Number((BigInt(ticks) - 621355968000000000n) / 10000n);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  // The ticks are the PC's local time, so they're read back as UTC fields to keep the clock time the PC showed.
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** The row's read from what the script printed. Newest optimize first in the log, so the first one per letter wins. */
export function parseDriveCare(printed: string): DriveCareRead {
  const out: DriveCareRead = { trim: null, weekly: null, last: {} };
  let trimSeen = false, ended = false;
  for (const raw of printed.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("trim=")) { trimSeen = true; out.trim = line.slice(5).trim() === "0" ? "on" : /^\d+$/.test(line.slice(5).trim()) ? "off" : null; }
    else if (line === "end=1") ended = true;
    else if (line.startsWith("weekly=")) out.weekly = /^disabled$/i.test(line.slice(7).trim()) ? "off" : line.slice(7).trim() ? "on" : null;
    else if (line.startsWith("opt=")) {
      const [ticks, ...msg] = line.slice(4).split("|");
      const at = ticksText(ticks.trim());
      for (const m of msg.join("|").matchAll(/\(([A-Za-z]):\)/g)) {
        const l = m[1].toUpperCase();
        if (at && !out.last[l]) out.last[l] = at;
      }
    }
  }
  // Windows sends TRIM when the value isn't there at all; the script prints nothing for it then, as long as it ran to the end.
  if (!trimSeen && ended) out.trim = "on";
  return out;
}

/** The recipe step that turns TRIM back on. */
export const TRIM_ON: RecipeStep = { kind: "recipe", id: "trim", params: { state: "on" } };
