import { describe, expect, it } from "vitest";
import { boardUsage, buildPC, resolveBuild, withDriveSlots, type BoardFacts, type Inventory } from "../src";
import atlas from "../src/demo/fixtures/atlas.inventory.json";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const facts = (more: Partial<BoardFacts> = {}): BoardFacts => ({
  memory: [{ slot: "DIMM_A2", gb: 16, mts: 6000, maker: "Corsair" }, { slot: "DIMM_B2", gb: 16, mts: 6000, maker: "Corsair" }],
  memorySlots: 4,
  drives: [{ model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 2000 }],
  gpu: "NVIDIA GeForce RTX 4070 SUPER",
  fans: [{ id: "f1", name: "Fan #1" }, { id: "f2", name: "Fan #2" }, { id: "f3", name: "Fan #3" }],
  ...more,
});
const group = (gs: ReturnType<typeof boardUsage>, key: string) => gs.find((g) => g.key === key)!;
const states = (gs: ReturnType<typeof boardUsage>, key: string) => Object.fromEntries(group(gs, key).slots.map((s) => [s.name, s.state]));

describe("the motherboard's slot usage", () => {
  it("puts each memory stick in the slot Windows names", () => {
    const g = group(boardUsage(tomahawk, facts()), "memory");
    expect(states([g], "memory")).toEqual({ A1: "free", A2: "used", B1: "free", B2: "used" });
    expect(g.used).toBe(2);
    expect(g.total).toBe(4);
    expect(g.slots.find((s) => s.name === "A2")?.what).toBe("16 GB Corsair, 6000 MT/s");
    expect(g.note).toBe("2 sticks, 32 GB in all.");
  });

  it("says so when Windows doesn't name the memory slots", () => {
    const g = group(boardUsage(tomahawk, facts({ memory: [{ gb: 16 }, { gb: 16, slot: "Controller0-ChannelA" }] })), "memory");
    expect(states([g], "memory")).toEqual({ A1: "free", A2: "used", B1: "free", B2: "used" });
    expect(g.note).toMatch(/didn't say which slots/);
  });

  it("reads the slots of boards that count each channel's slots from 0 (MSI's ChannelA-DIMM0 is DIMMA1)", () => {
    const four = ["ChannelA-DIMM0", "ChannelA-DIMM1", "ChannelB-DIMM0", "ChannelB-DIMM1"].map((slot) => ({ slot, gb: 8, mts: 2400, maker: "Crucial" }));
    const g = group(boardUsage(tomahawk, facts({ memory: four })), "memory");
    expect(states([g], "memory")).toEqual({ A1: "used", A2: "used", B1: "used", B2: "used" });
    expect(g.note).toBe("4 sticks, 32 GB in all.");
    const two = group(boardUsage(tomahawk, facts({ memory: [{ slot: "Controller0-ChannelA-DIMM0", gb: 16 }, { slot: "Controller0-ChannelB-DIMM0", gb: 16 }] })), "memory");
    expect(states([two], "memory")).toEqual({ A1: "used", A2: "free", B1: "used", B2: "free" });
    expect(two.note).not.toMatch(/didn't say/);
  });

  it("puts a stick Windows counts as its channel's first in a mini-ITX board's one slot for that channel", () => {
    const itx = resolveBuild({ board: { manufacturer: "ASUS", product: "ROG STRIX B650E-I GAMING WIFI" } }).board;
    const g = group(boardUsage(itx, facts({ memory: [{ slot: "ChannelA-DIMM0", gb: 16 }, { slot: "ChannelB-DIMM0", gb: 16 }] })), "memory");
    expect(g.slots.map((s) => s.state)).toEqual(["used", "used"]);
    expect(g.note).not.toMatch(/didn't say/);
  });

  it("fills unnamed sticks in the manual's slot order, and names its page", () => {
    const g = group(boardUsage(tomahawk, facts({ memory: [{ gb: 16 }, { gb: 16 }] }), {}, { value: ["A1", "B1", "A2", "B2"], page: 7 }), "memory");
    expect(states([g], "memory")).toEqual({ A1: "used", A2: "free", B1: "used", B2: "free" });
    expect(g.note).toBe("Windows didn't say which slots, so these are the ones your manual fills first (page 7).");
  });

  it("puts the graphics card in the top slot and leaves the others unknown", () => {
    const gs = boardUsage(tomahawk, facts());
    expect(states(gs, "pcie")).toEqual({ PCI_E1: "used", PCI_E2: "unknown", PCI_E3: "unknown" });
    expect(group(gs, "pcie").slots[0].what).toBe("RTX 4070 SUPER");
  });

  it("shows an NVMe drive in the board's first M.2 slot, the rest free", () => {
    const g = group(boardUsage(tomahawk, facts()), "m2");
    expect(g.used).toBe(1);
    expect(g.total).toBe(3);
    expect(g.bySlot).toBe(true);
    expect(g.slots.map((s) => `${s.name}:${s.state}:${s.what ?? ""}`)).toEqual(["M2_1:used:Samsung SSD 990 PRO 2TB, 2 TB", "M2_2:free:", "M2_3:free:"]);
  });

  it("names each M.2 drive once, with its size and slot, and says nothing the rows already say", () => {
    const g = group(boardUsage(tomahawk, facts()), "m2");
    expect(g.drives).toEqual([{ name: "Samsung SSD 990 PRO 2TB", size: "2 TB", slot: "M2_1", id: "m2-1" }]);
    expect(g.note).toBe("");
    // A typical board's one drive: the list's footer already says the positions are a typical board's.
    const typical = resolveBuild({ board: { manufacturer: "ASUS", product: "PRIME B650-PLUS" } }).board;
    const t = group(boardUsage(typical, facts({ drives: [{ model: "NVMe SSD", media: "nvme", sizeGb: 960, system: true }] })), "m2");
    expect(t.drives).toEqual([{ name: "NVMe SSD", size: "960 GB", slot: "M2_1", id: expect.any(String) }]);
    expect(t.note).toBe("");
  });

  it("lists an NVMe drive past the board's slots with no slot", () => {
    const one = { ...tomahawk, items: tomahawk.items.filter((i) => i.kind !== "m2" || i.name === "M2_1") };
    const drives = [{ model: "WD_BLACK SN770 1TB", media: "nvme" as const, sizeGb: 1000, system: true }, { model: "Samsung SSD 980 PRO 2TB", media: "nvme" as const, sizeGb: 2000 }];
    const g = group(boardUsage(one, facts({ drives })), "m2");
    expect(g.drives).toEqual([{ name: "WD_BLACK SN770 1TB", size: "1 TB", slot: "M2_1", id: expect.any(String) }, { name: "Samsung SSD 980 PRO 2TB", size: "2 TB", slot: "probably on a card" }]);
    expect(g.note).toBe("Windows doesn't say which of these 2 is in the board's one M.2 slot. Rig's guess is WD_BLACK SN770 1TB there, and Samsung SSD 980 PRO 2TB on an adapter card.");
  });

  const twoDrives = [
    { model: "WD_BLACK SN770 1TB", media: "nvme" as const, sizeGb: 1000 },
    { model: "Samsung SSD 980 PRO 2TB", media: "nvme" as const, sizeGb: 2000, system: true },
    { model: "WD Elements 25A3", media: "unknown" as const, sizeGb: 4000, external: true },
  ];

  it("shows both of two NVMe drives in their own M.2 slots, the drive Windows runs from in the first", () => {
    const g = group(boardUsage(tomahawk, facts({ drives: twoDrives })), "m2");
    expect(g.slots.map((s) => `${s.name}:${s.state}:${s.what ?? ""}`)).toEqual(["M2_1:used:Samsung SSD 980 PRO 2TB, 2 TB", "M2_2:used:WD_BLACK SN770 1TB, 1 TB", "M2_3:free:"]);
    expect(g.note).toMatch(/^Windows doesn't say which slot each drive is in/);
  });

  it("gives a board Rig has no layout for a second M.2 slot, so a second NVMe drive shows on it (an ASRock H670M Pro RS)", () => {
    const board = resolveBuild({ board: { manufacturer: "ASRock", product: "H670M Pro RS" } }).board;
    expect(board.items.filter((i) => i.kind === "m2")).toHaveLength(1);
    const shaped = withDriveSlots(board, twoDrives);
    expect(shaped.items.filter((i) => i.kind === "m2").map((i) => i.name)).toEqual(["M2_1", "M2_2"]);
    const g = group(boardUsage(shaped, facts({ drives: twoDrives })), "m2");
    expect(g.slots.map((s) => `${s.name}:${s.state}`)).toEqual(["M2_1:used", "M2_2:used"]);
    // The same slots without having been given them first.
    expect(group(boardUsage(board, facts({ drives: twoDrives })), "m2").slots.map((s) => s.state)).toEqual(["used", "used"]);
    // A USB drive isn't on the board.
    expect(group(boardUsage(shaped, facts({ drives: twoDrives })), "sata")).toBeUndefined();
  });

  it("names each SATA drive, but not on a port", () => {
    const g = group(boardUsage(tomahawk, facts({ drives: [{ model: "Crucial MX500 1TB", media: "ssd", sizeGb: 1000 }, { model: "ST4000DM004", media: "hdd", sizeGb: 4000 }] })), "sata");
    expect(g.drives).toEqual([{ name: "Crucial MX500 1TB", size: "1 TB" }, { name: "ST4000DM004", size: "4 TB" }]);
    expect(g.bySlot).toBe(false);
    expect(g.note).toBe("Windows doesn't say which port each drive is on.");
  });

  it("lists a drive inside the case that Windows didn't say the kind of, with the SATA drives", () => {
    // Windows' Storage list often says "unspecified" for a newly added SATA drive, and the older list never says.
    const drives = [{ model: "Samsung SSD 990 PRO 2TB", media: "nvme" as const, sizeGb: 2000, system: true }, { model: "CT500MX500SSD1", media: "unknown" as const, sizeGb: 500 }];
    const g = group(boardUsage(tomahawk, facts({ drives })), "sata");
    expect(g.drives).toEqual([{ name: "CT500MX500SSD1", size: "500 GB" }]);
    expect(g.used).toBe(1);
    expect(g.note).toBe("Windows doesn't say which port it's on. It didn't say how CT500MX500SSD1 connects, so Rig lists it here.");
    // A board with no SATA ports in Rig's record still lists it.
    const bare = { ...tomahawk, items: tomahawk.items.filter((i) => i.kind !== "sata") };
    expect(group(boardUsage(bare, facts({ drives })), "sata").drives).toEqual([{ name: "CT500MX500SSD1", size: "500 GB" }]);
  });

  it("lists every drive inside the case once, in the M.2 or the SATA group, and none outside it", () => {
    const drives = [
      { model: "NVMe SSD", media: "nvme" as const, sizeGb: 960, system: true },
      { model: "WD Blue 500GB", media: "unknown" as const, sizeGb: 500 },
      { model: "ST2000DM008", media: "hdd" as const, sizeGb: 2000 },
      { model: "Crucial MX500", media: "ssd" as const, sizeGb: 1000 },
      { model: "WD Elements 25A3", media: "unknown" as const, sizeGb: 4000, external: true },
    ];
    for (const board of [tomahawk, resolveBuild({ board: { manufacturer: "ASUS", product: "PRIME B650-PLUS" } }).board]) {
      const gs = boardUsage(board, facts({ drives }));
      const listed = gs.flatMap((g) => g.drives ?? []).map((d) => d.name);
      expect(listed.sort()).toEqual(["Crucial MX500", "NVMe SSD", "ST2000DM008", "WD Blue 500GB"]);
    }
  });

  it("leaves a board Rig has the layout of as it is", () => {
    expect(withDriveSlots(tomahawk, [...twoDrives, ...twoDrives, ...twoDrives])).toBe(tomahawk);
  });

  it("knows every M.2 slot is free with no NVMe drive", () => {
    const g = group(boardUsage(tomahawk, facts({ drives: [{ model: "Crucial MX500", media: "ssd", sizeGb: 1000 }] })), "m2");
    expect(g.slots.every((s) => s.state === "free")).toBe(true);
    expect(group(boardUsage(tomahawk, facts({ drives: [{ model: "Crucial MX500", media: "ssd", sizeGb: 1000 }] })), "sata").used).toBe(1);
  });

  it("counts four SATA ports on one SATA1-4 block", () => {
    expect(group(boardUsage(tomahawk, facts()), "sata").total).toBe(4);
  });

  it("counts spinning fans, and names the header only when the input's name says it", () => {
    const plain = group(boardUsage(tomahawk, facts(), { f1: 900, f2: 1200, f3: 0 }), "fan");
    expect(plain.used).toBe(2);
    expect(plain.total).toBe(6);
    expect(plain.bySlot).toBe(false);
    expect(plain.note).toBe("2 fans spinning on 3 fan inputs. The board doesn't say which header each input is.");
    const named = group(boardUsage(tomahawk, facts({ fans: [{ id: "c", name: "CPU Fan" }, { id: "s", name: "System Fan #2" }] }), { c: 1100, s: 0 }), "fan");
    expect(states([named], "fan")).toMatchObject({ CPU_FAN1: "used", SYS_FAN2: "free", SYS_FAN1: "unknown" });
  });

  it("knows a running PC has its main power plugged in, and nothing about the front panel", () => {
    const gs = boardUsage(tomahawk, facts());
    expect(states(gs, "power")).toEqual({ CPU_PWR1: "used", CPU_PWR2: "unknown", ATX_PWR1: "used" });
    expect(group(gs, "headers").slots.every((s) => s.state === "unknown")).toBe(true);
    expect(group(gs, "headers").slots.map((s) => s.name)).toContain("JFP1");
  });

  it("says when the slots are a typical board's", () => {
    const typical = resolveBuild({ board: { manufacturer: "ASUS", product: "PRIME B650-PLUS" } }).board;
    expect(group(boardUsage(typical, facts()), "memory").note).toMatch(/typical board's/);
  });

  it("doesn't count a typical board's slots and headers as yours, or say which way its M.2 slot is wired", () => {
    const typical = resolveBuild({ board: { manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)" } }).board;
    const six = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `f${n}`, name: `Fan #${n}` }));
    const gs = boardUsage(typical, facts({ fans: six, drives: [{ model: "NVMe SSD", media: "nvme", sizeGb: 960, system: true }] }), { f1: 1200 });
    const pcie = group(gs, "pcie");
    expect([pcie.used, pcie.total]).toEqual([1, undefined]);
    expect(pcie.note).toMatch(/^The graphics card is almost always in the top long slot\./);
    const fan = group(gs, "fan");
    expect([fan.used, fan.total]).toEqual([1, 6]);
    const m2 = group(gs, "m2");
    expect([m2.used, m2.total]).toEqual([1, undefined]);
    expect(m2.slots.map((s) => s.label)).toEqual(["M.2 slot"]);
  });

  it("shows both drives of a PC whose NVMe drive gives Windows a serial for its name and whose second drive doesn't say its kind", () => {
    const inv = structuredClone(atlas) as Inventory;
    inv.disks = [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0 },
      { model: "Samsung SSD 870 EVO 500GB", sizeGb: 500, media: "unknown", number: 1 },
    ];
    inv.volumes = [{ letter: "C:", sizeGb: 893, freeGb: 400, disk: 0 }, { letter: "D:", label: "New Volume", sizeGb: 465, freeGb: 465, disk: 1 }];
    const pc = buildPC(inv, null, null);
    const gs = boardUsage(tomahawk, pc.board!);
    expect(group(gs, "m2").drives).toEqual([{ name: "NVMe SSD", size: "960 GB", slot: "M2_1", id: "m2-1" }]);
    expect(group(gs, "sata").drives).toEqual([{ name: "Samsung 870 EVO", size: "500 GB" }]);
    expect(JSON.stringify(gs)).not.toContain("0X3311");
  });

  it("reads what's plugged in from the PC's inventory", () => {
    const pc = buildPC(atlas as Inventory, null, null);
    expect(pc.board?.memory.map((m) => m.slot)).toEqual(["A2", "B2"]);
    expect(pc.board?.gpu).toBe("NVIDIA GeForce RTX 4070 SUPER");
    expect(pc.board?.drives[0].media).toBe("nvme");
  });
});
