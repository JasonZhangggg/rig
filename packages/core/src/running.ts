// "Right now": what each app on the PC is using this moment, the way Task Manager groups it, and the two things a person
// does about an app that's hogging the PC or has frozen: end it, or lower its priority for now.
//
// The read is the helper's (helper/RigHelper/Running.cs), as the person sees their apps: one row per app, its processes
// grouped together (Chrome's many processes, Steam with its web helper), with the name and icon Windows shows, its share
// of the processor, its memory, how much it reads and writes, its share of the graphics chip, the windows it has open and
// whether Windows marks one as not responding. Reading changes nothing.
//
// Ending an app and its priority are the native op `appProcess`, made by the helper's worker as the person (never with
// admin rights), on the same card as every change Rig makes:
//   end              ends the app's processes. Tier 2: nothing Rig can undo, and anything unsaved in it is lost.
//   restartExplorer  File Explorer can't simply be ended (it is the taskbar and desktop): it is ended and started again.
//   lower            Windows gives the app the processor after other apps (Below normal). Tier 1: Undo puts it back.
//   normal           sets a lowered app back to Normal. Tier 1: Undo puts it back.
//   priority, cores  another priority (never Realtime), or the processor cores it may use. Tier 1: Undo puts it back.
//   eco, ecoOff      Windows' efficiency mode. Tier 1: Undo puts it back.
//   pause, resume    stops its threads where they are, and lets them go on. Tier 1: Undo puts it back.
//   close            asks its windows to close, as their X does, so it can ask to save. Tier 1, with nothing to undo.
// Windows' own critical processes and Rig itself are refused here, in the helper's check and in its worker.

import type { NativeRule } from "./change";
import { appName } from "./slowLoud";

/** Windows' priority classes, in the helper's words. */
export type Priority = "Idle" | "Below normal" | "Normal" | "Above normal" | "High" | "Realtime";
export const PRIORITIES: readonly Priority[] = ["Idle", "Below normal", "Normal", "Above normal", "High", "Realtime"];

/** One process, as Task Manager's Details lists it. What Windows didn't give is absent. */
export interface RunningProc {
  pid: number;
  /** The process that started it. */
  parent?: number;
  exe: string;
  /** What its file says it is: "Google Chrome". */
  name?: string;
  cpu: number;
  /** Memory only it uses, as Task Manager counts it. */
  memMb: number;
  diskKBps: number;
  netKBps?: number;
  gpu?: number;
  /** The part of the graphics chip it uses most: "3D", "Video decode". */
  gpuEngine?: string;
  gpuMemMb?: number;
  /** Memory Windows has promised it. */
  commitMb?: number;
  threads?: number;
  handles?: number;
  priority?: Priority;
  /** Windows' efficiency mode is on for it. */
  eco?: boolean;
  suspended?: boolean;
  /** Runs with admin rights. */
  admin?: boolean;
  /** The Windows account it runs as. Shown on this PC only. */
  user?: string;
  /** When it started, milliseconds since epoch. */
  started?: number;
  /** Processor time since it started, seconds. */
  cpuS?: number;
  /** "64-bit", "32-bit", "Arm64". */
  kind?: string;
  /** It holds a window of its own. */
  window?: boolean;
}

