// What Performance's Apps knows beyond the list of apps (running.ts), all of it read by the helper from Windows and kept on
// this PC: one process looked at closely, Windows' services, what starts with Windows, who is signed in, and what each app
// used over the past weeks as Windows itself counted it. Reading changes nothing. Text here comes from programs: it's shown,
// never followed.

/** One process looked at closely (helper/RigHelper/AppLook.cs), read when its details open. */
export interface AppLook {
  pid: number;
  /** The whole command it was started with. May hold private words, so it's never synced or sent to an AI. */
  command?: string;
  path?: string;
  /** Its file's own words. */
  product?: string;
  version?: string;
  copyright?: string;
  /** Who signed the file, and whether Windows trusts it. `null`: not signed. */
  signer?: string | null;
  trusted?: boolean;
  /** The process that started it, when it still runs. */
  parent?: { pid: number; exe: string };
  /** What it talks to over the network now. */
  connections?: { proto: "TCP" | "UDP"; local: string; remote?: string; state?: string }[];
  /** The services it runs, by the name Windows shows. */
  services?: { name: string; title: string }[];
  /** Processor cores it may use, by number, and how many this PC has. */
  cores?: number[];
  allCores?: number;
}

export type ServiceStarts = "Automatic" | "Automatic, delayed" | "When needed" | "Off";
export interface PCService {
  /** Windows' short name: "Spooler". */
  name: string;
  /** The name people see: "Print Spooler". */
  title: string;
  what?: string;
  state: "Running" | "Stopped" | "Starting" | "Stopping" | "Paused";
  start: ServiceStarts;
  pid?: number;
  /** The group its host runs: "LocalSystemNetworkRestricted". */
  group?: string;
  account?: string;
  /** Part of Windows. */
  windows?: boolean;
  /** Windows says it can be stopped. */
  stops?: boolean;
  path?: string;
}

/** One thing that starts with Windows, with what Task Manager's Startup apps shows for it. */
export interface StartupEntry {
  /** The same name the startup switch goes by (StartupAppView.name). */
  name: string;
  title?: string;
  publisher?: string;
  enabled: boolean;
  scope: "user" | "machine";
  /** What it cost the last time Windows started, as Windows measured it. */
  impact?: "High" | "Medium" | "Low" | "None";
  cpuMs?: number;
  diskKB?: number;
  command?: string;
  path?: string;
  /** Where Windows keeps it: "Registry", "Startup folder", "Store app". */
  from?: string;
  /** When it was turned off, milliseconds since epoch. */
  offAt?: number;
  running?: boolean;
  icon?: string;
}

export interface PcUser { id: number; name: string; state: "Active" | "Disconnected"; /** This is the person using Rig. */ me?: boolean; since?: number; cpu?: number; memMb?: number; processes?: number }

/** What one app used over a stretch, from Windows' own record of the last weeks (SRUM). */
export interface AppUsed {
  key: string;
  name: string;
  exe?: string;
  icon?: string;
  /** Processor time, seconds, with its window in front and behind. */
  cpuS: number;
  frontS?: number;
  readMb: number;
  writeMb: number;
  downMb: number;
  upMb: number;
}
export interface AppsUsedRead { /** The oldest moment Windows' record holds, and the newest. */ from: number; to: number; apps: AppUsed[] }

/** What Rig can show or open without changing anything, for one process: its window in front, its file in its folder, its file's properties. `run` opens Windows' own Run box. */
export type AppShow = "front" | "folder" | "properties" | "run";

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").map(obj) : []);
const text = (v: unknown, max = 260): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const n = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const oneOf = <T extends string>(v: unknown, of: readonly T[]): T | undefined => (of as readonly unknown[]).includes(v) ? (v as T) : undefined;
const png = (v: unknown) => (typeof v === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]{1,40000}$/.test(v) ? v : undefined);
/** Leaves out what's missing, so a type's optional stays absent. */
const only = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function cleanLook(raw: unknown, pid: number): AppLook {
  const r = obj(raw), p = obj(r.parent), cores = Array.isArray(r.cores) ? r.cores.filter((c): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < 256) : undefined;
  return only<AppLook>({
    pid, command: text(r.command, 4000), path: text(r.path, 1000), product: text(r.product), version: text(r.version, 80), copyright: text(r.copyright),
    signer: r.signer === null ? null : text(r.signer), trusted: typeof r.trusted === "boolean" ? r.trusted : undefined,
    parent: n(p.pid) && text(p.exe) ? { pid: p.pid as number, exe: text(p.exe)! } : undefined,
    connections: Array.isArray(r.connections) ? list(r.connections).flatMap((c) => { const proto = oneOf(c.proto, ["TCP", "UDP"] as const), local = text(c.local, 80); return proto && local ? [only({ proto, local, remote: text(c.remote, 80), state: text(c.state, 40) })] : []; }).slice(0, 200) : undefined,
    services: Array.isArray(r.services) ? list(r.services).flatMap((s) => { const name = text(s.name); return name ? [{ name, title: text(s.title) ?? name }] : []; }) : undefined,
    cores, allCores: n(r.allCores),
  });
}

