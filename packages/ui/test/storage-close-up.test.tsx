// The Storage page: each drive in its own box, named by maker and product, with where it sits, its temperature and
// link inside it, and the drive pointed at lit up in the 3D view beside the list.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Disk } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { getStage } = await import("../src/components/Stage");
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
  return screen.findByRole("list", { name: "Drives" }, { timeout: 10000 });
}
/** Each drive's own box, and the one heading in it. */
const boxes = (list: HTMLElement) => within(list).getAllByRole("listitem").filter((li) => li.classList.contains("sm-drive"));
const headings = (list: HTMLElement) => boxes(list).map((b) => within(b).getAllByRole("heading", { level: 3 }).map((h) => h.textContent));

describe("The Storage page's drives", { timeout: 15000 }, () => {
  it("puts each drive in its own box under its maker and product name, never its model code", async () => {
    // The test PC's two drives: an NVMe drive that gives Windows a serial for its model, and a Crucial SATA drive by its code.
    const list = await openStorage({ disks: [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0, pciVendor: "1bb1", status: "healthy" },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1, status: "healthy" },
    ] });
    expect(headings(list)).toEqual([["Seagate NVMe SSD 960 GB"], ["Crucial MX500 500 GB"]]);
    const [nvme, sata] = boxes(list);
    // Each box says how its drive connects and where it sits, and the other drive's name isn't in it.
    expect(within(nvme).getByText(/^M\.2 NVMe SSD, slot M2_1/)).toBeTruthy();
    expect(within(sata).getByText(/^SATA SSD, in the drive bay/)).toBeTruthy();
    expect(nvme.textContent).not.toContain("Crucial");
    expect(sata.textContent).not.toContain("Seagate");
    expect(document.body.textContent).not.toContain("CT500MX500SSD1");
  });

  it("says each drive's temperature and link in its own box, and nothing more when all is well", async () => {
    const list = await openStorage({ link: { lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 } });
    const [ssd, hdd] = boxes(list);
    expect(within(ssd).getByRole("heading", { level: 3 }).textContent).toBe("Samsung 990 PRO 2 TB");
    expect(ssd.querySelector(".sm-live")!.textContent).toMatch(/^\d+°C, PCIe 4\.0 x4$/);
    expect(within(hdd).getByRole("heading", { level: 3 }).textContent).toBe("Seagate BarraCuda 4 TB");
    expect(list.querySelector(".bu-checks")).toBeNull();
  });

  it("marks a drive on a slower link than it can use, and says why in its box", async () => {
    const list = await openStorage({ link: { lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 } });
    const [ssd, hdd] = boxes(list);
    expect(ssd.querySelector(".sm-live")!.textContent).toMatch(/PCIe 3\.0 of 4\.0 x4$/);
    expect(within(ssd).getByText(/^990 PRO 2 TB runs at PCIe 3\.0, though it and its slot can run at PCIe 4\.0/)).toBeTruthy();
    expect(hdd.querySelector(".bu-checks")).toBeNull();
  });

  it("lights the drive pointed at or pressed up in the 3D view, by its place in the list", async () => {
    const list = await openStorage();
    const mark = vi.spyOn(getStage().scene, "markDrive");
    const [ssd, hdd] = boxes(list);
    fireEvent.pointerEnter(hdd);
    expect(mark).toHaveBeenLastCalledWith(1);
    expect(hdd.classList.contains("is-lit")).toBe(true);
    fireEvent.pointerLeave(hdd);
    expect(mark).toHaveBeenLastCalledWith(null);
    // A press (a tap on a phone) keeps it lit.
    fireEvent.click(ssd);
    expect(mark).toHaveBeenLastCalledWith(0);
    expect(ssd.classList.contains("is-lit")).toBe(true);
  });

  // A laptop has no board Rig knows, so it was given the slot name of a typical desktop board.
  it("names no slot on a laptop", async () => {
    const list = await openStorage({ pc: "demo-pebble" });
    expect(headings(list)).toEqual([["WD PC SN560 1 TB"]]);
    expect(within(list).queryByText(/M2_|slot/)).toBeNull();
  });
});
