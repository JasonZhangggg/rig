// The visuals Claude can ask for. Each row says which questions it answers and builds its drawing from the PC's own
// data. A new kind is a row here; a new look is a drawing in types.ts and its view in the chat.

import { boardSpot } from "./board";
import { none, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { beforeAfter } from "./beforeAfter";
import { days } from "./days";
import { drive } from "./drive";
import { events } from "./events";
import { gameSession } from "./game";
import { games } from "./games";
import { partsNow } from "./partsNow";
import { manualPage } from "./page";
import { headerPinMap } from "./pins";
import { portRow } from "./ports";
import { readings } from "./stretch";
import { table } from "./table";

const TIMES = ["from", "to", "at"] as const;

export const VISUAL_KINDS: readonly VisualKind[] = [gameSession, readings, beforeAfter, games, days, partsNow, events, drive, table, boardSpot, headerPinMap, portRow, manualPage];

/** Builds the visual Claude asked for, or says why it can't. Never throws: data that can't be read is a reason too. */
export async function buildVisual(input: VisualInput, d: VisualData): Promise<Built> {
  const kind = VISUAL_KINDS.find((k) => k.what === input.what);
  if (!kind) return none("Rig has nothing like that to draw.", `what must be one of: ${VISUAL_KINDS.map((k) => k.what).join(", ")}.`);
  // A time that can't be read must not pass for one that wasn't given: that would draw another day as the one asked about.
  const unread = TIMES.filter((f) => typeof input[f] === "string" && input[f] && timeOf(input[f]) === undefined);
  if (unread.length) return none("Rig couldn't tell which time was meant.", `${unread.join(" and ")} must be ISO 8601 with the UTC offset, like nowISO.`);
  try { return await kind.build(input, d); } catch { return none("Rig couldn't read what that needs just now.", "Answer from what you have, and say so."); }
}
