// What a fact is (read, a limit, looked up, a guess) is part of its field, and the ids the code may ask for follow from it.
import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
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

describe("nothing goes round the kinds", () => {
  const root = resolve(__dirname, "../..");
  const files = ["core/src", "ui/src", "ai/src"].flatMap((d) => walk(resolve(root, d))).filter((f) => !/sheet[\\/](derive[\\/]|sheet\.ts|clean\.ts|factIds\.ts)|[\\/]demo[\\/]/.test(f));
  const figures = new Set(fields.filter((f) => !isReading(f)).map((f) => f.id));

  it("never reads a limit, a published figure or a guess straight from a unit's facts", () => {
    const found = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\bfacts\??\.?\["([^"]+)"\]/g)].filter((m) => figures.has(m[1])).map((m) => `${relative(root, f)}: ${m[1]}`));
    expect(found).toEqual([]);
  });

  // A shorter row name may not drop the word that makes it a limit: "Memory it's made for" was once "Memory" on a page.
  it("keeps the word that says it's a limit when a page gives a row another name", () => {
    const limits = new Map(fields.filter((f) => f.is === "limit").map((f) => [f.id, f]));
    const says = /limit|most|made for|up to|at least|rated|rating|range|base|boost|turbo|full|fastest|newest|highest|lowest|peak|current|can be|comes with|allowed|reference|warm|critical/i;
    const found = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/"([a-z]+\.[A-Za-z0-9.]+)": \{ name: "([^"]+)"/g)].filter((m) => limits.has(m[1]) && !says.test(m[2])).map((m) => `${relative(root, f)}: ${m[1]} as "${m[2]}"`));
    expect(found).toEqual([]);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(resolve(dir, e.name)) : /\.tsx?$/.test(e.name) ? [resolve(dir, e.name)] : []));
}
