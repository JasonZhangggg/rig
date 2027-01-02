// What the Windows helper (helper/RigHelper) reports. These shapes are the
// contract between the C# helper, the Rust core and the UI, so change them in
// all three places at once. The helper writes JSON with camelCase names.

import type { SecurityFacts } from "./safety";
import type { PciLink } from "./model";
import type { BootTime } from "./boot";
import type { ManagedBy } from "./shorthands/policy";

export type PCKind = "tower" | "laptop";

/** What NVIDIA's driver says of its card's limits. Each is left out when the card doesn't answer. */
export interface CardLimits { maxC?: number | null; slowdownC?: number | null; powerW?: number | null; defaultPowerW?: number | null }

export interface Inventory {
  machine: {
    /** Stable id for this PC, from the Windows machine GUID (hashed). */
    id: string;
    hostname: string;
    manufacturer: string;
    model: string;
    kind: PCKind;
    os: { name: string; version: string; build: string };
  };
  cpu: { name: string; cores: number; threads: number; maxClockMhz?: number };
  gpus: { name: string; vendor: "nvidia" | "amd" | "intel" | "other"; /** PCI subsystem vendor and id ("1da2", "e445"): the card's maker and its exact model. Missing from older helpers. */ subsysVendor?: string; subsysId?: string; vramMb?: number; driverVersion?: string; /** The date the maker gave the driver, not the day it was installed. */ driverDate?: string; /** Windows runs it with its own basic driver, because the maker's isn't in. The version and date are left out then. Missing from older helpers. */ basicDriver?: boolean; /** Device Manager's problem code, when Windows can't run it. Missing when it works, and from older helpers. */ problem?: number; integrated: boolean; /** Its PCI Express link. Missing from older helpers and where Windows doesn't say. */ link?: PciLink; /** Whether it can schedule its own work, and does now, as Windows' graphics kernel says (GpuScheduling.cs). Missing from older helpers and where Windows doesn't say. */ scheduling?: { supported: boolean; on: boolean } | null; /** An NVIDIA card's own limits, from NVIDIA's driver (Nvml.cs): the hottest it's made to run, where it slows itself down, °C, and its power limit now against the one it comes with, W. Missing for other cards, from older helpers and where the driver doesn't say. */ limits?: CardLimits | null }[];
  board: { manufacturer: string; product: string; biosVersion: string; biosDate?: string };
  memory: {
    totalMb: number; slotsTotal?: number;
    modules: {
      manufacturer?: string; partNumber?: string; capacityMb: number; speedMhz?: number; slot?: string;
      /** Windows' FormFactor for the module (8 a DIMM stick, 12 a SO-DIMM stick, 9, 14, 21 and 22 chips on the board). Missing from older helpers and when Windows doesn't say. */
      formFactor?: number;
      /** The SMBIOS memory type (26 DDR4, 34 DDR5, 27 to 30 and 35 the low-power LPDDR kinds). Missing from older helpers and when Windows doesn't say. */
      smbiosType?: number;
    }[];
  };
  disks: Disk[];
  volumes: Volume[];
  /** The SATA controller's mode and Intel's storage apps, for Intel Optane Memory (optane.ts). Missing from older helpers. */
  storage?: StorageSetup;
  battery?: { designWh?: number; fullWh?: number; cycles?: number };
  displays: {
    name: string; width: number; height: number; refreshHz: number; maxRefreshHz: number; primary: boolean;
    /** The kind of plug on the computer's side, from Windows' display paths. Missing from older helpers. */
    connection?: DisplayConnection;
    /** Windows' name for the graphics that drive this screen ("NVIDIA GeForce RTX 4070 SUPER", "AMD Radeon(TM) Graphics"). Missing from older helpers. */
    gpu?: string;
  }[];
}

/** How the board's SATA controller runs, as Windows lists it (helper StorageMode.cs). */
export interface StorageSetup {
  /** "raid": RAID or Intel RST Premium mode, which Optane acceleration needs. "ahci": Windows' usual mode. */
  mode: "raid" | "ahci" | "unknown";
  /** The controller's name in Device Manager ("Standard SATA AHCI Controller"). */
  controller?: string;
  /** Its driver's Windows service: storahci (Windows' own), or Intel's iaStorAC, iaStorAVC, iaStorVD or iaStorA. */
  driver?: string;
  driverVersion?: string;
  /** Intel's storage apps installed: "oms" Optane Memory and Storage Management, "rst" the older RST app, "optane" the older Optane Memory app. */
  apps?: ("oms" | "rst" | "optane")[];
}

