// Making room for real, on the storage map: the places Rig clears itself as tiles with ticks, Windows' caches on one
// amber card and what can't come back on red cards of their own; the biggest folders and files below the top level, sent
// to the Recycle Bin with Undo; and duplicates, newest kept.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { squarify, agoWords } from "../src/pages/drives/Biggest";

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

const region = async (name: string) => within(await screen.findByRole("region", { name }, { timeout: 5000 }));
const tiles = (r: ReturnType<typeof within>) => within(r.getByRole("list", { name: "What Rig can clear" }));
const tileTitles = (r: ReturnType<typeof within>) => tiles(r).getAllByRole("listitem").map((li) => li.querySelector(".cl-tile-top b")?.textContent);

/** Opens Show what runs on a card, types its word when it's red, waits for Apply to wake up, and presses it. */
async function apply(name: string) {
  const card = within(screen.getByRole("region", { name }));
  const first = await card.findByRole("button", { name: /^(Show what runs|Apply)$/ }, { timeout: 4000 });
  if (first.textContent === "Show what runs") fireEvent.click(first);
  const word = card.queryByText(/to turn on Apply/);
  if (word) fireEvent.change(await card.findByLabelText(/to turn on Apply/), { target: { value: word.querySelector("b")!.textContent! } });
  // Apply wakes up half a second after it shows; press it once it does, and wait for the card to say it ran.
  await waitFor(() => {
    const now = within(screen.getByRole("region", { name }));
    const go = now.queryByRole("button", { name: "Apply" }) as HTMLButtonElement | null;
    if (go && !go.disabled) fireEvent.click(go);
    expect(now.queryByText("Applied")).toBeTruthy();
  }, { timeout: 6000 });
}

