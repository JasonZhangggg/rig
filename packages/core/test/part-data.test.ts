// The figures no part reports about itself, looked up the way a PC gives them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import cards from "../src/data/gpuCards.json";
import chips from "../src/data/gpuChips.json";
import cpus from "../src/data/cpus.json";
import jedec from "../src/data/jedec.json";
import { cpuOf, gpuCardOf, gpuChipOf, jedecMaker, partSources } from "../src/partData";
import { memoryMaker } from "../src/memoryMaker";

const NVIDIA = 0x10de, AMD = 0x1002, INTEL = 0x8086;
const textOf = (file: string) => readFileSync(new URL(`../src/data/${file}.json`, import.meta.url), "utf8");
type Any = Record<string, unknown>;
const specs = cards.specs as unknown as Any[];
const ends = (v: unknown): number[] => (v === undefined || v === null ? [] : [v].flat() as number[]);

describe("a graphics card by its PCI ids", () => {
  it("knows the RTX 3070 as GPU-Z shows it", () => {
    expect(gpuCardOf({ vendor: NVIDIA, device: 0x2484, revision: 0xa1, name: "NVIDIA GeForce RTX 3070" })).toEqual({
      name: "GeForce RTX 3070", chip: "GA104", kind: "desktop", released: "2020-10-29", announced: "2020-09-01",
      shaders: 5888, tmus: 184, rops: 96, rtCores: 46, aiCores: 184, baseMhz: 1500, boostMhz: 1725,
      memoryType: "GDDR6", busBits: 256, memoryGbps: 14, memoryMhz: 1750, bandwidthGBs: 448, tdpW: 220, pcie: "4.0 x16",
    });
    expect(gpuChipOf("GA104")).toEqual({ code: "GA104", maker: "nvidia", architecture: "Ampere", processNm: 8, process: "Samsung 8N", dieMm2: 392.5, transistorsM: 17400 });
    expect(gpuChipOf("GA104-300-A1")?.code).toBe("GA104");
  });

  it("takes ids as numbers or as hex text", () => {
    expect(gpuCardOf({ vendor: "10DE", device: "0x2484" })?.name).toBe("GeForce RTX 3070");
  });

  it("tells AMD cards with one device id apart by revision, or by name", () => {
    expect(gpuCardOf({ vendor: AMD, device: 0x73df, revision: 0xc1 })).toMatchObject({ name: "Radeon RX 6700 XT", shaders: 2560, rops: 64, released: "2021-03-18" });
    expect(gpuCardOf({ vendor: AMD, device: 0x73df, revision: 0xff })).toMatchObject({ name: "Radeon RX 6700", shaders: 2304 });
    expect(gpuCardOf({ vendor: AMD, device: 0x747e, name: "AMD Radeon RX 7800 XT" })).toMatchObject({ name: "Radeon RX 7800 XT", shaders: 3840, bandwidthGBs: 624 });
    expect(gpuCardOf({ vendor: AMD, device: 0x7550, revision: 0xc0 })).toMatchObject({ name: "Radeon RX 9070 XT", gameMhz: 2400, tdpW: 304 });
  });

  it("gives only what is sure when an id covers several cards and nothing settles which", () => {
    const either = gpuCardOf({ vendor: AMD, device: 0x7550 })!;
    expect(either).toMatchObject({ chip: "Navi 48", memoryType: "GDDR6", pcie: "5.0 x16" });
    expect(either.name).toContain("Radeon RX 9070 XT");
    expect(either.shaders).toBeUndefined();
  });

  it("splits a card sold with two kinds of memory by the kind it has", () => {
    const gt1030 = { vendor: NVIDIA, device: 0x1d01, name: "NVIDIA GeForce GT 1030" };
    expect(gpuCardOf(gt1030)).toMatchObject({ shaders: 384 });
    expect(gpuCardOf(gt1030)?.tdpW).toBeUndefined();
    expect(gpuCardOf({ ...gt1030, memoryType: "GDDR5" })).toMatchObject({ tdpW: 30, bandwidthGBs: 48 });
    expect(gpuCardOf({ ...gt1030, memoryType: "DDR4" })).toMatchObject({ tdpW: 20, bandwidthGBs: 16.8 });
  });

  it("leaves the units out for a name sold with two sorts of chip inside", () => {
    // Wikipedia's Radeon 600 page has the RX 640 with 8 or 10 compute units, and the Radeon 620 with 320 or 384 shaders.
    const rx640 = gpuCardOf({ vendor: AMD, device: 0x6987, revision: 0xc1, name: "Radeon RX 640" });
    expect(rx640).toMatchObject({ name: "Radeon RX 640", rops: 16, boostMhz: 1287 });
    expect(rx640?.shaders).toBeUndefined();
    const r620 = { vendor: AMD, device: 0xfff0, name: "AMD Radeon(TM) 620" };
    expect(gpuCardOf(r620)?.shaders).toBeUndefined();
    expect(gpuCardOf({ ...r620, memoryType: "GDDR5" })).toMatchObject({ shaders: 384, bandwidthGBs: 36 });
  });

  it("knows a laptop's card, full power or Max-Q, by the name Windows shows", () => {
    expect(gpuCardOf({ vendor: NVIDIA, device: 0x1c20, name: "NVIDIA GeForce GTX 1060" })).toMatchObject({ kind: "laptop", tdpW: 80 });
    expect(gpuCardOf({ vendor: NVIDIA, device: 0x1c20, name: "NVIDIA GeForce GTX 1060 with Max-Q Design" })).toMatchObject({ kind: "laptop", tdpW: [60, 70] });
    expect(gpuCardOf({ vendor: NVIDIA, device: 0x2820, name: "NVIDIA GeForce RTX 4070 Laptop GPU" })).toMatchObject({ chip: "AD106", shaders: 4608 });
  });

  it("knows Intel cards and the graphics inside processors", () => {
    expect(gpuCardOf({ vendor: INTEL, device: 0xe20b })).toMatchObject({ name: "Arc B580", chip: "BMG-G21", bandwidthGBs: 456 });
    expect(gpuCardOf({ vendor: INTEL, device: 0x3e98 })).toMatchObject({ name: "UHD Graphics 630", chip: "Coffee Lake", kind: "integrated" });
    expect(gpuCardOf({ vendor: AMD, device: 0x15bf, name: "AMD Radeon 780M Graphics" })).toMatchObject({ chip: "Phoenix", shaders: 768 });
  });

  it("finds a card by name when the id isn't listed, and says nothing about one it doesn't know", () => {
    expect(gpuCardOf({ vendor: NVIDIA, device: 0xfff0, name: "NVIDIA GeForce RTX 5080" })?.chip).toBe("GB203");
    expect(gpuCardOf({ vendor: NVIDIA, device: 0xfff0 })).toBeUndefined();
    expect(gpuCardOf({ vendor: NVIDIA, device: 0xfff0, name: "NVIDIA GeForce RTX 9999" })).toBeUndefined();
    expect(gpuChipOf("ZZ999")).toBeUndefined();
    expect(gpuChipOf("constructor")).toBeUndefined();
  });
});

