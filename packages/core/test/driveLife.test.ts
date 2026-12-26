// What Storage says of how long a drive lasts, and the lines of its life so far.
import { describe, expect, it } from "vitest";
import { driveLife, driveStory, hoursADay, paceThrough, writtenPace, yearsLeft, yearsWords, type DriveLife, type UnitFacts, type WrittenLog } from "../src";
import { demoUnits } from "../src/demo/units";
import { jasonDrives } from "./fixtures/units/ssd";

const [mx500, optane, firecuda] = jasonDrives;
const DAY = 864e5, now = Date.UTC(2026, 11, 24, 12);
const line = (u: UnitFacts, use = 10) => { const l = driveLife(u, undefined, use); if (l.kind !== "line") throw new Error(l.kind); return l; };
const left = (l: DriveLife) => yearsWords(yearsLeft(l, l.gbADay));
const told = (u: UnitFacts) => driveStory(u).map((l) => `${l.title}: ${l.bits.map((b) => `${b.value} ${b.words}`.trim()).join(", ")}`);

describe("how long a drive lasts", () => {
  it("follows the drive's own count where that runs out before the maker's rating", () => {
    // By its rating the MX500 has 138 TB to go; by its own count a terabyte costs it over 1% of its life.
    const l = line(mx500);
    expect(l).toMatchObject({ first: "own", used: 45, ratedTb: 180, from: { hoursADay: 10 } });
    expect(left(l)).toBe("About 4.1 years");
  });
  it("follows the rating where the drive has hardly worn, and never says more than 100 years", () => {
    expect(line(firecuda).first).toBe("rated");
    expect(left(line(firecuda))).toBe("Over 100 years");
  });
  it("goes by what was written lately when Rig has seen two weeks of it", () => {
    const l = driveLife(mx500, { days: 30, gbADay: 100, hoursADay: 12 }, 10);
    expect(l).toMatchObject({ kind: "line", gbADay: 100, from: { days: 30 } });
  });
  it("draws no line from too little", () => {
    const facts = (more: UnitFacts["facts"]): UnitFacts => ({ ...firecuda, facts: { ...firecuda.facts, ...more } });
    expect(driveLife(optane, undefined, 10).kind).toBe("fresh");
    expect(driveLife(facts({ "ssd.hours": 300 }), undefined, 10).kind).toBe("new");
    expect(driveLife(firecuda).kind).toBe("pace");
    expect(driveLife(facts({ "ssd.life": { why: "unsupported" }, "ssd.model": "Nobody's SSD" }), undefined, 10).kind).toBe("none");
    expect(driveLife(demoUnits("atlas").filter((u) => u.part === "ssd")[1], undefined, 10).kind).toBe("disk");
  });
  it("finds the pace whose line ends where the dot was dragged", () => {
    const l = line(mx500), gb = paceThrough(l, 2, 100);
    expect(yearsLeft(l, gb)).toBeCloseTo(2);
  });
  it("says a time the way a person would", () => {
    expect([0.02, 0.09, 0.5, 1.4, 1.52, 4.13, 12.6, 140].map(yearsWords)).toEqual(["Under a month", "About 1 month", "About 6 months", "About 17 months", "About 1.5 years", "About 4.1 years", "About 13 years", "Over 100 years"]);
  });
});

describe("a drive's pace", () => {
  const at = (days: number, tb: number, hours: number): UnitFacts => ({ ...firecuda, facts: { ...firecuda.facts, "ssd.written": tb * 1e12, "ssd.hours": hours + days * 10 } });
  /** Read once a day, 20 GB more each time. */
  const month = (from: number, to: number, log: WrittenLog = {}) => { let r = writtenPace([], log, now); for (let d = from; d <= to; d++) r = writtenPace([at(d, 10 + d * 0.02, 1000)], r.log, now + d * DAY); return r; };

  it("comes from the drive's own counters, once there are two weeks of them", () => {
    expect(month(0, 13).pace).toEqual({});
    expect(month(0, 20).pace["2"]).toMatchObject({ days: 20 });
    expect(month(0, 20).pace["2"].gbADay).toBeCloseTo(20);
    expect(month(0, 20).pace["2"].hoursADay).toBeCloseTo(10);
  });
  it("starts again when the counter falls, as with another drive in its place, and forgets after a month", () => {
    const { log } = month(0, 20);
    expect(writtenPace([at(0, 1, 5)], log, now + 21 * DAY).pace).toEqual({});
    expect(writtenPace([], log, now + 80 * DAY).log).toEqual({});
  });
  it("knows how long the PC is on in a day from two weeks of history", () => {
    const points = (days: number) => Array.from({ length: days }, (_, d) => Array.from({ length: 96 }, (_, i) => ({ t: now - (days - d) * DAY + i * 3e5 }))).flat();
    expect(hoursADay(points(20), now)).toBeCloseTo(8, 0);
    expect(hoursADay(points(5), now)).toBeUndefined();
  });
});

describe("a drive's life so far", () => {
  it("is short lines with the number first", () => {
    expect(told(firecuda)).toEqual([
      "Switched on: 9,120 hours, 1,412 starts", "Lost power: 105 times", "Data: 24.6 TB written, 31.2 TB read, 68 hours busy", "Wear: 2% used, 100% spare left, 5% is its limit",
      "Faults: None now, 0 data errors, 312 log notes", "Heat: 0 minutes too warm, 0 minutes critical, 90°C is too warm, 95°C is critical"]);
    expect(told(mx500)).toEqual(["Switched on: 12,242 hours, 2,130 starts", "Lost power: 118 times", "Data: 42 TB written, 176.4 TB to its flash", "Wear: 45% used",
      "Faults: 0 waiting, 0 unreadable, 0 moved, 0 failed reads, 0 cable errors"]);
  });
  it("leads with a hard disk's bad sectors", () => {
    expect(told(demoUnits("atlas").filter((u) => u.part === "ssd")[1])[0]).toMatch(/^Bad sectors: 0 waiting/);
  });
  it("points each number at its counter in the health table", () => {
    const at = driveStory(mx500).flatMap((l) => l.bits).map((b) => [b.fact, b.counter]);
    expect(at).toContainEqual(["ssd.life", "CA"]);
    expect(at).toContainEqual(["ssd.crc", "C7"]);
  });
});