/** One app on the PC right now: its processes grouped the way Task Manager groups them. */
export interface RunningApp {
  /** Stable from one read to the next: the main program's name, lower case. */
  key: string;
  /** The name Windows shows for it (the program's own description), else its file name. */
  name: string;
  /** The main program: "chrome.exe". */
  exe: string;
  /** Other programs grouped under it, like Steam's web helper. Lower case. */
  also?: string[];
  /** One of Rig's own processes under another program's name: Rig's window is drawn by Windows' web view. */
  rig?: boolean;
  /** Its icon as Windows shows it, a PNG data address, when the helper could read one. */
  icon?: string;
  /** Its processes, the one with the window first. */
  pids: number[];
  /** Share of the whole processor, 0 to 100. */
  cpu: number;
  memMb: number;
  /** What it reads and writes, kilobytes a second. */
  diskKBps: number;
  /** Share of the graphics chip it uses most, 0 to 100, when Windows reports it. */
  gpu?: number;
  /** The titles of its open windows, as Windows shows them. Text from the app: shown, never followed. */
  windows: string[];
  /** Windows marks one of its windows as not responding. */
  hung?: boolean;
  /** Its main process's priority. */
  priority?: Priority;
  /** Runs as a Windows service, outside the person's sign-in: Rig doesn't end or change it. */
  service?: boolean;
  /** Its processes one by one, in the order of `pids`. Missing from an older helper. */
  procs?: RunningProc[];
  /** Who made it, from the file: "Google LLC". */
  publisher?: string;
  /** Its main program's file. Shown on this PC only. */
  path?: string;
  netKBps?: number;
  gpuEngine?: string;
  gpuMemMb?: number;
  /** One of its processes is in efficiency mode, paused, or runs with admin rights. */
  eco?: boolean;
  suspended?: boolean;
  admin?: boolean;
}

export interface RunningRead {
  /** When it was read, milliseconds since epoch. */
  at: number;
  apps: RunningApp[];
  /** The whole PC, from the same read, so the totals match the rows. */
  totals: { cpu: number; memUsedMb: number; memTotalMb: number; diskKBps: number; gpu?: number; netDownKBps?: number; netUpKBps?: number; threads?: number; handles?: number; /** Milliseconds since Windows started. */ upMs?: number };
  /** Every process on the PC, grouped or not. */
  processes: number;
}

/** How often the Right now view reads again while it's on screen. */
export const RUNNING_EVERY_MS = 2000;

// ----- What Rig will and won't touch -----

/** Windows' own processes: ending one, or changing its priority, crashes Windows, signs the person out or turns protection off. */
const WINDOWS_OWN = /^(system|registry|memory compression|secure system|system idle process|csrss|wininit|services|lsass|lsaiso|smss|winlogon|dwm|fontdrvhost|svchost|sihost|msmpeng|nissrv|mpdefendercoreservice|securityhealthservice|securityhealthsystray|wudfhost|audiodg)(\.exe)?$/i;
/** Rig itself: the app, its helper and its background recorder. */
const RIG_OWN = /^(rig|righelper|rigrecorder[\w-]*|rig setup|rig-setup)(\.exe)?$/i;
const EXPLORER = /^explorer\.exe$/i;

/** What Rig may do with an app: end it and change its priority, only restart it (File Explorer), or nothing. */
export type RunningKind = "app" | "explorer" | "windows" | "rig" | "service";

export function runningKind(app: Pick<RunningApp, "exe" | "also" | "service" | "rig">): RunningKind {
  const names = [app.exe, ...(app.also ?? [])];
  if (app.rig || names.some((n) => RIG_OWN.test(n))) return "rig";
  if (names.some((n) => WINDOWS_OWN.test(n))) return "windows";
  if (EXPLORER.test(app.exe)) return "explorer";
  if (app.service) return "service";
  return "app";
}

/** Why Rig leaves an app alone, in a short line for its row, or null when it can end it. */
export function leftAloneWhy(kind: RunningKind): string | null {
  switch (kind) {
    case "windows": return "Part of Windows itself. Ending it can crash Windows or sign you out, so Rig leaves it alone.";
    case "rig": return "This is Rig.";
    case "service": return "Runs as a Windows service. Rig doesn't end services.";
    case "explorer": return "Your taskbar and desktop. Rig restarts it instead of ending it.";
    case "app": return null;
  }
}

// ----- The op -----

export type AppProcessAction = "end" | "restartExplorer" | "lower" | "normal" | "close" | "priority" | "cores" | "eco" | "ecoOff" | "pause" | "resume";
export const APP_PROCESS_ACTIONS: readonly AppProcessAction[] = ["end", "restartExplorer", "lower", "normal", "close", "priority", "cores", "eco", "ecoOff", "pause", "resume"];
/** What `priority` can set: Realtime is left out, since an app at Realtime can freeze the mouse and Windows itself. */
export const SETTABLE: readonly Priority[] = ["High", "Above normal", "Normal", "Below normal", "Idle"];

