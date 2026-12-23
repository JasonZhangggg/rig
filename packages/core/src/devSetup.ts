// Developer setup: Windows features, WSL, your PATH, and "Access denied" on your own folder.
//
// The read (helper/RigHelper/DevSetup.cs) only looks: WSL's version and the Linux distributions installed for you (and the
// ones Microsoft offers), five Windows features and whether each is on, and your PATH and the PC's, with whether each
// folder is there. A Claude Code session would run `wsl`, `dism`, `icacls` and `setx` for these; Rig refuses those as
// commands (wsl runs anything inside Linux, icacls and takeown change who may open anything, setx can't append safely),
// so each change here is a narrow native op that Rig's own code makes, with its tier set in code and an undo where one
// exists:
//
//   wsl            one of five fixed actions, never a command inside Linux: install a distribution from Microsoft's own
//                  list, update WSL, shut it down, set the default, or remove a distribution (red: its files go with it).
//   windowsFeature one of five features on or off (WSL, Virtual Machine Platform, Hyper-V, Windows Sandbox, .NET 3.5),
//                  the way Turn Windows features on or off does, after Windows' permission prompt. Undo turns it back.
//                  Most need a restart to finish, which the card says; Rig never restarts by itself.
//   userPath       adds one folder to the end of your own PATH, never the PC's and never ahead of anything, so it can't
//                  change which program an existing name finds. Undo removes exactly that entry.
//   folderAccess   gives your own account Full control of one folder (and what inside takes permissions from it), and
//                  nothing else: never another account, never Everyone, never the owner. Only a folder in your profile,
//                  on another drive, or on Windows' drive and owned by you; never Windows, Program Files, ProgramData,
//                  another account's profile, a drive's root or Rig's own folders. It saves the folder's permissions
//                  first (as SDDL) and Undo puts them back exactly.

import type { NativeRule } from "./change";
import { textOnNeverList } from "./check";
import type { DiffRow } from "./model";

// ----- Windows features -----

export type FeatureId = "wsl" | "vmp" | "hyperv" | "sandbox" | "netfx3";

/** The five features Rig turns on and off, with DISM's name for each and what it's for. */
export const FEATURES: Record<FeatureId, { dism: string; name: string; does: string; caution?: string; virtualization?: true }> = {
  wsl: { dism: "Microsoft-Windows-Subsystem-Linux", name: "Windows Subsystem for Linux", does: "Runs Linux tools and apps inside Windows." },
  vmp: { dism: "VirtualMachinePlatform", name: "Virtual Machine Platform", does: "What WSL 2 and some Android emulators run on.", virtualization: true },
  hyperv: { dism: "Microsoft-Hyper-V-All", name: "Hyper-V", does: "Runs whole virtual PCs.", caution: "Some emulators and anti-cheat games don't run while it's on.", virtualization: true },
  sandbox: { dism: "Containers-DisposableClientVM", name: "Windows Sandbox", does: "A throwaway Windows to try a program in. Everything in it goes when you close it.", virtualization: true },
  netfx3: { dism: "NetFx3", name: ".NET Framework 3.5", does: "Older apps and games ask for it. Windows downloads it." },
};
export const FEATURE_IDS = Object.keys(FEATURES) as FeatureId[];

/** on, off, on or off once the PC restarts, or not part of this edition of Windows (Hyper-V and Sandbox on Home). */
export type FeatureState = "on" | "off" | "onAfterRestart" | "offAfterRestart" | "absent";

export const FEATURE_STATE_WORDS: Record<FeatureState, string> = {
  on: "On", off: "Off", onAfterRestart: "On after a restart", offAfterRestart: "Off after a restart", absent: "Not in this Windows",
};

export interface WindowsFeatureOp {
  name: "windowsFeature";
  feature: FeatureId;
  on: boolean;
}

// ----- WSL -----

