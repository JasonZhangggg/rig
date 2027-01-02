// What Ask can show in an answer besides words: a graph, a table, the board with a slot marked, a page of a manual.
// Rig builds each one from what it has read or recorded (build.ts); Claude only says which, so no number, name or place
// in one is Claude's. What's drawn is kept whole on the answer, so a chat opened a month later shows what was true then.
//
// A kind Claude can ask for (`VisualKind`) turns into one of these drawings. Several kinds share a drawing.

import type { BoardShape } from "../build";
import type { ReadingUnit } from "../model";

/** A stretch of time, ms. The screen words it ("Last night, 8:10 to 9:55 PM"). */
export interface Span { from: number; to: number }

interface Base {
  /** What it shows, in a few words: "League of Legends". Never the finding, which the answer's own words say. */
  title: string;
  /** When the readings are from. */
  span?: Span;
  /** What the title leaves out, when it isn't a time: "MSI MAG B650 TOMAHAWK WIFI". */
  sub?: string;
  /** One plain line under the drawing, only for what would mislead without it. */
  note?: string;
  /** Where the same thing is in Rig, made by `appLink` or `manualLink`. */
  open?: string;
}

/** What a figure counts. Temperatures are always °C here; the screen shows the person's unit. */
export type FigureUnit = ReadingUnit | "hours" | "times" | "seconds" | "gb";

export interface VisualLine {
  name: string;
  /** The line the answer is about, drawn in the chart's one blue. Exactly one line leads. */
  lead?: true;
  high: number | null;
  /** What it read most of the time: the middle reading. */
  usual: number | null;
}
/** Readings over time. `elapsed`: times count from the start of each stretch, so two of them lie on each other. */
export interface LinesVisual extends Base {
  kind: "lines";
  unit: ReadingUnit;
  lines: VisualLine[];
  /** A time, then a value for each of `lines`. */
  points: [number, ...(number | null)[]][];
  limit?: { v: number; guess?: true };
  elapsed?: true;
  /** With `elapsed`: when each of `lines` is from, in their order. */
  spans?: Span[];
  /** The one moment to point at on the lead line: its highest. */
  peak?: { t: number; v: number };
  /** What happened along the way, as thin numbered lines named under the chart. */
  marks?: { t: number; label: string }[];
  /** When nothing was recorded inside the stretch. */
  gaps?: Span[];
}

/** Two figures per row, then and now. `of`: what the bars run up to, so a small change looks as small as it is. */
export interface PairsVisual extends Base {
  kind: "pairs";
  unit: FigureUnit;
  of?: { v: number; guess?: true };
  /** What the two figures are: "Before", "After". */
  was: string; now: string;
  rows: { name: string; was: number; now: number; lead?: true }[];
}

/** One figure per row, longest bar first unless the order means something. `of`: what the bar runs up to, like a limit. */
export interface BarsVisual extends Base {
  kind: "bars";
  unit: FigureUnit;
  rows: {
    name: string; v: number; of?: number; guess?: true; says?: string; lead?: true;
    /** What it read most of the time, where `v` is its highest. */
    usual?: number;
    /** At or past its limit, and not as it's built to run: the one row in the needs-a-look color. */
    look?: true;
  }[];
}

/** One column per day, or per start of Windows. A day with no reading is null, which isn't zero. */
export interface ColumnsVisual extends Base {
  kind: "columns";
  unit: FigureUnit;
  each: "day" | "start";
  cols: { t: number; v: number | null }[];
  /** The column to look at first, by its place. */
  lead?: number;
  /** Every column together, where adding them up means something. */
  sum?: number;
}

/** What happened, in order, oldest first. */
export interface EventsVisual extends Base {
  kind: "events";
  rows: { t: number; title: string; says?: string; /** It happened this many times in a row; `t` is the first. */ times?: number; /** The moment asked about. Exactly one. */ lead?: true }[];
}

/** One drive's space. Parts are largest first; `top` is the biggest things in one. */
export interface SpaceVisual extends Base {
  kind: "space";
  total: number; free: number;
  parts: { name: string; gb: number; top?: { name: string; gb: number }[] }[];
}

/** The motherboard from above with its spots lit. */
export interface BoardVisual extends Base {
  kind: "board";
  board: BoardShape;
  /** Board item ids, the one to use first. */
  spots: string[];
  /** The name to write beside the spot, as it's printed on the board where Rig knows it. */
  label: string;
}

/** One small header's pins, as they sit on the board. */
export interface PinsVisual extends Base {
  kind: "pins";
  cols: number; rows: number;
  /** In grid order, row by row from the top. `name` null: the pin isn't there or isn't used. */
  pins: { n: number; name: string | null; gone?: true; lit?: true }[];
}

/** A row of plugs on the back of the PC, with what's in them. */
export interface PortsVisual extends Base {
  kind: "ports";
  ports: {
    /** The plug's shape: "hdmi", "dp", "usb-c", "usb"... */
    kind: string;
    name: string;
    /** How many of it, when they're drawn as one. */
    count?: number;
    /** What's in it, when Windows says. With "maybe", what may be: Windows doesn't say which of several it's in. */
    holds?: string;
    state: "used" | "free" | "maybe" | "unknown";
    /** The one the answer is about. Every one of a "maybe" row, when it's in one of those. */
    pick?: true;
  }[];
}

/** One page of a manual Rig has read. The screen draws it from the PDF on this device. */
export interface PageVisual extends Base {
  kind: "page";
  manualId: string;
  page: number;
  /** A name printed on the page to ring, already found in the page's text. */
  find?: string;
}

export interface TableVisual extends Base {
  kind: "table";
  head: string[];
  rows: string[][];
  /** The columns that hold figures, lined up on the right. */
  figures?: number[];
  /** The row to look at first. */
  lead?: number;
}

export type Visual =
  | LinesVisual | PairsVisual | BarsVisual | ColumnsVisual | EventsVisual | SpaceVisual | BoardVisual | PinsVisual | PortsVisual | PageVisual | TableVisual;
export type Drawing = Visual["kind"];

/** A visual where it came in the answer: after this much of its text. */
export interface ShownVisual { at: number; visual: Visual }

/** An answer shows at most this many: past two, they're a page of charts and not an answer. */
export const VISUALS_MAX = 2;
/** As many readings as one line keeps, so a saved chat stays small. */
export const VISUAL_POINTS = 240;