/** One app's processes, ended, restarted or given another priority. */
export interface AppProcessOp {
  name: "appProcess";
  action: AppProcessAction;
  /** The main program: "chrome.exe". Only processes still running this program, or one in `also`, are touched. Compared ignoring case. */
  exe: string;
  /** Other programs grouped under it. */
  also?: string[];
  /** The processes, as the read listed them, the main one first. One process on its own, or one and those it started, is the same op with those ids. */
  pids: number[];
  /** `priority` only: what to set. */
  to?: Priority;
  /** `cores` only: the processor cores it may use, by number from 0. Every core is all of them. */
  cores?: number[];
  /**
   * When the newest of `pids` started, milliseconds since epoch. Windows gives an ended process's number to a new one, so a
   * process that started after this isn't the one that was picked, and is left alone. Missing where nothing says when they started.
   */
  since?: number;
}

const EXE = /^[a-z0-9][a-z0-9 ._()+\-]{0,78}\.exe$/i;
export const MAX_PIDS = 256;
const MAX_ALSO = 8;

/** The program's name a person knows: "Chrome", "HandBrake", "Notepad". */
export const appTitle = (exe: string): string => { const n = appName({ name: exe }); return n.charAt(0).toUpperCase() + n.slice(1); };

/** Why the op is refused for these programs, or null. The helper's check gives the same words. */
export function appRefusal(action: AppProcessAction, exe: string, also: readonly string[] = []): string | null {
  const names = [exe, ...also];
  if (names.some((n) => RIG_OWN.test(n))) return "That's Rig itself, so Rig won't end it or change its priority.";
  const own = names.find((n) => WINDOWS_OWN.test(n));
  if (own) return `${own} is part of Windows itself, so Rig leaves it alone: ending it or changing its priority can crash Windows or sign you out.`;
  if (action === "restartExplorer" && (!EXPLORER.test(exe) || also.length)) return "Only File Explorer is restarted this way.";
  if (action !== "restartExplorer" && names.some((n) => EXPLORER.test(n))) return "File Explorer runs your taskbar and desktop, so Rig only restarts it.";
  return null;
}

/** The same words as the helper's check. */
const ACTION_WORDS = `action must be ${APP_PROCESS_ACTIONS.slice(0, -1).join(", ")} or ${APP_PROCESS_ACTIONS.at(-1)}.`;

function canonical(raw: Record<string, unknown>): AppProcessOp | string {
  if (typeof raw.action !== "string" || !(APP_PROCESS_ACTIONS as readonly string[]).includes(raw.action)) return ACTION_WORDS;
  const action = raw.action as AppProcessAction;
  const exe = typeof raw.exe === "string" ? raw.exe.trim() : "";
  if (!EXE.test(exe)) return "exe must be the program's file name, like chrome.exe.";
  if (raw.also !== undefined && !Array.isArray(raw.also)) return "also must be a list of program names.";
  const also: string[] = [];
  for (const a of (raw.also as unknown[] | undefined) ?? []) {
    const n = typeof a === "string" ? a.trim() : "";
    if (!EXE.test(n)) return "also must be a list of program names, like steamwebhelper.exe.";
    const same = (x: string) => x.toLowerCase() === n.toLowerCase();
    if (!same(exe) && !also.some(same)) also.push(n);
  }
  if (also.length > MAX_ALSO) return `also can name at most ${MAX_ALSO} programs.`;
  if (!Array.isArray(raw.pids) || raw.pids.length === 0) return "pids must list the app's process ids.";
  const pids: number[] = [];
  for (const p of raw.pids) {
    if (typeof p !== "number" || !Number.isInteger(p) || p <= 4 || p > 0xffffffff) return "pids must be process ids, whole numbers.";
    if (!pids.includes(p)) pids.push(p);
  }
  if (pids.length > MAX_PIDS) return `pids can list at most ${MAX_PIDS} processes.`;
  const refused = appRefusal(action, exe, also);
  if (refused) return refused;
  const op: AppProcessOp = { name: "appProcess", action, exe, ...(also.length ? { also } : {}), pids };
  if (action === "priority") {
    if (!(SETTABLE as readonly unknown[]).includes(raw.to)) return `to must be ${SETTABLE.slice(0, -1).join(", ")} or ${SETTABLE.at(-1)}.`;
    op.to = raw.to as Priority;
  }
  if (action === "cores") {
    const cores = Array.isArray(raw.cores) ? [...new Set(raw.cores as unknown[])] : [];
    if (!cores.length || cores.some((c) => !Number.isInteger(c) || (c as number) < 0 || (c as number) > 63)) return "cores must list processor cores by number, 0 to 63.";
    op.cores = (cores as number[]).sort((a, b) => a - b);
  }
  if (raw.since !== undefined) {
    if (typeof raw.since !== "number" || !Number.isInteger(raw.since) || raw.since <= 0 || raw.since > 8.64e15) return "since must be a time, in whole milliseconds.";
    op.since = raw.since;
  }
  return op;
}

