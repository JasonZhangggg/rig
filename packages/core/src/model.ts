// The PC as the screens see it. Built from real readings by view.ts on the
// desktop, received from the server on the web, or taken from demo data.

import type { BootSummary, BootTime } from "./boot";
import type { ActionCall } from "./actions";
import type { AppGpu, BadSpots, DisplayConnection, FillKind, PowerModeFacts, SensorType } from "./telemetry";
import type { BuildShape, CoolerSeen, Picks } from "./build";
import type { PartEdits } from "./partKinds";
import type { BatteryView } from "./battery";
import type { SecurityFacts } from "./safety";
import type { UnitFacts } from "./sheet/model";

import type { DrivePace } from "./driveLife";
export type Severity = "warn" | "info" | "ok" | "bad";
export type Route = "overview" | "pc" | "chat" | "changes" | "tune" | "windows" | "upgrades" | "games" | "history" | "logs" | "recorded" | "events" | "running" | "performance" | "manuals" | "safety" | "devices" | "sleep" | "apps" | "test" | "web" | "signin" | "settings";

/** One row of a before and after table: [setting, now, after]. */
export type DiffRow = [string, string, string];

export interface Driver {
  installed: string; latest?: string; note: string; url?: string;
  /** Windows runs the card with its own basic driver, because the maker's isn't in (graphicsDriver.ts). */
  basic?: true;
}

export interface Part {
  name: string;
  type: string;
  sub?: string;
  modelSource: "library" | "generic";
  /** Who made it, where the inventory says ("MSI", "ASUS"). Used to look up its manual. */
  maker?: string;
  /** The model as the maker writes it ("MAG B650 TOMAHAWK WIFI"). */
  model?: string;
  dims?: string;
  temp?: number;
  /** Highest temperature seen today. */
  tempMax?: number;
  /** Recorded history from before this moment (epoch ms) is another part's: the PC's drive changed then. See ownHistory. */
  recordedFrom?: number;
  /** The maker's safe limit, when known. */
  limit?: number;
  /** The limit is a cautious figure for parts like this one, not the maker's figure for this part. */
  limitGuess?: boolean;
  load?: number;
  clock?: string;
  /** The processor's base (rated) speed, MHz, when Windows says. Cores boost above it under load. */
  baseMhz?: number;
  fan?: number;
  /** A laptop's dedicated graphics chip is switched off to save power, so it has no reading now. */
  asleep?: boolean;
  /** The graphics card on a PC with more than one graphics chip: its name, to match its readings by (cardChip). */
  chip?: string;
  /** Its temperature, as shown, is hot enough to need a look. Never set for anything else found on the part. */
  warn?: boolean;
  soldered?: boolean;
  /** Memory most likely soldered to the board, though the modules don't say so (solderedMemory). */
  builtIn?: true;
  specs: [string, string][];
  manual: [string, string][];
  driver?: Driver;
  /** The most the graphics card lets itself draw, in watts, and what it comes with when someone changed it. Missing when the driver doesn't say. */
  powerLimit?: { watts: number; usual?: number; /** The last time Rig saw it change: when, in epoch ms, and what it was. */ changed?: { at: number; from: number } };
  /** What Rig read, kept when the person renamed the part (partEdits.ts), so taking their name back shows it again. */
  detected?: { name: string; maker?: string; model?: string };
  /** A part only the person named: Rig doesn't read it. */
  added?: true;
}

/**
 * The reading an issue is about, so the 3D PC can write it beside the part: the figure, where it was read, and what it's
 * measured against. "76 °C in Baldur's Gate 3, usual 71". Temperatures are in °C; the viewer's unit is applied on screen.
 */
export interface IssueFigure {
  value: number;
  unit: "°C" | "%" | "GB";
  /** Where or how it was read, a few words: "in Baldur's Gate 3", "free", "life left". */
  at?: string;
  /** What it's measured against, in the same unit: its usual, its limit. */
  than?: { label: string; value: number };
}

/** The health score's name for crashes, shutdowns and hardware errors. */
export const STABILITY = "Crashes and errors";

