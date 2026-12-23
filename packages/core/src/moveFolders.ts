// Making room on a nearly full drive by moving things to one with room: the person's own folders (Downloads,
// Documents, Pictures, Videos, Music, Desktop) the way Windows' Location tab moves them, game libraries with the
// launcher's own Move, and other big folders by hand.
//
// A known folder moves by the native op `moveKnownFolder` (helper/RigHelper/KnownFolders.cs), as the person and never
// elevated: it checks the drive has room, copies every file, checks each copy, points Windows at the new place
// (SHSetKnownFolderPath, which writes User Shell Folders and Shell Folders), and removes the old copy only after that.
// Undo moves it back the same way. Games never move behind a launcher's back: Rig gives the launcher's own steps.

import type { DriveMap } from "./model";
import type { NativeRule } from "./change";
import { gameTitle } from "./roomForGames";
import { spaceText } from "./space";

export type KnownFolder = "downloads" | "documents" | "pictures" | "videos" | "music" | "desktop";

/** Each folder Rig moves, by its op id: its name on screen, which is also its folder's own name. */
export const KNOWN_FOLDERS: Record<KnownFolder, { name: string }> = {
  downloads: { name: "Downloads" },
  documents: { name: "Documents" },
  pictures: { name: "Pictures" },
  videos: { name: "Videos" },
  music: { name: "Music" },
  desktop: { name: "Desktop" },
};
export const KNOWN_FOLDER_IDS = Object.keys(KNOWN_FOLDERS) as KnownFolder[];

/**
 * Moves one of the person's known folders to another drive. `to` is a drive letter ("D"): the helper makes the folder
 * there as `D:\Users\<the account's folder name>\Downloads`, like the layout on the Windows drive. A full folder path
 * is taken too, for someone who wants it somewhere else; never a drive's top, another known folder or a Windows folder.
 */
export interface MoveFolderOp {
  name: "moveKnownFolder";
  folder: KnownFolder;
  to: string;
}

/** The words for a folder move, the same on the card, in the panel and in the changes log. */
export const MOVE_WORDS = {
  tier: "Rig copies the folder, checks every file, points Windows and your apps at the new place, and only then removes the old copy.",
  undo: "Undo moves it back the same way, which needs as much free room again on the drive it came from.",
  root: "Rig won't move a folder into the top of a drive. Give the drive's letter, and Rig makes a folder for it there.",
  system: "Rig won't move a folder into Windows' or programs' own folders.",
  path: "That isn't a folder Rig can move to. Give a drive letter, like D, or a full folder path on a drive inside the PC.",
  folder: "Rig moves only Downloads, Documents, Pictures, Videos, Music and Desktop.",
} as const;