export interface WslDistro {
  name: string;
  /** Windows' word for it, like Running or Stopped. */
  state: string;
  /** 1 or 2. */
  version: number;
  default?: boolean;
}

export interface WslState {
  /** WSL is installed for this account (wsl --version or --list answered). */
  installed: boolean;
  /** WSL's own version, like 2.3.26.0, when it's the Store's WSL. */
  version?: string;
  distros: WslDistro[];
  /** Microsoft's list of distributions to install, by name and friendly name. Empty when it couldn't be read. */
  online: { name: string; friendly: string }[];
}

export type WslAction = "install" | "update" | "shutdown" | "setDefault" | "unregister";
export const WSL_ACTIONS: readonly WslAction[] = ["install", "update", "shutdown", "setDefault", "unregister"];

export interface WslOp {
  name: "wsl";
  action: WslAction;
  /** install, setDefault, unregister: the distribution's name. */
  distro?: string;
}

/** A distribution's name as WSL writes it: letters, digits, dot, dash and underscore. */
const DISTRO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// ----- PATH -----

export interface PathEntry {
  /** As written in the variable, with any %NAME% left in. */
  folder: string;
  /** False when the folder isn't there (after expanding %NAME%). */
  exists: boolean;
}

export interface PathState {
  /** Your own PATH (HKCU\Environment), in order. */
  user: PathEntry[];
  /** The PC's PATH, searched first. Shown, never changed. */
  machine: PathEntry[];
}

export interface UserPathOp {
  name: "userPath";
  /** The folder to add to the end of your PATH. */
  folder: string;
}

// ----- Folder access -----

export interface FolderAccessOp {
  name: "folderAccess";
  /** The folder to give your own account Full control of. */
  path: string;
}

/** What the devSetup read found. Each part is missing when it couldn't be read. */
export interface DevSetupRead {
  at: number;
  wsl?: WslState;
  features?: { id: FeatureId; state: FeatureState }[];
  path?: PathState;
  /** Virtualization on in firmware, as Windows reports it; null when Windows doesn't say. */
  virtualization?: boolean | null;
}

export type DevSetupReply =
  | { kind: "done"; read: DevSetupRead }
  | { kind: "unsupported"; reason: "elsewhere" | "update" };

// ----- Paths -----

/** Top folders of a drive that hold Windows, programs or what Windows keeps for itself: never on any drive. */
const SYSTEM_TOP = new Set(["windows", "program files", "program files (x86)", "programdata", "$recycle.bin", "system volume information", "recovery", "boot", "efi", "perflogs", "windowsapps", "$windows.~bt", "$windows.~ws", "$winreagent", "$sysreset", "config.msi", "msocache", "documents and settings", "rig"]);
/** Folders under Users that aren't a person's own. */
const NOT_A_PERSON = new Set(["public", "default", "default user", "all users"]);

