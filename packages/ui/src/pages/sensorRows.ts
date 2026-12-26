// Which sensors a part's Sensors tab lists: its own by the parts' table (packages/core/src/sheet/readings), every drive's
// under its own name on Storage. What the rest of the PC reads stands in the list at the side.
import { useMemo } from "react";
import { factOf, sensorRows, unitSensorRows, unitsOf, type Part, type UnitFacts } from "@rig/core";
import { sheetPages } from "./sheets";
import { useApp } from "../state";
import type { TableRow } from "../components/sheet";

/** `other`: the PC's other graphics chip, when the page is about that one. */
export function useSensorRows(id: string, part: Part, other?: UnitFacts): TableRow[] {
  const { pc } = useApp();
  return useMemo(() => {
    const readings = pc.readings ?? [], sheet = sheetPages[id]?.sheet, mine = readings.filter((r) => r.part === id);
    const drives = id === "ssd" ? unitsOf(pc.units, "ssd") : [];
    // Storage is about every drive, so each one's sensors stand under its name.
    if (drives.length > 1) return drives.flatMap((u): TableRow[] => {
      const letters = factOf(u, "ssd.letters"), under = `${typeof letters === "string" ? `${letters} ` : ""}${u.name}`;
      const twin = drives.some((x) => x !== u && x.name === u.name && typeof letters !== "string");
      return unitSensorRows(pc, u).map((r) => ({ ...r, id: `${u.id}:${r.id}`, under: twin ? `${under}, disk ${u.id}` : under }));
    });
    const unit = other ?? (sheet && unitsOf(pc.units, sheet).find((u) => u.main)) ?? (sheet && unitsOf(pc.units, sheet)[0]);
    // A sheet that isn't a part's own place (screens, sound) has no sensors of its own.
    return unit ? unitSensorRows(pc, unit) : sheet ? sensorRows(sheet, part.name, mine) : mine.map((r) => ({ id: r.id, label: r.name, reading: r }));
  }, [pc, id, part.name, other]);
}
