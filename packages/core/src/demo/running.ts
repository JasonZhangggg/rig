// What runs on a demo PC right now, for Logs' Right now view: the everyday apps, one app hogging the processor
// (HandBrake converting a video), one that has frozen (Excel), a game when the PC is playing one, and what runs in the
// background, Windows' own processes and services among them. Changes made in the demo show: an app ended is gone, and
// a lowered priority reads Below normal until it's undone.

import type { Change } from "../client";
import { coreList, type AppProcessOp, type Priority, type RunningApp, type RunningProc, type RunningRead } from "../running";
import type { Inventory } from "../telemetry";
import { DEMO_USER, programOf } from "./appsMore";
import type { Activity } from "./schedule";

const GAME_EXE: Record<string, string> = { "Cyberpunk 2077": "Cyberpunk2077.exe", "Counter-Strike 2": "cs2.exe", "Baldur's Gate 3": "bg3.exe", "Stardew Valley": "Stardew Valley.exe", Minecraft: "javaw.exe" };

type Row = Omit<RunningApp, "key" | "windows"> & { windows?: string[] };
const app = (r: Row): RunningApp => ({ key: r.exe.toLowerCase(), windows: [], priority: "Normal", ...r });

/**
 * The demo PC's apps at a moment, before the demo's own changes. Pids are made up but stay the same from read to read.
 * On the desktop (Atlas) HandBrake hogs the processor and Excel has frozen; the laptops run the same apps calmly.
 */
function base(t: number, act?: Activity, troubled = true): RunningApp[] {
  const wob = (seed: number, amp: number) => Math.sin(t / 2300 + seed) * amp;
  const list: RunningApp[] = [
    app({ name: "HandBrake", exe: "HandBrake.exe", pids: [7412], cpu: 63 + wob(1, 4), memMb: 1180 + wob(2, 30), diskKBps: 9400 + wob(3, 900), gpu: 4, windows: ["HandBrake - Encoding: 41%"] }),
    app({ name: "Microsoft Excel", exe: "EXCEL.EXE", pids: [9120], cpu: 0, memMb: 1420, diskKBps: 0, windows: ["Budget 2027.xlsx - Excel"], hung: true }),
    app({ name: "Google Chrome", exe: "chrome.exe", pids: [5208, 5240, 5266, 5302, 5338, 5371, 6014, 6120], cpu: 4.2 + wob(4, 1.2), memMb: 2140 + wob(5, 60), diskKBps: 120 + wob(6, 60), gpu: 3, windows: ["Inbox - Gmail - Google Chrome", "How to convert MKV to MP4 - YouTube - Google Chrome"] }),
    app({ name: "Discord", exe: "Discord.exe", pids: [3388, 3412, 3460, 3501], cpu: 1.1 + wob(7, 0.4), memMb: 520, diskKBps: 12, gpu: 1, windows: ["#general - Discord"] }),
    app({ name: "Spotify", exe: "Spotify.exe", pids: [8844, 8870, 8902], cpu: 0.6 + wob(8, 0.2), memMb: 310, diskKBps: 40, windows: ["Spotify Premium"] }),
    app({ name: "Steam", exe: "steam.exe", also: ["steamwebhelper.exe"], pids: [2744, 2810, 2852, 2899], cpu: 0.4, memMb: 460, diskKBps: 4, windows: ["Steam"] }),
    app({ name: "Windows Explorer", exe: "explorer.exe", pids: [4512], cpu: 0.3, memMb: 190, diskKBps: 2, windows: ["Downloads - File Explorer"] }),
    app({ name: "Rig", exe: "Rig.exe", also: ["righelper.exe"], pids: [6630, 6655], cpu: 0.8 + wob(9, 0.3), memMb: 240, diskKBps: 6, windows: ["Rig"] }),
    app({ name: "Antimalware Service Executable", exe: "MsMpEng.exe", pids: [3120], cpu: 2.4 + wob(10, 1), memMb: 380, diskKBps: 820, service: true }),
    app({ name: "Desktop Window Manager", exe: "dwm.exe", pids: [1288], cpu: 0.9 + wob(11, 0.3), memMb: 140, diskKBps: 0, gpu: 2 }),
    app({ name: "Service Host", exe: "svchost.exe", pids: [904, 1012, 1140, 1376, 1520, 1688, 1804], cpu: 0.7, memMb: 410, diskKBps: 30, service: true }),
    app({ name: "Microsoft OneDrive", exe: "OneDrive.exe", pids: [7708], cpu: 0.2, memMb: 120, diskKBps: 60 }),
    app({ name: "Microsoft Windows Search Indexer", exe: "SearchIndexer.exe", pids: [5040], cpu: 0.1, memMb: 70, diskKBps: 18, service: true }),
    app({ name: "NVIDIA Container", exe: "NVDisplay.Container.exe", pids: [2196, 2240], cpu: 0.1, memMb: 60, diskKBps: 0, service: true }),
    app({ name: "Client Server Runtime Process", exe: "csrss.exe", pids: [712, 820], cpu: 0.1, memMb: 8, diskKBps: 0 }),
  ];
  const calm = troubled ? list : list.filter((a) => a.exe !== "HandBrake.exe").map(({ hung: _h, ...a }) => (a.exe === "EXCEL.EXE" ? { ...a, cpu: 1.2 } : a));
  if (act?.game) {
    const exe = GAME_EXE[act.game] ?? `${act.game}.exe`;
    calm.push(app({ name: act.game, exe, pids: [11044], cpu: 6 + act.cpu * 40 + wob(12, 2), memMb: 6800 + act.gpu * 3400, diskKBps: 1200, gpu: Math.round(act.gpu * 94), windows: [act.game] }));
  }
  return calm;
}

