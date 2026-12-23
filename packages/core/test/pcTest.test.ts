import { describe, expect, it } from "vitest";
import {
  LocalClient, MemoryStore, checkTestRequest, diskVerdict, driveExpect, helperStart, partVerdict, testCost, tooHot,
  type DriveMap, type HelperLink, type HelperTestStart, type HelperTestState, type LoadSample, type PCEvent, type TestView, type TestsOff,
} from "../src";
import { DemoClient, SimulatedLink, demoLoadSnapshot, fixtures } from "../src/demo";
import { loadSample } from "../src/pcTest";

const nvme = (link?: DriveMap["link"], over: Partial<DriveMap> = {}): DriveMap => ({
  model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 1863, soldGb: 2000, volumes: ["C: Windows"], system: true, fills: [], health: { sev: "ok", text: "Healthy" }, unknown: [], ...(link ? { link } : {}), ...over,
});
const speeds = (seqRead: number, seqWrite = seqRead * 0.9) => ({ seqRead, seqWrite, rndRead: 60, rndWrite: 150 });

describe("how fast a drive should be", () => {
  it("a PCIe 4.0 drive on four lanes should read about 7,000 MB/s, and on two its slot caps it at about half", () => {
    expect(driveExpect(nvme({ lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 }))).toMatchObject({ read: 7000, kind: "PCIe 4.0 x4 NVMe" });
    expect(driveExpect(nvme({ lanes: 4, maxLanes: 4, gen: 3, maxGen: 3 })).read).toBe(3480);
    const x2 = driveExpect(nvme({ lanes: 2, maxLanes: 4, gen: 4, maxGen: 4 }));
    expect(x2).toMatchObject({ read: 7000, cap: { read: 3500, text: "PCIe 4.0 x2" } });
  });

  it("a SATA SSD should read about 550 MB/s and a hard drive about 160", () => {
    expect(driveExpect({ media: "ssd" })).toMatchObject({ read: 550, kind: "SATA SSD" });
    expect(driveExpect({ media: "hdd" })).toMatchObject({ read: 160, kind: "Hard drive" });
  });
});

describe("the drive test's verdict", () => {
  it("an NVMe drive in a slot with 2 of its 4 lanes runs at about half its speed, and says to move it", () => {
    const { verdict } = diskVerdict(nvme({ lanes: 2, maxLanes: 4, gen: 4, maxGen: 4 }), speeds(3380));
    expect(verdict.look).toBe("warn");
    expect(verdict.headline).toBe("Running at about half the speed it should");
    expect(verdict.causes[0].id).toBe("lanes");
    expect(verdict.causes[0].text).toBe("It runs on 2 of its 4 lanes, which carry about 3,500 MB/s at most.");
    expect(verdict.causes[0].next).toMatch(/M\.2 slot that gives it all 4 lanes/);
  });

  it("a drive in a PCIe 3.0 slot that can use 4.0 names the slot", () => {
    const { verdict } = diskVerdict(nvme({ lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 }), speeds(3400));
    expect(verdict.look).toBe("warn");
    expect(verdict.causes.map((c) => c.id)).toEqual(["gen"]);
    expect(verdict.causes[0].text).toBe("Its slot runs PCIe 3.0, though the drive can use PCIe 4.0.");
  });

  it("a drive reading as it should is fine, and so is a cheaper drive of its kind above half the best", () => {
    expect(diskVerdict(nvme({ lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 }), speeds(6950)).verdict).toMatchObject({ look: "good", headline: "As fast as it should be", causes: [] });
    expect(diskVerdict(nvme({ lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 }), speeds(4150)).verdict.look).toBe("good");
  });

  it("a SATA SSD stuck near 270 MB/s points at a SATA II port or IDE mode", () => {
    const { verdict } = diskVerdict({ model: "Samsung SSD 870 EVO 1TB", media: "ssd", soldGb: 1000 }, speeds(268));
    expect(verdict.look).toBe("warn");
    expect(verdict.causes[0].id).toBe("sata2");
    expect(verdict.causes[0].next).toMatch(/AHCI, not IDE/);
  });

  it("a slow drive that's nearly full or got hot says so; one with no reason found says to compare with the maker's figure", () => {
    const full = diskVerdict(nvme({ lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 }), speeds(2100), { freePct: 4, maxTemp: 83 }).verdict;
    expect(full.causes.map((c) => c.id)).toEqual(["full", "hot"]);
    expect(full.causes[0].text).toBe("It's nearly full: 4% free. SSDs slow down with little room to work in.");
    expect(full.causes[1].text).toMatch(/reached 83°C during the test/);
    const none = diskVerdict(nvme({ lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 }), speeds(2100)).verdict;
    expect(none.causes.map((c) => c.id)).toEqual(["unknown"]);
    expect(none.causes[0].next).toMatch(/990 PRO 2 TB/);
  });

  it("a hard drive at its usual speed is fine", () => {
    expect(diskVerdict({ model: "ST4000DM004-2U9104", media: "hdd", soldGb: 4000 }, speeds(178)).verdict.look).toBe("good");
    expect(diskVerdict({ model: "ST4000DM004-2U9104", media: "hdd", soldGb: 4000 }, speeds(61)).verdict.causes[0].id).toBe("hdd");
  });
});

