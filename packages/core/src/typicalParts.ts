// The parts the 3D view draws without knowing them. Windows doesn't report a desktop's case, power supply or (usually)
// its cooler, so the view draws typical ones; the screens say so rather than let the drawing pass for what's inside.

import { resolveBuild, type CoolerShape } from "./build";
import type { PC } from "./model";

/**
 * The processor cooler the 3D view draws (scene.ts): the PC's own build, else the person's pick under Customize, else
 * Rig's guess (pc.cooler, from guessCooler), else a typical air cooler. The note over the view and the Cooling page go by
 * the same, so they never say other than what's drawn.
 */
export function drawnCooler(pc: Pick<PC, "build" | "cooler" | "picks">): CoolerShape {
  return (pc.build ?? resolveBuild({ cooler: pc.cooler, picks: pc.picks?.cooler ? { cooler: pc.picks.cooler } : undefined })).cooler;
}

/**
 * The parts of a desktop the 3D view draws as typical ones, as a person names them, or none. The build is the one the view
 * draws (scene.ts): the PC's own, else the cooler its sensors or the person's pick name, and a typical case. A laptop is
 * drawn from its own size, so it has none.
 */
export function typicalParts(pc: Pick<PC, "kind" | "build" | "cooler" | "picks">): string[] {
  if (pc.kind === "laptop") return [];
  const b = pc.build ?? resolveBuild({ cooler: pc.cooler, picks: pc.picks?.cooler ? { cooler: pc.picks.cooler } : undefined });
  const typical = b.case.source === "generic";
  return [
    ...(typical ? ["case", "case fans"] : []),
    // Rig never reads a power supply's model, so its box is always a typical one.
    "power supply",
    ...(b.cooler.source === "generic" ? ["cooler"] : []),
  ];
}

/** The parts in a sentence: "The case, case fans, power supply and cooler are typical ones. Rig can't see them." */
export function typicalPartsLine(parts: readonly string[]): string | null {
  if (!parts.length) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `The ${list} ${parts.length === 1 ? "is a typical one" : "are typical ones"}. Rig can't see ${parts.length === 1 ? "it" : "them"}.`;
}

/**
 * Why the cooler is drawn as it is, when Rig guessed it from what it reads (guessCooler): "The cooler is drawn as liquid
 * cooled because something is plugged into the board's pump header (AIO Pump). Change it under Customize on My PC."
 * Null when the person picked it, when nothing was found (typicalPartsLine already calls it a typical one), and on a laptop.
 */
export function coolerLine(pc: Pick<PC, "kind" | "build" | "cooler" | "picks">): string | null {
  if (pc.kind === "laptop" || !pc.cooler?.because) return null;
  const c = drawnCooler(pc);
  if (c.source === "picked" || c.source === "generic") return null;
  return `The cooler is drawn as ${c.kind === "aio" ? "liquid" : "air"} cooled because ${pc.cooler.because}. Change it under Customize on My PC.`;
}
