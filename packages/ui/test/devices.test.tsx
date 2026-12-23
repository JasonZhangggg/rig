// My PC's Devices tab, from the demo PCs. Atlas: the LG at 60 of 165 Hz with HDR off, a Samsung T7 on a USB 2 port, a
// controller stopped with code 43, a headset with its battery. Pebble: a Bluetooth mouse nearly flat and a dock adapter with no driver.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const findings = async () => within(await screen.findByRole("list", { name: "Needs a look" })).getAllByRole("listitem");
const titleOf = (li: HTMLElement) => li.querySelector(".row-title > span")?.textContent;

describe("the Devices tab", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
  afterEach(() => { cleanup(); DemoClient.pace = 1; });

  it("lists devices by kind", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 2, name: "3 things need a look" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Devices" }).getAttribute("aria-current")).toBe("page");
    const kinds = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    // Speakers and microphones show under Sound, with their defaults, instead of as a plain Audio list.
    expect(kinds).toEqual(["Monitors", "Mice", "Keyboards", "Game controllers", "USB", "Bluetooth"]);
    expect(screen.getByRole("heading", { level: 2, name: "Sound" })).toBeTruthy();
    const monitors = within(screen.getByRole("list", { name: "Monitors" }));
    expect(monitors.getByText("LG 27GP850")).toBeTruthy();
    expect(monitors.getByText("60 of 165 Hz, HDR off")).toBeTruthy();
    // The headset's battery is on its line.
    const bt = within(screen.getByRole("list", { name: "Bluetooth" }));
    expect(bt.getByText("WH-1000XM5")).toBeTruthy();
    expect(bt.getByText("Battery 80%")).toBeTruthy();
  });

  it("a device with a problem says what to do", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    const rows = await findings();
    expect(rows.map(titleOf)).toEqual(["8BitDo Ultimate 2C stopped after it reported a problem", "Samsung T7 on a USB 2 port"]);
    // A screen under its best rate and HDR left off aren't wrong, so they're listed apart and not counted, as Home has the rate.
    const know = within(screen.getByRole("list", { name: "Worth knowing" })).getAllByRole("listitem");
    expect(know.map(titleOf)).toEqual(["LG 27GP850, 60 of 165 Hz", "HDR is off on LG 27GP850"]);
    expect(within(rows[1]).getByText(/Plug it into a USB 3 port/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Details: 8BitDo Ultimate 2C stopped after it reported a problem" }));
    expect(screen.getByText(/problem code 43 in Device Manager/)).toBeTruthy();
    // Only the refresh rate has a fix in Rig's catalog; it opens the review sheet with the rate now and after.
    expect(within(rows[0]).queryByRole("button", { name: /^Use/ })).toBeNull();
    expect(within(rows[1]).queryByRole("button", { name: /^Use/ })).toBeNull();
    fireEvent.click(within(know[0]).getByRole("button", { name: "Review: LG 27GP850, 60 of 165 Hz" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText("LG 27GP850 refresh rate")).toBeTruthy();
    expect(sheet.getByText("60 Hz")).toBeTruthy();
    expect(sheet.getByText("165 Hz")).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: /^Apply/ }));
    await waitFor(() => expect(screen.queryByText("LG 27GP850, 60 of 165 Hz")).toBeNull());
    expect(await screen.findByRole("heading", { level: 2, name: "3 things need a look" })).toBeTruthy();
  });

  it("Ask carries the device", async () => {
    location.hash = "devices";
    render(<RigApp client={new DemoClient()} />);
    const rows = await findings();
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Ask Rig about Samsung T7 on a USB 2 port" }));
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
    const camera = within(screen.getByRole("list", { name: "Cameras" })).getAllByRole("listitem").find((li) => titleOf(li) === "Integrated Camera")!;
    expect(within(camera).getByText("Turned off in Windows")).toBeTruthy();
    expect(within(camera).getByText("Turned off:")).toBeTruthy();
    expect(within(camera).queryByText("Needs a look:")).toBeNull();
  });
});
