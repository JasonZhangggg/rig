// The plain line Ask shows for each thing Rig does while it answers, like
// "Reading Intel's support page" or "Looking at your drivers". The words come
// from Rig's own tables here, never from the model or a page, except a web
// search's words, which are shown in quotes as what Rig searched for.

import { LOG_RULES } from "./logReads";
import type { PcReadSpec } from "./reads";

/** Makers' sites by the name they're registered under, so a page reads as "Intel's support page" and not "intel.com". */
const MAKERS: [string, string][] = [
  ["intel", "Intel"], ["nvidia", "NVIDIA"], ["amd", "AMD"], ["microsoft", "Microsoft"], ["windows", "Microsoft"], ["asus", "ASUS"], ["msi", "MSI"],
  ["gigabyte", "Gigabyte"], ["aorus", "Gigabyte"], ["asrock", "ASRock"], ["dell", "Dell"], ["alienware", "Alienware"], ["hp", "HP"], ["lenovo", "Lenovo"],
  ["acer", "Acer"], ["razer", "Razer"], ["samsung", "Samsung"], ["crucial", "Crucial"], ["micron", "Micron"], ["kingston", "Kingston"],
  ["corsair", "Corsair"], ["wd", "Western Digital"], ["westerndigital", "Western Digital"], ["seagate", "Seagate"], ["logitech", "Logitech"],
  ["logitechg", "Logitech"], ["evga", "EVGA"], ["noctua", "Noctua"], ["bequiet", "be quiet!"], ["nzxt", "NZXT"], ["lian-li", "Lian Li"],
  ["fractal-design", "Fractal Design"], ["coolermaster", "Cooler Master"], ["realtek", "Realtek"], ["qualcomm", "Qualcomm"],
  ["steampowered", "Steam"], ["frame", "Framework"], ["framework", "Framework"],
];

/** The maker whose own site this is: its name must be the one just before the ending (intel.com, asus.co.uk), not anywhere in the address. */
function makerOf(host: string): string | undefined {
  const name = /(?:^|\.)([a-z0-9-]+)\.(?:com|net|org|co|[a-z]{2})(?:\.[a-z]{2})?$/.exec(host)?.[1];
  return name ? MAKERS.find(([n]) => n === name)?.[1] : undefined;
}

/** The kind of page an address is, from words in its path. */
function pageKind(path: string): string {
  if (/driver|download/i.test(path)) return "driver download page";
  if (/\.pdf$|manual|user-?guide|datasheet/i.test(path)) return "manual";
  if (/spec|product/i.test(path)) return "product page";
  if (/support|kb|faq|help|answers?|troubleshoot/i.test(path)) return "support page";
  return "site";
}

/** A page Rig is reading: whose site it's on and what kind of page, like "Reading Intel's support page". */
export function pageActivity(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return "Reading a page on the web"; }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (/(^|\.)learn\.microsoft\.com$|(^|\.)support\.microsoft\.com$/.test(host)) return "Reading Microsoft's help pages";
  if (/(^|\.)reddit\.com$/.test(host)) return "Reading a Reddit thread";
  if (/(^|\.)(tomshardware|anandtech|techpowerup|notebookcheck)\.com$/.test(host)) return `Reading a review on ${host}`;
  if (/(^|\.)wikipedia\.org$/.test(host)) return "Reading Wikipedia";
  const maker = makerOf(host);
  const kind = pageKind(u.pathname);
  if (maker) return kind === "site" ? `Reading ${maker}'s site` : `Reading ${maker}'s ${kind}`;
  return kind === "site" || kind === "product page" ? `Reading a page on ${host}` : `Reading a ${kind} on ${host}`;
}

/** What Rig searched the web for, cut to a line. */
export function searchActivity(query: string): string {
  const q = query.replace(/\s+/g, " ").trim();
  if (!q) return "Searching the web";
  return `Searching the web for “${q.length > 70 ? `${q.slice(0, 68).trimEnd()}…` : q}”`;
}

/** CIM classes by what they hold, in the person's words. The first match wins. */
const CIM: [RegExp, string][] = [
  [/VideoController/i, "your graphics card"], [/Processor$/i, "your processor"], [/PerfOS_Processor/i, "how busy your processor is"],
  [/PerfOS_Memory/i, "how your memory is used"], [/PhysicalMemory|CacheMemory/i, "your memory"], [/PerfDisk/i, "how busy your drives are"],
  [/DiskDrive|DiskPartition|LogicalDisk|Volume/i, "your drives"], [/BaseBoard/i, "your motherboard"], [/BIOS/i, "your BIOS version"],
  [/Battery/i, "your battery"], [/Fan/i, "your fans"], [/Temperature|Thermal/i, "your temperatures"], [/PnPSignedDriver|SystemDriver/i, "your drivers"],
  [/PnPEntity|OnBoardDevice|IDEController|SCSIController/i, "your devices"], [/USB/i, "your USB devices"], [/Keyboard|PointingDevice/i, "your keyboard and mouse"],
  [/SoundDevice/i, "your sound devices"], [/Monitor|DesktopMonitor/i, "your displays"], [/Firewall/i, "your firewall"],
  [/Tcpip|NetAdapter|NetworkAdapter|NetIP|NetConnection/i, "your network"], [/Service/i, "Windows services"], [/StartupCommand/i, "your startup apps"],
  [/Process/i, "what's running"], [/QuickFixEngineering/i, "your Windows updates"], [/OptionalFeature/i, "Windows features"],
  [/Power/i, "your power settings"], [/PageFile/i, "your page file"], [/Tpm/i, "your security chip"], [/Printer/i, "your printers"],
  [/NTLogEvent/i, "Windows' event log"], [/Reliability/i, "Reliability Monitor"], [/OperatingSystem|BootConfiguration|OSRecovery/i, "your Windows setup"],
  [/TimeZone/i, "your time zone"], [/ComputerSystem/i, "your PC's model"], [/SystemEnclosure/i, "your PC's case"], [/Share/i, "your shared folders"],
];

