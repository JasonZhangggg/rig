// A hard drive that's failing says so in its own counts long before Windows does. A few old spots are normal.
import { describe, expect, it } from "vitest";
import { buildPC, emptyAlertState, newSpots, spotHistory, stepAlerts, withDriveFacts, type Disk, type Inventory, type SmartAttribute, type SpotLog } from "../src";
import { troubleNow } from "../src/health";
import { LocalClient, MemoryStore } from "../src";
import { SimulatedLink, fixtures } from "../src/demo";
import atlas from "../src/demo/fixtures/atlas.inventory.json";

const a = (id: number, current: number, raw: number): SmartAttribute => ({ id, current, worst: current, raw });
const DAY = 864e5, NOW = Date.parse("2026-12-23T12:00:00Z");

/** A Seagate BarraCuda's table as smartctl prints it: 1 and 7 are Seagate's packed figures, 188 packs three counts, 197 and 198 move together. */
const seagate = (moved: number, waiting: number, failed: number, unreadable = waiting): SmartAttribute[] => [
  a(1, 117, 154_872_944), a(3, 97, 0), a(4, 100, 812), a(5, moved ? 97 : 100, moved), a(7, 82, 171_798_691_840 + 19_222), a(9, 74, 23_201), a(10, 100, 0), a(12, 100, 803),
  a(183, 100, 0), a(184, 100, 0), a(187, 100 - Math.min(99, failed), failed), a(188, 100, 4_295_032_833), a(189, 100, 0), a(190, 66, 572_653_602), a(193, 94, 12_904),
  a(194, 34, 34), a(197, 100, waiting), a(198, 100, unreadable), a(199, 200, 0), a(240, 100, 201_863_462_912), a(241, 100, 41_201_884_110), a(242, 253, 98_112_004_511)];
/** A WD Blue's: no 187 or 188 at all. */
const wd = (moved: number, waiting: number): SmartAttribute[] => [a(1, 200, 0), a(3, 172, 2_375), a(4, 97, 3_511), a(5, 200, moved), a(7, 200, 0), a(9, 61, 28_990), a(196, 200, moved), a(197, 200, waiting), a(198, 200, 0), a(199, 200, 0), a(200, 200, 0)];

const withDisk = (smart: SmartAttribute[], d: Partial<Disk> = {}): Inventory => ({ ...structuredClone(atlas), disks: [
  { model: "Samsung SSD 990 PRO 2TB", sizeGb: 2000, media: "nvme", number: 0, status: "healthy", healthPercent: 98 },
  { model: "ST4000DM004-2CV104", sizeGb: 4000, media: "hdd", number: 1, status: "healthy", smart, ...d },
] } as Inventory);
const look = (inv: Inventory) => {
  const pc = buildPC(inv, null, null);
  return { health: pc.drives!.find((d) => d.media !== "nvme")!.health, finding: pc.issues!.find((i) => i.id.startsWith("disk-spots")) };
};

