// An Intel Optane Memory module on Storage: one quiet line, and in its sheet what it means here, what speeding a drive up
// needs against what Rig read, and its options, each opening the steps in Ask.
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
const { driveNames, factsOf, linesOf, openSheet } = await import("./storage-sheet");

type DemoPCs = { pcs: Record<string, { inv: Inventory }> };

async function openStorage(client: DemoClient, pc = "demo-forge") {
  localStorage.setItem("rig.pc", pc);
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return within(await screen.findByRole("list", { name: "Drives" }));
}

const needs = (c: ReturnType<typeof within>) => factsOf(c, "What speeding a drive up needs");
/** The options, each its name and what it gets, as its line reads. */
const options = (c: ReturnType<typeof within>) => within(c.getByRole("region", { name: /you can do$/ })).getAllByRole("button").map((b) => b.textContent);

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("Optane on Storage", () => {
  it("is one quiet line on the page, and says in its sheet what it means here, its options and what it would need", async () => {
    await openStorage(new DemoClient({ optane: true }));
    expect(await driveNames()).toEqual(["C: Seagate FireCuda 520 1 TB", "D: Crucial MX500 500 GB", "Intel Optane Memory M10 16 GB"]);
    const line = (await linesOf("Drives"))[2];
    expect(line.textContent).toBe("Intel Optane Memory M10 16 GBNot in useA speed-up module. It holds no files, and you can leave it.");
    // Leaving it is fine, so nothing about it asks for a look.
    expect(line.querySelector(".is-look, .is-bad")).toBeNull();
    const c = await openSheet("Optane");
    expect(c.getByText("Not in use · 13 GB · Disk 1")).toBeTruthy();
    expect(c.getByText(/^A small, very fast cache that speeds up a slower drive\. Little to gain here\. It can't speed up Seagate FireCuda 520 1 TB, your Windows drive, since it's an NVMe SSD\. Crucial MX500 500 GB is an SSD already/)).toBeTruthy();
    expect(needs(c)).toEqual(["SATA mode: AHCI", "Driver: Windows' own", "Intel's app: Not found"]);
    expect(c.getByText("Needs RAID")).toBeTruthy();
    expect(options(c)).toEqual(["Use it as a small extra driveBest here13 GB of fast space with its own letter.", "Set up accelerationSpeeds up D:, after a fresh Windows install."]);
    expect(c.getByText(/Rig doesn't change BIOS settings or run Intel's tools\./)).toBeTruthy();
    // The page's sentence counts every drive in the list: it said "both" over three.
    expect(screen.getByText(/all 3 drives healthy/)).toBeTruthy();
  });

  it("opens Ask on Set up acceleration with Intel's order, the SATA mode warning once, and the restart at the BIOS step", async () => {
    await openStorage(new DemoClient({ optane: true }));
    fireEvent.click((await openSheet("Optane")).getByRole("button", { name: "Set up acceleration" }));
    // The demo chat streams its answer first; a busy CI runner took past 6 s.
    const restart = await screen.findByRole("button", { name: "Restart into BIOS…" }, { timeout: 15000 });
    const steps = [...document.querySelectorAll(".msg.claude .steps > li")];
    expect(steps).toHaveLength(6);
    expect(steps[0].textContent).toMatch(/Intel says switching SATA mode from AHCI to RAID stops an installed Windows from starting/);
    // The warning is said once: in step 1, not again in the words above the steps.
    expect(document.querySelectorAll(".msg.claude").length).toBe(1);
    expect(document.querySelector(".msg.claude")!.textContent!.match(/stops an installed Windows from starting|stops it starting/g)).toHaveLength(1);
    // The restart sits at the BIOS step, after the backup and the install USB, not under the last step after the reinstall.
    expect(steps[2].textContent).toMatch(/^With the backup and USB ready, restart into the BIOS and set Settings > Advanced > Integrated Peripherals > SATA Mode to RAID \(Intel RST Premium\) and turn on M.2\/Optane Genie/);
    expect(steps[2].contains(restart)).toBe(true);
    expect(within(steps[2] as HTMLElement).getByText("Do steps 1 and 2 first. Then Rig can restart Forge into BIOS setup.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Restart into BIOS…" })).toHaveLength(1);
    expect(steps[3].textContent).toMatch(/choose Load driver and pick the RST driver from the USB/);
    expect(steps[5].textContent).toMatch(/pick Crucial MX500 500 GB \(D:\) and restart/);
  }, 20000);

  it("opens Ask on Use it as a small extra drive with Disk Management's steps for that disk", async () => {
    await openStorage(new DemoClient({ optane: true }));
    fireEvent.click((await openSheet("Optane")).getByRole("button", { name: "Use it as a small extra drive" }));
    expect(await screen.findByText("Find Disk 1, about 13 GB, marked Unallocated. If Windows asks to initialize it, choose GPT.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText(/formatting the wrong disk erases it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restart into BIOS…" })).toBeNull();
  }, 20000);

  it("shows a module that speeds up a drive after the drives, with only Turn acceleration off", async () => {
    const client = new DemoClient({ optane: true });
    const inv = (client as unknown as DemoPCs).pcs["demo-forge"].inv;
    inv.disks = [inv.disks[2], { model: "Intel Optane+465GBSSD", media: "unknown", sizeGb: 500, number: 0 }];
    inv.storage = { mode: "raid", controller: "Intel(R) Chipset SATA/PCIe RST Premium Controller", driver: "iaStorAC", driverVersion: "17.11.3.1010", apps: ["oms"] };
    await openStorage(client);
    expect(await driveNames()).toEqual(["C: Seagate FireCuda 520 1 TB", "D: 465 GB SSD with Intel Optane", "Intel Optane Memory"]);
    expect((await linesOf("Drives"))[2].textContent).toContain("Speeding up D:");
    const c = await openSheet(/^Intel Optane Memory$/);
    expect(needs(c)).toEqual(["SATA mode: RAID", "Driver: Intel RST 17.11.3", "Intel's app: Installed"]);
    expect(options(c)).toEqual(["Turn acceleration offStops the cache. Back up first."]);
    fireEvent.click(c.getByRole("button", { name: "Turn acceleration off" }));
    // The sheet makes way for the answer.
    expect(screen.queryByRole("dialog", { name: "Intel Optane Memory" })).toBeNull();
    expect(await screen.findByText("Go to the Intel Optane Memory tab and choose Disable, then confirm.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText("Leave SATA Mode on RAID in the BIOS: switching it to AHCI can stop Windows from starting.")).toBeTruthy();
  }, 20000);

  it("says nothing of Optane on a PC without a module", async () => {
    await openStorage(new DemoClient({ optane: true }), "demo-atlas");
    expect(screen.queryByText(/Intel Optane/)).toBeNull();
  });
});
