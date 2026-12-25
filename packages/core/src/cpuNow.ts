// A processor right now, as its page draws it: the readings its drawing carries, and what keeps it from going faster.
// Intel's says what that is. For AMD's it's worked out, and only where the watts or the heat stand at their own limit.
import type { FigureId } from "./sheet/factIds";
import { factOf, limitOf } from "./sheet/sheet";
import type { SensorRow } from "./sheet/readings";
import type { UnitFacts } from "./sheet/model";

export interface CpuNow {
  /** °C. */
  temp?: number;
  /** % of all of it. */
  load?: number;
  /** Its clock, MHz: all cores on average since the last reading, as Task Manager has it, or with `average` false the fastest core's step of the moment. */
  mhz?: number;
  average?: boolean;
  watts?: number;
  /** What holds it back. Missing at rest, or when nothing does. `look`: it's worth fixing, where a power limit under full load is normal. */
  hold?: { place: "power" | "heat"; look?: boolean };
  /** How it is, in 2 to 6 words. Missing with nothing to go on. */
  says?: string;
}

/** Under this it's resting, whatever it gives as the reason. */
const REST = 15;
/** From here a limit is said to hold it back. Under it, there just isn't more work. */
const WORKS = 50;
/** How close to a limit counts as at it, where the processor doesn't say. */
const NEAR_WATTS = 0.97, NEAR_HEAT = 2;
/** One core this busy, with the rest this idle on average, is how games and most apps run. */
const ALONE = 80, IDLE = 35;

const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** Where heat slows it down as it's set, °C: its limit, or lower where the PC's maker set it so ("10° lower: it slows down at 100°C"). */
export function slowsAt(unit: UnitFacts | undefined): number | undefined {
  const set = /slows down at (\d+)/.exec(String(factOf(unit, "cpu.tjOffset") ?? ""))?.[1];
  return set ? Number(set) : limitOf(unit, "cpu.tjmax");
}

/** `limit`: where heat slows it down, °C. `asBuilt`: it's made to run at that limit under load, so being there is nothing to look at. */
export function cpuNow(unit: UnitFacts | undefined, rows: readonly SensorRow[], o: { limit?: number; asBuilt?: boolean } = {}): CpuNow {
  const all = (id: string) => rows.flatMap((r) => ((r.id === id || r.id.startsWith(`${id}:`)) && r.reading?.value != null ? [r.reading.value] : []));
  const one = (id: string) => all(id)[0];
  const limitAt = (id: FigureId) => limitOf(unit, id);
  const steps = all("cpu.clock.cores"), clock = one("cpu.clock.now") ?? (steps.length ? Math.max(...steps) : undefined), temp = one("cpu.temp.package"), load = one("cpu.load.total"), watts = one("cpu.power.package");
  const now: CpuNow = { temp, load, watts, ...(clock !== undefined ? { mhz: clock, average: one("cpu.clock.now") !== undefined } : {}) };
  if (load === undefined) return now;

  const reason = rows.find((r) => r.id === "cpu.limits")?.reading?.text, heat = slowsAt(unit) ?? o.limit;
  const ppt = limitAt("cpu.ppt"), socket = one("cpu.power.ppt") ?? watts;
  const hot = reason === undefined ? temp !== undefined && heat !== undefined && temp >= heat - NEAR_HEAT : /temperature/i.test(reason);
  const told = /PROCHOT|told to slow/i.test(reason ?? "");
  const power = reason === undefined ? socket !== undefined && ppt !== undefined && socket >= ppt * NEAR_WATTS : /power limit|current limit/i.test(reason);
  // Which limit it stands at: the lowest one the watts reach.
  const at = [limitAt("cpu.pl1"), ppt, limitAt("cpu.pl2")].find((w) => w !== undefined && watts !== undefined && watts <= w * 1.05 && watts >= w * 0.9);
  if (load >= REST && told) return { ...now, hold: { place: "heat", look: true }, says: "Slowed down by the board" };
  if (load >= WORKS && hot) return { ...now, hold: { place: "heat", ...(o.asBuilt ? {} : { look: true }) }, says: "Heat limited" };
  if (load >= WORKS && power) return { ...now, hold: { place: "power" }, says: `Power limited${at ? `, ${whole(watts!)} of ${whole(at)} W` : ""}` };

  const cores = all("cpu.load.cores").sort((a, b) => b - a), rest = cores.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, cores.length - 1);
  if (cores.length >= 4 && cores[0] >= ALONE && rest <= IDLE) return { ...now, says: "One core does most of it" };
  return { ...now, says: load < REST ? "Resting" : load < WORKS ? `Light work, ${Math.round(load)}% load` : `Working, ${Math.round(load)}% load` };
}
