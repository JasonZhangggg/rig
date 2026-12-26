// My PC's Devices tab, from the demo PCs. Atlas: the LG at 60 of 165 Hz with HDR off, a Samsung T7 on a USB 2 port, a
// controller stopped with code 43, a headset with its battery. Pebble: a Bluetooth mouse nearly flat and a dock adapter with no driver.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { openDetail } = await import("../src/components/DetailSheet");

const findings = async () => within(await screen.findByRole("list", { name: "Needs a look" })).getAllByRole("listitem");
const titleOf = (li: HTMLElement) => li.querySelector("b")?.textContent;
/** A card's lines as they're read: the name, then its state. */
const lines = (card: string) => within(screen.getByRole("region", { name: card })).getAllByRole("listitem").map((li) => [li.querySelector(".dv-name")!.textContent, li.querySelector(".dv-state")?.textContent].filter(Boolean).join(": "));
const press = (card: string, name: string) => fireEvent.click(within(screen.getByRole("region", { name: card })).getByText(name));

describe("the Devices tab", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
  afterEach(() => { cleanup(); DemoClient.pace = 1; });

  it("shows a card for each kind of device, with a state only where there's something to say", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 2, name: "4 things need a look" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Devices" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Screens", "Speakers and headphones", "Microphones", "Network", "Printers", "Mouse, keyboard, controller", "USB and Bluetooth", "Drivers"]);
    expect(lines("Screens")).toEqual(["LG 27GP850: 60 of 165 Hz", "Dell P2422H: 60 Hz"]);
    expect(lines("Speakers and headphones")).toEqual(["Speakers (Realtek USB Audio): In use", "Headphones (WH-1000XM5)"]);
    expect(lines("Network")).toEqual(["Realtek Gaming 2.5GbE Family Controller: 2.5 Gb/s", "AMD RZ616 Wi-Fi 6E 160MHz: Not connected"]);
    expect(lines("Printers")).toEqual(["HP OfficeJet Pro 9015e: Offline", "Canon PIXMA TS6420: Ready", "Microsoft Print to PDF: To a file"]);
    expect(lines("Mouse, keyboard, controller")).toEqual(["Logitech G502 X LIGHTSPEED", "Keychron K8 Pro", "8BitDo Ultimate 2C: Not working"]);
    // The PC's own Bluetooth radio comes after what's connected.
    expect(lines("USB and Bluetooth")).toEqual(["Samsung T7: Slow USB port", "Logitech USB Receiver", "WH-1000XM5: Battery 80%", "Intel Wireless Bluetooth"]);
    // A dot marks what needs a look among the rest; the card at the top is all things that do, so it has none.
    expect(screen.getAllByRole("img", { name: "Needs a look:" }).map((dot) => dot.parentElement!.querySelector("b, .dv-name")!.textContent)).toHaveLength(4);
  });

  it("lists every problem at the top, printers and drivers too, and the title counts those rows", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    const rows = await findings();
    expect(rows.map(titleOf)).toEqual([
      "8BitDo Ultimate 2C stopped after it reported a problem", "HP OfficeJet Pro 9015e is offline with 3 jobs stuck",
      "Crashes began a day after graphics driver 565.90 went in", "Samsung T7 on a USB 2 port",
    ]);
    // A screen under its best rate isn't wrong, so it's listed apart and not counted, as Home has it.
    const know = within(screen.getByRole("list", { name: "Worth knowing" })).getAllByRole("listitem");
    expect(know.map(titleOf)).toEqual(["LG 27GP850, 60 of 165 Hz"]);
    // One filled button on the page.
    expect(document.querySelectorAll("#main .btn.primary")).toHaveLength(1);
    fireEvent.click(within(know[0]).getByRole("button", { name: "Review: LG 27GP850, 60 of 165 Hz" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText("LG 27GP850 refresh rate")).toBeTruthy();
    expect(sheet.getByText("60 Hz")).toBeTruthy();
    expect(sheet.getByText("165 Hz")).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: /^Apply/ }));
    await waitFor(() => expect(screen.queryByText("LG 27GP850, 60 of 165 Hz")).toBeNull());
    expect(await screen.findByRole("heading", { level: 2, name: "4 things need a look" })).toBeTruthy();
  });

  it("opens what's wrong with a device and what to do from its row, and Escape goes back to the row", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    const row = within((await findings())[3]).getAllByRole("button")[0];
    fireEvent.click(row);
    const sheet = within(await screen.findByRole("dialog", { name: "Samsung T7" }));
    expect(sheet.getByText("On a USB 2 port, can do USB 3")).toBeTruthy();
    expect(sheet.getByText(/a USB 2 cable or hub holds it back too/)).toBeTruthy();
    // Once it's moved, it can be looked at again from here.
    expect(sheet.getByRole("button", { name: "Check again" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(row);
  });

  it("Escape still closes the sheet when a press took its button away", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    await findings();
    press("Mouse, keyboard, controller", "Keychron K8 Pro");
    await screen.findByRole("dialog", { name: "Keychron K8 Pro" });
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("another page can open one device or a whole card", async () => {
    openDetail("devices", "printer:Canon PIXMA TS6420");
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("dialog", { name: "Canon PIXMA TS6420" })).toBeTruthy();
    await act(async () => { openDetail("devices", "microphones"); });
    const sheet = within(await screen.findByRole("dialog", { name: "Microphones" }));
    fireEvent.click(sheet.getByText("Microphone (Shure MV7+)"));
    expect(await screen.findByRole("dialog", { name: "Microphone (Shure MV7+)" })).toBeTruthy();
  });

  it("shows four lines of a long card and the rest on Show all, never leaving out one that needs a look", async () => {
    const client = new DemoClient();
    const real = client.devices.bind(client);
    client.devices = async (id) => {
      const r = await real(id);
      const more = Array.from({ length: 5 }, (_, i) => ({ kind: "usb" as const, name: `Stick ${i + 1}`, id: `USB\\STICK\\${i}` }));
      return r.kind === "done" ? { ...r, read: { ...r.read, devices: [...more, ...r.read.devices] } } : r;
    };
    location.hash = "devices";
    render(<RigApp client={client} />);
    await findings();
    expect(lines("USB and Bluetooth")).toEqual(["Stick 1", "Stick 2", "Samsung T7: Slow USB port", "Show all 9"]);
    press("USB and Bluetooth", "Show all 9");
    expect(within(await screen.findByRole("dialog", { name: "USB and Bluetooth" })).getAllByRole("listitem")).toHaveLength(9);
  });

  it("Ask carries the device", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    await findings();
    press("USB and Bluetooth", "Samsung T7");
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ask about it" }));
    const side = await screen.findByRole("complementary", { name: "Ask" });
    expect(location.hash).toBe("#devices");
    expect((await within(side).findAllByText(/My Samsung T7 runs at USB 2 speed but can do USB 3/)).length).toBeGreaterThan(0);
  });

  it("shows the laptop's own devices and findings", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    const rows = await findings();
    expect(rows.map(titleOf)).toEqual(["Realtek USB GbE Family Controller has no driver", "MX Master 3S battery at 15%"]);
    expect(screen.getByRole("link", { name: "Devices" }).getAttribute("href")).toBe("#devices");
  });

  it("lists a device turned off on purpose without counting it", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Nothing needs a look" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Needs a look" })).toBeNull();
    expect(lines("Microphones and cameras")).toEqual(["Integrated Camera: Turned off"]);
  });
});
