import { describe, expect, it } from "vitest";
import { boardUsage, planUpgrade, resolveBuild, withDriveSlots, type BoardFacts } from "../src";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const stick = (slot: string) => ({ slot: `DIMM_${slot}`, gb: 16, mts: 6000, maker: "Corsair" });
const facts = (more: Partial<BoardFacts> = {}): BoardFacts => ({
  memory: [stick("A2"), stick("B2")],
  memorySlots: 4,
  drives: [{ model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 2000, system: true }],
  gpu: "NVIDIA GeForce RTX 4070 SUPER",
  fans: [],
  ...more,
});
const plan = (kind: "memory" | "storage" | "graphics", f = facts()) => {
  const board = withDriveSlots(tomahawk, f.drives);
  return planUpgrade(board, boardUsage(board, f), kind);
};
const at = (ids: string[] | undefined) => ids?.map((id) => tomahawk.items.find((i) => i.id === id)?.name ?? id);

describe("where a new part goes on the board", () => {
  it("puts a second stick on the empty channel, and a pair beside two", () => {
    const one = plan("memory", facts({ memory: [stick("A2")] }));
    expect(one?.title).toBe("Add one stick in B2");
    expect(at(one?.items)).toEqual(["B2"]);
    const two = plan("memory");
    expect(two?.title).toBe("Add two sticks in A1 and B1");
    expect(two?.says).toMatch(/four sticks, memory often runs a little slower/);
  });

  it("says to swap when every memory slot is full", () => {
    const full = plan("memory", facts({ memory: ["A1", "A2", "B1", "B2"].map(stick) }));
    expect(full?.title).toBe("Every memory slot is full");
    expect(full?.items).toHaveLength(4);
  });

  it("picks the fastest free M.2 slot and names what it shares", () => {
    const p = plan("storage");
    expect(p?.title).toBe("Add an NVMe SSD in M2_2");
    expect(p?.says).toBe("It's the fastest free slot, PCIe 4.0 x4, from the processor.");
    const two = plan("storage", facts({ drives: [facts().drives[0], { model: "WD SN770 1TB", media: "nvme", sizeGb: 1000 }] }));
    expect(two?.title).toBe("Add an NVMe SSD in M2_3");
    expect(two?.says).toBe("It runs at PCIe 4.0 x4, from the chipset. With something in both, M2_3 and PCI_E2 each run at x2.");
    expect(two?.check).toMatch(/check this one is empty/);
  });

  it("points to the SATA ports once every M.2 slot holds a drive", () => {
    const nvme = (n: number) => ({ model: `Drive ${n}`, media: "nvme" as const, sizeGb: 1000 });
    const p = plan("storage", facts({ drives: [nvme(1), nvme(2), nvme(3)] }));
    expect(p?.title).toBe("Every M.2 slot is in use");
    expect(p?.items.every((id) => tomahawk.items.find((i) => i.id === id)?.kind === "sata")).toBe(true);
  });

  it("points to SATA when the M.2 slots are full and a SATA drive shows the board has ports its layout doesn't draw", () => {
    const nvme = (n: number) => ({ model: `Drive ${n}`, media: "nvme" as const, sizeGb: 1000 });
    const f = facts({ drives: [nvme(1), nvme(2), nvme(3), { model: "CT500MX500SSD1", media: "ssd", sizeGb: 500 }] });
    const bare = withDriveSlots({ ...tomahawk, items: tomahawk.items.filter((i) => i.kind !== "sata") }, f.drives);
    const p = planUpgrade(bare, boardUsage(bare, f), "storage");
    expect(p?.title).toBe("Every M.2 slot is in use");
    expect(p?.says).toBe("A 2.5-inch SATA SSD is the way to add a drive. This PC already has a SATA drive, so the board has SATA ports. It needs a SATA cable to the board and a power cable from the power supply.");
    expect(p?.says).not.toMatch(/adapter card/);
  });

  it("keeps a new graphics card in the top slot", () => {
    expect(plan("graphics")?.title).toBe("Swap the card in PCI_E1");
    expect(plan("graphics")?.says).toBe("A new card goes in the same slot, PCIe 4.0 x16, from the processor. Check your power supply has the watts and plugs the new card asks for.");
    expect(plan("graphics", facts({ gpu: undefined }))?.title).toBe("Add a graphics card in PCI_E1");
  });
});
