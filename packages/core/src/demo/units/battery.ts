// The demo laptops' batteries as the helper answers it, matching their inventories (fixtures/*.inventory.json). Every figure is made up.
import type { FactTable, NoValue, UnitFacts } from "../../sheet";
import { demoUnit, type DemoPc } from "./fill";

const no = (say: string): NoValue => ({ why: "unsupported", say });

/** Windows' battery report, week by week: from what it held when the report starts to what it holds now. */
function history(from: number, to: number, cycles: number, weeks = 40): FactTable {
  const last = Date.UTC(2026, 11, 14);
  return {
    cols: ["Week from", "Held when full", "Charge cycles"],
    rows: Array.from({ length: weeks }, (_, i) => {
      const back = i / (weeks - 1), dip = [0, 0.1, -0.1, 0.1][i % 4];
      return [new Date(last - i * 7 * 86_400_000).toISOString().slice(0, 10), `${(to + (from - to) * back + (i ? dip : 0)).toFixed(1)} Wh`, Math.round(cycles - back * cycles * 0.45)];
    }),
  };
}

const units: Partial<Record<DemoPc, () => UnitFacts>> = {
  pebble: () => demoUnit("battery", "battery0", "Battery", {
    full: "66.8 Wh", design: "75.0 Wh", cycles: 212, name: "ASUS Battery C41N2302", maker: "ASUS", chemistry: "Lithium-ion", voltage: 15.48, made: "2024-02-19", serial: "RIGDEMO2", id: "RIGDEMO2ASUS",
    low: "10% (6.7 Wh)", critical: "5% (3.3 Wh)", relative: "Watt-hours", reportEstimate: "7 h 10 min", reportNew: "8 h 2 min", history: history(71.6, 66.8, 212),
  }),
  comet: () => demoUnit("battery", "battery0", "Battery", {
    full: "68.9 Wh", design: "73.0 Wh", cycles: 141, name: "ASUS Battery C41N2305", maker: "ASUS", chemistry: "Lithium-ion", voltage: 15.44,
    low: "10% (6.9 Wh)", critical: "5% (3.4 Wh)", relative: "Watt-hours", history: history(71.2, 68.9, 141, 24),
  }, [[no("Few batteries say"), "made"], [no("This battery doesn't say"), "serial id"], [no("Windows hasn't seen it on battery long enough to tell"), "reportEstimate reportNew"]]),
};
export const batteryUnits = (pc: DemoPc): UnitFacts[] => { const u = units[pc]?.(); return u ? [u] : []; };
