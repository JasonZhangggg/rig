import { describe, expect, it } from "vitest";
import { buildPC, categoryState, cleanFacts, isTheirs, withManual, withNamedParts, withReadLimits, wantsM2Slot, type FactsReading, type ManualFacts, demoCatalog, fitOf, gainOf, hardwareFacts, makerOf, makersIn, matchesQuery, priceOf, realPrices, sameRetailPart, shopFor, suggestUpgrades, type Inventory, type Retail } from "../src";
import { fixtures, sampleBoardFacts } from "../src/demo";
import { cpuUnits } from "../src/demo/units/cpu";
import { i79700 } from "./fixtures/units/cpu";
import { rtx3070 } from "./fixtures/units/gpu";

const atlas = (): Inventory => structuredClone(fixtures.atlas.inv);
const pebble = (): Inventory => structuredClone(fixtures.pebble.inv);
const item = (id: string) => demoCatalog.find((i) => i.id === id)!;

describe("hardware facts", () => {
  it("reads the socket, memory type and free slots from what Windows reports", () => {
    const f = hardwareFacts(atlas());
    expect(f.cpu.socket).toBe("AM5");
    expect(f.memory).toMatchObject({ ddr: 5, slotsTotal: 4, used: 2, stickGb: 16, totalGb: 32 });
    expect(f.board.m2Slots).toBe(3);
    expect(f.draw.total).toBe(120 + 220 + 75);
  });

  it("counts a processor and a card by the limits Rig read, not by a guess for a name it doesn't list", () => {
    const inv = atlas();
    inv.cpu.name = "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz";
    inv.gpus = [{ name: "NVIDIA Card of the Future", vendor: "nvidia", integrated: false }];
    const f = hardwareFacts(inv), read = withReadLimits(f, [i79700, rtx3070]);
    expect(f.draw).toMatchObject({ cpu: 105, gpu: 200, gpuGuessed: true });
    expect(read.draw).toEqual({ cpu: 130, gpu: 220, rest: 75, total: 425 });
    expect(categoryState("psu", read).room).toBe("About 425 W at full load");
    // A board that lifts the limit writes thousands of watts, or says there's none: the maker's 65 W is the best word then.
    const open = (pl2: number | string) => withReadLimits(f, [{ ...i79700, facts: { ...i79700.facts, "cpu.pl2": pl2 } }]).draw.cpu;
    expect([open(4095), open("No limit (the setting is at its highest)")]).toEqual([65, 65]);
    // Nothing read, or a laptop: as before.
    expect(withReadLimits(f, undefined).draw).toEqual(f.draw);
    const thin = hardwareFacts(pebble());
    expect(withReadLimits(thin, cpuUnits("pebble"))).toBe(thin);
  });

  it("knows a thin laptop's memory is on the board", () => {
    const f = hardwareFacts(pebble());
    expect(f.laptop).toBe(true);
    expect(f.memory.soldered).toBe("reported");
    expect(f.cpu.short).toBe("Core Ultra 7 155H");
  });
});

