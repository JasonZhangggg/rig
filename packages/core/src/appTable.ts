// What the tables on Performance's Apps are made of: the columns an app or a process can show, the order, the find box, what
// a process started, and the command behind a service's Start, Stop and Restart. Pure, so each is tested without a screen.

import type { PCService, ServiceStarts, StartupEntry } from "./appMore";
import type { Command, HelperStep } from "./change";
import { appRefusal, memText, rateText, runningKind, shareText, type RunningApp, type RunningProc, type RunningRead } from "./running";
import { serviceCommand, type ServiceStart } from "./shorthand";
import { plain, quote } from "./shorthands/text";

/** One process with the app it belongs to, for a table of processes. */
export interface AppProc extends RunningProc { app: RunningApp }
export type AppRow = RunningApp | AppProc;
export const isProc = (r: AppRow): r is AppProc => "pid" in r;

export type AppColumnId = "cpu" | "gpu" | "memory" | "disk" | "network" | "gpuEngine" | "gpuMemory" | "pid" | "publisher" | "status" | "priority" | "threads" | "handles" | "commit" | "cpuTime" | "started" | "program" | "user" | "kind";

export interface AppColumn {
  id: AppColumnId;
  name: string;
  /** Words, not a figure: read from the left, and sorted from A. */
  words?: boolean;
  /** Only said of one process. */
  procOnly?: boolean;
}
export const APP_COLUMNS: readonly AppColumn[] = [
  { id: "cpu", name: "Processor" }, { id: "gpu", name: "Graphics" }, { id: "memory", name: "Memory" }, { id: "disk", name: "Drives" }, { id: "network", name: "Network" },
  { id: "gpuEngine", name: "Graphics engine", words: true }, { id: "gpuMemory", name: "Graphics memory" }, { id: "commit", name: "Committed memory" },
  { id: "status", name: "Status", words: true }, { id: "priority", name: "Priority", words: true }, { id: "pid", name: "PID" }, { id: "program", name: "Program", words: true }, { id: "publisher", name: "Publisher", words: true },
  { id: "threads", name: "Threads" }, { id: "handles", name: "Handles" }, { id: "cpuTime", name: "Processor time" }, { id: "started", name: "Started" }, { id: "user", name: "Account", words: true, procOnly: true }, { id: "kind", name: "Type", words: true, procOnly: true },
];
export const FIRST_COLUMNS: readonly AppColumnId[] = ["cpu", "gpu", "memory", "disk", "network"];

const sum = (list: readonly RunningProc[] | undefined, of: (p: RunningProc) => number | undefined) => { const had = (list ?? []).flatMap((p) => of(p) ?? []); return had.length ? had.reduce((a, b) => a + b, 0) : undefined; };

/** What's unusual about it, or nothing: a running app says nothing. */
export function statusWord(r: AppRow): string | undefined {
  if (!isProc(r) && r.hung) return "Not responding";
  if (r.suspended && (isProc(r) || !r.procs || r.procs.every((p) => p.suspended))) return "Paused";
  return r.eco && (isProc(r) || !r.procs || r.procs.every((p) => p.eco)) ? "Efficiency mode" : undefined;
}

/** A column's own value for a row, to sort by. Undefined where Windows didn't say. */
export function columnValue(r: AppRow, id: AppColumnId): number | string | undefined {
  const one = isProc(r), procs = one ? undefined : r.procs;
  switch (id) {
    case "cpu": return r.cpu;
    case "gpu": return r.gpu;
    case "memory": return r.memMb;
    case "disk": return r.diskKBps;
    case "network": return r.netKBps;
    case "gpuEngine": return r.gpuEngine;
    case "gpuMemory": return r.gpuMemMb;
    case "commit": return one ? r.commitMb : sum(procs, (p) => p.commitMb);
    case "status": return statusWord(r);
    case "priority": return r.priority;
    // An app of several processes has no one number: each has its own under it.
    case "pid": return one ? r.pid : r.pids.length === 1 ? r.pids[0] : undefined;
    case "program": return r.exe;
    case "publisher": return one ? r.app.publisher : r.publisher;
    case "threads": return one ? r.threads : sum(procs, (p) => p.threads);
    case "handles": return one ? r.handles : sum(procs, (p) => p.handles);
    case "cpuTime": return one ? r.cpuS : sum(procs, (p) => p.cpuS);
    case "started": { if (one) return r.started; const at = (procs ?? []).flatMap((p) => p.started ?? []); return at.length ? Math.min(...at) : undefined; }
    case "user": return one ? r.user : undefined;
    case "kind": return one ? r.kind : undefined;
  }
}

