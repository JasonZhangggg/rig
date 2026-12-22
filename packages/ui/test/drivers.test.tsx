// Drivers on the Devices tab and the graphics card's page, from the demo PCs. Atlas's RTX 4070 SUPER got 565.90 two
// days before the first of its two graphics resets, and 560.94 and 556.12 are still in the driver store; its network
// and Bluetooth drivers each have one older version there too.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

async function openDevices(client = new DemoClient()) {
  location.hash = "devices";
  render(<RigApp client={client} />);
  await screen.findByRole("heading", { level: 2, name: "Drivers" }, { timeout: 4000 });
  return client;
}

const gpu = async () => within(await screen.findByRole("region", { name: "NVIDIA GeForce RTX 4070 SUPER driver" }, { timeout: 4000 }));

/** The versions on a picture's line, as a person reads them left to right. */
const line = (where: ReturnType<typeof within>) =>
  within(where.getByRole("list", { name: "Versions in Windows' driver store, oldest first" })).getAllByRole("listitem")
    .map((li) => [li.querySelector(".drv-mark-ver")!.textContent, li.querySelector(".drv-mark-state")!.textContent].join(" "));

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

describe("drivers on the Devices tab", () => {
  it("leads with the graphics driver that changed before new resets, with its version now, its line of versions and Roll back", async () => {
    await openDevices();
    const g = await gpu();
    // In the amber box first, before the list of the rest.
    expect(g.getByText(/^Driver changed .*, then new crashes$/)).toBeTruthy();
    expect(g.getByText("Crashes started a day after 565.90 went in. 4 since. Going back to the version before is a quick test.")).toBeTruthy();
    // Both blue screens' dumps point at this driver too.
    expect(await g.findByText("Both blue screen crash dumps point at nvlddmkm.sys, this driver", {}, { timeout: 4000 })).toBeTruthy();
    expect(g.getByText("565.90", { selector: ".drv-num" })).toBeTruthy();
    expect(g.getByText("Oct 22, 2026 · NVIDIA")).toBeTruthy();
    expect(line(g)).toEqual(["556.12 Older, in store", "560.94 Older, in store", "565.90 In use"]);
    const back = g.getByRole("button", { name: "Roll back to 560.94…" });
    expect(back.className).toBe("btn primary sm");
    // The rest are rows, each with its kind and version, and how many older versions the store has.
    const rows = within(screen.getByRole("list", { name: "Drivers" }));
    expect(rows.getByText("Intel(R) Ethernet Controller I226-V")).toBeTruthy();
    expect(rows.getAllByText("1 older")).toHaveLength(2);
    expect(screen.getByText("4 older versions in the store, 2.8 GB")).toBeTruthy();
    expect(screen.getByText("Rig only uses drivers Windows already has. It never downloads one.")).toBeTruthy();
  }, 20_000);

  it("rolls back on Rig's card with the version now and after, and Undo goes forward again", async () => {
    const client = await openDevices();
    const g = await gpu();
    fireEvent.click(g.getByRole("button", { name: "Roll back to 560.94…" }));
    const card = within(await g.findByRole("region", { name: "Switches a driver to another version" }, { timeout: 4000 }));
    await card.findByText("NVIDIA GeForce RTX 4070 SUPER", { selector: "b" }, { timeout: 4000 });
    const what = card.getByRole("list", { name: "What changes" }).textContent;
    // Now → after, each version with its maker's date.
    expect(what).toMatch(/Driver:565\.90→ changed to 560\.94/);
    expect(what).toMatch(/Driver date:Oct 22, 2026→ changed to Aug 27, 2026/);
    expect(card.getByText("Check first")).toBeTruthy();
    expect(g.getByText("Rig makes a restore point first, and Undo switches back to 565.90 (Oct 22, 2026).")).toBeTruthy();
    expect(card.getByText(/Windows Update can put the newer one back later/)).toBeTruthy();
    await apply(card);
    await waitFor(() => expect(line(within(screen.getByRole("region", { name: "NVIDIA GeForce RTX 4070 SUPER driver" })))).toEqual(["556.12 Older, in store", "560.94 In use", "565.90 Newer, in store"]), { timeout: 4000 });
    const changes = await client.changes("demo-atlas");
    expect(changes[0].title).toBe("Rolled back NVIDIA GeForce RTX 4070 SUPER to 560.94");
    // The crash note is gone: the driver in use now isn't the one that went in before them.
    expect(screen.queryByText(/then new crashes/)).toBeNull();
    expect(screen.queryByText(/crash dumps point at/)).toBeNull();
    const undone = within(await screen.findByRole("region", { name: "Switches a driver to another version" }));
    fireEvent.click(undone.getByRole("button", { name: /^Undo/ }));
    await waitFor(async () => {
      const r = await client.drivers!("demo-atlas");
      expect(r.kind === "done" && r.read.devices[0].current.version).toBe("32.0.15.6590");
    });
  }, 20_000);

  it("removes old versions no device uses, keeping the roll back one and a copy for undo unless told not to", async () => {
    const client = await openDevices();
    fireEvent.click(screen.getByRole("button", { name: "Remove old versions…" }));
    const panel = within(screen.getByRole("region", { name: "Remove old versions" }));
    const boxes = panel.getAllByRole("checkbox") as HTMLInputElement[];
    const items = within(panel.getByRole("list", { name: "Old versions" })).getAllByRole("listitem");
    // Newest first per driver: the version a roll back goes to stays unticked and says why.
    expect(items.map((li) => [li.querySelector("b")!.textContent, (li.querySelector("input") as HTMLInputElement).checked])).toEqual([
      ["560.94", false], ["556.12", true], ["23.40.0.2", false], ["1.1.4.43", false],
    ]);
    expect(within(items[0]).getByText("Kept, so Roll back still works")).toBeTruthy();
    expect(panel.getByText("Frees 1.4 GB")).toBeTruthy();
    expect(panel.getByRole("meter", { name: "Old versions picked to remove" }).getAttribute("aria-valuetext")).toBe("1.4 GB of 2.8 GB");
    const keep = boxes[boxes.length - 1];
    expect(keep.checked).toBe(true);
    fireEvent.click(panel.getByRole("button", { name: "Remove 1 old version…" }));
    const card = within(await panel.findByRole("region", { name: "Removes an old driver version" }, { timeout: 4000 }));
    await card.findByText("1 in the store, 1.4 GB", {}, { timeout: 4000 });
    expect(card.getByText("Check first")).toBeTruthy();
    expect(card.getByText(/keeps a copy of each in its own folder first, so Undo can add them back/)).toBeTruthy();
    await apply(card);
    await waitFor(() => expect(screen.getByText("3 older versions in the store, 1.4 GB")).toBeTruthy(), { timeout: 4000 });
    // The card stays on what it removed after the read refreshes, with its result and Undo, not a card for nothing.
    const result = within(screen.getByRole("region", { name: "Removes an old driver version" }));
    expect(result.getByText("Applied")).toBeTruthy();
    expect(result.getByRole("button", { name: /^Undo/ })).toBeTruthy();
    expect(screen.queryByText("Rig won't make this change")).toBeNull();
    expect(line(await gpu())).toEqual(["560.94 Older, in store", "565.90 In use"]);
    const done = (await client.changes("demo-atlas"))[0];
    expect(done.title).toBe("Removed an old driver version");
  }, 20_000);

  it("without a copy, the removal is Rig's strongest card: it says it can't be undone and asks for the word", async () => {
    await openDevices();
    fireEvent.click(screen.getByRole("button", { name: "Remove old versions…" }));
    const panel = within(screen.getByRole("region", { name: "Remove old versions" }));
    fireEvent.click(panel.getByRole("checkbox", { name: /Keep a copy so this can be undone/ }));
    fireEvent.click(panel.getByRole("button", { name: "Remove 1 old version…" }));
    const card = within(await panel.findByRole("region", { name: "Removes an old driver version" }, { timeout: 4000 }));
    expect(await card.findByText("This removes old drivers, and Rig can't bring them back.", {}, { timeout: 4000 })).toBeTruthy();
    expect(card.getByText("Removes drivers")).toBeTruthy();
    expect(card.getByText(/^Type/).textContent).toContain("remove");
  }, 20_000);
});

