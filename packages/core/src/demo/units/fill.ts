// The demo PCs' part sheets are written by hand, so a fact one of them leaves out is answered like a real helper would:
// with a reason, never with nothing.
import { fieldsOf } from "../../sheet/fields";
import type { FactValue, NoValue, SheetPart, UnitFacts } from "../../sheet/model";

export type DemoPc = "atlas" | "pebble" | "comet" | "forge";
/** Several facts with one reason: [reason, "a b c"] where a to c are ids without the part. */
export type Without = [NoValue, string];

export function demoUnit(part: SheetPart, id: string, name: string, have: Record<string, FactValue>, without: Without[] = []): UnitFacts {
  const facts: UnitFacts["facts"] = {};
  for (const [no, ids] of without) for (const f of ids.split(" ")) facts[`${part}.${f}`] = no;
  for (const [f, v] of Object.entries(have)) facts[`${part}.${f}`] = v;
  for (const f of fieldsOf(part).groups.flatMap((g) => g.fields)) if (f.from.includes("pc")) facts[f.id] ??= { why: "unsupported" };
  return { part, id, name, main: true, facts };
}
