// The live sensors each part's page lists, by the names LibreHardwareMonitor and Rig's own helper give them. One the
// part doesn't report is still a row, with why, so a missing sensor is never a silent gap.

import type { Reading } from "../model";
import type { SensorType } from "../telemetry";
import type { SheetPart } from "./model";
import gpu from "./readings/gpu.json";
import cpu from "./readings/cpu.json";
import ram from "./readings/ram.json";
import motherboard from "./readings/motherboard.json";
import ssd from "./readings/ssd.json";
import fans from "./readings/fans.json";
import battery from "./readings/battery.json";
import psu from "./readings/psu.json";

export interface ReadingDef {
  id: string;
  label: string;
  type: SensorType;
  /** Which sensors it is: a case-insensitive pattern on the sensor's own name. */
  match: string;
  /** What it means, in a sentence. */
  what?: string;
  /** Said when no sensor matches. */
  without: string;
  /** Only on parts these tests name: a word in the part's name, like "NVIDIA". Elsewhere it isn't listed at all. */
  only?: string;
}

export const partReadings = { gpu, cpu, ram, motherboard, ssd, fans, battery, psu } as unknown as Partial<Record<SheetPart, ReadingDef[]>>;
export const readingDefs = (part: SheetPart): ReadingDef[] => partReadings[part] ?? [];

/** The part's sensors that a definition covers. */
export const readingsFor = (def: ReadingDef, readings: readonly Reading[]) => {
  const re = new RegExp(def.match, "i");
  return readings.filter((r) => r.type === def.type && re.test(r.name));
};

export interface SensorRow { id: string; label: string; what?: string; reading?: Reading; without?: string }

/** A part's sensors in the table's order, then any the table doesn't know, by their own names. */
export function sensorRows(part: SheetPart, name: string, readings: readonly Reading[]): SensorRow[] {
  const seen = new Set<string>();
  const rows = readingDefs(part).filter((d) => !d.only || new RegExp(d.only, "i").test(name)).flatMap((d): SensorRow[] => {
    const hits = readingsFor(d, readings).filter((r) => !seen.has(r.id));
    hits.forEach((r) => seen.add(r.id));
    const what = d.what ? { what: d.what } : {};
    if (!hits.length) return [{ id: d.id, label: d.label, ...what, without: d.without }];
    return hits.map((r) => ({ id: hits.length > 1 ? `${d.id}:${r.id}` : d.id, label: hits.length > 1 ? r.name : d.label, ...what, reading: r }));
  });
  return [...rows, ...readings.filter((r) => !seen.has(r.id)).map((r) => ({ id: r.id, label: r.name, reading: r }))];
}
