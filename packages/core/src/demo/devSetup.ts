// The demo PCs' apps with updates, WSL, Windows features, PATH and folder permissions, as the helper would read them,
// with the changes made here in the demo played over them, and the cards for each change made from what they read now.
//
// Atlas is a gaming and coding desktop: 14 apps with updates (one a remote-control tool Rig never updates, and Spotify,
// which is open, so its update fails), WSL with Ubuntu, and D:\Photos copied from an old PC that its owner can't open.
// Pebble is a laptop with a few app updates and nothing set up for development yet.

import type { HelperStep } from "../change";
import type { Change } from "../client";
import { appLines, type AppUpdate, type AppUpdatesRead } from "../appUpdates";
import { FEATURES, FEATURE_STATE_WORDS, RESTART_COMMAND, type DevSetupRead, type FeatureId, type FeatureState, type PathEntry } from "../devSetup";
import type { Inventory } from "../telemetry";
import type { DemoCard, DemoNativeCard } from "./cards";
import { DEMO_PROFILE } from "./storage";

const P = DEMO_PROFILE;

const ATLAS_APPS: AppUpdate[] = [
  { id: "Discord.Discord", name: "Discord", version: "1.0.9170", available: "1.0.9175", source: "winget" },
  { id: "Google.Chrome", name: "Google Chrome", version: "131.0.6778.86", available: "131.0.6778.205", source: "winget" },
  { id: "Microsoft.VisualStudioCode", name: "Microsoft Visual Studio Code", version: "1.95.3", available: "1.96.2", source: "winget" },
  { id: "Git.Git", name: "Git", version: "2.47.0", available: "2.47.1", source: "winget" },
  { id: "OpenJS.NodeJS.LTS", name: "Node.js LTS", version: "20.18.0", available: "22.12.0", source: "winget" },
  { id: "Python.Python.3.12", name: "Python 3.12", version: "3.12.7", available: "3.12.8", source: "winget" },
  { id: "Docker.DockerDesktop", name: "Docker Desktop", version: "4.35.1", available: "4.37.1", source: "winget" },
  { id: "OBSProject.OBSStudio", name: "OBS Studio", version: "30.2.3", available: "31.0.0", source: "winget" },
  { id: "Spotify.Spotify", name: "Spotify", version: "1.2.50.335", available: "1.2.52.442", source: "winget" },
  { id: "Microsoft.PowerToys", name: "PowerToys", version: "0.86.0", available: "0.87.1", source: "winget" },
  { id: "7zip.7zip", name: "7-Zip", version: "24.08", available: "24.09", source: "winget" },
  { id: "Notepad++.Notepad++", name: "Notepad++", version: "8.7.1", available: "8.7.4", source: "winget" },
  { id: "9N0DX20HK701", name: "Windows Terminal", version: "1.21.2911.0", available: "1.21.3231.0", source: "msstore" },
  { id: "AnyDesk.AnyDesk", name: "AnyDesk", version: "8.1.0", available: "9.0.1", source: "winget" },
];
const PEBBLE_APPS: AppUpdate[] = [
  { id: "Zoom.Zoom", name: "Zoom Workplace", version: "6.2.11", available: "6.3.0", source: "winget" },
  { id: "Google.Chrome", name: "Google Chrome", version: "131.0.6778.86", available: "131.0.6778.205", source: "winget" },
  { id: "Adobe.Acrobat.Reader.64-bit", name: "Adobe Acrobat Reader", version: "24.004.20220", available: "24.005.20307", source: "winget" },
  { id: "VideoLAN.VLC", name: "VLC media player", version: "3.0.20", available: "3.0.21", source: "winget" },
];

/** The app whose update fails in the demo, and what the helper says about it. */
const OPEN_APP = "Spotify.Spotify";
const OPEN_WORDS = "failed: Spotify is open, so its installer couldn't replace it (0x8A150101). Close it and update it again.";

const atlas = (inv: Inventory) => inv.machine.id === "demo-atlas" || inv.machine.kind !== "laptop";

/** The steps applied here and not undone, oldest first, with what the helper read after each. */
function applied(changes: readonly Change[] = []): { step: HelperStep; after: string }[] {
  const out: { step: HelperStep; after: string }[] = [];
  for (const c of [...changes].reverse()) {
    if (c.status !== "applied") continue;
    for (const a of c.applied) if (a.step.kind === "native" || a.step.kind === "command") out.push({ step: a.step, after: "verify" in a && a.verify ? a.verify.after : "" });
  }
  return out;
}

