// The processor right now, for its page, and the line under its name.
import { useMemo } from "react";
import { cpuNow, runsHot, type CpuNow, type Part, type UnitFacts } from "@rig/core";
import type { TableRow } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { formatTemp } from "@rig/core";
import type { SheetPageDef } from "../sheets";
import { useSensorRows } from "../sensorRows";

export function useCpuNow(part: Part, unit: UnitFacts | undefined): { now: CpuNow; rows: TableRow[] } {
  const { pc } = useApp();
  const rows = useSensorRows("cpu", part), limit = part.limit;
  // A processor made to run at its limit under load is only doing that, as Home and Logs say too.
  const asBuilt = !!limit && !runsHot(limit, limit, { cpu: part.name, kind: pc.kind, load: part.load });
  const now = useMemo(() => cpuNow(unit, rows, { limit, asBuilt }), [unit, rows, limit, asBuilt]);
  return { now, rows };
}

export const useCpuLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ part, unit }) => {
  const { now } = useCpuNow(part, unit), inUnit = useTempUnit();
  return { say: now.says && (now.hold?.place === "heat" && now.temp !== undefined && now.says === "Heat limited" ? `Heat limited, ${formatTemp(now.temp, inUnit)}` : now.says), look: now.hold?.look };
};
