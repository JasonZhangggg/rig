// One of each approval card for the demo: a command the chat can propose, what
// the helper would say when it previews it, and what comes back when the
// person applies or undoes it. The verdicts come from the same check the app
// runs, so the cards show real parsed commands and tiers.

import { checkStep, nativeOps, type ApplyReply, type Command, type CommandUndo, type HelperStep, type HelperUndo, type NativeOp, type NativeRule, type PreviewReply, type RestorePoint, type RunResult, type Step, type Touch, type UndoReply } from "../change";
import type { Proposal } from "../client";
import type { ScreenLook } from "../screen";
import { recipeCommand, recipeDoes, recipeOf, setSteps, STORE_APPS, type RecipeStep } from "../shorthand";
import { recipeWrites, SETTING_RECIPES, storeAppStep, windowsRead, type SettingsRead } from "../windowsSettings";
import { FIRMWARE_SETTINGS } from "../firmware";
import { windowsUpdateTitle, type UpdateList, type WaitingUpdate, type WindowsUpdateOp } from "../windowsUpdate";
import { RESTORE_POINT_WORDS, OPEN_RESTORE_WORDS } from "../restorePoints";
import { DRIVE_CARE_WORDS, TRIM_ON, type DriveCareOp } from "../driveCare";
import { WAKE_WORDS } from "../sleepWake";
import { FILE_HISTORY_WORDS, OPEN_BACKUP_WORDS, RECOVERY_WORDS } from "../backups";
import { DEMO_ETHERNET, DEMO_LAUNCHER, DEMO_WIFI } from "./power";

interface DemoBase {
  /** A question that brings this card up in the demo chat. */
  ask: string;
  asks: RegExp;
  /** What Rig says above the card. */
  says: string;
  title: string;
  /** What `read` prints before the change; for a native op, the helper's own read. */
  read: string;
  /** Each touch's value before and after, in the order of the step's touches. */
  values: [before: string | null, after: string | null][];
  after: string;
  alsoChanged?: string[];
  /** The demo rolls this one back when it's applied. */
  rollsBack?: boolean;
  /** Places something else changed after the demo applied this one, so its first undo comes back drifted. */
  drifts?: string[];
  /** Steps Rig offers when the change is refused. */
  steps?: string[];
  /** What the result says it printed; for a native op, its own words on how it ended. */
  output?: string;
}

export interface DemoCard extends DemoBase {
  key: "registry" | "firewall" | "uninstall" | "refused" | "rollback" | "recipe" | "storageSense" | "resetWindowsUpdate" | "resetNetwork" | "repairWindowsStore" | "repairSystemFiles" | "edgeStartupBoost" | "edgeBackground" | "widgets" | "backgroundStoreApps" | "ultimatePlan" | "trim" | `setting:${string}` | `storeApp:${string}` | `devices:${string}`;
  cmd: Command;
  /** The recipe the chat proposes; `cmd` is what it compiles to. */
  recipe?: RecipeStep;
}
/** A native op the demo can show, preview, apply and undo. */
export interface DemoNativeCard extends DemoBase {
  key: "gpu" | "fileEdit" | "screen" | "firmware" | "chargeLimit" | "restartToFirmware" | "clearTemp" | "memoryTest" | "memoryTestNow" | "restart" | "convertToGpt" | "restorePoint:make" | "restorePoint:turnOn" | "openSystemRestore" | `driveCare:${string}` | "download" | "runInstaller" | "safeMode" | `driver:${string}` | `windowsUpdate:${number}` | `defenderScan:${string}` | `devices:${string}` | `wake:${string}` | `fileHistory:${string}` | "openWindowsBackup" | "restartToRecovery" | `netFix:${string}` | `appProcess:${string}` | `apps:${number}`;
  op: NativeOp;
  /** What the helper found in the app's window, for a screen step. */
  look?: ScreenLook;
  /** Only from a button the person pressed in the app (`byPerson`): previewed through its own route, never previewStep. */
  byPerson?: true;
}
export type AnyDemoCard = DemoCard | DemoNativeCard;

const extensions: RecipeStep = { kind: "recipe", id: "fileExtensions", params: { state: "show" } };
const storageSense: RecipeStep = { kind: "recipe", id: "storageSense", params: { state: "on" } };

const seconds = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced";
const secondsPath = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced";