describe("a hard drive's bad spots", () => {
  it("says a drive with 96 spots it can't read may be failing, though Windows still calls it healthy", () => {
    const { health, finding } = look(withDisk(seagate(1_840, 96, 12)));
    expect(health).toEqual({ sev: "bad", text: "May be failing" });
    expect(finding).toMatchObject({ severity: "bad", title: "Seagate BarraCuda 4 TB may be failing", action: "See the drive", tab: "drives", detail: "drive:1" });
    expect(finding!.body).toBe("It has 96 spots it can't read, and files there may be damaged. Copy anything you need off it now, then replace it.");
    expect(finding!.evidence).toEqual(["96 spots it can't read", "1,840 spots went bad and were moved to spare room", "12 reads it gave up on over its life"]);
  });

  it("asks for a backup at the first spot it can't read, on a WD drive too", () => {
    for (const smart of [seagate(0, 1, 0), wd(0, 1), seagate(0, 0, 0, 2)]) {
      const { health, finding } = look(withDisk(smart));
      expect(health).toEqual({ sev: "warn", text: "Back it up now" });
      expect(finding).toMatchObject({ severity: "warn", title: "Back up Seagate BarraCuda 4 TB now" });
    }
  });

  it("stays quiet about a few old moved spots, and only says to keep an eye on many", () => {
    expect(look(withDisk(seagate(0, 0, 0)))).toEqual({ health: { sev: "ok", text: "Healthy" }, finding: undefined });
    expect(look(withDisk(seagate(8, 0, 0)))).toEqual({ health: { sev: "ok", text: "Healthy" }, finding: undefined });
    expect(look(withDisk(wd(400, 0)))).toEqual({ health: { sev: "ok", text: "Keep an eye on it" }, finding: undefined });
    expect(look(withDisk(seagate(0, 0, 3)))).toEqual({ health: { sev: "ok", text: "Keep an eye on it" }, finding: undefined });
  });

  it("reads the count from the low bytes where a maker keeps other figures above it, and never on an SSD", () => {
    expect(look(withDisk(wd(3 * 2 ** 32 + 7 * 2 ** 16 + 4, 0))).health.text).toBe("Healthy");
    // On SSDs 5 and 187 count other things, so they're not read as a hard drive's.
    expect(look(withDisk(seagate(1_840, 96, 12), { media: "ssd" }))).toEqual({ health: { sev: "ok", text: "Healthy" }, finding: undefined });
  });
});