const applied = (c: Change) => c.status === "applied";
const opOf = (a: Change["applied"][number]): AppProcessOp | null => (a.step.kind === "native" && a.step.op.name === "appProcess" ? a.step.op : null);

/** What Windows itself holds, over the apps. */
const WINDOWS_MB = 2600;

/** What each app sends and gets over the network, KB/s, and where it isn't the 3D part of the graphics chip it uses. */
const NET: Record<string, number> = { "chrome.exe": 1840, "discord.exe": 64, "spotify.exe": 310, "steam.exe": 120, "onedrive.exe": 22, "svchost.exe": 26, "cs2.exe": 180 };
const ENGINE: Record<string, string> = { "handbrake.exe": "Video encode", "chrome.exe": "Video decode" };
/** Chrome and Windows itself put what's out of sight in efficiency mode. */
const RESTS = new Set([5302, 5338, 5371, 5040]);
const SERVICE_USER: Record<string, string> = { "svchost.exe": "SYSTEM", "msmpeng.exe": "SYSTEM", "csrss.exe": "SYSTEM", "searchindexer.exe": "SYSTEM", "nvdisplay.container.exe": "SYSTEM", "dwm.exe": "DWM-1" };

/** An app's processes, whose figures add up to its own: the first takes most of the work, the rest share what's left. */
function withProcs(a: RunningApp, t: number): RunningApp {
  const exe = a.exe.toLowerCase(), n = a.pids.length, is = programOf(exe), up = 3 * 36e5 + (a.pids[0] % 600) * 1000, net = NET[exe] ?? 0, engine = a.gpu ? ENGINE[exe] ?? "3D" : undefined;
  const parts = a.pids.map((_, i) => (n === 1 ? 1 : i === 0 ? 0.4 : (0.6 * (n - i)) / ((n * (n - 1)) / 2)));
  const gpuMemMb = a.gpu ? Math.round(90 + a.gpu * 42) : 0;
  const procs = a.pids.map((pid, i): RunningProc => {
    const name = i && a.also?.[0] ? a.also[0] : a.exe, of = parts[i], rest = RESTS.has(pid), user = SERVICE_USER[exe] ?? DEMO_USER;
    return {
      pid, ...(a.service || user !== DEMO_USER ? {} : { parent: i ? a.pids[0] : exe === "explorer.exe" ? undefined : 4512 }), exe: name, name: name === a.exe ? a.name : name === "righelper.exe" ? "Rig helper" : "Steam Client WebHelper",
      cpu: a.cpu * of, memMb: a.memMb * of, diskKBps: a.diskKBps * of, netKBps: net * (n === 1 ? 1 : i === 1 ? 0.9 : i === 0 ? 0.1 : 0),
      gpu: a.gpu === undefined ? 0 : i === 0 ? a.gpu : 0, ...(engine && i === 0 ? { gpuEngine: engine, gpuMemMb } : { gpuMemMb: 0 }), commitMb: Math.round(a.memMb * of * 1.35), threads: Math.round(12 + of * 60), handles: Math.round(180 + of * 1400),
      priority: exe === "dwm.exe" || exe === "csrss.exe" ? "High" : "Normal", ...(rest ? { eco: true } : {}), ...(exe === "righelper.exe" || name === "righelper.exe" ? { admin: true } : {}), user, started: t - up + i * 1500, cpuS: Math.round((a.cpu * of * up) / 1000 / 9) + 2, kind: exe === "steam.exe" && i === 0 ? "32-bit" : "64-bit", ...(i === 0 && a.windows.length ? { window: true } : {}),
    };
  });
  return summed({ ...a, ...(is ? { publisher: is.publisher, path: is.path } : {}), procs });
}
/** An app as its processes make it. */
function summed(a: RunningApp): RunningApp {
  const ps = a.procs!, add = (of: (p: RunningProc) => number | undefined) => ps.reduce((s, p) => s + (of(p) ?? 0), 0), top = [...ps].sort((x, y) => (y.gpu ?? 0) - (x.gpu ?? 0))[0];
  const { eco: _e, suspended: _s, admin: _a, gpuEngine: _g, ...rest } = a;
  return { ...rest, pids: ps.map((p) => p.pid), cpu: add((p) => p.cpu), memMb: add((p) => p.memMb), diskKBps: add((p) => p.diskKBps), netKBps: add((p) => p.netKBps), ...(a.gpu === undefined ? {} : { gpu: add((p) => p.gpu) }), gpuMemMb: add((p) => p.gpuMemMb), ...(top?.gpuEngine ? { gpuEngine: top.gpuEngine } : {}),
    priority: ps[0].priority, ...(ps.some((p) => p.eco) ? { eco: true } : {}), ...(ps.some((p) => p.suspended) ? { suspended: true } : {}), ...(ps.some((p) => p.admin) ? { admin: true } : {}) };
}

