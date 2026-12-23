// The demo PCs' security check-up and crash dumps, as the helper would read them (helper/RigHelper/Checkup.cs and
// Minidump.cs). Atlas, the gaming tower: Defender on, one adware installer quarantined a few weeks ago, the usual
// game launchers and RGB tools starting by themselves plus one unsigned updater that runs from a temp folder, a hosts
// file with two lines that block ad sites, a few browser extensions (one loaded from a folder, not the store), and
// Discord and the Camera app on the microphone and camera. Its two blue screens' dumps both point at NVIDIA's graphics
// driver, which went in a day before the first. Pebble, the laptop: everything clean, and no dumps.

import { SCAN_WORDS, type CheckupRaw, type DefenderScanOp } from "../checkup";
import type { HelperStep } from "../change";
import type { DemoCard, DemoNativeCard } from "./cards";
import type { CauseBy, CrashCausesRaw } from "../crashCauses";
import type { Inventory } from "../telemetry";
import { DEMO_GPU_DEVICE } from "./drivers";
import { demoBlueScreenTimes, demoDumpFile } from "./logs";

const DAY = 864e5, HOUR = 3_600_000;

/** When the demo last scanned, by machine, after a Scan now here. */
export interface DemoScans { quick?: number; full?: number }

export function demoCheckup(inv: Inventory, scans: DemoScans, now: number): CheckupRaw {
  if (inv.machine.kind === "tower") {
    return {
      defender: { realTime: true, mode: "Normal", quickScanAt: scans.quick ?? now - 3 * DAY - 5 * HOUR, fullScanAt: scans.full ?? now - 41 * DAY, signatureUpdatedAt: now - 7 * HOUR },
      threats: [
        { name: "PUA:Win32/Softcnapp", severity: 1, status: 3, at: now - 19 * DAY - 2 * HOUR, changedAt: now - 19 * DAY - 2 * HOUR, where: "C:\\Users\\Alex\\Downloads\\FreeVideoConverter_setup.exe", active: false },
        { name: "Trojan:Win32/Wacatac.B!ml", severity: 5, status: 4, at: now - 63 * DAY, changedAt: now - 63 * DAY + 40_000, where: "C:\\Users\\Alex\\Downloads\\aimtrainer_crack.zip", active: false },
      ],
      autoruns: [
        { kind: "task", name: "UpdaterSvc", path: "C:\\Users\\Alex\\AppData\\Local\\Temp\\upd\\updsvc.exe", scope: "you" },
        { kind: "service", name: "Steam Client Service", path: "C:\\Program Files (x86)\\Common Files\\Steam\\steamservice.exe", signer: "Valve Corp.", scope: "pc" },
        { kind: "service", name: "NVIDIA Display Container LS", path: "C:\\Windows\\System32\\DriverStore\\FileRepository\\nv_dispi.inf_amd64_8b4c1d7e\\Display.NvContainer\\NVDisplay.Container.exe", signer: "NVIDIA Corporation", scope: "pc" },
        { kind: "service", name: "Corsair Service", path: "C:\\Program Files\\Corsair\\Corsair iCUE5 Software\\Corsair.Service.exe", signer: "Corsair Memory, Inc.", scope: "pc" },
        { kind: "run", name: "Discord", path: "C:\\Users\\Alex\\AppData\\Local\\Discord\\Update.exe", signer: "Discord Inc.", scope: "you" },
        { kind: "run", name: "Steam", path: "C:\\Program Files (x86)\\Steam\\steam.exe", signer: "Valve Corp.", scope: "you" },
        { kind: "run", name: "Logitech G HUB", path: "C:\\Program Files\\LGHUB\\lghub.exe", signer: "Logitech Inc", scope: "you" },
        { kind: "startup", name: "Spotify", path: "C:\\Users\\Alex\\AppData\\Roaming\\Spotify\\Spotify.exe", signer: "Spotify AB", scope: "you" },
        { kind: "task", name: "MicrosoftEdgeUpdateTaskMachineCore", path: "C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe", signer: "Microsoft Corporation", scope: "pc" },
        { kind: "run", name: "OneDrive", path: "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe", signer: "Microsoft Corporation", scope: "you" },
        { kind: "run", name: "SecurityHealth", path: "C:\\Windows\\System32\\SecurityHealthSystray.exe", signer: "Microsoft Windows", scope: "pc" },
      ],
      hosts: [
        "# Copyright (c) 1993-2009 Microsoft Corp.",
        "#",
        "# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.",
        "#",
        "#\t127.0.0.1       localhost",
        "#\t::1             localhost",
        "0.0.0.0 ads.doubleclick-tracker.net",
        "0.0.0.0 telemetry.adnetwork-example.com",
        "",
      ].join("\r\n"),
      extensions: [
        { browser: "Chrome", id: "cjpalhdlnbpafiamejdnhcphjbkeiagm", name: "uBlock Origin", version: "1.61.2", permissions: ["storage", "tabs", "webRequest", "webNavigation", "<all_urls>"], store: true },
        { browser: "Chrome", id: "nngceckbapebfimnlniiiahkandclblb", name: "Bitwarden Password Manager", version: "2026.11.0", permissions: ["tabs", "storage", "clipboardRead", "<all_urls>"], store: true },
        { browser: "Chrome", id: "mhjfbmdgcfjbbpaeojofohoefgiehjai", name: "Coupon Finder Pro", version: "3.2.0", permissions: ["tabs", "cookies", "proxy", "<all_urls>"], store: false },
        { browser: "Edge", id: "odfafepnkmbhccpbejgmiehpchacaeak", name: "uBlock Origin", version: "1.61.2", permissions: ["storage", "webRequest", "<all_urls>"], store: true },
      ],
      privacy: [
        { what: "microphone", app: "C:#Users#Alex#AppData#Local#Discord#app-1.0.9171#Discord.exe", packaged: false, lastUsedAt: now - 2 * HOUR },
        { what: "camera", app: "Microsoft.WindowsCamera_8wekyb3d8bbwe", packaged: true, lastUsedAt: now - 6 * DAY },
        { what: "microphone", app: "C:#Program Files#OBS Studio#bin#64bit#obs64.exe", packaged: false, lastUsedAt: now - 4 * DAY },
        { what: "camera", app: "C:#Program Files#OBS Studio#bin#64bit#obs64.exe", packaged: false, lastUsedAt: now - 4 * DAY },
      ],
    };
  }
  return {
    defender: { realTime: true, mode: "Normal", quickScanAt: scans.quick ?? now - 1 * DAY - 3 * HOUR, fullScanAt: scans.full, signatureUpdatedAt: now - 5 * HOUR },
    threats: [],
    autoruns: [
      { kind: "run", name: "OneDrive", path: "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe", signer: "Microsoft Corporation", scope: "you" },
      { kind: "service", name: "ASUS Optimization", path: "C:\\Windows\\System32\\DriverStore\\FileRepository\\asussci2.inf_amd64_5e1f\\ASUSOptimization.exe", signer: "ASUSTeK COMPUTER INC.", scope: "pc" },
      { kind: "run", name: "Teams", path: "C:\\Users\\Sam\\AppData\\Local\\Microsoft\\WindowsApps\\ms-teams.exe", signer: "Microsoft Corporation", scope: "you" },
    ],
    hosts: "# Copyright (c) 1993-2009 Microsoft Corp.\r\n#\r\n# localhost name resolution is handled within DNS itself.\r\n#\t127.0.0.1       localhost\r\n#\t::1             localhost\r\n",
    extensions: [{ browser: "Edge", id: "ghbmnnjooekpmoecnnnilnnbdlolhkhi", name: "Google Docs Offline", version: "1.86.1", permissions: ["storage", "unlimitedStorage"], store: true }],
    privacy: [
      { what: "camera", app: "MSTeams_8wekyb3d8bbwe", packaged: true, lastUsedAt: now - 1 * DAY - 2 * HOUR },
      { what: "microphone", app: "MSTeams_8wekyb3d8bbwe", packaged: true, lastUsedAt: now - 1 * DAY - 2 * HOUR },
    ],
  };
}

