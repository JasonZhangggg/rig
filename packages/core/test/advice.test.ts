import { describe, expect, it } from "vitest";
import { RULE_BOOKS, adviceFor, type AdviceInput, type UnitFacts } from "../src";
import { adviceLine, adviceProblems } from "./adviceCheck";
import { i79700 } from "./fixtures/units/cpu";
import { z370 } from "./fixtures/units/motherboard";
import { jasonRam } from "./fixtures/units/ram";
import { windows11 } from "./fixtures/units/windows";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const input = (units: UnitFacts[], more: Partial<AdviceInput> = {}): AdviceInput => ({ pc: { kind: "tower", units }, now: NOW, ...more });
const with_ = (u: UnitFacts, facts: UnitFacts["facts"]): UnitFacts => ({ ...u, facts: { ...u.facts, ...facts } });
const owner = [i79700, z370, ...jasonRam, windows11];

describe("tuning advice", () => {
  it("says to turn the profile on, with what it gains and the way back", () => {
    const [all, ...sticks] = jasonRam;
    const off = with_(all, { "ram.fast": false, "ram.speed": 2133, "ram.voltage": 1.2, "ram.timings": "15-15-15-36", "ram.profile": "Standard speed, DDR4-2133. XMP 1 is DDR4-3000" });
    const advice = adviceFor(input([i79700, z370, off, ...sticks, windows11]));
    expect(advice.map(adviceLine)).toContain("try Turn on XMP: Profile Off, 2133 MT/s -> XMP 1, 3000 MT/s | +41% bandwidth | files");
    expect(advice.flatMap(adviceProblems)).toEqual([]);
  });
  it("cites a page it was checked against for every rule book", () => {
    for (const b of RULE_BOOKS) {
      expect(Object.keys(b.sources).length).toBeGreaterThan(0);
      for (const s of Object.values(b.sources)) { expect(s.url).toMatch(/^https:\/\//); expect(s.read).toMatch(/^2026-\d\d-\d\d$/); }
    }
  });
  it("keeps to short lines on the owner's PC", () => {
    expect(adviceFor(input(owner)).flatMap(adviceProblems)).toEqual([]);
  });
});
