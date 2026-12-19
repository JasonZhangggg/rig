// The parts the 3D view draws without knowing them. Windows doesn't report a desktop's case, power supply or (usually)
// its cooler, so the view draws typical ones.

import type { CoolerShape } from "./build";
import type { BoardLayout } from "./boardLayout";
import { pcBuild, type BuildFacts } from "./pcBuild";
import type { PC } from "./model";

/**
 * The processor cooler the 3D view draws (pcBuild): the PC's own build, else the person's pick under Customize, else
 * Rig's guess (pc.cooler, from guessCooler), else a typical air cooler. The Cooling page goes by the same, so it never
 * says other than what's drawn.
 */
export function drawnCooler(pc: BuildFacts): CoolerShape {
  return pcBuild(pc).cooler;
}

/**
 * The parts of a desktop the 3D view draws as typical ones, as a person names them, or none. The build is the one the view
 * draws (pcBuild): `layout` is the board's layout from its manual, as the view has it. A laptop is drawn from its own
 * size, so it has none.
 */
export function typicalParts(pc: Pick<PC, "kind"> & BuildFacts, layout?: BoardLayout | null): string[] {
  if (pc.kind === "laptop") return [];
  const b = pcBuild(pc, layout);
  const typical = b.case.source === "generic";
  // A board Rig has no layout for is drawn as a typical board its size; a card Rig can't name, as a typical card.
  const drawn = (s: string | undefined) => s === "generic" || s === "estimated";
  return [
    ...(typical ? ["case", "case fans"] : []),
    // Rig never reads a power supply's model, so its box is always a typical one.
    "power supply",
    ...(b.cooler.source === "generic" ? ["cooler"] : []),
    ...(drawn(b.board.source) ? ["motherboard layout"] : []),
    ...(b.gpu && drawn(b.gpu.source) ? ["graphics card"] : []),
  ];
}

/**
 * Why the cooler is drawn as it is, when Rig guessed it from what it reads (guessCooler): "The cooler is drawn as liquid
 * cooled because something is plugged into the board's pump header (AIO Pump). Change it under Customize on My PC."
 * Null when the person picked it, when nothing was found, and on a laptop.
 */
export function coolerLine(pc: Pick<PC, "kind"> & BuildFacts): string | null {
  if (pc.kind === "laptop" || !pc.cooler?.because) return null;
  const c = drawnCooler(pc);
  if (c.source === "picked" || c.source === "generic") return null;
  return `The cooler is drawn as ${c.kind === "aio" ? "liquid" : "air"} cooled because ${pc.cooler.because}. Change it under Customize on My PC.`;
}
