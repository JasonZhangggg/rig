// Which sensors a part's Sensors tab lists: its own by the parts' table (packages/core/src/sheet/readings), then the few
// of the rest of the PC that GPU-Z shows beside a card's, so what slows a game can be read in one place.
import { useMemo } from "react";
import { memoryClockNow, sensorRows, unitsOf, type Part, type Reading, type UnitFacts } from "@rig/core";
import { sheetPages } from "./sheets";
import { useApp } from "../state";
import type { TableRow } from "../components/sheet";

const OTHERS: [part: string, type: Reading["type"], name: RegExp, label: string][] = [
  ["cpu", "temperature", /package|tctl|tdie/i, "Processor"],
  ["ram", "data", /^memory used$/i, "Memory in use"],
];

/** `other`: the PC's other graphics chip, when the page is about that one. */
export function useSensorRows(id: string, part: Part, other?: UnitFacts): TableRow[] {
  const { pc } = useApp();
  return useMemo(() => {
    const readings = pc.readings ?? [], mine = other ? (pc.otherReadings ?? []).filter((r) => r.unit === other.name) : readings.filter((r) => r.part === id);
    const sheet = sheetPages[id]?.sheet, unit = other ?? (sheet && unitsOf(pc.units, sheet)[0]);
    const rows: TableRow[] = sheet ? sensorRows(sheet, unit?.name ?? part.name, mine) : mine.map((r) => ({ id: r.id, label: r.name, reading: r }));
    if (id !== "gpu") return rows;
    const memory = unit ? memoryClockNow(unit, 1) : 1;
    return [
      ...rows.map((r) => (r.reading?.type === "clock" && /^gpu memory$/i.test(r.reading.name) ? { ...r, scale: memory } : r)),
      ...(other ? [] : OTHERS).flatMap(([p, type, name, label]): TableRow[] => {
        const reading = readings.find((r) => r.part === p && r.type === type && name.test(r.name));
        return reading ? [{ id: reading.id, label, reading, under: "Rest of the PC" }] : [];
      }),
    ];
  }, [pc.readings, pc.otherReadings, pc.units, id, part.name, other]);
}
