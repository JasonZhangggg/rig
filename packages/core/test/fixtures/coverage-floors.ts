import type { SheetPart } from "../../src";

/** For each part: how many fields the tools' lists hold at least, and how many of them Rig can't show at most. */
export const floors: Partial<Record<SheetPart, { fields: number; gaps: number }>> = {
  // What the chip can do (GpuApis.cs) alone; the rest of the card adds its own rows to both.
  gpu: { fields: 95, gaps: 0 },
};