export const demoCards: DemoCard[] = [
  {
    key: "registry", ask: "Show seconds on the taskbar clock", asks: /taskbar clock|show seconds/,
    says: "Windows can show seconds on the taskbar clock. It's one value in your own settings, and Rig saves the old value first.",
    title: "Show seconds on the taskbar clock",
    cmd: {
      does: "Turns on seconds in the taskbar clock for your Windows account.",
      read: `Get-ItemProperty -Path '${secondsPath}' -Name ShowSecondsInSystemClock`,
      run: `Set-ItemProperty -Path '${secondsPath}' -Name ShowSecondsInSystemClock -Value 1`,
      undo: `Set-ItemProperty -Path '${secondsPath}' -Name ShowSecondsInSystemClock -Value 0`,
      touches: [{ kind: "registry", key: seconds, value: "ShowSecondsInSystemClock" }],
    },
    read: "ShowSecondsInSystemClock : 0", values: [["0", "1"]], after: "ShowSecondsInSystemClock : 1",
  },
  {
    key: "firewall", ask: "Open a port for my Minecraft server", asks: /minecraft|game server|open a port|(rule|port|blocks?|through|allow).{0,30}firewall|firewall.{0,30}(rule|port|block|allow)/,
    says: "Friends can't join because Windows' firewall blocks the port Minecraft listens on. This adds one rule that lets that port in, and nothing else. Undo turns the rule off; it stays in the firewall's list.",
    title: "Let Minecraft's port through the firewall",
    cmd: {
      does: "Lets other devices reach your Minecraft server on port 25565. Undo only turns the rule off.",
      read: "Get-NetFirewallRule -DisplayName 'Minecraft server' | Select-Object DisplayName, Enabled, Direction, Action",
      run: "New-NetFirewallRule -Profile Private -Direction Inbound -Action Allow -Name 'Rig-minecraft' -DisplayName 'Minecraft server' -Protocol TCP -LocalPort 25565",
      undo: "Set-NetFirewallRule -Name 'Rig-minecraft' -Enabled False",
      touches: [{ kind: "firewall", name: "Minecraft server" }],
    },
    read: "No rule with that name.", values: [[null, "On, inbound, TCP 25565, allow"]],
    after: "DisplayName      Enabled Direction Action\n-----------      ------- --------- ------\nMinecraft server    True   Inbound  Allow",
    alsoChanged: ["A new value under HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules"],
    drifts: ["The firewall rule Minecraft server"],
  },
  {
    key: "uninstall", ask: "Uninstall NVIDIA Broadcast", asks: /uninstall|remove .*(app|broadcast)/,
    says: "You don't use NVIDIA Broadcast, and removing it frees about 1.2 GB. Windows can't put an uninstalled app back, so this one asks a little more of you.",
    title: "Uninstall NVIDIA Broadcast",
    cmd: {
      does: "Uninstalls NVIDIA Broadcast with winget.",
      read: "winget list --id 'Nvidia.Broadcast' --exact --source winget",
      run: "winget uninstall --exact --source winget --id 'Nvidia.Broadcast' --silent --accept-source-agreements",
      touches: [{ kind: "other", name: "NVIDIA Broadcast (the app and its settings)" }],
    },
    read: "Name             Id               Version\n-----------------------------------------\nNVIDIA Broadcast Nvidia.Broadcast 2.0.1.25", values: [["Installed, version 2.0.1.25", null]],
    after: "No installed package found matching input criteria.",
  },
  {
    key: "refused", ask: "Stop Defender scanning my games folder", asks: /defender|antivirus|exclusion/,
    says: "I looked at leaving your games folder out of Defender's scans. Rig won't make that change, so here's what happened and what you can do yourself.",
    title: "Leave the games folder out of Defender's scans",
    cmd: {
      does: "Tells Microsoft Defender to skip D:\\Games when it scans.",
      read: "Get-MpPreference | Select-Object ExclusionPath",
      run: "Add-MpPreference -ExclusionPath 'D:\\Games'",
      undo: "Remove-MpPreference -ExclusionPath 'D:\\Games'",
      touches: [{ kind: "other", name: "Defender's list of skipped folders" }],
    },
    read: "", values: [[null, null]], after: "",
    steps: ["Open Windows Security from the Start menu.", "Choose Virus & threat protection, then Manage settings.", "Scroll to Exclusions and choose Add or remove exclusions.", "Add D:\\Games. Anything harmful in that folder won't be caught, so keep only games there."],
  },
  {
    key: "rollback", ask: "Clean up my right-click menu", asks: /right.?click|context menu/,
    says: "Windows 11's short right-click menu can be switched back to the full one with a value in your own settings.",
    title: "Use the full right-click menu",
    cmd: {
      does: "Switches Windows 11 back to the full right-click menu.",
      read: "Get-ItemProperty -Path 'HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32'",
      run: "New-Item -Path 'HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32' -Force",
      touches: [{ kind: "registry", key: "HKCU\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32" }],
    },
    read: "The key isn't there.", values: [[null, "(Default) is empty"]], after: "(default) :", rollsBack: true,
  },
  {
    key: "recipe", ask: "Show file extensions", asks: /file extension/,
    says: "File Explorer hides extensions like .txt and .exe by default. This is one of Rig's own recipes: one value in your own settings, and Rig saves the old value first.",
    title: "Show file extensions",
    recipe: extensions, cmd: recipeCommand(extensions) as Command,
    read: "1", values: [["1", "0"]], after: "0",
  },
  {
    key: "storageSense", ask: "Let Windows free up space by itself", asks: /storage sense|free up space by itself/,
    says: "Storage Sense is Windows' own cleaner: when the drive runs low it clears temporary files and Recycle Bin items older than 30 days. This is one of Rig's own recipes: one value in your own settings, and Rig saves the old value first.",
    title: "Turn on Storage Sense",
    recipe: storageSense, cmd: recipeCommand(storageSense) as Command,
    read: "0", values: [["0", "1"]], after: "1",
  },
];

const DEMO_LOOK = "5c0ffee05c0ffee05c0ffee05c0ffee0";
const palworld = "C:\\Users\\Sam\\AppData\\Local\\Pal\\Saved\\Config\\Windows\\GameUserSettings.ini";
const ue = "/Script/Engine.GameUserSettings";

