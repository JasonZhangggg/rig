// A graphics card's page, held to what GPU-Z 2.69 shows for the same card (Jason's screenshots, 2026-12-24), and to what
// someone with another maker's card or a laptop sees.
import { describe, expect, it } from "vitest";
import { limitOf, fieldsOf, rebarAdvice, rebarListed, sheetOf, type FactValue, type NoValue, type UnitFacts } from "../src";
import { gpuUnits } from "../src/demo/units/gpu";
import { gpuApiFacts } from "../src/demo/units/gpuApis";
import { fixtures } from "../src/demo";
import { rtx3070, rtx4060Laptop, rx6700xt, uhd630 } from "./fixtures/units/gpu";

const page = (u: UnitFacts) => Object.fromEntries(sheetOf(u).groups.flatMap((g) => g.rows.map((r) => [r.id.replace("gpu.", ""), r.text ?? r.say!])));
const row = (u: UnitFacts, id: string) => sheetOf(u).groups.flatMap((g) => g.rows).find((r) => r.id === `gpu.${id}`)!;
const change = (u: UnitFacts, facts: Record<string, FactValue | NoValue>): UnitFacts => ({ ...u, facts: { ...u.facts, ...facts } });

describe("an RTX 3070's page", () => {
  const seen = page(rtx3070);
  it("shows what GPU-Z's first tab shows", () => {
    expect(seen).toMatchObject({
      name: "NVIDIA GeForce RTX 3070", code: "GA104", revision: "A1", process: "8 nm", die: "392.5 mm²", announced: "Sep 1, 2020", released: "Oct 29, 2020", transistors: "17.4 billion",
      bios: "94.04.3A.40.6A", uefi: "Yes", maker: "NVIDIA", ids: "10DE 2484 - 10DE 146B", rops: "96", tmus: "184", "bus.interface": "PCIe 4.0 x16 at 3.0 x16",
      shaders: "5,888", pixelRate: "165.6 GPixel/s", texelRate: "317.4 GTexel/s", "memory.type": "GDDR6", "memory.maker": "Samsung", "memory.bus": "256 bit", "memory.size": "8 GB", "memory.bandwidth": "448 GB/s",
      "driver.version": "621.47", "driver.windows": "32.0.16.2147", "driver.kind": "DCH", "driver.date": "Nov 28, 2026", "driver.signature": "WHQL",
      "clock.base": "1500 MHz", "clock.memory": "1750 MHz", "clock.boost": "1725 MHz", "clock.defaultBase": "1500 MHz", "clock.defaultMemory": "1750 MHz", "clock.defaultBoost": "1725 MHz",
      sli: "Off: it's the only NVIDIA card", "rebar.on": "Off",
    });
  });
  it("shows what GPU-Z's Resizable BAR page shows", () => {
    expect(seen).toMatchObject({
      "rebar.on": "Off", "rebar.hardware": "Yes", "rebar.above4g": "Yes", "rebar.bios": "No", "rebar.csm": "Yes", "rebar.gpt": "Yes", "rebar.os64": "Yes", "rebar.uefi": "Yes", "rebar.driver": "Yes",
      "rebar.bar0": "16 MB", "rebar.bar1": "256 MB", "rebar.bar2": "32 MB",
    });
  });
  it("adds what GPU-Z leaves out", () => {
    expect(seen).toMatchObject({
      model: "NVIDIA RTX 3070 Founders Edition (likely)", arch: "Ampere", fab: "Samsung 8N", computeUnits: "46", rtCores: "46", aiCores: "184", l2: "4 MB", flops: "20.31 TFLOPS",
      "clock.overclock": "None: it runs at the clocks it came with", "clock.rated": "1500 MHz base, 1725 MHz boost", "limit.powerRange": "-55% to +9%",
    });
  });
  it("shows an overclock", () => {
    const faster = change(rtx3070, { "gpu.clock.boost": 1845, "gpu.clock.base": 1620, "gpu.memory.rate": "16 Gbps" });
    expect(page(faster)).toMatchObject({ "clock.overclock": "GPU +120 MHz, memory +250 MHz against its model's", "clock.memory": "2000 MHz", "clock.defaultMemory": "1750 MHz", pixelRate: "177.1 GPixel/s" });
  });
});

