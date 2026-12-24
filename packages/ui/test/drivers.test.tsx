// Drivers in the Devices tab's sheets and on the graphics card's page, from the demo PCs. Atlas's RTX 4070 SUPER got 565.90 two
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
  await screen.findByRole("heading", { level: 3, name: "Drivers" }, { timeout: 4000 });
  return client;
}
const drivers = () => within(screen.getByRole("region", { name: "Drivers" }));
/** The graphics card's page at its driver, from the Devices tab's line for it. */
async function openCard(client = new DemoClient()) {
  await openDevices(client);
  fireEvent.click(await screen.findByRole("button", { name: "See the driver" }, { timeout: 4000 }));
  await waitFor(() => expect(location.hash).toBe("#pc/gpu"));
  return client;
}
/** The sheet for the old versions Windows keeps. */
async function openOld() {
  fireEvent.click(drivers().getByText("Older versions Windows keeps"));
  return within(await screen.findByRole("region", { name: "Remove old versions" }));
}

const gpu = async () => within(await screen.findByRole("region", { name: "NVIDIA GeForce RTX 4070 SUPER driver" }, { timeout: 4000 }));

/** The versions on a picture's line, as a person reads them left to right. */
const line = (where: ReturnType<typeof within>) =>
  within(where.getByRole("list", { name: "Versions on this PC, oldest first" })).getAllByRole("listitem")
    .map((li) => [li.querySelector(".drv-mark-ver")!.textContent, li.querySelector(".drv-mark-state")!.textContent].join(" "));

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

