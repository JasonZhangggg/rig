import { HISTORY_WINDOW_MS, type HistoryPoint } from "../model";
import type { Inventory } from "../telemetry";
import { hotEvening } from "./logs";

const months = new Map<string, Map<number, HistoryPoint>>();

/**
 * The closed history windows already worked out for a demo PC, by their start. Every demo client shares them, since the
 * same PC, dust and week give the same readings: each client used to work out a month of its own, which was a quarter of
 * the time the screens' tests took. `born` is the start of the ten-minute window the client was made in.
 */
export function demoWindows(inv: Inventory, dust: number, born: number, now: number): Map<number, HistoryPoint> {
  // Free space isn't in the history, and changes as the demo clears and moves files.
  const { volumes: _, ...parts } = inv;
  const key = JSON.stringify([parts, dust, born, hotEvening(now), new Date(now).getTimezoneOffset()]);
  let kept = months.get(key);
  if (!kept) months.set(key, kept = new Map());
  return kept;
}

/** The start of the ten-minute window a moment is in. */
export const windowOf = (t: number) => t - (t % HISTORY_WINDOW_MS);
