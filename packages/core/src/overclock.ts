// What's set past the speed a part is sold at, beside that speed. Only from a stock value Rig has: the maker's published
// boost, the driver's own default, the sticks' rating. Without one there is nothing to compare, so nothing is said.
import { memorySpeed } from "./memorySpeed";
import { cpuOf } from "./partData";
import { factOf, figureOf, limitOf } from "./sheet/sheet";
import type { UnitFacts } from "./sheet/model";
import type { TurboStep } from "./cpuCores";

/** MHz for a clock, MT/s for memory. */
export interface Overclock { stock: number; set: number }
export interface CpuOverclock extends Overclock { stockTimes: number; times: number }

/**
 * The processor's highest boost, when its multiplier is set over the published one. With more cores busy the makers publish
 * no figure, so only the first step has a stock value. A locked one can't be raised, whatever a list says of it.
 */
export function cpuOverclock(unit: UnitFacts | undefined, steps: readonly TurboStep[], busMhz: number): CpuOverclock | undefined {
  // Straight from the published list: what the PC gives as its boost is the first step itself, raised or not.
  const brand = factOf(unit, "cpu.brand"), stock = unit && cpuOf({ name: typeof brand === "string" ? brand : unit.name })?.boostMhz, top = steps[0];
  if (stock === undefined || !top || factOf(unit, "cpu.unlocked") === "Multiplier locked") return undefined;
  const stockTimes = Math.round(stock / busMhz);
  return top.times > stockTimes ? { stock, set: top.mhz, stockTimes, times: top.times } : undefined;
}

/** A graphics card's boost or memory clock, when it's set over the one the driver says it came with. */
export function gpuOverclock(unit: UnitFacts | undefined, which: "boost" | "memory"): Overclock | undefined {
  const stock = limitOf(unit, which === "boost" ? "gpu.clock.defaultBoost" : "gpu.clock.defaultMemory"), now = figureOf(unit, `gpu.clock.${which}`);
  // One that's only looked up is another card's figure, not how this one is set.
  return stock !== undefined && !now?.said && typeof now?.value === "number" && now.value > stock ? { stock, set: now.value } : undefined;
}

/** Memory over its sticks' rating. */
export function memoryOverclock(units: readonly UnitFacts[] | undefined): Overclock | undefined {
  const m = memorySpeed(units);
  return m?.overclocked && m.now !== undefined && m.rated ? { stock: m.rated.mts, set: m.now } : undefined;
}
