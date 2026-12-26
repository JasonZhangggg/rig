import type { SheetPart } from "../../src";

/** For each part: how many fields the tools' lists hold at least, and how many of them Rig can't show at most. */
export const floors: Partial<Record<SheetPart, { fields: number; gaps: number }>> = {
  gpu: { fields: 340, gaps: 23 },
  cpu: { fields: 185, gaps: 38 },
  motherboard: { fields: 87, gaps: 13 },
  windows: { fields: 18, gaps: 0 },
  ram: { fields: 133, gaps: 49 },
  ssd: { fields: 136, gaps: 2 },
  display: { fields: 33, gaps: 1 },
  network: { fields: 11, gaps: 2 },
  audio: { fields: 5, gaps: 0 },
  battery: { fields: 12, gaps: 0 },
  psu: { fields: 6, gaps: 2 },
  fans: { fields: 12, gaps: 0 },
};
