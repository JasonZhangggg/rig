// Restore points on the Safety tab: the timeline with what made each one, the space they use, Make one now, Turn on
// System Protection where it's off, and Roll back, which gives the steps first and only opens Windows' own window.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openSafety(pc = "demo-atlas", client = new DemoClient()) {
  localStorage.setItem("rig.pc", pc);
  location.hash = "safety";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

const section = async () => within((await screen.findByRole("heading", { level: 2, name: "Restore points" }, { timeout: 4000 })).closest("section")!);
const items = async () => within(await screen.findByRole("list", { name: "Restore points, newest first" })).getAllByRole("listitem");

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Restore points", () => {
  it("lists each restore point by when and what made it, with the space they use, and links Rig's own to its change", async () => {
    await openSafety();
    const s = await section();
    expect(s.getByText("System Protection on for C:")).toBeTruthy();
    expect(s.getByText("Uses 4.6 GB")).toBeTruthy();
    expect(s.getByText("of up to 93 GB (5% of C:)")).toBeTruthy();
    expect(s.getByRole("meter", { name: "Space for restore points" }).getAttribute("aria-valuenow")).toBe("5");
    const rows = await items();
    expect(rows.map((r) => r.querySelector(".rp-src")?.textContent)).toEqual(["Windows Update", "Driver install", "Windows checkpoint", "Rig"]);
    expect(rows.map((r) => r.querySelector(".rp-name")?.textContent)).toEqual(["Windows Modules Installer", "Installed Realtek USB Audio 6.3.9600.2355", "Scheduled Checkpoint", "Rig: before a change"]);
    // Within a week a point is named by its weekday and time, then by its date.
    expect(rows[0].querySelector(".rp-when")?.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}:\d{2}\s[AP]M$/);
    expect(rows[3].querySelector(".rp-when")?.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}(, \d{4})? \d{1,2}:\d{2}\s[AP]M$/);
    // Each was made at its own time of day, as on a real PC.
    const clocks = rows.map((r) => r.querySelector(".rp-when")?.textContent?.slice(-5));
    expect(new Set(clocks).size).toBe(4);
    expect(s.getByText("4 restore points, newest first")).toBeTruthy();
    // Rig's own is marked as Rig's; Make one now is the section's one main action.
    expect(rows[3].querySelector(".rp-src")?.getAttribute("data-source")).toBe("rig");
    expect(rows[3].querySelector(".rp-src svg")).toBeTruthy();
    expect(s.getByRole("button", { name: "Make one now…" }).className).toContain("primary");
    // Rig's own restore point opens the change it was made before.
    const link = within(rows[3]).getByRole("button", { name: /^Before: / });
    fireEvent.click(link);
    await waitFor(() => expect(location.hash).toBe("#changes"));
  }, 20_000);

  it("makes one now on a card that says there's nothing to undo, then puts it on top and says when the next can be made", async () => {
    const client = await openSafety();
    const before = (await client.changes("demo-atlas")).length;
    const s = await section();
    const newest = (await items())[0].querySelector(".rp-when")!.textContent!;
    fireEvent.click(s.getByRole("button", { name: "Make one now…" }));
    // While the card shows, the button closes it.
    expect(s.getByRole("button", { name: "Close" }).getAttribute("aria-expanded")).toBe("true");
    const region = await screen.findByRole("region", { name: "Make a restore point now" }, { timeout: 4000 });
    const card = within(region);
    // The card's newest restore point is the top of the list, to the minute.
    await waitFor(() => expect(region.querySelector(".cc-values")?.textContent).toContain(newest));
    expect(await card.findByText("Nothing to undo: it changes no setting. Windows deletes old restore points by itself as their space runs out.", {}, { timeout: 4000 })).toBeTruthy();
    // Reading first changed nothing.
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await apply(card);
    expect(await s.findByText(/^Windows made a restore point: Today \d{1,2}:\d{2}\s[AP]M\. It's at the top of the list/, {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(async () => expect((await items())[0].querySelector(".rp-when")?.textContent).toMatch(/^Today \d{1,2}:\d{2}\s[AP]M$/));
    const top = (await items())[0];
    expect(top.querySelector(".rp-src")?.textContent).toBe("Rig");
    expect(top.querySelector(".rp-name")?.textContent).toBe("Rig: made from the Safety tab");
    // Windows makes at most one a day, so Rig says when instead of offering a button that would do nothing.
    expect(s.queryByRole("button", { name: "Make one now…" })).toBeNull();
    expect(s.getByText(/^Windows made one today \d{1,2}:\d{2}\s[AP]M and makes at most one a day, so a new one can be made from tomorrow \d{1,2}:\d{2}\s[AP]M\./)).toBeTruthy();
    const made = await client.changes("demo-atlas");
    expect(made).toHaveLength(before + 1);
    expect(made[0]).toMatchObject({ title: "Made a restore point", by: "you", status: "applied" });
    expect(s.queryByRole("button", { name: /Undo/ })).toBeNull();
    // Making one changed no setting, so it stands before no change: the older Rig point still lists only its own.
    const rows = await items();
    expect(within(rows[0]).queryByRole("button", { name: /^Before: / })).toBeNull();
    expect(within(rows[4]).getAllByRole("button", { name: /^Before: / }).map((b) => b.textContent)).toEqual(["Before: Widgets off"]);
  }, 20_000);

  it("turns on System Protection where it's off, showing Off before On and how to turn it off again", async () => {
    await openSafety("demo-comet");
    const s = await section();
    expect(s.getByText("System Protection off for C:")).toBeTruthy();
    expect(s.getByText("No restore points: Windows makes none while System Protection is off for C:.")).toBeTruthy();
    expect(s.queryByRole("button", { name: "Make one now…" })).toBeNull();
    fireEvent.click(s.getByRole("button", { name: "Turn on System Protection…" }));
    const region = await screen.findByRole("region", { name: "Turn on System Protection" }, { timeout: 4000 });
    const card = within(region);
    await waitFor(() => expect(region.querySelector(".cc-values")?.textContent).toMatch(/^Off→ changed to On$/));
    expect(await card.findByText(/^Rig won't turn it off again: turning System Protection off deletes every restore point/, {}, { timeout: 4000 })).toBeTruthy();
    await apply(card);
    // The card shows what happened in place of its buttons.
    expect(await s.findByText(/^System Protection is on for C:\./, {}, { timeout: 4000 })).toBeTruthy();
    expect(await s.findByText("System Protection on for C:", {}, { timeout: 4000 })).toBeTruthy();
    expect(s.getByRole("button", { name: "Make one now…" })).toBeTruthy();
  }, 20_000);

  it("gives the steps for a roll back first, says what it takes back, and only opens Windows' own window", async () => {
    const client = await openSafety();
    const rows = await items();
    const when = rows[1].querySelector(".rp-when")!.textContent!;
    fireEvent.click(within(rows[1]).getByRole("button", { name: `Roll back to ${when}` }));
    const panel = within(await screen.findByRole("region", { name: `Roll back to ${when}` }));
    // While its steps show, the button says it closes them.
    const toggle = within(rows[1]).getByRole("button", { name: `Close roll back to ${when}` });
    expect(toggle.textContent).toBe("Close");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.getByText("Restarts the PC. It takes 15 minutes or more, and can't be stopped once it starts.")).toBeTruthy();
    expect(panel.getByText("Your files stay: documents, photos and downloads don't change.")).toBeTruthy();
    // The startup change Rig made five days ago is newer than this point, so the roll back takes it back too.
    expect(panel.getByText("1 change Rig made after it is taken back too.")).toBeTruthy();
    const steps = within(panel.getByRole("list", { name: "How to roll back" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(steps[0]).toBe("Save your work and close your apps.");
    expect(steps[3]).toContain("\"Installed Realtek USB Audio 6.3.9600.2355\"");
    // Nothing is opened until the person presses the button and approves Rig's card.
    const before = (await client.changes("demo-atlas")).length;
    fireEvent.click(panel.getByRole("button", { name: "Open System Restore…" }));
    const card = within(await screen.findByRole("region", { name: "Open System Restore" }, { timeout: 4000 }));
    expect(await card.findByText("Nothing to undo: Rig only opens the window. Close it to leave everything as it is.", {}, { timeout: 4000 })).toBeTruthy();
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await apply(card);
    expect(await screen.findByText(/^System Restore is open\. Follow the steps there/, {}, { timeout: 4000 })).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Opened System Restore", by: "you" });
    fireEvent.click(toggle);
    expect(screen.queryByRole("region", { name: `Roll back to ${when}` })).toBeNull();
    expect(within(rows[1]).getByRole("button", { name: `Roll back to ${when}` }).textContent).toBe("Roll back…");
  }, 20_000);

  it("answers a roll back in the chat with steps and the button that opens System Restore, never a change of its own", async () => {
    const client = new DemoClient();
    const open = vi.spyOn(client, "previewOpenSystemRestore");
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Roll back my PC to yesterday" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Save your work and close your apps.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText(/^Pick the one from .*"Windows Modules Installer"/)).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open System Restore…" }));
    expect(await screen.findByRole("region", { name: "Open System Restore" }, { timeout: 4000 })).toBeTruthy();
    expect(open).toHaveBeenCalledWith("demo-atlas");
  }, 20_000);

  it("shows the list without buttons where changes can't be made, like the website", async () => {
    const client = new DemoClient();
    (client as { previewStep?: unknown }).previewStep = undefined;
    await openSafety("demo-atlas", client);
    const s = await section();
    expect(await items()).toHaveLength(4);
    expect(s.queryByRole("button", { name: "Make one now…" })).toBeNull();
    expect(s.queryByRole("button", { name: /^Roll back/ })).toBeNull();
    expect(s.getByText("Making one and rolling back work from the Rig app on Atlas.")).toBeTruthy();
  }, 20_000);
});
