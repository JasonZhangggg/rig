// What the demo PC answers beside its list of apps (appMore.ts): one process looked at closely, Windows' services, what
// starts with Windows and what each cost, who is signed in and what each app used over the past weeks. The changes made in
// the demo show here too: a service stopped reads Stopped until it's undone.

import type { AppLook, AppsUsedRead, AppUsed, PCService, PcUser, ServiceStarts, StartupEntry } from "../appMore";
import type { Command } from "../change";
import type { Change } from "../client";
import type { RunningRead } from "../running";
import type { SystemFacts } from "../telemetry";
import type { AnyDemoCard } from "./cards";

/** The one account signed in, by no one's name. */
export const DEMO_USER = "Demo";

interface Program { publisher: string; path: string; version: string; args?: string }
const PF = "C:\\Program Files", PF86 = "C:\\Program Files (x86)", S32 = "C:\\Windows\\System32", LOCAL = `C:\\Users\\${DEMO_USER}\\AppData\\Local`, ROAM = `C:\\Users\\${DEMO_USER}\\AppData\\Roaming`;
const MS = "Microsoft Corporation", WIN = "Microsoft Windows";
export const PROGRAMS: Record<string, Program> = {
  "handbrake.exe": { publisher: "HandBrake Team", path: `${PF}\\HandBrake\\HandBrake.exe`, version: "1.9.2" },
  "excel.exe": { publisher: MS, path: `${PF}\\Microsoft Office\\root\\Office16\\EXCEL.EXE`, version: "16.0.18227.20162", args: `"D:\\Documents\\Budget 2027.xlsx"` },
  "chrome.exe": { publisher: "Google LLC", path: `${PF}\\Google\\Chrome\\Application\\chrome.exe`, version: "143.0.7499.110" },
  "discord.exe": { publisher: "Discord Inc.", path: `${LOCAL}\\Discord\\app-1.0.9184\\Discord.exe`, version: "1.0.9184" },
  "spotify.exe": { publisher: "Spotify AB", path: `${ROAM}\\Spotify\\Spotify.exe`, version: "1.2.78.418" },
  "steam.exe": { publisher: "Valve Corp.", path: `${PF86}\\Steam\\steam.exe`, version: "10.12.45.71", args: "-silent" },
  "steamwebhelper.exe": { publisher: "Valve Corp.", path: `${PF86}\\Steam\\bin\\cef\\cef.win7x64\\steamwebhelper.exe`, version: "10.12.45.71" },
  "explorer.exe": { publisher: WIN, path: "C:\\Windows\\explorer.exe", version: "10.0.26100.2314" },
  "rig.exe": { publisher: "Rig", path: `${PF}\\Rig\\Rig.exe`, version: "1.0.0" }, "righelper.exe": { publisher: "Rig", path: `${PF}\\Rig\\RigHelper.exe`, version: "1.0.0" },
  "msmpeng.exe": { publisher: WIN, path: "C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.24090.11-0\\MsMpEng.exe", version: "4.18.24090.11" },
  "dwm.exe": { publisher: WIN, path: `${S32}\\dwm.exe`, version: "10.0.26100.2314" }, "csrss.exe": { publisher: WIN, path: `${S32}\\csrss.exe`, version: "10.0.26100.1" },
  "svchost.exe": { publisher: WIN, path: `${S32}\\svchost.exe`, version: "10.0.26100.2314" },
  "onedrive.exe": { publisher: MS, path: `${LOCAL}\\Microsoft\\OneDrive\\OneDrive.exe`, version: "24.216.1027.3", args: "/background" },
  "searchindexer.exe": { publisher: WIN, path: `${S32}\\SearchIndexer.exe`, version: "7.0.26100.2314", args: "/Embedding" },
  "nvdisplay.container.exe": { publisher: "NVIDIA Corporation", path: `${S32}\\DriverStore\\FileRepository\\nv_dispi.inf_amd64_8b4c1d7e\\Display.NvContainer\\NVDisplay.Container.exe`, version: "1.42.3555.2280", args: "-s NVDisplay.ContainerLocalSystem" },
};
export const programOf = (exe: string): Program | undefined => PROGRAMS[exe.toLowerCase()];

// ----- Services -----

