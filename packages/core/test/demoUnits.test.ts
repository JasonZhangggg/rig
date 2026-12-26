import { describe, expect, it } from "vitest";
import { cleanPartFacts, fieldsOf, sheetOf } from "../src";
import { demoUnits } from "../src/demo/units";

describe("the demo PCs' sheets", () => {
  for (const pc of ["atlas", "pebble", "comet", "forge"] as const) it(`${pc} answers every fact its parts' tables list`, () => {
    const units = demoUnits(pc);
    // An unanswered fact reads "Update Rig on this PC", which no demo should say.
    const old = units.flatMap((u) => sheetOf(u).groups.flatMap((g) => g.rows).filter((r) => r.why === "old").map((r) => `${u.name}: ${r.id}`));
    expect(old).toEqual([]);
    for (const part of ["gpu", "cpu", "ram", "ssd", "windows"] as const) expect(units.filter((u) => u.part === part && u.main), part).toHaveLength(1);
    expect(fieldsOf("gpu").groups.length).toBeGreaterThan(10);
    // What the app keeps of a helper's answer is what it was given.
    expect(cleanPartFacts({ units }, 0).units).toEqual(units);
  });
});