/** PowerShell commands by their noun, in the person's words. */
const COMMANDS: [RegExp, string][] = [
  [/\bwinget\b|Get-(AppxPackage|Package|StartApps)\b/i, "your installed apps"], [/\bpowercfg\b/i, "your power settings"],
  [/Get-PnpDevice|pnputil/i, "your devices and drivers"], [/Get-WindowsDriver|driverquery/i, "your drivers"], [/Get-Service/i, "Windows services"],
  [/Get-Process|tasklist/i, "what's running"], [/Get-WinEvent|Get-EventLog|wevtutil/i, "Windows' event log"], [/Get-ScheduledTask|schtasks/i, "your scheduled tasks"],
  [/Get-(PhysicalDisk|Disk|Volume|Partition|StorageReliabilityCounter)|chkdsk|fsutil/i, "your drives"], [/Get-Mp|Defender/i, "Windows Security"],
  [/Get-Net(Firewall)/i, "your firewall"], [/Get-Net|ipconfig|netsh|Test-Connection|Resolve-DnsName|nslookup/i, "your network"],
  [/Get-HotFix|Get-WindowsUpdate/i, "your Windows updates"], [/Get-Tpm|Confirm-SecureBootUEFI|manage-bde|Get-BitLocker/i, "your security settings"],
  [/Get-CimInstance|Get-WmiObject/i, "your PC's details"], [/Get-ItemProperty|Get-ChildItem\s+(-Path\s+)?['"]?(HK|Registry)/i, "a Windows setting"],
  [/Get-Content|Get-ChildItem/i, "some files"], [/Get-ComputerInfo|systeminfo/i, "your PC's details"],
];

/** Topic logs by what they're about, so "Checking Windows' logs for crashes". */
const TOPICS: Record<string, string> = {
  crashes: "crashes", gpu: "graphics driver resets", drivers: "driver changes", updates: "Windows updates", apps: "app installs",
  services: "service changes", firewall: "firewall changes", protection: "Windows Security changes", power: "restarts and sleep",
  firmware: "start-up and firmware messages", hardware: "hardware errors", storage: "drive errors", settings: "policy and task changes", network: "network trouble",
};

const FILES: Record<string, string> = {
  setupapi: "Windows' driver install log", "setupapi-app": "Windows' driver install log", cbs: "Windows' update log", dism: "Windows' repair log",
  reportingevents: "Windows Update's history", panther: "Windows' upgrade log", srt: "Startup Repair's log", pfirewall: "the firewall's log",
  winget: "winget's log", rig: "Rig's own log",
};

const vendorName = (v: string) => LOG_RULES.vendors[v]?.name ?? v.toUpperCase();
const settingsPage = (app: string) => (app.startsWith("ms-settings:") ? "Settings" : app);

/** What a look at the PC is checking, like "Looking at your drivers". `word` is "PC" or "laptop". */
export function readActivity(r: PcReadSpec, word = "PC"): string {
  switch (r.kind) {
    case "cim": {
      const what = CIM.find(([re]) => re.test(r.class))?.[1] ?? `your ${word}'s details`;
      // A laptop's graphics is a chip on its board, not a card.
      return `Looking at ${word === "laptop" ? what.replace("graphics card", "graphics") : what}`;
    }
    case "registry": return /\\Run(Once)?$/i.test(r.key) ? "Looking at your startup apps" : "Reading a Windows setting";
    case "cmdlet":
    case "script": {
      const what = COMMANDS.find(([re]) => re.test(r.kind === "cmdlet" ? r.command : r.script))?.[1];
      if (r.admin) return "Waiting for you to look with admin rights";
      return what ? `Checking ${what}` : `Running a quick check on your ${word}`;
    }
    case "gpu": return `Reading your ${vendorName(r.vendor)} driver settings${r.app ? ` for ${r.app}` : ""}`;
    case "screen": return `Looking in ${settingsPage(r.app)}`;
    case "firmware": return "Reading your BIOS settings";
    case "screens": return "Looking at your screens";
    case "input": return "Reading your keyboard and mouse settings";
    case "log":
      switch (r.source) {
        case "topic": return `Checking Windows' logs for ${(r.topic && TOPICS[r.topic]) ?? "what changed"}`;
        case "events": return r.channel ? `Reading Windows' ${r.channel.replace(/^Microsoft-Windows-/, "").split("/")[0]} log` : "Reading Windows' event log";
        case "channels": return "Finding the right Windows log";
        case "crashes": return "Looking for crash dumps";
        case "wer": return "Reading Windows' crash reports";
        case "reliability": return "Reading Reliability Monitor";
        case "file": return `Reading ${(r.file && FILES[r.file]) ?? "a Windows log"}`;
        case "vendor": return `Reading ${r.vendor ? `${vendorName(r.vendor)}'s` : "a maker's"} logs`;
        case "esrt": return "Checking firmware update status";
      }
  }
  return `Looking at your ${word}`;
}
