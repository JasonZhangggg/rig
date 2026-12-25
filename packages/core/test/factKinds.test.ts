// What a fact is (read, a limit, looked up, a guess) is part of its field, and the ids the code may ask for follow from it.
import { describe, expect, it } from "vitest";
import { partFields, sheetParts, type FieldDef } from "../src/sheet";

const KINDS = ["now", "own", "sum", "limit", "model", "guess"];
const fields = sheetParts.flatMap((p) => partFields[p].groups.flatMap((g) => g.fields));
/** Whether a value may be taken as how this PC is. One that can come from a published list never may. */
const isReading = (f: FieldDef) => ["now", "own", "sum"].includes(f.is) && !f.from.includes("list");

describe("every fact says what it is", () => {
  it("has a kind on every field", () => {
    expect(fields.filter((f) => !KINDS.includes(f.is)).map((f) => f.id)).toEqual([]);
  });

  it("never calls a figure only the maker's list gives a reading", () => {
    expect(fields.filter((f) => !f.from.includes("pc") && !f.from.includes("sum") && !["limit", "model"].includes(f.is)).map((f) => f.id)).toEqual([]);
  });

  // factOf and useFact take ReadingId, so asking for a limit as if it were a reading doesn't compile.
  // A new or changed field: npx vitest run test/factKinds.test.ts -u
  it("has the ids of both sorts written out for the compiler", async () => {
    const union = (name: string, of: FieldDef[]) => `export type ${name} =\n${sheetParts.flatMap((p) => { const ids = of.filter((f) => f.id.startsWith(`${p}.`)).map((f) => JSON.stringify(f.id)); return ids.length ? [`  | ${ids.join(" | ")}`] : []; }).join("\n")};\n`;
    const text = `// Written from fields/*.json by test/factKinds.test.ts (-u). Don't edit.\n/** Facts that are how this PC is. */\n${union("ReadingId", fields.filter(isReading))}/** Limits, published figures and guesses. */\n${union("FigureId", fields.filter((f) => !isReading(f)))}`;
    await expect(text).toMatchFileSnapshot("../src/sheet/factIds.ts");
  });
});
