// The graphics card right now, for its page and the line under its name.
import { useMemo } from "react";
import { gpuNow, type GpuNow, type Part, type UnitFacts } from "@rig/core";
import type { TableRow } from "../../components/sheet";
import { useSensorRows } from "../sensorRows";

/** `main`: the part itself, not the PC's other graphics chip. */
export function useGpuNow(part: Part, unit: UnitFacts | undefined, main: boolean): { now: GpuNow; rows: TableRow[] } {
  const rows = useSensorRows("gpu", part, main ? undefined : unit);
  const now = useMemo(() => gpuNow(unit, rows, { asleep: main && !!part.asleep, limit: part.limitGuess ? undefined : part.limit }), [unit, rows, main, part.asleep, part.limit, part.limitGuess]);
  return { now, rows };
}
