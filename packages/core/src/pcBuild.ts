// The build the 3D view draws for a PC: what Windows says is in it, the board's layout read from its manual, and the
// models the person picked. Every screen that draws or describes the 3D PC uses this, so they all show the same parts.

import { resolveBuild, type BuildInput, type BuildShape } from "./build";
import { layoutFromReading, type BoardLayout } from "./boardLayout";
import type { PC } from "./model";

export type BuildFacts = Pick<PC, "build" | "cooler" | "picks" | "board" | "gpuSubsys" | "parts">;

/** What resolveBuild needs from a PC. `layout` is the board's layout from its manual, when Rig has read it. */
export function pcBuildInput(pc: BuildFacts, layout?: BoardLayout | null): BuildInput {
  const mb = pc.parts?.motherboard;
  // The board's facts say which card is in a slot, and leave it out when there's only the processor's own graphics.
  // Older helpers don't send them: then the card isn't known, and a typical one is drawn.
  const gpu = pc.board == null ? undefined
    : pc.board.gpu ? { name: pc.board.gpu, subsysVendor: pc.gpuSubsys?.vendor, subsysId: pc.gpuSubsys?.id } : null;
  return {
    gpu,
    ...(mb?.model ? { board: { manufacturer: mb.maker ?? "", product: mb.model } } : {}),
    ...(layout ? { boardLayout: layoutFromReading(layout) } : {}),
    // The memory sticks Windows reports, in the slots it names, so the view draws as many as are in.
    ...(pc.board?.memory.length ? { memory: { slotsTotal: pc.board.memorySlots, modules: pc.board.memory.map((m) => ({ slot: m.slot, partNumber: m.partNumber })) } } : {}),
    cooler: pc.cooler,
    picks: pc.picks,
  };
}

/** The PC's build: its own when it has one, else one made from what Rig knows of it. */
export function pcBuild(pc: BuildFacts, layout?: BoardLayout | null): BuildShape {
  return pc.build ?? resolveBuild(pcBuildInput(pc, layout));
}
