// A fact's table as a panel shows it: fewer lines, and nothing left out.
import { describe, expect, it } from "vitest";
import { cellWords, isTable, sheetOf, tidyTable, type FactTable, type TidyTable } from "../src/index";
import { demoUnits } from "../src/demo/units/index";
import { i713700k, i79700, r7950x3d } from "./fixtures/units/cpu";
import { jasonRam } from "./fixtures/units/ram";
import { z370 } from "./fixtures/units/motherboard";

const said = (t: TidyTable) => [...t.line, ...t.same].map((v) => `${v.name} ${v.value}`.trim());
const table = (u: typeof i79700, id: string) => u.facts[id] as FactTable;

describe("a table in a panel", () => {
  it("brings an i7-9700's eight alike cores down to one line, with its cache in MB", () => {
    const t = tidyTable(table(i79700, "cpu.layout"));
    expect(t.rows).toEqual([]);
    expect(said(t)).toEqual(["Cores 1 to 8", "Threads 0 to 7", "L2 groups 0 to 7", "Kind Core", "L2 256 KB", "L3 group 0", "L3 12 MB", "NUMA node 0", "Clock rank 1"]);
  });

  it("leaves a column with nothing in it out and says which", () => {
    const kinds = table(i79700, "cpu.kinds"), t = tidyTable({ ...kinds, rows: kinds.rows.map((r) => r.map((c, i) => (/MHz/.test(kinds.cols[i]) ? null : c))) });
    expect(t.none).toEqual(["Base MHz", "Boost MHz"]);
    expect(said(t)).toEqual(["Kind Core", "Cores 8", "Threads 8", "L1 data 32 KB", "L1 instruction 32 KB", "L2 256 KB"]);
    expect(said(tidyTable(kinds))).toContain("Boost 4700 MHz");
  });

  it("keeps the rows that differ, and says once what doesn't", () => {
    const hybrid = tidyTable(table(i713700k, "cpu.layout"));
    expect(hybrid.cols.slice(0, 4)).toEqual(["Core", "Kind", "Threads", "L2 group"]);
    // E-cores share an L2 by fours, so they're two rows.
    expect(hybrid.rows.map((r) => r.slice(0, 4))).toEqual([["1 to 8", "P-core", "0 to 15", "0 to 7"], ["1 to 4", "E-core", "16 to 19", "8"], ["5 to 8", "E-core", "20 to 23", "9"]]);
    expect(said(hybrid)).toContain("L3 30 MB");
    expect(tidyTable(table(r7950x3d, "cpu.layout")).rows).toHaveLength(2);
  });

  it("doesn't join rows that only look like they count", () => {
    expect(tidyTable({ cols: ["Speed", "Volts"], rows: [["DDR4-2400", 1.2], ["DDR4-2401", 1.2]] }).line).toEqual([{ name: "Speed", value: "DDR4-2400, DDR4-2401" }]);
    expect(tidyTable({ cols: ["Name", "Now"], rows: [["Reads", 4], ["Writes", 5]] }).rows).toEqual([["Reads", "4"], ["Writes", "5"]]);
    expect(tidyTable({ cols: ["Slot", "Stick"], rows: [["A1", "X"], ["A2", "X"], ["B1", "Y"]] }).rows).toEqual([["A1 to A2", "X"], ["B1", "Y"]]);
  });

  it("loses nothing from any table of the demo PCs and the fixtures", () => {
    const units = [...(["atlas", "pebble", "forge", "comet"] as const).flatMap((p) => demoUnits(p)), i79700, i713700k, r7950x3d, z370, ...jasonRam];
    let n = 0;
    for (const u of units) for (const r of sheetOf(u).groups.flatMap((g) => g.rows)) {
      if (!isTable(r.value)) continue;
      n++;
      const t = tidyTable(r.value), all = [...t.line, ...t.same].map((v) => v.value).concat(t.rows.flat()).join(" | ");
      const ranges = [...all.matchAll(/(\d+) to \D*?(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
      for (const row of r.value.rows) row.forEach((c, i) => {
        const col = r.value && isTable(r.value) ? r.value.cols[i] : "", words = cellWords(col, c);
        if (!words) return;
        const nums = /(\d+)(?:-(\d+))?$/.exec(words), size = / ?(KB|MB)$/.exec(col)?.[1], bytes = typeof c === "number" && size ? c * (size === "MB" ? 1024 : 1) : undefined;
        const there = all.includes(words) || (bytes !== undefined && [bytes, bytes / 1024, bytes / 1048576].some((x) => all.includes(`${x.toLocaleString("en-US", { maximumFractionDigits: 2 })} `))) || (!!nums && ranges.some(([a, b]) => a <= Number(nums[1]) && Number(nums[2] ?? nums[1]) <= b));
        expect(there, `${u.name}, ${r.id}: ${words}`).toBe(true);
      });
      expect(t.rows.length).toBeLessThanOrEqual(r.value.rows.length);
    }
    expect(n).toBeGreaterThan(80);
  });
});