/** The demo's restart: Rig's own restart command. Once it's applied, what waited for a restart is done. */
export const isDemoRestart = (step: HelperStep) => step.kind === "command" && step.cmd.run === RESTART_COMMAND.run && step.cmd.read === RESTART_COMMAND.read;

/** The demo PC's apps with updates, with the updates made here taken off. */
export function demoAppUpdates(inv: Inventory, now: number, changes?: readonly Change[]): AppUpdatesRead {
  let apps = structuredClone(atlas(inv) ? ATLAS_APPS : PEBBLE_APPS);
  for (const { step, after } of applied(changes)) {
    if (step.kind !== "native" || step.op.name !== "appUpdate") continue;
    const now2 = appLines(after);
    apps = apps.flatMap((a) => {
      const v = now2.get(a.id.toLowerCase());
      return v && v !== a.version ? (v === a.available ? [] : [{ ...a, version: v }]) : [a];
    });
  }
  return { at: now, apps, ...(atlas(inv) ? { skipped: ["Battle.net"] } : {}) };
}

const ONLINE = [
  ["Ubuntu", "Ubuntu"], ["Ubuntu-24.04", "Ubuntu 24.04 LTS"], ["Ubuntu-22.04", "Ubuntu 22.04 LTS"], ["Debian", "Debian GNU/Linux"], ["kali-linux", "Kali Linux Rolling"],
  ["FedoraLinux-42", "Fedora Linux 42"], ["archlinux", "Arch Linux"], ["openSUSE-Tumbleweed", "openSUSE Tumbleweed"], ["OracleLinux_9_1", "Oracle Linux 9.1"],
].map(([name, friendly]) => ({ name, friendly }));

/** Folders that are there on the demo PCs, for the PATH's exists and for a folder to add. */
const THERE = new Set([`${P}\\AppData\\Local\\Microsoft\\WindowsApps`, `${P}\\.dotnet\\tools`, `${P}\\AppData\\Local\\Programs\\Microsoft VS Code\\bin`, `${P}\\AppData\\Roaming\\npm`,
  `${P}\\AppData\\Local\\Programs\\Python\\Python312\\Scripts`, `${P}\\AppData\\Local\\Programs\\Python\\Python312`, "C:\\Tools\\ffmpeg\\bin", "C:\\Tools\\platform-tools", `${P}\\go\\bin`, `${P}\\.cargo\\bin`].map((f) => f.toLowerCase()));
export const demoFolderThere = (folder: string) => THERE.has(folder.trim().replace(/\\+$/, "").toLowerCase());