/** What an action leaves a process as. */
function done(p: RunningProc, op: AppProcessOp): RunningProc {
  const { eco: _e, suspended: _s, ...rest } = p;
  switch (op.action) {
    case "lower": return { ...p, priority: "Below normal" };
    case "normal": return { ...p, priority: "Normal" };
    case "priority": return { ...p, priority: op.to as Priority };
    case "eco": return { ...p, eco: true };
    case "ecoOff": return { ...rest, ...(p.suspended ? { suspended: true } : {}) };
    case "pause": return { ...p, suspended: true, cpu: 0, diskKBps: 0, netKBps: 0, gpu: 0 };
    case "resume": return { ...rest, ...(p.eco ? { eco: true } : {}) };
    default: return p;
  }
}

/** The cores an app was last kept to in the demo, while that stands. */
export function demoCores(changes: readonly Change[], pid: number): number[] | undefined {
  for (const c of changes) if (applied(c)) for (const a of c.applied) { const op = opOf(a); if (op?.action === "cores" && op.pids.includes(pid)) return op.cores; }
  return undefined;
}

/**
 * The demo PC's apps now, with the demo's own changes: an app ended is gone, a priority set reads as set until undone.
 * `memPct` is what its memory sensor reads, so the apps add up to the same figure Home and Memory show.
 */
