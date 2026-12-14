// The motherboard's own temperature, and the board inputs that aren't wired to anything. A board's sensor chip has
// several temperature inputs: one usually follows the processor ("CPU Core", "CPU Socket"), some sit by the power
// parts or the chipset, and some have nothing on them at all. Those read a fixed, impossible value all session.
import type { Snapshot } from "./telemetry";

type Temp = { hw: string; type: string; value: number | null; min?: number | null; max?: number | null };

// Every part with its own sensor runs at least a little above the room, and anything inside the case is at least as
// warm as the room, so a real board reading isn't far below the coolest of them.
const BELOW_COOLEST = 10;

/** Names of board inputs that follow the processor, its power parts or the chipset rather than the board itself. */
const notTheBoard = /cpu|core|socket|vrm|mos|pch|chipset|soc|pump|liquid|water|coolant/i;

/** The coolest reading of a part with its own sensor (processor, graphics, drives, memory), for comparing board inputs with. */
export function coolestPart(temps: readonly { hw: string; type: string; value: number | null }[]): number | undefined {
  const v = temps.filter((s) => s.type === "temperature" && s.hw !== "board" && s.value != null && s.value > 0 && s.value < 127).map((s) => s.value!);
  return v.length ? Math.min(...v) : undefined;
}

/**
 * A board temperature input with nothing plugged into it: it reads something no running PC can be, below freezing or
 * the chip's top value, or it hasn't moved all session and is far colder than every part that has its own sensor.
 */
export function unplugged(s: Temp, coolest: number | undefined): boolean {
  if (s.hw !== "board" || s.type !== "temperature" || s.value == null) return false;
  if (s.value <= 0 || s.value >= 127) return true;
  const flat = s.min != null && s.max != null && s.min === s.max;
  return flat && coolest != null && s.value < coolest - BELOW_COOLEST;
}

/**
 * The board's own temperature: an input the board names as its own ("System", "Motherboard"), else the first that
 * isn't the processor's, the power parts' or the chipset's, leaving out inputs with nothing on them. None when only
 * those are left, rather than the processor's heat under the board's name.
 */
export function boardTemp(snap: Snapshot | null | undefined) {
  const sensors = snap?.sensors ?? [];
  const coolest = coolestPart(sensors);
  const temps = sensors.filter((s) => s.hw === "board" && s.type === "temperature" && s.value != null && !unplugged(s, coolest));
  return temps.find((s) => /system|motherboard|board/i.test(s.name) && !notTheBoard.test(s.name)) ?? temps.find((s) => !notTheBoard.test(s.name));
}
