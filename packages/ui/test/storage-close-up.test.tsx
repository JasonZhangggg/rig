// The Storage page: each drive in its own box, named by maker and product, with where it sits, its temperature and
// link inside it, and the drive pointed at lit up in the 3D view beside the list.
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
const { closeSheet, linesOf, openSheet } = await import("./storage-sheet");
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
describe("The Storage page's drives", { timeout: 15000 }, () => {
  it("gives each drive a line of its own under its maker and product name, never its model code, and says where it sits in its sheet", async () => {
    // The test PC's two drives: an NVMe drive that gives Windows a serial for its model, and a Crucial SATA drive by its code.
    await openStorage({ disks: [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0, pciVendor: "1bb1", status: "healthy" },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1, status: "healthy" },
    ] });
    const [nvme, sata] = await linesOf("Drives");
    expect(nvme.textContent).toMatch(/^C: Seagate NVMe SSD 960 GB/);
    expect(sata.textContent).toMatch(/^D: Crucial MX500 500 GB/);
    expect(document.body.textContent).not.toContain("CT500MX500SSD1");
    expect((await openSheet("Seagate")).getByText(/M\.2 NVMe SSD, slot M2_1/)).toBeTruthy();
    closeSheet();
    expect((await openSheet("Crucial")).getByText(/SATA SSD, in the drive bay/)).toBeTruthy();
  });

  it("says a drive's temperature on its line and its link in its sheet, and nothing more when all is well", async () => {
    await openStorage({ link: { lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 } });
    expect((await linesOf("Drives"))[0].textContent).toMatch(/\d+°C98% life left, Healthy$/);
    expect(screen.getByRole("list", { name: "The drive's link" }).textContent).toContain("Now");
    await openSheet("990 PRO");
    expect(screen.getByRole("dialog").querySelector(".bu-checks")).toBeNull();
  });

  it("marks a drive on a slower link than it can use, and says why in its sheet", async () => {
    await openStorage({ link: { lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 } });
    const [ssd, hdd] = await linesOf("Drives");
    expect(ssd.querySelector(".st-state.is-look")!.textContent).toBe("Slower than it could be");
    expect(hdd.querySelector(".is-look")).toBeNull();
    expect((await openSheet("990 PRO")).getByText(/^990 PRO 2 TB runs at PCIe 3\.0, though it and its slot can run at PCIe 4\.0/)).toBeTruthy();
  });

  // The page scrolling under a still pointer lit one drive after another.
  it("lights the drive the pointer moves to in the 3D view, not the ones that scroll under it", async () => {
    await openStorage();
    const mark = vi.spyOn(getStage().scene, "markDrive");
    const [ssd, hdd] = await linesOf("Drives");
    const to = (el: Element, x: number) => fireEvent(el, Object.assign(new MouseEvent("pointermove", { bubbles: true, screenX: x, screenY: 300 })));
    to(hdd, 500);
    expect(mark).toHaveBeenLastCalledWith(1);
    mark.mockClear();
    // The browser says the pointer is over another line now, though it hasn't moved.
    to(ssd, 500);
    expect(mark).not.toHaveBeenCalled();
    to(ssd, 501);
    expect(mark).toHaveBeenLastCalledWith(0);
    to(document.body, 40);
    expect(mark).toHaveBeenLastCalledWith(null);
    // The keyboard lights it too.
    fireEvent.focus(hdd);
    expect(mark).toHaveBeenLastCalledWith(1);
  });

  // A laptop has no board Rig knows, so it was given the slot name of a typical desktop board.
  it("names no slot on a laptop", async () => {
    await openStorage({ pc: "demo-pebble" });
    const sheet = await openSheet("WD PC SN560");
    expect(sheet.queryByText(/M2_|slot/)).toBeNull();
  });
});
