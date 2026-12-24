// Safe temperature limits and which sensor stands for a part. Getting these
// right is most of what keeps Rig's temperature checks from crying wolf: a
// limit that's too low warns about a healthy PC, and the wrong sensor (an
// offset Tctl, a hot spot) reads 10 to 20 degrees off.

import { isOptaneModule } from "./optane";
import type { Inventory, PCKind, Sensor, Snapshot } from "./telemetry";
import { isSetting } from "./sensors";

/**
 * The first sensor of this hardware and type whose name matches a pattern, trying the patterns in order. With `chip`,
 * only that chip's sensors count (see onChip).
 */
export function pickSensor(s: Snapshot | null | undefined, hw: Sensor["hw"], type: Sensor["type"], prefer: readonly RegExp[], skip?: RegExp, chip?: string): Sensor | undefined {
  const name = chipOf(s, chip);
  const list = s?.sensors.filter((x) => x.hw === hw && x.type === type && x.value != null && !(skip && skip.test(x.name)) && onChip(x, name)) ?? [];
  for (const re of prefer) {
    const hit = list.find((x) => re.test(x.name));
    if (hit) return hit;
  }
  return list[0];
}

/** Readings that are temperatures but not the part's own: Intel's distance to its limit, and per-core or per-chiplet figures. */
const NOT_CPU = /distance|tjmax/i;
/** Hot spot and memory temperatures run well above the core, and have limits of their own. */
const NOT_GPU = /hot ?spot|junction|memory|vram|mem\b|vr\b|vrm/i;

/**
 * The processor's temperature. Package first on Intel. On Ryzen, Tdie before
 * Tctl: older Ryzen X chips add 10 to 20 degrees to Tctl on purpose, and
 * LibreHardwareMonitor reports both separately there.
 */
export const cpuTemp = (s: Snapshot | null) =>
  pickSensor(s, "cpu", "temperature", [/^cpu package$|^package$/i, /^core \(tdie\)$/i, /^core \(tctl\/tdie\)$/i, /tdie/i, /tctl/i, /^core max$/i, /average/i], NOT_CPU);

// ----- Which graphics chip -----
// A laptop with two graphics chips reports both: the one built into the processor (Intel, or a Radeon on Ryzen) and
// the dedicated one (an NVIDIA RTX or a Radeon RX). LibreHardwareMonitor lists AMD's before NVIDIA's, so on a Ryzen
// laptop the first "gpu" sensor is the built-in chip's. Every graphics reading is matched to its chip by name.

/** Names already tidied. A PC has one or two chips, and every reading matches its graphics sensors by name several times. */
const chipKeys = new Map<string, string>();

/** A chip's name as Windows and LibreHardwareMonitor both write it, give or take the (R) and (TM) marks and the case. */
function chipKey(name: string): string {
  let key = chipKeys.get(name);
  if (key === undefined) chipKeys.set(name, key = name.toLowerCase().replace(/\((r|tm)\)|®|™/g, " ").replace(/\s+/g, " ").trim());
  return key;
}

/** The same graphics chip, though Windows says "AMD Radeon(TM) 780M Graphics" and the sensors "AMD Radeon 780M Graphics". */
export const sameChip = (a: string, b: string) => chipKey(a) === chipKey(b);

/** The name this chip's sensors carry, when any of them are there. Never another chip's. */
export function chipSensorName(sensors: readonly Pick<Sensor, "hw" | "hwName">[] | undefined, chip: string): string | undefined {
  return (sensors ?? []).find((x) => x.hw === "gpu" && sameChip(x.hwName, chip))?.hwName;
}

/** What `chip` matches sensors by: its sensors' name, null for none, undefined for any chip. */
const chipOf = (s: Snapshot | null | undefined, chip: string | undefined) => (chip == null ? undefined : chipSensorName(s?.sensors, chip) ?? null);

/** A sensor belongs to the chip. Without a chip, every sensor does: a snapshot read on its own, or a PC with one chip. */
const onChip = (x: Sensor, name: string | null | undefined) => name === undefined || x.hw !== "gpu" || x.hwName === name;

/**
 * The chip Rig shows as the graphics card: the dedicated one when there is one, else a desktop's built-in graphics.
 * Undefined on a laptop with only built-in graphics, which has no graphics card to show.
 */
export function graphicsCard(inv: Pick<Inventory, "gpus" | "machine">): Inventory["gpus"][number] | undefined {
  const gpu = inv.gpus.find((g) => !g.integrated) ?? inv.gpus[0];
  return gpu && (inv.machine.kind !== "laptop" || !gpu.integrated) ? gpu : undefined;
}

