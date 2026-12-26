// The live sensors each part's page lists, by the names LibreHardwareMonitor and Rig's own helper give them. One the
// part doesn't report is still a row, with why, so a missing sensor is never a silent gap.

import type { PC, Reading } from "../model";
import type { SensorType } from "../telemetry";
import type { SheetPart, UnitFacts } from "./model";
import { sameChip } from "../limits";
import { mhzDigits } from "../units";
import gpu from "./readings/gpu.json";
import cpu from "./readings/cpu.json";
import ram from "./readings/ram.json";
import motherboard from "./readings/motherboard.json";
import ssd from "./readings/ssd.json";
import fans from "./readings/fans.json";
import battery from "./readings/battery.json";
import psu from "./readings/psu.json";
import network from "./readings/network.json";

/** A sort of chip that has sensors of its own, or a reason of its own for lacking one. A name can be several: "Intel UHD Graphics 770" is intel and builtin. */
export type ChipSort = "nvidia" | "amd" | "intel" | "builtin" | "laptop" | "rtx50";
const sorts: Record<ChipSort, RegExp> = {
  nvidia: /nvidia|geforce|quadro/i,
  amd: /\bamd\b|radeon|ryzen/i,
  intel: /\bintel\b|\barc\b/i,
  // Graphics inside a processor: "UHD Graphics 770", "Iris Xe Graphics", "Arc Graphics" and "Arc 140V", "Radeon Graphics", "Radeon 780M".
  builtin: /\bu?hd graphics|\biris\b|\barc(?:\(tm\))? graphics$|\barc(?:\(tm\))? \d{3}[vt]\b|radeon(?:\(tm\))? (?:graphics|vega \d+ graphics|\d{3}m\b)/i,
  laptop: /laptop gpu|max-q|\bradeon(?:\(tm\))? rx \d{4}(?:m|s)\b/i,
  rtx50: /rtx 50\d0/i,
};
export const isSort = (sort: ChipSort, name: string) => sorts[sort].test(name);

export interface ReadingDef {
  id: string;
  label: string;
  type: SensorType;
  /** Which sensors it is: a case-insensitive pattern on the sensor's own name. */
  match: string;
  /** What it means, in a sentence. */
  what?: string;
  /** Said when no sensor matches. Missing: then it isn't a row at all, for the ones only a few parts have. */
  without?: string;
  /** Only for these sorts of chip. Elsewhere it isn't listed at all. */
  only?: ChipSort[];
  /** For one sort of chip, another name for the sensor or a reason of its own. The first that fits counts. */
  on?: { sort: ChipSort; match?: string; without?: string }[];
  /** Each sensor goes by its own name, for a plug or a rail whose name says which it is. */
  own?: boolean;
}

export const partReadings = { gpu, cpu, ram, motherboard, ssd, fans, battery, psu, network } as unknown as Partial<Record<SheetPart, ReadingDef[]>>;
export const readingDefs = (part: SheetPart): ReadingDef[] => partReadings[part] ?? [];

/** A definition as it stands for a chip of this name. */
function defFor(def: ReadingDef, name: string): ReadingDef {
  const fits = (def.on ?? []).filter((o) => isSort(o.sort, name));
  return fits.length ? { ...def, match: fits.find((o) => o.match)?.match ?? def.match, without: fits.find((o) => o.without)?.without ?? def.without } : def;
}

/** The part's sensors that a definition covers. */
export const readingsFor = (def: ReadingDef, readings: readonly Reading[]) => {
  const re = new RegExp(def.match, "i");
  return readings.filter((r) => r.type === def.type && re.test(r.name));
};

export interface SensorRow { id: string; label: string; what?: string; reading?: Reading; /** Why there's no reading, in words. */ without?: string }

/** Said for every sensor of a graphics chip that's powered down, in place of why other cards lack them. */
export const ASLEEP = "Resting to save power. Rig doesn't wake it to ask.";

/**
 * A part's sensors in the table's order, then any the table doesn't know, by their own names. `name` is the part's or the
 * unit's own. `asleep`: the chip is powered down now, so what's missing is only resting.
 */
export function sensorRows(part: SheetPart, name: string, readings: readonly Reading[], o: { asleep?: boolean } = {}): SensorRow[] {
  const seen = new Set<string>();
  const rows = readingDefs(part).filter((d) => !d.only || d.only.some((s) => isSort(s, name))).flatMap((raw): SensorRow[] => {
    const d = defFor(raw, name);
    const hits = readingsFor(d, readings).filter((r) => !seen.has(r.id));
    hits.forEach((r) => seen.add(r.id));
    const what = d.what ? { what: d.what } : {};
    if (!hits.length) return d.without ? [{ id: d.id, label: d.label, ...what, without: o.asleep ? ASLEEP : d.without }] : [];
    return hits.map((r) => ({ id: hits.length > 1 ? `${d.id}:${r.id}` : d.id, label: d.own || hits.length > 1 ? r.name : d.label, ...what, reading: r }));
  });
  return [...rows, ...readings.filter((r) => !seen.has(r.id)).map((r) => ({ id: r.id, label: r.name, reading: r }))];
}

