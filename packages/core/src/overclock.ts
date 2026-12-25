// What's set past the speed a part is sold at, beside that speed. Only from a stock value Rig has: the maker's published
// boost, the graphics driver's own default, the sticks' rating. Without one there is nothing to compare, so nothing is said.
import { memorySpeed } from "./memorySpeed";
import { cpuOf } from "./partData";
import { factOf, figureOf, limitOf } from "./sheet/sheet";
import type { UnitFacts } from "./sheet/model";
import type { TurboStep } from "./cpuCores";

/** A bus reads a little off 100 MHz on every PC. */
const OVER = 1.01;

/** MHz for a clock, MT/s for memory. */
export interface Overclock { stock: number; set: number }
export interface CpuOverclock extends Overclock { stockTimes: number; /** The same as `stockTimes` where only the bus was raised. */ times: number }

/**
 * The processor's highest boost, when its multiplier is set over the published one. With more cores busy the makers publish
 * no figure, so only the first step has a stock value. A locked one can't be raised, whatever a list says of it.
 */
export function cpuOverclock(unit: UnitFacts | undefined, steps: readonly TurboStep[]): CpuOverclock | undefined {
  // Straight from the published list: what the PC gives as its boost is the first step itself, raised or not.
  const brand = factOf(unit, "cpu.brand"), stock = unit && cpuOf({ name: typeof brand === "string" ? brand : unit.name })?.boostMhz, top = steps[0];
  if (stock === undefined || !top || factOf(unit, "cpu.unlocked") === "Multiplier locked") return undefined;
  // Its multiples are of 100 MHz as sold, so a raised bus alone is an overclock with the multiplier it came with.
  const stockTimes = Math.round(stock / 100);
  return top.times > stockTimes || top.mhz > stock * OVER ? { stock, set: top.mhz, stockTimes, times: top.times } : undefined;
}

/** A graphics card's boost, when it's set over the one its driver says it came with. No driver gives that for its memory. */
export function gpuOverclock(unit: UnitFacts | undefined): Overclock | undefined {
  const stock = limitOf(unit, "gpu.clock.defaultBoost"), now = figureOf(unit, "gpu.clock.boost");
  // One that's only looked up is another card's figure, not how this one is set.
  return stock !== undefined && !now?.said && typeof now?.value === "number" && now.value > stock ? { stock, set: now.value } : undefined;
}

/** Memory over its sticks' rating. */
export function memoryOverclock(units: readonly UnitFacts[] | undefined): Overclock | undefined {
  const m = memorySpeed(units);
  return m?.overclocked && m.now !== undefined && m.rated ? { stock: m.rated.mts, set: m.now } : undefined;
}
