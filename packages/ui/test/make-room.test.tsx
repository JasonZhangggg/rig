// Moving things to another drive, from Storage: what can move off a nearly full drive, biggest first, each with its size
// and its button; a folder moved on Rig's own card with its progress, before and after, and Undo; a game's
// launcher steps; a folder kept in OneDrive sent to OneDrive.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { closeSheet, linesOf, openSheet } = await import("./storage-sheet");

async function openStorage(client = new DemoClient({ atlasFull: true })) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return client;
}

const panel = async () => { await openSheet(/^Move things to/, "Ways to make room"); return within(await screen.findByRole("region", { name: "Move things off C:" })); };
/** What the sheet leads with. */
const lead = () => document.querySelector(".mr .st-big")!.textContent;
/** Each row as a person reads it: name and size. */
const rowsOf = (p: ReturnType<typeof within>) =>
  p.getAllByRole("listitem").map((li: HTMLElement) => [li.querySelector(".mr-name b")!.textContent, li.querySelector(".mr-gb")!.textContent].join(" · "));
const rowOf = (p: ReturnType<typeof within>, name: string) => within(p.getAllByRole("listitem").find((li: HTMLElement) => li.querySelector(".mr-name b")!.textContent === name)!);

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Move things to another drive", { timeout: 20_000 }, () => {
  it("lists what can move off Atlas's nearly full C:, biggest first, each with its size and the drive with room", async () => {
    await openStorage();
    const p = await panel();
    expect(screen.getByRole("heading", { name: "C: is nearly full: 58 GB left" })).toBeTruthy();
    expect(lead()).toBe("58 GB free on C:, 1.9 TB on D:");
    await waitFor(() => expect(rowsOf(p)[0]).toBe("Videos · 412 GB"));
    expect(rowsOf(p)).toEqual([
      "Videos · 412 GB", "Downloads · 318 GB", "Baldur's Gate 3 · 148 GB", "Projects · 140 GB", "Starfield · 125 GB",
      "Pictures · 96 GB", "Counter-Strike 2 · 61 GB", "Fortnite · 52 GB", "Documents · 41 GB", "Music · 6.2 GB",
    ]);
    // Rig moves the person's folders itself; games and other folders get the steps.
    expect(rowOf(p, "Downloads").getByRole("button", { name: /^Move .+…$/ })).toBeTruthy();
    expect(rowOf(p, "Baldur's Gate 3").getByRole("button", { name: /^How to move / })).toBeTruthy();
    expect(rowOf(p, "Baldur's Gate 3").getByText("Game in Steam")).toBeTruthy();
    expect(rowOf(p, "Downloads").getByText("C:\\Users\\Alex\\Downloads")).toBeTruthy();
  });

  it("says nothing is full when the drive has room, and still offers to move things to the roomier one", async () => {
    await openStorage(new DemoClient());
    await waitFor(async () => expect((await linesOf("Ways to make room")).length).toBeGreaterThan(1));
    expect(screen.getByRole("heading", { name: "Make room" })).toBeTruthy();
    expect(screen.queryByText(/nearly full|getting full/)).toBeNull();
    const p = await panel();
    expect(lead()).toBe("726 GB free on C:, 1.9 TB on D:");
    // A game that would leave an SSD for a hard drive says what that costs.
    fireEvent.click(rowOf(p, "Baldur's Gate 3").getByRole("button", { name: /^How to move / }));
    expect(rowOf(p, "Baldur's Gate 3").getByText(/most likely loads slower from D:, a hard drive/)).toBeTruthy();
  });

  it("moves Downloads to D: on Rig's card, showing both drives before and after, then puts it back with Undo", async () => {
    DemoClient.pace = 0;
    await openStorage();
    const p = await panel();
    await waitFor(() => expect(rowOf(p, "Downloads").getByRole("button", { name: /^Move .+…$/ })).toBeTruthy());
    fireEvent.click(rowOf(p, "Downloads").getByRole("button", { name: /^Move .+…$/ }));
    const row = rowOf(p, "Downloads");
    const shift = within(row.getByRole("group", { name: "Before and after" }));
    expect(shift.getByText("C:").parentElement!.textContent).toBe("C:58 GB free→then376 GB free");
    expect(shift.getByText("D:").parentElement!.textContent).toBe("D:1.9 TB free→then1.6 TB free");
    expect(await row.findByText("Moves Downloads to D:")).toBeTruthy();
    // Where it is and where it goes, once: one row of the change list, not the same paths again as separate lines.
    const changes = await row.findByRole("list", { name: "What changes" });
    await waitFor(() => expect(within(changes).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Downloads folder:C:\\Users\\Alex\\Downloads→ changed to D:\\Users\\Alex\\Downloads"]));
    expect(row.queryByText("Now in")).toBeNull();
    fireEvent.click(await row.findByRole("button", { name: "Show what runs" }));
    const go = row.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    expect(await row.findByText("Downloads now lives on D:. Windows, File Explorer and your apps use the new place.")).toBeTruthy();
    // The result leads with the drives, short enough to read at a glance, not two paths cut short.
    expect(document.querySelector(".cc-readback-pair")!.textContent).toBe("DownloadsC:→ changed to D:");
    // The drive got its room back, and the panel stays open with the result.
    await waitFor(() => expect(lead()).toMatch(/^376 GB free on C:/));
    fireEvent.click(row.getByRole("button", { name: "Undo" }));
    expect(await row.findByText("Downloads is back on C:.")).toBeTruthy();
    await waitFor(() => expect(lead()).toMatch(/^58 GB free on C:/));
  }, 20_000);

  it("shows how far the copy has come while it runs", async () => {
    DemoClient.pace = 0.4;
    await openStorage();
    DemoClient.pace = 0;
    const p = await panel();
    await waitFor(() => expect(rowOf(p, "Videos").getByRole("button", { name: /^Move .+…$/ })).toBeTruthy(), { timeout: 4000 });
    fireEvent.click(rowOf(p, "Videos").getByRole("button", { name: /^Move .+…$/ }));
    const row = rowOf(p, "Videos");
    fireEvent.click(await row.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
    const go = row.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    DemoClient.pace = 0.4;
    fireEvent.click(go);
    const bar = await row.findByRole("progressbar", { name: "Copying Videos to D:" });
    await waitFor(() => expect(Number(bar.getAttribute("aria-valuenow"))).toBeGreaterThan(0), { timeout: 3000 });
    expect(row.getByText(/^[\d.]+ GB of 412 GB$/)).toBeTruthy();
    expect(await row.findByText(/^Videos now lives on D:/, {}, { timeout: 4000 })).toBeTruthy();
    expect(row.queryByRole("progressbar")).toBeNull();
  });

  // A big folder can take an hour, which is too long to hold the whole app behind a sheet.
  it("goes on with the sheet closed, says so on the page, and shows how it went once it's opened again", async () => {
    await openStorage();
    const p = await panel();
    await waitFor(() => expect(rowOf(p, "Videos").getByRole("button", { name: /^Move .+…$/ })).toBeTruthy(), { timeout: 4000 });
    fireEvent.click(rowOf(p, "Videos").getByRole("button", { name: /^Move .+…$/ }));
    fireEvent.click(await rowOf(p, "Videos").findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
    const go = rowOf(p, "Videos").getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    DemoClient.pace = 0.4;
    fireEvent.click(go);
    await rowOf(p, "Videos").findByRole("progressbar", { name: "Copying Videos to D:" });
    closeSheet();
    expect(screen.queryByRole("dialog")).toBeNull();
    const line = async () => (await linesOf("Ways to make room"))[1].textContent;
    expect(await line()).toMatch(/Working on it…/);
    await waitFor(async () => expect(await line()).toMatch(/Done\. See how it went/), { timeout: 6000 });
    const again = await openSheet(/^Move things to/, "Ways to make room");
    expect(again.getByText(/^Videos now lives on D:/)).toBeTruthy();
    expect(again.getByRole("button", { name: "Undo" })).toBeTruthy();
    closeSheet();
    await waitFor(async () => expect(await line()).not.toMatch(/Done/));
  }, 20_000);

  it("sends a folder kept in OneDrive to OneDrive's own settings", async () => {
    await openStorage();
    const p = await panel();
    await waitFor(() => expect(rowOf(p, "Documents").getByText("In OneDrive")).toBeTruthy());
    fireEvent.click(rowOf(p, "Documents").getByRole("button", { name: /^How to move / }));
    expect(rowOf(p, "Documents").getByText(/open OneDrive from the taskbar, choose Settings, then Sync and backup, Manage backup/)).toBeTruthy();
    expect(rowOf(p, "Documents").queryByText("Moves Documents to D:")).toBeNull();
  });

  it("gives a Steam game Steam's own Move, with the shortcut to its storage page, and never moves it itself", async () => {
    await openStorage();
    const p = await panel();
    fireEvent.click(rowOf(p, "Baldur's Gate 3").getByRole("button", { name: /^How to move / }));
    const row = rowOf(p, "Baldur's Gate 3");
    const steps = row.getByRole("list", { name: "Move Baldur's Gate 3 with Steam" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)[2]).toBe("Pick the drive Baldur's Gate 3 is on, tick Baldur's Gate 3, and choose Move.");
    expect(row.getByText(/steam:\/\/open\/storage/)).toBeTruthy();
    expect(row.queryByRole("button", { name: "Show what runs" })).toBeNull();
    fireEvent.click(row.getByRole("button", { name: /^Close/ }));
    expect(rowOf(p, "Baldur's Gate 3").queryByRole("list")).toBeNull();
  });

  it("gives Windows' own Location steps where Rig can't move folders from here", async () => {
    const client = new DemoClient({ atlasFull: true });
    (client as { knownFolders?: unknown }).knownFolders = undefined;
    await openStorage(client);
    const p = await panel();
    fireEvent.click(rowOf(p, "Downloads").getByRole("button", { name: /^How to move / }));
    const steps = rowOf(p, "Downloads").getByRole("list", { name: "Move Downloads with Windows" });
    expect(within(steps).getAllByRole("listitem")[1].textContent).toBe("Open the Location tab and choose Move.");
  });
});