/**
 * The name to match the graphics card's readings by, the `chip` the readers below take. Only a PC with more than one
 * graphics chip needs one: with one, every graphics reading is the card's, however its sensors name it.
 */
export function cardChip(inv: Pick<Inventory, "gpus" | "machine">): string | undefined {
  return inv.gpus.length > 1 ? graphicsCard(inv)?.name : undefined;
}

/** The drive Windows runs from, when Windows says which drive C: is on. */
export function windowsDrive<D extends Inventory["disks"][number]>(inv: { disks: readonly D[]; volumes: Inventory["volumes"] }): D | undefined {
  const on = inv.volumes.find((v) => /^c/i.test(v.letter))?.disk;
  return on == null ? undefined : inv.disks.find((d) => d.number === on);
}

/**
 * The drive Rig shows as the PC's drive, on Home, its own page and in Logs: the one Windows runs from. Where Windows
 * doesn't say which that is, the first NVMe drive inside the PC, else the first drive. An Optane Memory module is a
 * cache Windows lists as an NVMe drive, so it's never picked while there's another drive.
 */
export function mainDrive<D extends Inventory["disks"][number]>(inv: { disks: readonly D[]; volumes: Inventory["volumes"] }): D | undefined {
  const drives = inv.disks.filter((d) => !isOptaneModule(d.model));
  return windowsDrive(inv) ?? drives.find((d) => d.media === "nvme" && !d.external) ?? drives[0] ?? inv.disks[0];
}

/**
 * A drive's own temperature: the sensor the drive itself calls its temperature (an NVMe drive's composite, the one its
 * slow-down point is set against), else its first. Never the hottest of its sensors, which is often the controller's.
 */
export function driveTemp(s: Snapshot | null | undefined, model: string, number?: number): Sensor | undefined {
  const key = model.trim().toLowerCase();
  let mine = (s?.sensors ?? []).filter((x) => x.hw === "storage" && x.type === "temperature" && x.value != null && !isSetting(x) && x.hwName.trim().toLowerCase() === key);
  // Two drives of the same model share a name, so each takes the sensors under its own disk number ("/nvme/1/temperature/0"), never the other's.
  const numbers = new Set(mine.map(diskNumber).filter((n) => n != null));
  if (numbers.size > 1) mine = number == null ? [] : mine.filter((x) => diskNumber(x) === number);
  return mine.find((x) => /^(composite |)temperature$/i.test(x.name)) ?? mine[0];
}

/** The Windows disk number in a drive sensor's id, as LibreHardwareMonitor writes it ("/nvme/1/temperature/0"). */
function diskNumber(x: Pick<Sensor, "id">): number | undefined {
  const m = /^\/[a-z]+\/(\d+)\//i.exec(x.id);
  return m ? Number(m[1]) : undefined;
}

/**
 * The one temperature Rig gives the PC's drive, everywhere it gives one: Home, the drive's own page, Logs and the
 * recorded history. `model` is mainDrive's. When its sensors go by another name, the ones under its disk number are its
 * own; with no number to tell by, the first drive that reports one. Never a reading known to be another drive's.
 */
export function mainDriveTemp(s: Snapshot | null | undefined, model: string | undefined, number?: number): Sensor | undefined {
  const own = model ? driveTemp(s, model, number) : undefined;
  if (own) return own;
  const first = s?.sensors.find((x) => {
    if (x.hw !== "storage" || x.type !== "temperature" || x.value == null || isSetting(x)) return false;
    const on = diskNumber(x);
    return number == null || on == null || on === number;
  });
  return first && driveTemp(s, first.hwName, diskNumber(first));
}

/** The graphics card's temperature. With `chip` (cardChip), that chip's own; nothing when it has none, never another chip's. */
export const gpuTemp = (s: Snapshot | null, chip?: string) =>
  pickSensor(s, "gpu", "temperature", [/^gpu core$/i, /^gpu$/i, /edge/i, /core/i], NOT_GPU, chip);

/** The graphics card's hottest spot, where it reports one. */
export const gpuHotSpot = (s: Snapshot | null, chip?: string) => {
  const name = chipOf(s, chip);
  return s?.sensors.find((x) => x.hw === "gpu" && x.type === "temperature" && x.value != null && onChip(x, name) && /hot ?spot|junction/i.test(x.name) && !/memory/i.test(x.name));
};

