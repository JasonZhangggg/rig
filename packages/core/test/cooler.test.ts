// Which processor cooler the 3D view draws: a liquid cooler (pump on the processor, hoses, a radiator) or an air cooler
// (fins and fans on the processor), from the person's pick or what the cooler's own controller tells Windows.
import { describe, expect, it } from "vitest";
import { buildPC, coolerFromName, coolerSeen, resolveBuild, type Sensor } from "../src";
import { DemoClient, fixtures, simulate } from "../src/demo";

const sensor = (hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value = 1200): Sensor => ({ id: `/${hw}/${name}`, hw, hwName, type, name, value });

describe("a cooler's kind from its name", () => {
  it("knows liquid coolers by their makers' names, with the radiator's size", () => {
    const liquid: [string, number][] = [
      ["NZXT Kraken 360", 360], ["NZXT Kraken X63", 280], ["NZXT Kraken Z53", 240], ["NZXT Kraken Elite 280", 280],
      ["Corsair H150i Elite Capellix", 360], ["Corsair iCUE H100i RGB Pro XT", 240], ["Corsair H115i Pro 280mm", 280], ["Corsair H170i Elite", 420],
      ["Arctic Liquid Freezer II 240", 240], ["Arctic Liquid Freezer III 420", 420],
      ["EK-AIO 360 D-RGB", 360], ["EK-Nucleus AIO CR240", 240], ["Lian Li Galahad II Trinity 360", 360],
      ["Deepcool LS720", 360], ["DeepCool LT520", 240], ["MSI MAG CoreLiquid 240R", 240], ["be quiet! Pure Loop 2 280", 280],
    ];
    for (const [name, mm] of liquid) expect(coolerFromName(name), name).toMatchObject({ kind: "aio", radiator: mm, model: name });
    // The fans on a 280 mm or 420 mm radiator are 140 mm ones.
    expect(coolerFromName("Corsair H115i")?.fanMm).toBe(140);
    expect(coolerFromName("NZXT Kraken 360")?.fanMm).toBe(120);
    // A liquid cooler whose name gives no size is drawn with the most common one.
    expect(coolerFromName("NZXT Kraken")?.radiator).toBe(360);
    // The one Rig draws as itself.
    expect(coolerFromName("ARCTIC Liquid Freezer III 360")).toMatchObject({ source: "catalog", look: "lf3", radiator: 360 });
  });

  it("knows air coolers by their names, and how they're built", () => {
    expect(coolerFromName("Noctua NH-D15")).toMatchObject({ source: "catalog", kind: "dual-tower" });
    expect(coolerFromName("Thermalright Peerless Assassin 120 SE")).toMatchObject({ source: "catalog", kind: "dual-tower" });
    expect(coolerFromName("Thermalright Phantom Spirit 120 EVO")).toMatchObject({ kind: "dual-tower" });
    expect(coolerFromName("Noctua NH-U12S redux")).toMatchObject({ kind: "tower" });
    expect(coolerFromName("Cooler Master Hyper 212 Black")).toMatchObject({ kind: "tower" });
    expect(coolerFromName("DeepCool AK620")).toMatchObject({ kind: "dual-tower" });
    expect(coolerFromName("be quiet! Dark Rock Pro 5")).toMatchObject({ kind: "dual-tower" });
    expect(coolerFromName("ARCTIC Freezer 36")).toMatchObject({ kind: "tower" });
    expect(coolerFromName("AMD Wraith Stealth")).toMatchObject({ kind: "low-profile" });
    expect(coolerFromName("Noctua NH-L9a-AM5")).toMatchObject({ kind: "low-profile" });
  });

  it("says nothing for a name that doesn't tell", () => {
    expect(coolerFromName("NZXT GRID+ V3")).toBeUndefined();
    expect(coolerFromName("Commander Pro")).toBeUndefined();
    expect(coolerFromName("")).toBeUndefined();
  });
});

