// My PC, Apps and setup, from the demo PCs. Atlas: 14 apps with updates (AnyDesk, which Rig never updates, and Spotify,
// which is open, so its update fails), WSL with Ubuntu, two features on, a PATH with a folder that isn't there, and
// D:\Photos from an old PC. Pebble: a few app updates, no WSL, and Windows Home without Hyper-V or Sandbox.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openApps(pc = "demo-atlas", client = new DemoClient()) {
  localStorage.setItem("rig.pc", pc);
  location.hash = "apps";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

const sec = async (name: string | RegExp) => within((await screen.findByRole("heading", { level: 2, name }, { timeout: 4000 })).closest("section")!);
const card = async (name: string | RegExp) => within(await screen.findByRole("region", { name }, { timeout: 4000 }));

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>, word?: string) {
  const show = await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }).catch(() => null);
  if (show) fireEvent.click(show);
  const go = await where.findByRole("button", { name: "Apply" }, { timeout: 4000 }) as HTMLButtonElement;
  if (word) fireEvent.change(where.getByRole("textbox"), { target: { value: word } });
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Apps and setup", () => {
  it("opens as a tab of My PC with a verdict and four tiles", async () => {
    await openApps();
    expect(await screen.findByRole("heading", { level: 2, name: "14 apps have updates" }, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Apps and setup" }).getAttribute("aria-current")).toBe("page");
    const tiles = within(screen.getByRole("list", { name: "At a glance" }));
    await waitFor(() => expect(tiles.getAllByRole("listitem").map((t) => t.querySelector(".ap-tile-fig")?.textContent)).toEqual(["13", "2", "2/5", "6"]));
    expect(tiles.getByText("1 not there")).toBeTruthy();
  }, 20_000);

  it("ticks every app it can update, says why one has no tick, and puts them all on one red card with one typed word", async () => {
    const client = await openApps();
    const s = await sec("App updates");
    const rows = within(await s.findByRole("list", { name: "Apps with updates" }, { timeout: 4000 })).getAllByRole("listitem");
    expect(rows).toHaveLength(8);
    fireEvent.click(s.getByRole("button", { name: "Show all 14" }));
    const all = within(s.getByRole("list", { name: "Apps with updates" })).getAllByRole("listitem");
    const anydesk = all.find((r) => r.textContent?.includes("AnyDesk"))!;
    expect(within(anydesk).queryByRole("checkbox")).toBeNull();
    expect(within(anydesk).getByText("Rig never updates remote-control or password tools")).toBeTruthy();
    const node = all.find((r) => r.textContent?.includes("Node.js"))!;
    expect(within(node).getByLabelText("20.18.0 to 22.12.0")).toBeTruthy();
    expect(within(node).getByText("Major")).toBeTruthy();
    // Unticking one leaves 12.
    fireEvent.click(within(all.find((r) => r.textContent?.includes("Docker"))!).getByRole("checkbox"));
    fireEvent.click(s.getByRole("button", { name: "Update 12 apps" }));
    const c = await card("Updates 12 apps");
    expect(await c.findByText(/This runs 12 apps' own installers, and Rig can't promise to put the old versions back\./, {}, { timeout: 4000 })).toBeTruthy();
    expect(c.getAllByText(/^Discord\.Discord/).length).toBeGreaterThan(0);
    expect(c.queryByText("Docker.DockerDesktop")).toBeNull();
    await apply(c, "update");
    expect(await s.findByText("11 of 12 updated.", {}, { timeout: 8000 })).toBeTruthy();
    const each = within(s.getByRole("list", { name: "Each app" }));
    expect(each.getByText(/didn't update: Spotify is open/)).toBeTruthy();
    expect(each.getByText("1.0.9170 → 1.0.9175")).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Updated 12 apps", tier: 3 });
    // The list reads again: Spotify, Docker and AnyDesk are left.
    await waitFor(async () => expect((await sec("App updates")).getByText("3 with updates")).toBeTruthy(), { timeout: 6000 });
  }, 30_000);

  it("turns on Windows Sandbox on an amber card, then asks for a restart, which is Rig's own red card", async () => {
    const client = await openApps();
    const s = await sec("Windows features");
    const feats = within(await s.findByRole("list", { name: "Windows features" }, { timeout: 4000 }));
    const sandbox = feats.getAllByRole("listitem").find((l) => l.textContent?.includes("Windows Sandbox"))!;
    expect(within(sandbox).getByText("Off")).toBeTruthy();
    fireEvent.click(within(sandbox).getByRole("button", { name: "Turn on…" }));
    const c = await card("Turns on Windows Sandbox");
    expect(await c.findByText("On after a restart", {}, { timeout: 4000 })).toBeTruthy();
    await apply(c);
    expect(await s.findByText("Windows Sandbox is on once you restart. Rig didn't restart your PC.", {}, { timeout: 6000 })).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Turned on Windows Sandbox", tier: 2 });
    const restart = await s.findByText(/^Restart to finish$/, {}, { timeout: 4000 });
    expect(restart.closest(".ap-restart")?.textContent).toContain("Windows Sandbox on");
    fireEvent.click(s.getByRole("button", { name: "Restart now…" }));
    const r = await card("Restart this PC");
    expect(await r.findByText("This can't be undone.", {}, { timeout: 4000 })).toBeTruthy();
    expect(r.getByText("shutdown.exe /r")).toBeTruthy();
    // Applied with its typed word, the demo restarts: the feature is on and nothing waits for a restart.
    await apply(r, "permanent");
    await waitFor(async () => expect(within((await sec("Windows features")).getByRole("list", { name: "Windows features" })).getAllByRole("listitem").find((l) => l.textContent?.includes("Windows Sandbox"))!.textContent).toContain("On"), { timeout: 6000 });
    expect(screen.queryByText(/^Restart to finish$/)).toBeNull();
  }, 30_000);

  it("lists WSL's Linux, makes one the default with Undo, and removing one is red", async () => {
    await openApps();
    const s = await sec("Linux (WSL)");
    const list = within(await s.findByRole("list", { name: "Linux distributions" }, { timeout: 4000 }));
    expect(list.getByText("★ Default").closest("li")?.textContent).toContain("Ubuntu-24.04");
    fireEvent.click(list.getByRole("button", { name: "Make default" }));
    const c = await card("Makes docker-desktop the Linux that opens when you type wsl");
    await apply(c);
    expect(await s.findByRole("button", { name: "Undo" }, { timeout: 6000 })).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Remove Ubuntu-24.04" }));
    const red = await card(/Removes Ubuntu-24\.04/);
    expect(await red.findByText("This deletes Ubuntu-24.04 and every file in it.", {}, { timeout: 4000 })).toBeTruthy();
    // Add offers Microsoft's list without what's already there, Ubuntu 24.04 first among the numbered ones.
    const pick = s.getByRole("combobox") as HTMLSelectElement;
    expect([...pick.options].map((o) => o.value)).not.toContain("Ubuntu-24.04");
    expect(pick.value).toBe("Ubuntu-22.04");
  }, 30_000);

  it("adds a folder to the end of your PATH on a green card, and says when a folder is already there", async () => {
    const client = await openApps();
    const s = await sec("Your PATH");
    const list = within(await s.findByRole("list", { name: "Your PATH" }, { timeout: 4000 }));
    expect(list.getByText("C:\\Tools\\old-sdk\\bin").closest("li")?.textContent).toContain("Not there");
    const input = s.getByRole("textbox", { name: "Add a folder to the end" });
    fireEvent.change(input, { target: { value: "C:\\Program Files\\Git\\cmd" } });
    expect(s.getByText("It's already in the PC's PATH.")).toBeTruthy();
    expect((s.getByRole("button", { name: "Add to PATH…" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "C:\\Tools\\ffmpeg\\bin" } });
    fireEvent.click(s.getByRole("button", { name: "Add to PATH…" }));
    const c = await card("Adds a folder to your PATH");
    expect(within(await c.findByRole("list", { name: "Your PATH after this change" }, { timeout: 4000 })).getByText("+ C:\\Tools\\ffmpeg\\bin")).toBeTruthy();
    await apply(c);
    expect(await s.findByText(/Programs you open from now on find what's in C:\\Tools\\ffmpeg\\bin/, {}, { timeout: 6000 })).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Added C:\\Tools\\ffmpeg\\bin to your PATH", tier: 1 });
    await waitFor(async () => expect(within((await sec("Your PATH")).getByRole("list", { name: "Your PATH" })).getByText("C:\\Tools\\ffmpeg\\bin")).toBeTruthy(), { timeout: 6000 });
  }, 30_000);

  it("gives your account access to D:\\Photos from an old PC, and refuses Windows' own folders before asking", async () => {
    const client = await openApps();
    const s = await sec("\"Access denied\" on a folder?");
    const input = s.getByRole("textbox", { name: "Folder" });
    fireEvent.change(input, { target: { value: "C:\\Program Files\\Steam" } });
    expect(s.getByText(/Rig never changes permissions in C:\\Program Files/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "D:\\Photos" } });
    fireEvent.click(s.getByRole("button", { name: "Check it…" }));
    const c = await card("Gives your account access to a folder");
    expect(await c.findByText("No access", {}, { timeout: 4000 })).toBeTruthy();
    expect(c.getAllByText("An account from another Windows").length).toBeGreaterThan(0);
    await apply(c);
    expect(await s.findByRole("button", { name: "Undo" }, { timeout: 6000 })).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Gave your account access to D:\\Photos", tier: 2 });
  }, 30_000);

  it("shows Pebble the steps to set up WSL, and no Hyper-V on Windows Home", async () => {
    await openApps("demo-pebble");
    const s = await sec("Linux (WSL)");
    const plan = within(await s.findByRole("list", { name: "Set up WSL" }, { timeout: 4000 }));
    expect(plan.getAllByRole("listitem").map((l) => l.getAttribute("data-state"))).toEqual(["done", "todo", "todo", "todo"]);
    const feats = within((await sec("Windows features")).getByRole("list", { name: "Windows features" }));
    const hv = feats.getAllByRole("listitem").find((l) => l.textContent?.includes("Hyper-V"))!;
    expect(within(hv).getByText("Not in this Windows")).toBeTruthy();
    expect(within(hv).queryByRole("button")).toBeNull();
  }, 20_000);
});