/** The graphics card's memory chips (GDDR6X reports this as Memory Junction). */
export const gpuMemTemp = (s: Snapshot | null, chip?: string) => {
  const name = chipOf(s, chip);
  return s?.sensors.find((x) => x.hw === "gpu" && x.type === "temperature" && x.value != null && onChip(x, name) && /memory/i.test(x.name));
};

/** One of the graphics card's readings: the first of that type with a reading whose name matches, on that chip when one is named. */
export function gpuSensor(s: Snapshot | null | undefined, type: Sensor["type"], name?: RegExp, chip?: string): Sensor | undefined {
  const own = chipOf(s, chip);
  return s?.sensors.find((x) => x.hw === "gpu" && x.type === type && x.value != null && onChip(x, own) && (!name || name.test(x.name)));
}

/** How hard the graphics card works, in percent: its core, or Windows' 3D engine where that's all it reports. */
export const gpuLoad = (s: Snapshot | null | undefined, chip?: string) => gpuSensor(s, "load", /core|d3d 3d/i, chip);

/**
 * The chip is switched off to save power: it's there, but it has no temperature to report. A laptop's dedicated
 * chip sleeps whenever nothing needs it, so on a laptop that's the usual state at rest, not a missing sensor.
 */
export function gpuAsleep(s: Snapshot | null | undefined, chip: string): boolean {
  const own = s?.sensors.filter((x) => x.hw === "gpu" && sameChip(x.hwName, chip)) ?? [];
  return own.some((x) => x.type === "temperature") && !own.some((x) => x.type === "temperature" && x.value != null);
}

/**
 * The processor's own limit, from Intel's "Distance to TjMax" readings: the
 * core temperature plus its distance to the limit. Null on AMD, which doesn't
 * report one, or when the readings don't add up to a believable limit.
 */