/** A load test's samples every 2 s for `secs`, from a function of the time. */
const run = (secs: number, at: (s: number) => Partial<LoadSample>): LoadSample[] => Array.from({ length: secs / 2 + 1 }, (_, i) => ({ s: i * 2, ...at(i * 2) }));
const cpu = (o: { limit?: number; laptop?: boolean; events?: PCEvent[]; heatStop?: boolean } = {}) => ({ part: "cpu" as const, name: "AMD Ryzen 7 7800X3D", limit: o.limit ?? 89, laptop: !!o.laptop, events: o.events ?? [], heatStop: o.heatStop });

describe("how a part held up under load", () => {
  it("a desktop processor that reaches its limit and loses clock throttled, with its clock before and after and cooling steps", () => {
    const samples = run(180, (s) => ({ cpuTemp: Math.min(89, 46 + s * 1.1), cpuClock: s < 40 ? 5050 : Math.max(4400, 5050 - (s - 40) * 20), cpuLoad: 100, cpuPower: 85, fan: 1800, fanPct: 100 }));
    const v = partVerdict(samples, cpu());
    expect(v.look).toBe("warn");
    expect(v.headline).toBe("Slowed down at 89°C after 38 s");
    expect(v.sub).toBe("Its clock fell from 5.05 GHz to 4.40 GHz to keep it under its limit, so it's slower than it should be.");
    expect(v.throttle).toEqual({ s: 38, temp: 89 });
    expect(v.facts.map((f) => [f.label, f.value, f.sub])).toEqual([["Hottest", "89°C", "limit 89°C"], ["Clock", "4.40 GHz", "from 5.05 GHz"], ["Power", "85 W", "while loaded"], ["Load", "100%", "average"], ["Fans", "1,800 rpm", "full speed"]]);
    expect(v.next[0]).toBe("Clean the dust from the cooler and the case's filters.");
  });

  it("fans that stayed slow while it throttled point at the cooler's fans first", () => {
    const samples = run(120, (s) => ({ cpuTemp: Math.min(89, 46 + s * 1.5), cpuClock: s < 30 ? 5000 : 4300, cpuLoad: 100, fan: 700, fanPct: 35 }));
    expect(partVerdict(samples, cpu()).next[0]).toMatch(/fans stayed slow/);
  });

  it("a laptop processor that slows at its limit is told that laptops do this", () => {
    const samples = run(120, (s) => ({ cpuTemp: Math.min(100, 52 + s * 2), cpuClock: s < 24 ? 4900 : 3900, cpuLoad: 100 }));
    const v = partVerdict(samples, cpu({ limit: 100, laptop: true }));
    expect(v.headline).toBe("Slowed at its 100°C limit after 24 s");
    expect(v.sub).toMatch(/Laptops are built to hold their limit/);
  });

  it("a part that slows while cool was held back by its power limit, not heat", () => {
    const samples = run(120, (s) => ({ cpuTemp: s < 30 ? 90 : 75, cpuClock: s < 30 ? 4500 : 3100, cpuLoad: 100 }));
    const v = partVerdict(samples, cpu({ limit: 110, laptop: true }));
    expect(v.headline).toBe("Slowed to 3.10 GHz while still cool");
    expect(v.next).toEqual(["Plug in the charger.", "Pick the best performance power mode in Windows' settings."]);
  });

  it("a desktop processor that settles over its base speed after a burst is fine, and one under it was held back", () => {
    const samples = (end: number) => run(180, (s) => ({ cpuTemp: s < 30 ? 80 : 68, cpuClock: s < 28 ? 4500 : end, cpuLoad: 100 }));
    const v = partVerdict(samples(3900), { ...cpu({ limit: 100 }), baseMhz: 3000 });
    expect(v).toMatchObject({ look: "good", headline: "Settled at 3.90 GHz, over its base speed", next: [] });
    expect(v.sub).toBe("It starts at 4.50 GHz in a burst, then holds to its power limit, as it's built to. Its base speed is 3.00 GHz. 80°C at most.");
    expect(v.facts.every((f) => f.look !== "warn")).toBe(true);
    expect(partVerdict(samples(2600), { ...cpu({ limit: 100 }), baseMhz: 3000 })).toMatchObject({ look: "warn", headline: "Slowed to 2.60 GHz while still cool" });
  });

  it("a graphics card that keeps its clock well under its limit held up", () => {
    const samples = run(180, (s) => ({ gpuTemp: Math.min(72, 41 + s), gpuClock: 2640, gpuLoad: 99, gpuPower: 218 }));
    const v = partVerdict(samples, { part: "gpu", name: "NVIDIA GeForce RTX 4070 SUPER", limit: 90, laptop: false, events: [] });
    expect(v).toMatchObject({ look: "good", headline: "Ran at full speed: 2,640 MHz", sub: "72°C at most, well under its 90°C limit over 3 min." });
  });

  it("a driver reset during the test, a part Rig stopped for heat, and a part that never got loaded", () => {
    const samples = run(60, () => ({ gpuTemp: 70, gpuClock: 2600, gpuLoad: 99 }));
    const reset = { t: 1, log: "System", source: "Display", id: 4101, level: "warning", message: "", kind: "driver" } as PCEvent;
    expect(partVerdict(samples, { part: "gpu", name: "Card", limit: 90, laptop: false, events: [reset] }).headline).toBe("The graphics driver reset during the test");
    const hot = run(60, () => ({ cpuTemp: 97, cpuClock: 4000, cpuLoad: 100 }));
    expect(partVerdict(hot, cpu({ heatStop: true }))).toMatchObject({ look: "bad", headline: "Too hot: Rig stopped the test at 97°C" });
    const idle = run(60, () => ({ cpuTemp: 60, cpuClock: 4500, cpuLoad: 40 }));
    expect(partVerdict(idle, cpu())).toMatchObject({ look: "info", headline: "Didn't reach full load" });
  });

  it("stops a test when a part stays 5°C over its limit for 8 seconds, not for a moment", () => {
    const over = (temps: number[]) => temps.map((t, i) => ({ s: i * 2, cpuTemp: t }));
    expect(tooHot(over([80, 95, 95, 95, 95, 95]), { cpu: 89 })).toBe("cpu");
    expect(tooHot(over([80, 85, 85, 95, 85, 85]), { cpu: 89 })).toBeUndefined();
  });
});