describe("the graphics card's page", () => {
  it("shows the same driver picture in place of the one-line version, with asking for a newer one under it", async () => {
    location.hash = "pc/gpu";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("tab", { name: "Specs" }, { timeout: 4000 }));
    const g = await gpu();
    expect(line(g)).toEqual(["556.12 Older, in store", "560.94 Older, in store", "565.90 In use"]);
    expect(g.getByRole("button", { name: "Roll back to 560.94…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask if there's a newer one" })).toBeTruthy();
  }, 20_000);

  /** The card's Specs tab, from what `inventory` and the Drivers read say. */
  async function openSpecs(pc: string, client: DemoClient) {
    localStorage.setItem("rig.pc", pc);
    location.hash = "pc/gpu";
    render(<RigApp client={client} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("tab", { name: "Specs" }, { timeout: 4000 }));
  }

  it("shows the laptop's NVIDIA driver, not its built-in Radeon's", async () => {
    await openSpecs("demo-comet", new DemoClient());
    const g = within(await screen.findByRole("region", { name: "NVIDIA GeForce RTX 4060 Laptop GPU driver" }, { timeout: 4000 }));
    expect(g.getByText("581.42", { selector: ".drv-num" })).toBeTruthy();
    expect(g.getByText("Oct 2, 2026 · NVIDIA")).toBeTruthy();
    // A day a month ago is said once.
    expect(g.getByText(/^In use since [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Radeon.* driver/ })).toBeNull();
  }, 20_000);

  it("keeps to the one-line version when the Drivers read has another chip and not the card", async () => {
    const client = new DemoClient();
    const real = client.drivers!.bind(client);
    client.drivers = async (id) => { const r = await real(id); return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.filter((d) => !/NVIDIA/.test(d.name)) } } : r; };
    await openSpecs("demo-comet", client);
    const line = within(await screen.findByRole("region", { name: "Driver" }, { timeout: 4000 }));
    expect(line.getByText("NVIDIA 581.42")).toBeTruthy();
    // The maker's date, never called the day it was installed.
    expect(line.getByText("Dated")).toBeTruthy();
    expect(line.getByText("Oct 2, 2026")).toBeTruthy();
    expect(screen.queryByText("Installed")).toBeNull();
    expect(screen.queryByText(/32\.0\.21025/)).toBeNull();
  }, 20_000);

  it("says NVIDIA's driver isn't in when Windows runs the card with its own, with where to get it", async () => {
    const client = new DemoClient();
    const real = client.machines.bind(client);
    client.machines = async () => (await real()).map((p) => (p.id === "demo-atlas" ? { ...p, parts: { ...p.parts, gpu: { ...p.parts!.gpu, driver: { installed: "Windows' basic driver", note: "NVIDIA's driver isn't in yet.", basic: true as const } } } } : p));
    client.watch = () => () => {};
    const drivers = client.drivers!.bind(client);
    client.drivers = async (id) => { const r = await drivers(id); return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.filter((d) => d.class !== "Display") } } : r; };
    await openSpecs("demo-atlas", client);
    const line = within(await screen.findByRole("region", { name: "Driver" }, { timeout: 4000 }));
    expect(line.getByText("Windows' basic driver")).toBeTruthy();
    expect(line.getByText("NVIDIA's driver isn't in yet.")).toBeTruthy();
    expect(line.getByRole("button", { name: "Ask how to install it" })).toBeTruthy();
    expect(line.getByRole("link", { name: /NVIDIA downloads/ }).getAttribute("href")).toBe("https://www.nvidia.com/en-us/drivers/");
  }, 20_000);
});
