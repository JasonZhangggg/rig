// Drivers: which driver each device uses, when it changed, and the older versions still in Windows' driver store, as
// the helper reads them when My PC's Devices tab or the graphics card's page opens (helper/RigHelper/Drivers.cs). Only
// devices with a maker's driver (an oemNN.inf in the store) are listed: Windows' own inbox drivers have no older versions
// to go back to.
//
// Two native ops change drivers, both through the usual card (read first, approve, restore point, undo):
//   driverVersion  switches one device to a driver package already in the driver store, the way Device Manager's Roll Back
//                  Driver and Have Disk do (DiInstallDevice with that one .inf). Undo switches back to the one it used.
//   driverCleanup  removes old versions no device uses (SetupUninstallOEMInf without force, so Windows itself refuses one a
//                  device still uses), and, unless the person says not to, first keeps a copy in Rig's own folder so Undo
//                  can add them back.
// Nothing here downloads a driver: every version shown is one Windows already has.
//
// A driver that changed in the days before new crashes is linked to them (changedBeforeCrashes), from the same incidents
// the Logs page shows, and Roll back is offered there.

import type { NativeRule } from "./change";
import type { CrashCausesView } from "./crashCauses";
import { incidents, type IncidentKind } from "./incidents";
import type { PCEvent } from "./recordings";

// ----- What the helper reads -----

/** One driver package in Windows' driver store, by the name Windows published it under. */
export interface DriverPackage {
  /** The published name: "oem45.inf". */
  inf: string;
  /** The maker's own file name: "nv_dispi.inf". Usually the same for every version, but not always (fits). */
  original: string;
  /** Windows' version of it: "32.0.15.6590". */
  version: string;
  /** The date the maker gave it, "2026-10-22". */
  date: string;
  provider: string;
  /** Windows' device class it's for: "Display", "Net". */
  class: string;
  /** What its files take up in the driver store. */
  bytes?: number;
  /** A device, plugged in or remembered, uses it. */
  inUse: boolean;
  /**
   * The packages in use whose device Windows would also take this one for, though the maker named the file differently:
   * NVIDIA's own installer and Windows Update don't name theirs alike. Missing when there's none, and from older helpers.
   */
  fits?: string[];
}

/** One time Windows set a device up with a driver, from its own logs. */
export interface DriverChange { at: number; version: string; inf?: string }

/** A device and the driver it uses, with every other version of that driver still in the store. */
export interface DeviceDriver {
  /** Windows' device instance id. */
  device: string;
  name: string;
  class: string;
  /** The package it uses now. */
  current: DriverPackage;
  /** Every other version of the same driver in the store, newest first. */
  others: DriverPackage[];
  /** When Windows set the device up with each driver, newest first. */
  history: DriverChange[];
  /** How many devices use the same package: Rig switches a driver only for a package one device uses. */
  shared: number;
  /**
   * When Windows last installed a driver for the device, by its own date. A big Windows update sets devices up again, so it
   * can be later than the day this driver first went in: installedAt asks the logs first. Missing from older helpers.
   */
  installed?: number;
  /** Device Manager's problem code, when Windows can't run the device (problemWords). Missing when it works, and from older helpers. */
  problem?: number;
  /** Rig couldn't read the package itself, so the version is what Windows says of the device, and older ones aren't known. */
  unread?: true;
}

export interface DriversRead {
  at: number;
  devices: DeviceDriver[];
  /** Every maker's package in the store. */
  packages: DriverPackage[];
  /** Sound, network and Bluetooth hardware that runs on a driver Windows brought itself. Missing from older helpers. */
  windows?: { device: string; name: string; class: string }[];
}

export type DriversReply =
  | { kind: "done"; read: DriversRead }
  /** elsewhere: it reads from the Rig app on that PC. update: this PC's helper is too old to read drivers. */
  | { kind: "unsupported"; reason: "elsewhere" | "update" };

