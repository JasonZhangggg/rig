// What can be done with an app, a process, a service or a startup app: the menu a right click and the row's ⋯ open
// (docs/clicks.md). What looks or shows acts at once; what changes the PC opens Rig's usual card in the details.
import { APP_PROCESS_WORDS, appStep, appTitle, procApp, runningKind, SERVICE_STARTS, serviceOff, serviceStartStep, serviceStep, SETTABLE, startedBy, startupOff, type AppProc, type AppProcessAction, type AppProcessOp, type AppShow, type HelperStep, type PCService, type Priority, type RunningApp, type RunningKind, type ServiceAction, type ServiceStarts, type StartupEntry } from "@rig/core";
import { copy, type MenuEntry } from "../../../components/Menu";
import type { Use } from "./useRunning";

/** What the details are of. */
export type Open = { kind: "app"; key: string; use?: Use; pick?: boolean } | { kind: "proc"; pid: number; use?: Use; /** Opened to choose its cores. */ pick?: boolean } | { kind: "service"; name: string } | { kind: "startup"; name: string };
/** A step waiting on its card in the details. `quick`: asked for from a menu, so Not now puts it all away. */
export interface Ask { step: HelperStep; title: string; own: string; rigBuilt?: string; quick?: boolean }
export type View = "apps" | "processes" | "services" | "startup" | "users";

/** What a row can reach: the details, another view, and Windows' own windows where the helper can open them. */
export interface Here {
  open: (what: Open, ask?: Ask) => void;
  /** Goes to a view, finding this in it. */
  go: (view: View, find?: string) => void;
  show?: (what: AppShow, pid?: number) => void;
  /** Its entry among what starts with Windows, once that's read. */
  startupOf: (app: Pick<RunningApp, "exe">) => StartupEntry | undefined;
  services: boolean;
  /** How many processor cores Windows counts on this PC. */
  cores?: number;
}

// ----- Apps and processes -----

const BY_HAND = "To do it yourself: press Ctrl+Shift+Esc to open Task Manager and right-click the app. End task and Efficiency mode are there; Go to details has Set priority and Set affinity.";
const PRIORITY_ACTION: Partial<Record<Priority, AppProcessAction>> = { "Below normal": "lower", Normal: "normal" };

export const askApp = (app: Pick<RunningApp, "exe" | "also" | "pids">, action: AppProcessAction, set?: Pick<AppProcessOp, "to" | "cores">): Ask => ({ step: appStep(app, action, set), title: APP_PROCESS_WORDS[action].title(appTitle(app.exe)), own: BY_HAND });
/** Below normal and Normal have words of their own, and an older helper knows those two alone. */
export const askPriority = (app: Pick<RunningApp, "exe" | "also" | "pids">, to: Priority) => { const own = PRIORITY_ACTION[to]; return own ? askApp(app, own) : askApp(app, "priority", { to }); };

export const askCores = (app: Pick<RunningApp, "exe" | "also" | "pids">, cores: number[]) => askApp(app, "cores", { cores });

/** Why Rig won't end or change it, in a menu's few words. */
export const LEFT_ALONE: Record<Exclude<RunningKind, "app">, string> = { windows: "Part of Windows", rig: "This is Rig", service: "It's a Windows service", explorer: "Your taskbar and desktop" };
/** Every process answers these; an older helper lists none, and only ends an app or changes its priority. */
export const canAll = (app: RunningApp) => !!app.procs;
const windowPid = (app: RunningApp) => app.procs?.find((p) => p.window)?.pid ?? app.pids[0];
/** A web page, opened the way every link of Rig's is. */
export function searchOnline(...words: (string | undefined)[]) {
  const a = Object.assign(document.createElement("a"), { href: `https://www.google.com/search?q=${encodeURIComponent(words.filter(Boolean).join(" "))}`, target: "_blank", rel: "noreferrer" });
  document.body.append(a);
  a.click();
  a.remove();
}
export const priorityItems = (app: RunningApp, ask: (a: Ask) => void): MenuEntry[] => SETTABLE.filter((to) => canAll(app) || to in PRIORITY_ACTION).map((to) => ({
  label: `${to}…`, on: app.priority === to, ...(to === "High" ? { note: "can make other apps stutter" } : {}), run: () => { if (app.priority !== to) ask(askPriority(app, to)); },
}));

