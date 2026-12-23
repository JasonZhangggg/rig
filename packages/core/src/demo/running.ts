// What runs on a demo PC right now, for Logs' Right now view: the everyday apps, one app hogging the processor
// (HandBrake converting a video), one that has frozen (Excel), a game when the PC is playing one, and what runs in the
// background, Windows' own processes and services among them. Changes made in the demo show: an app ended is gone, and
// a lowered priority reads Below normal until it's undone.

import type { Change } from "../client";
import type { AppProcessOp, Priority, RunningApp, RunningRead } from "../running";
import type { Inventory } from "../telemetry";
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
  // Changes are newest first; the oldest is applied first so the newest wins.
  for (const c of [...changes].reverse()) {
    for (const a of c.applied) {
      const op = opOf(a);
      if (!op) continue;
      const same = (x: RunningApp) => x.exe.toLowerCase() === op.exe.toLowerCase();
      if (op.action === "end") apps = apps.filter((x) => !same(x));
      else if ((op.action === "lower" || op.action === "normal") && applied(c)) {
        const to: Priority = op.action === "lower" ? "Below normal" : "Normal";
        apps = apps.map((x) => (same(x) ? { ...x, priority: to } : x));
      }
    }
  }
  const memUsedMb = Math.min(inv.memory.totalMb * 0.92, apps.reduce((s, a) => s + a.memMb, 0) + WINDOWS_MB);
  return {
    at: t, apps,
    totals: {
      cpu: Math.min(100, apps.reduce((s, a) => s + a.cpu, 0) + 1.5),
      memUsedMb, memTotalMb: inv.memory.totalMb,
      diskKBps: apps.reduce((s, a) => s + a.diskKBps, 0),
      gpu: Math.min(100, apps.reduce((s, a) => s + (a.gpu ?? 0), 0)),
      netDownKBps: 2300 + Math.sin(t / 3100) * 400, netUpKBps: 85 + Math.sin(t / 2700) * 20,
    },
    processes: 214,
  };
}

/** What the helper's preview line says for an app on the demo PC: "excel.exe: running", "chrome.exe: priority Normal". */
export function demoAppLine(read: RunningRead, op: AppProcessOp): string {
  const a = read.apps.find((x) => x.exe.toLowerCase() === op.exe.toLowerCase());
  const exe = op.exe.toLowerCase();
  if (!a) return `${exe}: not running`;
  return op.action === "lower" || op.action === "normal" ? `${exe}: priority ${a.priority ?? "Normal"}` : `${exe}: running`;
}
