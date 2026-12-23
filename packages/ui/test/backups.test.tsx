// Backups and recovery on the Safety tab: whether anything backs the PC up, as a verdict and a grid of what's covered,
// File History turned on to another drive, Windows Backup opened, and the restart into recovery options with a minute
// to Cancel. Atlas backs nothing up; Pebble has File History and a system image.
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

const cells = async () => within(await screen.findByRole("list", { name: "What's backed up" }, { timeout: 4000 })).getAllByRole("listitem");
const cellOf = (cs: HTMLElement[], what: string) => cs.find((c) => c.querySelector("b")?.textContent === what)!;

async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Backups and recovery", () => {
  it("says plainly when nothing backs the PC up, with what each part has", async () => {
    await openSafety();
    const head = await screen.findByRole("heading", { level: 2, name: "Your files are not backed up" }, { timeout: 4000 });
    expect(head.className).toContain("is-not");
    expect(screen.getByText("If this drive failed, your files would be gone. Rig didn't see File History, OneDrive or a system image.")).toBeTruthy();
    const cs = await cells();
    expect(cs.map((c) => c.getAttribute("data-state"))).toEqual(["no", "no", "no", "no", "part"]);
    expect(within(cellOf(cs, "Documents")).getByText(": Not backed up.")).toBeTruthy();
    expect(within(cellOf(cs, "Windows, apps and settings")).getByText(/^Restore point, .+\. It can't bring back a failed drive\.$/)).toBeTruthy();
    // The tab's own title counts what Check for problems found, not this: no backup is a fact, not an alarm.
    await waitFor(() => expect(document.getElementById("safety-h")!.textContent).toBe(`${document.querySelectorAll('.ck-tile[data-tone="look"]').length} things need a look`));
  }, 20_000);

  it("turns on File History to the second drive on Rig's card, and the verdict says it is on but not yet a backup", async () => {
    const client = await openSafety();
    const pick = await screen.findByRole("button", { name: "Turn on File History to D: Games, 1.9 TB free" }, { timeout: 4000 });
    expect(pick.textContent).toContain("inside this PC");
    fireEvent.click(pick);
    expect(pick.getAttribute("aria-expanded")).toBe("true");
    const card = within(await screen.findByRole("region", { name: "Turn on File History to D:" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByText("File History:")).toBeTruthy());
    expect(card.getByText("Never set up")).toBeTruthy();
    expect(card.getByText("D:\\ (Games), 1.9 TB free")).toBeTruthy();
    expect(card.getByText(/it keeps your files safe when the drive Windows is on fails, but not from theft, a fire or a power surge/)).toBeTruthy();
    await apply(card);
    expect(await screen.findByRole("heading", { level: 2, name: "File History is on, with no copy seen yet" }, { timeout: 4000 })).toBeTruthy();
    const cs = await cells();
    expect(within(cellOf(cs, "Documents")).getByText("File History to D:, no copy seen yet")).toBeTruthy();
    expect(screen.getByText("On · copying to D: · first copy within the hour")).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Turned on File History to D:", tier: 1 });
    // Undo turns it off again, and says the copies stay.
    const done = within(await screen.findByRole("region", { name: "Turn on File History to D:" }));
    expect(done.getByText("File History is on. Its first copy starts within the hour; keep D: connected.")).toBeTruthy();
    fireEvent.click(await done.findByRole("button", { name: /^Undo/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Your files are not backed up" }, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("restarts into recovery options on the red card, counts down a minute and cancels", async () => {
    const client = await openSafety();
    const restart = await screen.findByRole("button", { name: "Restart into recovery options…" }, { timeout: 4000 });
    expect(screen.getByText("Rig can restart Atlas into Windows' recovery options for you. For when Windows won't start right, or to roll back from outside Windows.")).toBeTruthy();
    fireEvent.click(restart);
    const card = within((await screen.findByRole("heading", { level: 3, name: "Restarts into recovery options" }, { timeout: 4000 })).closest(".restart-card") as HTMLElement);
    expect(card.getByText("Restarts the PC")).toBeTruthy();
    expect(card.getByText("Next restart:")).toBeTruthy();
    expect(card.getByText("Opens recovery options")).toBeTruthy();
    expect(card.getByText(/Startup Repair, System Restore, Safe Mode and more\. Save your work first; Cancel stops it\. Windows asks for permission first\./)).toBeTruthy();
    fireEvent.click(card.getByRole("button", { name: "Restart in 1 minute" }));
    const now = within((await screen.findByRole("heading", { level: 3, name: "Restarts into recovery options" })).closest(".restart-card") as HTMLElement);
    expect(await now.findByText(/^Restarting in [01]:\d{2}\. Save your work now\. Windows' recovery options open next\.$/, {}, { timeout: 4000 })).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Restarted into recovery options", tier: 3 });
    fireEvent.click(now.getByRole("button", { name: "Cancel restart" }));
    expect(await screen.findByText("Restart cancelled. Atlas starts Windows as usual next time.", {}, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("opens Windows Backup on a card with nothing to undo", async () => {
    await openSafety();
    fireEvent.click(await screen.findByRole("button", { name: "Open Windows Backup…" }, { timeout: 4000 }));
    const card = within(await screen.findByRole("region", { name: "Open Windows Backup" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByText("Nothing to undo: Rig only opens Settings. Close it to leave everything as it is.")).toBeTruthy());
    await apply(card);
    expect(await screen.findByText("Settings is open at Windows Backup. Choose what to back up there; nothing changes if you close it.", {}, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("shows a PC with File History and a system image as backed up, with no drive to pick", async () => {
    await openSafety("demo-pebble");
    expect(await screen.findByRole("heading", { level: 2, name: "Your files are backed up" }, { timeout: 4000 })).toBeTruthy();
    const cs = await cells();
    expect(cs.map((c) => c.getAttribute("data-state"))).toEqual(["yes", "yes", "yes", "yes", "yes"]);
    expect(within(cellOf(cs, "Windows, apps and settings")).getByText(/^System image on E:, /)).toBeTruthy();
    expect(screen.getByText(/^On · copying to E: · last copy 2 days ago$/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Turn on File History to" })).toBeNull();
  }, 20_000);
});