describe("other makers' chips", () => {
  it("fills an AMD card's page from its driver and the published figures", () => {
    expect(page(rx6700xt)).toMatchObject({
      code: "Navi 22", maker: "Sapphire", model: "Sapphire Pulse RX 6700 XT", arch: "RDNA 2", shaders: "2,560", rops: "64", rtCores: "40", l2: "3 MB", l3: "96 MB",
      "memory.rate": "16 Gbps", "memory.bandwidth": "384 GB/s", "bus.interface": "PCIe 4.0 x16", "clock.boost": "2581 MHz", "clock.overclock": "Memory +100 MHz", "rebar.on": "On", "rebar.bios": "Yes", "rebar.driver": "Yes",
    });
  });
  it("says why the graphics inside a processor have no slot or memory of their own", () => {
    const seen = page(uhd630);
    expect(seen).toMatchObject({ code: "Coffee Lake", model: "Built into the processor", "bus.interface": "It's inside the processor, not in a slot", "memory.bandwidth": "It uses the PC's own memory", die: "Part of the processor's own chip" });
    expect(seen["rebar.on"]).toContain("PC's own memory");
    expect(row(uhd630, "rebar.driver").text).toBeUndefined();
  });
  it("says a resting laptop chip is asleep, and still gives what is published", () => {
    const seen = page(rtx4060Laptop);
    expect(seen).toMatchObject({ bios: "Asleep now", "limit.power": "Asleep now", code: "AD107", shaders: "3,072", l2: "32 MB" });
    expect(limitOf(rtx4060Laptop, "gpu.shaders")).toBe(3072);
  });
  it("never leaves a row without a value or a reason", () => {
    const unknown: UnitFacts = { part: "gpu", id: "x", name: "Some adapter", facts: {} };
    for (const u of [rtx3070, uhd630, rx6700xt, rtx4060Laptop, unknown]) for (const r of sheetOf(u).groups.flatMap((g) => g.rows)) expect(r.text || r.say, `${u.name}: ${r.id}`).toBeTruthy();
  });
});

describe("the demo PCs' graphics", () => {
  it.each(["atlas", "pebble", "comet", "forge"] as const)("%s has a full sheet for each chip it lists", (pc) => {
    const units = gpuUnits(pc);
    expect(units.map((u) => u.name)).toEqual(fixtures[pc].inv.gpus.map((g) => g.name));
    expect(units.filter((u) => u.main)).toHaveLength(1);
    const asked = fieldsOf("gpu").groups.flatMap((g) => g.fields).filter((f) => f.from.includes("pc"));
    const can = gpuApiFacts(pc);
    for (const u of units) expect(asked.filter((f) => u.facts[f.id] === undefined && can[u.name]?.[f.id] === undefined).map((f) => f.id)).toEqual([]);
  });
  it("gives the desktop's card its published figures", () => {
    expect(page(gpuUnits("atlas")[0])).toMatchObject({ code: "AD104", rops: "80", "memory.type": "GDDR6X", "memory.bandwidth": "504 GB/s", "rebar.on": "On", computeUnits: "56", "bus.interface": "PCIe 4.0 x16" });
    expect(rebarAdvice(gpuUnits("forge")[0]).state).toBe("cant");
  });
});