export function appMenu(app: RunningApp, h: Here, { copyText, expand, proc, procs, sheet }: {
  copyText?: () => string; /** Shows its processes in place. */ expand?: () => void; proc?: AppProc; procs?: readonly AppProc[]; /** Opened from its own details, whose buttons say the main things already. */ sheet?: boolean;
}): MenuEntry[] {
  const kind = runningKind(app), can = kind === "app", all = canAll(app), pid = windowPid(app), at: Open = proc ? { kind: "proc", pid: proc.pid } : { kind: "app", key: app.key };
  const ask = (a: Ask) => h.open(at, { ...a, quick: !sheet }), act = (action: AppProcessAction) => () => ask(askApp(app, action)), starts = proc ? undefined : h.startupOf(app), tree = proc && procs ? startedBy(procs, proc.pid) : null;
  const eco = !!app.eco && (app.procs ?? []).every((p) => p.eco);
  return [
    !sheet && !!h.show && app.windows.length > 0 && { label: "Switch to", run: () => h.show!("front", pid) },
    !sheet && can && all && app.windows.length > 0 && { label: "Close…", run: act("close") },
    can && all && (app.suspended ? { label: "Resume…", run: act("resume") } : { label: "Pause…", run: act("pause") }),
    "line",
    can && all && { label: "Efficiency mode…", on: eco, run: act(eco ? "ecoOff" : "eco") },
    can && { label: "Priority", more: priorityItems(app, ask) },
    can && all && { label: "Processor cores", more: [!!h.cores && { label: `All ${h.cores}…`, run: () => ask(askCores(app, Array.from({ length: h.cores! }, (_, i) => i))) }, { label: "Choose cores", run: () => h.open({ ...at, pick: true }) }] },
    "line",
    !!expand && { label: "See its processes", run: expand },
    kind === "service" && h.services && { label: "See its services", run: () => h.go("services", String(proc?.pid ?? app.pids[0])) },
    all && !!h.show && { label: "Open file location", run: () => h.show!("folder", proc?.pid ?? app.pids[0]) },
    { label: "Search online", run: () => searchOnline(app.exe, app.publisher) },
    all && !!h.show && { label: "Properties", run: () => h.show!("properties", proc?.pid ?? app.pids[0]) },
    starts && { label: "Startup setting", run: () => h.open({ kind: "startup", name: starts.name }) },
    "line",
    !!copyText && { label: "Copy", note: "Ctrl+C", run: () => copy(copyText()) },
    "line",
    ...(sheet && can && typeof tree !== "object" ? [] : kind === "explorer" ? (sheet ? [] : [{ label: "Restart File Explorer…", danger: true, run: act("restartExplorer") }]) : [
      !sheet && (can ? { label: "End…", note: "Del", danger: true, run: act("end") } : { label: "End", danger: true, off: LEFT_ALONE[kind] }),
      can && !!tree && { label: "End it and what it started…", danger: true, ...(typeof tree === "string" ? { off: tree } : { note: String(tree.pids.length), run: () => ask(askApp({ ...tree, also: tree.also.length ? tree.also : undefined }, "end")) }) },
    ]),
  ];
}
export const procMenu = (p: AppProc, procs: readonly AppProc[], h: Here, copyText?: () => string, sheet?: boolean) => appMenu(procApp(p), h, { proc: p, procs, copyText, sheet });
/** Delete on a row: asks to end it, and does nothing where Rig won't. */
export const endKey = (app: RunningApp, at: Open, h: Here) => { const kind = runningKind(app); if (kind === "app") h.open(at, { ...askApp(app, "end"), quick: true }); else if (kind === "explorer") h.open(at, { ...askApp(app, "restartExplorer"), quick: true }); };