export interface Issue {
  id: string;
  severity: Severity;
  title: string;
  body: string;
  action: string;
  part?: string;
  go: Route;
  /** A question to start the chat with when the issue is opened. */
  ask?: string;
  /** The tab of the part to open on My PC, when it's not the usual one. "drives" opens Storage, at what to clear unless `detail` says otherwise. */
  tab?: string;
  /** What to open on that page, where the page shows details in a sheet (Storage: "drive:1" is Windows' disk 1, "big:D" what fills D:). */
  detail?: string;
  /** A dialog that opening the issue shows, in place of the chat or a page: startup, the startup apps list. */
  open?: "startup";
  /** A change that fixes it, shown for review before anything happens. */
  fix?: ActionCall[];
  /** What Rig saw that led here, one plain line each, so the chat (and the person) can check the reasoning. */
  evidence?: string[];
  /** How sure Rig is about the cause: sure when a reading shows it, likely when the signs point to it, possible when it's one of a few causes. */
  confidence?: "sure" | "likely" | "possible";
  /** The reading it's about, when there is one. */
  figure?: IssueFigure;
  /** When it's about something that happened: when the last one was written down, so one marked done comes back when it happens again. */
  at?: number;
  /** What the checks learned that decides which steps come first (helpSteps.ts): what crash codes point at, and what changed just before it began. */
  hint?: { points?: "hardware" | "memory" | "graphics" | "storage" | "driver"; change?: "driver" | "update" | "app" };
}

/** Where a step's button leads: a page, a part's tab, a detail on a page, a dialog, or a change shown on Rig's card. */
export interface HelpLink {
  label: string;
  go?: Route;
  part?: string;
  tab?: string;
  /** A detail of the page it goes to, opened there. */
  detail?: string;
  dialog?: "startup" | "slowLoud" | "netCheck";
  /** One of Rig's own changes, by its recipe. */
  recipe?: { id: string; state: string };
}

/** One thing to do about a problem: what, why or how in a sentence or two, and the button to what Rig already has for it. */
export interface IssueStep { id: string; title: string; detail: string; open?: HelpLink }

export interface Stat { label: string; value: number; unit: string; note: string; warn?: boolean }

export interface HealthPart { label: string; value: number; note: string; sev: Severity }

export interface FanReading {
  label: string; rpm: number;
  /** The fastest Rig has seen it turn today, in rpm. Not its rated top speed, which a PC doesn't report. */
  max: number;
  /** The duty the board or card sets it to, in percent, when a control reading sits beside it. */
  duty?: number;
  /** On the graphics card, which runs its own fans. */
  card?: true;
}
export interface StorageSlice { label: string; gb: number }

/** One share of a drive: a kind of thing Rig sized, what it couldn't sort (other), or free space. */
export interface DriveFill {
  kind: FillKind | "other" | "free";
  label: string;
  gb: number;
  /** The biggest things in it, largest first. A game names the launcher that keeps it ("steam", "epic", "xbox", "gog"), where the helper knows. */
  top?: { name: string; gb: number; launcher?: string }[];
}