describe("spots that keep coming", () => {
  const read = (smart: SmartAttribute[], log: SpotLog, now: number) => spotHistory(withDriveFacts(withDisk(smart)), log, now);

  it("warns once moved spots grow, says how many are new, and calms down a month after they stop", () => {
    let log: SpotLog = {};
    const at = (days: number, moved: number) => { const r = read(seagate(moved, 0, 0), log, NOW + days * DAY); log = r.log; return look(r.inv); };
    expect(at(0, 8).finding).toBeUndefined();
    expect(at(1, 8).finding).toBeUndefined();
    const grown = at(5, 20);
    expect(grown.health).toEqual({ sev: "warn", text: "Back it up now" });
    expect(grown.finding!.body).toMatch(/^It keeps finding spots that have gone bad\./);
    for (let d = 6; d < 40; d++) at(d, 20);
    expect(at(40, 20)).toEqual({ health: { sev: "ok", text: "Healthy" }, finding: undefined });
  });

  it("doesn't call a drive failing, or send an alert, over the first spot it can't read, however often Windows tried it", () => {
    for (const failed of [0, 9]) {
      const now = NOW + DAY, day = read(seagate(0, 1, failed), read(seagate(0, 0, 0), {}, NOW).log, now);
      expect(look(day.inv)).toMatchObject({ health: { sev: "warn", text: "Back it up now" }, finding: { severity: "warn", title: "Back up Seagate BarraCuda 4 TB now" } });
      const trouble = troubleNow({ inv: day.inv, snap: null, facts: null, now });
      expect(stepAlerts(emptyAlertState(), { inv: day.inv, snap: null, history: [], now, trouble }).alerts.filter((x) => x.severity === "bad")).toEqual([]);
    }
  });

  it("says it may be failing once spots it can't read come on top of older ones, or a few at once", () => {
    const after = (was: number, now: number) => look(read(seagate(0, now, 0), read(seagate(0, was, 0), {}, NOW).log, NOW + DAY).inv).health.text;
    expect(after(1, 2)).toBe("May be failing");
    expect(after(0, 3)).toBe("May be failing");
    expect(after(2, 2)).toBe("Back it up now");
    expect(after(2, 1)).toBe("Back it up now");
  });

  it("stays quiet about one newly moved spot, and warns when they come on a second day", () => {
    let log: SpotLog = {};
    const at = (days: number, moved: number) => { const r = read(seagate(moved, 0, 0), log, NOW + days * DAY); log = r.log; return r.inv; };
    at(0, 0);
    const one = at(1, 1);
    expect(look(one)).toEqual({ health: { sev: "ok", text: "Keep an eye on it" }, finding: undefined });
    expect(newSpots(one.disks[1].badSpots!, NOW + DAY)).toBe("1 spot went bad in the last day");
    expect(look(at(6, 1)).finding).toBeUndefined();
    expect(look(at(7, 2)).finding!.body).toMatch(/^It keeps finding spots that have gone bad\./);
  });

  it("isn't fooled when two drives of the same model trade Windows' disk numbers, or one of them is taken out", () => {
    const pair = (one: SmartAttribute[] | null, two: SmartAttribute[]): Inventory => {
      const inv = withDisk(two, { number: 2 });
      return one ? { ...inv, disks: [...inv.disks, { ...inv.disks[1], number: 1, smart: one }] } : inv;
    };
    const day = (inv: Inventory, log: SpotLog, n: number) => spotHistory(withDriveFacts(inv), log, NOW + n * DAY);
    const old = seagate(60, 0, 0), good = seagate(0, 0, 0);
    const traded = day(pair(good, old), day(pair(old, good), {}, 0).log, 1);
    expect(traded.inv.disks.filter((d) => d.badSpots?.grew)).toEqual([]);
    expect(buildPC(traded.inv, null, null).issues!.filter((i) => i.id.startsWith("disk-spots"))).toEqual([]);
    // The good one alone, then the old one beside it, then the old one alone.
    const alone = day(pair(null, good), {}, 0), both = day(pair(good, old), alone.log, 1), left = day(pair(null, old), both.log, 2);
    expect(look(left.inv).finding).toBeUndefined();
    // Its new spots still count, on either one.
    expect(day(pair(seagate(60, 0, 0), seagate(9, 0, 0)), day(pair(old, good), {}, 0).log, 1).inv.disks.map((d) => d.badSpots?.grew?.moved)).toEqual([undefined, 9, undefined]);
  });

  it("forgets a drive that's gone after a month", () => {
    const gone = { "WDC WD10EZEX": [[NOW - 40 * DAY, 3, 0, 0]] } as SpotLog;
    expect(Object.keys(read(seagate(0, 0, 0), gone, NOW).log)).toEqual(["ST4000DM004-2CV104"]);
  });

  it("keeps one count a day, and starts again for another drive of the same model", () => {
    const one = read(seagate(8, 0, 0), {}, NOW), again = read(seagate(8, 0, 0), one.log, NOW + 60_000);
    expect([one.changed, again.changed]).toEqual([true, false]);
    expect(again.log["ST4000DM004-2CV104"]).toHaveLength(1);
    const swapped = read(seagate(0, 0, 0), one.log, NOW + DAY);
    expect(swapped.log["ST4000DM004-2CV104"]).toEqual([[NOW + DAY, 0, 0, 0]]);
    expect(look(swapped.inv).health.text).toBe("Healthy");
  });

  it("remembers yesterday's count on the PC, so new spots show after Rig was closed", async () => {
    const store = new MemoryStore();
    const open = async (moved: number, now: number) => {
      const sim = new SimulatedLink(withDisk(seagate(moved, 0, 0)), fixtures.atlas.facts, { now: () => now });
      const client = new LocalClient({ hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c) }, store, null, { tickMs: 1e9, syncEveryMs: 1e9, now: () => now });
      const [pc] = await client.machines();
      client.stop();
      return pc.drives!.find((d) => d.media === "hdd")!;
    };
    expect((await open(8, NOW)).health.text).toBe("Healthy");
    const next = await open(20, NOW + DAY);
    expect(next.health.text).toBe("Back it up now");
    expect(next.badSpots!.grew).toEqual({ moved: 12, waiting: 0, failedReads: 0, since: NOW, days: 1 });
  });
});