describe("a processor by the name it gives itself", () => {
  it("knows the Core i7-9700", () => {
    expect(cpuOf({ name: "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz", family: 6, model: 158, stepping: 13 })).toEqual({
      maker: "intel", codeName: "Coffee Lake-S Refresh", socket: "LGA 1151", processNm: 14, process: "Intel 14 nm++", memory: "DDR4-2666", pcieGen: 3, pcieLanes: 16,
      baseMhz: 3000, boostMhz: 4700, tdpW: 65, released: "2019-Q2",
    });
  });

  it.each([
    ["13th Gen Intel(R) Core(TM) i9-13900K", { codeName: "Raptor Lake-S", tdpW: 125, maxTurboW: 253, boostMhz: 5800 }],
    ["Intel(R) Core(TM) Ultra 9 285K", { codeName: "Arrow Lake-S", socket: "LGA 1851" }],
    ["Intel(R) Pentium(R) Gold G5400 CPU @ 3.70GHz", { codeName: "Coffee Lake-S", tdpW: 54 }],
    ["Intel(R) Pentium(R) CPU G4560 @ 3.50GHz", { codeName: "Kaby Lake-S" }],
    ["Intel(R) Xeon(R) CPU E3-1270 v6 @ 3.80GHz", { codeName: "Kaby Lake-S" }],
    ["Intel(R) Xeon(R) E-2288G CPU @ 3.70GHz", { boostMhz: 5000 }],
    ["Intel(R) N100", { codeName: "Alder Lake-N", tdpW: 6 }],
    ["AMD Ryzen 7 5800X3D 8-Core Processor", { codeName: "Vermeer", socket: "AM4", released: "2022-04-20" }],
    ["AMD Ryzen 7 1700 Eight-Core Processor", { codeName: "Summit Ridge", transistorsM: 4800 }],
    ["AMD Ryzen 5 5600G with Radeon Graphics", { codeName: "Cezanne", dieMm2: 180 }],
    ["AMD Ryzen 7 7800X3D 8-Core Processor", { codeName: "Raphael", processNm: 5 }],
    ["AMD Ryzen Threadripper PRO 5995WX 64-Cores", { codeName: "Chagall", tdpW: 280 }],
    ["AMD Ryzen AI 9 HX 370 w/ Radeon 890M", { codeName: "Strix Point", tdpW: [15, 54] }],
    ["AMD Athlon Silver 3050U with Radeon Graphics", { codeName: "Dali" }],
  ])("knows %s", (name, facts) => {
    expect(cpuOf({ name })).toMatchObject(facts);
  });

  it("gives a processor built from several dies each die's size, not one sum", () => {
    const ryzen = cpuOf({ name: "AMD Ryzen 9 5950X 16-Core Processor" })!;
    expect(ryzen.dieMm2).toBeUndefined();
    expect(ryzen.dies).toEqual([{ part: "each core die", mm2: 81, transistorsM: 4150 }, { part: "I/O die", mm2: 125, transistorsM: 2090 }]);
  });

  it("still names the family of a processor the list doesn't have", () => {
    const odd = cpuOf({ name: "Intel(R) Core(TM) i7-9999 CPU", family: 6, model: 158, stepping: 13 })!;
    expect(odd).toMatchObject({ codeName: "Coffee Lake", processNm: 14 });
    expect(odd.tdpW).toBeUndefined();
    expect(cpuOf({ name: "Some other processor" })).toBeUndefined();
  });
});

