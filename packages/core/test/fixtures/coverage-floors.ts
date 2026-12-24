import type { SheetPart } from "../../src";

/** For each part: how many fields the tools' lists hold at least, and how many of them Rig can't show at most. */
export const floors: Partial<Record<SheetPart, { fields: number; gaps: number }>> = {
  gpu: { fields: 136, gaps: 11 },
};