/** A folder's full path, written out plainly: a drive letter and at least one folder, nothing that reaches another computer or hides where it is. */
export function plainFolder(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const p = raw.trim().replace(/\\+$/, "");
  if (p.length < 4 || p.length > 240 || !/^[\x20-\x7e]+$/.test(p) || !/^[A-Za-z]:\\[^\\]/.test(p)) return null;
  if (/[*?"<>|;%`$\/]/.test(p.slice(2)) || p.includes("\\\\") || p.slice(2).includes(":")) return null;
  const parts = p.slice(3).split("\\");
  if (parts.some((s) => s === "" || s === "." || s === ".." || /[. ]$/.test(s) || /^ /.test(s) || /[A-Za-z0-9]~\d/.test(s))) return null;
  return `${p[0].toUpperCase()}${p.slice(1)}`;
}

/** Why Rig won't touch this folder's permissions whatever it reads on the PC, or null. The helper checks the rest there. */
export function folderRefusal(path: string): string | null {
  const parts = path.slice(3).split("\\").map((s) => s.toLowerCase());
  if (SYSTEM_TOP.has(parts[0])) return `Rig never changes permissions in ${path.slice(0, 3)}${path.slice(3).split("\\")[0]}: Windows, your programs and Windows' own folders keep theirs`;
  if (parts[0] === "users") {
    if (parts.length === 1) return "Rig never changes permissions on the Users folder itself";
    if (NOT_A_PERSON.has(parts[1])) return "Rig only changes permissions in a person's own folders, not the shared or default ones";
    if (parts.length === 2) return "Rig doesn't change permissions on a whole account's folder, only on a folder inside it";
    if (parts[2] === "appdata" || parts[2] === "ntuser.dat") return "Rig doesn't change permissions in AppData, where apps keep their own files";
  }
  return null;
}

// ----- The ops -----

export const DEV_WORDS = {
  wslOp: "A wsl step needs action: install (with a distro from Microsoft's list), update, shutdown, setDefault (with a distro) or unregister (with a distro). It never runs a command inside Linux.",
  featureOp: `A windowsFeature step needs feature: one of ${FEATURE_IDS.join(", ")}, and on: true or false.`,
  pathOp: "A userPath step needs folder: the full path of a folder that's there, like C:\\Tools\\bin.",
  folderOp: "A folderAccess step needs path: the full path of one folder, like D:\\Photos.",
  restart: "Windows finishes this at the next restart. Rig never restarts the PC by itself.",
  wslTier: {
    install: "Windows downloads it from Microsoft's own list. Undo removes it again, with every file in it.",
    update: "WSL updates itself from Microsoft. Rig can't take it back to the version before.",
    shutdown: "Every Linux running now stops, and anything unsaved in it is lost. It starts again the next time you open it.",
    setDefault: "Which Linux opens when you type wsl. Undo sets the one before.",
    unregister: "This deletes the Linux and every file in it, for good.",
  } as Record<WslAction, string>,
  featureTier: (on: boolean) => (on ? "Windows turns it on the way Turn Windows features on or off does. Undo turns it off again." : "Windows turns it off the way Turn Windows features on or off does. Undo turns it on again."),
  pathTier: "It goes at the end of your own PATH, after Windows' folders and every folder there now, so no program you have now changes. Undo removes exactly this entry.",
  folderTier: "Only your own account gets Full control: no other account, and the owner stays as it is. Rig saves the folder's permissions first and Undo puts them back exactly.",
  folderAdmin: "Windows' prompt approves it, because only an administrator can change permissions that leave you out.",
} as const;

function canonicalWsl(raw: Record<string, unknown>): WslOp | string {
  const action = raw.action;
  if (typeof action !== "string" || !(WSL_ACTIONS as readonly string[]).includes(action)) return DEV_WORDS.wslOp;
  if (action === "update" || action === "shutdown") return { name: "wsl", action };
  const d = typeof raw.distro === "string" ? raw.distro.trim() : "";
  if (!DISTRO.test(d)) return "distro must be a Linux distribution's name as WSL writes it, like Ubuntu-24.04.";
  return { name: "wsl", action: action as WslAction, distro: d };
}

const wslTitle = (op: WslOp) => {
  switch (op.action) {
    case "install": return `Installed ${op.distro} in WSL`;
    case "update": return "Updated WSL";
    case "shutdown": return "Shut down WSL";
    case "setDefault": return `Made ${op.distro} the default Linux`;
    case "unregister": return `Removed ${op.distro} from WSL`;
  }
};

/** The helper's read of what a wsl step changes, one line: "Ubuntu-24.04: not installed", "WSL 2.3.26.0", "Running: Ubuntu", "Default: Ubuntu". */
function wslRows(op: WslOp, before?: string, after?: string): DiffRow[] {
  const val = (line: string | undefined) => line?.trim().replace(/^[^:]*: /, "") ?? "";
  const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  switch (op.action) {
    case "install": return [[op.distro!, before === undefined ? "Not installed" : cap(val(before)), after === undefined ? "Installed" : cap(val(after))]];
    case "unregister": return [[op.distro!, before === undefined ? "Installed" : cap(val(before)), after === undefined ? "Removed" : cap(val(after))]];
    case "update": return [["WSL", before?.trim() || "As it is now", after === undefined ? "Newest version" : after.trim()]];
    case "shutdown": return [["Running", before === undefined ? "As it is now" : val(before) || "Nothing", after === undefined ? "Nothing" : val(after) || "Nothing"]];
    case "setDefault": return [["Default Linux", before === undefined ? "As it is now" : val(before), after === undefined ? op.distro! : val(after)]];
  }
}

export const WSL_TIERS: Record<WslAction, 1 | 2 | 3> = { install: 2, update: 2, shutdown: 2, setDefault: 1, unregister: 3 };

export const wslRule: NativeRule<WslOp> = {
  canonical: canonicalWsl,
  tier: (op) => WSL_TIERS[op.action],
  reasons: (op) => [DEV_WORDS.wslTier[op.action]],
  title: wslTitle,
  rows: wslRows,
};

/** A feature's state from the helper's line, "Hyper-V: on after a restart". */
export function featureLine(line: string | undefined): FeatureState | null {
  const v = line?.trim().replace(/^[^:]*: /, "").toLowerCase();
  switch (v) {
    case "on": return "on";
    case "off": return "off";
    case "on after a restart": return "onAfterRestart";
    case "off after a restart": return "offAfterRestart";
    case "not in this windows": return "absent";
    default: return null;
  }
}

export const featureRestarts = (s: FeatureState | null) => s === "onAfterRestart" || s === "offAfterRestart";

export const windowsFeatureRule: NativeRule<WindowsFeatureOp> = {
  canonical: (raw) =>
    typeof raw.feature !== "string" || !Object.hasOwn(FEATURES, raw.feature) || typeof raw.on !== "boolean" ? DEV_WORDS.featureOp : { name: "windowsFeature", feature: raw.feature as FeatureId, on: raw.on },
  tier: () => 2,
  admin: true,
  reasons: (op) => [DEV_WORDS.featureTier(op.on), DEV_WORDS.restart, ...(op.on && FEATURES[op.feature].caution ? [FEATURES[op.feature].caution!] : [])],
  title: (op) => `Turned ${op.on ? "on" : "off"} ${FEATURES[op.feature].name}`,
  rows: (op, before, after) => {
    const b = featureLine(before), a = featureLine(after);
    return [[FEATURES[op.feature].name, b ? FEATURE_STATE_WORDS[b] : op.on ? "Off" : "On", a ? FEATURE_STATE_WORDS[a] : op.on ? FEATURE_STATE_WORDS.onAfterRestart : FEATURE_STATE_WORDS.offAfterRestart]];
  },
};

/** Words for a folder in PATH Rig won't add: a temp or downloads folder, where anything downloaded lands. */
function pathRefusal(folder: string): string | null {
  const low = folder.toLowerCase();
  if (/\\(temp|tmp)(\\|$)/.test(low) || /\\downloads(\\|$)/.test(low)) return "Rig won't add a temp or Downloads folder to your PATH: anything downloaded lands there, and could then run by name";
  const top = low.slice(3).split("\\")[0];
  if (top === "windows" || top === "$recycle.bin" || top === "system volume information") return "Rig doesn't add Windows' own folders to your PATH: the PC's PATH already has the ones Windows needs";
  return null;
}

export const userPathRule: NativeRule<UserPathOp> = {
  canonical: (raw) => {
    const f = plainFolder(raw.folder);
    if (!f) return DEV_WORDS.pathOp;
    const no = pathRefusal(f);
    return no ? `${no}.` : { name: "userPath", folder: f };
  },
  tier: () => 1,
  reasons: () => [DEV_WORDS.pathTier],
  title: (op) => `Added ${op.folder} to your PATH`,
  never: (op) => textOnNeverList(op.folder, "run"),
  rows: (op, before, after) => [["Your PATH", pathCount(before) ?? "As it is now", pathCount(after) ?? `+ ${op.folder}`]],
};

/** "8 folders", from the helper's read: the folders of your PATH, one per line. */
function pathCount(read: string | undefined): string | null {
  if (read === undefined) return null;
  const n = pathFolders(read).length;
  return `${n} folder${n === 1 ? "" : "s"}`;
}

/** Your PATH's folders, in order, from the helper's read (one per line; "(empty)" when there are none). */
export const pathFolders = (read: string | undefined) => (read ?? "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l !== "(empty)");

export const folderAccessRule: NativeRule<FolderAccessOp> = {
  canonical: (raw) => {
    const p = plainFolder(raw.path);
    if (!p) return DEV_WORDS.folderOp;
    const no = folderRefusal(p);
    return no ? `${no}.` : { name: "folderAccess", path: p };
  },
  tier: () => 2,
  admin: true,
  reasons: () => [DEV_WORDS.folderTier, DEV_WORDS.folderAdmin],
  title: (op) => `Gave your account access to ${op.path}`,
  never: (op) => textOnNeverList(op.path, "run"),
  rows: (_op, before, after) => {
    const b = folderLine(before), a = folderLine(after);
    // The owner stays as it is, so the card names it above the change rather than as a row that changes.
    const rows: DiffRow[] = [["Your account", b ? ACCESS_WORDS[b.you] : "As it is now", a ? ACCESS_WORDS[a.you] : ACCESS_WORDS.full]];
    return b && a && a.owner !== b.owner ? [["Owner", b.owner, a.owner], ...rows] : rows;
  },
};

// ----- What the helper reads for folder access (FolderAccess.cs Preview) -----
//
// One line: "Owner: <name> | You: none|some|read|full | Entries: 3", where the owner is DOMAIN\name, or the SID with
// "(an account from another Windows)" when Windows can't name it.

export type AccessLevel = "none" | "read" | "some" | "full";
export const ACCESS_WORDS: Record<AccessLevel, string> = { none: "No access", read: "Can only read", some: "Some access", full: "Full control" };

export function folderLine(line: string | undefined): { owner: string; you: AccessLevel; old: boolean } | null {
  const m = /^Owner: (.+?) \| You: (none|read|some|full)\b/.exec(line?.trim() ?? "");
  if (!m) return null;
  return { owner: m[1].replace(/^S-1-[\d-]+ \(an account from another Windows\)$/, "An account from another Windows"), you: m[2] as AccessLevel, old: /another Windows/.test(m[1]) };
}

/**
 * The restart that finishes a feature change, on Rig's own card: Windows' shutdown, which warns open apps first. It's a
 * plain command (red: a restart can't be taken back) until a restart step of Rig's own takes its place.
 */
export const RESTART_COMMAND = {
  does: "Restarts this PC to finish turning Windows features on or off. Windows gives open apps a short warning first.",
  read: "Get-CimInstance -ClassName Win32_OperatingSystem | Select-Object -ExpandProperty LastBootUpTime",
  run: "shutdown.exe /r",
  touches: [] as never[],
};

// ----- The page -----

/** The verdict for the dev setup group, from what was read. */
export function devHead(read: DevSetupRead | null | undefined): string {
  if (!read) return "Not read yet";
  const on = (read.features ?? []).filter((f) => f.state === "on").length;
  const restart = (read.features ?? []).some((f) => featureRestarts(f.state));
  const linux = read.wsl?.distros.length ?? 0;
  const parts = [
    read.wsl ? (read.wsl.installed ? `WSL with ${linux === 0 ? "no Linux yet" : linux === 1 ? "1 Linux" : `${linux} Linux distributions`}` : "WSL isn't installed") : null,
    read.features ? `${on} of ${FEATURE_IDS.length} features on` : null,
    restart ? "a restart finishes a change" : null,
  ].filter(Boolean);
  return parts.join(" · ") || "Nothing read";
}

/** Folders in your PATH that aren't there. */
export const missingPath = (p: PathState | undefined) => (p?.user ?? []).filter((e) => !e.exists);

/** Whether a folder is already in your PATH or the PC's, compared the way Windows does (case and a trailing slash aside). */
export function inPath(p: PathState | undefined, folder: string): "user" | "machine" | null {
  const norm = (s: string) => s.trim().replace(/\\+$/, "").toLowerCase();
  const f = norm(folder);
  if ((p?.user ?? []).some((e) => norm(e.folder) === f)) return "user";
  if ((p?.machine ?? []).some((e) => norm(e.folder) === f)) return "machine";
  return null;
}

/** What Ask is told: states and names from Rig's own lists, your PATH's folders (they can't run anything by being read). */
export function devSetupForModel(read: DevSetupRead | undefined) {
  if (!read) return undefined;
  return {
    ...(read.wsl ? { wsl: { installed: read.wsl.installed, version: read.wsl.version, distros: read.wsl.distros.map((d) => ({ name: d.name, version: d.version, default: !!d.default })), online: read.wsl.online.map((o) => o.name).slice(0, 40) } } : {}),
    ...(read.features ? { features: Object.fromEntries(read.features.map((f) => [f.id, f.state])) } : {}),
    ...(read.path ? { userPath: read.path.user.map((e) => ({ folder: e.folder, exists: e.exists })) } : {}),
    ...(read.virtualization !== undefined ? { virtualization: read.virtualization } : {}),
  };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");
const STATES = new Set<FeatureState>(["on", "off", "onAfterRestart", "offAfterRestart", "absent"]);

/** The helper's devSetup answer as Rig keeps it, each part only when it has the right shape. Text from outside. */
export function cleanDevSetup(raw: unknown, now: number): DevSetupRead {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const read: DevSetupRead = { at: now };
  const w = o.wsl && typeof o.wsl === "object" ? (o.wsl as Record<string, unknown>) : null;
  if (w) {
    const distros: WslDistro[] = (Array.isArray(w.distros) ? w.distros : []).slice(0, 30).flatMap((x) => {
      const d = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
      const name = text(d.name, 64);
      if (!DISTRO.test(name)) return [];
      return [{ name, state: text(d.state, 30) || "Stopped", version: d.version === 1 ? 1 : 2, ...(d.default === true ? { default: true } : {}) }];
    });
    const online = (Array.isArray(w.online) ? w.online : []).slice(0, 60).flatMap((x) => {
      const d = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
      const name = text(d.name, 64);
      return DISTRO.test(name) ? [{ name, friendly: text(d.friendly, 80) || name }] : [];
    });
    read.wsl = { installed: w.installed === true, ...(text(w.version, 40) ? { version: text(w.version, 40) } : {}), distros, online };
  }
  if (Array.isArray(o.features)) {
    read.features = o.features.flatMap((x) => {
      const f = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
      return typeof f.id === "string" && Object.hasOwn(FEATURES, f.id) && STATES.has(f.state as FeatureState) ? [{ id: f.id as FeatureId, state: f.state as FeatureState }] : [];
    });
  }
  const p = o.path && typeof o.path === "object" ? (o.path as Record<string, unknown>) : null;
  if (p) {
    const list = (v: unknown): PathEntry[] => (Array.isArray(v) ? v : []).slice(0, 100).flatMap((x) => {
      const e = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
      const folder = text(e.folder, 260);
      return folder ? [{ folder, exists: e.exists === true }] : [];
    });
    read.path = { user: list(p.user), machine: list(p.machine) };
  }
  if (o.virtualization === true || o.virtualization === false || o.virtualization === null) read.virtualization = o.virtualization as boolean | null;
  return read;
}
