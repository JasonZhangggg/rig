// Where the motherboard runs warm, from the board's own temperature sensors laid over its layout. A board reads three
// places worth seeing: the processor's socket, the power delivery beside it (VRM) and the chipset. Each is read
// against its own limit, so the 3D board can warm the right heatsink and the Slots tab can say where.
import type { Reading } from "./model";
import type { BoardItem, BoardShape } from "./build";
import { hotFrom } from "./limits";
import { keyReadings } from "./sensors";

export interface HeatSpot {
  key: "socket" | "power" | "chipset";
  /** What it is, in a word or two ("Power delivery"). */
  label: string;
  /** The same, short enough for a cell ("Power"). */
  short: string;
  /** The board items that warm with it, for the 3D board. Empty when the layout has none. */
  items: string[];
  /** °C now. */
  temp: number;
  /** °C where it's as hot as it should get: heat is read against this. */
  limit: number;
  /** °C it counts as hot from (hotFrom), Infinity for a socket whose processor runs there as built. */
  hot: number;
}

/** Each spot's sensor (by keyReadings' label) and the items on the board it sits under. */
const spots: { key: HeatSpot["key"]; reading: string; short: string; limit: number; on: (i: BoardItem) => boolean }[] = [
  { key: "socket", reading: "Processor socket", short: "Socket", limit: 95, on: (i) => i.kind === "socket" },
  // Power stages are rated well past 100°; boards keep them under about 105° in a hot case.
  { key: "power", reading: "Power delivery", short: "Power", limit: 105, on: (i) => i.kind === "heatsink" && /vrm|power/i.test(`${i.id} ${i.label}`) },
  { key: "chipset", reading: "Chipset", short: "Chipset", limit: 95, on: (i) => i.kind === "chipset" },
];

/**
 * The board's warm spots now, in the board's order: socket, power, chipset. A spot the board has no sensor for is left
 * out. cpuLimit is the processor's own limit when known: the socket sensor reads close to the processor.
 * cpuHot is where that processor counts as hot from now.
 */
export function boardHeat(board: BoardShape, readings: readonly Reading[], cpuLimit?: number, cpuHot = hotFrom(cpuLimit)): HeatSpot[] {
  const read = keyReadings("motherboard", readings);
  return spots.flatMap((s): HeatSpot[] => {
    const r = read.find((k) => k.label === s.reading);
    if (!r) return [];
    const own = s.key === "socket" && cpuLimit != null;
    const limit = own ? cpuLimit : s.limit;
    return [{ key: s.key, label: s.reading, short: s.short, items: board.items.filter(s.on).map((i) => i.id), temp: Math.round(r.value), limit, hot: own ? cpuHot : hotFrom(limit) }];
  });
}