describe("what the sensors show of the cooler", () => {
  it("names a liquid cooler that reports itself, and knows it's liquid by its pump", () => {
    expect(coolerSeen([sensor("cooler", "NZXT Kraken X63", "fan", "Pump"), sensor("cooler", "NZXT Kraken X63", "temperature", "Liquid", 31)])).toEqual({ name: "NZXT Kraken X63", liquid: true });
    // A controller Rig doesn't know by name that reports a pump is a liquid cooler all the same.
    expect(coolerSeen([sensor("cooler", "Aquacomputer Quadro", "fan", "Fan 1"), sensor("cooler", "Aquacomputer Quadro", "temperature", "Coolant", 30)])).toEqual({ name: "Aquacomputer Quadro", liquid: true });
  });

  it("doesn't call a fan controller a liquid cooler, and finds nothing on a PC whose cooler reports nothing", () => {
    expect(coolerSeen([sensor("cooler", "NZXT GRID+ V3", "fan", "Fan 1")])).toEqual({ name: "NZXT GRID+ V3" });
    expect(coolerSeen([sensor("board", "MAG B650 TOMAHAWK WIFI", "fan", "Fan #1")])).toBeUndefined();
    expect(coolerSeen(undefined)).toBeUndefined();
  });

  it("puts a desktop's liquid cooler on its PC, and leaves a laptop's fans out", () => {
    const inv = structuredClone(fixtures.atlas.inv);
    const snap = simulate(inv, Date.UTC(2026, 11, 10, 14));
    snap.sensors.push(sensor("cooler", "Corsair H150i Elite", "fan", "Pump", 2400));
    expect(buildPC(inv, snap, structuredClone(fixtures.atlas.facts)).cooler).toMatchObject({ name: "Corsair H150i Elite", liquid: true });
    const laptop = structuredClone(fixtures.comet.inv);
    expect(buildPC(laptop, simulate(laptop, Date.UTC(2026, 11, 10, 14)), structuredClone(fixtures.comet.facts)).cooler).toBeUndefined();
  });
});

describe("the cooler the 3D view draws", () => {
  it("draws a liquid cooler for one that reports itself, sized by its name", () => {
    expect(resolveBuild({ cooler: { name: "NZXT Kraken X63", liquid: true } }).cooler).toMatchObject({ kind: "aio", radiator: 280, source: "estimated", model: "NZXT Kraken X63" });
    // Unnamed, but it has a pump.
    expect(resolveBuild({ cooler: { liquid: true } }).cooler).toMatchObject({ kind: "aio", radiator: 360, model: "Liquid cooler" });
  });

  it("keeps a typical air cooler when nothing says which cooler it is", () => {
    expect(resolveBuild({}).cooler).toMatchObject({ kind: "dual-tower", source: "generic" });
    expect(resolveBuild({ cooler: { name: "NZXT GRID+ V3" } }).cooler).toMatchObject({ kind: "dual-tower", source: "generic" });
  });

  it("draws the person's pick over what the sensors show", () => {
    expect(resolveBuild({ cooler: { name: "NZXT Kraken X63", liquid: true }, picks: { cooler: "noctua-nh-d15" } }).cooler).toMatchObject({ kind: "dual-tower", source: "picked" });
  });

  it("tells the cooler with lit fans from the plain one by its name", () => {
    expect(coolerFromName("Arctic Liquid Freezer III 360 A-RGB")).toMatchObject({ lit: true, radiator: 360 });
    expect(coolerFromName("Arctic Liquid Freezer III 360")?.lit).toBeUndefined();
  });

  it("shows the demo's desktop with its liquid cooler", async () => {
    const atlas = (await new DemoClient().machines()).find((p) => p.name === "Atlas")!;
    expect(resolveBuild({ cooler: atlas.cooler, picks: atlas.picks }).cooler).toMatchObject({ kind: "aio", model: "Arctic Liquid Freezer III 360 A-RGB" });
  });
});