const PATH = /^[A-Za-z]:\\[^<>:"|?*\x00-\x1f]{1,200}$/;
/** Windows' own folders and programs' folders, at the top of any drive. */
const SYSTEM_TOP = /^[a-z]:\\(windows|program files|program files \(x86\)|programdata|recovery|boot|system volume information|\$[^\\]*)(\\|$)/i;

/** The drive letter a move goes to, like "D". */
export function moveLetter(op: Pick<MoveFolderOp, "to">): string {
  return op.to.charAt(0).toUpperCase();
}

/** The op as Rig keeps it, or what's wrong with it in plain words. */
export function canonicalMove(raw: Record<string, unknown>): MoveFolderOp | string {
  const folder = typeof raw.folder === "string" ? raw.folder.toLowerCase() : "";
  if (!Object.hasOwn(KNOWN_FOLDERS, folder)) return MOVE_WORDS.folder;
  const given = typeof raw.to === "string" ? raw.to.trim() : "";
  const to = /^[A-Za-z]:\\.+\\$/.test(given) ? given.slice(0, -1) : given;
  const letter = /^([A-Za-z]):?$/.exec(to);
  if (letter) return { name: "moveKnownFolder", folder: folder as KnownFolder, to: letter[1].toUpperCase() };
  if (/^[A-Za-z]:\\?$/.test(to)) return MOVE_WORDS.root;
  if (!PATH.test(to) || /\\\.{1,2}(\\|$)|\\\\|[. \\]$|[. ]\\/.test(to)) return MOVE_WORDS.path;
  if (SYSTEM_TOP.test(to)) return MOVE_WORDS.system;
  return { name: "moveKnownFolder", folder: folder as KnownFolder, to: to.charAt(0).toUpperCase() + to.slice(1) };
}

/**
 * The helper's read of a folder move: the folder's place now on the first line and, while it isn't there yet, "to" and
 * where it goes on the second.
 */
export function moveRead(read: string | undefined): { now?: string; to?: string } {
  const [now, next] = (read ?? "").split("\n").map((l) => l.trim());
  return { ...(now ? { now } : {}), ...(next?.startsWith("to ") ? { to: next.slice(3) } : {}) };
}

/** Where the folder goes, in a few words, before the helper has read it: "D:", or the folder path given. */
const toText = (op: MoveFolderOp) => (op.to.length === 1 ? `${op.to}:` : op.to);

export const moveFolderRule: NativeRule<MoveFolderOp> = {
  canonical: canonicalMove,
  tier: () => 2,
  reasons: () => [MOVE_WORDS.tier],
  title: (op) => `Moved ${KNOWN_FOLDERS[op.folder].name} to ${moveLetter(op)}:`,
  rows: (op, before, after) => {
    const b = moveRead(before), a = moveRead(after);
    return [[`${KNOWN_FOLDERS[op.folder].name} folder`, b.now ?? "Where it is now", a.now ?? b.to ?? toText(op)]];
  },
};

// ----- What the helper reads of the person's folders -----

/** One known folder as the helper read it, as the person: where it is and how much it holds. */
export interface KnownFolderSize {
  id: KnownFolder;
  path: string;
  gb: number;
  files: number;
  /** Sizing stopped at its time limit, so it holds at least this much. */
  partial?: boolean;
  /** It's kept in OneDrive, which moves it in its own settings. */
  oneDrive?: boolean;
}
export interface KnownFolderRead { folders: KnownFolderSize[] }

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** The helper's `step.folders` answer, read as outside data: anything that doesn't fit is left out. */
export function cleanFolders(raw: unknown): KnownFolderRead {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { folders?: unknown }).folders) ? (raw as { folders: unknown[] }).folders : [];
  const folders: KnownFolderSize[] = [];
  for (const f of list) {
    if (!f || typeof f !== "object") continue;
    const x = f as Record<string, unknown>;
    const bytes = num(x.bytes), files = num(x.files);
    if (typeof x.id !== "string" || !Object.hasOwn(KNOWN_FOLDERS, x.id) || folders.some((k) => k.id === x.id)) continue;
    if (typeof x.path !== "string" || !PATH.test(x.path) || bytes == null || files == null) continue;
    folders.push({
      id: x.id as KnownFolder, path: x.path, gb: Math.round((bytes / 1024 ** 3) * 10) / 10, files: Math.round(files),
      ...(x.partial === true ? { partial: true } : {}), ...(x.oneDrive === true ? { oneDrive: true } : {}),
    });
  }
  return { folders };
}

// ----- The Make room panel -----

export type Launcher = "steam" | "epic" | "xbox" | "gog";

/** Something on a nearly full drive that could live on another one. */
export type RoomItem =
  | { kind: "folder"; id: KnownFolder; name: string; gb: number; path?: string; partial?: boolean; oneDrive?: boolean }
  | { kind: "game"; name: string; gb: number; launcher?: Launcher }
  | { kind: "other"; name: string; gb: number };

/** A drive things could move to. */
export interface RoomTarget { letter: string; model: string; freeGb: number; sizeGb: number; media: DriveMap["media"] }

export interface RoomPlan {
  /** The full drive's letter, like "C". */
  letter: string;
  sizeGb: number;
  freeGb: number;
  usedGb: number;
  /** Drives with room, roomiest first. */
  targets: RoomTarget[];
  /** Biggest first. */
  items: RoomItem[];
}