type S = [name: string, title: string, what: string, start: ServiceStarts, pid?: number, group?: string, more?: Partial<PCService>];
const A: ServiceStarts = "Automatic", D: ServiceStarts = "Automatic, delayed", M: ServiceStarts = "When needed", OFF: ServiceStarts = "Off";
const LS = "LocalSystem", LO = "NT AUTHORITY\\LocalService", NE = "NT AUTHORITY\\NetworkService";
const fixed = { stops: undefined };
const SERVICES: S[] = [
  ["Appinfo", "Application Information", "Lets apps ask to run as administrator.", M, 1012, "netsvcs"],
  ["Audiosrv", "Windows Audio", "Manages sound for Windows apps. If it stops, sound devices and effects won't work.", A, 1376, "LocalServiceNetworkRestricted", { account: LO }],
  ["AudioEndpointBuilder", "Windows Audio Endpoint Builder", "Manages sound devices for the Windows Audio service.", A, 1140, "LocalSystemNetworkRestricted"],
  ["BFE", "Base Filtering Engine", "Manages firewall and IPsec rules.", A, 1520, "LocalServiceNoNetworkFirewall", { account: LO }],
  ["BITS", "Background Intelligent Transfer Service", "Downloads files in the background with idle network bandwidth.", M, undefined, "netsvcs"],
  ["bthserv", "Bluetooth Support Service", "Finds and links Bluetooth devices.", M, undefined, "LocalService", { account: LO }],
  ["CryptSvc", "Cryptographic Services", "Checks the signatures of Windows files and new programs.", A, 1688, "NetworkService", { account: NE }],
  ["DcomLaunch", "DCOM Server Process Launcher", "Starts the parts of Windows that other programs ask for.", A, 904, "DcomLaunch", fixed],
  ["Dhcp", "DHCP Client", "Gets this PC its address on the network.", A, 1376, "LocalServiceNetworkRestricted", { account: LO }],
  ["DiagTrack", "Connected User Experiences and Telemetry", "Sends diagnostic data to Microsoft, as chosen in Privacy settings.", A, 1804, "utcsvc"],
  ["Dnscache", "DNS Client", "Remembers the addresses of sites.", A, 1688, "NetworkService", { account: NE, ...fixed }],
  ["DoSvc", "Delivery Optimization", "Downloads updates from Microsoft and from other PCs.", D, undefined, "NetworkService", { account: NE }],
  ["EventLog", "Windows Event Log", "Keeps the logs of what happened on this PC.", A, 1376, "LocalServiceNetworkRestricted", { account: LO }],
  ["FontCache", "Windows Font Cache Service", "Keeps fonts ready so text shows sooner.", A, 1520, "LocalService", { account: LO }],
  ["gpsvc", "Group Policy Client", "Applies the settings an administrator set.", A, 1012, "GPSvcGroup", fixed],
  ["hidserv", "Human Interface Device Service", "Makes the extra buttons on keyboards and remotes work.", M, 1140, "LocalSystemNetworkRestricted"],
  ["iphlpsvc", "IP Helper", "Connects over IPv6 through older networks.", A, 1012, "NetSvcs"],
  ["LanmanServer", "Server", "Shares files and printers from this PC.", A, 1012, "netsvcs"],
  ["LanmanWorkstation", "Workstation", "Opens files shared by other PCs.", A, 1688, "NetworkService", { account: NE }],
  ["LSM", "Local Session Manager", "Manages who is signed in.", A, 904, "DcomLaunch", fixed],
  ["mpssvc", "Windows Defender Firewall", "Keeps other computers from reaching this PC without your say.", A, 1520, "LocalServiceNoNetworkFirewall", { account: LO, ...fixed }],
  ["MapsBroker", "Downloaded Maps Manager", "Keeps downloaded maps up to date.", OFF, undefined, "NetworkService", { account: NE }],
  ["NlaSvc", "Network Location Awareness", "Tells apps which network this PC is on.", A, 1688, "NetworkService", { account: NE }],
  ["PlugPlay", "Plug and Play", "Finds hardware as it's plugged in.", M, 904, "DcomLaunch", fixed],
  ["Power", "Power", "Applies the power plan.", A, 904, "DcomLaunch", fixed],
  ["RemoteRegistry", "Remote Registry", "Lets other computers change this PC's registry.", OFF, undefined, "localService", { account: LO }],
  ["RpcSs", "Remote Procedure Call (RPC)", "Carries messages between the parts of Windows.", A, 904, "rpcss", { account: NE, ...fixed }],
  ["Schedule", "Task Scheduler", "Runs tasks at the times they're set for.", A, 1012, "netsvcs", fixed],
  ["seclogon", "Secondary Logon", "Starts programs as another account.", M, undefined, "netsvcs"],
  ["SecurityHealthService", "Windows Security Service", "Shows how protected this PC is.", M, undefined, undefined, { path: `${S32}\\SecurityHealthService.exe`, ...fixed }],
  ["Spooler", "Print Spooler", "Holds print jobs and sends them to the printer. If it stops, nothing prints.", A, 1140, "LocalSystemNetworkRestricted"],
  ["SysMain", "SysMain", "Loads the apps you use most before you open them.", A, 1140, "LocalSystemNetworkRestricted"],
  ["Themes", "Themes", "Draws Windows' themes.", A, 1012, "netsvcs"],
  ["TrkWks", "Distributed Link Tracking Client", "Keeps shortcuts working after a file moves.", A, 1140, "LocalSystemNetworkRestricted"],
  ["VSS", "Volume Shadow Copy", "Makes the copies backups and restore points are read from.", M, undefined, undefined, { path: `${S32}\\vssvc.exe` }],
  ["W32Time", "Windows Time", "Keeps this PC's clock right.", M, undefined, "LocalService", { account: LO }],
  ["WinDefend", "Microsoft Defender Antivirus Service", "Protects this PC from viruses and spyware.", A, 3120, undefined, { path: PROGRAMS["msmpeng.exe"].path, ...fixed }],
  ["WlanSvc", "WLAN AutoConfig", "Finds and connects to Wi-Fi networks.", A, undefined, "LocalSystemNetworkRestricted"],
  ["WSearch", "Windows Search", "Keeps the list Start and File Explorer search in.", D, 5040, undefined, { path: PROGRAMS["searchindexer.exe"].path }],
  ["wuauserv", "Windows Update", "Finds, downloads and installs updates.", M, undefined, "netsvcs"],
  ["NVDisplay.ContainerLocalSystem", "NVIDIA Display Container LS", "Runs NVIDIA's display services.", A, 2196, undefined, { windows: undefined, path: PROGRAMS["nvdisplay.container.exe"].path }],
  ["Steam Client Service", "Steam Client Service", "Installs and updates games and their parts for Steam.", M, undefined, undefined, { windows: undefined, path: `${PF86}\\Common Files\\Steam\\steamservice.exe` }],
  ["RigRecorder", "Rig background recorder", "Keeps temperatures and events while Rig is closed.", A, 6655, undefined, { windows: undefined, path: `${PF}\\Rig\\Recorder\\RigRecorder.exe` }],
];

