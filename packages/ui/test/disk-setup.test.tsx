// A new drive on the storage map: Windows sees it but it isn't set up, so its box says so with an empty dashed bar and
// one button. The dialog takes the letter, name and file system first, then shows Rig's red card for exactly those, and
// once it ran the drive shows like any other, with its letter and free space.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openStorage(client = new DemoClient({ newDrive: true })) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return client;
}

/** The new drive's box on the map. */
const newDrive = async () => {
  const group = await screen.findByRole("group", { name: /: new drive, not set up yet$/ }, { timeout: 4000 });
  return { group, box: group.closest("li")! };
};

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Setting up a new drive", () => {
  it("shows a drive Windows sees but that isn't set up as a new drive, with its size, model and slot and one main button", async () => {
    await openStorage();
    const { group, box } = await newDrive();
    const row = within(box);
    // Its model with its size, then how it connects and where it sits, like every drive.
    expect(row.getByRole("heading", { name: "Samsung 990 EVO Plus 1 TB" })).toBeTruthy();
    expect(box.querySelector(".sm-cap")!.textContent).toBe("M.2 NVMe SSD, slot M2_2");
    expect(within(group).getByText("New drive, not set up yet")).toBeTruthy();
    expect(within(group).getByRole("img", { name: "932 GB, not set up" })).toBeTruthy();
    expect(within(group).getByText(/has no drive letter, so File Explorer doesn't show it/)).toBeTruthy();
    const go = within(group).getByRole("button", { name: "Set up this drive…" });
    expect(go.className).toBe("btn primary sm");
    // No space bar, no room in games and no What's on it: there's nothing on it yet.
    expect(row.queryByRole("button", { name: "What's on it" })).toBeNull();
    expect(box.querySelector(".sm-bar")).toBeNull();
    const facts = within(box.querySelector<HTMLElement>(".sm-facts")!);
    expect(facts.getByText("Size").nextElementSibling!.textContent).toBe("932 GB");
    expect(facts.getByText("Drive letter").nextElementSibling!.textContent).toBe("None yet");
    // The page's line counts only drives that are set up, and names the new one.
    expect(await screen.findByText(/, a new drive to set up$/)).toBeTruthy();
  }, 20_000);

  it("takes the letter, name and file system first, with the drive as File Explorer will show it", async () => {
    await openStorage();
    const { group } = await newDrive();
    fireEvent.click(within(group).getByRole("button", { name: "Set up this drive…" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Set up Samsung/ }));
    const letter = dialog.getByLabelText("Drive letter") as HTMLSelectElement;
    // C: and D: are in use on Atlas, so E: is first.
    expect(letter.value).toBe("E");
    expect([...letter.options].slice(0, 2).map((o) => o.textContent)).toEqual(["E:", "F:"]);
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("Data");
    const ntfs = dialog.getByRole("radio", { name: /NTFS/ }) as HTMLInputElement;
    expect(ntfs.checked).toBe(true);
    expect(dialog.getByText("Best for a drive that stays in this PC: games, apps and big files.")).toBeTruthy();
    expect(dialog.getByText("For a drive you move between PCs or to a Mac. Some games won't install on it.")).toBeTruthy();
    expect(dialog.getByRole("img", { name: "In File Explorer: Data (E:), 932 GB free" })).toBeTruthy();
    // Each choice shows straight away on the tile.
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Games" } });
    fireEvent.change(letter, { target: { value: "G" } });
    expect(dialog.getByRole("img", { name: "In File Explorer: Games (G:), 932 GB free" })).toBeTruthy();
    // exFAT takes shorter names, so a long one is cut to fit.
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "My big games drive" } });
    fireEvent.click(dialog.getByRole("radio", { name: /exFAT/ }));
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("My big game");
    // A name Windows refuses says why and can't go on.
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "C:stuff" } });
    expect(dialog.getByRole("alert").textContent).toMatch(/but not " \* \/ : < > \? \\ or \|/);
    expect((dialog.getByRole("button", { name: "Review" }) as HTMLButtonElement).disabled).toBe(true);
  }, 20_000);

  it("shows Rig's red card for those choices, with what it checked, and sets the drive up once approved", async () => {
    const client = await openStorage();
    const { group } = await newDrive();
    fireEvent.click(within(group).getByRole("button", { name: "Set up this drive…" }));
    const dialogEl = await screen.findByRole("dialog", { name: /^Set up Samsung/ });
    const dialog = within(dialogEl);
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Games" } });
    fireEvent.click(dialog.getByRole("button", { name: "Review" }));
    const card = within(await dialog.findByRole("region", { name: "Sets up Disk 2 as a new drive" }));
    // The red card: what can't be undone first, in Rig's own words for this op.
    expect(card.getByText("This sets up the drive from empty, and there's nothing to undo.")).toBeTruthy();
    // What changes, read by the helper: the drive as it is now and as it will be.
    await card.findByRole("list", { name: "What Rig checked on Disk 2" }, { timeout: 4000 });
    expect(card.getByRole("list", { name: "What changes" }).textContent).toBe("Disk 2:Not set up→ changed to E: Games, NTFS");
    expect(within(card.getByRole("list", { name: "What Rig checked on Disk 2" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Never set up: no partitions and no file system of any kind",
      "Not the drive Windows starts from",
      "The drive you picked: serial S7U4NJ0X402183R",
      "932 GB, the size Windows reported",
    ]);
    // What Rig checked sits with the risk and the undo, not folded under Technical details.
    expect(card.getByRole("list", { name: "What Rig checked on Disk 2" }).closest("details")).toBeNull();
    expect(card.getByText("Rig checks all of this again right before it runs.")).toBeTruthy();
    expect(card.getByText("Nothing to undo: the drive was empty. To start over, Windows' Disk Management can delete the partition.")).toBeTruthy();
    // Apply needs the tick and the word.
    const go = card.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(card.getByRole("checkbox", { name: "This is the new drive I put in: Samsung SSD 990 EVO Plus 1TB." }));
    fireEvent.change(card.getByLabelText(/^Type set up/), { target: { value: "set up" } });
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    expect(await dialog.findByText("Disk 2 is now E: Games, NTFS, with 931 GB free. It shows in File Explorer.", {}, { timeout: 4000 })).toBeTruthy();
    expect(dialog.queryByRole("button", { name: /Undo/ })).toBeNull();
    expect(dialog.queryByRole("button", { name: "Change choices" })).toBeNull();
    // The dialog's own line under its title says so too.
    expect(dialog.getByText("Disk 2 · 932 GB · set up")).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ by: "you", status: "applied", tier: 3, why: "You chose to set up a new drive from the storage map." });
    // Closed, the map shows it as a drive like the others: its letter and free space, and nothing new left.
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: /new drive, not set up yet/ })).toBeNull());
    const box = screen.getByRole("heading", { name: /990 EVO Plus/ }).closest("li")!;
    expect(box.querySelector(".sm-cap")!.textContent).toMatch(/E: Games/);
    expect(box.querySelector(".sm-room")!.textContent).toBe("931 GB free");
    expect(screen.queryByText(/a new drive to set up/)).toBeNull();
  }, 20_000);

  it("goes back to the choices from the card, and the card follows them", async () => {
    await openStorage();
    const { group } = await newDrive();
    fireEvent.click(within(group).getByRole("button", { name: "Set up this drive…" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Set up Samsung/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Review" }));
    await dialog.findByRole("region", { name: "Sets up Disk 2 as a new drive" });
    fireEvent.click(dialog.getByRole("button", { name: "Change choices" }));
    fireEvent.click(dialog.getByRole("radio", { name: /exFAT/ }));
    fireEvent.change(dialog.getByLabelText("Drive letter"), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: "Review" }));
    const card = within(await dialog.findByRole("region", { name: "Sets up Disk 2 as a new drive" }));
    await waitFor(() => expect(card.getByRole("list", { name: "What changes" }).textContent).toBe("Disk 2:Not set up→ changed to Next free letter, Data, exFAT"));
    expect(card.getByText(/^exFAT: For a drive you move between PCs/)).toBeTruthy();
  }, 20_000);

  it("says where to set it up when this isn't the Rig app on that PC", async () => {
    const client = new DemoClient({ newDrive: true });
    (client as { previewStep?: unknown }).previewStep = undefined;
    await openStorage(client);
    const { group } = await newDrive();
    expect(within(group).getByText("Set it up in the Rig app on Atlas.")).toBeTruthy();
    expect(within(group).queryByRole("button", { name: "Set up this drive…" })).toBeNull();
  }, 20_000);
});
