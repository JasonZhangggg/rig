// A PC as the rules read it: facts by their id, the main unit first, with nothing when there's no value.
import { factRow, groupsFor, unitsOf } from "../sheet/sheet";
import { isTable, type FactTable, type FactValue, type SheetPart, type UnitFacts } from "../sheet/model";
import { readingDefs, readingsFor } from "../sheet/readings";
import type { AdviceInput } from "./model";

export interface Facts {
  input: AdviceInput;
  units(part: SheetPart): UnitFacts[];
  /** A fact by its sheet id. Without a unit: the first unit of the part that has such a row, so "ram.speed" is all memory's and "ram.profiles" the first stick's. */
  value(id: string, unit?: UnitFacts): FactValue | undefined;
  text(id: string, unit?: UnitFacts): string | undefined;
  number(id: string, unit?: UnitFacts): number | undefined;
  /** Undefined when nothing says. */
  yes(id: string, unit?: UnitFacts): boolean | undefined;
  table(id: string, unit?: UnitFacts): FactTable | undefined;
  /** A live reading by its id in sheet/readings: the first sensor it covers. */
  reading(id: string): number | undefined;
}

const partOf = (id: string) => id.slice(0, id.indexOf(".")) as SheetPart;

export function factsOf(input: AdviceInput): Facts {
  const units = (part: SheetPart) => unitsOf(input.pc.units, part);
  const value: Facts["value"] = (id, unit) => factRow(unit ?? units(partOf(id)).find((u) => groupsFor(u).some((g) => g.fields.some((f) => f.id === id))), id)?.value;
  const as = <T extends FactValue>(is: (v: FactValue) => v is T) => (id: string, unit?: UnitFacts): T | undefined => { const v = value(id, unit); return v !== undefined && is(v) ? v : undefined; };
  return {
    input, units, value,
    text: as((v): v is string => typeof v === "string"),
    number: as((v): v is number => typeof v === "number"),
    yes: as((v): v is boolean => typeof v === "boolean"),
    table: as(isTable),
    reading: (id) => {
      const def = readingDefs(partOf(id)).find((d) => d.id === id);
      return (def && readingsFor(def, (input.pc.readings ?? []).filter((r) => r.part === partOf(id))).find((r) => r.value != null)?.value) ?? undefined;
    },
  };
}
