// Making room for real: the cleanups Rig makes itself, the biggest folders and files on a drive, and duplicates.
//
// Two native ops (change.ts):
//   cleanup  Windows' own Disk Cleanup, run by the helper with admin rights for the places the person ticked
//            (helper/RigHelper/Space.cs). Rig writes no file in the Windows folder itself: it ticks Windows' own
//            cleaners (the VolumeCaches handlers) for one run of System32's cleanmgr, and takes the ticks away after.
//            Windows' caches it makes again are amber with nothing to undo; the previous Windows is red, on a card
//            of its own, because it can't come back.
//   recycle  As the person, in the helper's worker. `send` moves files and folders the person picked to the Recycle
//            Bin, the way File Explorer's Delete does, and Undo puts each back where it was. `empty` empties the
//            Recycle Bin with Windows' own call, red and on a card of its own, because emptied files are gone.
//
// Two reads, made by the worker as the person so they show only what the person could open themselves:
//   step.space  one folder's children, biggest first, each sized (folders below it too), for the drill-down.
//   step.dupes  files of the same size and the same contents in the person's own folders and on other drives.
//
// Nothing here comes from the model: the places are Rig's own list, and a path to recycle is checked against the same
// rule here, on the server and in the helper (recycleBlock and Space.cs Blocked).

import type { NativeRule } from "./change";
import type { DiffRow } from "./model";
import { spaceText } from "./space";
import { textOnNeverList } from "./check";

// ----- cleanup -----

/** The places Windows' own Disk Cleanup clears for Rig, each one cleaner (or two) of Windows' own. */
export type CleanPlace = "temp" | "deliveryOptimization" | "crashDumps" | "updateCleanup" | "windowsOld";
export const CLEAN_PLACES: readonly CleanPlace[] = ["temp", "deliveryOptimization", "crashDumps", "updateCleanup", "windowsOld"];

export interface CleanupOp {
  name: "cleanup";
  /** Windows' places to clear, in Rig's own order. The previous Windows only ever goes alone. */
  places: CleanPlace[];
}

/** Rig's words for each place: on the tile, on the card and in the changes log. */
export const CLEAN_WORDS: Record<CleanPlace, { title: string; short: string; what: string }> = {
  temp: { title: "Temporary files", short: "temporary files", what: "Files Windows and apps left behind more than a week ago. Files in use stay." },
  deliveryOptimization: { title: "Delivery Optimization files", short: "Delivery Optimization files", what: "Pieces of updates Windows keeps to share with other PCs." },
  crashDumps: { title: "Crash reports", short: "crash reports", what: "Records saved when Windows or an app crashed." },
  updateCleanup: { title: "Old versions of updates", short: "old versions of updates", what: "Copies of updates newer ones replaced. Windows works out what's safe to remove." },
  windowsOld: { title: "Previous version of Windows", short: "the previous version of Windows", what: "Your old Windows from the last big update, kept only for going back." },
};

export const CLEANUP_WORDS = {
  tier: "Windows' own Disk Cleanup clears these. They're caches Windows makes again, so there's nothing to undo.",
  oldTier: "Removes the copy of your previous Windows. After this you can't go back to that version.",
  alone: "The previous version of Windows goes on a card of its own, because it can't come back.",
  none: "Pick at least one place to clear.",
  unknown: "That isn't one of the places Rig clears.",
  how: "Rig ticks these in Windows' own Disk Cleanup and runs it once. It can take a few minutes. Rig writes nothing in the Windows folder itself.",
  noUndo: "No. Windows makes these again as it needs them, so there's nothing to put back.",
  oldNoUndo: "No. Once it's gone you can't go back to the previous version of Windows.",
  /** The size Windows works out itself, for old versions of updates. */
  windowsDecides: "Sized by Windows",
  cleared: "Cleared",
} as const;

/** The op as the helper keeps it: known places only, once each, in Rig's order; the previous Windows alone. */
export function canonicalCleanup(raw: Record<string, unknown>): CleanupOp | string {
  if (!Array.isArray(raw.places) || raw.places.length === 0) return CLEANUP_WORDS.none;
  if (raw.places.some((p) => typeof p !== "string" || !(CLEAN_PLACES as readonly string[]).includes(p))) return CLEANUP_WORDS.unknown;
  const places = CLEAN_PLACES.filter((p) => (raw.places as string[]).includes(p));
  if (places.includes("windowsOld") && places.length > 1) return CLEANUP_WORDS.alone;
  return { name: "cleanup", places };
}