/** One physical drive for the storage map: what fills it and how healthy it is, from drives.ts. */
export interface DriveMap {
  /** The drive's model, or "Other drives" for volumes Rig couldn't place on a drive. The person's name for it once they gave one. */
  model: string;
  /** The model Rig read, kept when the person renamed the drive (partEdits.ts). */
  detectedModel?: string;
  media: "nvme" | "ssd" | "hdd" | "unknown";
  /** Its whole size in File Explorer's units (1024³ bytes), like usedGb and freeGb. */
  sizeGb: number;
  /** The size on its box, in gigabytes of 10⁹ bytes, when Rig knows the drive. */
  soldGb?: number;
  /** Its volumes as Windows names them ("C: Windows"). */
  volumes: string[];
  /** Windows is on it. */
  system: boolean;
  usedGb?: number;
  freeGb?: number;
  /** Largest first, other and free last. Just used and free until a folder scan finishes. */
  fills: DriveFill[];
  /** When the folder sizes were measured (ISO), and whether a measurement is running now. */
  scannedAt?: string;
  scanning?: boolean;
  /** The verdict in a few words and how worried to be. */
  health: { sev: Severity; text: string };
  lifeLeft?: number;
  writtenTb?: number;
  readTb?: number;
  powerOnHours?: number;
  /** Times it was turned on, and times it lost power without shutting down, where the drive counts them. */
  powerCycles?: number;
  unsafeShutdowns?: number;
  errors?: number;
  /** A hard drive's counts of spots that went bad (smart.ts). */
  badSpots?: BadSpots;
  /** Windows' disk number, which findings about one drive name it by. */
  disk?: number;
  temp?: number;
  /** What Windows couldn't tell Rig about this drive, one plain line each. */
  unknown: string[];
  /** On a USB cable, outside the case, so the 3D view leaves it out. */
  external?: boolean;
  /** An NVMe drive's PCI Express link, now and at most. Missing from older helpers and for SATA drives. */
  link?: PciLink;
  /** A new drive Windows sees that isn't set up yet (Disk.blank), with its disk number: the storage map offers to set it up. */
  blank?: { disk: number; serial: string; bytes: number; style: "raw" | "gpt" | "mbr" };
  /** An Intel Optane Memory module on its own ("module"), or a drive Optane speeds up, as Windows lists the pair ("paired"). */
  optane?: "module" | "paired";
}

/** One way to use an Optane Memory module, each a button that asks the chat for the steps. */
export type OptaneOption = "setup" | "off" | "extra";

/** What Rig knows about the PC's Intel Optane Memory module (optane.ts), for the storage map and the chat. */
export interface OptaneView {
  /** "Intel Optane Memory M10 16 GB". */
  module: string;
  /** Windows' disk number while it shows on its own, and its size in File Explorer's units. */
  disk?: number;
  sizeGb?: number;
  /** "on": Windows lists the pair, so it's speeding up a drive. "off": it's a drive of its own. "unknown": Rig can't tell. */
  state: "on" | "off" | "unknown";
  /** The drive it speeds up, as Windows names the pair, and that drive's letters. */
  accelerating?: { name: string; volumes: string[]; hdd: boolean };
  /** The board's SATA controller mode (acceleration needs "raid"), its driver, and Intel's apps by name. */
  mode: "raid" | "ahci" | "unknown";
  driver?: { service: string; version?: string; intel: boolean };
  apps: string[];
  /** The helper sent no storage read (an older Rig), so mode, driver and apps aren't known. */
  unread?: true;
  /** SATA drives inside the PC it could speed up. */
  candidates: { name: string; media: "ssd" | "hdd"; volumes: string[]; system: boolean }[];
  /** Windows' own drive, and whether Optane can speed it up (only a SATA drive). */
  windows?: { name: string; media: DriveMap["media"]; canSpeedUp: boolean };
  /** An Intel processor; Optane acceleration needs an Intel board. */
  intel: boolean;
  /** What it means for this PC. */
  verdict: { tone: "ok" | "info" | "warn"; text: string };
  /** The buttons to show, first the likeliest. */
  options: OptaneOption[];
}