describe("Resizable BAR advice", () => {
  const board = "MSI Z370-A PRO";
  it("finds the one thing missing on Jason's PC", () => {
    const a = rebarAdvice(rtx3070, board);
    expect(a.state).toBe("off");
    expect(a.checks.filter((c) => c.ok !== true).map((c) => c.id)).toEqual(["bios"]);
    expect(a.next).toMatch(/turn on Re-Size BAR Support/);
    expect(a.next).toContain(`newer BIOS for ${board}`);
    expect(a.next).toContain("VBIOS update");
  });
  it("says the board may not have it when the maker's list leaves the processor out", () => {
    // NVIDIA's list starts at Intel's 10th generation. His is the 9th.
    const a = rebarAdvice(rtx3070, board, "Intel Core i7-9700");
    expect(a).toMatchObject({ state: "off", unlisted: true });
    expect(a.next).toContain("may not have the setting");
    expect(a.next).not.toContain("newer BIOS");
    expect(rebarAdvice(rtx3070, board, "Intel Core i5-10400F").unlisted).toBeUndefined();
  });
  it("knows which processors are listed, by how their names are written", () => {
    const listed = (name: string, amd = false) => rebarListed(name, amd);
    expect(["Intel(R) Core(TM) i9-13900K", "Intel Core i7-1165G7", "Intel Core Ultra 7 265K", "AMD Ryzen 7 5800X3D", "AMD Ryzen 9 PRO 7945", "AMD Ryzen AI 9 HX 370"].map((n) => listed(n))).toEqual([true, true, true, true, true, undefined]);
    expect(["Intel Core i7-8700K", "Intel(R) Core(TM) i5-6600K CPU @ 3.50GHz", "AMD Ryzen 5 3600", "AMD FX-8350"].map((n) => listed(n))).toEqual([false, false, false, false]);
    expect(listed("AMD Ryzen 5 3600", true)).toBe(true);
    expect(listed("Intel Xeon E5-2690")).toBeUndefined();
  });
  it("starts with Above 4G Decoding when that's off too", () => {
    const a = rebarAdvice(change(rtx3070, { "gpu.rebar.above4g": false }), board);
    expect(a.next).toMatch(/^In BIOS setup, turn on Above 4G Decoding\..*Then turn on Re-Size BAR/);
  });
  it("warns that Windows installed the old way won't start with CSM off", () => {
    const a = rebarAdvice(change(rtx3070, { "gpu.rebar.uefi": false, "gpu.rebar.gpt": false, "gpu.rebar.csm": false }), board);
    expect(a.checks.find((c) => c.id === "csm")!.fix).toContain("won't start with CSM off");
    expect(a.next).toMatch(/^Change Windows' drive to GPT\. Back up first/);
  });
  it("has nothing to change when it's on, on an older card, or inside a processor", () => {
    expect(rebarAdvice(rx6700xt)).toMatchObject({ state: "on", next: "It's on. Nothing to change." });
    expect(rebarAdvice(uhd630).state).toBe("cant");
    const gtx1080: UnitFacts = { ...change(rtx3070, { "gpu.ids": "10DE 1B80 - 10DE 119E", "gpu.arch": "Pascal", "gpu.memory.maker": "Micron" }), name: "NVIDIA GeForce GTX 1080" };
    expect(rebarAdvice(gtx1080)).toMatchObject({ state: "cant" });
    expect(row(gtx1080, "rebar.bios").say).toBe("Can't be told with this card and driver");
    // A new board can open an older card's window too (AMD's RX 500 series take it). The list can't then say the card has none.
    const opened = change(gtx1080, { "gpu.rebar.on": true, "gpu.rebar.bar1": 8192 });
    expect(rebarAdvice(opened)).toMatchObject({ state: "on" });
    expect(row(opened, "rebar.hardware").text).toBe("Yes");
  });
  it("asks for a newer driver first", () => {
    expect(rebarAdvice(change(rtx3070, { "gpu.driver.version": "460.89" })).next).toBe("Update the graphics driver.");
  });
  it("doesn't guess when Windows doesn't list the card's windows", () => {
    expect(rebarAdvice(change(rtx3070, { "gpu.rebar.on": { why: "failed" } })).state).toBe("unknown");
  });
});
