import { createContext, useContext, type MutableRefObject } from "react";
import { sheetOf, type FactValue, type FigureId, type ReadingId, type Reading, type Sheet, type SheetRow, type UnitFacts } from "@rig/core";

/** One unit's sheet, as the cards inside a PartSheet use it. */
export interface UnitSheet {
  unit: UnitFacts;
  sheet: Sheet;
  rows: Map<string, SheetRow>;
  /** Nothing is known of it yet and Rig is still reading: a value on its way is a grey place, not a missing one. */
  coming: boolean;
}

export interface SheetPage extends UnitSheet {
  /** The part's sensors now. */
  readings: readonly Reading[];
  /** What a live cell says while the part gives no readings: "Asleep". */
  noLive?: string;
  /** Opens one of the unit's deep groups, or one fact's long table, in the side sheet. */
  open: (id: string) => void;
  openIn: (unitId: string, id: string) => void;
  /** Opens a place of the page by its id, while the page has places (Places.tsx). */
  placed: MutableRefObject<((id: string) => void) | null>;
}

export const SheetCtx = createContext<SheetPage | null>(null);
export function useSheet(): SheetPage {
  const s = useContext(SheetCtx);
  if (!s) throw new Error("A sheet's cards go inside a PartSheet");
  return s;
}

export function unitSheet(unit: UnitFacts, coming = false): UnitSheet {
  const sheet = sheetOf(unit);
  return { unit, sheet, coming, rows: new Map(sheet.groups.flatMap((g) => g.rows).map((r) => [r.id, r])) };
}

const said = (r: SheetRow | undefined) => ({ value: r?.value, text: r?.text, ...(typeof r?.value === "number" ? { num: r.value } : {}) });
/** A fact of the unit on the page as this PC has it: its value, its words, or undefined. For a drawing; a FactRow says why one is missing. */
export function useFact(id: ReadingId): { value?: FactValue; text?: string; num?: number } {
  return said(useSheet().rows.get(id));
}
/** A limit, a published figure or a guess. What's drawn from it says which: `said` is the word where the label can't. */
export function useFigure(id: FigureId): { value?: FactValue; text?: string; num?: number; said?: string } {
  const r = useSheet().rows.get(id);
  return { ...said(r), ...(r?.said ? { said: r.said } : {}) };
}

/** A list of ids, where a group's id stands for all of its facts, as the rows themselves. */
export function rowsOf(s: Pick<UnitSheet, "sheet" | "rows">, ids: readonly string[]): SheetRow[] {
  return ids.flatMap((id) => s.sheet.groups.find((g) => g.id === id)?.rows ?? (s.rows.get(id) ? [s.rows.get(id)!] : []));
}