export function demoRunning(inv: Inventory, changes: readonly Change[], t: number, act?: Activity, memPct?: number): RunningRead {
  let apps = base(t, act, inv.machine.kind === "tower");
  if (memPct != null) {
    const share = Math.max(0.1, (inv.memory.totalMb * memPct) / 100 - WINDOWS_MB) / apps.reduce((s, a) => s + a.memMb, 0);
    apps = apps.map((a) => ({ ...a, memMb: Math.round(a.memMb * share) }));
  }
  apps = apps.map((a) => withProcs(a, t));
  // Changes are newest first; the oldest is applied first so the newest wins.
  for (const c of [...changes].reverse()) {
    for (const a of c.applied) {
      const op = opOf(a);
      if (!op || (op.action !== "end" && !applied(c))) continue;
      const gone = op.action === "end" || op.action === "close", mine = (p: RunningProc) => op.pids.includes(p.pid);
      apps = apps.flatMap((x) => {
        if (!x.procs!.some(mine)) return [x];
        const procs = gone ? x.procs!.filter((p) => !mine(p)) : x.procs!.map((p) => (mine(p) ? done(p, op) : p));
        return procs.length ? [summed({ ...x, procs, ...(gone && !procs.some((p) => p.window) ? { windows: [], hung: undefined } : {}) })] : [];
      });
    }
  }
  const memUsedMb = Math.min(inv.memory.totalMb * 0.92, apps.reduce((s, a) => s + a.memMb, 0) + WINDOWS_MB), net = apps.reduce((s, a) => s + (a.netKBps ?? 0), 0);
  return {
    at: t, apps,
    totals: {
      cpu: Math.min(100, apps.reduce((s, a) => s + a.cpu, 0) + 1.5),
      memUsedMb, memTotalMb: inv.memory.totalMb,
      diskKBps: apps.reduce((s, a) => s + a.diskKBps, 0),
      gpu: Math.min(100, apps.reduce((s, a) => s + (a.gpu ?? 0), 0)),
      netDownKBps: net * 0.96, netUpKBps: net * 0.04 + 6, threads: 3184, handles: 142_860, upMs: 3.2 * 36e5,
    },
    processes: 214,
  };
}

/** What the helper's preview line says for an app on the demo PC: "excel.exe: running", "chrome.exe: priority Normal". */
export function demoAppLine(read: RunningRead, op: AppProcessOp, allCores: number, cores?: readonly number[]): string {
  const exe = op.exe.toLowerCase(), procs = read.apps.flatMap((x) => x.procs ?? []).filter((p) => op.pids.includes(p.pid)), first = procs[0];
  if (!first) return `${exe}: not running`;
  switch (op.action) {
    case "lower": case "normal": case "priority": return `${exe}: priority ${procs.every((p) => p.priority === first.priority) ? first.priority ?? "Normal" : "Mixed"}`;
    case "cores": return coresLine(exe, cores, allCores);
    case "eco": case "ecoOff": return `${exe}: efficiency ${procs.every((p) => p.eco) ? "on" : "off"}`;
    case "pause": case "resume": return `${exe}: ${procs.every((p) => p.suspended) ? "paused" : "running"}`;
    default: return `${exe}: running`;
  }
}
const coresLine = (exe: string, cores: readonly number[] | undefined, all: number) => `${exe}: cores ${!cores || cores.length >= all ? `all ${all}` : `${coreList(cores)} of ${all}`}`;
/** And after it's applied. */
export function demoAppAfter(op: AppProcessOp, line: string, allCores: number): string {
  const exe = op.exe.toLowerCase();
  switch (op.action) {
    case "end": case "close": return `${exe}: not running`;
    case "restartExplorer": return line;
    case "lower": return `${exe}: priority Below normal`;
    case "normal": return `${exe}: priority Normal`;
    case "priority": return `${exe}: priority ${op.to}`;
    case "cores": return coresLine(exe, op.cores, allCores);
    case "eco": case "ecoOff": return `${exe}: efficiency ${op.action === "eco" ? "on" : "off"}`;
    case "pause": return `${exe}: paused`;
    case "resume": return `${exe}: running`;
  }
}
