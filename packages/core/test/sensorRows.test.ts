import { describe, expect, it } from "vitest";
import { ASLEEP, buildPC, isExtra, liveRecorded, partReadings, sensorRows, sensorWords, unitReadings, unitSensorRows, type Sensor, type SensorRow, type SheetPart } from "../src";
import { DemoClient, fixtures } from "../src/demo";
import { arcA770Sensors, driveSensors, i7_9700Sensors, jasonsPc, rtx3070Sensors, rx6800xtSensors, snapOf, uhd630Sensors } from "./fixtures/sensors";
import { rtx3070, rtx4060Laptop, uhd630 } from "./fixtures/units/gpu";

const readings = (part: string, sensors: Sensor[]) => sensors.map((s) => ({ ...s, part }));
const rowsFor = (part: SheetPart, name: string, sensors: Sensor[]) => sensorRows(part, name, readings(part, sensors));
/** A row as the page writes it: its value, or in brackets why there's none. */
const said = (rows: SensorRow[]) => Object.fromEntries(rows.map((r) => [r.label, r.reading ? sensorWords(r.reading) : `(${r.without})`]));

const jason = () => buildPC(jasonsPc(), snapOf([...i7_9700Sensors, ...uhd630Sensors, ...rtx3070Sensors, ...driveSensors]), null);

