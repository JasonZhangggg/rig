import type { SheetPart } from "../../src";

/** For each part: how many fields the tools' lists hold at least, and how many of them Rig can't show at most. */
export const floors: Partial<Record<SheetPart, { fields: number; gaps: number }>> = {
  gpu: { fields: 231, gaps: 11 },
  cpu: { fields: 104, gaps: 16 },
  motherboard: { fields: 68, gaps: 7 },
  windows: { fields: 18, gaps: 0 },
  ram: { fields: 133, gaps: 54 },
  ssd: { fields: 136, gaps: 2 },
};
