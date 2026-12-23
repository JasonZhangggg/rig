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
/** Each need's value in its colour: every unmet one reads alike. */
const needTones = (c: ReturnType<typeof within>) => [...c.getByText("What acceleration needs").parentElement!.querySelectorAll(".fact .n")].map((n) => n.className);
/** The options, each its name, its chip if any, and what it gets, as the tile reads. */
const options = (c: ReturnType<typeof within>) => within(c.getByRole("group", { name: /Your option/ })).getAllByRole("button")
  .map((b) => ({ name: b.getAttribute("aria-labelledby") && document.getElementById(b.getAttribute("aria-labelledby")!)!.textContent, tile: b.textContent }));

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("Optane on the storage map", () => {
  it("shows an idle module as not in use, what acceleration needs, what it means here, and its options", async () => {
    const drives = await openStorage(new DemoClient({ optane: true }));
    const c = card(drives);
    expect(c.getByText((_, el) => el?.tagName === "P" && el.textContent === "M.2 cache module · Disk 1 · 13 GB")).toBeTruthy();
    expect(c.getByText("Not in use")).toBeTruthy();
    expect(c.getByText("A small, very fast cache that speeds up a slower drive.")).toBeTruthy();
    expect(c.getByRole("img", { name: "Optane isn't paired with any drive" }).textContent).toBe("Optane13 GB cachenot pairedNo drive");
    expect(needs(c)).toEqual(["SATA modeAHCINeeds RAID", "DriverWindows' ownNeeds Intel RST", "Intel's appNot foundComes with Intel RST"]);
    // Every unmet need is amber, Intel's app as well as the mode and the driver.
    const tones = needTones(c);
    expect(new Set(tones).size).toBe(1);
    expect(tones[0]).not.toBe("n");
    expect(c.getByText(/Little to gain here\./).textContent).toBe("For this PC Little to gain here. It can't speed up Seagate FireCuda 520 1 TB, your Windows drive, since it's an NVMe SSD. Crucial MX500 500 GB is an SSD already, and Optane was built to speed up hard drives.");
    // The options read as choices: tiles under "Your options", each with what it gets, the one that fits marked.
    expect(options(c)).toEqual([
      { name: "Use it as a small extra drive", tile: "Use it as a small extra driveBest here13 GB of fast space with its own letter." },
      { name: "Set up acceleration", tile: "Set up accelerationSpeeds up D:, after a fresh Windows install." },
    ]);
    expect(c.getByRole("button", { name: "Set up acceleration" }).getAttribute("class")).toBe("op-option");
    expect(c.getByText(/Rig doesn't change BIOS settings or run Intel's tools\./)).toBeTruthy();
    // The state's word and each part under the title stay whole when the column narrows.
    expect([...c.getByText(/^M\.2 cache module/).closest("p")!.querySelectorAll(".op-cap")].map((x) => x.textContent)).toEqual(["M.2 cache module", " · Disk 1", " · 13 GB"]);
    // It takes the module's place in the list, with no space bar for a drive that holds no files.
    expect(drives.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Seagate FireCuda 520 1 TB", "Crucial MX500 500 GB", "Intel Optane Memory M10 16 GB"]);
    expect(c.queryByRole("img", { name: /Intel Optane Memory M10 16 GB:/ })).toBeNull();
    // The page's sentence counts every drive in the list: it said "both" over three.
    expect(screen.getByText(/all 3 drives healthy/)).toBeTruthy();
  });

  it("opens Ask on Set up acceleration with Intel's order, the SATA mode warning once, and the restart at the BIOS step", async () => {
    const drives = await openStorage(new DemoClient({ optane: true }));
    fireEvent.click(card(drives).getByRole("button", { name: "Set up acceleration" }));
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
    const drives = await openStorage(new DemoClient({ optane: true }));
    fireEvent.click(card(drives).getByRole("button", { name: "Use it as a small extra drive" }));
    expect(await screen.findByText("Find Disk 1, about 13 GB, marked Unallocated. If Windows asks to initialize it, choose GPT.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText(/formatting the wrong disk erases it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restart into BIOS…" })).toBeNull();
  }, 20000);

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
    expect(options(c)).toEqual([{ name: "Turn acceleration off", tile: "Turn acceleration offStops the cache. Back up first." }]);
    fireEvent.click(c.getByRole("button", { name: "Turn acceleration off" }));
    expect(await screen.findByText("Go to the Intel Optane Memory tab and choose Disable, then confirm.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText("Leave SATA Mode on RAID in the BIOS: switching it to AHCI can stop Windows from starting.")).toBeTruthy();
  }, 20000);

  it("shows no Optane card on a PC without a module", async () => {
    await openStorage(new DemoClient({ optane: true }), "demo-atlas");
    expect(screen.queryByText(/Intel Optane/)).toBeNull();
  });
});
