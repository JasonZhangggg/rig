// Everything a visual may be built from: what Rig has read of the PC and recorded on it. The chat's tool, the demo and
// the tests each fill this from their own side.

import type { BoardShape } from "../build";
import type { Change, Range } from "../client";
import type { Manual, ManualPage } from "../manuals";
import type { HistoryPoint, PC } from "../model";
import type { PCEvent, Recording, RecordingInfo } from "../recordings";
import type { Inventory, SystemFacts } from "../telemetry";
import type { Visual } from "./types";

export interface VisualData {
  view: PC;
  facts: SystemFacts | null;
  inventory: Inventory | null;
  now: number;
  timeZone?: string;
  /** Ten-minute history, oldest first. */
  history(range: Range): Promise<HistoryPoint[]>;
  /** Newest first. */
  events: readonly PCEvent[];
  changes: readonly Change[];
  /** Without their readings. The background log's days are among them (ids `bg-d-…`). */
  recordings: readonly RecordingInfo[];
  recording(id: string): Promise<Recording | null>;
  manuals: readonly Manual[];
  manualPage(manualId: string, page: number): Promise<ManualPage | null>;
  /** This PC's own board: from Rig's record of the model or its manual's drawing. A typical one says so in `source`. Null on a laptop. */
  board(): Promise<BoardShape | null>;
}

/**
 * A visual and what it says in figures, for Claude to write its words around; or why there isn't one, in words the
 * person can read as they are. `hint` is for Claude alone: what it could ask for instead.
 */
export type Built = { visual: Visual; says: string } | { none: string; hint?: string };

/**
 * The fields a call can hold, each meaning the same thing whatever it shows. All of them pick something Rig has; none
 * is a figure, a title or a caption to draw.
 */
export const VISUAL_FIELDS = {
  game: { type: "string", description: "A game's name as the person says it. A short form is fine." },
  measure: { type: "string", enum: ["temperature", "usage", "fans", "memory", "drive", "motherboard"], description: "Which readings. Default temperature. drive is how hot the main drive is." },
  from: { type: "string", description: "Start of a stretch." },
  to: { type: "string", description: "End of a stretch. Default now." },
  at: { type: "string", description: "A moment inside the thing meant." },
  against: { type: "string", description: "\"earlier\", or a moment inside the other one." },
  part: { type: "string", description: "A part by its id in the PC block." },
  of: { type: "string", description: "What to count or list. The choices are with each kind." },
  drive: { type: "string", description: "A drive's letter, like C." },
  place: { type: "string", description: "A slot, connector, header, port or screen: its printed name (M2_2, CPU_FAN) or plain words." },
  add: { type: "string", enum: ["memory", "storage", "graphics"], description: "The kind of part to find a place for." },
  incident: { type: "string", description: "A crash's or shutdown's ref in the PC block's incidents, like i2." },
  change_id: { type: "string", description: "A change's id in rigChanges." },
  manual_id: { type: "string", description: "A manual's id in the PC block's manuals." },
  page: { type: "integer", description: "A page of that manual." },
  find: { type: "string", description: "A name printed on that page to ring, exactly as printed." },
} as const;
export type VisualField = keyof typeof VISUAL_FIELDS;

/** What Claude's call holds, unchecked. */
export type VisualInput = Readonly<{ what?: unknown } & Partial<Record<VisualField, unknown>>>;

/** Something Claude can ask to show. Adding one is a row in `VISUAL_KINDS` (build.ts). */
export interface VisualKind {
  what: string;
  /** The questions it answers, for Claude. */
  answers: string;
  /** The fields it reads. */
  fields: readonly VisualField[];
  /** What they pick here, for Claude. */
  takes: string;
  build(input: VisualInput, d: VisualData): Promise<Built> | Built;
}

export const none = (why: string, hint?: string): Built => ({ none: why, ...(hint ? { hint } : {}) });
export const textOf = (v: unknown, max = 80): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A time Claude wrote: ISO 8601 with an offset. Undefined when it isn't one. */
export function timeOf(v: unknown): number | undefined {
  const t = typeof v === "string" && /T.*(Z|[+-]\d\d:\d\d)$/i.test(v) ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 0 ? t : undefined;
}