const SERVICE_RUN = /^(Start|Stop|Restart)-Service -Name '((?:[^']|'')+)'$/, SERVICE_SET = /^Set-Service -Name '([^']+)' -StartupType (Automatic|Manual|Disabled)$/, SERVICE_LATE = /^sc\.exe config '([^']+)' start= delayed-auto$/;
/** Which service a command changes, and how, when it's one of Rig's own. */
function serviceChange(cmd: Command): { name: string; running?: boolean; start?: ServiceStarts } | null {
  const run = SERVICE_RUN.exec(cmd.run), set = SERVICE_SET.exec(cmd.run), late = SERVICE_LATE.exec(cmd.run);
  return run ? { name: run[2].replaceAll("''", "'"), running: run[1] !== "Stop" } : set ? { name: set[1], start: set[2] === "Automatic" ? A : set[2] === "Manual" ? M : OFF } : late ? { name: late[1], start: D } : null;
}
const changed = (s: PCService, by: { running?: boolean; start?: ServiceStarts }): PCService => {
  if (by.start) return { ...s, start: by.start };
  if (by.running === undefined || by.running === (s.state === "Running")) return s;
  const { pid: _pid, stops: _stops, ...rest } = s;
  return by.running ? { ...rest, state: "Running", pid: 9000 + s.name.length * 4, stops: true } : { ...rest, state: "Stopped" };
};

export function demoServices(changes: readonly Change[] = []): PCService[] {
  let list = SERVICES.map(([name, title, what, start, pid, group, more]): PCService => ({ name, title, what, state: pid ? "Running" : "Stopped", start, ...(pid ? { pid, stops: true } : {}), ...(group ? { group } : {}), account: LS, windows: true, path: `${S32}\\svchost.exe`, ...more }));
  for (const c of [...changes].reverse()) if (c.status === "applied") for (const a of c.applied) {
    const by = a.step.kind === "command" ? serviceChange(a.step.cmd) : null;
    if (by) list = list.map((s) => (s.name === by.name ? changed(s, by) : s));
  }
  return list.sort((a, b) => a.title.localeCompare(b.title));
}