vi.setConfig({ testTimeout: 20_000 });
/** A card by its name, found again each time: it's drawn anew once it ran. */
const cardOf = (name: string) => within(screen.getByRole("region", { name }));

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Free up space, cleared by Rig", () => {
  it("leads with what Rig can free and C:'s free space now and after, and shows each place as a tile with a tick", async () => {
    await openStorage();
    const fs = await region("Free up space");
    expect(await fs.findByText((_, el) => el?.classList.contains("fs-big") === true && el.textContent === "Rig can free about 33 GB")).toBeTruthy();
    expect(fs.getByText("C: has 726 GB free.")).toBeTruthy();
    expect(fs.getByRole("img", { name: "C: 726 GB free now, 738 GB free once the ticked places are cleared" })).toBeTruthy();
    expect(tileTitles(fs)).toEqual(["Temporary files", "Delivery Optimization files", "Crash reports", "Old versions of updates", "Previous version of Windows", "Recycle Bin"]);
    // Windows' caches are ticked and say they come back; what can't come back says so in red, unticked.
    const box = (name: RegExp) => fs.getByRole("checkbox", { name }) as HTMLInputElement;
    expect(box(/^Temporary files, 6 GB/).checked).toBe(true);
    expect(box(/^Old versions of updates, Windows works it out/).checked).toBe(true);
    expect(box(/^Previous version of Windows, 18 GB/).checked).toBe(false);
    expect(box(/^Recycle Bin, 3 GB/).checked).toBe(false);
    expect(fs.getAllByText("No undo: Windows makes these again")).toHaveLength(4);
    expect(fs.getByText("Can't come back: you won't be able to go back to the previous Windows.")).toBeTruthy();
    expect(fs.getByText("Can't come back: emptied files are gone for good.")).toBeTruthy();
    expect(fs.getByRole("button", { name: "Clear 4 places, 12 GB…" })).toBeTruthy();
    // What Windows still uses stays steps the person follows.
    const yourself = within(fs.getByRole("list", { name: "Clear yourself" }));
    expect(yourself.getAllByRole("listitem").map((li) => li.querySelector(".row-title > span")?.textContent)).toEqual(["Windows Update files", "Picture previews"]);
  });

  it("clears Windows' caches on one amber card, then C: has the room and the tiles read again", async () => {
    const client = await openStorage();
    const fs = await region("Free up space");
    fireEvent.click(await fs.findByRole("button", { name: "Clear 4 places, 12 GB…" }));
    const AMBER = "Clears 4 of Windows' places";
    await screen.findByRole("region", { name: AMBER });
    // Nothing ran yet: the card shows each place now and waits for the person.
    expect(await cardOf(AMBER).findByText("Temporary files:")).toBeTruthy();
    expect(cardOf(AMBER).getByText(/ticks these in Windows' own Disk Cleanup/)).toBeTruthy();
    expect(cardOf(AMBER).getByText(/Windows makes these again as it needs them/)).toBeTruthy();
    const before = (await client.changes("demo-atlas")).length;
    await new Promise((r) => setTimeout(r, 50));
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await apply(AMBER);
    expect(cardOf(AMBER).getByText(/Windows cleared temporary files, Delivery Optimization files, crash reports and old versions of updates\. That freed about 12 GB\./)).toBeTruthy();
    expect(cardOf(AMBER).queryByRole("button", { name: /^Undo/ })).toBeNull();
    const made = await client.changes("demo-atlas");
    expect(made).toHaveLength(before + 1);
    expect(made[0]).toMatchObject({ by: "you", status: "applied", tier: 2, why: "You chose to clear these from the storage map's Free up space." });
    await waitFor(() => expect(tileTitles(fs)).toEqual(["Temporary files", "Old versions of updates", "Previous version of Windows", "Recycle Bin"]));
    await waitFor(() => expect(fs.getByText("C: has 739 GB free.")).toBeTruthy());
  });

  it("puts the previous Windows and the Recycle Bin each on a red card of its own, with the typed word and no undo", async () => {
    await openStorage();
    const fs = await region("Free up space");
    for (const t of [/^Temporary files/, /^Delivery Optimization files/, /^Crash reports/, /^Old versions of updates/, /^Previous version of Windows/, /^Recycle Bin/]) fireEvent.click(await fs.findByRole("checkbox", { name: t }));
    fireEvent.click(fs.getByRole("button", { name: "Clear 2 places, 21 GB…" }));
    const old = within(await screen.findByRole("region", { name: "Removes the previous version of Windows" }));
    const bin = within(await screen.findByRole("region", { name: "Empties the Recycle Bin" }));
    const BIN = "Empties the Recycle Bin";
    expect(screen.queryByRole("region", { name: /of Windows' places/ })).toBeNull();
    expect(await old.findByText("This removes your previous Windows, and you can't go back to it.")).toBeTruthy();
    expect(await bin.findByText("This empties the Recycle Bin, and what's in it is gone for good.")).toBeTruthy();
    expect(fs.getAllByText(/can't come back, so Rig asks about it by itself/)).toHaveLength(2);
    await apply(BIN);
    expect(cardOf(BIN).getByText("The Recycle Bin is empty. Its space is free again.")).toBeTruthy();
    await waitFor(() => expect(tileTitles(fs)).not.toContain("Recycle Bin"));
  });
});

describe("Biggest on this drive", () => {
  it("maps what fills C: and opens folders below the top level, down to the files", async () => {
    await openStorage();
    const big = await region("Biggest on this drive");
    const list = () => within(big.getByRole("list", { name: /^What's in / }));
    await waitFor(() => expect(list().getAllByRole("listitem").length).toBeGreaterThan(3), { timeout: 4000 });
    expect(big.getByRole("img", { name: /^Map of C:/ })).toBeTruthy();
    // Windows' own folders are there to see, never to tick.
    expect(list().getByRole("button", { name: "Open Windows" })).toBeTruthy();
    expect(list().queryByRole("checkbox", { name: "Pick Windows" })).toBeNull();
    expect(list().getByText("pagefile.sys").closest("li")!.textContent).toContain("Windows' or an app's: Rig leaves it");
    fireEvent.click(list().getByRole("button", { name: "Open Users" }));
    fireEvent.click(await big.findByRole("button", { name: "Open Alex" }));
    fireEvent.click(await big.findByRole("button", { name: "Open Videos" }));
    fireEvent.click(await big.findByRole("button", { name: "Open OBS" }));
    expect(await big.findByRole("list", { name: "What's in OBS" })).toBeTruthy();
    expect(list().getByText("2024-08-14 19-02-55.mkv")).toBeTruthy();
    expect(within(big.getByRole("list", { name: "Where you are" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["C:", "Users", "Alex", "Videos", "OBS"]);
    expect(list().getByText("2024-08-14 19-02-55.mkv").closest("li")!.textContent).toMatch(/changed (a year|1 year) ago/);
    // Back up by the breadcrumb.
    fireEvent.click(within(big.getByRole("list", { name: "Where you are" })).getByRole("button", { name: "Alex" }));
    expect(await big.findByRole("button", { name: "Open Downloads" })).toBeTruthy();
  });

  it("sends picked files to the Recycle Bin on Rig's amber card, and Put back returns them", async () => {
    const client = await openStorage();
    const big = await region("Biggest on this drive");
    const list = () => within(big.getByRole("list", { name: /^What's in / }));
    fireEvent.click(await big.findByRole("button", { name: "Open Users" }, { timeout: 4000 }));
    fireEvent.click(await big.findByRole("button", { name: "Open Alex" }));
    fireEvent.click(await big.findByRole("button", { name: "Open Downloads" }));
    fireEvent.click(await big.findByRole("checkbox", { name: "Pick Steam-backup-BG3.zip" }));
    fireEvent.click(list().getByRole("checkbox", { name: "Pick Win11_24H2_English_x64 (1).iso" }));
    fireEvent.click(big.getByRole("button", { name: "Send 2 to the Recycle Bin, 37 GB…" }));
    const SEND = "Sends 2 items to the Recycle Bin";
    expect(await within(await screen.findByRole("region", { name: SEND })).findByText("In their folders")).toBeTruthy();
    expect(cardOf(SEND).getByText(/The space comes back once the Recycle Bin is emptied/)).toBeTruthy();
    await apply(SEND);
    expect(cardOf(SEND).getByText("In the Recycle Bin now. The space comes back once you empty it.")).toBeTruthy();
    await waitFor(() => expect(list().queryByText("Steam-backup-BG3.zip")).toBeNull());
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Sent 2 items to the Recycle Bin", tier: 2 });
    fireEvent.click(cardOf(SEND).getByRole("button", { name: /^Put back/ }));
    await waitFor(() => expect(cardOf(SEND).getByText("They're back where they were.")).toBeTruthy());
    await waitFor(() => expect(list().getByText("Steam-backup-BG3.zip")).toBeTruthy());
  });

  it("finds duplicates with the newest copy kept and the extra copies ticked", async () => {
    await openStorage();
    const big = await region("Biggest on this drive");
    fireEvent.click(await big.findByRole("button", { name: "Find duplicates" }, { timeout: 4000 }));
    const sets = within(await big.findByRole("list", { name: "Sets of duplicates" }));
    expect(big.getByText("4 sets, 50 GB in extra copies")).toBeTruthy();
    const wedding = within(sets.getByRole("list", { name: "Copies of wedding-highlights.mp4" }));
    expect(wedding.getByText("Keep (newest)")).toBeTruthy();
    const ticks = wedding.getAllByRole("checkbox") as HTMLInputElement[];
    expect(ticks.map((t) => t.checked)).toEqual([true, true]);
    expect(big.getByRole("button", { name: "Send 6 copies to the Recycle Bin, 50 GB…" })).toBeTruthy();
  });
});

describe("the map's own sums", () => {
  it("gives each block an area in proportion to its size, filling the box", () => {
    const boxes = squarify([60, 30, 10], 100, 50);
    const area = (i: number) => { const b = boxes.find((x) => x.i === i)!; return b.w * b.h; };
    expect(Math.round(area(0))).toBe(3000);
    expect(Math.round(area(1))).toBe(1500);
    expect(Math.round(area(2))).toBe(500);
    expect(squarify([0, 0], 100, 50)).toEqual([]);
  });

  it("says when a file last changed in plain words", () => {
    const now = Date.UTC(2026, 11, 21);
    expect(agoWords(now - 3 * 864e5, now)).toBe("3 days ago");
    expect(agoWords(now - 100 * 864e5, now)).toBe("3 months ago");
    expect(agoWords(now - 800 * 864e5, now)).toBe("2 years ago");
  });
});