describe("the graphics card's sensors", () => {
  it("shows Jason's RTX 3070 everything GPU-Z's Sensors tab does, with its figures", () => {
    const rows = unitSensorRows(jason(), rtx3070);
    expect(said(rows)).toMatchObject({
      "GPU clock": "210.0 MHz", "Memory clock": "101.3 MHz", "GPU temperature": "32.2°C", "Hot spot": "43.3°C", "GPU Fan 1": expect.any(String),
      "Memory used": "1,001 MB", "GPU load": "3.0%", "Memory controller load": "27%", "Video engine load": "0%", "Bus interface load": "0%",
      "Board power": "22.7 W", "GPU chip power": "6.4 W", "Memory power (MVDDC)": "5.2 W", "PWR_SRC power": "16.3 W", "PWR_SRC voltage": "12.10 V", "PCIe slot power": "5.1 W", "PCIe slot voltage": "12.10 V",
      "8-Pin #1 Power": "17.6 W", "8-Pin #1 Voltage": "12.20 V", "Power consumption (% TDP)": "10%", "PerfCap reason": "Idle", "GPU voltage": "0.725 V",
    });
    const fans = rows.filter((r) => /^gpu\.fan/.test(r.id)).map((r) => sensorWords(r.reading!));
    expect(fans).toEqual(["30%", "30%", "1,204 rpm", "1,201 rpm"]);
    // In GPU-Z's order, so someone who knows that tab finds their way.
    const order = ["gpu.clock.core", "gpu.clock.memory", "gpu.temp.core", "gpu.temp.hotspot", "gpu.fan.duty", "gpu.fan.rpm", "gpu.memory.used", "gpu.load.core", "gpu.load.controller", "gpu.load.video", "gpu.load.bus", "gpu.power.board", "gpu.power.chip", "gpu.power.src", "gpu.volt.src", "gpu.power.slot", "gpu.volt.slot", "gpu.power.plug", "gpu.volt.plug", "gpu.power.tdp", "gpu.perfcap", "gpu.volt.core"];
    const at = order.map((id) => rows.findIndex((r) => r.id === id || r.id.startsWith(`${id}:`)));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("lists each sensor once, and never one it can't name", () => {
    for (const [name, sensors] of [["NVIDIA GeForce RTX 3070", rtx3070Sensors], ["AMD Radeon RX 6800 XT", rx6800xtSensors], ["Intel(R) Arc(TM) A770 Graphics", arcA770Sensors]] as const) {
      const rows = rowsFor("gpu", name, sensors);
      expect(rows.flatMap((r) => (r.reading ? [r.reading.id] : [])).sort()).toEqual(sensors.map((s) => s.id).sort());
      expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    }
  });

  it("says why an RX 6800 XT lacks NVIDIA's rails, and reads its own figures under the same names", () => {
    const rows = said(rowsFor("gpu", "AMD Radeon RX 6800 XT", rx6800xtSensors));
    expect(rows).toMatchObject({ "Board power": "248.0 W", "Memory controller load": "61%", "PerfCap reason": "Power limit", "GPU current": "214.00 A", "Memory temperature": "78.0°C", "GPU voltage": "1.050 V" });
    expect(rows["PWR_SRC power"]).toMatch(/AMD's driver gives the power of the chip's blocks/);
    expect(rows["Bus interface load"]).toBe("(Only NVIDIA's driver gives it)");
    expect(rows).not.toHaveProperty("Performance state");
  });

  it("reads an Arc A770's plugs and says what Intel's driver leaves out", () => {
    const rows = said(rowsFor("gpu", "Intel(R) Arc(TM) A770 Graphics", arcA770Sensors));
    expect(rows).toMatchObject({ "Board power": "214.0 W", "GPU chip power": "178.0 W", "8-Pin #1 Power": "96.0 W", "Effective GPU clock": "2,388 MHz", "Memory read": "91.00 GB/s" });
    expect(rows["Hot spot"]).toMatch(/hottest sensor as the GPU temperature/);
    expect(rows["Fan speed (%)"]).toMatch(/rpm only/);
  });

  it("explains a chip inside the processor in its own terms, not as a card with parts missing", () => {
    const rows = unitSensorRows(jason(), uhd630), words = said(rows);
    expect(words).toMatchObject({ "GPU chip power": "0.1 W", "D3D 3D": "0%", "Shared memory used (Windows)": "51 MB" });
    expect(words["Memory clock"]).toMatch(/PC's own memory/);
    expect(words["Fan speed (rpm)"]).toMatch(/processor's cooler/);
    expect(words["PCIe slot power"]).toMatch(/inside the processor/);
    expect(rows.filter((r) => !r.reading).every((r) => !/this card|this laptop chip/i.test(r.without!))).toBe(true);
  });

  it("says the hot spot is gone on an RTX 50 card because NVIDIA stopped giving it", () => {
    expect(said(rowsFor("gpu", "NVIDIA GeForce RTX 5080", []))["Hot spot"]).toMatch(/RTX 50 series/);
  });

  it("says a powered-down laptop chip is resting, not that it lacks everything", () => {
    const inv = structuredClone(fixtures.comet.inv);
    const chip = "NVIDIA GeForce RTX 4060 Laptop GPU";
    const asleep = rtx3070Sensors.map((s) => ({ ...s, hwName: chip, value: s.name === "D3D 3D" ? 0 : null, text: undefined }));
    const pc = buildPC(inv, snapOf(asleep), null);
    expect(pc.parts!.gpu).toMatchObject({ asleep: true, load: 0 });
    const words = said(unitSensorRows(pc, rtx4060Laptop));
    expect(words["GPU clock"]).toBe(`(${ASLEEP})`);
    expect(words["D3D 3D"]).toBe("0%");
  });
});

describe("a PC with two graphics chips", () => {
  it("keeps the built-in chip's sensors apart, so nothing takes them for the card's", () => {
    const pc = jason();
    expect(new Set(pc.readings!.filter((r) => r.part === "gpu").map((r) => r.unit))).toEqual(new Set(["NVIDIA GeForce RTX 3070"]));
    expect(pc.otherReadings).toHaveLength(uhd630Sensors.length);
    expect(pc.otherReadings!.every((r) => r.part === "gpu" && r.unit === "Intel(R) UHD Graphics 630")).toBe(true);
    expect(pc.parts!.gpu.temp).toBe(32);
    expect(unitReadings(pc, uhd630).map((r) => r.id)).toEqual(uhd630Sensors.map((s) => s.id));
  });
  it("leaves no list of other sensors on a PC with one chip", () => {
    const inv = jasonsPc();
    inv.gpus.pop();
    const pc = buildPC(inv, snapOf(rtx3070Sensors), null);
    expect(pc).not.toHaveProperty("otherReadings");
    expect(unitReadings(pc, rtx3070)).toHaveLength(rtx3070Sensors.length);
  });
});

describe("the other parts' sensors", () => {
  it("shows an i7-9700's limits, effective clocks and multipliers beside what was there", () => {
    const rows = rowsFor("cpu", "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz", i7_9700Sensors), words = said(rows);
    expect(words).toMatchObject({ "Package temperature": "46.0°C", "Hottest core": "45.0°C", "What holds it back": "None", "Cores too hot": "None", "Average effective clock": "410.0 MHz", Utility: "14%", "Core voltage": "1.210 V", "Bus clock": "100.0 MHz" });
    expect(rows.filter((r) => r.id.startsWith("cpu.multiplier:")).map((r) => sensorWords(r.reading!))).toEqual(Array(8).fill("45"));
    expect(rows.filter((r) => r.id.startsWith("cpu.temp.distance:"))).toHaveLength(8);
    // AMD's own aren't listed as missing from an Intel chip.
    expect(rows.map((r) => r.label)).not.toContain("Infinity Fabric clock (FCLK)");
  });
  it("gives each of two drives of one model its own readings, without the drive's name on every row", () => {
    const pc = jason();
    const rows = unitSensorRows(pc, { part: "ssd", id: "1", name: "Samsung SSD 980 1TB" });
    expect(said(rows)).toMatchObject({ "Drive temperature": "41.0°C", "Temperature #1": "44.0°C", "Data written": "9.1 TB" });
    expect(said(unitSensorRows(pc, { part: "ssd", id: "2", name: "INTEL MEMPEK1J016GAL" }))["Drive temperature"]).toBe("38.0°C");
  });
  it("has a reason in plain words behind every sensor a part may lack", () => {
    for (const [part, defs] of Object.entries(partReadings)) for (const d of defs!) for (const text of [d.without, d.what, ...(d.on ?? []).map((o) => o.without)]) {
      if (text == null) continue;
      expect(text.length, `${part} ${d.id}`).toBeGreaterThan(8);
      expect(text, d.id).not.toMatch(/[\u2013\u2014]|\bN\/A\b/);
    }
  });
});

describe("Logs, beside the new sensors", () => {
  it("draws the same lines live as a day of the background log can", () => {
    const pc = jason();
    const live = liveRecorded(pc.readings!, []);
    expect(live.sensors.some((s) => isExtra(s) || s.type === "state" || s.type === "factor")).toBe(false);
    expect(live.sensors.map((s) => s.name)).toContain("GPU Hot Spot");
  });
});

describe("the demo PCs", () => {
  it("fill the Sensors tab: Atlas's rails and PerfCap, Pebble's Arc graphics, Comet's two chips", async () => {
    const pcs = await new DemoClient().machines();
    const words = (id: string, part: SheetPart, unit = 0) => { const pc = pcs.find((p) => p.id === id)!; return said(unitSensorRows(pc, pc.units!.filter((u) => u.part === part)[unit])); };
    const atlas = words("demo-atlas", "gpu");
    for (const label of ["PWR_SRC power", "PCIe slot voltage", "Power Plug #1 Power", "GPU voltage"]) expect(atlas[label], label).toMatch(/^[\d.]+ [WV]$/);
    expect(atlas["PerfCap reason"]).toMatch(/^(Idle|None|Power limit|Reliability voltage)$/);
    expect(Object.values(atlas).filter((v) => v.startsWith("(")).length).toBeLessThan(6);
    expect(words("demo-pebble", "gpu")["GPU clock"]).toMatch(/MHz$/);
    expect(words("demo-pebble", "cpu")["What holds it back"]).toMatch(/^(None|Power limit)$/);
    const comet = pcs.find((p) => p.id === "demo-comet")!;
    expect(comet.otherReadings!.length).toBeGreaterThan(5);
    expect(comet.units!.filter((u) => u.part === "gpu").every((u) => unitReadings(comet, u).length > 0)).toBe(true);
  });
});

it("keeps one drive's sensors that drive's in a PC with several, by Windows' number or the drive Windows starts from", () => {
  const r = (id: string) => ({ id, part: "ssd", type: "temperature" as const, name: "Temperature", value: 40, min: 40, max: 40 });
  const units = [{ part: "ssd" as const, id: "0", name: "A", facts: {} }, { part: "ssd" as const, id: "2", name: "B", main: true, facts: {} }];
  const has = (id: string) => units.map((u) => unitReadings({ readings: [r(id)], units }, u).length);
  expect(has("/ssd/0/temperature/0")).toEqual([1, 0]);
  expect(has("/nvme/7/temperature/0")).toEqual([0, 1]);
});