const says = (s: PCService) => `${s.start}, ${s.state === "Running" ? "running" : "not running"}`;
const prints = (s: PCService) => `Name        : ${s.name}\nDisplayName : ${s.title}\nStatus      : ${s.state}\nStartType   : ${s.start === "When needed" ? "Manual" : s.start === "Off" ? "Disabled" : "Automatic"}`;
/** The card for one of Rig's own steps on a service, made from what the demo PC reads now. */
export function demoServiceCard(cmd: Command, changes: readonly Change[], n: number): AnyDemoCard | null {
  const by = serviceChange(cmd), now = by && demoServices(changes).find((s) => s.name === by.name);
  if (!by || !now) return null;
  const after = changed(now, by);
  return { key: `devices:${100_000 + n}`, ask: "", asks: /(?!)/, says: "", title: cmd.does, cmd, read: prints(now), values: [[says(now), says(after)]], after: prints(after) };
}

// ----- Startup -----

const COST: Record<string, Pick<StartupEntry, "publisher" | "impact" | "cpuMs" | "diskKB" | "path"> & { exe?: string }> = {
  Steam: { publisher: "Valve Corp.", impact: "High", cpuMs: 2140, diskKB: 38_400, exe: "steam.exe" }, Discord: { publisher: "Discord Inc.", impact: "High", cpuMs: 1890, diskKB: 24_100, exe: "discord.exe" },
  Spotify: { publisher: "Spotify AB", impact: "Medium", cpuMs: 640, diskKB: 2100, exe: "spotify.exe" }, "Epic Games Launcher": { publisher: "Epic Games Inc.", impact: "High", cpuMs: 1420, diskKB: 11_300, path: `${PF86}\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe` },
  "Microsoft Teams": { publisher: MS, impact: "High", cpuMs: 1210, diskKB: 8200, path: `${LOCAL}\\Microsoft\\WindowsApps\\ms-teams.exe` }, OneDrive: { publisher: MS, impact: "Medium", cpuMs: 520, diskKB: 1900, exe: "onedrive.exe" },
  "Logitech G HUB": { publisher: "Logitech Inc", impact: "Medium", cpuMs: 780, diskKB: 2600, path: `${PF}\\LGHUB\\lghub.exe` }, "Adobe Creative Cloud": { publisher: "Adobe Inc.", impact: "High", cpuMs: 1650, diskKB: 14_800, path: `${PF}\\Adobe\\Adobe Creative Cloud\\ACC\\Creative Cloud.exe` },
  "NVIDIA Broadcast": { publisher: "NVIDIA Corporation", impact: "None", path: `${PF}\\NVIDIA Corporation\\NVIDIA Broadcast\\NVIDIA Broadcast.exe` }, "Armoury Crate": { publisher: "ASUSTeK COMPUTER INC.", impact: "Medium", cpuMs: 870, diskKB: 2900, path: `${PF}\\ASUS\\Armoury Crate Service\\ArmouryCrate.exe` },
  MyASUS: { publisher: "ASUSTeK COMPUTER INC.", impact: "Low", cpuMs: 210, diskKB: 240, path: `${PF}\\ASUS\\MyASUS\\MyASUS.exe` },
};

export function demoStartup(apps: SystemFacts["startupApps"], running: RunningRead, now: number): StartupEntry[] {
  const listed = apps.map((a): StartupEntry => {
    const { exe, path = exe && PROGRAMS[exe].path, ...cost } = COST[a.name] ?? {}, on = !!exe && running.apps.some((x) => x.exe.toLowerCase() === exe);
    return { name: a.name, ...cost, enabled: a.enabled, scope: a.scope, command: path && a.command.includes(" ") ? `"${path}" ${a.command.replace(/^.*?\.exe\s*/i, "")}`.trim() : path ?? a.command, ...(path ? { path } : {}), from: "Registry", ...(a.enabled ? {} : { offAt: now - 41 * 864e5 }), running: on };
  });
  return [...listed,
    { name: "WhatsApp.Startup", title: "WhatsApp", publisher: "WhatsApp Inc.", enabled: false, scope: "user", impact: "None", from: "Store app", running: false },
    { name: "Phone Link", title: "Phone Link", publisher: MS, enabled: true, scope: "user", impact: "Low", cpuMs: 140, diskKB: 210, from: "Store app", running: false }];
}