describe("drivers on the Devices tab", () => {
  it("lists each device's driver in a line, and opens its versions and Roll back beside it", async () => {
    await openDevices();
    expect(drivers().getAllByRole("listitem").map((li) => li.textContent)).toEqual(["NVIDIA GeForce RTX 4070 SUPER565.90", "Realtek Gaming 2.5GbE Family Controller10.72.603.2025", "Intel Wireless Bluetooth23.60.5.1", "Realtek USB Audio6.3.9600.2355"]);
    expect(drivers().getByText("4 versions, 2.8 GB")).toBeTruthy();
    fireEvent.click(drivers().getByText("Realtek Gaming 2.5GbE Family Controller"));
    const sheet = within(await screen.findByRole("dialog", { name: "Realtek Gaming 2.5GbE Family Controller" }));
    expect(line(sheet)).toEqual(["10.68.815.2023 Older, kept by Windows", "10.72.603.2025 In use"]);
    expect(sheet.getByRole("button", { name: "Roll back to 10.68.815.2023…" })).toBeTruthy();
    expect(sheet.getByText("Rig only uses drivers Windows already has. It never downloads one.")).toBeTruthy();
  }, 20_000);

  it("says crashes began after the graphics driver changed, and opens the card's page at it, with Roll back", async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen;
    await openCard();
    const g = await gpu();
    // Brought into view: it can sit below the window's edge.
    await waitFor(() => expect(seen.mock.contexts.some((el) => (el as HTMLElement).className === "drv-part")).toBe(true));
    expect(g.getByText(/^Driver changed .*, then new crashes$/)).toBeTruthy();
    expect(g.getByText("Crashes started a day after 565.90 went in. 4 since. Going back to the version before is a quick test.")).toBeTruthy();
    // Both blue screens' dumps point at this driver too.
    expect(await g.findByText("Both blue screen crash dumps point at nvlddmkm.sys, this driver", {}, { timeout: 4000 })).toBeTruthy();
    expect(g.getByText("565.90", { selector: ".drv-num" })).toBeTruthy();
    expect(g.getByText(/^Released by NVIDIA on Oct 22, 2026\. Installed on this PC on /)).toBeTruthy();
    expect(line(g)).toEqual(["556.12 Older, kept by Windows", "560.94 Older, kept by Windows", "565.90 In use"]);
    expect(g.getByRole("button", { name: "Roll back to 560.94…" }).className).toBe("btn primary sm");
  }, 20_000);

  it("rolls back on Rig's card with the version now and after, and Undo goes forward again", async () => {
    const client = await openCard();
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
    await waitFor(() => expect(line(within(screen.getByRole("region", { name: "NVIDIA GeForce RTX 4070 SUPER driver" })))).toEqual(["556.12 Older, kept by Windows", "560.94 In use", "565.90 Newer, kept by Windows"]), { timeout: 4000 });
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
    const panel = await openOld();
    const boxes = panel.getAllByRole("checkbox") as HTMLInputElement[];
    const items = within(panel.getByRole("list", { name: "Old versions" })).getAllByRole("listitem");
    // Newest first per driver: the version a roll back goes to stays unticked and says why.
    expect(items.map((li) => [li.querySelector("b")!.textContent, (li.querySelector("input") as HTMLInputElement).checked])).toEqual([
      ["560.94", false], ["556.12", true], ["23.40.0.2", false], ["10.68.815.2023", false],
    ]);
    expect(within(items[0]).getByText("Kept, so Roll back still works")).toBeTruthy();
    expect(panel.getByText("Frees 1.4 GB")).toBeTruthy();
    expect(panel.getByRole("meter", { name: "Old versions picked to remove" }).getAttribute("aria-valuetext")).toBe("1.4 GB of 2.8 GB");
    const keep = boxes[boxes.length - 1];
    expect(keep.checked).toBe(true);
    // With none picked there's nothing to remove, and no "Remove 0 old versions".
    fireEvent.click(within(items[1]).getByRole("checkbox"));
    expect((panel.getByRole("button", { name: "Remove old versions…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(panel.queryByText(/^Frees/)).toBeNull();
    fireEvent.click(within(items[1]).getByRole("checkbox"));
    fireEvent.click(panel.getByRole("button", { name: "Remove 1 old version…" }));
    const card = within(await panel.findByRole("region", { name: "Removes an old driver version" }, { timeout: 4000 }));
    await card.findByText("1 in the store, 1.4 GB", {}, { timeout: 4000 });
    expect(card.getByText("Check first")).toBeTruthy();
    expect(card.getByText(/keeps a copy of each in its own folder first, so Undo can add them back/)).toBeTruthy();
    await apply(card);
    await waitFor(() => expect(screen.getByText("3 versions, 1.4 GB")).toBeTruthy(), { timeout: 4000 });
    // The card stays on what it removed after the read refreshes, with its result and Undo, not a card for nothing.
    const result = within(screen.getByRole("region", { name: "Removes an old driver version" }));
    expect(result.getByText("Applied")).toBeTruthy();
    expect(result.getByRole("button", { name: /^Undo/ })).toBeTruthy();
    expect(screen.queryByText("Rig won't make this change")).toBeNull();
    const done = (await client.changes("demo-atlas"))[0];
    expect(done.title).toBe("Removed an old driver version");
  }, 20_000);

  it("without a copy, the removal is Rig's strongest card: it says it can't be undone and asks for the word", async () => {
    await openDevices();
    const panel = await openOld();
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
    fireEvent.click(await screen.findByRole("tab", { name: "Driver" }, { timeout: 4000 }));
    const g = await gpu();
    expect(line(g)).toEqual(["556.12 Older, kept by Windows", "560.94 Older, kept by Windows", "565.90 In use"]);
    expect(g.getByRole("button", { name: "Roll back to 560.94…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask if there's a newer one" })).toBeTruthy();
  }, 20_000);

  /** The card's Specs tab, from what `inventory` and the Drivers read say. */
  async function openSpecs(pc: string, client: DemoClient) {
    localStorage.setItem("rig.pc", pc);
    location.hash = "pc/gpu";
    render(<RigApp client={client} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("tab", { name: "Driver" }, { timeout: 4000 }));
  }

  it("shows the laptop's NVIDIA driver, not its built-in Radeon's", async () => {
    await openSpecs("demo-comet", new DemoClient());
    const g = within(await screen.findByRole("region", { name: "NVIDIA GeForce RTX 4060 Laptop GPU driver" }, { timeout: 4000 }));
    expect(g.getByText("581.42", { selector: ".drv-num" })).toBeTruthy();
    // Each date says whose it is, and a day a month ago is said once.
    expect(g.getByText(/^Released by NVIDIA on Oct 2, 2026\. Installed on this laptop on [A-Z][a-z]{2} \d{1,2}(, \d{4})?\.$/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Radeon.* driver/ })).toBeNull();
  }, 20_000);

  it("keeps to the one-line version when the Drivers read has another chip and not the card", async () => {
    const client = new DemoClient();
    const real = client.drivers!.bind(client);
    client.drivers = async (id) => { const r = await real(id); return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.filter((d) => !/NVIDIA/.test(d.name)) } } : r; };
    await openSpecs("demo-comet", client);
    const line = within(await screen.findByRole("region", { name: "Driver" }, { timeout: 4000 }));
    expect(line.getByText("581.42", { selector: ".drv-num" })).toBeTruthy();
    // The maker's date, never called the day it was installed.
    expect(line.getByText("Released by NVIDIA on Oct 2, 2026.")).toBeTruthy();
    expect(line.queryByText(/Installed on/)).toBeNull();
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
    expect(line.getByText("NVIDIA's driver isn't installed")).toBeTruthy();
    // Installing it is the thing to do, so its steps are there without a press, and nothing says the card is fine.
    expect(steps("How to install the driver")[0]).toMatch(/^Open NVIDIA's driver page.*Search for your card, GeForce RTX 4070 SUPER, and press Find\.$/);
    expect(line.queryByText("Installed and in use")).toBeNull();
    expect(line.getByRole("button", { name: "Ask how to install it" })).toBeTruthy();
    expect(line.getByRole("link", { name: /^NVIDIA's driver page/ }).getAttribute("href")).toBe("https://www.nvidia.com/en-us/drivers/");
  }, 20_000);

  /** The steps shown under this name, each as one line. */
  function steps(name: string) { return within(screen.getByRole("list", { name })).getAllByRole("listitem").map((li) => li.textContent!.replace(/\s+/g, " ").replace(" (opens in your browser)", "")); }

  /** The demo PC with its graphics driver as `d` has it, nothing older kept, and Windows' logs silent. */
  function only(d: { version: string; date: string; provider: string }) {
    const client = new DemoClient();
    const real = client.drivers!.bind(client);
    client.drivers = async (id) => {
      const r = await real(id);
      return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.map((x) => (x.class === "Display" ? { ...x, current: { ...x.current, ...d }, others: [], history: [] } : x)) } } : r;
    };
    return client;
  }

  it("says plainly what a driver put in straight from NVIDIA is, and how to update it, with nothing about logs or the driver store", async () => {
    await openSpecs("demo-atlas", only({ version: "32.0.16.2147", date: "2026-11-28", provider: "NVIDIA" }));
    const g = await gpu();
    await waitFor(() => expect(g.getByText("621.47", { selector: ".drv-num" })).toBeTruthy());
    expect(g.getByText("NVIDIA driver version")).toBeTruthy();
    expect(g.getByText("Installed and in use")).toBeTruthy();
    expect(g.getByText("Released by NVIDIA on Nov 28, 2026.")).toBeTruthy();
    expect(document.querySelector(".part-specs")!.textContent).not.toMatch(/logs|store|roll back|never installs/i);
    const how = g.getByRole("button", { name: "How to update it" });
    fireEvent.click(how);
    expect(steps("How to update the driver")).toEqual([
      "Open NVIDIA's driver page. Search for your card, GeForce RTX 4070 SUPER, and press Find.",
      "Compare the version there with yours, 621.47. A higher number is newer. If it isn't higher, you're done.",
      "Download the Game Ready Driver and open the file. Press Yes when Windows asks.",
      "Choose NVIDIA Graphics Driver, then Express. The NVIDIA App is optional: the driver works without it. The screen may go black for a moment.",
      "Restart if it asks you to. Then come back here and press Check again. Rig shows the new version.",
    ]);
    fireEvent.click(g.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("list", { name: "How to update the driver" })).toBeNull();
  }, 20_000);

  it("shows the new version once it's in and Check again is pressed", async () => {
    const client = only({ version: "32.0.16.2147", date: "2026-11-28", provider: "NVIDIA" });
    await openSpecs("demo-atlas", client);
    const g = await gpu();
    fireEvent.click(await g.findByRole("button", { name: "How to update it" }));
    client.drivers = only({ version: "32.0.16.2210", date: "2026-12-16", provider: "NVIDIA" }).drivers;
    fireEvent.click(g.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByText("622.10", { selector: ".drv-num" })).toBeTruthy(), { timeout: 4000 });
  }, 20_000);

  it("says there's no older version only when crashes make going back worth a try", async () => {
    const client = new DemoClient();
    const real = client.drivers!.bind(client);
    client.drivers = async (id) => { const r = await real(id); return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.map((x) => ({ ...x, others: [] })) } } : r; };
    await openSpecs("demo-atlas", client);
    const g = await gpu();
    expect(await g.findByText("There's no older version on this PC to go back to.")).toBeTruthy();
  }, 20_000);

  it("starts a laptop at its own maker's site, whose driver is tested on it", async () => {
    await openSpecs("demo-comet", new DemoClient());
    const g = within(await screen.findByRole("region", { name: "NVIDIA GeForce RTX 4060 Laptop GPU driver" }, { timeout: 4000 }));
    fireEvent.click(g.getByRole("button", { name: "How to update it" }));
    const said = steps("How to update the driver");
    expect(said[0]).toBe("Start with ASUS support. Search for your laptop, ROG Zephyrus G14 GA403UV, and open its drivers. Its graphics driver is tested on this laptop, so it's the safest pick.");
    expect(said[1]).toMatch(/If there isn't one, use NVIDIA's:$/);
    expect(said[2]).toMatch(/^Open NVIDIA's driver page\. Search for your card, GeForce RTX 4060 Laptop GPU,/);
    expect(g.getByRole("link", { name: /^ASUS support/ }).getAttribute("href")).toBe("https://www.asus.com/support/download-center/");
  }, 20_000);

  it("compares AMD's by date, as its page numbers them another way, and names no app as needed", async () => {
    await openSpecs("demo-atlas", only({ version: "32.0.21025.1024", date: "2026-08-14", provider: "Advanced Micro Devices, Inc." }));
    const g = await gpu();
    expect(await g.findByText("Released by AMD on Aug 14, 2026.")).toBeTruthy();
    fireEvent.click(g.getByRole("button", { name: "How to update it" }));
    const said = steps("How to update the driver");
    expect(said[1]).toBe("Compare the release date there with yours, Aug 14, 2026. If it isn't later, you're done.");
    expect(said[3]).toMatch(/Additional Options, then Driver Only/);
  }, 20_000);

  it("sends Intel's graphics to Intel's own checker", async () => {
    await openSpecs("demo-atlas", only({ version: "32.0.101.6078", date: "2026-09-18", provider: "Intel Corporation" }));
    const g = await gpu();
    expect(await g.findByText("Intel driver version")).toBeTruthy();
    fireEvent.click(g.getByRole("button", { name: "How to update it" }));
    expect(steps("How to update the driver")[0]).toBe("Open Intel's driver page, press Download now and open the file. It installs Intel's own update checker.");
  }, 20_000);

  it("never calls a card working when Windows can't use it", async () => {
    const client = only({ version: "32.0.16.2147", date: "2026-11-28", provider: "NVIDIA" });
    const real = client.drivers!;
    client.drivers = async (id) => { const r = await real(id); return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.map((x) => ({ ...x, problem: 43 })) } } : r; };
    await openSpecs("demo-atlas", client);
    const g = await gpu();
    expect(await g.findByText("Installed, but not working")).toBeTruthy();
    expect(g.queryByText("Installed and in use")).toBeNull();
  }, 20_000);
});