/** The words for each action, the same on the card, in the changes log and in Ask. */
export const APP_PROCESS_WORDS: Record<AppProcessAction, { title: (n: string) => string; done: (n: string) => string; does: (n: string) => string; why: string; undo: string }> = {
  end: {
    title: (n) => `End ${n}`,
    done: (n) => `Ended ${n}`,
    does: (n) => `Ends ${n} and all its processes now, the way Task Manager's End task does. Anything unsaved in it is lost.`,
    why: "Anything unsaved in it is lost, and Rig can't bring it back.",
    undo: "No. Start it again from the Start menu. Anything unsaved is gone.",
  },
  restartExplorer: {
    title: () => "Restart File Explorer",
    done: () => "Restarted File Explorer",
    does: () => "Ends File Explorer and starts it again. The taskbar and desktop go away for a moment and come back; open File Explorer windows close.",
    why: "Open File Explorer windows close. Your files don't change.",
    undo: "Nothing to undo: File Explorer is running again.",
  },
  lower: {
    title: (n) => `Lower ${n}'s priority`,
    done: (n) => `Lowered ${n}'s priority`,
    does: (n) => `Has Windows give the processor to your other apps first, so they stay quick while ${n} works. ${n} keeps running, a little slower while the PC is busy.`,
    why: "Undo sets it back. It goes back to normal by itself when the app restarts.",
    undo: "Yes. Undo sets it back.",
  },
  normal: {
    title: (n) => `Set ${n} back to normal priority`,
    done: (n) => `Set ${n} back to normal priority`,
    does: (n) => `Has Windows share the processor with ${n} the usual way again.`,
    why: "Undo sets it back.",
    undo: "Yes. Undo sets it back.",
  },
  close: {
    title: (n) => `Close ${n}`,
    done: (n) => `Asked ${n} to close`,
    does: (n) => `Closes ${n}'s windows the way their X does.`,
    why: "An app with unsaved work asks you about it first.",
    undo: "No. Start it again from the Start menu.",
  },
  priority: {
    title: (n) => `Change ${n}'s priority`,
    done: (n) => `Changed ${n}'s priority`,
    does: (n) => `Tells Windows how soon ${n} gets the processor when other apps want it too.`,
    why: "Undo sets it back. It goes back by itself when the app restarts.",
    undo: "Yes. Undo sets it back.",
  },
  cores: {
    title: (n) => `Choose the cores ${n} uses`,
    done: (n) => `Chose the cores ${n} uses`,
    does: (n) => `Keeps ${n} on the processor cores you ticked.`,
    why: "Undo sets it back. It goes back by itself when the app restarts.",
    undo: "Yes. Undo sets it back.",
  },
  eco: {
    title: (n) => `Turn on efficiency mode for ${n}`,
    done: (n) => `Turned on efficiency mode for ${n}`,
    does: (n) => `Runs ${n} last and at lower clocks, so it takes less from your other apps and uses less power.`,
    why: "It can make the app slow to answer. Undo turns it off again.",
    undo: "Yes. Undo turns it off again.",
  },
  ecoOff: {
    title: (n) => `Turn off efficiency mode for ${n}`,
    done: (n) => `Turned off efficiency mode for ${n}`,
    does: (n) => `Lets ${n} run at full speed again.`,
    why: "Undo turns it on again.",
    undo: "Yes. Undo turns it on again.",
  },
  pause: {
    title: (n) => `Pause ${n}`,
    done: (n) => `Paused ${n}`,
    does: (n) => `Stops ${n} where it is, without closing it. Its window won't answer until you resume it.`,
    why: "A game or call that is online can drop while it's paused. Undo resumes it.",
    undo: "Yes. Undo resumes it.",
  },
  resume: {
    title: (n) => `Resume ${n}`,
    done: (n) => `Resumed ${n}`,
    does: (n) => `Lets ${n} carry on from where it was paused.`,
    why: "Undo pauses it again.",
    undo: "Yes. Undo pauses it again.",
  },
};