export function tjMax(s: Snapshot | null | undefined): number | null {
  const cpu = s?.sensors.filter((x) => x.hw === "cpu" && x.type === "temperature" && x.value != null) ?? [];
  const sums: number[] = [];
  for (const d of cpu) {
    const m = /^(.*?)\s*distance to tjmax$/i.exec(d.name);
    if (!m) continue;
    const core = cpu.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
    if (core) sums.push(Math.round(core.value! + d.value!));
  }
  if (!sums.length) return null;
  const counts = new Map<number, number>();
  for (const v of sums) counts.set(v, (counts.get(v) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  return best >= 80 && best <= 115 ? best : null;
}

/**
 * The highest temperature a processor is meant to reach, in °C. The chip's own
 * report wins (see tjMax); otherwise it comes from the name, using each
 * maker's published limit.
 */
export function cpuLimit(name: string, snap?: Snapshot | null): number {
  const own = tjMax(snap);
  if (own != null) return own;
  if (/AMD|Ryzen|Threadripper|EPYC/i.test(name)) {
    if (/X3D/i.test(name)) return /\b9\d{3}X3D/i.test(name) ? 95 : /\b5\d{3}X3D/i.test(name) ? 90 : 89;
    // Ryzen 5000 desktop chips with eight or more cores: 90°C. The 5600X and the 7000 and 9000 series: 95°C.
    if (/Ryzen \d+ 5[789]\d0X\b/i.test(name)) return 90;
    // Laptop chips, from AMD's spec pages: 105°C for the 4000 and 5000 H series; 100°C for the 7040 and 8040 series,
    // the 7045 and 9000 HX and every Ryzen AI. The 6000 series and the 7035 and 7030 refreshes stay at 95°C.
    if (/Ryzen AI\b/i.test(name) || /Ryzen \d+ (PRO )?(7\d[45]\d|8\d[45]\d|9\d{3})(HX|HS|H|U)\b/i.test(name)) return 100;
    if (/Ryzen \d+ (PRO )?[45]\d{3}(HX|HS|H)\b/i.test(name)) return 105;
    return 95;
  }
  if (/Core\(?T?M?\)? Ultra|Core Ultra/i.test(name)) {
    if (/\b1\d{2}[A-Z]*\b/.test(name.replace(/.*Ultra\s+\d+\s+/i, " "))) return 110; // Meteor Lake
    if (/\b2\d{2}V\b/i.test(name)) return 100; // Lunar Lake
    return 105; // Arrow Lake
  }
  return 100;
}

/**
 * NVIDIA's published "Maximum GPU Temperature" for a desktop GeForce chip, in °C, from the specs table on each card's page
 * on nvidia.com: the temperature the card's boost holds it under by slowing down. Undefined for chips NVIDIA's pages don't
 * list here, and for laptop chips, whose limit the laptop's maker sets.
 */
export function nvidiaMaxTemp(name: string): number | undefined {
  if (/laptop|mobile|max-q/i.test(name)) return undefined;
  const m = /RTX\s*(50|40|30)(\d0)\b(\s*Ti)?/i.exec(name);
  if (!m) return olderMaxTemp(name);
  const [series, tier, ti] = [m[1], m[2], !!m[3]];
  if (series === "50") return ({ "90": 90, "80": 88, "70": ti ? 88 : 85, "60": ti ? 87 : 89, "50": 87 } as Record<string, number>)[tier];
  if (series === "40") return 90;
  return tier === "90" && ti ? 92 : 93;
}

/** The same figure for RTX 20, GTX 16 and GTX 10 cards. The GTX 1650 is left out: NVIDIA gives it 90 to 94°C, "varies by model". */
const OLDER_MAX: Record<string, number> = {
  "2080 ti": 89, "2080 super": 89, "2080": 88, "2070 super": 88, "2070": 89, "2060 super": 89, "2060": 88,
  "1660 ti": 95, "1660 super": 93, "1660": 95, "1650 super": 90,
  "1080 ti": 91, "1080": 94, "1070 ti": 94, "1070": 94, "1060": 94, "1050 ti": 97, "1050": 97, "1030": 97,
};
function olderMaxTemp(name: string): number | undefined {
  const m = /\b(?:RTX|GTX|GT)\s*(20[678]0|16[56]0|10[3-8]0)\b(?:\s*(Ti|SUPER)\b)?/i.exec(name);
  return m ? OLDER_MAX[[m[1], m[2]?.toLowerCase()].filter(Boolean).join(" ")] : undefined;
}

/** The maker's published figure for this chip in this machine. A GTX or RTX 20 chip in a laptop can carry its desktop card's exact name, so a laptop's never counts. */
const publishedMax = (vendor: string, name: string, kind?: PCKind) => (vendor === "nvidia" && kind !== "laptop" ? nvidiaMaxTemp(name) : undefined);

/**
 * The graphics core's limit, in °C. NVIDIA's own published figure for the chip where Rig has it (nvidiaMaxTemp);
 * otherwise a cautious figure for the maker's cards: AMD's edge reading and Intel Arc cards run to about 100 and 95°C,
 * and NVIDIA's other cards to somewhere from 88°C up. gpuLimitKnown says which it is.
 */
export function gpuLimit(vendor: string, name = "", kind?: PCKind): number {
  return publishedMax(vendor, name, kind) ?? (vendor === "amd" ? 100 : vendor === "intel" ? 95 : 88);
}

// ----- Near its limit -----

/** A part within this many °C of its limit is near it: that's what "near its limit", "running hot", "ran hot" and every amber temperature mean, on every page. */
export const HOT_MARGIN = 6;

/**
 * Where a card is too hot whatever its own limit, in °C, from the usual figure for its maker's cards (gpuLimit): 100 for
 * NVIDIA's, a little over the highest maximum it publishes for a GeForce card (97 in the table above, 98 on some older
 * ones), and 105 for AMD's and Intel's. No maker's figure: it's Rig's line between a card that runs warm and a fault.
 */
const pastAny = (usual: number): number => (usual >= 95 ? 105 : 100);

/**
 * The temperature a part counts as hot from, in °C. A limit that's only usual for parts like it (`guess`) doesn't make a
 * part hot by itself, as plenty of healthy cards run past it: that takes a temperature no card like it should reach.
 */
export const hotFrom = (limit: number | undefined, guess?: boolean): number => (limit == null ? Infinity : guess ? pastAny(limit) : limit - HOT_MARGIN);

/** Where a part is at its limit: its own, or for a limit that's only usual for parts like it, where any of them is too hot. */
export const tooHotFrom = (limit: number, guess?: boolean): number => (guess ? hotFrom(limit, true) : limit);

/**
 * What a part's limit is called beside its figure. NVIDIA's figure for a card is the hottest it's made to run, a little under
 * where the card slows itself down to protect itself; a processor's is where it slows down.
 */
export const limitName = (part: string | undefined, guess?: boolean): string => (part === "gpu" && !guess ? "Made for up to" : "Slows down at");

/** A card's power limit now, against the one it comes with: "231 W, raised from 220 W". Null when the driver doesn't say. */
export function powerLimitOf(l: { powerW?: number | null; defaultPowerW?: number | null } | null | undefined): { watts: number; usual?: number } | null {
  if (typeof l?.powerW !== "number") return null;
  const watts = Math.round(l.powerW), usual = typeof l.defaultPowerW === "number" ? Math.round(l.defaultPowerW) : undefined;
  return { watts, ...(usual != null && usual !== watts ? { usual } : {}) };
}
export const powerLimitWords = (p: { watts: number; usual?: number }): string => (p.usual == null ? `${p.watts} W` : `${p.watts} W, ${p.watts > p.usual ? "raised" : "lowered"} from ${p.usual} W`);

/** A part's limit inside a sentence: "its 88°C limit", or "the 88°C where cards like it usually slow down" when the figure is only usual for parts like it. */
export function limitText(limit: number, part: "cpu" | "gpu", guess?: boolean): string {
  return guess ? `the ${limit}°C where ${part === "gpu" ? "cards" : "chips"} like it usually slow down` : `its ${limit}°C limit`;
}

/** True when gpuLimit is the chip maker's published figure for this chip, not a cautious figure for its maker's cards. */
export function gpuLimitKnown(vendor: string, name = "", kind?: PCKind): boolean {
  return publishedMax(vendor, name, kind) !== undefined;
}

/** The hot spot's limit: AMD and Intel cards slow down at 110°C, NVIDIA's at about 105°C. */
export function hotSpotLimit(vendor: string): number {
  return vendor === "nvidia" ? 105 : 110;
}

/**
 * Laptop processors: Intel's H, HX, HK, HS, U, P, V and G7-style chips (Core i, Core and
 * Core Ultra) and AMD's H, HS, HX and U chips and every Ryzen AI. A laptop's
 * cooling is sized so these reach their limit under a long load and hold it
 * there by giving up some speed.
 */
export function mobileChip(name: string): boolean {
  if (/\b(i[3579]-\d{4,5}|Core(\(TM\))? [3579] \d{3}|Ultra [3579] \d{3})(HX|HK|HS|H|U|P|V|G[1-7])\b/i.test(name)) return true;
  if (/Ryzen (\d+ )?(PRO )?\d{4}(HX|HS|H|U)(3D)?\b/i.test(name)) return true;
  if (/Ryzen AI\b/i.test(name)) return true;
  return false;
}

/**
 * Processors that are built to run up to their limit under a heavy load and
 * trade a little speed to stay there: every laptop's processor, Ryzen 7000 and
 * 9000 desktop chips (but not X3D, which hold lower) and Intel's unlocked 13th
 * and 14th gen and Core Ultra 200 desktop chips. Reaching the limit in a long
 * render is normal on these; reaching it at rest is not.
 */
export function boostsToLimit(name: string, kind?: PCKind): boolean {
  if (kind === "laptop" || mobileChip(name)) return true;
  if (/X3D/i.test(name)) return false;
  if (/Ryzen \d+ [79]\d{3}X?\b/i.test(name)) return true;
  if (/i[579]-1[34]\d{3}K/i.test(name)) return true;
  if (/Ultra \d+ 2\d{2}K/i.test(name)) return true;
  return false;
}

/**
 * Below this share of the fastest it has run since Rig started, a processor at
 * its limit is losing real speed to the heat. A laptop under a long load
 * settles well above it; one that's struggling for air drops below.
 */
export const THROTTLE_SHARE = 0.5;

/** The processor's fastest core now and the fastest any core has run since Rig started, in MHz. Null when the chip reports no core clocks. */
export function cpuSpeed(s: Snapshot | null | undefined): { now: number; top: number } | null {
  const clocks = s?.sensors.filter((x) => x.hw === "cpu" && x.type === "clock" && x.value != null && /core/i.test(x.name) && !/bus|ring|uncore|memory/i.test(x.name)) ?? [];
  if (!clocks.length) return null;
  const now = Math.max(...clocks.map((x) => x.value!));
  return { now, top: Math.max(now, ...clocks.map((x) => x.max ?? 0)) };
}

/** The processor's speeds when it has slowed to under THROTTLE_SHARE of its fastest: throttling hard enough to lose speed. */
export function throttlingHard(s: Snapshot | null | undefined): { now: number; top: number } | null {
  const sp = cpuSpeed(s);
  return sp && sp.now < sp.top * THROTTLE_SHARE ? sp : null;
}

/**
 * How far under the line that started it a finding about a live reading has to fall before it ends (°C, or percent of
 * memory), so one that sits near its line doesn't come and go. `holding` in HealthInput says which are showing.
 */
export const EASE = 3;
/** At or over `on`, or over EASE under it for a finding that's already showing. */
export const reached = (v: number, on: number, holding: boolean | undefined) => v >= (holding ? on - EASE : on);