export const demoNativeCards: DemoNativeCard[] = [
  {
    key: "gpu", ask: "Turn on low latency mode for Cyberpunk", asks: /low latency|input lag/,
    says: "NVIDIA's low latency mode keeps the CPU from lining up frames ahead of the graphics card, which cuts input lag in Cyberpunk 2077. It's one driver setting for that game, and Rig puts it back exactly on undo.",
    title: "Turn on low latency mode for Cyberpunk 2077",
    op: { name: "gpu", vendor: "nvidia", app: "cyberpunk2077.exe", setting: "lowLatency", value: "on", does: "Turns on low latency mode for Cyberpunk 2077 only." },
    read: "Low latency mode for cyberpunk2077.exe, in NVIDIA's own profile \"Cyberpunk 2077\": Off: the game decides (the driver's default)",
    values: [], after: "Low latency mode for cyberpunk2077.exe, in NVIDIA's own profile \"Cyberpunk 2077\": On: at most one frame waits (set for this game)",
  },
  {
    key: "fileEdit", ask: "Turn off vsync in Palworld's settings file", asks: /settings file|palworld/,
    says: "Palworld keeps vsync and its frame cap in its own settings file. This changes those two values and nothing else, and Rig saves a copy of the file first.",
    title: "Turn off vsync and cap the frame rate in Palworld",
    op: {
      name: "fileEdit", does: "Turns off vsync and caps Palworld at 141 frames a second, just under the screen's 144 Hz.", path: palworld, format: "ini",
      edits: [{ at: [ue, "bUseVSync"], value: "False" }, { at: [ue, "FrameRateLimit"], value: "141.000000" }],
    },
    read: [`${ue} › bUseVSync: True`, `${ue} › FrameRateLimit: 0.000000`, "File fingerprint 3f9a1c07b2e4, 2,184 bytes", "", "Line 14:", "- bUseVSync=True", "+ bUseVSync=False", "Line 22:", "- FrameRateLimit=0.000000", "+ FrameRateLimit=141.000000"].join("\n"),
    values: [["2,184 bytes", "2,190 bytes"]],
    after: [`${ue} › bUseVSync: False`, `${ue} › FrameRateLimit: 141.000000`, "File fingerprint 8c2177d0a51f, 2,190 bytes"].join("\n"),
  },
  {
    key: "screen", ask: "Blacks look grey on my TV", asks: /dynamic range|look(s)? (grey|gray|washed)|washed out/,
    says: "Over HDMI, NVIDIA often sends a limited range of colors, which makes blacks look grey. The switch is only in NVIDIA Control Panel, so Rig would set it there for you. I looked first: it's on Limited now.",
    title: "Use the full range of colors on the TV",
    op: { name: "screen", lookId: DEMO_LOOK, to: "Full", does: "Sets the output dynamic range to Full, so blacks look black." },
    look: { lookId: DEMO_LOOK, path: ["NVIDIA Control Panel", "Change resolution", "Output dynamic range"], value: "Limited", options: ["Limited", "Full"], clean: true, expiresAt: "2099-01-01T00:00:00.000Z" },
    read: "Output dynamic range: Limited", values: [], after: "Output dynamic range: Full",
  },
  {
    key: "firmware", ask: "Turn on virtualization so WSL 2 works", asks: /virtuali[sz]ation|wsl|vt-x/,
    says: "WSL 2 needs the processor's virtualization, and it's off in this PC's firmware. Rig can turn it on through Dell's own firmware tools; it applies the next time the PC restarts.",
    title: "Turn on virtualization",
    op: { name: "firmware", setting: "virtualization", value: "on", does: "Turns on virtualization in firmware so WSL 2 can run." },
    read: "Virtualization (Intel VT-x or AMD-V): Off\nDrive encryption on drive C: off\nMaker: Dell",
    values: [], after: "Virtualization (Intel VT-x or AMD-V): On\nDrive encryption on drive C: off\nMaker: Dell",
  },
  {
    key: "restartToFirmware", ask: "How do I turn on Secure Boot?", asks: /secure boot|firmware setup|(into|enter|open|get to) (the )?bios|bios (setup|menu|settings)/,
    says: "This PC's maker doesn't let Windows change Secure Boot, so it's done in BIOS setup.",
    title: "Restart into BIOS",
    op: { name: "restartToFirmware" },
    read: "Windows can open BIOS setup at the next restart.\nDrive encryption on drive C: off",
    values: [], after: "",
    // Without a read manual: the usual places, not any one board's. With one, the demo's chat takes the path from it.
    steps: ["Save your work.", "Restart into BIOS with the button below.", "Find Secure Boot, usually under Security or Boot.", "Set Secure Boot to Enabled.", "Save and exit, often with F10."],
  },
];

/** Changes the app offers from a page of its own, never from the chat: the battery charge limit on a Dell or HP laptop's Battery life tab. */
export const demoPageCards: DemoNativeCard[] = [
  {
    key: "chargeLimit", ask: "Stop charging at 80%", asks: /(?!)/,
    says: "",
    title: "Stop charging at 80%",
    op: { name: "firmware", setting: "chargeLimit", value: "on", does: FIRMWARE_SETTINGS.chargeLimit.does!.on },
    read: "Battery charge limit: Off\nDrive encryption on drive C: off\nMaker: HP",
    values: [], after: "Battery charge limit: On\nDrive encryption on drive C: off\nMaker: HP",
  },
];