export interface PC {
  id: string;
  name: string;
  kind: "tower" | "laptop";
  accent: string;
  nickname: string;
  os: string;
  health: number;
  /** The game in front at the last reading, by history's own rule (gameInFront). Missing: none. */
  game?: string;
  /** ISO time of the last reading or sync. */
  seenAt?: string;
  /** Set while the readings have stopped coming in: when the last one was taken (ISO). What's shown is from then, not now. */
  pausedSince?: string;
  lastSync: string;
  online: boolean;
  summary: string;
  stats?: Stat[];
  issues?: Issue[];
  breakdown?: HealthPart[];
  fans?: FanReading[];
  storage?: { slices: StorageSlice[]; totalGb: number };
  /** Each drive with what fills it and its health, for the storage map. */
  drives?: DriveMap[];
  /** How much each drive was written to lately, by its disk number, once Rig has seen two weeks of it (driveLife.ts). */
  drivePace?: Record<string, DrivePace>;
  /** The PC's Intel Optane Memory module, when it has one (optane.ts). */
  optane?: OptaneView;
  model?: { source: "library" | "generic"; label: string };
  parts?: Record<string, Part>;
  /** Windows settings Rig can switch, as they are now. */
  settings?: PCSettings;
  /** What the helper last read about updates, virus protection, the firewall and backup (safety.ts), with when it read it. */
  security?: SecurityFacts;
  /** ISO date the person last cleaned the dust out, if they told Rig. */
  cleanedAt?: string;
  /** The models the person picked for parts Windows can't name, like which graphics card it is (build.ts). */
  picks?: Picks;
  /** The names the person gave parts and the parts they added (partEdits.ts), already applied to parts and drives. */
  edits?: PartEdits;
  /** Problems that started while Rig was watching and are still going on, from alerts.ts. */
  alerts?: Alert[];
  /** Every sensor the parts report, as they read at seenAt. */
  readings?: Reading[];
  /** The sensors of the other graphics chip, like the one built into the processor, each with its `unit`. Kept out of `readings`, so they never count as the card's. */
  otherReadings?: Reading[];
  /** The shape of each part for the 3D view, from build.ts. Missing: a typical tower. */
  build?: BuildShape;
  /** What the sensors show of a desktop's processor cooler (build.ts coolerSeen). Missing: nothing reports it, as on most PCs. */
  cooler?: CoolerSeen;
  /** What Windows says is plugged into the motherboard, for the board's slot usage (boardUsage.ts). Desktops only. */
  board?: BoardFacts;
  /** The screens Windows shows, with how each one connects, for the graphics card's outputs (gpuPorts.ts). */
  displays?: DisplayLink[];
  /** The graphics card's PCI subsystem vendor and id, which tell its maker and exact model. Missing from older helpers. */
  gpuSubsys?: { vendor: string; id?: string };
  /** Every graphics chip Windows lists, the processor's own included, with its driver: a laptop's driver rows come from these. */
  graphics?: GraphicsChip[];
  /** A laptop's battery: how long it lasts, what drained it today and ways to stretch it (battery.ts). Missing on desktops. */
  battery?: BatteryView;
  /** Every fact the helper read of each part (sheet/), a unit for each graphics chip, stick, drive and screen. Missing: not read yet, or an older helper. */
  units?: UnitFacts[];
  /** In an upload: which read `units` are from. Without `units` beside it, they're the ones the account already has (SyncReply.keepsUnits). */
  unitsId?: string;
  /** The helper is reading them for the first time, so what isn't in `units` yet is on its way rather than missing. */
  unitsReading?: true;
}

/** A graphics chip as Windows lists it. */
export interface GraphicsChip {
  /** "Intel Arc Graphics", "NVIDIA GeForce RTX 4060 Laptop GPU". */
  name: string;
  /** Who makes the chip and its driver: "Intel", "AMD" or "NVIDIA". Missing for anyone else. */
  maker?: string;
  /** The driver version Windows reports, like "32.0.101.6078". */
  driver?: string;
  /** The date the maker gave that driver, "Oct 22, 2026". Not the day it was installed. */
  driverDate?: string;
  /** Windows runs it with its own basic driver: the maker's isn't in, so there is no `driver`. */
  basic?: true;
  /** Device Manager's problem code, when Windows can't run the chip (chipProblem). */
  problem?: number;
  /** Built into the processor. */
  integrated: boolean;
}

/** One screen and where it's plugged in, as far as Windows can say. */
export interface DisplayLink {
  name: string;
  width: number; height: number; refreshHz: number;
  /** The fastest refresh rate Windows offers for it at this resolution. Missing: an older Rig didn't say. */
  maxRefreshHz?: number;
  /** The kind of plug on the computer's side. Missing: Windows (or an older Rig) didn't say. */
  connection?: DisplayConnection;
  /** True on the graphics card, false on the processor's own graphics (the motherboard's ports). Missing: not known. */
  onCard?: boolean;
}

