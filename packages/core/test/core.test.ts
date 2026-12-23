import { describe, expect, it } from "vitest";
import { buildPC, coreLoad, coresOf, describeCall, fixSteps, findReadings, sensorKinds, HistoryWindow, keyReadings, livePoint, type Reading, findings, score, validateCall, type Inventory, type Snapshot, type SystemFacts } from "../src";
import { DemoClient, fixtures, simulate } from "../src/demo";

// The demo chat pauses on each step for the website. Tests don't wait for it.
DemoClient.pace = 0;

const atlas = () => structuredClone(fixtures.atlas.inv);
const facts = () => structuredClone(fixtures.atlas.facts);
const at8pm = Date.UTC(2026, 10, 17, 20, 0);
const at3am = Date.UTC(2026, 10, 17, 3, 0);

describe("buildPC", () => {
  it("makes every part the 3D scene can select on a tower", () => {
    const pc = buildPC(atlas(), simulate(atlas(), at3am), facts());
    expect(Object.keys(pc.parts!).sort()).toEqual(["case", "cpu", "fans", "gpu", "motherboard", "psu", "ram", "ssd"]);
    expect(pc.kind).toBe("tower");
    expect(pc.parts!.cpu.temp).toBeGreaterThan(30);
  });

  it("makes laptop parts and a battery tile", () => {
    const inv = structuredClone(fixtures.pebble.inv);
    const pc = buildPC(inv, simulate(inv, at3am), structuredClone(fixtures.pebble.facts));
    expect(Object.keys(pc.parts!).sort()).toEqual(["battery", "board", "chassis", "cpu", "fans", "ram", "ssd"]);
    expect(pc.stats!.map((s) => s.label)).toContain("Battery");
  });

  it("names unnamed Windows PCs kindly and keeps a chosen name", () => {
    const inv = atlas();
    inv.machine.hostname = "DESKTOP-4KF2J9A";
    expect(buildPC(inv, null, null).name).toBe("My PC");
    expect(buildPC(inv, null, null, { name: "Atlas" }).name).toBe("Atlas");
  });

  it("works before the first reading arrives", () => {
    const pc = buildPC(atlas(), null, null);
    expect(pc.parts!.cpu.temp).toBeUndefined();
    expect(pc.health).toBeGreaterThan(0);
  });
});

describe("health", () => {
  it("flags a hot graphics card and the slow screen", () => {
    const inv = atlas();
    const fs = findings({ inv, snap: simulate(inv, at8pm, { game: "Cyberpunk 2077", dust: 1 }), facts: facts() });
    const ids = fs.map((f) => f.id);
    expect(ids).toContain("gpu-warm");
    expect(fs.find((f) => f.id.startsWith("hz-"))?.fix).toEqual([{ kind: "display.refreshRate", display: "LG 27GP850", hz: 165 }]);
    expect(ids).toContain("startup");
  });

  it("is quiet when everything is fine", () => {
    const inv = atlas();
    inv.displays[0].refreshHz = 165;
    const f = facts();
    f.startupApps.forEach((a) => (a.enabled = false));
    const fs = findings({ inv, snap: simulate(inv, at3am), facts: f });
    // The demo's files have no second copy, which is worth knowing and takes nothing off the score.
    expect(fs.map((f) => [f.id, f.severity, f.weight])).toEqual([["no-backup", "info", 0]]);
    expect(score(false, fs).health).toBe(100);
  });

  it("warns about a nearly full drive and Windows 10", () => {
    const inv = atlas();
    inv.volumes[0].freeGb = 90;
    inv.machine.os.name = "Windows 10 Home";
    const ids = findings({ inv, snap: null, facts: null }).map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(["vol-C:", "win10"]));
  });

  it("calls a drive nearly full below 10% free, not rounded up to 10%", () => {
    const inv = atlas();
    Object.assign(inv.volumes[0], { sizeGb: 1000, freeGb: 96 });
    const vol = findings({ inv, snap: null, facts: null }).find((f) => f.id === "vol-C:")!;
    expect(vol.title).toBe("Drive C: is nearly full");
    expect(vol.severity).toBe("warn");
  });

  it("asks for admin when sensors are limited", () => {
    const snap: Snapshot = { at: 0, sensors: [], elevated: false };
    expect(findings({ inv: atlas(), snap, facts: null })[0].title).toMatch(/can't read every temperature/);
  });

  it("says why processor temperatures are missing when PawnIO isn't installed", () => {
    const ids = (driver: Snapshot["driver"], elevated = true) => findings({ inv: atlas(), snap: { at: 0, sensors: [], elevated, driver }, facts: null }).map((f) => f.id);
    expect(ids({ installed: false })).toContain("needs-driver");
    expect(ids({ installed: true, version: "2.0.1.0" })).not.toContain("needs-driver");
    expect(ids(undefined)).not.toContain("needs-driver");
    expect(ids({ installed: false }, false)).toEqual(expect.arrayContaining(["needs-admin"]));
    expect(ids({ installed: false }, false)).not.toContain("needs-driver");
  });
});

