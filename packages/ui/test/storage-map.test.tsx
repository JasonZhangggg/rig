// The storage map on My PC: each drive split by what fills it, with its health, and what Windows doesn't say.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Inventory } from "@rig/core";

/** A sentence whose figures are set apart as numbers, found by its whole text. */
const whole = (text: string) => (_: string, el: Element | null) => !!el && el.textContent === text && ![...el.children].some((c) => c.textContent === text);

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openStorage(client = new DemoClient()) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return client;
}

/** Opens every drive's What's on it, where the split, the health figures and the move sit. */
function openDetails() {
  for (const b of within(screen.getByRole("list", { name: "Drives" })).getAllByRole("button", { name: "What's on it" })) fireEvent.click(b);
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Storage map", () => {
  it("is titled Storage, since it covers every drive, with each drive's name only on its own card", async () => {
    await openStorage();
    const title = await screen.findByRole("heading", { level: 1 });
    expect(title.textContent).toBe("Storage");
    expect(document.querySelector(".part-kind")).toBeNull();
    const drives = within(screen.getByRole("list", { name: "Drives" }));
    expect(drives.getAllByText("Samsung 990 PRO 2 TB")).toHaveLength(1);
    expect(screen.getAllByText("Samsung 990 PRO 2 TB")).toHaveLength(1);
  });

  it("reads each share of a drive's bar with the arrow keys, its card under the bar", async () => {
    await openStorage();
    const bar = await screen.findByRole("img", { name: /^Samsung 990 PRO 2 TB: / });
    expect(bar.getAttribute("tabindex")).toBe("0");
    const card = () => document.querySelector(".tip")?.textContent;
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(card()).toMatch(/^.+Size[\d.]+ [GT]BShare(\d+%|Under 1%)$/);
    const first = card();
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(card()).not.toBe(first);
    fireEvent.keyDown(bar, { key: "End" });
    expect(card()).toMatch(/^FreeSize/);
    // The card sits under the bar, clear of the drive's own name above it.
    bar.querySelector("[data-on]")!.getBoundingClientRect = () => ({ left: 300, top: 200, width: 100, height: 14, right: 400, bottom: 214, x: 300, y: 200, toJSON: () => ({}) });
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    fireEvent.keyDown(bar, { key: "End" });
    expect(Number.parseFloat((document.querySelector(".tip") as HTMLElement).style.top)).toBeGreaterThan(214);
  });

  it("keeps the title Storage on a laptop with one drive, with that drive's card under it", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    await openStorage();
    const title = await screen.findByRole("heading", { level: 1 });
    expect(title.textContent).toBe("Storage");
    expect(document.querySelector(".part-kind")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Drives" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("opens the storage part on its drives, Windows' drive first", async () => {
    await openStorage();
    expect(screen.getByRole("tab", { name: "Drives", selected: true })).toBeTruthy();
    const drives = within(screen.getByRole("list", { name: "Drives" })).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(drives).toEqual(["Samsung 990 PRO 2 TB", "Seagate BarraCuda 4 TB"]);
    openDetails();
    expect(screen.getByText(/Folders measured 3 hours ago/)).toBeTruthy();
  });

  it("splits each drive by what fills it, naming the biggest things", async () => {
    await openStorage();
    openDetails();
    const c = within(screen.getByRole("list", { name: "What fills Samsung 990 PRO 2 TB" }));
    expect(c.getAllByRole("listitem").map((li) => li.querySelector(".sm-fill-name")?.textContent)).toEqual(["Your files", "Games", "Apps", "Windows", "Page and sleep files", "Other"]);
    expect(c.getByText("Baldur's Gate 3, Counter-Strike 2, Rocket League")).toBeTruthy();
    expect(screen.getByRole("img", { name: /^Seagate BarraCuda 4 TB: Games 1\.7 TB, Your files 64 GB, Other 46 GB, Free 1\.9 TB$/ })).toBeTruthy();
  });

  it("shows each drive's health beside it, and says what Windows doesn't report", async () => {
    await openStorage();
    expect(screen.getAllByText("Healthy")).toHaveLength(2);
    openDetails();
    const ssd = within(screen.getByRole("group", { name: "Health of Samsung 990 PRO 2 TB" }));
    expect(within(screen.getByRole("list", { name: "Drives" })).getByText("98%")).toBeTruthy();
    expect(ssd.getByText("14.2 TB")).toBeTruthy();
    expect(ssd.getByText("3,120 hours, about 4 months")).toBeTruthy();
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
    await openStorage(client);
    const list = within(screen.getByRole("list", { name: "Drives" }));
    expect(list.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Seagate NVMe SSD 960 GB", "Crucial MX500 500 GB"]);
    openDetails();
    const nvme = within(screen.getByRole("group", { name: "Health of Seagate NVMe SSD 960 GB" }));
    expect(nvme.getByText("7.6 TB")).toBeTruthy();
    expect(nvme.getByText("6.8 TB")).toBeTruthy();
    expect(nvme.getByText("42,356 hours, about 4 years 10 months")).toBeTruthy();
    const sata = screen.getByRole("group", { name: "Health of Crucial MX500 500 GB" });
    expect([...sata.querySelectorAll("dt")].map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`)).toEqual([
      "Written so far: 43.2 TB",
      "Powered on: 12,242 hours, about 1 year 5 months",
      "Turned on: 10,305 times",
      "Lost power: 237 times without shutting down",
    ]);
    expect(list.getByText("55%")).toBeTruthy();
    // Nothing it reports is called missing any more.
    expect(screen.queryByText(/Life left: this drive doesn't report it|Hours powered on: not reported/)).toBeNull();
  });

  it("lists every drive beside them in 3D, the one Windows runs from first", async () => {
    await openStorage();
    const drives = within(screen.getByRole("list", { name: "Drives" }));
    expect(drives.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Samsung 990 PRO 2 TB", "Seagate BarraCuda 4 TB"]);
    expect(drives.getAllByText("Healthy")).toHaveLength(2);
  });

  it("measures again in the background, and says so while it runs", async () => {
    await openStorage();
    openDetails();
    fireEvent.click(screen.getByRole("button", { name: "Measure again" }));
    expect(await screen.findByText(/Measuring folders now/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Measuring…" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("counts each drive's free space in the games on it, and offers one game to move to the roomier drive", async () => {
    await openStorage();
    expect(screen.getByText(whole("Room for about 4 more big games"))).toBeTruthy();
    expect(screen.getByText("726 GB free: 4 installs the size of Baldur's Gate 3 (148 GB), with 134 GB to spare.")).toBeTruthy();
    expect(screen.getByText(whole("Room for about 8 more big games"))).toBeTruthy();
    openDetails();
    // Only C: has a roomier drive to move to.
    const move = within(screen.getByRole("list", { name: "Move one thing to D:" }));
    expect(move.getByText("Move Baldur's Gate 3 to D:")).toBeTruthy();
    expect(move.getByText("148 GB, most likely loads slower from a hard drive")).toBeTruthy();
    expect(move.getByText("+1")).toBeTruthy();
    fireEvent.click(move.getByRole("button", { name: "Details: Baldur's Gate 3" }));
    expect(move.getByText(/Move it from the launcher it came from/)).toBeTruthy();
    expect(screen.queryAllByRole("list", { name: /^Move one thing to/ })).toHaveLength(1);
  });
});

describe("Free up space", () => {
  it("lists what's safe to clear under the drives, with what each frees and the steps behind Details", async () => {
    await openStorage();
    const section = within(await screen.findByRole("region", { name: "Free up space" }));
    expect(await section.findByText(whole("You could free about 38 GB"))).toBeTruthy();
    // The total is the card's heading, not a line under a small "Free up space" one.
    expect(section.getByRole("heading", { level: 2 }).textContent).toBe("You could free about 38 GB");
    expect(section.getByRole("button", { name: "3 bigger things to check yourself, 321 GB" })).toBeTruthy();
    const safe = within(section.getByRole("list", { name: "Safe to clear" }));
    expect(safe.getAllByRole("listitem").map((li) => li.querySelector(".row-title > span")?.textContent)).toEqual(["Previous version of Windows", "Temporary files", "Windows Update files"]);
    fireEvent.click(section.getByRole("button", { name: "Show all 7" }));
    expect(safe.getAllByRole("listitem").map((li) => li.querySelector(".row-title > span")?.textContent)).toEqual([
      "Previous version of Windows", "Temporary files", "Windows Update files", "Delivery Optimization files", "Recycle Bin", "Crash reports", "Picture previews",
    ]);
    expect(safe.getByText("18 GB")).toBeTruthy();
    fireEvent.click(safe.getByRole("button", { name: "Details: Previous version of Windows" }));
    const how = within(safe.getByRole("list", { name: "How to clear Previous version of Windows" }));
    expect(how.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Open Settings, then go to System > Storage > Temporary files.", "Tick Previous Windows installation(s), then choose Remove files.",
    ]);
  });

  // "You can't go back" showed only once Details was open, so it was easy to clear without reading it.
  it("says on the row itself when clearing something can't be undone", async () => {
    await openStorage();
    const section = within(await screen.findByRole("region", { name: "Free up space" }));
    fireEvent.click(await section.findByRole("button", { name: "Show all 7" }));
    const rowOf = (title: string) => section.getAllByRole("listitem").find((li) => li.querySelector(".row-title > span")?.textContent === title)!;
    for (const [title, line] of [["Previous version of Windows", /you can't go back to the previous version of Windows/], ["Recycle Bin", /removes them for good/]] as const) {
      const row = within(rowOf(title));
      expect(row.getByText("No undo")).toBeTruthy();
      expect(row.getByText(line).closest("[hidden]")).toBeNull();
    }
    expect(within(rowOf("Temporary files")).queryByText("No undo")).toBeNull();
  });

  it("lists games not played in months as uninstalls from their launcher, never as files to delete", async () => {
    await openStorage();
    fireEvent.click(await screen.findByRole("button", { name: "3 bigger things to check yourself, 321 GB" }));
    const look = within(await screen.findByRole("list", { name: "Look first" }));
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
    expect(await screen.findByText("Rig sees what's safe to clear only in the Rig app on Atlas.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask Rig" })).toBeTruthy();
  });
});