/** A PCI Express link: lanes (x16, x8) and generation (4 for PCIe 4.0), now and at most. A card at rest may drop to a lower generation. */
export interface PciLink { lanes: number; maxLanes: number; gen?: number; maxGen?: number }

/** What Windows tells Rig about the things on a motherboard. Anything it can't see (front panel, USB and RGB headers) isn't here. */
export interface BoardFacts {
  /** Memory sticks, each with the slot Windows says it's in ("DIMM_A2"), when it says. */
  memory: { slot?: string; gb: number; mts?: number; maker?: string; partNumber?: string }[];
  /** How many memory slots Windows says the board has. */
  memorySlots?: number;
  /** Drives, by how they connect. system: the drive Windows runs from. external: on a USB cable, not on the board. */
  drives: { model: string; media: "nvme" | "ssd" | "hdd" | "unknown"; sizeGb: number; system?: boolean; external?: boolean }[];
  /** The graphics card in a slot; missing with only the processor's own graphics. */
  gpu?: string;
  /** The graphics card's PCI Express link: lanes it runs on now and the most it can use. Missing from older helpers. */
  gpuLink?: PciLink;
  /** The board's own fan inputs, by sensor id, so a reading shows which are spinning. */
  fans: { id: string; name: string }[];
  /** The BIOS the board runs, and when it was made ("Mar 2026"), when Windows says. */
  bios?: { version: string; date?: string };
}

/** What a PC reads moment to moment: these change with nearly every reading. */
export type LivePCKey = "health" | "game" | "seenAt" | "pausedSince" | "lastSync" | "online" | "stats" | "breakdown" | "fans" | "alerts" | "readings" | "otherReadings" | "drives" | "battery";
export type LivePartKey = "temp" | "tempMax" | "load" | "clock" | "fan" | "warn";
/** A row of a part's specs that is a live reading (memory in use, power drawn, a fan's speed), not a fact about the part. */
export const liveSpec = ([label, value]: [string, string]) => label === "In use" || label === "Power draw" || label === "Drawing now" || / rpm$/.test(value);
/** A part without its live readings, its specs included. */
export type StillPart = Omit<Part, LivePartKey>;
/** A PC without its live readings: its name, parts, issues and settings, for screens that show nothing live. */
export type StillPC = Omit<PC, LivePCKey | "parts"> & { parts?: Record<string, StillPart> };

/** The kinds of alert Rig raises. Each one can be turned off on a device. */
export type AlertKind = "too-hot" | "fan-stopped" | "drive-full" | "drive-wearing" | "hotter-than-usual" | "stopped" | "drive-failing" | "protection";

/** Something that went wrong and is still going on, worth telling the person about even when they aren't looking. */
export interface Alert {
  /** Stable for one source of trouble, such as "too-hot:gpu", so the same problem keeps the same id. */
  id: string;
  kind: AlertKind;
  /** The part it's about, as a key of PC.parts. */
  part: string;
  severity: Extract<Severity, "warn" | "bad">;
  title: string;
  detail: string;
  /** ISO time the problem started. */
  since: string;
  /** A question to start the chat with when the alert is opened. */
  ask?: string;
  /** Ids of issues that say the same thing, left out wherever this alert shows. For a crash, a failing drive or protection that's off, the issue has more to say, so its row stands in for the alert's (alertIssue). */
  covers?: string[];
  /** The reading it's about, when there is one. */
  figure?: IssueFigure;
}

