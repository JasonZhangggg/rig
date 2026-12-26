// Storage on My PC: every drive side by side, all of the picked one under them, and what fills it in its sheet.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Inventory } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { closeSheet, driveNames, factsOf, linesOf, nameOf, openSheet, press } = await import("./storage-sheet");

/** The PC as an older helper gives it: the drives Rig works out, with no facts of their own. */
function older(client = new DemoClient()) {
  const c = client as unknown as { view: (id: string) => object }, view = c.view.bind(c);
  c.view = (id) => ({ ...view(id), units: undefined });
  return client;
}

async function openStorage(client = new DemoClient()) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return client;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Storage", { timeout: 20_000 }, () => {
  it("is titled Storage, since it covers every drive, with every drive in a row, Windows' drive first", async () => {
    await openStorage();
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Storage");
    expect(document.querySelector(".part-kind")).toBeNull();
    expect(screen.getByRole("tab", { name: "Drives", selected: true })).toBeTruthy();
    expect(await driveNames()).toEqual(["C: Samsung 990 PRO 2 TB", "D: Seagate BarraCuda 4 TB"]);
  });

  it("says on each drive how it is and its free space, and the whole of it on its card", async () => {
    await openStorage();
    const [ssd, hdd] = await linesOf("Drives");
    expect(ssd.textContent).toMatch(/^726 GB freeC: 990 PROSlower than it could be, \d+°C98% life left$/);
    expect(hdd.textContent).toMatch(/^1\.9 TB freeD: BarraCuda.*Healthy/);
    fireEvent.pointerEnter(ssd, { pointerType: "mouse" });
    expect(document.querySelector(".tip")!.textContent).toMatch(/Used1\.1 TB of 1\.8 TB.*LinkPCIe 4\.0 x2.*SlotM2_1/);
    // Free space is said as space, never as a count of games that might fit.
    expect(document.body.textContent).not.toMatch(/Room for|big game/);
  });

  it("keeps the title Storage on a laptop with one drive", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    await openStorage();
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Storage");
    expect(await driveNames()).toHaveLength(1);
  });

  it("opens a drive's sheet with what fills it, the biggest named, and when that was measured", async () => {
    await openStorage();
    const sheet = await openSheet("990 PRO");
    expect(sheet.getByRole("heading", { level: 2 }).textContent).toBe("Samsung 990 PRO 2 TB");
    const fills = within(sheet.getByRole("list", { name: "What fills Samsung 990 PRO 2 TB" }));
    expect(fills.getAllByRole("listitem").map((li) => li.querySelector(".sm-fill-name")?.textContent)).toEqual(["Your files", "Games", "Apps", "Windows", "Page and sleep files", "Other"]);
    expect(fills.getByText("Baldur's Gate 3, Counter-Strike 2, Rocket League")).toBeTruthy();
    expect(sheet.getByText(/Folders measured 3 hours ago/)).toBeTruthy();
    closeSheet();
    expect(screen.queryByRole("dialog")).toBeNull();
    const hdd = await openSheet("BarraCuda");
    expect(hdd.getByRole("img", { name: /^Seagate BarraCuda 4 TB: Games 1\.7 TB, Your files 64 GB, Other 46 GB, Free 1\.9 TB$/ })).toBeTruthy();
  });

  it("reads each share of a drive's bar with the arrow keys, its card under the bar", async () => {
    await openStorage();
    const bar = (await openSheet("990 PRO")).getByRole("img", { name: /^Samsung 990 PRO 2 TB: / });
    expect(bar.getAttribute("tabindex")).toBe("0");
    const card = () => document.querySelector(".tip")?.textContent;
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(card()).toMatch(/^.+Size[\d.]+ [GT]BShare(\d+%|Under 1%)$/);
    const first = card();
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(card()).not.toBe(first);
    fireEvent.keyDown(bar, { key: "End" });
    expect(card()).toMatch(/^FreeSize/);
  });

  it("shows the picked drive's own figures from an older helper too, and says what Windows doesn't report", async () => {
    await openStorage(older());
    await linesOf("Drives");
    expect(factsOf(within(document.body), "Health of Samsung 990 PRO 2 TB")).toEqual(expect.arrayContaining(["Life left: 98%", "Written so far: 14.2 TB", "Powered on: 3,120 hours"]));
    await press("BarraCuda");
    const hdd = within(screen.getByRole("list", { name: "What Windows doesn't tell Rig about Seagate BarraCuda 4 TB" }));
    expect(hdd.getByText("Wear: hard drives don't count it")).toBeTruthy();
  });

  it("names a drive's maker and shows every figure it reports with its unit, SMART-only SATA drives included", async () => {
    const client = new DemoClient();
    const a = (id: number, current: number, raw: number) => ({ id, current, worst: current, raw });
    // The two drives of a real PC: a Seagate NVMe drive whose model is a serial, and a Crucial MX500 that reports only SMART.
    (client as unknown as { pcs: Record<string, { inv: Inventory }> }).pcs["demo-atlas"].inv.disks = [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0, pciVendor: "1bb1", healthPercent: 99, writtenTb: 7.6, readTb: 6.8, powerOnHours: 42_356, status: "healthy" },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1, status: "healthy",
        smart: [a(9, 100, 12_242), a(12, 100, 10_305), a(173, 55, 676), a(174, 100, 237), a(180, 0, 45), a(202, 55, 45), a(246, 100, 84_291_015_625)] },
    ];
    await openStorage(older(client));
    expect(await driveNames()).toEqual(["C: Seagate NVMe SSD 960 GB", "D: Crucial MX500 500 GB"]);
    // Well used but fine, so 55% doesn't read as a fault.
    const sata = (await linesOf("Drives"))[1];
    expect(sata.textContent).toContain("55% life");
    expect(sata.querySelector(".is-look, .is-bad")).toBeNull();
    expect(factsOf(within(document.body), /^Health of/)).toEqual(expect.arrayContaining(["Written so far: 7.6 TB", "Read so far: 6.8 TB", "Powered on: 42,356 hours"]));
    await press("MX500");
    const sheet = within(document.body);
    expect(factsOf(sheet, /^Health of/)).toEqual(["Life left: 55%", "Written so far: 43.2 TB", "Powered on: 12,242 hours", "Turned on: 10,305 times", "Lost power: 237 times"]);
    expect(sheet.getByText(/That's wear from use, not a fault/)).toBeTruthy();
    expect(sheet.queryByText(/Life left: this drive doesn't report it|Hours powered on: not reported/)).toBeNull();
  });

  it("says on the page that a hard drive may be failing and what to do, and gives the steps in its sheet", async () => {
    const client = new DemoClient({ atlasFull: true });
    const a = (id: number, raw: number) => ({ id, current: 100, worst: 100, raw });
    (client as unknown as { pcs: Record<string, { inv: Inventory }> }).pcs["demo-atlas"].inv.disks[1].smart = [a(5, 1_840), a(9, 23_201), a(187, 12), a(197, 96), a(198, 96)];
    await openStorage(client);
    // The drive in trouble comes first, the page opens on it, and it says what to do first.
    const line = (await linesOf("Drives"))[0];
    expect(line.textContent).toContain("May be failing");
    expect(line.getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("region", { name: "What to do" })).getByText("Copy anything you need off it now.")).toBeTruthy();
    // Nothing is offered to move onto it, and what Windows leaves behind isn't on it.
    expect((await linesOf("Ways to make room")).map(nameOf)).toEqual(["Find big files"]);
    await press("990 PRO");
    expect((await linesOf("Ways to make room")).map(nameOf)).toEqual(["Clear leftovers", "Find big files"]);
    const sheet = await openSheet("BarraCuda");
    expect(sheet.getByText("96 spots it can't read, 1,840 spots went bad and were moved to spare room, 12 reads it gave up on over its life.")).toBeTruthy();
    expect(within(sheet.getByRole("list", { name: "What to do" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Copy anything you need off it now. See your backups", "Don't save anything new to it.", "Replace it. See drives that fit"]);
    // Defragmenting would work it hard, so that isn't offered.
    expect(sheet.queryByRole("button", { name: "Optimize…" })).toBeNull();
    expect(sheet.getByRole("button", { name: "Scan for errors…" })).toBeTruthy();
  });

  it("measures again in the background, and says so while it runs", async () => {
    await openStorage();
    const sheet = await openSheet("990 PRO");
    fireEvent.click(sheet.getByRole("button", { name: "Measure again" }));
    expect(await sheet.findByText(/Measuring folders now/)).toBeTruthy();
    expect((sheet.getByRole("button", { name: "Measuring…" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Clear leftovers", { timeout: 20_000 }, () => {
  const open = () => openSheet("Clear leftovers", "Ways to make room");

  it("says on its line only what its button frees, and in the sheet what's left to clear yourself, with the steps behind Details", async () => {
    await openStorage();
    await waitFor(async () => expect((await linesOf("Ways to make room"))[0].textContent).toContain("12 GB"));
    const sheet = await open();
    const yourself = within(sheet.getByRole("list", { name: "Clear yourself" }));
    expect(yourself.getAllByRole("listitem").map((li) => li.querySelector(".row-title > span")?.textContent)).toEqual(["Windows Update files", "Picture previews"]);
    expect(yourself.getByText("4.1 GB")).toBeTruthy();
    fireEvent.click(yourself.getByRole("button", { name: "Details: Windows Update files" }));
    const how = within(yourself.getByRole("list", { name: "How to clear Windows Update files" }));
    expect(how.getAllByRole("listitem")[0].textContent).toMatch(/finish any update that's waiting/);
  });

  // "You can't go back" showed only once Details was open, so it was easy to clear without reading it.
  it("sets apart what can't come back, says what's lost, and leaves it unticked", async () => {
    await openStorage();
    const sheet = await open();
    const gone = within(sheet.getByRole("list", { name: "These can't come back" }));
    expect(gone.getAllByRole("checkbox").map((c) => [c.getAttribute("aria-label"), (c as HTMLInputElement).checked])).toEqual([["Previous version of Windows, 18 GB", false], ["Recycle Bin, 3 GB", false]]);
    expect(gone.getByText("You won't be able to go back to the previous Windows.")).toBeTruthy();
    expect(gone.getByText("Emptied files are gone for good.")).toBeTruthy();
  });

  it("lists games not played in months as uninstalls from their launcher, never as files to delete", async () => {
    await openStorage();
    const sheet = await open();
    fireEvent.click(sheet.getByRole("button", { name: "3 bigger things to check yourself, 321 GB" }));
    const look = within(await sheet.findByRole("list", { name: "Look first" }));
    expect(look.getAllByRole("listitem").map((li) => li.querySelector(".row-title")?.textContent)).toEqual(["Microsoft Flight Simulator", "Red Dead Redemption 2", "Old downloads"]);
    expect(look.getByText("Last played 7 months ago")).toBeTruthy();
    expect(look.getByText("121 GB")).toBeTruthy();
    fireEvent.click(look.getByRole("button", { name: "Details: Red Dead Redemption 2" }));
    expect(within(look.getByRole("list", { name: "How to uninstall Red Dead Redemption 2" })).getByText(/choose Uninstall/)).toBeTruthy();
    expect(look.getAllByText(/rather than deleting its folder/).length).toBeGreaterThan(0);
  });

  it("turns on Storage Sense only through its own card: read first, applied once approved, and in Changes after", async () => {
    const client = await openStorage();
    const before = (await client.changes("demo-atlas")).length;
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on Storage Sense…" }));
    const apply = await screen.findByRole("button", { name: "Turn on" }) as HTMLButtonElement;
    // Nothing has changed yet: the card shows what's there now and waits.
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    expect(await screen.findByText("Storage Sense is on")).toBeTruthy();
    const made = await client.changes("demo-atlas");
    expect(made).toHaveLength(before + 1);
    expect(made[0]).toMatchObject({ by: "you", status: "applied" });
    expect(screen.getByRole("button", { name: /Undo/ })).toBeTruthy();
  });

  it("shows Storage Sense's change on one line, the setting now and after, with the scripts folded away", async () => {
    await openStorage();
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on Storage Sense…" }));
    const region = await screen.findByRole("region", { name: "Storage Sense" });
    const card = within(region);
    await waitFor(() => expect(region.querySelector(".cc-row-change")!.textContent).toBe("Now: Off → , after: On"));
    expect(card.queryByRole("table")).toBeNull();
    expect(card.getByText("Takes effect now")).toBeTruthy();
    expect(card.queryByText("Rig saves the current value first, so you can undo this.")).toBeNull();
    expect(card.getByRole("button", { name: "Not now" })).toBeTruthy();
    // The registry path and the scripts are there to read, behind one closed fold, and no bare warning chip leads.
    const show = card.getByRole("button", { name: "Show what runs" });
    expect(show.getAttribute("aria-expanded")).toBe("false");
    const runs = document.getElementById(show.getAttribute("aria-controls")!)!;
    expect(runs.hidden).toBe(true);
    expect(within(runs).getAllByText(/StorageSense\\Par/).length).toBeGreaterThan(0);
    fireEvent.click(show);
    expect(show.getAttribute("aria-expanded")).toBe("true");
    expect(runs.hidden).toBe(false);
    expect(card.queryByText("Check first")).toBeNull();
  });

  it("says where it works on the website, and offers to ask instead", async () => {
    const client = new DemoClient();
    (client as { cleanupSizes?: unknown }).cleanupSizes = undefined;
    await openStorage(client);
    expect((await linesOf("Ways to make room"))[0].textContent).toContain("Only in the Rig app on Atlas");
    await open();
    expect(await screen.findByText("Rig sees what's safe to clear only in the Rig app on Atlas.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask Rig" })).toBeTruthy();
  });
});