const INF = /^oem\d{1,5}\.inf$/;
const VERSION = /^\d{1,5}(\.\d{1,5}){1,3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const infOf = (v: unknown) => { const s = text(v, 20).toLowerCase(); return INF.test(s) ? s : ""; };

/** Two Windows versions compared part by part: below 0 when a is older. */
export function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

const newestFirst = (a: DriverPackage, b: DriverPackage) => compareVersions(b.version, a.version) || b.date.localeCompare(a.date);
/** "Intel Corporation" and "Intel" are one maker: the first word of the name. */
const makerWord = (provider: string) => /[a-z0-9]+/i.exec(provider)?.[0].toLowerCase() ?? "";
/** Two versions of one driver: the same file name from the same maker, or another name that Windows takes for the same device. */
const sameDriver = (a: DriverPackage, b: DriverPackage) => a.class.toLowerCase() === b.class.toLowerCase()
  && ((a.original === b.original && a.provider.toLowerCase() === b.provider.toLowerCase())
    || (makerWord(a.provider) === makerWord(b.provider) && !!(a.fits?.includes(b.inf) || b.fits?.includes(a.inf))));

/** What an .inf calls its maker by a name it gives elsewhere in the file: "%NVIDIA%". A helper that couldn't look the name up sent it as it is. */
const TOKEN = /%[^%]*%/;
const UNKNOWN_MAKER = "Unknown maker";

/** A maker's or class's name with no %name% left in it: a graphics maker's own, which its token carries, else nothing. */
function plainMaker(v: unknown): string {
  const s = text(v, 60);
  if (!TOKEN.test(s)) return s;
  return /nvidia/i.test(s) ? "NVIDIA" : /amd|advanced.?micro|\bati\b/i.test(s) ? "AMD" : /intel/i.test(s) ? "Intel" : "";
}
const plainClass = (v: unknown) => { const s = text(v, 40); return TOKEN.test(s) ? "" : s; };

/** Windows' own word for the maker of a package whose .inf only gave a %name%, from a device that uses it or another version of it. */
function makersFromDevices(packages: readonly unknown[], devices: readonly Record<string, unknown>[]): (o: Record<string, unknown>) => string {
  const key = (o: Record<string, unknown>) => [text(o.original, 80), text(o.class, 40), text(o.provider, 60)].join("|").toLowerCase();
  const byInf = new Map(devices.map((d) => [infOf(d.inf), plainMaker(d.provider)] as const).filter(([inf, maker]) => inf && maker));
  const known = new Map<string, string>();
  for (const x of packages) {
    const o = (x ?? {}) as Record<string, unknown>, maker = byInf.get(infOf(o.inf));
    if (maker) known.set(key(o), maker);
  }
  return (o) => { const s = text(o.provider, 60); return s && !TOKEN.test(s) ? s : known.get(key(o)) || plainMaker(o.provider) || UNKNOWN_MAKER; };
}

function cleanPackage(x: unknown, makerOf: (o: Record<string, unknown>) => string): DriverPackage | null {
  const o = (x ?? {}) as Record<string, unknown>;
  const inf = infOf(o.inf), original = text(o.original, 80).toLowerCase(), version = text(o.version, 30), date = text(o.date, 10);
  if (!inf || !/^[\w.-]+\.inf$/.test(original) || !VERSION.test(version)) return null;
  const bytes = typeof o.bytes === "number" && Number.isFinite(o.bytes) && o.bytes >= 0 ? Math.round(o.bytes) : undefined;
  const fits = (Array.isArray(o.fits) ? o.fits : []).map(infOf).filter(Boolean).slice(0, 20);
  return { inf, original, version, date: DATE.test(date) ? date : "", provider: makerOf(o), class: plainClass(o.class) || "Other", ...(bytes != null ? { bytes } : {}), inUse: o.inUse === true, ...(fits.length ? { fits } : {}) };
}

/** The driver as Windows says it of the device itself, for one whose package Rig couldn't read: it's in use all the same. */
function asWindowsSays(o: Record<string, unknown>): DriverPackage | undefined {
  const inf = infOf(o.inf), version = text(o.version, 30), date = text(o.date, 10);
  if (!inf || !VERSION.test(version)) return undefined;
  return { inf, original: "", version, date: DATE.test(date) ? date : "", provider: plainMaker(o.provider) || UNKNOWN_MAKER, class: plainClass(o.class) || "Other", inUse: true };
}

/** At most this many devices: a PC lists dozens of chipset parts that share one package. */
const MAX_DEVICES = 80;

/** The helper's answer, read as outside data: packages and devices Rig can't use are dropped. */
export function cleanDrivers(raw: unknown, now: number): DriversRead {
  const r = (raw ?? {}) as { at?: unknown; devices?: unknown; packages?: unknown; history?: unknown; windows?: unknown };
  const raws = (Array.isArray(r.devices) ? r.devices : []).map((x) => (x ?? {}) as Record<string, unknown>);
  const rawPackages = Array.isArray(r.packages) ? r.packages : [], makerOf = makersFromDevices(rawPackages, raws);
  const packages = rawPackages.map((x) => cleanPackage(x, makerOf)).filter((p): p is DriverPackage => !!p);
  const byInf = new Map(packages.map((p) => [p.inf, p]));
  const history = new Map<string, DriverChange[]>();
  for (const x of Array.isArray(r.history) ? r.history : []) {
    const o = (x ?? {}) as Record<string, unknown>;
    const device = text(o.device, 400), version = text(o.version, 30), inf = infOf(o.inf);
    const at = typeof o.at === "number" && Number.isFinite(o.at) && o.at > 0 && o.at <= now + 864e5 ? o.at : null;
    const v = VERSION.test(version) ? version : inf ? byInf.get(inf)?.version : undefined;
    if (!device || at == null || !v) continue;
    const list = history.get(device.toUpperCase()) ?? [];
    list.push({ at, version: v, ...(inf ? { inf } : {}) });
    history.set(device.toUpperCase(), list);
  }
  const users = new Map<string, number>();
  for (const o of raws) { const inf = infOf(o.inf); if (inf) users.set(inf, (users.get(inf) ?? 0) + 1); }
  const devices: DeviceDriver[] = [];
  for (const o of raws) {
    const device = text(o.id, 400), name = text(o.name), read = byInf.get(infOf(o.inf)), current = read ?? asWindowsSays(o);
    if (!device || !name || !current || devices.length >= MAX_DEVICES) continue;
    const others = packages.filter((p) => p !== current && sameDriver(p, current)).sort(newestFirst);
    // Windows logs a set-up each time a device starts with a new driver, and again for the same one after some updates: one per change.
    const seen = (history.get(device.toUpperCase()) ?? []).sort((a, b) => b.at - a.at);
    const changes = seen.filter((c, i) => c.version !== seen[i + 1]?.version);
    // A package a device uses is in use, whatever the helper's own list of them said.
    current.inUse = true;
    const installed = typeof o.installed === "number" && Number.isFinite(o.installed) && o.installed > 0 && o.installed <= now + 864e5 ? o.installed : undefined;
    const problem = typeof o.problem === "number" && Number.isInteger(o.problem) && o.problem > 0 ? o.problem : undefined;
    devices.push({
      device, name, class: plainClass(o.class) || current.class, current, others, history: changes, shared: users.get(current.inf) ?? 1,
      ...(installed != null ? { installed } : {}), ...(problem != null ? { problem } : {}), ...(read ? {} : { unread: true }),
    });
  }
  const windows = Array.isArray(r.windows) ? r.windows.slice(0, MAX_DEVICES).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>, device = text(o.id, 400), name = text(o.name), cls = plainClass(o.class);
    return device && name && cls ? [{ device, name, class: cls }] : [];
  }) : undefined;
  return { at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : now, devices, packages, ...(windows ? { windows } : {}) };
}