export interface PCSettings {
  gameMode: boolean;
  visualEffects: "auto" | "appearance" | "performance" | "custom";
  powerPlans: { guid: string; name: string; active: boolean }[];
  startupOn: number;
  /** The processor's speed cap, plugged in and on battery, in percent. Older views don't have it. */
  maxProcessorState?: { ac: number; dc: number };
  /** Windows' power mode and Battery saver, where the helper reads them. */
  powerMode?: PowerModeFacts;
  /** Windows' graphics preference per app, by program file name in lower case, where the helper reads them. */
  gpuPreferences?: Record<string, AppGpu>;
  /** Every app that starts with Windows, in Windows' order. Older views don't have it. */
  startup?: StartupAppView[];
  /** A work or school manages this PC, so Rig leaves its policies alone. */
  managed?: true;
  /** How long Windows usually takes to start, where Windows timed its starts (boot.ts). */
  boot?: BootSummary;
  /** The starts Windows timed, newest first, to compare before and after a change (measure.ts). */
  boots?: BootTime[];
}

/** One app that starts with Windows, as the PC view carries it: no command, which can hold paths in the person's folders. */
export interface StartupAppView {
  name: string;
  enabled: boolean;
  /** user: starts for this account. machine: for everyone on the PC. */
  scope: "user" | "machine";
}

/** How long one HistoryPoint covers. The desktop records one per window; insights read them back on this grid. */
export const HISTORY_WINDOW_MS = 10 * 60_000;

/** One window of a PC's history: the highest readings in it and what it was doing. */
export interface HistoryPoint {
  /** Milliseconds since epoch. */
  t: number;
  cpu: number | null;
  gpu: number | null;
  /** A game or heavy load was running. */
  busy: boolean;
  /** The fastest fan in the window, in rpm. Null when no fan reported a speed; missing on points recorded before Rig kept it. */
  fan?: number | null;
  /** The fastest of the board's fans, leaving out the graphics card's, which answer its heat and not the processor's. Missing on points recorded before Rig kept it. */
  boardFan?: number | null;
  /** The game in the foreground for most of the window. Null when none ran; missing on points recorded before Rig kept it. */
  game?: string | null;
  // Each part's own readings. Missing on points recorded before Rig kept them, null when the part didn't report one.
  /** How hard the processor worked, averaged over the window, in percent. */
  cpuLoad?: number | null;
  /** How hard the graphics card worked, averaged over the window, in percent. */
  gpuLoad?: number | null;
  /** Memory in use, averaged over the window, in percent. */
  mem?: number | null;
  /** The temperature of the PC's drive (mainDrive), in °C. Points from before Part.recordedFrom are another drive's. */
  drive?: number | null;
  /** The motherboard, in °C. */
  board?: number | null;
  // A laptop's battery. Missing on PCs without one and on points recorded before Rig kept them.
  /** Charge left at the end of the window, in percent. */
  batt?: number | null;
  /** Watts drawn from the battery, averaged over the readings on battery. Null when it was plugged in all window. */
  drain?: number | null;
  /** The apps that kept the processor busy while on battery (program names, busiest first). Kept on this PC only; the account doesn't store them. */
  apps?: string[];
}

/** The readings a HistoryPoint holds, each a line a chart can draw. */
export type HistoryKey = "cpu" | "gpu" | "fan" | "cpuLoad" | "gpuLoad" | "mem" | "drive" | "board";

/** What a reading measures, so it's shown with the right unit and scale. */
export type ReadingUnit = "temp" | "percent" | "rpm";

/** One sensor as it reads now, with the lowest and highest Rig has seen, filed under the part it belongs to. */
export interface Reading {
  id: string;
  /** The part it's about, as a key of PC.parts. */
  part: string;
  name: string;
  type: SensorType;
  value: number | null;
  min?: number | null;
  max?: number | null;
  /** What it says, for a "state" sensor, which answers in words ("Power limit"). `value` is then only a number behind them. */
  text?: string;
  /** Which chip or drive it's on, by its own name, where the part has several. */
  unit?: string;
}

export interface Upgrade { part: string; title: string; fit: "fits" | "check" | "no" | "later"; detail: string; gain: string; price: string }

export interface Game {
  id: string;
  name: string;
  res: string;
  /** Measured frame rates, if the game has been played with Rig open. */
  now?: { avg: number; low: number };
  tuned?: { avg: number; low: number };
  settings: DiffRow[];
  measured: string;
}
