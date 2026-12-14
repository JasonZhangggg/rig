// The memory sticks for the memory page: each in its slot, with the speed it runs at against the speed its kit is sold
// at, and its rated latency, both read from the kit's part number where the maker writes them there.
import type { BoardFacts } from "./model";
import { slotName, type BoardShape } from "./build";
import { memoryIn } from "./boardUsage";
import { ratedLatency, ratedSpeed } from "./diagnose";

export interface StickNow {
  /** The slot's name on the board ("A2"), or as Windows gives it. */
  slot?: string;
  /** The slot's id on the 3D board, when Rig knows the board's layout. */
  slotId?: string;
  gb: number;
  maker?: string;
  /** MT/s it runs at now. */
  mts?: number;
  /** MT/s its kit is sold at. */
  ratedMts?: number;
  /** Its rated CAS latency. */
  cl?: number;
  /** The part number printed on it, as Windows reads it. */
  partNumber?: string;
  /** Runs well below its kit's speed: a memory profile (XMP or EXPO) is off in the BIOS. */
  slow: boolean;
}

/**
 * Each stick, in the board's slot order where Rig knows the board. Some boards report the memory clock, half the
 * transfer rate: that counts as full speed. guessed: Windows didn't name the slots, so they're where boards put sticks first.
 */
export function memorySticks(board: BoardShape | undefined, facts: BoardFacts): { sticks: StickNow[]; guessed: boolean } {
  const now = (m: BoardFacts["memory"][number], slot?: string, slotId?: string): StickNow => {
    const rated = ratedSpeed(m.partNumber) ?? undefined;
    const cl = ratedLatency(m.partNumber) ?? undefined;
    const halfClock = !!(rated && m.mts && Math.abs(m.mts * 2 - rated) <= rated * 0.06);
    const mts = halfClock ? m.mts! * 2 : m.mts;
    return {
      ...(slot ? { slot } : {}), ...(slotId ? { slotId } : {}), gb: m.gb, ...(m.maker ? { maker: m.maker } : {}),
      ...(mts ? { mts } : {}), ...(rated ? { ratedMts: rated } : {}), ...(cl ? { cl } : {}), ...(m.partNumber ? { partNumber: m.partNumber } : {}),
      slow: !!(rated && mts && rated >= mts * 1.12),
    };
  };
  if (!board) return { sticks: facts.memory.map((m) => now(m, slotName(m.slot) ?? m.slot?.replace(/^(?:DIMM|CHANNEL)[\s_-]*/i, ""))), guessed: false };
  const { dimms, placed, guessed } = memoryIn(board, facts);
  return { sticks: dimms.filter((d) => placed.has(d.name)).map((d) => now(placed.get(d.name)!, d.name, d.id)), guessed };
}