describe("what fits", () => {
  const f = hardwareFacts(atlas());

  it("memory: the same kit fits the free slots, the wrong type doesn't", () => {
    expect(fitOf(item("m-vengeance-32"), f)).toMatchObject({ verdict: "fits", why: "Same kit as yours, into the 2 free slots." });
    expect(fitOf(item("m-vengeance-32"), f).also[0]).toMatch(/Four sticks of DDR5/);
    expect(fitOf(item("m-flare-32"), f).verdict).toBe("check");
    expect(fitOf(item("m-fury-ddr4"), f)).toMatchObject({ verdict: "no", why: "DDR4 doesn't fit Atlas's DDR5 board." });
    expect(fitOf(item("m-crucial-sodimm"), f).verdict).toBe("no");
    expect(gainOf(item("m-vengeance-32"), f)).toBe("64 GB in all, up from 32 GB");
  });

  it("processor: same socket fits when the BIOS is new enough", () => {
    expect(fitOf(item("c-9800x3d"), f)).toMatchObject({ verdict: "fits", why: "Same AM5 socket, and your BIOS from Mar 2026 already supports it." });
    expect(fitOf(item("c-14700k"), f)).toMatchObject({ verdict: "no", why: "Needs an LGA1700 board. Atlas has AM5." });
    const old = atlas();
    old.board.biosDate = "Jan 2024";
    expect(fitOf(item("c-9800x3d"), hardwareFacts(old)).verdict).toBe("check");
  });

  it("processor: an older Intel desktop rules out parts for other sockets", () => {
    const old = atlas();
    old.cpu = { ...old.cpu, name: "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz" };
    old.board = { ...old.board, manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)" };
    const o = hardwareFacts(old);
    expect(o.cpu.socket).toBe("LGA1151");
    expect(fitOf(item("c-9700x"), o)).toMatchObject({ verdict: "no", why: "Needs an AM5 board. Atlas has LGA1151." });
    expect(fitOf(item("c-14700k"), o)).toMatchObject({ verdict: "no", why: "Needs an LGA1700 board. Atlas has LGA1151." });
    expect(fitOf(item("k-lf3-360"), o)).toMatchObject({ verdict: "no", why: "Doesn't mount on LGA1151." });
  });

  it("processor: the board's chipset names the socket when the processor's name doesn't", () => {
    const xeon = atlas();
    xeon.cpu = { ...xeon.cpu, name: "Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz" };
    xeon.board = { ...xeon.board, product: "X99-A II" };
    expect(hardwareFacts(xeon).cpu.socket).toBe("LGA2011-3");
    for (const [product, socket] of [["ROG STRIX B550-F GAMING", "AM4"], ["TUF GAMING B550M-PLUS", "AM4"], ["X570S AORUS MASTER", "AM4"], ["PRIME Z390-A", "LGA1151"], ["B660M DS3H DDR4", "LGA1700"], ["0K3CM7", undefined]] as const) {
      const pc = atlas();
      pc.cpu = { ...pc.cpu, name: "Some Processor" };
      pc.board = { ...pc.board, product };
      expect(hardwareFacts(pc).cpu.socket).toBe(socket);
    }
  });

  it("cooler: says the mount is unchecked when Rig can't tell the socket", () => {
    const pc = atlas();
    pc.cpu = { ...pc.cpu, name: "Some Processor" };
    pc.board = { ...pc.board, product: "0K3CM7" };
    const u = hardwareFacts(pc);
    expect(u.cpu.socket).toBeUndefined();
    const why = fitOf(item("k-lf3-360"), u).why;
    expect(why).toMatch(/^Rig couldn't tell which socket Atlas's processor has, so check it is AM5, AM4, LGA1700 or LGA1851\./);
    expect(why).not.toMatch(/Mounts on/);
  });

  it("graphics card: checked against the power supply once Rig knows it", () => {
    const card = item("g-5080");
    expect(fitOf(card, f).verdict).toBe("check");
    expect(fitOf(card, f).why).toMatch(/Needs about 555 W/);
    expect(fitOf(card, f, 850).verdict).toBe("fits");
    expect(fitOf(card, f, 650).verdict).toBe("check");
    expect(fitOf(card, f, 500).verdict).toBe("no");
  });

  it("graphics card: counts a card from older series at its own draw", () => {
    const old = atlas();
    old.gpus = old.gpus.map((g) => (g.integrated ? g : { ...g, name: "NVIDIA GeForce RTX 3090 Ti" }));
    const o = hardwareFacts(old);
    expect(o.draw.gpu).toBe(450);
    expect(o.draw.gpuGuessed).toBeUndefined();
  });

  it("graphics card: says to check the power supply when Rig doesn't know the card's draw", () => {
    const odd = atlas();
    odd.gpus = odd.gpus.map((g) => (g.integrated ? g : { ...g, name: "Matrox G200eW3" }));
    const o = hardwareFacts(odd);
    expect(o.draw.gpuGuessed).toBe(true);
    expect(fitOf(item("p-rm850x"), o)).toMatchObject({ verdict: "check" });
    expect(fitOf(item("p-rm850x"), o).why).toMatch(/Rig doesn't know how much your .* draws, so it counted 200 W/);
    expect(fitOf(item("p-rm850x"), f).verdict).toBe("fits");
  });

  it("processor: counts an unlocked Intel chip at its turbo power and checks the BIOS", () => {
    const intel = atlas();
    intel.cpu = { ...intel.cpu, name: "Intel(R) Core(TM) i7-13700K" };
    intel.board = { ...intel.board, product: "PRO Z690-A WIFI (MS-7D25)", biosDate: "Mar 2022" };
    const i = hardwareFacts(intel);
    expect(i.cpu.socket).toBe("LGA1700");
    expect(i.draw.cpu).toBe(253);
    expect(fitOf(item("c-14700k"), i)).toMatchObject({ verdict: "check", why: "Same LGA1700 socket, but it may need a BIOS update first." });
  });

  it("storage: a free M.2 slot fits, a laptop swaps", () => {
    expect(fitOf(item("s-990pro-2"), f)).toMatchObject({ verdict: "fits", why: "Goes in one of the 2 free M.2 slots." });
    const p = hardwareFacts(pebble());
    expect(fitOf(item("s-990pro-2"), p).verdict).toBe("check");
    expect(fitOf(item("s-870evo-2"), p).verdict).toBe("no");
  });

  it("a laptop closes what can't change", () => {
    const p = hardwareFacts(pebble());
    expect(categoryState("memory", p).open).toBe(false);
    expect(categoryState("gpu", p).open).toBe(false);
    expect(categoryState("storage", p)).toMatchObject({ open: true, room: "One M.2 slot, so a swap" });
  });
});

describe("what fits, with the board's manual", () => {
  const manual = (r: FactsReading): ManualFacts => ({ manualId: "m1", ...r });
  /** A board Rig has no spec sheet for, with two 48 GB sticks of one kit. */
  const unknownBoard = () => {
    const inv = atlas();
    inv.board.product = "B650 AORUS ELITE AX";
    inv.memory.totalMb = 98304;
    inv.memory.modules = inv.memory.modules.map((m) => ({ ...m, capacityMb: 49152, partNumber: "F5-6400J3239F48GX2" }));
    return inv;
  };
  const sameKit = { ...item("m-trident-96"), is: { ...item("m-trident-96").is, partNumber: "F5-6400J3239F48GX2" } };
  const drive = item("s-990pro-2");
  /** Atlas (Rig's record: three M.2 slots, one SATA drive) with this many NVMe drives. */
  const withNvme = (n: number, r: FactsReading) => {
    const base = hardwareFacts(atlas());
    return withManual({ ...base, storage: { ...base.storage, nvme: n } }, manual(r));
  };
  const threeSlots = (m2_2: string[], m2_3: string[] = []): FactsReading => ({
    m2Slots: { value: [{ name: "M2_1" }, { name: "M2_2", shares: m2_2 }, { name: "M2_3", shares: m2_3 }], page: 8 },
  });

  it("a manual's max memory settles a memory check", () => {
    expect(fitOf(sameKit, hardwareFacts(unknownBoard()))).toMatchObject({ verdict: "check", why: "Goes into the 2 free slots for 192 GB in all. Check your board's manual for the most memory it takes." });
    const fits = fitOf(sameKit, hardwareFacts(unknownBoard(), manual({ maxMemoryGb: { value: 192, page: 3 } })));
    expect(fits).toMatchObject({ verdict: "fits", why: "Same kit as yours, into the 2 free slots.", manual: [{ text: "Your manual says up to 192 GB.", page: 3 }] });
    const over = fitOf(sameKit, hardwareFacts(unknownBoard(), manual({ maxMemoryGb: { value: 128, page: 3 } })));
    expect(over).toMatchObject({ verdict: "no", why: "192 GB is more than the board takes.", manual: [{ text: "Your manual says up to 128 GB.", page: 3 }] });
  });

  it("a manual's max memory rules out a kit that would replace yours", () => {
    const full = unknownBoard();
    full.memory.modules = [...full.memory.modules, ...full.memory.modules];
    full.memory.totalMb *= 2;
    const over = fitOf(sameKit, hardwareFacts(full, manual({ maxMemoryGb: { value: 64, page: 3 } })));
    expect(over).toMatchObject({ verdict: "no", why: "96 GB is more than the board takes.", manual: [{ text: "Your manual says up to 64 GB.", page: 3 }] });
  });

  it("a manual's slot order counts the slots Windows didn't report, and the count names its page", () => {
    const inv = unknownBoard();
    delete inv.memory.slotsTotal;
    expect(fitOf(sameKit, hardwareFacts(inv)).why).toBe("Check how many memory slots Atlas has.");
    const f = hardwareFacts(inv, manual({ maxMemoryGb: { value: 192, page: 3 }, memoryOrder: { value: ["A2", "B2", "A1", "B1"], page: 7 } }));
    expect(f.memory).toMatchObject({ slotsTotal: 4, slotsPage: 7 });
    expect(fitOf(sameKit, f)).toMatchObject({
      verdict: "fits", why: "Same kit as yours, into the 2 free slots.",
      manual: [{ text: "Your manual shows 4 memory slots.", page: 7 }, { text: "Your manual says up to 192 GB.", page: 3 }],
    });
    // A count Windows reported needs no page; an order shorter than the sticks in use counts nothing.
    const reported = hardwareFacts(unknownBoard(), manual({ memoryOrder: { value: ["A2", "B2"], page: 7 } })).memory;
    expect(reported.slotsTotal).toBe(4);
    expect(reported.slotsPage).toBeUndefined();
    expect(hardwareFacts(inv, manual({ memoryOrder: { value: ["A2"], page: 7 } })).memory.slotsTotal).toBeUndefined();
  });

  it("a shared M.2 lane warns about SATA", () => {
    const sata = manual({ m2Slots: { value: [{ name: "M2_1", from: "cpu" }, { name: "M2_2", from: "chipset", shares: ["SATA3", "SATA4"] }], page: 8 } });
    expect(fitOf(drive, hardwareFacts(atlas(), sata))).toMatchObject({
      verdict: "check",
      why: "Goes in a free M.2 slot, but a drive in M2_2 turns off SATA3 and SATA4. Check Atlas's SATA drive isn't on one of them.",
      manual: [{ text: "Your manual shows 2 M.2 slots.", page: 8 }],
    });
    // With no SATA drive there's nothing to turn off.
    const nvmeOnly = atlas();
    nvmeOnly.disks = nvmeOnly.disks.filter((d) => d.media === "nvme");
    expect(fitOf(drive, hardwareFacts(nvmeOnly, sata)).verdict).toBe("fits");
  });

  it("names no slot Rig can't see is free, and lists every slot that turns off SATA", () => {
    // One drive in three slots: whichever slot it's in, one that turns nothing off is still free.
    const one = fitOf(drive, withNvme(1, threeSlots(["SATA3", "SATA4"])));
    expect(one).toMatchObject({ verdict: "fits", why: "Goes in a free M.2 slot other than M2_2.", also: ["A drive in M2_2 turns off SATA3 and SATA4."] });
    // Two drives may sit in M2_1 and M2_3, leaving only M2_2.
    expect(fitOf(drive, withNvme(2, threeSlots(["SATA3", "SATA4"])))).toMatchObject({
      verdict: "check", why: "Goes in a free M.2 slot, but a drive in M2_2 turns off SATA3 and SATA4. Check Atlas's SATA drive isn't on one of them.",
    });
    expect(fitOf(drive, withNvme(1, threeSlots(["SATA3"], ["SATA5", "SATA6"])))).toMatchObject({
      verdict: "check", why: "Goes in a free M.2 slot, but a drive in M2_2 turns off SATA3, and a drive in M2_3 turns off SATA5 and SATA6. Check Atlas's SATA drive isn't on one of them.",
    });
    for (const n of [1, 2]) for (const r of [threeSlots(["SATA3"]), threeSlots(["SATA3"], ["SATA5"]), threeSlots(["PCI_E2"])]) {
      expect(fitOf(drive, withNvme(n, r)).why).not.toMatch(/^Goes in M2_/);
    }
  });

  it("a slot that shares a PCIe slot still fits, and says so", () => {
    const fit = fitOf(drive, withNvme(2, threeSlots(["PCI_E2"])));
    expect(fit).toMatchObject({ verdict: "fits", why: "Goes in the free M.2 slot." });
    expect(fit.also).toEqual(["M2_2 shares lanes with PCI_E2, so using it slows them."]);
  });

  it("a manual's M.2 list never makes room on a full board", () => {
    // Rig's record says two M.2 slots and Windows sees two NVMe drives; the reader repeats a slot and lists the Wi-Fi slot.
    const reading = cleanFacts({ m2Slots: [[["M2_1", "cpu", []], ["M2_1", "cpu", []], ["M2_WIFI", "", []]], 8] }, [8]);
    const base = hardwareFacts(atlas());
    const full = { ...base, board: { ...base.board, m2Slots: 2 }, storage: { ...base.storage, nvme: 2 } };
    const f = withManual(full, manual(reading!));
    expect(f.board.m2Slots).toBe(2);
    expect(fitOf(drive, f)).toMatchObject({ verdict: "check", why: "Every M.2 slot is in use, so this would replace a drive." });
    expect(fitOf(drive, f).manual).toBeUndefined();
    // Four slots in the manual don't make room on a board Rig knows has three.
    const four = { m2Slots: { value: ["M2_1", "M2_2", "M2_3", "M2_4"].map((name) => ({ name })), page: 8 } };
    expect(withNvme(3, four).board.m2Slots).toBe(3);
    expect(fitOf(drive, withNvme(3, four))).toMatchObject({ verdict: "check", why: "Every M.2 slot is in use, so this would replace a drive." });
    expect(fitOf(drive, withNvme(3, four)).manual).toBeUndefined();
    // Nor does a list with fewer slots than the drives Windows sees speak for the board.
    expect(withNvme(3, { m2Slots: { value: [{ name: "M2_1" }], page: 8 } }).board.m2Slots).toBe(3);
  });

  // His board: the manual lists one M.2 slot, Windows sees two NVMe drives, and Rig has no record of the board. It said to look for a free slot.
  it("counts no slot as free when there are more NVMe drives than the manual's slots, and puts a SATA drive first", () => {
    const inv = { ...unknownBoard(), disks: [
      { model: "ZP960GM30001", sizeGb: 960, media: "nvme" as const, number: 0 },
      { model: "INTEL MEMPEK1J032GA", sizeGb: 27, media: "nvme" as const, number: 2 },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd" as const, number: 1 },
    ] };
    const f = hardwareFacts(inv, manual({ m2Slots: { value: [{ name: "M2_1" }], page: 28 } }));
    expect(fitOf(drive, f)).toMatchObject({ verdict: "check", why: "Every M.2 slot is in use, so this would replace a drive." });
    expect(categoryState("storage", f).room).toBe("Every M.2 slot in use");
    expect(wantsM2Slot(drive, f)).toBe(true);
    expect(wantsM2Slot(item("s-870evo-2"), f)).toBe(false);
    // With no manual read, a free slot isn't known either.
    expect(wantsM2Slot(drive, hardwareFacts(inv))).toBe(true);
    expect(wantsM2Slot(drive, hardwareFacts(atlas()))).toBe(false);
  });

  it("no manual keeps Check first", () => {
    const f = hardwareFacts(unknownBoard());
    expect(fitOf(drive, f)).toMatchObject({ verdict: "check", why: "Check your board's manual for a free M.2 slot." });
    expect(fitOf(drive, f).manual).toBeUndefined();
    expect(fitOf(item("f-p14-5"), f).why).toBe("Check your case for free 140 mm mounts and your board for fan headers.");
  });

  it("the demo board's manual settles the M.2 count and names the fan headers, each with its page", () => {
    const f = hardwareFacts(unknownBoard(), { manualId: "m1", ...sampleBoardFacts });
    expect(fitOf(drive, f)).toMatchObject({ verdict: "fits", why: "Goes in one of the 2 free M.2 slots.", manual: [{ text: "Your manual shows 3 M.2 slots.", page: 8 }] });
    expect(fitOf(item("f-p14-5"), f)).toMatchObject({ verdict: "check", why: "Check your case for free 140 mm mounts.", manual: [{ text: "Your board has 3 case fan headers, at 1 A each.", page: 10 }] });
    expect(fitOf(item("c-9800x3d"), hardwareFacts(atlas(), { manualId: "m1", ...sampleBoardFacts })).manual).toBeUndefined();
    const old = atlas();
    old.board.biosDate = "Jan 2024";
    expect(fitOf(item("c-9800x3d"), hardwareFacts(old, { manualId: "m1", ...sampleBoardFacts }))).toMatchObject({ verdict: "check", manual: [{ text: "Your board can update its BIOS from a USB stick with no processor fitted (BIOS Flashback).", page: 3 }] });
  });
});

describe("demo prices", () => {
  it("are marked demo, steady between loads and lowest first", () => {
    const s = shopFor(atlas());
    expect(s.demo).toBe(true);
    expect(shopFor(atlas()).items[0].offers).toEqual(s.items[0].offers);
    for (const i of s.items) {
      expect(i.history).toHaveLength(12);
      expect(i.offers[0].price).toBe(i.history[11]);
      expect(i.offers.map((o) => o.price)).toEqual([...i.offers.map((o) => o.price)].sort((a, b) => a - b));
    }
  });
});

describe("what a part adds", () => {
  it("says a same-size laptop drive changes nothing", () => {
    expect(gainOf(item("s-t500-1"), hardwareFacts(pebble()))).toBe("1 TB, same as now");
    expect(gainOf(item("s-990pro-2"), hardwareFacts(pebble()))).toBe("2 TB in all, up from 1 TB");
  });
});

describe("search", () => {
  const find = (q: string) => demoCatalog.filter((i) => matchesQuery(i, q)).map((i) => i.id);

  it("matches every word against the name, maker, kind and specs", () => {
    expect(find("corsair 64")).toEqual(["m-vengeance-64"]);
    expect(find("ddr4")).toEqual(["m-fury-ddr4"]);
    expect(find("memory")).toEqual(expect.arrayContaining(demoCatalog.filter((i) => i.category === "memory").map((i) => i.id)));
    expect(find("cmk32gx5m2b6000c30")).toEqual(["m-vengeance-32"]);
  });

  it("ignores spacing the way people type sizes", () => {
    expect(find("2x48gb")).toEqual(["m-trident-96"]);
    expect(find("9800x3d")).toEqual(["c-9800x3d"]);
    expect(find("rtx 5070")).toHaveLength(2);
  });

  it("finds nothing for a part Rig doesn't list, and everything for an empty search", () => {
    expect(find("optane")).toEqual([]);
    expect(find("  ")).toHaveLength(demoCatalog.length);
  });

  it("names makers from the product name, with the brands that don't split on a space", () => {
    expect(makerOf("be quiet! Pure Power 12 M 750 W")).toBe("be quiet!");
    expect(makerOf("WD_Black SN850X 2 TB")).toBe("WD");
    expect(makerOf("G.Skill Flare X5")).toBe("G.Skill");
    const mem = makersIn(demoCatalog.filter((i) => i.category === "memory"));
    expect(mem[0]).toEqual({ maker: "Corsair", count: 2 });
    expect(mem.map((m) => m.maker)).toEqual(["Corsair", "G.Skill", "Crucial", "Kingston"]);
  });

  it("the demo catalog carries no photos", () => {
    expect(demoCatalog.every((i) => i.image === undefined)).toBe(true);
  });
});

describe("matching a shop's listing to a part", () => {
  it("needs the same model, size and memory type", () => {
    expect(sameRetailPart(item("m-vengeance-32"), "CORSAIR - VENGEANCE 32GB (2PK x 16GB) 6000MHz DDR5 C30 DIMM", "CORSAIR")).toBe(true);
    expect(sameRetailPart(item("m-vengeance-32"), "CORSAIR - VENGEANCE 64GB (2PK x 32GB) 6000MHz DDR5 C30 DIMM", "CORSAIR")).toBe(false);
    expect(sameRetailPart(item("m-vengeance-32"), "CORSAIR - VENGEANCE LPX 32GB (2PK x 16GB) 3200MHz DDR4 DIMM", "CORSAIR")).toBe(false);
    expect(sameRetailPart(item("s-990pro-2"), "Samsung - 990 PRO 2TB Internal SSD PCIe Gen 4x4 NVMe", "Samsung")).toBe(true);
    expect(sameRetailPart(item("s-990pro-2"), "Samsung - 990 EVO Plus 2TB Internal SSD", "Samsung")).toBe(false);
  });

  it("never takes a variant for the plain model, or another maker's part", () => {
    expect(sameRetailPart(item("g-5070"), "NVIDIA - GeForce RTX 5070 Ti 16GB GDDR7 Graphics Card", "NVIDIA")).toBe(false);
    expect(sameRetailPart(item("g-5070ti"), "NVIDIA - GeForce RTX 5070 Ti 16GB GDDR7 Graphics Card", "NVIDIA")).toBe(true);
    expect(sameRetailPart(item("p-rm850x"), "Corsair - RM850x 850W ATX Power Supply", "CORSAIR")).toBe(true);
    expect(sameRetailPart(item("p-rm850x"), "Thermaltake - RM850x clone 850W", "Thermaltake")).toBe(false);
  });

  it("uses the real price where there is one and stays demo while any price is made up", () => {
    const retail: Retail = { shop: "Best Buy", price: 107.99, inStock: true, url: "https://www.bestbuy.com/site/1.p", checkedAt: "2026-11-19T12:00:00Z" };
    const shop = shopFor(atlas(), { from: "Best Buy", hits: new Map([["m-vengeance-32", retail]]) });
    expect(shop.retailFrom).toBe("Best Buy");
    expect(shop.demo).toBe(true);
    const kit = shop.items.find((i) => i.id === "m-vengeance-32")!;
    expect(priceOf(kit)).toBe(107.99);
    expect(priceOf(shop.items.find((i) => i.id === "m-flare-32")!)).toBe(item("m-flare-32").offers[0].price);
    const all = shopFor(atlas(), { from: "Best Buy", hits: new Map(demoCatalog.map((i) => [i.id, retail])) });
    expect(all.demo).toBe(false);
  });
});

describe("a laptop's own parts", () => {
  type Module = Inventory["memory"]["modules"][number];
  const laptop = (modules: Module[], slotsTotal?: number): Inventory => {
    const inv = pebble();
    inv.memory = { totalMb: modules.reduce((n, m) => n + m.capacityMb, 0), slotsTotal, modules };
    return inv;
  };
  // LPDDR5 (SMBIOS type 35) that Windows lists as eight 2 GB modules, one a channel, and calls SO-DIMMs.
  const lpddr = (slotsTotal?: number) => laptop(Array.from({ length: 8 }, (_, i) => ({ capacityMb: 2048, speedMhz: 7467, slot: `Channel${"ABCDEFGH"[i]}`, formFactor: 12, smbiosType: 35 })), slotsTotal);
  const memoryItems = demoCatalog.filter((i) => i.category === "memory");

  it("shows soldered LPDDR memory as one figure, wherever Windows counts several modules", () => {
    for (const inv of [lpddr(), lpddr(16)]) {
      const f = hardwareFacts(inv);
      expect(categoryState("memory", f)).toMatchObject({ open: false, have: "16 GB, built into the board" });
      const ram = buildPC(inv, null, null).parts?.ram;
      expect(ram?.name).toBe("16 GB");
      expect(ram?.soldered).toBe(true);
      expect(ram?.specs.map(([k]) => k)).not.toContain("Slots used");
    }
  });

  it("offers no memory sticks for soldered memory", () => {
    for (const inv of [lpddr(), lpddr(16)]) {
      const f = hardwareFacts(inv);
      for (const i of memoryItems) expect(fitOf(i, f)).toMatchObject({ verdict: "no", why: "Pebble's memory is built into the board, like most thin laptops." });
      expect(suggestUpgrades(inv).filter((u) => u.part === "Memory" && u.fit !== "no")).toEqual([]);
    }
  });

  it("knows chips on the board from their form, even when Windows doesn't name the memory type", () => {
    const inv = laptop([0, 1].map(() => ({ capacityMb: 8192, speedMhz: 6400, formFactor: 21 })));
    expect(categoryState("memory", hardwareFacts(inv)).have).toBe("16 GB, built into the board");
  });

  it("treats a laptop's one reported SO-DIMM stick as a stick", () => {
    const inv = laptop([{ capacityMb: 16384, speedMhz: 5600, formFactor: 12, smbiosType: 34 }]);
    const f = hardwareFacts(inv);
    expect(categoryState("memory", f)).toMatchObject({ open: true, have: "1 × 16 GB DDR5 at 5600 MT/s" });
    expect(fitOf(item("m-crucial-sodimm"), f).verdict).not.toBe("no");
    expect(buildPC(inv, null, null).parts?.ram?.soldered).toBeUndefined();
  });

  it("still takes one module and no slot count as likely soldered when Windows doesn't say its form or type", () => {
    const inv = laptop([{ capacityMb: 16384, speedMhz: 7467 }]);
    const f = hardwareFacts(inv);
    expect(f.memory.soldered).toBe("likely");
    // The Upgrade tab and Upgrades say the same, with the same doubt: no sticks offered, its manual to be sure.
    const idea = suggestUpgrades(inv).find((u) => u.part === "Memory")!;
    expect(idea).toMatchObject({ fit: "check", title: "Memory is most likely built into the board", detail: "Most thin laptops take no memory sticks. Its manual says for sure." });
    expect(categoryState("memory", f)).toMatchObject({ open: false, have: "16 GB, most likely built into the board" });
    for (const i of memoryItems) expect(fitOf(i, f)).toMatchObject({ verdict: "no", why: "Pebble's memory is most likely built into the board, like most thin laptops." });
  });

  it("says a gaming laptop's graphics chip is soldered, not built into its processor", () => {
    const inv = pebble();
    inv.cpu.name = "Intel Core i7-14650HX";
    inv.gpus = [
      { name: "Intel UHD Graphics", vendor: "intel", integrated: true },
      { name: "NVIDIA GeForce RTX 4060 Laptop GPU", vendor: "nvidia", vramMb: 8188, integrated: false },
    ];
    const f = hardwareFacts(inv);
    expect(categoryState("gpu", f)).toMatchObject({ open: false, have: "RTX 4060 Laptop GPU, soldered" });
    for (const i of demoCatalog.filter((x) => x.category === "gpu")) {
      expect(fitOf(i, f)).toMatchObject({ verdict: "no", why: "Pebble's RTX 4060 Laptop GPU is soldered to the board." });
    }
  });

  it("says a thin laptop's graphics are built into its processor", () => {
    const f = hardwareFacts(pebble());
    expect(categoryState("gpu", f)).toMatchObject({ open: false, have: "Built into the processor" });
    expect(fitOf(item("g-5070"), f).why).toBe("Pebble's graphics are built into its processor.");
  });
});

describe("storage room, said the same way everywhere", () => {
  /** A PC with an NVMe drive whose model is a serial, a Crucial SATA SSD, and a board Rig has no record of. */
  const twoDrives = (): Inventory => ({
    ...atlas(),
    board: { manufacturer: "Micro-Star International Co., Ltd.", product: "MS-7B23", biosVersion: "2.D0" },
    disks: [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0, pciVendor: "1bb1" },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1 },
    ],
  });

  it("names every drive inside, not just the first Windows lists", () => {
    const f = hardwareFacts(twoDrives());
    expect(f.storage.drive).toBe("Seagate NVMe SSD 960 GB and Crucial MX500 500 GB");
    expect(categoryState("storage", f).have).toBe("Seagate NVMe SSD 960 GB and Crucial MX500 500 GB");
  });

  it("suggests a SATA SSD, not another NVMe drive that may not fit, when Rig doesn't know of a free M.2 slot", () => {
    const s = suggestUpgrades(twoDrives()).find((u) => u.part === "Storage")!;
    expect(s).toMatchObject({ fit: "check", title: "Add a 2.5-inch SATA SSD" });
    expect(s.detail).toBe("This PC already has a SATA drive, so its board has SATA ports. It needs a free 2.5-inch bay, a SATA cable and a power cable from the power supply.");
  });

  it("leaves USB drives out of the drive counts and the total", () => {
    const inv = { ...twoDrives(), disks: [...twoDrives().disks, { model: "SanDisk Extreme 55AE", sizeGb: 2000, media: "ssd" as const, number: 2, external: true }] };
    expect(hardwareFacts(inv).storage).toMatchObject({ nvme: 1, sata: 1, totalTb: 1.46 });
  });

  it("says an M.2 drive takes the place of one when every M.2 slot is full", () => {
    const base = hardwareFacts(atlas());
    const full = { ...base, storage: { ...base.storage, nvme: base.board.m2Slots! } };
    expect(gainOf(item("s-990pro-2"), full)).toBe("2 TB, in place of one of your drives");
    expect(gainOf(item("s-990pro-2"), base)).toMatch(/TB in all, up from/);
  });

  it("calls another NVMe drive a fit only with a free M.2 slot Rig knows of", () => {
    const inv = atlas();
    expect(hardwareFacts(inv).board.m2Slots).toBeGreaterThan(hardwareFacts(inv).storage.nvme);
    expect(suggestUpgrades(inv).find((u) => u.part === "Storage")).toMatchObject({ fit: "fits", title: "Add another NVMe SSD" });
    const nvmeOnly = { ...twoDrives(), disks: [twoDrives().disks[0]] };
    expect(suggestUpgrades(nvmeOnly).find((u) => u.part === "Storage")).toMatchObject({ fit: "check", title: "Add another NVMe SSD", detail: "Check your board's manual for a free M.2 slot. Rig can look it up for you." });
  });
});

