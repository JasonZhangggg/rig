import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fieldsOf, readingDefs, sheetParts, type SheetPart } from "../src";
import type { CoverageRow } from "../src/sheet/coverage";
import { canDerive } from "../src/sheet/derive";
import { floors } from "./fixtures/coverage-floors";

const dir = new URL("../src/sheet/coverage/", import.meta.url);
const rows = readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => (JSON.parse(readFileSync(new URL(f, dir), "utf8")) as CoverageRow[]).map((r) => ({ ...r, part: f.replace(".json", "") as SheetPart })));
const fields = sheetParts.flatMap((p) => fieldsOf(p).groups.flatMap((g) => g.fields.map((f) => ({ ...f, part: p }))));
const known = new Set(fields.map((f) => f.id));
const sensors = new Set(sheetParts.flatMap((p) => readingDefs(p).map((r) => r.id)));
const name = (r: CoverageRow) => `${r.tool}, ${r.where}: ${r.field}`;

describe("Rig shows what the tools PC builders use show", () => {
  it("answers every field those tools have, or says why it can't", () => {
    const bad = rows.filter((r) => !r.facts?.length && !r.readings?.length && !r.page && !(r.no && r.no.length > 15)).map(name);
    expect(bad).toEqual([]);
  });
  it("points only at facts and sensors that are there", () => {
    const gone = rows.flatMap((r) => [...(r.facts ?? []).filter((id) => !known.has(id)), ...(r.readings ?? []).filter((id) => !sensors.has(id))].map((id) => `${name(r)} → ${id}`));
    expect(gone).toEqual([]);
  });
  // A field can't be quietly dropped from the list, nor moved to "Rig can't", to make this pass: both counts only go one way.
  for (const [part, floor] of Object.entries(floors)) it(`still lists every ${part} field and no more gaps than before`, () => {
    const mine = rows.filter((r) => r.part === part);
    expect(mine.length).toBeGreaterThanOrEqual(floor.fields);
    expect(mine.filter((r) => !r.facts?.length && !r.readings?.length && !r.page).length).toBeLessThanOrEqual(floor.gaps);
  });
});

describe("the tables behind the sheets", () => {
  it("names each fact once, under its own part", () => {
    expect(fields.map((f) => f.id).filter((id, i, all) => all.indexOf(id) !== i)).toEqual([]);
    expect(fields.filter((f) => !f.id.startsWith(`${f.part}.`)).map((f) => f.id)).toEqual([]);
  });
  it("can fill every fact Rig publishes or works out itself", () => {
    expect(fields.filter((f) => f.from.some((x) => x !== "pc") && !canDerive(f.id)).map((f) => f.id)).toEqual([]);
  });
});