/** "48 s", "12 min", "3 h 20 min": processor time, as short as it goes. */
export function cpuTimeText(s: number): string {
  if (s < 60) return `${Math.round(s)} s`;
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
}
const whole = (v: number) => Math.round(v).toLocaleString("en-US");
/** A column's value in words. `when` words a time, which only the screen knows how to. */
export function columnText(id: AppColumnId, v: number | string | undefined, when: (t: number) => string): string {
  if (v === undefined) return "";
  if (typeof v === "string") return v;
  switch (id) {
    case "cpu": case "gpu": return shareText(v);
    case "memory": case "gpuMemory": case "commit": return memText(v);
    case "disk": case "network": return rateText(v);
    case "cpuTime": return cpuTimeText(v);
    case "started": return when(v);
    case "pid": return String(v);
    default: return whole(v);
  }
}

/** The whole PC's own figure for a column, from the same read. */
export function columnTotal(id: AppColumnId, t: RunningRead["totals"]): number | undefined {
  switch (id) {
    case "cpu": return t.cpu;
    case "gpu": return t.gpu;
    case "memory": return t.memUsedMb;
    case "disk": return t.diskKBps;
    case "network": return t.netDownKBps === undefined && t.netUpKBps === undefined ? undefined : (t.netDownKBps ?? 0) + (t.netUpKBps ?? 0);
    case "threads": return t.threads;
    case "handles": return t.handles;
    default: return undefined;
  }
}

/** A list in order of one value: what has none is last either way, and the name settles a tie, so rows don't swap about. */
export function inOrder<T>(list: readonly T[], of: (x: T) => number | string | undefined, up: boolean, name: (x: T) => string): T[] {
  const by = (a: number | string, b: number | string) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { sensitivity: "base", numeric: true }));
  return [...list].sort((a, b) => {
    const x = of(a), y = of(b);
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined) || name(a).localeCompare(name(b));
    return (up ? 1 : -1) * by(x, y) || name(a).localeCompare(name(b));
  });
}

/** Whether each word asked for is somewhere in these. */
export function finds(q: string, words: readonly (string | number | undefined)[]): boolean {
  const all = words.filter((w) => w !== undefined).join("\n").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => all.includes(w));
}
/** What the find box looks through for an app or a process. */
export const rowWords = (r: AppRow): (string | number | undefined)[] => isProc(r)
  ? [r.name, r.exe, r.pid, r.app.name, r.app.publisher, r.user, ...(r.window ? r.app.windows : [])]
  : [r.name, r.exe, ...(r.also ?? []), r.publisher, ...r.windows, ...r.pids];

/** Every process on the PC, each with its app. */
export const procsOf = (apps: readonly RunningApp[]): AppProc[] => apps.flatMap((app) => (app.procs ?? []).map((p) => ({ ...p, app })));
/** One process as an app of its own, for what Rig does about one. */
export const procApp = (p: AppProc): RunningApp => ({ ...p.app, rig: runningKind(p.app) === "rig" || undefined, key: String(p.pid), name: p.name ?? p.exe, exe: p.exe, also: undefined, pids: [p.pid], procs: [p], windows: p.window ? p.app.windows : [], hung: p.window && p.app.hung, priority: p.priority, eco: p.eco, suspended: p.suspended });