// ----- Words -----

/**
 * The version the maker itself names, for NVIDIA, whose own number is hidden in Windows' one: 32.0.15.6590 is 565.90.
 * Null for anyone else, whose Windows version is the one they name.
 */
export function makerVersion(p: Pick<DriverPackage, "version" | "provider">): string | null {
  const parts = p.version.split(".").map(Number);
  if (!/nvidia/i.test(p.provider) || parts.length !== 4 || parts[2] < 10) return null;
  const n = (parts[2] % 10) * 10000 + parts[3];
  return `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
}

/** "565.90", or Windows' own "2.1.4.3": the version as the maker names it. */
export const versionWords = (p: Pick<DriverPackage, "version" | "provider">) => makerVersion(p) ?? p.version;

/** "Oct 22, 2026" for a maker's date, or "" when it has none. Intel dates its chipset drivers 1968 so that others win over them, which isn't a date. */
export function dateWords(date: string): string {
  if (!DATE.test(date) || date < "1990") return "";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "565.90 (Oct 22, 2026)": a version with its date, as the card and the picture show it. */
export const packageWords = (p: Pick<DriverPackage, "version" | "provider" | "date">) => {
  const d = dateWords(p.date);
  return d ? `${versionWords(p)} (${d})` : versionWords(p);
};

/** "1.4 GB", "620 MB", "under 1 MB". */
export function bytesWords(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return "under 1 MB";
}

/** When a change happened, said from now: "today", "yesterday", "5 days ago", "Sep 3". */
export function whenWords(at: number, now: number): string {
  const day = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((day(now) - day(at)) / 864e5);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  const d = new Date(at);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}

/** When it went in and how long ago, for "In use since": "Dec 20 (2 days ago)", or only the day once that's how whenWords says it. */
export function sinceWords(at: number, now: number): string {
  const when = whenWords(at, now);
  return /ago$|^(today|yesterday)$/.test(when) ? `${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} (${when})` : when;
}

/** A device's name to compare by: (R) and (TM) come and go between the places Windows and its makers write a name. */
const plainName = (s: string) => s.toLowerCase().replace(/\((r|tm|c)\)|[®™©]/g, " ").replace(/[^a-z0-9]+/g, " ").replace(/\b(r|tm)\b/g, " ").replace(/\s+/g, " ").trim();

/** The driver of the graphics chip Windows calls `name`, or null: another chip's driver is never shown in its place. */
export const displayDriverOf = (read: DriversRead, name: string): DeviceDriver | null =>
  read.devices.find((d) => d.class.toLowerCase() === "display" && plainName(d.name) === plainName(name)) ?? null;

/** The sound driver behind a speaker or microphone, which Windows names after it: "Speakers (Realtek USB Audio)". */
export const soundDriverOf = (read: DriversRead, endpoint: string): DeviceDriver | null => {
  const hardware = plainName(/\((.+)\)\s*$/.exec(endpoint)?.[1] ?? "");
  return (hardware && read.devices.find((d) => d.class.toLowerCase() === "media" && plainName(d.name) === hardware)) || null;
};

/** The kind of device a Windows class is, in a word, for a device's line. */
const CLASS_WORDS: Record<string, string> = {
  display: "Graphics", net: "Network", media: "Sound", bluetooth: "Bluetooth", camera: "Camera", image: "Camera", system: "Chipset",
  usb: "USB", hidclass: "Input", scsiadapter: "Storage", hdc: "Storage", monitor: "Monitor", printer: "Printer", softwarecomponent: "Add-on",
  extension: "Add-on", firmware: "Firmware", biometric: "Fingerprint", sensor: "Sensors", audioprocessingobject: "Sound",
};
export const classWords = (cls: string) => CLASS_WORDS[cls.toLowerCase()] ?? "Device";

/** Classes whose driver Windows needs to start, or that update a part's firmware: Rig shows them but never switches them. */
const UNSWITCHABLE = new Set(["scsiadapter", "hdc", "system", "processor", "computer", "diskdrive", "volume", "volumesnapshot", "firmware", "securitydevices"]);
export const switchable = (d: Pick<DeviceDriver, "class" | "shared">) => !UNSWITCHABLE.has(d.class.toLowerCase()) && d.shared === 1;

/** Why Rig won't switch this one, in plain words, or null when it can. */
export function unswitchableWhy(d: Pick<DeviceDriver, "class" | "shared">): string | null {
  if (d.shared > 1) return `${d.shared} devices share this driver, so Rig leaves switching it to Device Manager.`;
  if (UNSWITCHABLE.has(d.class.toLowerCase())) {
    return d.class.toLowerCase() === "firmware"
      ? "This driver updates a part's firmware, so Rig never switches it."
      : "Windows needs this driver to start, so Rig never switches it. Device Manager can.";
  }
  return null;
}

// ----- The picture: every version of a device's driver on one line -----

/** One version on a device's timeline. */
export interface DriverVersionMark {
  pkg: DriverPackage;
  current: boolean;
  /** When Windows last set the device up with it, if its logs say. */
  installedAt?: number;
  /** Older than the one in use. */
  older: boolean;
}

/** The versions on a device's timeline, oldest first, so it reads left to right. */
export function driverTimeline(d: DeviceDriver): DriverVersionMark[] {
  const all = [d.current, ...d.others].sort((a, b) => -newestFirst(a, b));
  return all.map((pkg) => {
    const at = pkg === d.current ? installedAt(d) : loggedAt(d, pkg);
    return { pkg, current: pkg === d.current, older: compareVersions(pkg.version, d.current.version) < 0, ...(at != null ? { installedAt: at } : {}) };
  });
}

/**
 * When Windows' logs say the device got this package. The version has to match too: Windows gives a removed package's
 * oemNN.inf name to a later one. The same version under another name is the same driver, put in again.
 */
const loggedAt = (d: DeviceDriver, p: DriverPackage): number | undefined => {
  const same = d.history.filter((h) => h.version === p.version);
  return (same.find((h) => !h.inf || h.inf === p.inf) ?? same[0])?.at;
};

/**
 * When the device got the driver it uses now: from Windows' logs, or from the device's own install date once they no longer
 * reach back that far. Undefined only when Windows says neither.
 */
export const installedAt = (d: DeviceDriver): number | undefined => loggedAt(d, d.current) ?? d.installed;

/** The version a roll back goes to: the newest one older than the one in use, or null when there's none. */
export function rollbackTarget(d: DeviceDriver): DriverPackage | null {
  return d.others.find((p) => compareVersions(p.version, d.current.version) < 0) ?? null;
}

// ----- A driver that changed before new crashes -----

/** The crash-like incidents a driver can cause: a blue screen for any, a graphics reset for a graphics driver. */
const crashKinds = (cls: string): IncidentKind[] => (cls.toLowerCase() === "display" ? ["blueScreen", "driverReset"] : ["blueScreen"]);
const DAY = 864e5;
/** Crashes that start within this long after the change count as following it. */
export const CRASH_AFTER_DAYS = 3;
/** And the week before it must have had none, so they're new. */
const QUIET_BEFORE_DAYS = 7;
/** Only a change this recent is worth a roll back. */
const RECENT_DAYS = 30;

export interface CrashLink {
  /** When the driver it uses now went in. */
  at: number;
  /** How many crashes since, and when the first came. */
  crashes: number;
  first: number;
  kinds: IncidentKind[];
  /** The first crash's first event, to open it on the Logs page. */
  event: { t: number; source: string; id: number };
}

/**
 * The driver a device uses now went in during the last month, crashes it could cause started within a few days of it,
 * and the week before it had none. Needs the event log to reach back that week, so a short log never blames a driver.
 * Goes by Windows' logs alone: the device's own install date also moves when a big Windows update sets it up again.
 */
export function changedBeforeCrashes(d: DeviceDriver, events: readonly PCEvent[], now: number): CrashLink | null {
  const at = loggedAt(d, d.current);
  if (at == null || now - at > RECENT_DAYS * DAY || !events.length) return null;
  if (Math.min(...events.map((e) => e.t)) > at - QUIET_BEFORE_DAYS * DAY) return null;
  const kinds = crashKinds(d.class);
  const found = incidents(events).filter((i) => kinds.includes(i.kind));
  if (found.some((i) => i.start < at && i.start >= at - QUIET_BEFORE_DAYS * DAY)) return null;
  const after = found.filter((i) => i.start > at && i.start <= now).sort((a, b) => a.start - b.start);
  if (!after.length || after[0].start - at > CRASH_AFTER_DAYS * DAY) return null;
  const e = after[0].events[0];
  return { at, crashes: after.length, first: after[0].start, kinds: [...new Set(after.map((i) => i.kind))], event: { t: e.t, source: e.source, id: e.id } };
}

const began = (link: CrashLink) => {
  const gap = link.first - link.at;
  return {
    within: gap < 3_600_000 ? "minutes" : gap < DAY ? "hours" : gap < 2 * DAY ? "a day" : `${Math.round(gap / DAY)} days`,
    what: link.kinds.length === 1 && link.kinds[0] === "driverReset" ? (link.crashes === 1 ? "A graphics driver reset" : "Graphics driver resets") : link.crashes === 1 ? "A crash" : "Crashes",
  };
};

/** "Crashes began a day after graphics driver 565.90 went in": the link as one line. */
export function crashesBegan(d: DeviceDriver, link: CrashLink): string {
  const { within, what } = began(link);
  return `${what.replace(" driver reset", " reset")} began ${within} after ${classWords(d.class).toLowerCase()} driver ${versionWords(d.current)} went in`;
}

/** How many blue screen dumps point at a device's driver (crashCauses.ts), with the driver's file. */
export interface DumpLink { count: number; of: number; file: string }

/** The dumps that point at the driver a device uses now: after a roll back, older dumps no longer speak of this one. */
export function driverDumps(d: DeviceDriver, causes: CrashCausesView | null | undefined): DumpLink | null {
  const hits = causes?.dumps.filter((x) => x.cause && !x.cause.windows && x.cause.devices.some((id) => id.toUpperCase() === d.device.toUpperCase()) && (!x.cause.version || x.cause.version === d.current.version)) ?? [];
  return hits.length ? { count: hits.length, of: causes!.dumps.length, file: hits[0].cause!.file } : null;
}

/** "Both blue screen dumps point at nvlddmkm.sys": the dumps that name this driver, in a few words. */
export function dumpsWords(x: DumpLink): string {
  const which = x.count === x.of ? (x.of === 1 ? "The last blue screen's crash dump points" : x.of === 2 ? "Both blue screen crash dumps point" : `All ${x.of} blue screen crash dumps point`) : `${x.count} of ${x.of} blue screen crash dumps point`;
  return `${which} at ${x.file}, this driver`;
}

/** A graphics maker's driver over a year old by the maker's own date, as Home's finding has it. Windows' own basic one, dated 2006, says nothing of the maker's. */
export function oldGraphicsDriver(d: DeviceDriver, now: number): boolean {
  const at = Date.parse(d.current.date);
  return d.class.toLowerCase() === "display" && Number.isFinite(at) && new Date(at).getUTCFullYear() > 2006 && now - at > 365 * DAY;
}

/** "Graphics resets started 2 days after 565.90 went in on Dec 9": the link in a sentence. */
export function crashLinkWords(d: DeviceDriver, link: CrashLink, now: number): { title: string; line: string } {
  const { within, what } = began(link);
  const count = link.crashes === 1 ? "" : ` ${link.crashes} since.`;
  return {
    title: `Driver changed ${whenWords(link.at, now)}, then new ${link.kinds.includes("blueScreen") ? "crashes" : "graphics resets"}`,
    line: `${what} started ${within} after ${versionWords(d.current)} went in.${count} Going back to the version before is a quick test.`,
  };
}

// ----- Old versions to remove -----

/** An old package no device uses, with the device whose driver it's an old version of. */
export interface OldVersion { pkg: DriverPackage; of: string; newest: boolean }

/**
 * Packages no device uses that are older versions of a driver a device does use, newest first per driver. `newest` marks
 * the one a roll back would go to, which the list keeps by default. The helper's check holds the same rule.
 */
export function oldVersions(read: DriversRead): OldVersion[] {
  const used = read.packages.filter((p) => p.inUse);
  const out: OldVersion[] = [];
  for (const p of read.packages.filter((x) => !x.inUse).sort(newestFirst)) {
    const newer = used.filter((u) => sameDriver(u, p) && compareVersions(u.version, p.version) > 0);
    if (!newer.length) continue;
    const of = read.devices.find((d) => newer.some((u) => u.inf === d.current.inf))?.name ?? newer[0].original;
    out.push({ pkg: p, of, newest: !out.some((o) => sameDriver(o.pkg, p)) });
  }
  return out;
}

// ----- The two native ops -----

/** Switches one device to a driver package already in Windows' driver store. */
export interface DriverVersionOp {
  name: "driverVersion";
  /** The device's instance id. */
  device: string;
  /** The package's published name, "oem31.inf". */
  inf: string;
}

/** Removes old driver packages no device uses, keeping a copy for undo unless `keep` is false. */
export interface DriverCleanupOp {
  name: "driverCleanup";
  /** Published names, sorted, at most 30. */
  infs: string[];
  /** Rig copies each package to its own folder first, so Undo can add them back. */
  keep: boolean;
}

/** Plain letters, digits and the marks Windows uses in a device instance id. */
const DEVICE_ID = /^[A-Za-z0-9_&.#{}\\-]{3,400}$/;
const MAX_INFS = 30;

export const DRIVER_WORDS = {
  switchDoes: "Switches the device to another version of its driver that Windows already has in its driver store. Nothing is downloaded.",
  switchWhy: "Uses a driver Windows already has. Rig notes the one in use now, and Undo switches back to it.",
  switchTitle: "Switched a device's driver",
  switchUpdate: "Windows Update can put the newer one back later. If it does, it shows here again.",
  cleanDoes: "Removes old versions of drivers that no device uses from Windows' driver store. Windows refuses any that a device still uses.",
  keepWhy: "Rig keeps a copy of each in its own folder first, so Undo can add them back. The copy takes the same space until you remove it.",
  goneWhy: "Removed drivers can't come back unless you download them again from the maker.",
  cleanTitle: "Removed old driver versions",
  copies: "C:\\ProgramData\\Rig\\Old drivers",
} as const;

function canonicalVersion(raw: Record<string, unknown>): DriverVersionOp | string {
  const device = typeof raw.device === "string" ? raw.device.trim() : "";
  const inf = typeof raw.inf === "string" ? raw.inf.trim().toLowerCase() : "";
  if (!DEVICE_ID.test(device)) return "device must be the device's instance id, as Windows lists it.";
  if (!INF.test(inf)) return "inf must be the driver package's published name in the driver store, like oem31.inf.";
  return { name: "driverVersion", device, inf };
}

function canonicalCleanup(raw: Record<string, unknown>): DriverCleanupOp | string {
  const list = Array.isArray(raw.infs) ? raw.infs : [];
  const infs = [...new Set(list.map((x) => (typeof x === "string" ? x.trim().toLowerCase() : "")))].sort((a, b) => Number(a.slice(3, -4)) - Number(b.slice(3, -4)));
  if (!infs.length || infs.length > MAX_INFS || infs.some((i) => !INF.test(i))) return `infs must list 1 to ${MAX_INFS} driver packages by their published names, like oem31.inf.`;
  if (typeof raw.keep !== "boolean") return "keep must say whether Rig keeps a copy for undo.";
  return { name: "driverCleanup", infs, keep: raw.keep };
}

// The helper's one-line reads (Drivers.cs Preview), parsed for the card's rows.

export interface PackageLine { inf: string; version: string; date: string; provider: string }

/**
 * "NVIDIA GeForce RTX 4070 SUPER: driver 32.0.15.6590 (2026-10-22, oem45.inf, NVIDIA); oem31.inf is 32.0.15.6094 (2026-08-27, NVIDIA)":
 * the device, the package it uses and the one the op switches to.
 */
export function parseSwitchLine(line: string | undefined): { device: string; now: PackageLine; to?: PackageLine } | null {
  const m = /^(.+?): driver (\S+) \(([\d-]*), (oem\d+\.inf), ([^)]*)\)(?:; (oem\d+\.inf) is (\S+) \(([\d-]*), ([^)]*)\))?$/.exec(line?.trim() ?? "");
  if (!m) return null;
  return {
    device: m[1], now: { inf: m[4], version: m[2], date: m[3], provider: plainMaker(m[5]) },
    ...(m[6] ? { to: { inf: m[6], version: m[7], date: m[8], provider: plainMaker(m[9]) } } : {}),
  };
}

/** "oem19.inf: nv_dispi.inf 32.0.15.5612, 1408237568 bytes; oem8.inf: gone": each package the cleanup names, in the store or gone. */
export interface CleanupItem { inf: string; original?: string; version?: string; bytes?: number; gone: boolean }
export function parseCleanupLine(line: string | undefined): CleanupItem[] {
  return (line ?? "").split(";").map((s) => s.trim()).filter(Boolean).flatMap((s): CleanupItem[] => {
    const gone = /^(oem\d+\.inf): gone$/.exec(s);
    if (gone) return [{ inf: gone[1], gone: true }];
    const m = /^(oem\d+\.inf): (\S+\.inf) (\S+), (\d+) bytes$/.exec(s);
    return m ? [{ inf: m[1], original: m[2], version: m[3], bytes: Number(m[4]), gone: false }] : [];
  });
}

/**
 * Two rows: the version, then the maker's date, each now and after. The card's big read-back shows the first, which has
 * room for a version and not a date beside it.
 */
function switchRows(op: DriverVersionOp, before?: string, after?: string): [string, string, string][] {
  const b = parseSwitchLine(before), a = parseSwitchLine(after);
  const to = a?.now ?? b?.to;
  const rows: [string, string, string][] = [["Driver", b ? versionWords(b.now) : "As it is now", to ? versionWords(to) : op.inf]];
  if (b && to) rows.push(["Driver date", dateWords(b.now.date) || "Not given", dateWords(to.date) || "Not given"]);
  return rows;
}

/** What the store holds of the named packages, in words: "2 in the store, 2.7 GB". */
export function cleanupCount(line: string | undefined): string {
  const left = parseCleanupLine(line).filter((p) => !p.gone);
  if (!left.length) return "None left";
  const bytes = left.reduce((n, p) => n + (p.bytes ?? 0), 0);
  return `${left.length} in the store, ${bytesWords(bytes)}`;
}

export const driverVersionRule: NativeRule<DriverVersionOp> = {
  canonical: canonicalVersion,
  // Undo switches back to the package in use now, which stays in the store. The helper's check gives the same.
  tier: () => 2,
  admin: true,
  reasons: () => [DRIVER_WORDS.switchWhy],
  title: () => DRIVER_WORDS.switchTitle,
  rows: switchRows,
};

export const driverCleanupRule: NativeRule<DriverCleanupOp> = {
  canonical: canonicalCleanup,
  // With a copy kept, Undo adds them back; without one, they're gone. The helper's check gives the same.
  tier: (op) => (op.keep ? 2 : 3),
  admin: true,
  reasons: (op) => [op.keep ? DRIVER_WORDS.keepWhy : DRIVER_WORDS.goneWhy],
  title: () => DRIVER_WORDS.cleanTitle,
  rows: (op, before, after) => [["Old driver versions", before === undefined ? `${op.infs.length} named` : cleanupCount(before), after === undefined ? "Removed" : cleanupCount(after)]],
};
