// The processor right now, for Performance and the marks on its specs.
import { useMemo } from "react";
import { cpuNow, runsHot, type CpuNow, type Part, type UnitFacts } from "@rig/core";
import type { TableRow } from "../../components/sheet";
import { useApp } from "../../state";
import { useSensorRows } from "../sensorRows";

export function useCpuNow(part: Part, unit: UnitFacts | undefined): { now: CpuNow; rows: TableRow[] } {
  const { pc } = useApp();
  const rows = useSensorRows("cpu", part), limit = part.limit;
  // A processor made to run at its limit under load is only doing that, as Home and Logs say too.
  const asBuilt = !!limit && !runsHot(limit, limit, { cpu: part.name, kind: pc.kind, load: part.load });
  const now = useMemo(() => cpuNow(unit, rows, { limit, asBuilt }), [unit, rows, limit, asBuilt]);
  return { now, rows };
}
