// Questions the demo's Ask answers with something drawn. The demo picks what to show the way Claude would and words the
// answer; the drawing and its figures come from the same builders a real answer uses, over the demo PC's own data.

import { buildVisual, type Visual, type VisualData, type VisualInput } from "../../visuals";
import { listAsks } from "./lists";
import { hardwareAsks } from "./hardware";
import { playAsks } from "./play";
import { recordAsks } from "./records";

export interface VisualAsk {
  asks: RegExp;
  /** What Rig is doing while it looks, as the chat shows it. */
  doing: string;
  show: (q: string, d: VisualData) => VisualInput;
  /** The answer's words, from the figures drawn. */
  says: (v: Visual, d: VisualData) => string;
}

const ASKS: readonly VisualAsk[] = [...playAsks, ...recordAsks, ...listAsks, ...hardwareAsks];

/** The demo's drawn answer to a question, or null when it isn't one of these. Data that isn't there is said, never drawn. */
export async function demoVisual(q: string, d: VisualData): Promise<{ doing: string; visual?: Visual; text: string } | null> {
  const ask = ASKS.find((a) => a.asks.test(q));
  if (!ask) return null;
  const built = await buildVisual(ask.show(q, d), d);
  return "none" in built ? { doing: ask.doing, text: built.none } : { doing: ask.doing, visual: built.visual, text: ask.says(built.visual, d) };
}
