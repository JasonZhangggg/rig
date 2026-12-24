// The fan curve as it's drawn: this PC's own dots, and the ready curves a person may start from.
import { fanCurveFor, type FanUse, type Wish } from "./fanCurve";
import type { FanLine } from "./log";
import type { NonEmpty } from "./model";
import type { CurveTool, FanDot } from "./tools";

/** The same dot said once, however often the log has it: a week holds thousands, on a few hundred places. */
export const once = <T extends readonly number[]>(dots: readonly T[]): T[] => [...new Map(dots.map((d) => [d.join(), d])).values()];

export function curveTool({ fans, use, full, wish, slows, cool, where }: { fans: readonly FanLine[]; use: FanUse; full: number; wish: Wish; slows: number; /** Room under the limit before anything may run quieter, °C. */ cool: number; where: string }): CurveTool {
  const [first, ...more] = fans.map((f) => ({ name: f.name.replace("#", ""), dots: once(f.samples.map((s): FanDot => [Math.round(s.temp), Math.round(s.duty), Math.round(s.rpm / 10) * 10])) })), list: NonEmpty<CurveTool["fans"][number]> = [first, ...more];
  const at = (w: Wish) => fanCurveFor(use, full, w);
  return {
    kind: "curve", heat: fans[0].heat, card: fans[0].card, fans: list, games: [use.low, use.high], held: use.held, peak: use.peak, slows, limits: { floor: use.floor, full },
    curves: { quieter: at("quieter"), same: at("same"), cooler: at("cooler") }, start: wish, ...(use.peak > slows - cool ? { notQuieter: `It hit ${use.peak}°C this week` } : {}), where,
  };
}