/** A drive with less than this share free is nearly full, as the health check's "getting full" counts it. */
export const NEARLY_FULL = 0.15;
/** What a move leaves free on the drive it goes to, at least: Windows needs room to work too. */
export const KEEP_FREE_GB = 10;
/** Folders smaller than this aren't worth a row. */
const MIN_ROW_GB = 1;
/** Other folders from the scan get a row from this size. */
const MIN_OTHER_GB = 5;
const MAX_ROWS = 10;

const letterOf = (d: DriveMap) => d.volumes[0]?.match(/^([A-Z]):/i)?.[1].toUpperCase() ?? null;

export function nearlyFull(d: DriveMap): boolean {
  return d.freeGb != null && d.sizeGb > 0 && d.freeGb / d.sizeGb < NEARLY_FULL;
}

/** Whether something this big fits on the drive with room to spare. */
export const fits = (t: RoomTarget, gb: number) => t.freeGb - gb >= KEEP_FREE_GB;

/** Where something goes by default: the drive with the most room, when it fits there. */
export function bestTarget(plan: Pick<RoomPlan, "targets">, gb: number): RoomTarget | null {
  return plan.targets.find((t) => fits(t, gb)) ?? null;
}

/** "Steam library extras" and the like name the launcher a game's leftovers belong to. */
const knownLaunchers: Record<string, Launcher> = { steam: "steam", epic: "epic", xbox: "xbox", gog: "gog" };

/**
 * What can move off a nearly full drive, biggest first, and the drives it could go to. Null when the drive isn't nearly
 * full (unless `evenWithRoom`, for a panel that stays open after a move), or no other drive inside the PC has room. Known folders come from the helper's read of them when there is one,
 * else from the folder scan; games and other big folders from the scan.
 */
export function roomPlan(d: DriveMap, all: DriveMap[], read: KnownFolderRead | null, opts: { evenWithRoom?: boolean } = {}): RoomPlan | null {
  const letter = letterOf(d);
  if (!letter || (!nearlyFull(d) && !opts.evenWithRoom)) return null;
  const targets: RoomTarget[] = all
    // Never onto a drive that's failing or wearing out.
    .filter((o) => o !== d && !o.external && o.health.sev !== "bad" && o.health.sev !== "warn" && o.freeGb != null && o.freeGb > KEEP_FREE_GB && letterOf(o))
    .map((o) => ({ letter: letterOf(o)!, model: o.model, freeGb: o.freeGb!, sizeGb: o.sizeGb, media: o.media }))
    .sort((a, b) => b.freeGb - a.freeGb);
  if (!targets.length) return null;

  const items: RoomItem[] = [];
  const files = d.fills.find((f) => f.kind === "files")?.top ?? [];
  const names = new Set(KNOWN_FOLDER_IDS.map((id) => KNOWN_FOLDERS[id].name.toLowerCase()));
  if (read) {
    for (const f of read.folders) {
      if (f.path.charAt(0).toUpperCase() !== letter || f.gb < MIN_ROW_GB) continue;
      items.push({ kind: "folder", id: f.id, name: KNOWN_FOLDERS[f.id].name, gb: f.gb, path: f.path, ...(f.partial ? { partial: true } : {}), ...(f.oneDrive ? { oneDrive: true } : {}) });
    }
  } else if (d.system) {
    // Without the read, the scan's folders of the same names stand in (they count every account's, so they're a guide).
    for (const t of files) {
      const id = KNOWN_FOLDER_IDS.find((k) => KNOWN_FOLDERS[k].name.toLowerCase() === t.name.toLowerCase());
      if (id && t.gb >= MIN_ROW_GB) items.push({ kind: "folder", id, name: KNOWN_FOLDERS[id].name, gb: t.gb });
    }
  }
  for (const t of d.fills.find((f) => f.kind === "games")?.top ?? []) {
    const name = gameTitle(t.name);
    if (!name || t.gb < MIN_ROW_GB) continue;
    const launcher = t.launcher && Object.hasOwn(knownLaunchers, t.launcher) ? knownLaunchers[t.launcher] : undefined;
    items.push({ kind: "game", name, gb: t.gb, ...(launcher ? { launcher } : {}) });
  }
  for (const t of files) {
    if (names.has(t.name.toLowerCase()) || t.gb < MIN_OTHER_GB) continue;
    items.push({ kind: "other", name: t.name, gb: t.gb });
  }
  items.sort((a, b) => b.gb - a.gb);
  return { letter, sizeGb: d.sizeGb, freeGb: d.freeGb!, usedGb: d.usedGb ?? d.sizeGb - d.freeGb!, targets, items: items.slice(0, MAX_ROWS) };
}