/** Clearing the person's temp files, offered from the Windows settings page and by Ask. */
const yesterday = () => new Date(Date.now() - 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const demoClearTempCard: DemoNativeCard = {
  key: "clearTemp", ask: "Clear my temp files", asks: /temp files|temporary files/,
  says: "Your temp folder holds files programs left behind. Clearing the ones that haven't changed since before yesterday frees the space; files in use stay.",
  title: "Clear your temp files",
  op: { name: "clearTemp" },
  read: `2.31 GB in 4,812 files from before ${yesterday()}`,
  values: [], after: `Under 1 MB in 6 files from before ${yesterday()}`,
};

/** Downloading a maker's file: Ask gives the maker's page as a link and offers the download as a card. */
export const DEMO_DOWNLOAD_PAGE = "https://www.msi.com/Motherboard/MAG-B650-TOMAHAWK-WIFI/support";
export const demoDownloadCard: DemoNativeCard = {
  key: "download", ask: "Download the AMD chipset driver from MSI's page for my board", asks: /download .*driver|chipset driver/,
  says: "MSI lists the AMD chipset driver for your MAG B650 TOMAHAWK WIFI on its support page. Rig can download it from MSI, check it and keep it for you. Rig won't run it: open the folder and run the installer yourself when you're ready.",
  title: "Download the AMD chipset driver",
  op: { name: "download", url: "https://download.msi.com/dvr_exe/mb/amd_chipset_am5.zip", sha256: "5d2c7a9e41b08f36c1e7a4d09b3f6e2a8c5d1f07e94b3a6082d7c1e5f9a04b63", what: "AMD chipset driver for the MAG B650 TOMAHAWK WIFI" },
  read: "Not downloaded yet",
  values: [[null, null], [null, null]], after: "61.8 MB. Checksum matches the maker's page. 23 signed files inside, by Advanced Micro Devices, Inc. and Microsoft Windows Hardware Compatibility Publisher. SHA-256 5d2c7a9e41b0.",
  steps: ["Review the card below, and Rig downloads and checks the driver.", "Open the folder Rig kept it in and run the installer yourself."],
};

/** Starting the installer a download kept, red like any step Rig can't undo. */
export const demoInstallerCard: DemoNativeCard = {
  key: "runInstaller", ask: "Run the AMD chipset installer Rig downloaded", asks: /run the .*installer|install the .*driver rig downloaded/,
  says: "Rig can start the AMD chipset installer it downloaded, once it has checked it's still the same file and AMD signed it. Its window opens for you to click through.",
  title: "Run the AMD chipset installer",
  op: { name: "runInstaller", place: "C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5\\AMD_Chipset_Software.exe", what: "AMD chipset driver for the MAG B650 TOMAHAWK WIFI" },
  read: "AMD_Chipset_Software.exe in C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5\n52.4 MB. Signed by Advanced Micro Devices, Inc., as when Rig downloaded it. SHA-256 9a1c44e07b2d.",
  values: [], after: "AMD_Chipset_Software.exe in C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5\n52.4 MB. Signed by Advanced Micro Devices, Inc., as when Rig downloaded it. SHA-256 9a1c44e07b2d.",
  output: "The installer finished without an error (exit code 0).",
};

/** Safe Mode at the next start, before a firmware step that needs it. */
export const demoSafeModeCard: DemoNativeCard = {
  key: "safeMode", ask: "Turn on Safe Mode for the next start", asks: /safe mode/,
  says: "Rig can set Windows to start in Safe Mode at the next restart. Rig won't restart it: you do, once you're ready.",
  title: "Turn on Safe Mode at the next start",
  op: { name: "safeMode", on: true },
  read: "Next restart: Windows as usual\nDrive encryption on drive C: on",
  values: [], after: "Next restart: Safe Mode (minimal)\nDrive encryption on drive C: on",
};

/** A local time as the helper writes it in a pause line: "2026-12-27 14:00". */
const localStamp = (ms: number) => {
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const updateLine = (u: WaitingUpdate | undefined, id: string, state?: string) =>
  u ? `${u.kb ? `KB${u.kb}` : u.title.slice(0, 60)}: ${state ?? (u.downloaded ? "downloaded" : "waiting")}` : `Update ${id.slice(0, 8)}: not offered`;
const pauseLineOf = (until: number | null | undefined, now: number) => (until != null && until > now ? `Paused until ${localStamp(until)}` : "Not paused");

/** The demo's Windows Update cards, made for each op the Safety tab asks about, since each names the PC's own updates. */
const updateCards = new Map<string, DemoNativeCard>();

/**
 * A card for a Windows Update op on a demo PC, with the lines the helper would read before and after it (WindowsUpdate.cs
 * Preview) from that PC's list.
 */
export function demoWindowsUpdateCard(op: WindowsUpdateOp, list: UpdateList | undefined, now = Date.now()): DemoNativeCard {
  const find = (id: string) => list?.waiting.find((u) => u.id === id) ?? list?.hidden.find((u) => u.id === id);
  const hidden = (id: string) => !!list?.hidden.some((u) => u.id === id);
  const ids = op.ids ?? [];
  let read = "", after = "";
  switch (op.action) {
    case "install":
      read = ids.map((id) => updateLine(find(id), id, hidden(id) ? "hidden" : undefined)).join("\n");
      after = ids.map((id) => updateLine(find(id), id, find(id)?.restart ? "installed, restart needed" : "installed")).join("\n");
      break;
    case "hide": case "unhide":
      read = ids.map((id) => updateLine(find(id), id, hidden(id) ? "hidden" : undefined)).join("\n");
      after = ids.map((id) => updateLine(find(id), id, op.action === "hide" ? "hidden" : undefined)).join("\n");
      break;
    case "pause":
      read = pauseLineOf(list?.pausedUntil, now);
      after = pauseLineOf(now + (op.weeks ?? 1) * 7 * 864e5, now);
      break;
    case "resume":
      read = pauseLineOf(list?.pausedUntil, now);
      after = "Not paused";
      break;
    case "uninstall":
      read = `KB${op.kb}: installed`;
      after = `KB${op.kb}: removed, restart needed`;
      break;
  }
  const json = JSON.stringify(op);
  const key = updateCards.get(json)?.key ?? (`windowsUpdate:${updateCards.size + 1}` as const);
  const card: DemoNativeCard = { key, ask: "", asks: /(?!)/, says: "", title: windowsUpdateTitle(op), op, read, values: [], after };
  updateCards.set(json, card);
  return card;
}

/** Atlas's system disk, as the demo's boot read names it: Windows' disk 0, the NVMe drive it starts from. */
export const DEMO_SYSTEM_DISK = { number: 0, style: "mbr" as const, serial: "S6B0NL0W123456", name: "Samsung SSD 990 PRO 2TB" };

/**
 * Windows' memory test (from the memory page and Ask) and converting Atlas's disk to GPT (from the BIOS tab). In the demo,
 * Atlas starts the older way from an MBR disk, like a PC set up years ago.
 */
export const demoBootCards: DemoNativeCard[] = [
  {
    key: "memoryTest", ask: "Test my memory", asks: /test (my |the )?(memory|ram)|memory test|memory diagnostic|memtest/,
    says: "Windows has its own memory test. It runs once at the next restart, before Windows starts, and takes 15 to 30 minutes. I'll read the result from Windows' log after.",
    title: "Test memory at the next restart",
    op: { name: "memoryTest", when: "nextRestart" },
    read: "Next restart: Starts Windows", values: [], after: "Next restart: Tests memory, then starts Windows",
  },
  {
    key: "memoryTestNow", ask: "", asks: /(?!)/, says: "",
    title: "Restart and test memory",
    op: { name: "memoryTest", when: "restartNow" },
    read: "Next restart: Starts Windows\nRestart: in 1 minute, with Cancel", values: [], after: "Next restart: Tests memory, then starts Windows",
  },
  {
    key: "restart", ask: "", asks: /(?!)/, says: "",
    title: "Restart the PC",
    op: { name: "restart" },
    read: "Restart: in 1 minute, with Cancel", values: [], after: "Restart: in 1 minute, with Cancel",
  },
  {
    key: "convertToGpt", ask: "", asks: /(?!)/, says: "",
    title: "Convert the system disk to GPT",
    op: { name: "convertToGpt", disk: DEMO_SYSTEM_DISK.number, serial: DEMO_SYSTEM_DISK.serial },
    read: `Disk 0 (${DEMO_SYSTEM_DISK.name}): MBR\nBoot mode: legacy BIOS\nDrive encryption on drive C: off`, values: [],
    after: `Disk 0 (${DEMO_SYSTEM_DISK.name}): GPT\nBoot mode: legacy BIOS\nDrive encryption on drive C: off`,
  },
];

/** A local time as the helper writes it in a restore point line: "2026-12-20 14:02". */
export const demoStamp = (ms: number) => {
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * Restore points from the Safety tab: one made now on Atlas (its newest, #44, is three days old), System Protection
 * turned on for Comet's C: (it's off there), and Windows' own System Restore window opened from a roll back's steps.
 */
export const demoRestoreCards: DemoNativeCard[] = [
  {
    key: "restorePoint:make", ask: "Make a restore point", asks: /make (a |me a )?restore point|create (a )?restore point/,
    says: "Windows can save a restore point now, so there's something to go back to before you try something risky. It changes no setting, so there's nothing to undo.",
    title: RESTORE_POINT_WORDS.make.title, op: { name: "restorePoint", action: "make" },
    // Read when asked, so the times follow the demo's clock. The DemoClient reads both from the PC's own list instead.
    get read() { return `C: newest restore point #44 made ${demoStamp(Date.now() - 3 * 864e5)}`; }, values: [], get after() { return `C: newest restore point #45 made ${demoStamp(Date.now())}`; },
  },
  {
    key: "restorePoint:turnOn", ask: "Turn on System Protection", asks: /turn on (system protection|system restore|restore points)/,
    says: "System Protection is off for C:, so Windows makes no restore points. Turning it on lets Windows and Rig make one before a risky change.",
    title: RESTORE_POINT_WORDS.turnOn.title, op: { name: "restorePoint", action: "turnOn" }, read: "C: System Protection off", values: [], after: "C: System Protection on",
  },
  {
    key: "openSystemRestore", ask: "", asks: /(?!)/, says: "", title: OPEN_RESTORE_WORDS.title, op: { name: "openSystemRestore" },
    read: "System Restore isn't open", values: [], after: "System Restore is open", byPerson: true,
  },
];

/**
 * Sleep and wake, from its tab: each demo device stopped from waking the PC or let again, and Atlas's game launcher
 * ignored when it keeps the PC awake or heeded again.
 */
export const demoWakeCards: DemoNativeCard[] = [
  ...[DEMO_ETHERNET, DEMO_WIFI, "HID Keyboard Device", "HID-compliant mouse", "HID-compliant touch pad"].flatMap((d): DemoNativeCard[] => [false, true].map((allow) => ({
    key: `wake:device:${allow ? "on" : "off"}:${d}` as const, ask: "", asks: /(?!)/, says: "", title: WAKE_WORDS.deviceTitle(d, allow), op: { name: "wake", device: d, allow },
    read: `${d}: ${allow ? "can't" : "can"} wake this PC`, values: [], after: `${d}: ${allow ? "can" : "can't"} wake this PC`,
  }))),
  ...[false, true].map((allow): DemoNativeCard => ({
    key: `wake:app:${allow ? "on" : "off"}:${DEMO_LAUNCHER}` as const, ask: "", asks: /(?!)/, says: "", title: WAKE_WORDS.appTitle(DEMO_LAUNCHER, allow), op: { name: "wake", app: DEMO_LAUNCHER, allow },
    read: `${DEMO_LAUNCHER}: ${allow ? "Windows ignores it" : "can keep this PC awake"}`, values: [], after: `${DEMO_LAUNCHER}: ${allow ? "can keep this PC awake" : "Windows ignores it"}`,
  })),
];

/** Backups and recovery, from the Safety tab: File History to Atlas's second drive, Windows Backup, and the restart into recovery options. */
export const demoBackupCards: DemoNativeCard[] = [
  {
    key: "fileHistory:D", ask: "", asks: /(?!)/, says: "", title: FILE_HISTORY_WORDS.title("D"), op: { name: "fileHistory", drive: "D" },
    read: "File History: never set up\nD:\\ (Games): Windows can copy to it, 1,914 GB free", values: [], after: "File History: on, to D:\\ (Games)",
  },
  {
    key: "openWindowsBackup", ask: "", asks: /(?!)/, says: "", title: OPEN_BACKUP_WORDS.title, op: { name: "openWindowsBackup" },
    read: "Windows Backup isn't open", values: [], after: "Windows Backup is open",
  },
  {
    key: "restartToRecovery", ask: "", asks: /(?!)/, says: "", title: RECOVERY_WORDS.button, op: { name: "restartToRecovery" },
    read: "Windows' recovery tools are on, so recovery options can open at the next restart.\nDrive encryption on drive C: off", values: [], after: "",
  },
];

/** A local time as the helper writes it in a drive care line: "2026-12-14 09:30". */
const stamp = (ms: number) => {
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const daysAgo = (n: number) => Date.now() - n * 86_400_000;
/** When the demo PCs' drives were last optimized, by letter: the same days the demo's drive care read gives. */
export const DEMO_OPTIMIZED: Record<string, number> = { C: 3, D: 10 };
const careOp = (drive: string, action: DriveCareOp["action"]): DriveCareOp => ({ name: "driveCare", drive, action });

/**
 * Drive care from the storage map's drive rows: a scan of each demo drive, a retrim of the SSD and a defragment of the
 * hard drive, and TRIM turned back on (the demo laptop has it off). Atlas's hard drive scan finds errors a spot fix mends.
 */
export const demoDriveCareCards: DemoNativeCard[] = [
  {
    key: "driveCare:scan:C", ask: "Scan my drive for errors", asks: /scan .*(drive|ssd|disk).*errors|check .*(drive|ssd|disk) for errors|chkdsk/,
    says: "Windows can check C: for file system errors while you keep working. It only looks and fixes nothing, so there's nothing to undo.",
    title: DRIVE_CARE_WORDS.scan.title("C"), op: careOp("C", "scan"), read: "C: Healthy", values: [], after: "C: Healthy",
  },
  {
    key: "driveCare:scan:D", ask: "", asks: /(?!)/, says: "", title: DRIVE_CARE_WORDS.scan.title("D"), op: careOp("D", "scan"), read: "D: Healthy", values: [], after: "D: Spot fix needed",
  },
  {
    key: "driveCare:retrim:C", ask: "Optimize my SSD", asks: /retrim|optimi[sz]e (my )?ssd/,
    says: "Windows optimizes an SSD by retrimming it: telling the drive which space is free so it stays fast. Your files don't change, so there's nothing to undo.",
    title: DRIVE_CARE_WORDS.retrim.title("C"), op: careOp("C", "retrim"), read: `C: last optimized ${stamp(daysAgo(DEMO_OPTIMIZED.C))}`, values: [], after: `C: last optimized ${stamp(Date.now())}`,
  },
  {
    key: "driveCare:defrag:D", ask: "", asks: /(?!)/, says: "", title: DRIVE_CARE_WORDS.defrag.title("D"), op: careOp("D", "defrag"),
    read: "D: 14% fragmented, Windows suggests optimizing", values: [], after: "D: 1% fragmented, Windows says it doesn't need optimizing",
  },
];

/** TRIM turned back on, from a drive row of a PC where it's off. */
export const demoTrimCard: DemoCard = (() => {
  const recipe = TRIM_ON;
  const cmd = recipeCommand(recipe) as Command;
  return { key: "trim", ask: "Turn TRIM back on", asks: /turn (on|back on) trim|trim (is )?off/, says: "Windows isn't sending TRIM, so your SSD slows down as it fills. This turns it back on; it takes effect after a restart.", title: recipeOf("trim")!.title, cmd, recipe, read: "1", values: [["1", "0"]], after: "0" };
})();

/** Windows' own repair tools, offered from Safety, never from the chat. Each reads what it looks at and can't be undone. */
const repair = (key: "resetWindowsUpdate" | "resetNetwork" | "repairWindowsStore" | "repairSystemFiles", read: string, after: string): DemoCard => {
  const recipe: RecipeStep = { kind: "recipe", id: key, params: {} };
  const cmd = recipeCommand(recipe) as Command;
  return { key, ask: "", asks: /(?!)/, says: "", title: cmd.does, cmd, recipe, read, after, values: cmd.touches.map(() => [null, null]) };
};
export const demoRepairCards: DemoCard[] = [
  repair("resetWindowsUpdate", "Windows Update: running\nBackground downloads: running\nUpdate signatures: running\nDownload folder: there\nSignature folder: there", "Windows Update: running\nBackground downloads: running\nUpdate signatures: running\nDownload folder: made again\nSignature folder: made again"),
  repair("resetNetwork", "Wi-Fi: gets its address automatically\nEthernet: not connected", "Network settings reset. They take effect after a restart."),
  repair("repairWindowsStore", "Windows' file store: ready to check", "No damage found in Windows' file store."),
  repair("repairSystemFiles", "System files: ready to check", "Windows found no damaged system files."),
];

/** Adding Windows' hidden Ultimate Performance plan, which Tune offers on a desktop. */
export const demoUltimateCard: DemoCard = (() => {
  const recipe: RecipeStep = { kind: "recipe", id: "ultimatePlan", params: {} };
  const cmd = recipeCommand(recipe) as Command;
  return { key: "ultimatePlan", ask: "", asks: /(?!)/, says: "", title: "Add the Ultimate Performance plan", cmd, recipe, read: "Balanced (in use)\nHigh performance", values: [[null, "Ultimate Performance"]], after: "Balanced (in use)\nHigh performance\nUltimate Performance" };
})();

/** The steps of the set that stops background apps, which Tune offers from its own page: each a machine policy not set yet. */
export const demoTuneCards: DemoCard[] = setSteps("backgroundApps").map((recipe) => {
  const cmd = recipeCommand(recipe) as Command;
  return { key: recipe.id as DemoCard["key"], ask: "", asks: /(?!)/, says: "", title: `${recipeOf(recipe.id)!.title} off`, cmd, recipe, read: "Not set", values: cmd.touches.map(() => [null, "0"]), after: "0" };
});

/** Every change the Windows settings page offers, for the demo to read, make and undo. menuDelay takes a number, so a few of them. */
const settingChoices = (r: (typeof SETTING_RECIPES)[number]): (string | number)[] =>
  Object.values(r.params).flatMap((p): (string | number)[] => ("values" in p ? p.values : [0, 200, 400]));
let settingCards: DemoCard[] | null = null;
export const demoSettingCards = (): DemoCard[] => (settingCards ??= SETTING_RECIPES.flatMap((r) => settingChoices(r).map((v) => {
  const recipe: RecipeStep = { kind: "recipe", id: r.id, params: { [Object.keys(r.params)[0]]: v } };
  const cmd = recipeCommand(recipe) as Command;
  const before = windowsRead(r), after = recipeWrites(recipe);
  return { key: `setting:${r.id}:${v}` as const, ask: "", asks: /(?!)/, says: "", title: recipeDoes(recipe).replace(/\.$/, ""), cmd, recipe, read: "Not set", values: cmd.touches.map((_, i) => [before[i] ?? null, after[i] ?? before[i] ?? null]), after: String(v) };
})));

/** Removing each Store app the page lists, for the demo. */
let storeAppCards: DemoCard[] | null = null;
export const demoStoreAppCards = (): DemoCard[] => (storeAppCards ??= STORE_APPS.map((app) => {
  const step = storeAppStep(app) as { kind: "command"; cmd: Command };
  return { key: `storeApp:${app.package}` as const, ask: "", asks: /(?!)/, says: "", title: `Remove ${app.title}`, cmd: step.cmd, read: `${app.title}: installed`, values: [["Installed", "Not installed"]], after: `${app.title}: not installed` };
}));
/** The Store apps the demo PC came without, as many do. */
const DEMO_NOT_INSTALLED = new Set(["Microsoft.PowerAutomateDesktop", "MicrosoftCorporationII.MicrosoftFamily", "Microsoft.Copilot"]);

/** What the settings page reads on the demo PC: Windows as it comes, with the demo's own recipe changes that are still made. */
export function demoSettingsRead(changes: { status: string; applied: { step: Step }[] }[]): SettingsRead {
  const read: SettingsRead = new Map(SETTING_RECIPES.map((r) => [r.id, windowsRead(r)]));
  for (const a of STORE_APPS) read.set(`app:${a.package}`, [DEMO_NOT_INSTALLED.has(a.package) ? null : "1.0.0.0"]);
  for (const c of [...changes].reverse()) {
    if (c.status !== "applied") continue;
    for (const a of c.applied) {
      const card = a.step.kind === "command" ? (demoCardByStep(a.step) as DemoCard | undefined) : undefined;
      if (card?.key.startsWith("storeApp:")) read.set(`app:${card.key.slice("storeApp:".length)}`, [null]);
      const recipe = a.step.kind === "command" ? card?.recipe : a.step.kind === "recipe" ? a.step : undefined;
      if (!recipe) continue;
      const now = read.get(recipe.id) ?? [];
      read.set(recipe.id, recipeWrites(recipe).map((v, i) => v ?? now[i] ?? null));
    }
  }
  return read;
}

const stepOf = (c: AnyDemoCard): HelperStep => ("cmd" in c ? { kind: "command", cmd: c.cmd } : { kind: "native", op: c.op });
const touchesOf = (c: AnyDemoCard): Touch[] => ("cmd" in c ? c.cmd.touches : (nativeOps[c.op.name] as NativeRule<NativeOp>).touches?.(c.op) ?? []);
/** Cards the demo made from what a demo PC reads now, like a driver switch, kept so Apply and Undo find them. */
const madeCards: AnyDemoCard[] = [];
export function rememberDemoCard(c: AnyDemoCard): AnyDemoCard {
  madeCards.push(c);
  if (madeCards.length > 200) madeCards.shift();
  return c;
}
const all = (): AnyDemoCard[] => [...demoCards, ...demoNativeCards, ...demoPageCards, ...demoBootCards, ...demoRepairCards, ...demoTuneCards, demoUltimateCard, demoClearTempCard, demoDownloadCard, demoInstallerCard, demoSafeModeCard, ...demoRestoreCards, ...demoDriveCareCards, ...demoWakeCards, ...demoBackupCards, demoTrimCard, ...demoSettingCards(), ...demoStoreAppCards(), ...updateCards.values(), ...madeCards];

let reads = 0;
const expires = () => new Date(Date.now() + 10 * 60_000).toISOString();

const looksOf = (c: AnyDemoCard) => ("look" in c && c.look ? [c.look] : []);

/** What the helper would answer when it previews this card's command. */
export function demoPreview(c: AnyDemoCard, tainted = false, byPerson = false): PreviewReply {
  const verdict = checkStep(stepOf(c), { tainted, looks: looksOf(c), byPerson });
  if (verdict.status === "refused") return { outcome: "refused", verdict };
  return { outcome: "ready", nonce: `demo-${c.key}-${++reads}`, expiresAt: expires(), verdict, read: c.read, touches: touchesOf(c).map((touch, i) => ({ touch, value: c.values[i][0] })) };
}

export function demoProposal(c: AnyDemoCard, id = `demo-${c.key}`): Proposal {
  const preview = demoPreview(c);
  const looks = looksOf(c);
  return { id, title: c.title, steps: ["recipe" in c && c.recipe ? c.recipe : stepOf(c)], tier: preview.outcome === "ready" ? preview.verdict.tier : 3, rows: [], status: "waiting", previews: [preview], ...(looks.length ? { looks } : {}) };
}

const result = (c: AnyDemoCard): RunResult => ({
  before: c.read, after: c.after, output: c.output ?? "", alsoChanged: c.alsoChanged ?? [],
  touches: touchesOf(c).map((touch, i) => ({ touch, before: c.values[i][0], after: c.values[i][1] })),
});

/**
 * The restore point the helper names with a change as its last resort: the one it made, or found, just before it, or
 * none (null) where it made none, as for a tier 1 step or with System Protection off. The DemoClient works out which,
 * from the demo PC's own list; on its own, a card names one made just now.
 */
type PointArg = RestorePoint | null | undefined;
const justNow = (): RestorePoint => ({ seq: 41, name: "Rig: before a change", at: new Date().toISOString() });
const kept = (c: AnyDemoCard, point: PointArg) => {
  const p = point === undefined ? justNow() : point;
  return { id: `undo-${c.key}`, outside: c.alsoChanged ?? [], fingerprint: `demo-${c.key}`, ...(p ? { restorePoint: p } : {}) };
};
export const demoUndoRecord = (c: DemoCard, point?: RestorePoint | null): CommandUndo => ({ kind: "command", script: c.cmd.undo ?? undefined, ...kept(c, point) });
const undoRecord = (c: AnyDemoCard, point: PointArg): HelperUndo => ("cmd" in c ? demoUndoRecord(c, point) : { kind: "native", ...kept(c, point) });

/** The step a demo card proposes. */
export const demoStep = stepOf;

/** What the helper would answer when the person applies this card. */
export function demoApply(c: AnyDemoCard, point?: RestorePoint | null): ApplyReply {
  const preview = demoPreview(c, false, "byPerson" in c && !!c.byPerson);
  if (preview.outcome === "refused") return { outcome: "refused", verdict: preview.verdict };
  if (c.rollsBack) {
    return {
      outcome: "rolledBack", result: result(c),
      sentinels: [{ sentinel: "run", before: "Discord, Steam, OneDrive", after: "Discord, Steam, OneDrive, ctxmenu.exe" }],
    };
  }
  return { outcome: "applied", result: result(c), undo: undoRecord(c, point) };
}

export function demoUndo(c: AnyDemoCard): UndoReply {
  return { outcome: "undone", printed: c.read, left: c.key === "firewall" ? ["The rule itself. The undo script turns it off, and it stays in the firewall's list."] : [] };
}

export const demoCardFor = (question: string) => all().find((c) => c.asks.test(question.toLowerCase()));
export const demoCardByNonce = (nonce: string) => all().find((c) => nonce.startsWith(`demo-${c.key}-`));
export const demoCardByUndo = (id: string) => all().find((c) => `undo-${c.key}` === id);
/** The demo card that proposes this step. */
export const demoCardByStep = (step: HelperStep) => all().find((c) => (step.kind === "command" ? "cmd" in c && c.cmd.run === step.cmd.run : "op" in c && JSON.stringify(c.op) === JSON.stringify(step.op)));