export interface Disk {
  model: string;
  sizeGb: number;
  media: "nvme" | "ssd" | "hdd" | "unknown";
  /** Life left, as the drive reports it (NVMe "Percentage Used", or Windows' wear counter). */
  healthPercent?: number;
  writtenTb?: number;
  /** Windows' own verdict from the drive's self-test (SMART). Missing from helpers before 0.1.5. */
  status?: "healthy" | "warning" | "unhealthy";
  /** Windows' disk number, which volumes point at. Missing from helpers before 0.1.8. */
  number?: number;
  /** Hours the drive has been powered on, from Windows' reliability counters (admin only). */
  powerOnHours?: number;
  /** Read and write errors the drive couldn't correct, from the same counters. */
  errors?: number;
  /** On a USB cable, outside the case. Missing from helpers before 0.2.10. */
  external?: boolean;
  /** An NVMe drive's PCI Express link: lanes and generation now and at most. Missing from older helpers. */
  link?: PciLink;
  /** Data read over its life, in TB (10^12 bytes), as the drive counts it. Missing from older helpers. */
  readTb?: number;
  /** A SATA drive's own SMART attributes, raw, for smart.ts to decode (admin only). Missing from older helpers. */
  smart?: SmartAttribute[];
  /** An NVMe drive's controller's PCI vendor id, lower case ("1bb1"), which names its maker. Missing from older helpers. */
  pciVendor?: string;
  /** Times it was turned on, and times it lost power without shutting down, decoded from `smart` (smart.ts). */
  powerCycles?: number;
  unsafeShutdowns?: number;
  /** A hard drive's own counts of spots on its disks that went bad, decoded from `smart` (smart.ts). Missing on SSDs. */
  badSpots?: BadSpots;
  /**
   * A drive Windows sees that isn't set up: never set up (RAW), or set up with no partitions (a reserved one Windows made
   * aside), and not the drive Windows starts from. `serial` pins it for the diskSetup op; `bytes` is its exact size.
   * Missing from older helpers, and for every drive that holds anything.
   */
  blank?: { serial: string; bytes: number; style: "raw" | "gpt" | "mbr" };
}

/** One SMART attribute as the drive reports it: its number, normalized current and worst values, and the raw counter. */
/** What a hard drive counts about spots on its disks that went bad. */
export interface BadSpots {
  /** Moved to spare room, for good (SMART 5). A few are normal with age. */
  moved: number;
  /** Hard to read, waiting to be moved or cleared (197), and the ones it couldn't read when it last checked itself (198). */
  waiting: number;
  unreadable: number;
  /** Reads it gave up on over its life (187), where it counts them. */
  failedReads: number;
  /** How many more of each since `since` (ms), when any went up in the last month, and on how many days (smart.ts `spotHistory`). */
  grew?: { moved: number; waiting: number; failedReads: number; since: number; days: number };
}

export interface SmartAttribute {
  id: number;
  current: number;
  worst: number;
  raw: number;
}

export interface Volume {
  letter: string;
  label?: string;
  sizeGb: number;
  freeGb: number;
  /** The disk number of the drive it's on (Disk.number). Missing from helpers before 0.1.8, and for a volume spread over several drives. */
  disk?: number;
  /** Its file system as Windows names it: NTFS, exFAT, FAT32 or ReFS. Missing from older helpers. */
  fs?: string;
}

/** What Rig sorts a drive's used space into. Whatever isn't counted is "other" on screen. */
export type FillKind = "windows" | "apps" | "games" | "files" | "system";

/**
 * What fills each volume, from the helper's folder scan (`storage`). The scan walks folders at low priority in the
 * background and is kept on disk for a day, so asking only returns what it last found and, if that's stale, starts another.
 */
export interface StorageScan {
  /** When the last scan finished, ms since 1970. Missing: none has finished yet. */
  at?: number;
  /** A scan is running now. */
  running: boolean;
  /** Every installed game by name, from the launchers' own lists. Missing from an older helper, or until the next scan. */
  games?: string[];
  volumes: {
    letter: string;
    fills: { kind: FillKind; gb: number; /** The biggest things in it (games by name, your folders), largest first, at most five. A game names the launcher that keeps it, where the helper knows. */ top?: { name: string; gb: number; launcher?: string }[] }[];
  }[];
}

/**
 * How a screen connects, as Windows reports it. Windows says the kind of plug (HDMI, DisplayPort), not which
 * of a card's several plugs of that kind. usb-c is DisplayPort carried over a USB-C or Thunderbolt port.
 */
export type DisplayConnection = "hdmi" | "displayport" | "usb-c" | "dvi" | "vga" | "internal" | "wireless" | "other";

export type HardwareKind = "cpu" | "gpu" | "board" | "memory" | "storage" | "battery" | "psu" | "cooler" | "network" | "other";
/**
 * What a sensor measures, and so its unit: temperature °C, load, level and control %, fan rpm, clock MHz, power W, voltage V,
 * data GB, throughput bytes a second, current A, energy mWh, flow liters an hour, humidity %, noise dBA,
 * frequency Hz, factor a plain number (a ratio, a count), timespan seconds, conductivity µS/cm. state is in words
 * (Sensor.text), its value only a number that changes when the words do. Older helpers send only the first eleven.
 */