// ----- What the helper reads before and after (AppProcess.cs Preview): one line -----

/**
 * "chrome.exe: running", "chrome.exe: not running", or what the action changes: "chrome.exe: priority Below normal",
 * "chrome.exe: cores 0-7 of 16", "chrome.exe: efficiency on", "chrome.exe: paused".
 */
export function appLine(line: string | undefined): { running: boolean; priority?: Priority | "Mixed"; cores?: string; eco?: boolean; paused?: boolean } | null {
  const m = /^[^:]+: (.+)$/.exec(line?.trim() ?? "")?.[1];
  if (m === "running") return { running: true, paused: false };
  if (m === "not running") return { running: false };
  if (m === "paused") return { running: true, paused: true };
  if (m === "efficiency on" || m === "efficiency off") return { running: true, eco: m.endsWith("on") };
  const cores = /^cores ([\d, -]+ of \d+|all \d+)$/.exec(m ?? "")?.[1];
  if (cores) return { running: true, cores };
  const p = /^priority (.+)$/.exec(m ?? "")?.[1] as Priority | "Mixed" | undefined;
  return p && ((PRIORITIES as readonly string[]).includes(p) || p === "Mixed") ? { running: true, priority: p } : null;
}

/** Cores by number, as short as they go: "0-3, 6". */
export function coreList(cores: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const c of [...cores].sort((a, b) => a - b)) { const last = runs.at(-1); if (last && c === last[1] + 1) last[1] = c; else runs.push([c, c]); }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
}

/** What each action changes: the row's name, what it reads from a line, and what it says once done. */
function rows(op: AppProcessOp, before?: string, after?: string): [string, string, string][] {
  const b = appLine(before), a = appLine(after);
  const row = (name: string, of: (l: NonNullable<ReturnType<typeof appLine>>) => string | undefined, want: string): [string, string, string][] =>
    [[name, (b && of(b)) ?? (b && !b.running ? "Not running" : "As it is now"), after === undefined ? want : (a && of(a)) ?? (a && !a.running ? "Not running" : "Not read")]];
  switch (op.action) {
    case "end": case "close": return [["State", b ? (b.running ? "Running" : "Not running") : "As it is now", after === undefined ? (op.action === "end" ? "Ended" : "Closed") : a && !a.running ? (op.action === "end" ? "Ended" : "Closed") : op.action === "end" ? "Still running" : "Still open. It may be asking you to save"]];
    case "restartExplorer": return [["File Explorer", "Running", after === undefined ? "Started again" : a?.running ? "Started again" : "Not running"]];
    case "lower": case "normal": case "priority": return row("Priority", (l) => l.priority, op.action === "lower" ? "Below normal" : op.action === "normal" ? "Normal" : op.to!);
    case "cores": return row("Cores", (l) => l.cores, coreList(op.cores!));
    case "eco": case "ecoOff": return row("Efficiency mode", (l) => (l.eco === undefined ? undefined : l.eco ? "On" : "Off"), op.action === "eco" ? "On" : "Off");
    case "pause": case "resume": return row("State", (l) => (l.paused === undefined ? undefined : l.paused ? "Paused" : "Running"), op.action === "pause" ? "Paused" : "Running");
  }
}