export const demoUsers = (read: RunningRead): PcUser[] => [{ id: 1, name: DEMO_USER, state: "Active", me: true, since: read.at - 3 * 36e5, cpu: read.totals.cpu, memMb: read.totals.memUsedMb, processes: read.processes }];

// ----- One process, closely -----

export function demoLook(read: RunningRead, services: readonly PCService[], pid: number, allCores: number, cores?: readonly number[]): AppLook {
  const app = read.apps.find((a) => a.pids.includes(pid)), p = app?.procs?.find((x) => x.pid === pid);
  if (!app || !p) throw new Error("It isn't running anymore.");
  const is = programOf(p.exe), parent = p.parent ? read.apps.flatMap((a) => a.procs ?? []).find((x) => x.pid === p.parent) : undefined, main = app.pids[0] === pid;
  const runs = services.filter((s) => s.pid === pid).map((s) => ({ name: s.name, title: s.title }));
  const path = is?.path ?? app.path;
  const args = main ? is?.args : p.exe === "chrome.exe" ? "--type=renderer --lang=en-US --num-raster-threads=4" : p.exe.toLowerCase() === "svchost.exe" ? `-k ${services.find((s) => s.pid === pid)?.group ?? "netsvcs"} -p` : undefined;
  const net = (p.netKBps ?? 0) > 1;
  return {
    pid, ...(path ? { path, command: `"${path}"${args ? ` ${args}` : ""}` } : {}), product: p.name ?? app.name, ...(is ? { version: is.version, copyright: `© ${is.publisher}`, signer: is.publisher === "Rig" ? null : is.publisher, trusted: is.publisher !== "Rig" } : {}),
    ...(parent ? { parent: { pid: parent.pid, exe: parent.exe } } : {}),
    connections: net ? [{ proto: "TCP", local: `192.168.1.24:${50_000 + (pid % 9000)}`, remote: "203.0.113.18:443", state: "Connected" }, { proto: "TCP", local: `192.168.1.24:${50_002 + (pid % 9000)}`, remote: "198.51.100.42:443", state: "Connected" }, { proto: "UDP", local: "0.0.0.0:5353" }] : [],
    services: runs, cores: cores ? [...cores] : Array.from({ length: allCores }, (_, i) => i), allCores,
  };
}

// ----- What apps used before now -----

/** An hour of each: processor seconds, how long in front, read, written, down and up in megabytes. */
const HOURLY: Record<string, [name: string, cpuS: number, frontS: number, readMb: number, writeMb: number, downMb: number, upMb: number]> = {
  "chrome.exe": ["Google Chrome", 210, 1100, 90, 140, 260, 18], "discord.exe": ["Discord", 48, 210, 14, 22, 24, 11], "spotify.exe": ["Spotify", 32, 60, 8, 40, 38, 1], "handbrake.exe": ["HandBrake", 2900, 90, 5200, 1900, 0, 0],
  "steam.exe": ["Steam", 26, 40, 60, 310, 420, 3], "cyberpunk2077.exe": ["Cyberpunk 2077", 1900, 960, 2600, 30, 6, 2], "excel.exe": ["Microsoft Excel", 14, 240, 6, 9, 1, 0], "onedrive.exe": ["Microsoft OneDrive", 11, 0, 40, 28, 12, 34],
  "msmpeng.exe": ["Antimalware Service Executable", 95, 0, 1900, 80, 4, 1], "svchost.exe": ["Service Host", 60, 0, 120, 160, 70, 6], "searchindexer.exe": ["Microsoft Windows Search Indexer", 22, 0, 70, 55, 0, 0], "explorer.exe": ["Windows Explorer", 18, 130, 24, 12, 0, 0],
};
/** Windows' record goes back about two months. */
export function demoAppsUsed(now: number, from: number, to: number): AppsUsedRead {
  const first = Math.max(from, now - 58 * 864e5), last = Math.min(to, now), hours = Math.max(0, (last - first) / 36e5), awake = hours <= 1 ? hours : hours * 0.42;
  const part = (n: number, k: number) => Math.round(n * awake * (0.8 + 0.4 * Math.abs(Math.sin(k + first / 864e5))) * 10) / 10;
  const apps = Object.entries(HOURLY).map(([exe, [name, cpuS, frontS, r, w, d, u]], i): AppUsed => ({ key: exe, name, exe, cpuS: part(cpuS, i), frontS: part(frontS, i), readMb: part(r, i), writeMb: part(w, i), downMb: part(d, i), upMb: part(u, i) }));
  return { from: first, to: last, apps };
}
