// Which sensors a part's Sensors tab lists: its own by the parts' table (packages/core/src/sheet/readings), then the few
// of the rest of the PC that GPU-Z shows beside a card's, so what slows a game can be read in one place.
import { useMemo } from "react";
import { sensorRows, unitSensorRows, unitsOf, type Part, type Reading, type UnitFacts } from "@rig/core";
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
    const readings = pc.readings ?? [], sheet = sheetPages[id]?.sheet, mine = readings.filter((r) => r.part === id);
    const unit = other ?? (sheet && unitsOf(pc.units, sheet).find((u) => u.main)) ?? (sheet && unitsOf(pc.units, sheet)[0]);
    // A sheet that isn't a part's own place (screens, sound) has no sensors of its own.
    const rows: TableRow[] = unit ? unitSensorRows(pc, unit) : sheet ? sensorRows(sheet, part.name, mine) : mine.map((r) => ({ id: r.id, label: r.name, reading: r }));
    if (id !== "gpu") return rows;
    return [
      ...rows,
      ...(other ? [] : OTHERS).flatMap(([p, type, name, label]): TableRow[] => {
        const reading = readings.find((r) => r.part === p && r.type === type && name.test(r.name));
        return reading ? [{ id: reading.id, label, reading, under: "Rest of the PC" }] : [];
      }),
    ];
  }, [pc, id, part.name, other]);
}