describe("the cooler and power supply the person named", () => {
  // Windows can't see either, so what the person typed in Your parts is what Upgrades goes by.
  const named = (edits: Record<string, { name: string }>) => {
    const pc = buildPC(fixtures.atlas.inv, null, fixtures.atlas.facts, { edits });
    return withNamedParts(hardwareFacts(atlas()), pc, demoCatalog);
  };

  it("says which cooler the PC has and marks that cooler in the list as theirs", () => {
    const f = named({ cooler: { name: "Arctic Liquid Freezer III 360" } });
    expect(categoryState("cooler", f).have).toBe("Arctic Liquid Freezer III 360");
    expect(isTheirs(item("k-lf3-360"), f)).toBe(true);
    expect(isTheirs(item("k-nhd15g2"), f)).toBe(false);
    // A model Rig doesn't list still names the cooler; nothing in the list is marked.
    const other = named({ cooler: { name: "be quiet! Dark Rock Pro 5" } });
    expect(categoryState("cooler", other).have).toBe("be quiet! Dark Rock Pro 5");
    expect(demoCatalog.some((i) => isTheirs(i, other))).toBe(false);
  });

  it("takes a named power supply's wattage from the catalog, and checks a graphics card against it", () => {
    const f = named({ psu: { name: "Corsair RM850x" } });
    expect(categoryState("psu", f).have).toBe("Corsair RM850x, 850 W");
    expect(isTheirs(item("p-rm850x"), f)).toBe(true);
    expect(isTheirs(item("p-rm1000x"), f)).toBe(false);
    expect(fitOf(item("g-5080"), f).why).toMatch(/Your 850 W supply covers/);
    // The wattage the person typed from the label wins.
    expect(categoryState("psu", f, 750).have).toBe("Corsair RM850x, 750 W");
    // Not named: as before.
    expect(categoryState("psu", named({})).have).toBe("Windows can't see it");
    expect(categoryState("cooler", named({})).have).toBe("Windows can't see it");
  });
});

describe("prices on a real PC", () => {
  it("shows no made-up price: only what a shop said, and nothing where none did", () => {
    const shop = shopFor(atlas());
    expect(shop.items.some((i) => i.offers.length && priceOf(i) !== null)).toBe(true);
    const real = realPrices(shop);
    expect(real.demo).toBe(false);
    expect(real.items.filter((i) => !i.retail).every((i) => priceOf(i) === null && !i.offers.length && !i.history?.length)).toBe(true);
  });
});
