import { createContext } from "react";
import type { SensorRow } from "@rig/core";

/** What a part's figures, its chart and its list of sensors tell each other: a figure pressed is drawn, and a sensor said in the figures isn't said again in the list. */
export interface ChartAt {
  /** Its place on Performance, for its readings over the past. Missing where Rig keeps none. */
  place?: string;
  /** The chart's metric, by its sensor's row. */
  picked: string | null;
  pick: (id: string) => void;
  /** The metric the chart draws now, picked or not. */
  drawn: string | null;
  drew: (id: string) => void;
  /** Every sensor is listed under it. */
  full: boolean;
  /** The sensors the figures say, by reading id. */
  said: (ids: readonly string[]) => void;
}
export const ChartCtx = createContext<ChartAt | null>(null);
/** Whether a sensor has a line to draw: a number, not a word. */
export const draws = (row: SensorRow | undefined): row is SensorRow => row?.reading?.value != null && row.reading.text === undefined;

/** How far back the live charts of a page reach, in ms: a minute, as in Task Manager, or five. */
export const SpanCtx = createContext(60_000);
export const spanWords = (ms: number) => (ms === 60_000 ? "Last minute" : `Last ${ms / 60_000} minutes`);