describe("memory maker codes", () => {
  it("knows the makers in PC memory, and agrees with the names Rig already uses", () => {
    expect(jedecMaker("80AD")).toBe("SK hynix");
    expect(jedecMaker("0198")).toBe("Kingston");
    expect(jedecMaker("04CD0000")).toBe("G.Skill");
    expect(jedecMaker("FFFF")).toBeUndefined();
    for (const code of ["80CE", "80AD", "802C", "859B", "04CD", "029E", "0198", "04EF", "04CB"]) expect(jedecMaker(code), code).toBe(memoryMaker({ manufacturer: code }));
  });
});

describe("the data", () => {
  it("has no key twice, which JSON would hide by keeping the last", () => {
    for (const [name, text, records] of [["cards", textOf("gpuCards"), cards.cards], ["chips", textOf("gpuChips"), chips.chips], ["cpus", textOf("cpus"), cpus.cpus], ["makers", textOf("jedec"), jedec.makers]] as const) {
      const block = text.slice(text.indexOf(`"${name}":{`));
      const keys = [...block.matchAll(/^("(?:[^"\\]|\\.)*"):/gm)].map((m) => m[1]).slice(1);
      expect(new Set(keys).size, name).toBe(keys.length);
      expect(keys.length, name).toBe(Object.keys(records).length);
    }
  });

  it("names a source, a licence and a day for every file", () => {
    for (const file of [cards, chips, cpus, jedec]) {
      expect(file.licence).toBeTruthy();
      for (const s of file.source) expect(s).toMatchObject({ name: expect.any(String), url: expect.stringMatching(/^https:/), licence: expect.any(String), fetched: expect.stringMatching(/^20\d\d-\d\d-\d\d$/) });
    }
    expect(partSources().length).toBeGreaterThan(30);
    expect(JSON.stringify(partSources())).not.toMatch(/techpowerup|wikichip/i);
  });

  it("has a chip for every card, and says where every figure came from", () => {
    for (const s of specs) {
      expect(Object.hasOwn(chips.chips, s.chip as string), `${s.name}: ${s.chip}`).toBe(true);
      if (s.shaders || s.released) expect(cards.source[s.from as number], String(s.name)).toBeDefined();
    }
    for (const at of Object.values(cards.cards).flat()) expect(specs[at]).toBeDefined();
    for (const [code, c] of Object.entries(chips.chips)) for (const at of c.from) expect(chips.source[at], code).toBeDefined();
  });

  it("holds only sane figures", () => {
    const within = (what: string, v: unknown, low: number, high: number) => ends(v).forEach((n) => { expect(n, what).toBeGreaterThanOrEqual(low); expect(n, what).toBeLessThanOrEqual(high); });
    const day = (what: string, v: unknown) => {
      if (v === undefined || v === null) return;
      expect(v, what).toMatch(/^20\d\d(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?|-Q[1-4]|-H[12])?$/);
      within(what, Number(String(v).slice(0, 4)), 2010, 2027);
    };
    for (const [code, c] of Object.entries(chips.chips) as [string, Any][]) {
      within(`${code} die`, c.dieMm2, 20, 900);
      within(`${code} transistors`, c.transistorsM, 200, 250000);
      within(`${code} process`, c.processNm, 2, 40);
    }
    for (const s of specs) {
      const name = `${s.name} (${s.chip})`;
      day(name, s.released); day(name, s.announced);
      if (s.announced) expect(String(s.announced) < String(s.released), name).toBe(true);
      within(`${name} watts`, s.tdpW, 5, 600);
      within(`${name} base`, s.baseMhz, 200, 3200);
      within(`${name} boost`, s.boostMhz, 400, 3500);
      within(`${name} bus`, s.busBits, 32, 4096);
      within(`${name} pin rate`, s.memoryGbps, 0.8, 32);
      if (s.baseMhz && s.boostMhz) expect(Math.max(...ends(s.boostMhz)), name).toBeGreaterThanOrEqual(Math.max(...ends(s.baseMhz)));
      // GCN and everything after it has four texture units to every 64 shaders.
      const arch = (chips.chips as unknown as Record<string, Any>)[s.chip as string].architecture as string;
      if (/^(GCN|RDNA)/.test(arch) && s.tmus) expect(s.tmus, name).toBe((s.shaders as number) / 16);
    }
    for (const [name, row] of Object.entries(cpus.cpus) as unknown as [string, unknown[]][]) {
      const [group, base, boost, tdp, most, released] = row;
      expect(cpus.groups[group as number], name).toBeDefined();
      within(name, base, 600, 5000); within(name, boost, 2000, 6500); within(name, tdp, 4, 400); within(name, most, 25, 400);
      if (base && boost) expect(boost as number, name).toBeGreaterThan(base as number);
      day(name, released);
    }
    for (const g of cpus.groups as unknown as Any[]) {
      within(String(g.codeName), g.dieMm2, 20, 900);
      for (const d of (g.dies ?? []) as Any[]) within(String(g.codeName), d.mm2, 20, 900);
    }
  });
});
