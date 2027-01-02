// The visuals Claude can ask for. Each row says which questions it answers and builds its drawing from the PC's own
// data. A new kind is a row here; a new look is a drawing in types.ts and its view in the chat.

import { boardSpot } from "./board";
import { none, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { gameSession } from "./game";
import { manualPage } from "./page";
import { headerPinMap } from "./pins";
import { portRow } from "./ports";
import { readings } from "./stretch";

export const VISUAL_KINDS: readonly VisualKind[] = [gameSession, readings, boardSpot, headerPinMap, portRow, manualPage];

/** Builds the visual Claude asked for, or says why it can't. Never throws: data that can't be read is a reason too. */
export async function buildVisual(input: VisualInput, d: VisualData): Promise<Built> {
  const kind = VISUAL_KINDS.find((k) => k.what === input.what);
  if (!kind) return none("Rig has nothing like that to draw.", `what must be one of: ${VISUAL_KINDS.map((k) => k.what).join(", ")}.`);
  try { return await kind.build(input, d); } catch { return none("Rig couldn't read what that needs just now.", "Answer from what you have, and say so."); }
}