/** The panel's heading line: "C: is 97% full. 58 GB free of 1.82 TB." */
export function roomHeadline(plan: RoomPlan): string {
  const pct = Math.min(99, Math.round((plan.usedGb / plan.sizeGb) * 100));
  return `${plan.letter}: is ${pct}% full: ${spaceText(plan.freeGb)} free of ${spaceText(plan.sizeGb)}.`;
}

/** What a known folder can't do, in a few words for its row, and the longer why. Null when it can move. */
export function folderBlock(item: Extract<RoomItem, { kind: "folder" }>): { chip: string; why: string } | null {
  if (item.oneDrive) {
    return {
      chip: "In OneDrive",
      why: `${item.name} is kept in OneDrive, which moves it in its own settings: open OneDrive from the taskbar, choose Settings, then Sync and backup, Manage backup, and stop backing up ${item.name} first.`,
    };
  }
  return null;
}

/** The launcher's own way to move a game, as steps for the person. Rig never moves a game's files behind its back. */
export function launcherSteps(launcher: Launcher | undefined, game: string, to: string): { name: string; steps: string[]; tip?: string } {
  switch (launcher) {
    case "steam":
      return {
        name: "Steam",
        steps: [
          "Open Steam, then Steam in the top left, Settings, and Storage.",
          `If ${to} isn't listed at the top, choose Add Drive and pick ${to}.`,
          `Pick the drive ${game} is on, tick ${game}, and choose Move.`,
          `Pick ${to}. Steam moves the files and keeps the game working.`,
        ],
        tip: "To open Steam's storage page straight away, press Windows key + R, type steam://open/storage and press Enter.",
      };
    case "xbox":
      return {
        name: "the Xbox app",
        steps: [
          "Open the Xbox app and find the game under My Library.",
          `Right-click ${game}, choose Manage, then Files.`,
          `Choose Move, pick ${to}, and wait while the app moves it.`,
        ],
      };
    case "epic":
      return {
        name: "Epic Games",
        steps: [
          "Epic has no Move button. Quit Epic first.",
          `Move ${game}'s folder to a folder on ${to} yourself, in File Explorer.`,
          `In Epic, choose Install on ${game} and pick the folder on ${to} that now holds it. Epic checks the files and finds them there instead of downloading again.`,
        ],
      };
    case "gog":
      return {
        name: "GOG Galaxy",
        steps: [
          `Open GOG Galaxy and open ${game}.`,
          "Choose the settings button next to Play, then Manage installation, Move.",
          `Pick a folder on ${to}.`,
        ],
      };
    default:
      return {
        name: "its launcher",
        steps: [
          "Move it from the launcher it came from, so the game still starts.",
          "Steam and the Xbox app have a Move button in the game's own settings.",
          "Dragging the folder yourself usually leaves the launcher looking in the old place.",
        ],
      };
  }
}

/** How to move an ordinary folder that no app keeps track of, by hand. */
export function folderSteps(name: string, to: string): string[] {
  return [
    `In File Explorer, find ${name}, right-click it and choose Cut.`,
    `Open ${to}, right-click an empty spot and choose Paste. Windows moves it and frees the space.`,
    "A program that keeps its own files there, like a backup or a project tool, needs pointing at the new place.",
  ];
}

/** Windows' own way to move a known folder, for someone moving it without Rig: the Location tab. */
export function locationSteps(name: string, to: string): string[] {
  return [
    `In File Explorer, right-click ${name} under This PC or Quick access, and choose Properties.`,
    "Open the Location tab and choose Move.",
    `Make a folder on ${to} for it, like ${to}\\Users\\your name\\${name}, pick it, then choose OK.`,
    "When Windows asks whether to move the files there, choose Yes.",
  ];
}