// ----- Services -----

const SERVICES_BY_HAND = "To do it yourself: press the Windows key, type services and press Enter. Right-click the service to start or stop it; Properties has how it starts.";
export const askService = (s: PCService, action: ServiceAction): Ask => { const { step, title } = serviceStep(s, action); return { step, title, rigBuilt: title, own: SERVICES_BY_HAND }; };
export const askStart = (s: PCService, to: ServiceStarts): Ask | string => { const made = serviceStartStep(s, to); return typeof made === "string" ? made : { ...made, rigBuilt: made.title, own: SERVICES_BY_HAND }; };
export const startItems = (s: PCService, ask: (a: Ask) => void): MenuEntry[] => SERVICE_STARTS.map((to) => { const a = askStart(s, to); return { label: `${to}…`, on: s.start === to, ...(typeof a === "string" ? { off: "Rig can't write its name in a command" } : { run: () => { if (s.start !== to) ask(a); } }) }; });

export function serviceMenu(s: PCService, h: Here, copyText?: () => string, sheet?: boolean): MenuEntry[] {
  const at: Open = { kind: "service", name: s.name }, ask = (a: Ask) => h.open(at, { ...a, quick: !sheet });
  const act = (label: string, action: ServiceAction): MenuEntry => { const off = serviceOff(s, action); return off ? { label, off } : { label: `${label}…`, run: () => ask(askService(s, action)) }; };
  return [
    // What can't be done for the state it's in isn't there: only one of Start and Stop ever fits.
    ...(sheet ? [] : s.state === "Stopped" ? [act("Start", "start")] : [act("Stop", "stop"), act("Restart", "restart")]),
    { label: "How it starts", more: startItems(s, ask) },
    "line",
    !!s.pid && { label: "Go to its process", run: () => h.open({ kind: "proc", pid: s.pid! }) },
    { label: "Search online", run: () => searchOnline(s.name, "Windows service") },
    "line",
    !!copyText && { label: "Copy", note: "Ctrl+C", run: () => copy(copyText()) },
  ];
}

// ----- Startup apps -----

export interface Switch { /** Rig can turn it on and off from here. */ can: boolean; turn: (name: string, on: boolean) => void }
export function startupMenu(s: StartupEntry, h: Here, sw: Switch, running: RunningApp | undefined, copyText?: () => string): MenuEntry[] {
  const off = startupOff(s) ?? (sw.can ? null : "Only from the Rig app on that PC"), pid = running?.pids[0];
  return [
    off ? { label: s.enabled ? "Turn off" : "Turn on", off } : { label: s.enabled ? "Turn off…" : "Turn on…", run: () => sw.turn(s.name, !s.enabled) },
    "line",
    running && { label: "See it running", run: () => h.open({ kind: "app", key: running.key }) },
    // Windows is asked by a running process, never by a path.
    ...(h.show ? [pid ? { label: "Open file location", run: () => h.show!("folder", pid) } : { label: "Open file location", off: "Only while it's running" }] : []),
    { label: "Search online", run: () => searchOnline(s.title ?? s.name, s.publisher) },
    !!h.show && !!pid && { label: "Properties", run: () => h.show!("properties", pid) },
    "line",
    !!copyText && { label: "Copy", note: "Ctrl+C", run: () => copy(copyText()) },
  ];
}
/** The running app an entry starts, by the program in its path or command. */
export const exeOf = (s: Pick<StartupEntry, "path" | "command">) => /([^\\/"]+\.exe)/i.exec(s.path ?? "")?.[1] ?? /([^\\/"]+\.exe)/i.exec(s.command ?? "")?.[1];
