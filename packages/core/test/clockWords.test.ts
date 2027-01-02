// No comma in a clock or a memory speed, wherever Rig writes one: 4700 MHz and 2933 MT/s, as every PC tool has them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cellWords, clockText, factWords, isTable, mhzDigits, sensorWords, sheetOf, tidyTable, unitSensorRows } from "../src/index";
import { DemoClient } from "../src/demo";
import { COMMA_CLOCK } from "./commaClock";

describe("a clock in words", () => {
  it("has no comma from any formatter, and other counts keep theirs", () => {
    expect(mhzDigits(4699.96, 1)).toBe("4700");
    expect(factWords(4700, "mhz")).toBe("4700 MHz");
    expect(factWords(2933, "mts")).toBe("2933 MT/s");
    expect(cellWords("Boost MHz", 4700)).toBe("4700");
    expect(sensorWords({ type: "clock", value: 2765.6 })).toBe("2766 MHz");
    expect(clockText(2640, "gpu")).toBe("2640 MHz");
    expect(factWords(1850, "rpm")).toBe("1,850 rpm");
    expect(factWords(12242, "hours")).toBe("12,242 hours");
  });

  it("has none in any fact, sensor, issue or upgrade of the demo PCs", async () => {
    const pcs = await new DemoClient({ optane: true }).machines(), found: string[] = [];
    let clocks = 0;
    const look = (where: string, s: string | undefined) => { if (!s) return; if (/\d{4}(?:\.\d+)? (?:MHz|MT\/s)/.test(s)) clocks++; if (COMMA_CLOCK.test(s)) found.push(`${where}: ${s.slice(0, 200)}`); };
    for (const pc of pcs) {
      for (const u of pc.units ?? []) {
        for (const r of sheetOf(u).groups.flatMap((g) => g.rows)) {
          look(`${pc.name} ${r.id}`, `${r.text ?? ""} ${r.say ?? ""}`); look(r.id, r.what);
          if (!isTable(r.value)) continue;
          const t = tidyTable(r.value);
          for (const v of [...t.line, ...t.same]) look(r.id, `${v.name} ${v.value}`);
          t.cols.forEach((c, i) => { for (const row of t.rows) look(r.id, /MHz|MT\/s/.test(c) ? `${row[i]} MHz` : row[i]); });
        }
        for (const r of unitSensorRows(pc, u)) { look(r.id, r.what); if (r.reading) look(r.id, sensorWords(r.reading)); }
      }
      look(`${pc.name} parts`, JSON.stringify([pc.parts, pc.issues]));
    }
    expect(found).toEqual([]);
    expect(clocks).toBeGreaterThan(100);
  });

  it("has none written out in Rig's own words, code or helper", () => {
    const root = join(__dirname, "../../.."), found: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const at = join(dir, e.name);
        if (e.isDirectory()) { if (!/^(node_modules|dist|bin|obj|target|gen)$/.test(e.name)) walk(at); } else if (/\.(tsx?|mjs|json|cs|html|css)$/.test(e.name)) readFileSync(at, "utf8").split("\n").forEach((l, i) => { if (COMMA_CLOCK.test(l)) found.push(`${at.slice(root.length)}:${i + 1}`); });
      }
    };
    for (const d of ["packages/core/src", "packages/ui/src", "packages/ai/src", "apps/web/src", "apps/server/src", "apps/desktop/src", "helper/RigHelper"]) walk(join(root, d));
    expect(found).toEqual([]);
  });
});
