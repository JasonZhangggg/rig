// An Intel Optane Memory module on the storage map: what it is, whether it speeds a drive up, what acceleration needs
// against what Rig read, and its options, each opening the steps in Ask.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Inventory } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

type DemoPCs = { pcs: Record<string, { inv: Inventory }> };

async function openStorage(client: DemoClient, pc = "demo-forge") {
  localStorage.setItem("rig.pc", pc);
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return within(await screen.findByRole("list", { name: "Drives" }));
}

/** The Optane card, found by its heading. */
const card = (drives: ReturnType<typeof within>) => within(drives.getByRole("heading", { level: 3, name: "Intel Optane Memory M10 16 GB" }).closest("li")!);
const needs = (c: ReturnType<typeof within>) => [...c.getByText("What acceleration needs").parentElement!.querySelectorAll(".fact")].map((f) => f.textContent);

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("Optane on the storage map", () => {
  it("shows an idle module as not in use, what acceleration needs, what it means here, and its options", async () => {
    const drives = await openStorage(new DemoClient({ optane: true }));
    const c = card(drives);
    expect(c.getByText("M.2 cache module · Disk 1 · 13 GB")).toBeTruthy();
    expect(c.getByText("Not in use")).toBeTruthy();
    expect(c.getByText("A small, very fast cache that speeds up a slower drive.")).toBeTruthy();
    expect(c.getByRole("img", { name: "Optane isn't paired with any drive" }).textContent).toBe("Optane13 GB cachenot pairedNo drive");
    expect(needs(c)).toEqual(["SATA modeAHCINeeds RAID", "DriverWindows' ownNeeds Intel RST", "Intel's appNot found"]);
    expect(c.getByText(/Little to gain here\./).textContent).toBe("For this PC Little to gain here. It can't speed up Seagate FireCuda 520 1 TB, your Windows drive, since it's an NVMe SSD. Crucial MX500 500 GB is an SSD already, and Optane was built to speed up hard drives.");
    expect(c.getAllByRole("button").map((b) => b.textContent)).toEqual(["Use it as a small extra drive", "Set up acceleration"]);
    expect(c.getByText(/Rig doesn't change BIOS settings or run Intel's tools itself/)).toBeTruthy();
    // It takes the module's place in the list, with no space bar for a drive that holds no files.
    expect(drives.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Seagate FireCuda 520 1 TB", "Crucial MX500 500 GB", "Intel Optane Memory M10 16 GB"]);
    expect(c.queryByRole("img", { name: /Intel Optane Memory M10 16 GB:/ })).toBeNull();
    // The page's sentence counts the drives that hold files.
    expect(screen.getByText(/both drives healthy/)).toBeTruthy();
  });

  it("opens Ask on Set up acceleration with Intel's order, the SATA mode warning and the restart into the BIOS", async () => {
    const drives = await openStorage(new DemoClient({ optane: true }));
    fireEvent.click(card(drives).getByRole("button", { name: "Set up acceleration" }));
    expect(await screen.findByText(/Intel says switching SATA mode from AHCI to RAID stops an installed Windows from starting/, {}, { timeout: 6000 })).toBeTruthy();
    expect(await screen.findByText(/set Settings > Advanced > Integrated Peripherals > SATA Mode to RAID \(Intel RST Premium\) and turn on M.2\/Optane Genie/, {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText(/choose Load driver and pick the RST driver from the USB/)).toBeTruthy();
    expect(screen.getByText(/pick Crucial MX500 500 GB \(D:\) and restart/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Restart into firmware setup" }, { timeout: 4000 })).toBeTruthy();
  });

  it("opens Ask on Use it as a small extra drive with Disk Management's steps for that disk", async () => {
    const drives = await openStorage(new DemoClient({ optane: true }));
    fireEvent.click(card(drives).getByRole("button", { name: "Use it as a small extra drive" }));
    expect(await screen.findByText("Find Disk 1, about 13 GB, marked Unallocated. If Windows asks to initialize it, choose GPT.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText(/formatting the wrong disk erases it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restart into firmware setup" })).toBeNull();
  });

  it("shows a module that speeds up a drive after the drives, with only Turn acceleration off", async () => {
    const client = new DemoClient({ optane: true });
    const inv = (client as unknown as DemoPCs).pcs["demo-forge"].inv;
    inv.disks = [inv.disks[2], { model: "Intel Optane+465GBSSD", media: "unknown", sizeGb: 500, number: 0 }];
    inv.storage = { mode: "raid", controller: "Intel(R) Chipset SATA/PCIe RST Premium Controller", driver: "iaStorAC", driverVersion: "17.11.3.1010", apps: ["oms"] };
    const drives = await openStorage(client);
    expect(drives.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Seagate FireCuda 520 1 TB", "465 GB SSD with Intel Optane", "Intel Optane Memory"]);
    const c = within(drives.getByRole("heading", { level: 3, name: "Intel Optane Memory" }).closest("li")!);
    expect(c.getByText("Accelerating D:")).toBeTruthy();
    expect(c.getByRole("img", { name: "Optane speeds up 465 GB SSD with Intel Optane" })).toBeTruthy();
    expect(needs(c)).toEqual(["SATA modeRAID", "DriverIntel RST 17.11.3", "Intel's appInstalledIntel Optane Memory and Storage Management"]);
    expect(c.getAllByRole("button").map((b) => b.textContent)).toEqual(["Turn acceleration off"]);
    fireEvent.click(c.getByRole("button", { name: "Turn acceleration off" }));
    expect(await screen.findByText("Go to the Intel Optane Memory tab and choose Disable, then confirm.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText("Leave SATA Mode on RAID in the BIOS: switching it to AHCI can stop Windows from starting.")).toBeTruthy();
  });

  it("shows no Optane card on a PC without a module", async () => {
    await openStorage(new DemoClient({ optane: true }), "demo-atlas");
    expect(screen.queryByText(/Intel Optane/)).toBeNull();
  });
});