/** "temp=4.4\nupdateCleanup=?": the helper's line, one place a line, gigabytes with one decimal; "?" for Windows' own size. */
export function cleanupSizesOf(line: string | undefined): Partial<Record<CleanPlace, number | null>> {
  const out: Partial<Record<CleanPlace, number | null>> = {};
  for (const part of (line ?? "").split(/\r?\n/)) {
    const m = /^([a-zA-Z]+)=(\?|\d+(?:\.\d+)?)$/.exec(part.trim());
    if (!m || !(CLEAN_PLACES as readonly string[]).includes(m[1])) continue;
    out[m[1] as CleanPlace] = m[2] === "?" ? null : Number(m[2]);
  }
  return out;
}

const listWords = (words: string[]) => (words.length <= 1 ? words[0] ?? "" : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
const gbWords = (gb: number | null | undefined, fallback: string) => (gb === null ? CLEANUP_WORDS.windowsDecides : gb === undefined ? fallback : gb < 0.1 ? "Under 0.1 GB" : spaceText(gb));

export function cleanupRows(op: CleanupOp, before?: string, after?: string): DiffRow[] {
  const b = cleanupSizesOf(before), a = cleanupSizesOf(after);
  // Old versions of updates have no size before or after: Windows works out what to remove as it runs.
  return op.places.map((p) => [CLEAN_WORDS[p].title, gbWords(b[p], "As it is now"), after === undefined || a[p] === null ? CLEANUP_WORDS.cleared : gbWords(a[p], CLEANUP_WORDS.cleared)]);
}

export function cleanupTitle(op: CleanupOp): string {
  if (op.places[0] === "windowsOld") return "Removed the previous version of Windows";
  const shorts = op.places.map((p) => CLEAN_WORDS[p].short);
  return `Cleared ${listWords(shorts.length > 3 ? [...shorts.slice(0, 2), `${shorts.length - 2} more`] : shorts)}`;
}

export const cleanupRule: NativeRule<CleanupOp> = {
  canonical: canonicalCleanup,
  tier: (op) => (op.places.includes("windowsOld") ? 3 : 2),
  admin: true,
  reasons: (op) => [op.places.includes("windowsOld") ? CLEANUP_WORDS.oldTier : CLEANUP_WORDS.tier],
  title: cleanupTitle,
  rows: cleanupRows,
};

/** The gigabytes a cleanup freed, from the helper's lines before and after; null when it can't tell. */
export function cleanupFreed(before: string | undefined, after: string | undefined): number | null {
  const b = cleanupSizesOf(before), a = cleanupSizesOf(after);
  let sum = 0, any = false;
  for (const p of CLEAN_PLACES) {
    const x = b[p], y = a[p];
    if (typeof x === "number" && typeof y === "number") { sum += Math.max(0, x - y); any = true; }
  }
  return any ? Math.round(sum * 10) / 10 : null;
}

// ----- recycle -----

/** Most items one card sends to the Recycle Bin. */
export const RECYCLE_MAX = 50;

export type RecycleOp =
  | { name: "recycle"; action: "send"; paths: string[] }
  | { name: "recycle"; action: "empty" };

export const RECYCLE_WORDS = {
  sendTier: "Moves them to the Recycle Bin, like Delete in File Explorer. Undo puts each back where it was, while they're still in the bin.",
  emptyTier: "Empties the Recycle Bin. What's in it is gone for good, and Rig can't bring it back.",
  sendHow: "Rig moves each one to the Recycle Bin the way File Explorer's Delete does. Nothing is deleted for good: Undo, or Restore in the Recycle Bin, puts it back.",
  emptyHow: "Windows empties the Recycle Bin on every drive. Look inside it first if you're not sure.",
  sendUndo: "Yes. Undo puts each one back where it was, as long as it's still in the Recycle Bin.",
  emptyUndo: "No. Emptied files are gone for good.",
  here: "Their folders",
  inBin: "Recycle Bin",
  empty: "Empty",
  path: "Each item needs its full path, like D:\\Videos\\old.mp4.",
  tooMany: `Rig sends up to ${RECYCLE_MAX} items on one card.`,
  twice: "The same item is on the card twice.",
  action: "action must be send or empty.",
} as const;

const LETTER_PATH = /^[A-Za-z]:\\/;
/** Names Windows keeps at the top of every drive, and its own files there. Rig never sends these or anything in them. */
const ROOT_KEPT = new Set(["windows", "program files", "program files (x86)", "programdata", "$recycle.bin", "system volume information", "recovery", "boot", "config.msi", "perflogs", "$winreagent", "$sysreset", "$windows.~bt", "$windows.~ws", "windows.old", "documents and settings", "msocache", "onedrivetemp", "program files (arm)", "windowsapps", "wpsystem", "wudownloadcache", "deliveryoptimization"]);
const ROOT_FILES = new Set(["pagefile.sys", "hiberfil.sys", "swapfile.sys", "bootmgr", "bootnxt", "dumpstack.log", "dumpstack.log.tmp", ".gamingroot"]);
/** The backups Windows itself makes at the top of a drive: a system image, and File History. */
const ROOT_BACKUPS = new Set(["windowsimagebackup", "filehistory"]);
/** Launchers' folders of installed games at the top of a drive. A game goes from its launcher, never by its folder. */
const GAME_ROOTS = new Set(["xboxgames", "steamlibrary", "epic games", "riot games", "gog games", "ea games", "origin games"]);
/** A person's own folders, which Windows and apps look for by place: what's inside can go, the folder itself stays. */
const OWN_FOLDERS = new Set(["desktop", "documents", "downloads", "pictures", "music", "videos", "favorites", "links", "contacts", "searches", "saved games", "3d objects"]);
/** In AppData, folders that hold every app's settings and data. The Store's, Microsoft's and installed programs keep all they hold. */
const APPDATA_WHOLE = new Set(["local\\packages", "local\\microsoft", "local\\programs", "roaming\\microsoft"]);

/** What each reason says, and in a few words for a row. The helper gives the same whole reasons (Space.cs Blocked). */
const KEPT = {
  windows: (name: string) => ({ whole: `${name} at the top of a drive is Windows' or your apps' own, so Rig never sends anything there to the Recycle Bin.`, short: "Windows' or an app's: Rig leaves it" }),
  inetpub: { whole: "Keep inetpub, even when it's empty. It's part of a Windows security fix from April 2025, and Microsoft says not to delete it.", short: "Part of a Windows security fix, so it stays" },
  games: (name: string) => ({ whole: `${name} holds installed games. Uninstall a game from its launcher instead, so it goes cleanly and you can install it again.`, short: "Installed games: uninstall them from their launcher" }),
  backup: (name: string) => ({ whole: `${name} holds the backups Windows made. Remove old ones in Windows' backup settings, so the ones left still work.`, short: "Windows' backups, so they stay" }),
  file: (name: string) => ({ whole: `${name} is Windows' own file, so Rig leaves it.`, short: "Windows' own file" }),
  account: { whole: "Rig never sends a whole account's folder, or the Users folder, to the Recycle Bin.", short: "Holds whole accounts: open it to pick inside" },
  accountFile: (name: string) => ({ whole: `${name} holds an account's Windows settings, so Rig leaves it.`, short: "An account's Windows settings" }),
  own: (name: string) => ({ whole: `Windows and your apps save to ${name}, so Rig keeps the folder. Open it to pick what's inside.`, short: "Open it to pick inside" }),
  oneDrive: { whole: "Sending the whole OneDrive folder away would delete your files online too. Open it to pick what's inside.", short: "Your files online too: open it to pick inside" },
  appData: { whole: "Your apps keep their settings and data here, so Rig leaves it. Uninstall an app to remove what it keeps.", short: "Your apps' settings and data" },
  drive: { whole: "Rig never sends a whole drive to the Recycle Bin.", short: "A whole drive" },
};
/** Names Windows keeps for devices, which a path can't hold. */
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Why one path can't go to the Recycle Bin by Rig's rule, whole and in a few words, or null. */
function keptBy(path: string): { whole: string; short: string } | null {
  const bad = { whole: RECYCLE_WORDS.path, short: "Rig can't pick this one" };
  if (typeof path !== "string" || !LETTER_PATH.test(path) || path.length > 400 || /[\x00-\x1f*?"<>|/]/.test(path) || path.indexOf(":", 2) >= 0) return bad;
  const parts = path.slice(3).split("\\");
  if (parts.length === 0 || parts.some((p) => p === "" || p === "." || p === ".." || /[ .]$/.test(p) || DEVICE.test(p))) return path.length <= 3 ? KEPT.drive : bad;
  const low = parts.map((p) => p.toLowerCase());
  const [top, account, own] = low;
  if (top === "inetpub") return KEPT.inetpub;
  if (ROOT_KEPT.has(top)) return KEPT.windows(parts[0]);
  if (ROOT_BACKUPS.has(top)) return KEPT.backup(parts[0]);
  if (GAME_ROOTS.has(top) || low.includes("steamapps")) return KEPT.games(GAME_ROOTS.has(top) ? parts[0] : "A steamapps folder");
  if (low.length === 1 && ROOT_FILES.has(top)) return KEPT.file(parts[0]);
  if (top !== "users") return null;
  if (low.length <= 2 || account === "all users" || account === "default" || account === "default user") return KEPT.account;
  if (low.length === 3 && /^ntuser\./.test(own)) return KEPT.accountFile(parts[2]);
  if (low.length === 3 && OWN_FOLDERS.has(own)) return KEPT.own(parts[2]);
  if (low.length === 3 && /^onedrive( - .+)?$/.test(own)) return KEPT.oneDrive;
  if (own === "appdata" && (low.length <= 4 || APPDATA_WHOLE.has(`${low[3]}\\${low[4]}`))) return KEPT.appData;
  return null;
}

/** Why one path can't go to the Recycle Bin by Rig's rule, or null. The helper holds every path to the same rule (Space.cs Blocked). */
export const recycleBlock = (path: string): string | null => keptBy(path)?.whole ?? null;

/** Why something in a folder has no tick, in a few words for its row; the whole reason is `kept`. */
export function keptShort(e: SpaceEntry): string {
  if (e.kind === "link") return "Points to another place";
  return keptBy(e.path)?.short ?? (/installed games/.test(e.kept ?? "") ? KEPT.games("").short : "Windows' or an app's: Rig leaves it");
}

/** The op as the helper keeps it, or what is wrong with it. */
export function canonicalRecycle(raw: Record<string, unknown>): RecycleOp | string {
  if (raw.action === "empty") return { name: "recycle", action: "empty" };
  if (raw.action !== "send") return RECYCLE_WORDS.action;
  if (!Array.isArray(raw.paths) || raw.paths.length === 0) return RECYCLE_WORDS.path;
  if (raw.paths.length > RECYCLE_MAX) return RECYCLE_WORDS.tooMany;
  const paths: string[] = [];
  for (const p of raw.paths) {
    if (typeof p !== "string") return RECYCLE_WORDS.path;
    const no = recycleBlock(p);
    if (no) return no;
    const tidy = p.charAt(0).toUpperCase() + p.slice(1);
    if (paths.some((q) => q.toLowerCase() === tidy.toLowerCase() || tidy.toLowerCase().startsWith(q.toLowerCase() + "\\") || q.toLowerCase().startsWith(tidy.toLowerCase() + "\\"))) return RECYCLE_WORDS.twice;
    paths.push(tidy);
  }
  return { name: "recycle", action: "send", paths };
}

/** "3 of 3 here, 4.20 GB" (send) or "12 items, 3.04 GB" / "Empty" (empty): the helper's line, read back. */
export function recycleRead(line: string | undefined): { here?: number; of?: number; items?: number; gb?: number; empty?: boolean } {
  const t = (line ?? "").trim();
  if (t === "Empty") return { empty: true, items: 0, gb: 0 };
  const send = /^(\d+) of (\d+) here(?:, (\d+(?:\.\d+)?) GB)?$/.exec(t);
  if (send) return { here: Number(send[1]), of: Number(send[2]), ...(send[3] ? { gb: Number(send[3]) } : {}) };
  const bin = /^(\d+) items?, (\d+(?:\.\d+)?) GB$/.exec(t);
  return bin ? { items: Number(bin[1]), gb: Number(bin[2]) } : {};
}

const itemsWord = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "item" : "items"}`;
const fileName = (p: string) => p.split("\\").filter(Boolean).pop() ?? p;

export function recycleRows(op: RecycleOp, before?: string, after?: string): DiffRow[] {
  if (op.action === "empty") {
    const b = recycleRead(before), a = recycleRead(after);
    const words = (r: ReturnType<typeof recycleRead>, raw?: string) => (r.empty ? RECYCLE_WORDS.empty : r.items != null && r.gb != null ? `${itemsWord(r.items)}, ${spaceText(r.gb)}` : raw?.trim() || "As it is now");
    return [["Recycle Bin", words(b, before), after === undefined ? RECYCLE_WORDS.empty : words(a, after)]];
  }
  const name = op.paths.length === 1 ? fileName(op.paths[0]) : itemsWord(op.paths.length);
  const b = recycleRead(before), a = recycleRead(after);
  const where = (r: ReturnType<typeof recycleRead>, fallback: string) =>
    r.here == null || r.of == null ? fallback : r.here === r.of ? RECYCLE_WORDS.here : r.here === 0 ? RECYCLE_WORDS.inBin : `${r.here} of ${r.of} in their folders`;
  const size = b.gb != null ? ` (${spaceText(b.gb)})` : "";
  return [[`${name}${size}`, where(b, RECYCLE_WORDS.here), after === undefined ? RECYCLE_WORDS.inBin : where(a, RECYCLE_WORDS.inBin)]];
}

export const recycleRule: NativeRule<RecycleOp> = {
  canonical: canonicalRecycle,
  tier: (op) => (op.action === "empty" ? 3 : 2),
  reasons: (op) => [op.action === "empty" ? RECYCLE_WORDS.emptyTier : RECYCLE_WORDS.sendTier],
  title: (op) => (op.action === "empty" ? "Emptied the Recycle Bin" : `Sent ${op.paths.length === 1 ? fileName(op.paths[0]) : itemsWord(op.paths.length)} to the Recycle Bin`),
  // Each path is held to the never list, so Rig's own files never go (the helper's check gives the same).
  never: (op) => (op.action === "send" ? op.paths.map((p) => textOnNeverList(p, "run")).find((x) => x) ?? null : null),
  rows: recycleRows,
};

// ----- What the worker reads: a folder's biggest children, and duplicates -----

/** One thing in a folder, as the worker read it as the person. */
export interface SpaceEntry {
  name: string;
  /** Its full path. */
  path: string;
  kind: "folder" | "file" | "link";
  bytes: number;
  /** Files in a folder and below it. */
  files?: number;
  /** Last changed, ms since 1970. */
  modified?: number;
  /** Sizing ran out of time, so it holds at least this much. */
  partial?: true;
  /** The person can't open it. */
  denied?: true;
  /** Why Rig won't send it to the Recycle Bin, when it won't. */
  kept?: string;
}

export interface SpaceFolder {
  path: string;
  /** Biggest first. */
  entries: SpaceEntry[];
  /** What's left after the biggest: how many and how much. */
  rest?: { count: number; bytes: number };
  /** Everything in the folder together. */
  bytes: number;
  partial?: true;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const PATH_OK = /^[A-Za-z]:\\[^\x00-\x1f]{0,400}$/;

/** The worker's `step.space` answer, read as outside data: anything that doesn't fit is left out. Rig's own rule marks what it keeps. */
export function cleanSpace(raw: unknown): SpaceFolder {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const path = typeof r.path === "string" && PATH_OK.test(r.path) ? r.path : "";
  const entries: SpaceEntry[] = [];
  for (const x of Array.isArray(r.entries) ? r.entries : []) {
    if (!x || typeof x !== "object") continue;
    const e = x as Record<string, unknown>;
    const bytes = num(e.bytes);
    if (typeof e.name !== "string" || !e.name || e.name.length > 260 || /[\\/\x00-\x1f]/.test(e.name) || bytes == null) continue;
    if (e.kind !== "folder" && e.kind !== "file" && e.kind !== "link") continue;
    const full = path ? `${path.replace(/\\$/, "")}\\${e.name}` : "";
    if (!full) continue;
    const helperKept = typeof e.kept === "string" && e.kept.length <= 200 ? e.kept : undefined;
    const kept = recycleBlock(full) ?? (e.kind === "link" ? "It points to another place, so Rig leaves it." : helperKept);
    entries.push({
      name: e.name, path: full, kind: e.kind, bytes,
      ...(num(e.files) != null ? { files: Math.round(num(e.files)!) } : {}),
      ...(num(e.modified) != null ? { modified: num(e.modified)! } : {}),
      ...(e.partial === true ? { partial: true as const } : {}),
      ...(e.denied === true ? { denied: true as const } : {}),
      ...(kept ? { kept } : {}),
    });
  }
  entries.sort((a, b) => b.bytes - a.bytes);
  const rest = r.rest && typeof r.rest === "object" ? r.rest as Record<string, unknown> : null;
  const restCount = num(rest?.count), restBytes = num(rest?.bytes);
  const total = num(r.bytes) ?? entries.reduce((n, e) => n + e.bytes, 0) + (restBytes ?? 0);
  return {
    path, entries, bytes: total,
    ...(restCount && restBytes != null ? { rest: { count: Math.round(restCount), bytes: restBytes } } : {}),
    ...(r.partial === true || entries.some((e) => e.partial) ? { partial: true as const } : {}),
  };
}

/** One set of files with the same contents. */
export interface DupeGroup {
  /** Each file's size. */
  bytes: number;
  /** Newest first: the first is the one Rig keeps. */
  files: { path: string; modified: number }[];
  /** Too big to read whole in time: the same size, and the same at 256 places along each file. Never ticked for the person. */
  sampled?: true;
}
export interface DupeRead {
  /** Most space wasted first. */
  groups: DupeGroup[];
  /** Where it looked, in the person's words: "your folders and D:". */
  looked: string[];
  /** It ran out of time before it had compared everything. */
  partial?: true;
}

/** The worker's `step.dupes` answer, read as outside data. Paths Rig's rule keeps never make a group. */
export function cleanDupes(raw: unknown): DupeRead {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const groups: DupeGroup[] = [];
  for (const x of Array.isArray(r.groups) ? r.groups : []) {
    if (!x || typeof x !== "object") continue;
    const g = x as Record<string, unknown>;
    const bytes = num(g.bytes);
    if (bytes == null || bytes === 0 || !Array.isArray(g.files)) continue;
    const files = (g.files as unknown[]).flatMap((f) => {
      const o = (f ?? {}) as Record<string, unknown>;
      return typeof o.path === "string" && PATH_OK.test(o.path) && !recycleBlock(o.path) ? [{ path: o.path, modified: num(o.modified) ?? 0 }] : [];
    });
    const unique = files.filter((f, i) => files.findIndex((o) => o.path.toLowerCase() === f.path.toLowerCase()) === i);
    if (unique.length < 2) continue;
    groups.push({ bytes, files: unique.sort((a, b) => b.modified - a.modified), ...(g.sampled === true ? { sampled: true as const } : {}) });
  }
  groups.sort((a, b) => b.bytes * (b.files.length - 1) - a.bytes * (a.files.length - 1));
  const looked = (Array.isArray(r.looked) ? r.looked : []).filter((l): l is string => typeof l === "string" && l.length > 0 && l.length <= 80);
  return { groups, looked, ...(r.partial === true ? { partial: true as const } : {}) };
}

/** Bytes as File Explorer writes them: "4.2 GB", "820 MB", "12 KB". */
export function bytesText(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return spaceText(gb);
  const mb = bytes / 1024 ** 2;
  if (mb >= 1) return `${Math.round(mb).toLocaleString("en-US")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("en-US")} KB`;
}

/** The space duplicates take beyond one copy of each. */
export const dupeWaste = (groups: DupeGroup[]) => groups.reduce((n, g) => n + g.bytes * (g.files.length - 1), 0);

/** The parent of a path, or null at a drive's top: "C:\\Users\\Alex" is "C:\\Users"; "C:\\Users" is "C:\\". */
export function parentPath(path: string): string | null {
  const t = path.replace(/\\+$/, "");
  if (/^[A-Za-z]:$/.test(t)) return null;
  const at = t.lastIndexOf("\\");
  return at <= 2 ? `${t.slice(0, 2)}\\` : t.slice(0, at);
}

/** Each step from the drive down to the folder, for the breadcrumb: [["C:", "C:\\"], ["Users", "C:\\Users"], …]. */
export function pathCrumbs(path: string): [string, string][] {
  const t = path.replace(/\\+$/, "");
  const [drive, ...rest] = t.split("\\");
  const out: [string, string][] = [[drive.toUpperCase(), `${drive.toUpperCase()}\\`]];
  let at = drive.toUpperCase();
  for (const part of rest) { at = `${at}\\${part}`; out.push([part, at]); }
  return out;
}
