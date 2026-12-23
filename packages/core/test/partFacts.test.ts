// What Rig says about a PC's processor and graphics card, held to what Windows and the makers' own figures support.
// The sample PC is an i7-9700 with an RTX 3070 Founders Edition and its Intel UHD Graphics 630 turned on.
import { describe, expect, it } from "vitest";
import { buildPC, cableGuide, driverRows, gpuLimit, resolveBuild, type Inventory } from "../src";
import { fixtures } from "../src/demo";

/** The atlas demo PC with a sample processor and graphics. */
function desktop(gpus: Inventory["gpus"], cpu: Partial<Inventory["cpu"]> = {}): Inventory {
  const inv = structuredClone(fixtures.atlas.inv);
  inv.cpu = { ...inv.cpu, name: "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz", cores: 8, threads: 8, maxClockMhz: 3000, ...cpu };
  inv.gpus = gpus;
  return inv;
}
const rtx3070: Inventory["gpus"][number] = { name: "NVIDIA GeForce RTX 3070", vendor: "nvidia", subsysVendor: "10DE", subsysId: "146B", vramMb: 8192, driverVersion: "581.57", integrated: false };
const uhd630: Inventory["gpus"][number] = { name: "Intel(R) UHD Graphics 630", vendor: "intel", driverVersion: "30.0.101.1002", integrated: true };
const spec = (p: { specs: [string, string][] } | undefined, k: string) => p?.specs.find(([n]) => n === k)?.[1];

describe("the processor's speed", () => {
  it("calls Windows' clock the base speed, never a top speed the cores can't pass", () => {
    const pc = buildPC(desktop([rtx3070]), null, null);
    expect(spec(pc.parts!.cpu, "Base speed")).toBe("3.00 GHz");
    expect(spec(pc.parts!.cpu, "Top speed")).toBeUndefined();
  });
});

describe("the graphics card's temperature limit", () => {
  it("is NVIDIA's own published maximum for the chip", () => {
    const gpu = buildPC(desktop([rtx3070]), null, null).parts!.gpu!;
    expect(gpu.limit).toBe(93);
    expect(gpu.limitGuess).toBeUndefined();
    expect(spec(gpu, "Made for up to")).toBe("93°C");
    expect(spec(gpu, "Slows down at")).toBeUndefined();
    expect([gpuLimit("nvidia", "NVIDIA GeForce RTX 4070 SUPER"), gpuLimit("nvidia", "NVIDIA GeForce RTX 3090 Ti"), gpuLimit("nvidia", "NVIDIA GeForce RTX 5070")]).toEqual([90, 92, 85]);
  });

  // nvidia-smi on an RTX 3070 lists 93°C as its highest operating temperature and 95°C as where it slows down. Rig called
  // the first one "Slows down at".
  it("gives where the card slows down and its power limit from NVIDIA's own driver", () => {
    const at = (limits: Inventory["gpus"][number]["limits"]) => buildPC(desktop([{ ...rtx3070, limits }]), null, null).parts!.gpu!;
    const raised = at({ maxC: 93, slowdownC: 95, powerW: 231, defaultPowerW: 220 });
    expect(raised.specs.filter(([k]) => /up to|Slows|Power/.test(k))).toEqual([["Made for up to", "93°C"], ["Slows down at", "95°C"], ["Power limit", "231 W, raised from 220 W"]]);
    expect(raised.powerLimit).toEqual({ watts: 231, usual: 220 });
    // The checks for a hot card go by the lower one, as before.
    expect(raised.limit).toBe(93);
    expect(spec(at({ powerW: 180, defaultPowerW: 220 }), "Power limit")).toBe("180 W, lowered from 220 W");
    expect(spec(at({ powerW: 220, defaultPowerW: 220 }), "Power limit")).toBe("220 W");
    expect(spec(at(null), "Power limit")).toBeUndefined();
  });

  it("is said as only usual for cards like it where NVIDIA's figure for the chip isn't known", () => {
    const gpu = buildPC(desktop([{ ...rtx3070, name: "NVIDIA GeForce GTX 970" }]), null, null).parts!.gpu!;
    expect(gpu.limitGuess).toBe(true);
    expect(spec(gpu, "Slows down at")).toBeUndefined();
    expect(spec(gpu, "Usual limit")).toBe(`About ${gpu.limit}°C`);
  });
});

describe("the chip maker's own card", () => {
  it("is named from the PCI subsystem vendor when it's the chip's maker", () => {
    expect(resolveBuild({ gpu: { name: rtx3070.name, subsysVendor: "10DE", subsysId: "146B" } }).gpu).toMatchObject({ source: "detected", model: "NVIDIA RTX 3070 Founders Edition" });
    expect(resolveBuild({ gpu: { name: "AMD Radeon RX 7800 XT", subsysVendor: "1002", subsysId: "0e3a" } }).gpu).toMatchObject({ source: "detected", model: "AMD's own RX 7800 XT" });
    // A partner's card with its own id stays unnamed.
    expect(resolveBuild({ gpu: { name: rtx3070.name, subsysVendor: "1043", subsysId: "87c1" } }).gpu?.source).not.toBe("detected");
  });

  it("takes NVIDIA's 12-pin plug on an RTX 30 Founders Edition, and the cable guide says so", () => {
    const card = resolveBuild({ gpu: { name: rtx3070.name, subsysVendor: "10DE", subsysId: "146B" } }).gpu!;
    expect(card.ports?.power.map((p) => p.kind)).toEqual(["12-pin"]);
    const g = cableGuide(resolveBuild({}).board, rtx3070.name, card.ports?.power).cables.find((c) => c.id === "gpu")!;
    expect(g.plug).toBe("12-pin");
    expect(g.how).toMatch(/^This card takes NVIDIA's 12-pin plug, through the adapter/);
  });

  it("names the Founders Edition's 12-pin beside what most cards of the chip take, when the card isn't known", () => {
    const g = cableGuide(resolveBuild({}).board, rtx3070.name).cables.find((c) => c.id === "gpu")!;
    expect(g.how).toMatch(/^Most RTX 3070 cards take one or two 8-pin PCIe plugs\. NVIDIA's own Founders Edition takes NVIDIA's 12-pin plug/);
  });
});

describe("the processor's own graphics on a desktop", () => {
  it("is shown beside the card, with its driver", () => {
    const pc = buildPC(desktop([rtx3070, uhd630]), null, null);
    expect(spec(pc.parts!.gpu, "Built-in graphics")).toBe("Intel UHD Graphics 630");
    const rows = driverRows(pc).map((r) => [r.name, r.what, r.installed]);
    expect(rows.slice(0, 2)).toEqual([
      ["NVIDIA GeForce RTX 3070", "Graphics card driver", "NVIDIA 581.57"],
      ["Intel UHD Graphics 630", "Graphics driver", "Intel 30.0.101.1002"],
    ]);
  });
});