describe("actions", () => {
  it("rejects anything not in the catalog", () => {
    expect(validateCall({ kind: "registry.write", key: "HKLM" })).toMatch(/Unknown/);
    expect(validateCall({ kind: "power.maxProcessorState", ac: 20, dc: 100 })).toMatch(/percent/);
    expect(validateCall({ kind: "power.plan", guid: "381b4222-f694-41f0-9685-ff5bb260df2e" })).toBeNull();
  });

  it("describes a change with the current value", () => {
    const f: SystemFacts = facts();
    expect(describeCall({ kind: "power.plan", guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c" }, f)).toEqual(["Power plan", "Balanced", "High performance"]);
    expect(describeCall({ kind: "startup.app", name: "Steam", enabled: false }, f)).toEqual(["Steam", "Starts with Windows", "Off"]);
  });
});

describe("demo client", () => {
  it("applies, undoes and redoes a change", async () => {
    const c = new DemoClient();
    const calls = fixSteps([{ kind: "startup.app", name: "Steam", enabled: false }, { kind: "power.plan", guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c" }]);
    const ch = await c.apply("demo-atlas", calls, { by: "you" });
    expect(ch.diff).toEqual([["Steam", "Starts with Windows", "Off"], ["Power plan", "Balanced", "High performance"]]);
    expect(await c.preview("demo-atlas", calls)).toEqual([["Steam", "Off", "Off"], ["Power plan", "High performance", "High performance"]]);
    await c.undo("demo-atlas", ch.id);
    expect(await c.preview("demo-atlas", calls)).toEqual([["Steam", "Starts with Windows", "Off"], ["Power plan", "Balanced", "High performance"]]);
    const again = await c.redo("demo-atlas", ch.id);
    expect(again.status).toBe("applied");
  });

  it("fixes the screen refresh rate and the issue goes away", async () => {
    const c = new DemoClient();
    let pc = (await c.machines())[0];
    expect(pc.issues!.some((i) => i.id.startsWith("hz-"))).toBe(true);
    await c.apply("demo-atlas", fixSteps([{ kind: "display.refreshRate", display: "LG 27GP850", hz: 165 }]), { by: "you" });
    pc = (await c.machines())[0];
    expect(pc.issues!.some((i) => i.id.startsWith("hz-"))).toBe(false);
  });

  it("streams a proposal in chat", async () => {
    const c = new DemoClient();
    const events: string[] = [];
    await c.chat("demo-atlas", [{ id: "1", from: "you", text: "Why is startup so slow?" }], (e) => events.push(e.type));
    expect(events).toContain("proposal");
    expect(events.at(-1)).toBe("done");
  });
});

// Keep the fixture type honest
const _check: Inventory = fixtures.atlas.inv;
void _check;

describe("each part's readings", () => {
  it("files every sensor under its part, with the lowest and highest the monitor kept", () => {
    const snap = simulate(atlas(), at3am);
    snap.sensors.find((s) => s.name === "GPU Core" && s.type === "temperature")!.min = 31;
    const pc = buildPC(atlas(), snap, facts(), {}, { [snap.sensors.find((s) => s.name === "GPU Core")!.id]: 88 });
    const by = (part: string) => pc.readings!.filter((r) => r.part === part).map((r) => r.name);
    expect(by("gpu")).toEqual(expect.arrayContaining(["GPU Core", "GPU Hot Spot", "GPU Fan 1"]));
    expect(by("ram")).toEqual(["Virtual Memory", "Virtual Memory Used", "Virtual Memory Available", "Memory", "Memory Used", "Memory Available"]);
    expect(by("fans")).toEqual(["Fan #1", "Fan #2", "Fan #3", "Fan #4"]);
    expect(by("motherboard")).toEqual(expect.arrayContaining(["System", "VRM MOS", "+12V", "Vcore"]));
    const core = pc.readings!.find((r) => r.part === "gpu" && r.name === "GPU Core" && r.type === "temperature")!;
    expect(core).toMatchObject({ min: 31, max: 88 });
    expect(Object.keys(pc.parts!)).toEqual(expect.arrayContaining([...new Set(pc.readings!.map((r) => r.part))]));
  });

  // A graphics card's two fans were both "Graphics", so the cooling list and Home's fan rings showed two rows alike.
  it("tells a graphics card's fans apart when it has more than one", () => {
    const pc = buildPC(atlas(), simulate(atlas(), 1, { game: "Cyberpunk 2077" }), facts());
    const labels = pc.fans!.map((f) => f.label);
    expect(labels).toEqual(expect.arrayContaining(["Graphics 1", "Graphics 2"]));
    expect(new Set(labels).size).toBe(labels.length);
    const rows = pc.parts!.fans.specs.map(([k]) => k);
    expect(new Set(rows).size).toBe(rows.length);
  });

  // Specs said "Safe limit 88°C" beside the lede's "Slows down at 88°C", and the case's model said to add it in
  // Customize, which has no such field.
  it("names a part's limit as the lede does, and points nowhere it can't keep", () => {
    const pc = buildPC(atlas(), simulate(atlas(), at3am), facts());
    for (const id of ["cpu", "gpu"] as const) {
      const keys = pc.parts![id].specs.map(([k]) => k);
      expect(keys).toContain(id === "gpu" ? "Made for up to" : "Slows down at");
      expect(keys).not.toContain("Safe limit");
    }
    expect(pc.parts!.case.specs).toEqual([["Model", "Not set yet"]]);
  });

  // The Memory page read "52.4 GB of 32 GB in use, about 90%": Windows' virtual memory (memory and page file together)
  // is listed ahead of the PC's own memory under the same names, and both figures were read from it.
  it("says how much of the PC's own memory is in use, never more than it has", () => {
    const snap = simulate(atlas(), at3am);
    const set = (hwName: string, name: string, value: number) => { snap.sensors.find((s) => s.hwName === hwName && s.name === name)!.value = value; };
    set("Virtual Memory", "Memory", 90); set("Virtual Memory", "Memory Used", 52.4);
    set("Total Memory", "Memory", 89); set("Total Memory", "Memory Used", 28.3);
    const pc = buildPC(atlas(), snap, facts());
    const spec = (k: string) => pc.parts!.ram.specs.find(([n]) => n === k)?.[1];
    expect([spec("In use"), spec("Total"), pc.parts!.ram.load]).toEqual(["28.3 GB", "32 GB", 89]);
    expect(pc.stats!.find((s) => s.label === "Memory")).toMatchObject({ value: 89, note: "28.3 of 32 GB in use" });
    // A reading of more than the PC has is left out rather than shown wrong.
    set("Total Memory", "Memory Used", 52.4);
    const odd = buildPC(atlas(), snap, facts());
    expect(odd.parts!.ram.specs.find(([n]) => n === "In use")).toBeUndefined();
    expect(odd.stats!.find((s) => s.label === "Memory")!.note).toBe("");
  });

  // No screen showed the memory's part number, which names the exact kit (and here, two batches of it).
  it("gives the memory's part number, once for a kit and each one where the sticks differ", () => {
    const spec = (inv: Inventory) => buildPC(inv, null, null).parts!.ram.specs.find(([n]) => /^Part number/.test(n));
    expect(spec(atlas())).toEqual(["Part number", "CMK32GX5M2B6000C30"]);
    const inv = atlas();
    inv.memory = { totalMb: 32768, slotsTotal: 4, modules: ["16FARG", "16FARG", "16FBD", "16FBD"].map((b, i) => ({ manufacturer: "859B", partNumber: `BLS8G4D240FSC.${b}   `, capacityMb: 8192, speedMhz: 2400, slot: `Channel${"AB"[i >> 1]}-DIMM${i % 2}` })) };
    expect(spec(inv)).toEqual(["Part numbers", "BLS8G4D240FSC.16FARG, BLS8G4D240FSC.16FBD"]);
    inv.memory.modules.forEach((m) => { m.partNumber = "Unknown"; });
    expect(spec(inv)).toBeUndefined();
  });

  // Home's Right now read "2948 of 5588 GB used" beside a Storage widget that said "2.6 TB free of 5.6 TB".
  it("says how much of the drives is used in the units the Storage widget uses", () => {
    const inv = atlas();
    inv.volumes = [{ ...inv.volumes[0], sizeGb: 2000, freeGb: 1400 }, { ...inv.volumes[0], letter: "D:", sizeGb: 3588, freeGb: 1240 }];
    const pc = buildPC(inv, simulate(inv, at3am), facts());
    expect(pc.stats!.find((s) => s.label === "Storage")).toMatchObject({ value: 53, note: "2.9 TB of 5.5 TB used" });
    inv.volumes = [{ ...inv.volumes[0], sizeGb: 500, freeGb: 300 }];
    expect(buildPC(inv, simulate(inv, at3am), facts()).stats!.find((s) => s.label === "Storage")!.note).toBe("200 GB of 500 GB used");
  });

  it("leaves out a memory stick's limit settings, and names virtual memory as such", () => {
    const snap = simulate(atlas(), at3am);
    const mem = (id: string, hwName: string, type: Snapshot["sensors"][number]["type"], name: string, value: number) => ({ id, hw: "memory" as const, hwName, type, name, value });
    snap.sensors.push(
      mem("/dimm/0/t/0", "DIMM #1", "temperature", "DIMM #1", 37),
      mem("/dimm/0/t/1", "DIMM #1", "temperature", "Temperature Sensor Resolution", 0),
      mem("/dimm/0/t/2", "DIMM #1", "temperature", "Thermal Sensor High Limit", 0),
      mem("/vram/load/0", "Virtual Memory", "load", "Memory", 68),
    );
    const pc = buildPC(atlas(), snap, facts());
    const ram = pc.readings!.filter((r) => r.part === "ram").map((r) => r.name);
    expect(ram).toContain("DIMM #1");
    expect(ram.filter((n) => /limit|resolution/i.test(n))).toEqual([]);
    expect(ram.filter((n) => n === "Memory")).toHaveLength(1);
    expect(ram).toContain("Virtual Memory");
  });

  it("logs each part's use and temperature per window: loads averaged, temperatures at their highest", () => {
    const inv = atlas();
    const w = new HistoryWindow(0);
    const quiet = simulate(inv, 0, { activity: { cpu: 0, gpu: 0, game: null } });
    const flat = simulate(inv, 1, { game: "Cyberpunk 2077" });
    w.add(quiet); w.add(flat);
    const p = w.point();
    const read = (s: typeof quiet, hw: string, type: string, name: RegExp) => s.sensors.find((x) => x.hw === hw && x.type === type && name.test(x.name))!.value!;
    expect(p.cpuLoad).toBe(Math.round((read(quiet, "cpu", "load", /total/i) + read(flat, "cpu", "load", /total/i)) / 2));
    // The PC's own memory, not Windows' virtual memory listed ahead of it under the same name.
    const ram = (s: typeof quiet) => s.sensors.find((x) => x.hwName === "Total Memory" && x.type === "load" && x.name === "Memory")!.value!;
    expect(p.mem).toBe(Math.round((ram(quiet) + ram(flat)) / 2));
    expect(p.mem).not.toBe(Math.round((read(quiet, "memory", "load", /^memory$/i) + read(flat, "memory", "load", /^memory$/i)) / 2));
    // The drive's own temperature, as its page shows it, not the hottest of its sensors.
    expect(p.drive).toBe(Math.round(Math.max(read(quiet, "storage", "temperature", /^temperature$/i), read(flat, "storage", "temperature", /^temperature$/i))));
    expect(p.drive).toBeLessThan(Math.round(Math.max(...flat.sensors.filter((x) => x.hw === "storage" && x.type === "temperature").map((x) => x.value!))));
    expect(p.board).toBe(Math.round(read(flat, "board", "temperature", /system/i)));
    expect(new HistoryWindow(0).point()).toMatchObject({ cpuLoad: null, gpuLoad: null, mem: null, drive: null, board: null });
    // The board's fastest fan apart from the card's, which spin up in a game whatever the processor does.
    const fans = (hw: (h: string) => boolean) => Math.round(Math.max(...[quiet, flat].flatMap((s) => s.sensors.filter((x) => x.type === "fan" && hw(x.hw)).map((x) => x.value ?? 0))));
    expect(p.boardFan).toBe(fans((h) => h !== "gpu"));
    expect(p.fan).toBe(fans(() => true));
    expect(p.boardFan).toBeLessThan(p.fan!);
  });

  // The helper took Windows' lock screen, full screen in front, for a game: LockApp showed as hours of play.
  it("records no game for the lock screen, and a quiet locked PC as quiet", () => {
    const w = new HistoryWindow(0);
    const quiet = simulate(atlas(), 0, { activity: { cpu: 0, gpu: 0, game: null } });
    w.add({ ...quiet, game: "LockApp" });
    w.add({ ...quiet, game: "LockApp" });
    expect(w.point()).toMatchObject({ game: null, busy: false });
  });

  // Windows' screenshot overlay (ScreenClippingHost) fills the screen in front, and showed as half an hour of play.
  it("records no game for a full-screen window that leaves the graphics card idle", () => {
    const idle = simulate(atlas(), 0, { activity: { cpu: 0.05, gpu: 0.02, game: null } });
    const tool = new HistoryWindow(0);
    tool.add({ ...idle, game: "ScreenClippingHost" });
    tool.add({ ...idle, game: "ScreenClippingHost" });
    expect(tool.point()).toMatchObject({ game: null, busy: false });
    const playing = new HistoryWindow(0);
    playing.add(simulate(atlas(), 0, { activity: { cpu: 0.3, gpu: 0.6, game: "Balatro" } }));
    expect(playing.point()).toMatchObject({ game: "Balatro", busy: true });
  });

  it("reads the PC as it is now in the shape of a history point, for the live charts", () => {
    const pc = buildPC(atlas(), simulate(atlas(), at3am), facts());
    const p = livePoint(pc, 5);
    expect(p).toMatchObject({ t: 5, cpu: pc.parts!.cpu.temp, gpu: pc.parts!.gpu.temp, cpuLoad: pc.parts!.cpu.load, mem: pc.parts!.ram.load, board: pc.parts!.motherboard.temp, drive: pc.parts!.ssd.temp });
    expect(p.fan).toBe(Math.max(...pc.readings!.filter((r) => r.part === "fans").map((r) => Math.round(r.value!))));
    expect(livePoint({ ...pc, parts: {}, readings: [] }, 5)).toMatchObject({ cpu: null, gpu: null, fan: null, mem: null });
  });
});

describe("a part's sensors, as a hardware monitor shows them", () => {
  const r = (name: string, type: Reading["type"], value: number, part = "cpu"): Reading => ({ id: `${part}/${type}/${name}`, part, name, type, value, min: null, max: value + 5 });

  it("lines up each core's load, threads, clock, temperature and power, leaving out totals", () => {
    const cores = coresOf([
      r("CPU Total", "load", 30), r("CPU Core Max", "load", 90), r("Core Max", "temperature", 70), r("Bus Speed", "clock", 100),
      r("CPU Core #2 Thread #1", "load", 40), r("CPU Core #2 Thread #2", "load", 20), r("CPU Core #1", "load", 90),
      r("Core #1", "clock", 5000), r("Core #2", "clock", 4800), r("Core #1", "temperature", 68), r("Core #2 (SMU)", "power", 6.5),
    ]);
    expect(cores.map((c) => c.label)).toEqual(["Core 1", "Core 2"]);
    expect(coreLoad(cores[0])).toBe(90);
    expect(coreLoad(cores[1])).toBe(30);
    expect(cores[0]).toMatchObject({ clock: { value: 5000 }, temp: { value: 68 }, power: null });
    expect(cores[1]).toMatchObject({ temp: null, power: { value: 6.5 } });
  });

  it("keeps Intel's performance and efficient cores apart, each counted from 1", () => {
    const cores = coresOf([r("E-Core #1", "clock", 3600), r("P-Core #1", "clock", 4800), r("P-Core #2", "clock", 4700), r("E-Core #1", "temperature", 55)]);
    expect(cores.map((c) => c.label)).toEqual(["P-core 1", "P-core 2", "E-core 1"]);
    expect(cores[2].temp?.value).toBe(55);
  });

  it("reads the demo's processors: per-core temperatures on Intel, one per chiplet on Ryzen", () => {
    const amd = buildPC(atlas(), simulate(atlas(), at8pm), facts());
    const amdCores = coresOf(amd.readings!);
    expect(amdCores).toHaveLength(8);
    expect(amdCores.every((c) => c.threads.length === 2 && c.clock && !c.temp && c.power)).toBe(true);
    const inv = structuredClone(fixtures.pebble.inv);
    const intel = coresOf(buildPC(inv, simulate(inv, at8pm), structuredClone(fixtures.pebble.facts)).readings!);
    expect(intel).toHaveLength(16);
    expect(intel.every((c) => c.temp)).toBe(true);
  });

  it("picks the readings worth a glance for each part, from what it reports", () => {
    const pc = buildPC(atlas(), simulate(atlas(), at8pm), facts());
    const labels = (part: string) => keyReadings(part, pc.readings!).map((k) => k.label);
    expect(labels("cpu")).toEqual(["Package", "Fastest core", "Power", "Core voltage"]);
    expect(labels("gpu")).toEqual(["Core", "Hot spot", "Video memory", "Core clock", "Power", "Fan", "Video memory used"]);
    expect(labels("ssd")).toEqual(["Temperature", "Life used", "Reading", "Writing", "Space used"]);
    expect(labels("motherboard")).toEqual(["Processor socket", "Power delivery", "Chipset", "12 V rail", "Core voltage"]);
    const hottest = keyReadings("cpu", [r("Core #1", "temperature", 60), r("Core #2", "temperature", 71)]);
    expect(hottest).toEqual([{ label: "Hottest core", type: "temperature", value: 71, max: 76, note: "Core #2" }]);
    expect(keyReadings("cpu", [])).toEqual([]);
  });

  it("splits a part's sensors by kind, and finds a reading from a few words", () => {
    const pc = buildPC(atlas(), simulate(atlas(), at8pm), facts());
    const cpu = pc.readings!.filter((x) => x.part === "cpu");
    expect(sensorKinds(cpu).map((k) => k.title)).toEqual(["Temperatures", "Usage", "Speeds", "Power", "Voltages"]);
    expect(sensorKinds(cpu).reduce((n, k) => n + k.count, 0)).toBe(cpu.length);
    const names = (q: string) => findReadings(pc.readings!, q).map((x) => x.name);
    expect(names("core 3")).toEqual(expect.arrayContaining(["CPU Core #3 Thread #1", "CPU Core #3 Thread #2", "Core #3", "Core #3 (SMU)"]));
    expect(names("core 3").every((n) => /#3\b/.test(n))).toBe(true);
    const many = [r("Core #1", "temperature", 50), r("Core #13", "temperature", 50), r("CPU Core #1 Thread #3", "load", 5)];
    expect(findReadings(many, "core 1").map((x) => x.name)).toEqual(["Core #1", "CPU Core #1 Thread #3"]);
    expect(findReadings(many, "core 3")).toEqual([]);
    expect(names("hot spot")).toEqual(["GPU Hot Spot"]);
    expect(findReadings(pc.readings!, "gpu temp").every((x) => x.part === "gpu" && x.type === "temperature")).toBe(true);
    expect(findReadings(pc.readings!, "usage").every((x) => x.type === "load")).toBe(true);
    expect(names("12v")).toEqual(["+12V"]);
    expect(findReadings(pc.readings!, "  ")).toEqual([]);
  });
});