const entry = (folder: string, exists = true): PathEntry => ({ folder, exists });
const MACHINE: PathEntry[] = ["C:\\WINDOWS\\system32", "C:\\WINDOWS", "C:\\WINDOWS\\System32\\Wbem", "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\", "C:\\WINDOWS\\System32\\OpenSSH\\"].map((f) => entry(f));

/** The demo PC's WSL, features and PATH, with the changes made here played over them. */
export function demoDevSetup(inv: Inventory, now: number, changes?: readonly Change[]): DevSetupRead {
  const big = atlas(inv);
  const read: DevSetupRead = {
    at: now,
    virtualization: true,
    wsl: big
      ? { installed: true, version: "2.3.26.0", distros: [{ name: "Ubuntu-24.04", state: "Stopped", version: 2, default: true }, { name: "docker-desktop", state: "Running", version: 2 }], online: ONLINE }
      : { installed: false, distros: [], online: [] },
    features: (Object.keys(FEATURES) as FeatureId[]).map((id) => ({ id, state: (big && (id === "wsl" || id === "vmp") ? "on" : !big && (id === "hyperv" || id === "sandbox") ? "absent" : "off") as FeatureState })),
    path: {
      user: big
        ? [entry(`${P}\\AppData\\Local\\Microsoft\\WindowsApps`), entry("%USERPROFILE%\\.dotnet\\tools"), entry(`${P}\\AppData\\Local\\Programs\\Microsoft VS Code\\bin`), entry(`${P}\\AppData\\Roaming\\npm`), entry(`${P}\\AppData\\Local\\Programs\\Python\\Python312\\Scripts\\`), entry("C:\\Tools\\old-sdk\\bin", false)]
        : [entry(`${P}\\AppData\\Local\\Microsoft\\WindowsApps`)],
      machine: big ? [...MACHINE, entry("C:\\Program Files\\Git\\cmd"), entry("C:\\Program Files\\nodejs\\"), entry("C:\\Program Files\\Docker\\Docker\\resources\\bin")] : MACHINE,
    },
  };
  for (const { step } of applied(changes)) {
    if (isDemoRestart(step)) {
      for (const f of read.features!) f.state = f.state === "onAfterRestart" ? "on" : f.state === "offAfterRestart" ? "off" : f.state;
      continue;
    }
    if (step.kind !== "native") continue;
    const op = step.op;
    if (op.name === "windowsFeature") {
      const f = read.features!.find((x) => x.id === op.feature);
      if (f && f.state !== "absent") f.state = op.on ? "onAfterRestart" : "offAfterRestart";
    } else if (op.name === "userPath") {
      read.path!.user.push(entry(op.folder, demoFolderThere(op.folder)));
    } else if (op.name === "wsl" && read.wsl) {
      const w = read.wsl;
      if (op.action === "install" && !w.distros.some((d) => d.name === op.distro)) w.distros.push({ name: op.distro!, state: "Stopped", version: 2, ...(w.distros.length === 0 ? { default: true } : {}) });
      if (op.action === "unregister") w.distros = w.distros.filter((d) => d.name !== op.distro);
      if (op.action === "setDefault") w.distros = w.distros.map((d) => ({ ...d, default: d.name === op.distro }));
      if (op.action === "shutdown") w.distros = w.distros.map((d) => ({ ...d, state: "Stopped" }));
      if (op.action === "update") w.version = "2.3.26.0";
    }
  }
  return read;
}

// ----- Folder permissions in the demo -----

const OLD_SID = "S-1-5-21-3623811015-3361044348-30300820-1001";
/** Folders whose permissions the demo knows: D:\Photos came from an old PC. Any other folder reads as yours. */
function folderNow(inv: Inventory, path: string, changes?: readonly Change[]): string | null {
  const low = path.toLowerCase();
  const fixed = applied(changes).some(({ step }) => step.kind === "native" && step.op.name === "folderAccess" && step.op.path.toLowerCase() === low);
  if (atlas(inv) && (low === "d:\\photos" || low.startsWith("d:\\photos\\") || low === "d:\\old pc\\documents")) {
    return `Owner: ${OLD_SID} (an account from another Windows) | You: ${fixed ? "full" : "none"} | Entries: ${fixed ? 4 : 3}`;
  }
  if (!/^[a-z]:\\/.test(low) || (low.startsWith("d:") && !atlas(inv))) return null;
  return `Owner: ${inv.machine.id === "demo-atlas" ? "ATLAS" : "PEBBLE"}\\Alex | You: full | Entries: 4`;
}

let made = 0;

/** The card for one of these ops from what the demo PC reads now, or why the helper would refuse it at preview. */
export function demoDevCard(inv: Inventory, changes: readonly Change[], step: HelperStep, now = Date.now()): DemoNativeCard | DemoCard | string | null {
  if (isDemoRestart(step) && step.kind === "command") {
    const pending = demoDevSetup(inv, now, changes).features?.some((f) => f.state === "onAfterRestart" || f.state === "offAfterRestart");
    return { ask: "", asks: /(?!)/, says: "", key: `devices:restart${++made}` as `devices:${string}`, title: "Restart this PC", cmd: step.cmd, read: "Started 3 days ago", values: [], after: pending ? "Restarted just now" : "Started 3 days ago", output: "Windows restarted the demo PC." };
  }
  if (step.kind !== "native") return null;
  const base = { ask: "", asks: /(?!)/, says: "", key: `apps:${++made}` as const, values: [] as [string | null, string | null][] };
  const op = step.op;
  switch (op.name) {
    case "appUpdate": {
      const list = demoAppUpdates(inv, now, changes).apps;
      const versions = new Map(list.map((a) => [a.id.toLowerCase(), a.version]));
      const read = op.apps.map((a) => `${a.id}: ${versions.get(a.id.toLowerCase()) ?? a.from}`).join("\n");
      const moved = op.apps.find((a) => (versions.get(a.id.toLowerCase()) ?? a.from) !== a.from);
      if (moved) return `${moved.id} isn't at version ${moved.from} now, so Rig didn't put it on the card. Check again.`;
      const after = op.apps.map((a) => `${a.id}: ${a.id === OPEN_APP ? a.from : a.to}`).join("\n");
      const output = op.apps.map((a) => `${a.id}: ${a.id === OPEN_APP ? OPEN_WORDS : "updated"}`).join("\n");
      return { ...base, title: `Update ${op.apps.length} apps`, op, read, after, output };
    }
    case "wsl": {
      const w = demoDevSetup(inv, now, changes).wsl!;
      const has = (d?: string) => w.distros.some((x) => x.name === d);
      switch (op.action) {
        case "install":
          if (!w.installed) return "WSL isn't installed yet. Turn on Windows Subsystem for Linux and Virtual Machine Platform, restart, then add a Linux.";
          if (!w.online.some((o) => o.name === op.distro)) return `${op.distro} isn't on Microsoft's list of Linux distributions for WSL.`;
          if (has(op.distro)) return `${op.distro} is already installed.`;
          return { ...base, title: `Install ${op.distro}`, op, read: `${op.distro}: not installed`, after: `${op.distro}: installed`, output: `${op.distro}: installed. Open it from Start once to pick your Linux user name.` };
        case "unregister":
          if (!has(op.distro)) return `${op.distro} isn't installed.`;
          return { ...base, title: `Remove ${op.distro}`, op, read: `${op.distro}: installed`, after: `${op.distro}: removed` };
        case "setDefault": {
          if (!has(op.distro)) return `${op.distro} isn't installed.`;
          const def = w.distros.find((d) => d.default)?.name ?? "None";
          if (def === op.distro) return `${op.distro} is already the default.`;
          return { ...base, title: `Make ${op.distro} the default`, op, read: `Default: ${def}`, after: `Default: ${op.distro}` };
        }
        case "shutdown": {
          const running = w.distros.filter((d) => d.state === "Running").map((d) => d.name).join(", ");
          return { ...base, title: "Shut down WSL", op, read: `Running: ${running || "nothing"}`, after: "Running: nothing" };
        }
        case "update":
          if (!w.installed) return "WSL isn't installed yet.";
          return { ...base, title: "Update WSL", op, read: `WSL ${w.version ?? "1"}`, after: `WSL ${w.version ?? "2.3.26.0"}`, output: "WSL is already the newest version." };
      }
      return null;
    }
    case "windowsFeature": {
      const f = demoDevSetup(inv, now, changes).features!.find((x) => x.id === op.feature)!;
      const name = FEATURES[op.feature].name;
      if (f.state === "absent") return `${name} isn't part of this edition of Windows (Home). It needs Windows Pro.`;
      if ((op.on && (f.state === "on" || f.state === "onAfterRestart")) || (!op.on && (f.state === "off" || f.state === "offAfterRestart"))) return `${name} is already ${op.on ? "on" : "off"}.`;
      return { ...base, title: `Turn ${op.on ? "on" : "off"} ${name}`, op, read: `${name}: ${FEATURE_STATE_WORDS[f.state].toLowerCase()}`, after: `${name}: ${op.on ? "on" : "off"} after a restart` };
    }
    case "userPath": {
      const p = demoDevSetup(inv, now, changes).path!;
      if (!demoFolderThere(op.folder)) return `${op.folder} isn't there, so Rig didn't add it.`;
      const norm = (s: string) => s.trim().replace(/\\+$/, "").toLowerCase();
      if ([...p.user, ...p.machine].some((e) => norm(e.folder) === norm(op.folder))) return `${op.folder} is already in your PATH.`;
      const read = p.user.map((e) => e.folder).join("\n");
      return { ...base, title: `Add ${op.folder} to your PATH`, op, read, after: `${read}\n${op.folder}` };
    }
    case "folderAccess": {
      const line = folderNow(inv, op.path, changes);
      if (!line) return `Rig can't find ${op.path} on this PC.`;
      if (/You: full/.test(line)) return `Your account already has Full control of ${op.path}, so there's nothing to change.`;
      return { ...base, title: `Give your account access to ${op.path}`, op, read: line, after: line.replace(/You: \w+/, "You: full").replace(/Entries: \d+/, "Entries: 4") };
    }
    default:
      return null;
  }
}

// Kept so a test can name it.
export const DEMO_OPEN_APP = OPEN_APP;
