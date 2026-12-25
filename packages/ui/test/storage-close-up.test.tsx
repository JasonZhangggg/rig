// The Storage page: each drive on a line under its short name, with its figures, and where it sits in its sheet.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Disk } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { cellsOf, closeSheet, linesOf, openSheet, saidOf } = await import("./storage-sheet");
type Link = { lanes: number; maxLanes: number; gen?: number; maxGen?: number };
type DemoPCs = { pcs: Record<string, { inv: { disks: Disk[] } }> };

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openStorage(o: { link?: Link; pc?: string; disks?: Disk[] } = {}) {
  location.hash = "pc";
  if (o.pc) localStorage.setItem("rig.pc", o.pc);
  const client = new DemoClient();
  const inv = (client as unknown as DemoPCs).pcs["demo-atlas"].inv;
  if (o.disks) inv.disks = o.disks;
  if (o.link) inv.disks[0].link = o.link;
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Storage/ }, { timeout: 10000 }));
  return screen.findByRole("table", { name: "Drives" }, { timeout: 10000 });
}
describe("The Storage page's drives", { timeout: 15000 }, () => {
  it("names each drive by its product, its maker on the picked one, never by its model code, and says where it sits in its sheet", async () => {
    // The test PC's two drives: an NVMe drive that gives Windows a serial for its model, and a Crucial SATA drive by its code.
    await openStorage({ disks: [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0, pciVendor: "1bb1", status: "healthy" },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1, status: "healthy" },
    ] });
    const [nvme, sata] = await linesOf("Drives");
    expect(nvme.textContent).toBe("C: 960 GB NVMe SSD");
    expect(sata.textContent).toBe("D: MX500");
    expect(screen.getByRole("heading", { level: 2, name: "Seagate NVMe SSD 960 GB" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("CT500MX500SSD1");
    expect((await openSheet("Seagate")).getByText(/M\.2 NVMe SSD, slot M2_1/)).toBeTruthy();
    closeSheet();
    expect((await openSheet("Crucial")).getByText(/SATA SSD, in the drive bay/)).toBeTruthy();
  });

  it("says a drive's life and temperature, and nothing more when all is well", async () => {
    await openStorage({ link: { lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 } });
    const [ssd] = await linesOf("Drives"), at = cellsOf(ssd);
    expect(at.Health.textContent).toBe("98%");
    expect(at.Temp.textContent).toMatch(/^\d+°C$/);
    expect(at.Written.textContent).toBe("14.2 TB of 1,200 TB");
    expect(saidOf(ssd)).toBeNull();
    expect(ssd.closest("tr")!.querySelector(".look, .is-look, .is-bad")).toBeNull();
    await openSheet("990 PRO");
    expect(screen.getByRole("dialog").querySelector(".bu-checks")).toBeNull();
  });

  it("marks a drive on a slower link than it can use, and says how fast it runs", async () => {
    await openStorage({ link: { lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 } });
    const [ssd, hdd] = await linesOf("Drives");
    expect(saidOf(ssd)).toBe("Slower than it could be");
    expect(cellsOf(ssd).Link.className).toContain("look");
    expect(cellsOf(ssd).Link.textContent).toBe("x2 4.0 of x4 4.0");
    expect(hdd.closest("tr")!.querySelector(".look, .is-look")).toBeNull();
    expect(screen.getByRole("list", { name: "Worth a look" }).textContent).toBe("Runs at x2 4.0 of x4 4.0");
    expect((await openSheet("990 PRO")).getByText(/^990 PRO 2 TB runs at PCIe 3\.0, though it and its slot can run at PCIe 4\.0/)).toBeTruthy();
  });

  // A laptop has no board Rig knows, so it was given the slot name of a typical desktop board.
  it("names no slot on a laptop", async () => {
    await openStorage({ pc: "demo-pebble" });
    const sheet = await openSheet("WD PC SN560");
    expect(sheet.queryByText(/M2_|slot/)).toBeNull();
  });
});