describe("what can be asked for", () => {
  const pc = { drives: [nvme({ lanes: 4, maxLanes: 4 })], parts: { gpu: { name: "Card" } } } as never;
  it("a drive by its letter, a load of 1 to 10 minutes", () => {
    expect(checkTestRequest({ kind: "disk", drive: "c:" }, pc)).toEqual({ kind: "disk", drive: "C" });
    expect(checkTestRequest({ kind: "disk", drive: "Z" }, pc)).toMatch(/no drive Z:.*Drives: C:/);
    expect(checkTestRequest({ kind: "load", target: "both" }, pc)).toEqual({ kind: "load", target: "both", minutes: 3 });
    expect(checkTestRequest({ kind: "load", target: "cpu", minutes: 30 }, pc)).toMatch(/1 to 10/);
    expect(checkTestRequest({ kind: "load", target: "gpu" }, { drives: [], parts: {} } as never)).toMatch(/no graphics chip/);
    expect(checkTestRequest({ kind: "format" }, pc)).toBe("kind must be disk or load");
  });

  it("the helper is asked for a 1 GB file or seconds of load, and the card says what it costs", () => {
    expect(helperStart({ kind: "disk", drive: "D" })).toEqual({ kind: "disk", drive: "D", mb: 1024 });
    expect(helperStart({ kind: "load", target: "gpu", minutes: 2 })).toEqual({ kind: "load", cpu: false, gpu: true, seconds: 120 });
    expect(testCost({ kind: "load", target: "both", minutes: 3 }).uses).toBe("Works your processor and graphics card flat out for 3 minutes. Fans get loud and it gets warm. Save your work first: a weak power supply can turn it off.");
    expect(testCost({ kind: "disk", drive: "C" }).changes).toMatch(/writes a 1 GB file, reads it back and deletes it/);
  });
});

