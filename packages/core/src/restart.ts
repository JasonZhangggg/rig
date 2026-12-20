// A plain restart in a minute, for a plan's Restart step (plan.ts). Rig's own
// native op, made in the helper behind Windows' prompt like the memory test's
// restart: System32's shutdown.exe /r /t 60 by its full path, and Cancel is
// shutdown /a during that minute. It carries nothing but its name, so nothing
// the chat wrote reaches it, and Ask can offer it only as a plan's step, never
// on a card of its own.

import type { DiffRow } from "./model";

/** Restarts this PC in a minute. Takes nothing else. */
export interface RestartOp { name: "restart" }

/** How long the restart waits, the same as shutdown's /t 60 in the helper. */
export const RESTART_SECONDS = 60;

export const RESTART_PC_WORDS = {
  title: "Restarted the PC",
  tier: "Restarts this PC in one minute. Open apps close, so save your work first; Cancel stops it.",
  does: "Restarts Windows so the changes before it take effect. Rig opens again after and checks them.",
  row: ["Restart", "Not waiting", "In 1 minute"] as DiffRow,
  undo: "Cancel stops the restart during that minute. After it, there's nothing to put back.",
} as const;

export const canonicalRestart = (): RestartOp => ({ name: "restart" });

/** The card's and the changes log's row. */
export const restartRows = (): DiffRow[] => [RESTART_PC_WORDS.row];
