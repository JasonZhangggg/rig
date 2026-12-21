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
// Windows' own critical processes and Rig itself are refused here, in the helper's check and in its worker.

import type { NativeRule } from "./change";
import { appName } from "./slowLoud";

/** Windows' priority classes, in the helper's words. */
export type Priority = "Idle" | "Below normal" | "Normal" | "Above normal" | "High" | "Realtime";
export const PRIORITIES: readonly Priority[] = ["Idle", "Below normal", "Normal", "Above normal", "High", "Realtime"];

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
}

export interface RunningRead {
  /** When it was read, milliseconds since epoch. */
  at: number;
  apps: RunningApp[];
  /** The whole PC, from the same read, so the totals match the rows. */
  totals: { cpu: number; memUsedMb: number; memTotalMb: number; diskKBps: number; gpu?: number; netDownKBps?: number; netUpKBps?: number };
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

export function runningKind(app: Pick<RunningApp, "exe" | "also" | "service">): RunningKind {
  const names = [app.exe, ...(app.also ?? [])];
  if (names.some((n) => RIG_OWN.test(n))) return "rig";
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

export type AppProcessAction = "end" | "restartExplorer" | "lower" | "normal";
export const APP_PROCESS_ACTIONS: readonly AppProcessAction[] = ["end", "restartExplorer", "lower", "normal"];

/** One app's processes, ended, restarted or given another priority. */
export interface AppProcessOp {
  name: "appProcess";
  action: AppProcessAction;
  /** The main program: "chrome.exe". Only processes still running this program, or one in `also`, are touched. Compared ignoring case. */
  exe: string;
  /** Other programs grouped under it. */
  also?: string[];
  /** The processes, as the read listed them, the main one first. */
  pids: number[];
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

function canonical(raw: Record<string, unknown>): AppProcessOp | string {
  if (typeof raw.action !== "string" || !(APP_PROCESS_ACTIONS as readonly string[]).includes(raw.action)) return "action must be end, restartExplorer, lower or normal.";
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
  return { name: "appProcess", action, exe, ...(also.length ? { also } : {}), pids };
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
};

// ----- What the helper reads before and after (AppProcess.cs Preview): one line -----

/** "chrome.exe: running", "chrome.exe: not running", "chrome.exe: priority Below normal". */
export function appLine(line: string | undefined): { running: boolean; priority?: Priority | "Mixed" } | null {
  const m = /^[^:]+: (running|not running|priority (.+))$/.exec(line?.trim() ?? "");
  if (!m) return null;
  if (m[1] === "running") return { running: true };
  if (m[1] === "not running") return { running: false };
  const p = m[2] as Priority | "Mixed";
  return (PRIORITIES as readonly string[]).includes(p) || p === "Mixed" ? { running: true, priority: p } : null;
}

const target: Record<"lower" | "normal", Priority> = { lower: "Below normal", normal: "Normal" };

function rows(op: AppProcessOp, before?: string, after?: string): [string, string, string][] {
  const b = appLine(before), a = appLine(after);
  switch (op.action) {
    case "end": return [["State", b ? (b.running ? "Running" : "Not running") : "As it is now", after === undefined ? "Ended" : a && !a.running ? "Ended" : "Still running"]];
    case "restartExplorer": return [["File Explorer", "Running", after === undefined ? "Started again" : a?.running ? "Started again" : "Not running"]];
    case "lower": case "normal":
      return [["Priority", b?.priority ?? (b && !b.running ? "Not running" : "As it is now"), after === undefined ? target[op.action] : a?.priority ?? (a && !a.running ? "Not running" : "Not read")]];
  }
}

export const appProcessRule: NativeRule<AppProcessOp> = {
  canonical,
  // Ending loses what's unsaved and has no undo; a priority goes back with Undo. The helper's check gives the same.
  tier: (op) => (op.action === "lower" || op.action === "normal" ? 1 : 2),
  reasons: (op) => [APP_PROCESS_WORDS[op.action].why],
  title: (op) => APP_PROCESS_WORDS[op.action].done(appTitle(op.exe)),
  rows,
};

/** The step for one app and action, from a Right now row. */
export function appStep(app: Pick<RunningApp, "exe" | "also" | "pids">, action: AppProcessAction): { kind: "native"; op: AppProcessOp } {
  return { kind: "native", op: { name: "appProcess", action, exe: app.exe, ...(app.also?.length ? { also: app.also } : {}), pids: app.pids.slice(0, MAX_PIDS) } };
}

// ----- The read, as it comes from the helper -----

const num = (v: unknown, max = Infinity) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);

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
    },
    processes: typeof r.processes === "number" ? r.processes : apps.reduce((s, a) => s + a.pids.length, 0),
  };
}

// ----- Order and words -----

export type RunningSort = "cpu" | "memory" | "disk" | "gpu";
export const RUNNING_SORTS: [RunningSort, string][] = [["cpu", "Processor"], ["memory", "Memory"], ["disk", "Drive"], ["gpu", "Graphics"]];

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

/** How loaded a share is, for a bar's colour: amber past 60, red past 85. */
export const shareTone = (pct: number): "ok" | "warn" | "bad" => (pct >= 85 ? "bad" : pct >= 60 ? "warn" : "ok");

/** The app in a read that a named program belongs to, by its main program or one grouped under it. */
export function findApp(apps: readonly RunningApp[], exe: string): RunningApp | undefined {
  const n = exe.toLowerCase();
  return apps.find((a) => a.exe.toLowerCase() === n || a.key === n || a.also?.some((x) => x.toLowerCase() === n));
}