describe("running a test on this PC", () => {
  const at = new Date("2026-12-18T20:00:00").getTime();
  function local(test?: HelperLink["test"]) {
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.now() });
    const link: HelperLink = Object.assign(Object.create(Object.getPrototypeOf(sim)), sim, test ? { test } : {});
    return new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9 });
  }
  const until = async (pred: () => boolean, ms = 8000) => { const t = Date.now(); while (!pred()) { if (Date.now() - t > ms) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 20)); } };

  it("the desktop starts the helper's drive test, follows it and keeps the verdict", async () => {
    const asked: (HelperTestStart | undefined)[] = [];
    let polls = 0;
    const client = local(async (method, params) => {
      if (method === "start") { asked.push(params); return { running: true, kind: "disk", phase: "write", progress: 0 } satisfies HelperTestState; }
      polls++;
      return polls < 3
        ? { running: true, kind: "disk", phase: "read", progress: 0.5, disk: { seqWrite: 3150 } }
        : { running: false, kind: "disk", progress: 1, disk: { drive: "C", mb: 1024, seqWrite: 3150, seqRead: 3380, rndRead: 76, rndWrite: 188 } };
    });
    const id = fixtures.atlas.inv.machine.id;
    let view: TestView | TestsOff | undefined;
    const stop = client.watchTests(id, (v) => { view = v; });
    await client.startTest(id, { kind: "disk", drive: "C" });
    expect(asked).toEqual([{ kind: "disk", drive: "C", mb: 1024 }]);
    await until(() => typeof view === "object" && !view.running && view.results.length > 0);
    const r = (view as TestView).results[0];
    expect(r).toMatchObject({ kind: "disk", drive: "C", short: "990 PRO 2 TB", speeds: { seqRead: 3380, seqWrite: 3150 } });
    if (r.kind === "disk") expect(r.verdict.causes[0].id).toBe("lanes");
    stop();
    void at;
  });

  it("an older helper says to update, and another PC says tests run there", async () => {
    const client = local();
    let off: TestView | TestsOff | undefined;
    client.watchTests(fixtures.atlas.inv.machine.id, (v) => { off = v; });
    await until(() => off !== undefined);
    expect(off).toBe("update");
    let there: TestView | TestsOff | undefined;
    client.watchTests("another-pc", (v) => { there = v; });
    await until(() => there !== undefined);
    expect(there).toBe("elsewhere");
  });

  it("a refused start shows the helper's words and keeps nothing", async () => {
    const client = local(async () => ({ running: false, error: "D: needs 3 GB free for the test; it has 1 GB." }));
    const id = fixtures.atlas.inv.machine.id;
    let view: TestView | TestsOff | undefined;
    client.watchTests(id, (v) => { view = v; });
    await client.startTest(id, { kind: "disk", drive: "D" });
    await until(() => typeof view === "object" && !!view.error);
    expect(view).toMatchObject({ error: "D: needs 3 GB free for the test; it has 1 GB.", results: [] });
  });
});

describe("the demo's tests", () => {
  it("Atlas starts with its system drive at half speed, its processor throttling and its graphics card holding", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    let view: TestView | TestsOff | undefined;
    demo.watchTests("demo-atlas", (v) => { view = v; });
    await new Promise((r) => setTimeout(r, 20));
    const results = (view as TestView).results;
    const disk = results.find((r) => r.kind === "disk" && r.drive === "C");
    expect(disk?.kind === "disk" && disk.verdict.headline).toBe("Running at about half the speed it should");
    const load = results.find((r) => r.kind === "load");
    expect(load?.kind === "load" && load.parts.map((p) => [p.part, p.look, p.headline])).toEqual([
      ["cpu", "warn", "Slowed down at 89°C after 40 s"],
      ["gpu", "good", "Ran at full speed: 2,640 MHz"],
    ]);
  });

  it("a load test run on Comet finds its processor at its laptop limit", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    let view: TestView | TestsOff | undefined;
    demo.watchTests("demo-comet", (v) => { view = v; });
    await demo.startTest("demo-comet", { kind: "load", target: "cpu", minutes: 1 });
    const t = Date.now();
    while (!(typeof view === "object" && !view.running && view.results.length)) { if (Date.now() - t > 5000) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); }
    const r = (view as TestView).results[0];
    expect(r.kind === "load" && r.parts[0].headline).toMatch(/^Slowed at its 100°C limit after/);
  });

  it("the demo's snapshot reads as a loaded PC", () => {
    const x = loadSample(demoLoadSnapshot(fixtures.atlas.inv, 120, "both", 0));
    expect(x).toMatchObject({ cpuLoad: 99.6, gpuLoad: 99 });
    expect(x.cpuClock).toBeLessThan(4500);
  });
});