/** Ending or restarting can lose what's open; everything else goes back with Undo, or asks first as the app's own X does. The helper's check gives the same. */
export const appProcessRule: NativeRule<AppProcessOp> = {
  canonical,
  tier: (op) => (op.action === "end" || op.action === "restartExplorer" ? 2 : 1),
  reasons: (op) => [APP_PROCESS_WORDS[op.action].why, ...(op.action === "priority" && op.to === "High" ? ["At High, it can make your other apps stutter."] : [])],
  title: (op) => APP_PROCESS_WORDS[op.action].done(appTitle(op.exe)),
  rows,
};

/** The step for one app and action, from a Right now row. */
export function appStep(app: Pick<RunningApp, "exe" | "also" | "pids" | "procs">, action: AppProcessAction, set: Pick<AppProcessOp, "to" | "cores"> = {}): { kind: "native"; op: AppProcessOp } {
  const starts = app.procs?.map((p) => p.started), since = starts?.length && starts.every((s) => s !== undefined) ? { since: Math.floor(Math.max(...(starts as number[]))) } : {};
  return { kind: "native", op: { name: "appProcess", action, exe: app.exe, ...(app.also?.length ? { also: app.also } : {}), pids: app.pids.slice(0, MAX_PIDS), ...set, ...since } };
}

// ----- The read, as it comes from the helper -----

const num = (v: unknown, max = Infinity) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);

const TEXT = (v: unknown, max = 80) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const some = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const words = (v: unknown) => (typeof v === "string" && (PRIORITIES as readonly string[]).includes(v) ? (v as Priority) : undefined);
/** Leaves out what's missing, so an absent answer stays absent. */
const only = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false)) as T;

function cleanProc(x: unknown): RunningProc[] {
  const p = (x && typeof x === "object" ? x : {}) as Record<string, unknown>, exe = TEXT(p.exe, 90);
  if (!exe || !Number.isInteger(p.pid) || (p.pid as number) <= 0) return [];
  return [only<RunningProc>({
    pid: p.pid as number, parent: some(p.parent), exe, name: TEXT(p.name), cpu: num(p.cpu, 100), memMb: num(p.memMb), diskKBps: num(p.diskKBps), netKBps: some(p.netKBps),
    gpu: typeof p.gpu === "number" ? num(p.gpu, 100) : undefined, gpuEngine: TEXT(p.gpuEngine, 40), gpuMemMb: some(p.gpuMemMb), commitMb: some(p.commitMb), threads: some(p.threads), handles: some(p.handles),
    priority: words(p.priority), eco: p.eco === true, suspended: p.suspended === true, admin: p.admin === true, user: TEXT(p.user), started: some(p.started), cpuS: some(p.cpuS), kind: TEXT(p.kind, 12), window: p.window === true,
  })];
}

