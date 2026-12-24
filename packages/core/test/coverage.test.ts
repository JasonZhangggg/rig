import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fieldsOf, readingDefs, readingsFor, sheetParts, type Reading, type Sensor, type SheetPart } from "../src";
import { DemoClient } from "../src/demo";
import type { CoverageRow } from "../src/sheet/coverage";
import { canDerive } from "../src/sheet/derive";
import { floors } from "./fixtures/coverage-floors";
import * as fixtures from "./fixtures/sensors";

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
  it("says things the way the rest of Rig does", () => {
    const said = [...fields.map((f) => [f.id, f.label, f.what]), ...sheetParts.flatMap((p) => readingDefs(p).map((d) => [d.id, d.label, d.what, d.without]))].map((x) => x.filter(Boolean).join(" "));
    expect(said.filter((t) => /[\u2013\u2014]|\bcolou?rs?\b(?<=our|ours)|\bN\/A\b|\bplease\b|\bsimply\b|\bobviously\b/i.test(t))).toEqual([]);
  });
  it("can fill every fact Rig publishes or works out itself", () => {
    expect(fields.filter((f) => f.from.some((x) => x !== "pc") && !canDerive(f.id)).map((f) => f.id)).toEqual([]);
  });
});

// The rest is about names that have to be the same in two places with nothing in between to notice: a wrong one shows as
// "not reported by this part" on every PC, which looks like an answer.
describe("the names the tables share with the helper", () => {
  const helper = new URL("../../../helper/RigHelper/", import.meta.url);
  const files = readdirSync(helper).filter((f) => f.endsWith(".cs")).map((f) => [...readFileSync(new URL(f, helper), "utf8").matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]));
  const texts = files.flat();
  const pc = fields.filter((f) => f.from.includes("pc"));

  it("has no fact in the helper that no table lists", () => {
    const parts = sheetParts.join("|"), id = new RegExp(`^(?:${parts})\\.[A-Za-z0-9.]+$`);
    // The first letters a group of facts shares, settings of another kind, and the self-test's own example.
    const other = (t: string) => pc.some((f) => f.id.startsWith(t)) || /^audio\.(?:play|listen)$|^display\.(?:appGpu|inf|refreshRate)$|^windows\.(?:gameMode|visualEffects)$|^gpu\.serial$/.test(t);
    expect([...new Set(texts.filter((t) => id.test(t) && !known.has(t) && !other(t)))]).toEqual([]);
  });
  it("has every fact of the tables named in the helper", () => {
    // Whole, or in its reader's own file without its part in front ("chip" for "network.chip"), alone or in a list.
    const whole = new Set(texts);
    const short = new Map(sheetParts.map((p) => [p, new Set(files.filter((t) => t.some((x) => x.startsWith(`${p}.`))).flatMap((t) => t.flatMap((x) => [x, ...x.split(/[ ,]+/)])))]));
    const named = (f: string) => whole.has(f) || f.split(".").slice(1).some((_, i, rest) => short.get(f.split(".")[0] as SheetPart)!.has(rest.slice(i).join(".")));
    expect(pc.map((f) => f.id).filter((f) => !named(f) && !/^gpu\.rebar\.bar[012]$/.test(f))).toEqual([]);
  });
  it("finds a sensor for every line of the readings tables", async () => {
    const part: Record<string, string> = { board: "motherboard", memory: "ram", storage: "ssd", cooler: "fans" };
    const pcs = await new DemoClient({ optane: true }).machines();
    const all: Pick<Reading, "part" | "type" | "name">[] = [
      ...pcs.flatMap((p) => [...(p.readings ?? []), ...(p.otherReadings ?? [])]),
      ...Object.values(fixtures).flatMap((v) => (Array.isArray(v) ? (v as Sensor[]).map((s) => ({ ...s, part: s.hw })) : [])),
      ...Object.entries(fixtures.rarerSensors).flatMap(([p, list]) => list!.map(([type, name]) => ({ part: p, type, name }))),
    ].map((r) => ({ ...r, part: part[r.part] ?? r.part }));
    const lost = sheetParts.flatMap((p) => readingDefs(p).flatMap((d) => [d.match, ...(d.on ?? []).flatMap((o) => o.match ?? [])]
      .filter((match) => !readingsFor({ ...d, match }, all.filter((r) => r.part === p) as Reading[]).length).map((match) => `${d.id}: ${match}`)));
    expect(lost).toEqual([]);
  });
});