/** The drive a sensor is on, by Windows' number for it, as LibreHardwareMonitor writes it ("/nvme/1/temperature/0"). */
export const sensorDisk = (id: string) => /^\/[a-z]+\/(\d+)\//i.exec(id)?.[1];

/** One unit's readings: a chip's or a drive's own, named without the drive's name in front. Every other part has them together. */
export function unitReadings(pc: Pick<PC, "readings" | "otherReadings" | "units">, unit: Pick<UnitFacts, "part" | "id" | "name">): Reading[] {
  const all = pc.readings ?? [];
  if (unit.part === "gpu") return [...all, ...(pc.otherReadings ?? [])].filter((r) => r.part === "gpu" && (!r.unit || sameChip(r.unit, unit.name)));
  if (unit.part === "motherboard") return all.filter((r) => r.part === "motherboard" || r.part === "board");
  const mine = all.filter((r) => r.part === unit.part);
  if (unit.part === "network") return mine.filter((r) => r.unit === unit.name);
  if (unit.part !== "ssd") return mine;
  // One drive's sensors in a PC with several stay that drive's: never its heat as another's. Where their number is no
  // drive's of this PC, they're the one Windows starts from.
  const at = new Set(mine.map((r) => sensorDisk(r.id))), drives = (pc.units ?? []).filter((u) => u.part === "ssd");
  const whole = at.size < 2 && (drives.length < 2 || (!!drives.find((u) => u.id === unit.id)?.main && !drives.some((u) => at.has(u.id))));
  return mine.filter((r) => whole || sensorDisk(r.id) === unit.id).map((r) => (r.unit && r.name.startsWith(`${r.unit} `) ? { ...r, name: r.name.slice(r.unit.length + 1) } : r));
}

/** One unit's sensor rows, for its page. A laptop's card that Windows has switched off says so on every row. */
export function unitSensorRows(pc: Pick<PC, "readings" | "otherReadings" | "parts" | "units">, unit: Pick<UnitFacts, "part" | "id" | "name" | "main">): SensorRow[] {
  const card = pc.parts?.gpu;
  const asleep = unit.part === "gpu" && !!card?.asleep && sameChip(card.name, unit.name);
  return sensorRows(unit.part, unit.name, unitReadings(pc, unit), { asleep });
}

const n = (v: number, digits: number) => v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Seconds as "3 h 20 min", or in days for a long count. */
const span = (s: number) => (s >= 172_800 ? `${n(Math.floor(s / 86_400), 0)} days` : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.max(0, Math.round(s / 60))} min`);

/** A reading's value in words and its unit, as precise as a hardware monitor shows it. Temperatures come in °C: the screens show them in the person's own unit through formatTemp. */
export function sensorWords(r: Pick<Reading, "type" | "value" | "text">, value: number | null | undefined = r.value): string {
  if (r.type === "state") return r.text ?? "–";
  if (value == null || !Number.isFinite(value)) return "–";
  switch (r.type) {
    case "temperature": return `${n(value, 1)}°C`;
    case "load": case "level": case "control": case "humidity": return `${n(value, value > 0 && value < 10 ? 1 : 0)}%`;
    case "fan": return `${n(value, 0)} rpm`;
    case "clock": return `${value < 1000 ? mhzDigits(value, 1, 1) : mhzDigits(value)} MHz`;
    case "power": return `${n(value, 1)} W`;
    case "voltage": return `${n(value, value < 2 ? 3 : 2)} V`;
    case "current": return `${n(value, 2)} A`;
    case "data": return value >= 1000 ? `${n(value / 1000, 1)} TB` : value >= 10 ? `${n(value, 1)} GB` : value >= 1 ? `${n(value, 2)} GB` : `${n(value * 1024, 0)} MB`;
    case "throughput": return value >= 1e9 ? `${n(value / 1e9, 2)} GB/s` : value >= 1e6 ? `${n(value / 1e6, 1)} MB/s` : `${n(value / 1e3, 0)} KB/s`;
    case "energy": return `${n(value / 1000, 1)} Wh`;
    case "flow": return `${n(value, 0)} L/h`;
    case "noise": return `${n(value, 0)} dBA`;
    case "frequency": return `${n(value, 0)} Hz`;
    case "conductivity": return `${n(value, 0)} µS/cm`;
    case "timespan": return span(value);
    default: return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
}