/** The card that turns off a scheduled task the check-up flagged, or null for any other command. */
export function demoTaskCard(step: HelperStep, raw: CheckupRaw): DemoCard | null {
  if (step.kind !== "command") return null;
  const task = step.cmd.touches.find((t) => t.kind === "task"), a = raw.autoruns?.find((x) => x.kind === "task" && task?.kind === "task" && task.name === `\\${x.name}`);
  if (!a) return null;
  const read = (state: string) => `TaskPath : \\\nTaskName : ${a.name}\nState    : ${state}`;
  return { key: `devices:task:${a.name}`, ask: "", asks: /(?!)/, says: "", title: `Turned off ${a.name}`, cmd: step.cmd, read: read("Ready"), values: [["Ready", "Disabled"]], after: read("Disabled") };
}

/** Atlas's two small dumps, both pointing at NVIDIA's driver; the other demo PCs have none and keep an automatic dump. */
export function demoCrashes(inv: Inventory, now: number): CrashCausesRaw {
  if (inv.machine.kind !== "tower") return { dumps: [], dumpSetting: 7 };
  const [latest, earlier] = demoBlueScreenTimes(now);
  const nvidia = (by: CauseBy) => ({
    file: "nvlddmkm.sys", by, service: "nvlddmkm",
    path: "C:\\Windows\\System32\\DriverStore\\FileRepository\\nv_dispi.inf_amd64_8b4c1d7e\\nvlddmkm.sys",
    maker: "NVIDIA Corporation", version: "32.0.15.6590", description: "NVIDIA Windows Kernel Mode Driver, Version 565.90", signer: "Microsoft Windows Hardware Compatibility Publisher",
    devices: [DEMO_GPU_DEVICE],
  });
  return {
    dumpSetting: 7,
    dumps: [
      { file: demoDumpFile(latest, 10921), at: latest, stopCode: "0x0000003B", cause: nvidia("address") },
      { file: demoDumpFile(earlier, 11234), at: earlier, stopCode: "0x000000D1", cause: nvidia("value") },
    ],
  };
}

/** A local time as the helper writes it in a scan line: "2026-12-18 10:20". */
const stamp = (ms: number) => {
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Scan now's card, made from what the demo PC reads now: the scan finds nothing new. */
export function demoScanCard(op: DefenderScanOp, raw: CheckupRaw, now: number): DemoNativeCard {
  const at = op.scan === "quick" ? raw.defender?.quickScanAt : raw.defender?.fullScanAt;
  const found = raw.threats?.length ?? 0;
  const label = op.scan === "quick" ? "Last quick scan" : "Last full scan";
  return {
    key: `defenderScan:${op.scan}:${now}`, ask: "", asks: /(?!)/, says: "", title: SCAN_WORDS[op.scan].title, op,
    read: `${label} ${at ? stamp(at) : "never"}; ${found} ${found === 1 ? "threat" : "threats"} found`, values: [],
    after: `${op.scan === "quick" ? "Last quick scan" : "Full scan started"} ${stamp(now)}; ${found} ${found === 1 ? "threat" : "threats"} found`,
    output: op.scan === "quick" ? "Defender's quick scan found no threats." : "Defender is scanning every file in the background.",
  };
}