export type SensorType = "temperature" | "load" | "fan" | "clock" | "power" | "voltage" | "data" | "level" | "control" | "throughput" | "current"
  | "state" | "energy" | "flow" | "humidity" | "noise" | "frequency" | "factor" | "timespan" | "conductivity";

export interface Sensor {
  /** Unique within a PC, e.g. "/amdcpu/0/temperature/2". */
  id: string;
  hw: HardwareKind;
  hwName: string;
  type: SensorType;
  name: string;
  value: number | null;
  min?: number | null;
  max?: number | null;
  /** What it says, for one that answers in words ("Power limit"): what holds the graphics card's speed, or the processor's. */
  text?: string;
}

export interface Snapshot {
  /** Milliseconds since epoch. */
  at: number;
  sensors: Sensor[];
  /** Name of the foreground game, when one is running. */
  game?: string | null;
  /** False when the helper runs without admin rights and some sensors are missing. */
  elevated: boolean;
  /** PawnIO, the driver processor temperatures and board fans are read through. Missing from helpers before 0.1.2. */
  driver?: { installed: boolean; version?: string | null };
  /** Changes when a graphics driver does, at most half a minute after. Only ever compared with the one before. Missing from older helpers. */
  graphics?: string;
}

/** What reading the sensors costs (Sensors.cs Cost): snapshots since it was last asked, how long one takes, how much of one core they kept busy, and the slowest parts. */
export interface SnapshotCost { snapshots: number; ms: number; worstMs: number; corePercent: number; parts: { name: string; ms: number; cpuMs: number; everyMs: number }[] }
export const costWords = (c: SnapshotCost): string => `${c.snapshots} snapshots of ${c.ms} ms, ${c.worstMs} ms at most, ${c.corePercent}% of one core; slowest: ${c.parts.map((p) => `${p.name} ${p.ms} ms (${p.cpuMs} of work) every ${+(p.everyMs / 1000).toFixed(1)} s`).join(", ")}`;

/** Settings Rig can read and change, read from the PC on request. */
/** Windows 11's power mode: Best power efficiency, Balanced or Best performance. */
export type PowerMode = "efficiency" | "balanced" | "performance";
export interface PowerModeFacts { ac: PowerMode; dc: PowerMode; /** Battery saver (Energy saver on newer Windows 11) is on now. */ saver: boolean }
/** An app's graphics preference as Windows stores it: auto is "Let Windows decide", saving the built-in chip, high the graphics card. */
export type AppGpu = "auto" | "saving" | "high";

export interface SystemFacts {
  powerPlans: { guid: string; name: string; active: boolean }[];
  startupApps: { name: string; command: string; enabled: boolean; scope: "user" | "machine" }[];
  gameMode: boolean;
  visualEffects: "auto" | "appearance" | "performance" | "custom";
  maxProcessorState: { ac: number; dc: number };
  /** Windows' power mode (Settings > System > Power), plugged in and on battery, and whether Battery saver is on. Missing from older helpers. */
  powerMode?: PowerModeFacts;
  /**
   * Windows' graphics preference per app (Settings > System > Display > Graphics), by the program's file name in lower
   * case: only the apps that have one. Missing from older helpers.
   */
  gpuPreferences?: Record<string, AppGpu>;
  /** Windows updates, virus protection, the firewall and backup (safety.ts). Missing from helpers before it was read. */
  security?: SecurityFacts;
  /** How a work or school manages this PC, or null when none does or Windows didn't say. Missing from older helpers. */
  managed?: ManagedBy | null;
  /** How long the last starts took, newest first, from Windows' own records (boot.ts). Missing from older helpers, and until the first read. */
  boots?: BootTime[];
}

/** Pick the first sensor that matches, by hardware, type and a name test. */
export function findSensor(s: Snapshot | null | undefined, hw: HardwareKind, type: SensorType, name?: RegExp): Sensor | undefined {
  return s?.sensors.find((x) => x.hw === hw && x.type === type && x.value !== null && (!name || name.test(x.name)));
}

/**
 * A reading of the PC's own memory. LibreHardwareMonitor reports Windows' virtual memory (the memory and the page file
 * together) as memory too, with the same sensor names and listed first, so findSensor would read that instead: more in
 * use than the PC has.
 */
export function ramSensor(s: Snapshot | null | undefined, type: SensorType, name: RegExp): Sensor | undefined {
  return s?.sensors.find((x) => x.hw === "memory" && x.type === type && x.value !== null && name.test(x.name) && !/virtual/i.test(x.hwName) && !/virtual/i.test(x.name));
}