/** A process and all it started that still runs, itself first, or why Rig can't end them together. Null when it started nothing. */
export function startedBy(procs: readonly AppProc[], pid: number): Pick<RunningApp, "exe" | "pids" | "procs"> & { also: string[] } | string | null {
  const first = procs.find((p) => p.pid === pid);
  if (!first) return null;
  const found = [first];
  for (let i = 0; i < found.length; i++) {
    const at = found[i];
    // Windows gives an ended process's number to a new one, so one that's older than its parent isn't its child.
    for (const p of procs) if (p.parent === at.pid && !found.includes(p) && (p.started === undefined || at.started === undefined || p.started >= at.started)) found.push(p);
  }
  if (found.length < 2) return null;
  const also = [...new Set(found.map((p) => p.exe.toLowerCase()))].filter((e) => e !== first.exe.toLowerCase());
  if (found.some((p) => runningKind(procApp(p)) !== "app") || appRefusal("end", first.exe, also)) return "It started part of Windows";
  return also.length > 8 ? "It started too many kinds of program" : { exe: first.exe, also, pids: found.map((p) => p.pid), procs: found };
}

// ----- Services -----

export type ServiceAction = "start" | "stop" | "restart";
const SERVICE_VERBS: Record<ServiceAction, [cmdlet: string, title: string, does: (t: string) => string]> = {
  start: ["Start-Service", "Start", (t) => `Starts ${t} now. How it starts with Windows stays as it is.`],
  stop: ["Stop-Service", "Stop", (t) => `Stops ${t} now. What needs it stops working until it runs again. How it starts with Windows stays as it is.`],
  restart: ["Restart-Service", "Restart", (t) => `Stops ${t} and starts it again. What uses it loses its connection for a moment.`],
};
/** Why Windows or Rig can't do it now, in a few words, or null. */
export function serviceOff(s: PCService, action: ServiceAction): string | null {
  if (!plain(s.name) || /[*?[\]]/.test(s.name)) return "Rig can't write its name in a command";
  if (action === "start") return s.state === "Stopped" ? (s.start === "Off" ? "It's turned off. Change how it starts first" : null) : "It's running";
  return s.state === "Stopped" ? "It isn't running" : s.stops === false || s.stops === undefined ? "Windows doesn't let it be stopped" : null;
}
/** The command behind a service's button. Rig's snapshot of the service is what Undo puts back: whether it ran, and how it starts. */
export function serviceStep(s: Pick<PCService, "name" | "title">, action: ServiceAction): { step: HelperStep; title: string } {
  const [cmdlet, verb, does] = SERVICE_VERBS[action];
  const cmd: Command = { does: does(s.title), read: `Get-Service -Name ${quote(s.name)} | Select-Object -Property Name, DisplayName, Status, StartType`, run: `${cmdlet} -Name ${quote(s.name)}`, touches: [{ kind: "service", name: s.name }] };
  return { step: { kind: "command", cmd }, title: `${verb} ${s.title}` };
}

export const SERVICE_START_WRITES: Record<ServiceStarts, ServiceStart> = { Automatic: "automatic", "Automatic, delayed": "automaticDelayed", "When needed": "manual", Off: "disabled" };
const START_SAYS: Record<ServiceStarts, string> = { Automatic: "start with Windows", "Automatic, delayed": "start a little after Windows", "When needed": "start only when needed", Off: "never start" };
/** The step that changes how a service starts with Windows, or why Rig can't write one. */
export function serviceStartStep(s: Pick<PCService, "name" | "title">, to: ServiceStarts): { step: HelperStep; title: string } | string {
  const cmd = serviceCommand({ name: s.name, startType: SERVICE_START_WRITES[to] });
  return typeof cmd === "string" ? cmd : { step: { kind: "command", cmd }, title: `Make ${s.title} ${START_SAYS[to]}` };
}

// ----- Startup -----

/** Why Rig's own switch can't turn this one on or off, or null: a Store app keeps its own, and one for the next sign-in only is gone after it. */
export const startupOff = (s: Pick<StartupEntry, "from">): string | null => (s.from === "Store app" ? "Windows keeps a Store app's switch in Settings, under Apps, Startup" : /next sign-in/i.test(s.from ?? "") ? "It runs once, at the next sign-in" : null);