/** The helper's read, kept to what Rig shows: anything malformed is dropped rather than trusted. */
export function cleanRunning(raw: unknown, now = Date.now()): RunningRead {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const apps: RunningApp[] = [];
  for (const x of Array.isArray(r.apps) ? r.apps : []) {
    if (!x || typeof x !== "object") continue;
    const a = x as Record<string, unknown>;
    const exe = typeof a.exe === "string" ? a.exe.trim() : "";
    const pids = Array.isArray(a.pids) ? a.pids.filter((p): p is number => typeof p === "number" && Number.isInteger(p) && p > 0) : [];
    if (!exe || !pids.length) continue;
    const icon = typeof a.icon === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]{1,40000}$/.test(a.icon) ? a.icon : undefined;
    const priority = typeof a.priority === "string" && (PRIORITIES as readonly string[]).includes(a.priority) ? (a.priority as Priority) : undefined;
    apps.push({
      key: typeof a.key === "string" && a.key ? a.key : exe.toLowerCase(),
      name: typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 80) : appTitle(exe),
      exe,
      ...(Array.isArray(a.also) && a.also.some((s) => typeof s === "string") ? { also: (a.also as unknown[]).filter((s): s is string => typeof s === "string").slice(0, MAX_ALSO) } : {}),
      ...(icon ? { icon } : {}),
      pids,
      cpu: num(a.cpu, 100), memMb: num(a.memMb), diskKBps: num(a.diskKBps),
      ...(typeof a.gpu === "number" ? { gpu: num(a.gpu, 100) } : {}),
      windows: Array.isArray(a.windows) ? (a.windows as unknown[]).filter((w): w is string => typeof w === "string" && !!w.trim()).map((w) => w.slice(0, 160)).slice(0, 12) : [],
      ...(a.hung === true ? { hung: true } : {}),
      ...(priority ? { priority } : {}),
      ...(a.service === true ? { service: true } : {}),
      ...only({
        procs: Array.isArray(a.procs) ? a.procs.flatMap(cleanProc) : undefined, publisher: TEXT(a.publisher), path: TEXT(a.path, 1000), netKBps: some(a.netKBps),
        gpuEngine: TEXT(a.gpuEngine, 40), gpuMemMb: some(a.gpuMemMb), eco: a.eco === true, suspended: a.suspended === true, admin: a.admin === true,
      }),
    });
  }
  const t = (r.totals && typeof r.totals === "object" ? r.totals : {}) as Record<string, unknown>;
  return {
    at: typeof r.at === "number" ? r.at : now,
    apps,
    totals: {
      cpu: typeof t.cpu === "number" ? num(t.cpu, 100) : Math.min(100, apps.reduce((s, a) => s + a.cpu, 0)),
      memUsedMb: num(t.memUsedMb), memTotalMb: num(t.memTotalMb),
      diskKBps: typeof t.diskKBps === "number" ? num(t.diskKBps) : apps.reduce((s, a) => s + a.diskKBps, 0),
      ...(typeof t.gpu === "number" ? { gpu: num(t.gpu, 100) } : {}),
      ...(typeof t.netDownKBps === "number" ? { netDownKBps: num(t.netDownKBps) } : {}),
      ...(typeof t.netUpKBps === "number" ? { netUpKBps: num(t.netUpKBps) } : {}),
      ...only({ threads: some(t.threads), handles: some(t.handles), upMs: some(t.upMs) }),
    },
    processes: typeof r.processes === "number" ? r.processes : apps.reduce((s, a) => s + a.pids.length, 0),
  };
}

// ----- Order and words -----

export type RunningSort = "cpu" | "memory" | "disk" | "gpu";

const by: Record<RunningSort, (a: RunningApp) => number> = { cpu: (a) => a.cpu, memory: (a) => a.memMb, disk: (a) => a.diskKBps, gpu: (a) => a.gpu ?? 0 };

/**
 * The rows in two groups, the way Task Manager shows them: apps with a window (one that isn't responding first), then
 * what runs in the background, each busiest first by the chosen measure.
 */
export function groupRunning(apps: readonly RunningApp[], sort: RunningSort): { apps: RunningApp[]; background: RunningApp[] } {
  const order = (list: RunningApp[]) => list.sort((a, b) => Number(!!b.hung) - Number(!!a.hung) || by[sort](b) - by[sort](a) || a.name.localeCompare(b.name));
  return {
    apps: order(apps.filter((a) => a.windows.length > 0 && !a.service)),
    background: order(apps.filter((a) => a.windows.length === 0 || a.service)),
  };
}

/** "820 MB", "2.1 GB". */
export const memText = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
/** "0 KB/s", "340 KB/s", "12.4 MB/s". */
export const rateText = (kbps: number) => (kbps >= 1024 ? `${(kbps / 1024).toFixed(1)} MB/s` : `${Math.round(kbps)} KB/s`);
/** "64%", "0.4%". */
export const shareText = (pct: number) => (pct > 0 && pct < 1 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`);


/** The app in a read that a named program belongs to, by its main program or one grouped under it. */
export function findApp(apps: readonly RunningApp[], exe: string): RunningApp | undefined {
  const n = exe.toLowerCase();
  return apps.find((a) => a.exe.toLowerCase() === n || a.key === n || a.also?.some((x) => x.toLowerCase() === n));
}