export const SERVICE_STATES = ["Running", "Stopped", "Starting", "Stopping", "Paused"] as const;
export const SERVICE_STARTS: readonly ServiceStarts[] = ["Automatic", "Automatic, delayed", "When needed", "Off"];
export const cleanServices = (raw: unknown): PCService[] => list(raw).flatMap((s) => {
  const name = text(s.name), state = oneOf(s.state, SERVICE_STATES), start = oneOf(s.start, SERVICE_STARTS);
  return name && state && start ? [only<PCService>({ name, title: text(s.title) ?? name, what: text(s.what, 600), state, start, pid: n(s.pid) || undefined, group: text(s.group), account: text(s.account), windows: s.windows === true || undefined, stops: s.stops === true || undefined, path: text(s.path, 1000) })] : [];
});

export const cleanStartup = (raw: unknown): StartupEntry[] => list(raw).flatMap((s) => {
  const name = text(s.name);
  return name && typeof s.enabled === "boolean" ? [only<StartupEntry>({ name, title: text(s.title), publisher: text(s.publisher), enabled: s.enabled, scope: s.scope === "machine" ? "machine" : "user", impact: oneOf(s.impact, ["High", "Medium", "Low", "None"] as const), cpuMs: n(s.cpuMs), diskKB: n(s.diskKB), command: text(s.command, 1000), path: text(s.path, 1000), from: text(s.from, 40), offAt: n(s.offAt), running: typeof s.running === "boolean" ? s.running : undefined, icon: png(s.icon) })] : [];
});

export const cleanUsers = (raw: unknown): PcUser[] => list(raw).flatMap((s) => {
  const name = text(s.name, 80), id = n(s.id);
  return name && id !== undefined ? [only<PcUser>({ id, name, state: s.state === "Disconnected" ? "Disconnected" : "Active", me: s.me === true || undefined, since: n(s.since), cpu: n(s.cpu), memMb: n(s.memMb), processes: n(s.processes) })] : [];
});

/** Null when Windows keeps no such record here. */
export function cleanAppsUsed(raw: unknown): AppsUsedRead | null {
  const r = obj(raw), from = n(r.from), to = n(r.to);
  if (from === undefined || to === undefined || !Array.isArray(r.apps)) return null;
  return { from, to, apps: list(r.apps).flatMap((a) => { const key = text(a.key), name = text(a.name, 80); return key && name ? [only<AppUsed>({ key, name, exe: text(a.exe, 90), icon: png(a.icon), cpuS: n(a.cpuS) ?? 0, frontS: n(a.frontS), readMb: n(a.readMb) ?? 0, writeMb: n(a.writeMb) ?? 0, downMb: n(a.downMb) ?? 0, upMb: n(a.upMb) ?? 0 })] : []; }) };
}

/** Windows' record of what apps used. A first read takes a while and the helper gets on with everything else meanwhile, so it's asked again until it's done. */
export async function readAppsUsed(ask: () => Promise<unknown>, everyMs = 1000, tries = 120): Promise<AppsUsedRead | null> {
  for (let i = 0; i < tries; i++) {
    const raw = await ask();
    if (obj(raw).reading !== true) return cleanAppsUsed(raw);
    await new Promise((r) => setTimeout(r, everyMs));
  }
  throw new Error("Windows' record of what apps used took too long to read.");
}
