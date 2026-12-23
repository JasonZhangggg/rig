import { describe, expect, it } from "vitest";
import { CloudClient, LocalClient, MemoryStore, cleanDevices, cleanEvents, deviceFindings, deviceLine, deviceState, devicesSummary, isTurnedOff, problemWords, tidyName, worthKnowing, type CrashCausesView, type Device, type DeviceDriver, type DriversRead, type HelperLink, type RigClient } from "../src";
import { DemoClient, SimulatedLink, fixtures } from "../src/demo";

const screen = (over: Partial<Device> = {}): Device => ({ kind: "monitor", name: "LG 27GP850", id: "LG 27GP850", refreshHz: 60, maxRefreshHz: 165, hdr: "off", ...over });
const titles = (ds: Device[]) => deviceFindings(ds).map((f) => f.title);

describe("device findings", () => {
  it("offers the screen's best refresh rate through Rig's own fix", () => {
    const [f] = deviceFindings([screen({ hdr: undefined })]);
    expect(f.title).toBe("LG 27GP850, 60 of 165 Hz");
    expect(f.fix).toEqual([{ kind: "display.refreshRate", display: "LG 27GP850", hz: 165 }]);
    expect(f.ask).toContain("LG 27GP850");
  });

  it("leaves a screen alone when it already runs at its best, or its best is only a little faster", () => {
    expect(titles([screen({ refreshHz: 165, hdr: undefined }), screen({ name: "Dell P2422H", id: "Dell P2422H", refreshHz: 60, maxRefreshHz: 60, hdr: undefined }), screen({ refreshHz: 60, maxRefreshHz: 70, hdr: undefined })])).toEqual([]);
  });

  it("leaves HDR to its screen: off is a matter of taste, not something to look at", () => {
    expect(titles([screen({ refreshHz: 165 })])).toEqual([]);
  });

  it("says a fast drive is on a slow USB port and what to do", () => {
    const [f] = deviceFindings([{ kind: "usb", name: "Samsung T7", id: "SCSI\\DISK&VEN_SAMSUNG&PROD_PSSD_T7\\1", usb: { now: 2, best: 3 } }]);
    expect(f.title).toBe("Samsung T7 on a USB 2 port");
    expect(f.next).toMatch(/USB 3 port/);
    expect(f.fix).toBeUndefined();
    expect(titles([{ kind: "usb", name: "Samsung T7", id: "x", usb: { now: 3, best: 3 } }, { kind: "usb", name: "Old stick", id: "y", usb: { now: 2, best: 2 } }])).toEqual([]);
  });

  it("gives a Device Manager problem code's meaning and fix in plain words", () => {
    const [f] = deviceFindings([{ kind: "controller", name: "8BitDo Ultimate 2C", id: "USB\\VID_2DC8&PID_310A\\1", problem: 43 }]);
    expect(f.title).toBe("8BitDo Ultimate 2C stopped after it reported a problem");
    expect(f.steps).toMatch(/code 43/);
    // Its button restarts it, so the line leads with that; the longer how is in what the row opens.
    expect(f.next).toBe("Restarting it often clears this. If not, unplug it and try another port.");
    expect(f.steps).toMatch(/another USB port/);
    expect(f.ask).toContain("8BitDo Ultimate 2C");
    expect(f.ask).toContain("43");
  });

  it("has words for an unknown problem code too", () => {
    const [f] = deviceFindings([{ kind: "other", name: "Mystery device", id: "ROOT\\X\\0", problem: 99 }]);
    expect(f.title).toBe("Mystery device has a problem (code 99)");
    expect(f.next).toMatch(/Restart/);
    expect(problemWords(99).known).toBe(false);
    expect(problemWords(28).known).toBe(true);
  });

  it("skips a device that's only unplugged", () => {
    expect(titles([{ kind: "usb", name: "Card reader", id: "x", problem: 45 }])).toEqual([]);
  });

  it("leaves a device turned off on purpose out of the count, and says it's off on its line", () => {
    const off: Device = { kind: "other", name: "Integrated Camera", id: "USB\\VID_13D3&PID_56FB\\1", problem: 22 };
    expect(deviceFindings([off])).toEqual([]);
    expect(devicesSummary(deviceFindings([off]))).toBe("Nothing needs a look");
    expect(isTurnedOff(off)).toBe(true);
    expect(isTurnedOff({ ...off, problem: 43 })).toBe(false);
    expect(deviceLine(off)).toBe("Turned off in Windows");
    expect(deviceState(off)).toBe("Turned off");
  });

  it("says a Bluetooth battery is low, and shows any battery on the device's line", () => {
    const low: Device = { kind: "bluetooth", name: "MX Master 3S", id: "BTHLE\\DEV_1", batteryPercent: 15 };
    expect(titles([low])).toEqual(["MX Master 3S battery at 15%"]);
    expect(titles([{ ...low, batteryPercent: 80 }])).toEqual([]);
    expect(deviceLine({ ...low, batteryPercent: 80 })).toBe("Battery 80%");
  });

  it("puts problems first, then speed, then the rest", () => {
    const fs = deviceFindings([screen(), { kind: "bluetooth", name: "Mouse", id: "b", batteryPercent: 5 }, { kind: "mouse", name: "Pad", id: "m", problem: 10 }]);
    expect(fs.map((f) => f.what)).toEqual(["problem", "battery", "refresh"]);
    // The refresh rate is worth knowing, not wrong.
    expect(devicesSummary(fs)).toBe("2 things need a look");
    expect(devicesSummary([])).toBe("Nothing needs a look");
  });
});

describe("a driver that needs a look", () => {
  const DAY = 864e5, now = Date.UTC(2026, 11, 20);
  const pkg = (version: string, date: string) => ({ inf: `oem${version.slice(-2)}.inf`, original: "nv.inf", version, date, provider: "NVIDIA", class: "Display", inUse: true });
  const card = (over: Partial<DeviceDriver> = {}): DeviceDriver => ({ device: "PCI\\VEN_10DE\\1", name: "NVIDIA GeForce RTX 3070", class: "Display", current: pkg("32.0.15.6590", "2026-10-22"), others: [], history: [], shared: 1, ...over });
  const read = (d: DeviceDriver): DriversRead => ({ at: now, devices: [d], packages: [d.current, ...d.others] });
  const event = (t: number, source: string, id: number, level: string, message: string) => ({ t, log: "System", source, id, level, message });
  const dump = (version: string): CrashCausesView => ({ dumps: [{ file: "a.dmp", at: now, cause: { file: "nvlddmkm.sys", by: "stack", what: "NVIDIA's graphics driver", version, devices: ["PCI\\VEN_10DE\\1"], windows: false, count: 1 } }], dumpsOff: false });

  it("says crashes began after it changed, and what going back would be", () => {
    const d = card({ others: [{ ...pkg("32.0.15.6094", "2026-08-27"), inUse: false }], history: [{ at: now - 5 * DAY, version: "32.0.15.6590", inf: "oem90.inf" }] });
    const [f] = deviceFindings([], { drivers: read(d), events: cleanEvents([event(now - 25 * DAY, "Service Control Manager", 7036, "info", "A service started."), event(now - 3.5 * DAY, "Display", 4101, "warning", "Display driver nvlddmkm stopped responding and has successfully recovered.")]), now });
    expect(f.title).toBe("A graphics reset began a day after graphics driver 565.90 went in");
    expect(f.next).toBe("Going back to 560.94 is a quick way to check.");
    expect(devicesSummary([f])).toBe("One thing needs a look");
  });

  it("says a crash dump points at it, until another version is in use", () => {
    const [f] = deviceFindings([], { drivers: read(card()), crashes: dump("32.0.15.6590"), now });
    expect(f.title).toBe("The last blue screen's crash dump points at nvlddmkm.sys, your graphics driver");
    expect(deviceFindings([], { drivers: read(card()), crashes: dump("32.0.15.6094"), now })).toEqual([]);
  });

  it("says a graphics driver is over a year old, as worth knowing, and never Windows' own from 2006", () => {
    const [f] = deviceFindings([], { drivers: read(card({ current: pkg("32.0.15.4000", "2025-02-01") })), now });
    expect(f.title).toBe("Graphics driver is over a year old");
    expect(worthKnowing(f)).toBe(true);
    expect(devicesSummary([f])).toBe("Nothing needs a look");
    expect(deviceFindings([], { drivers: read(card({ current: pkg("10.0.1.1", "2006-06-21") })), now })).toEqual([]);
    expect(deviceFindings([], { drivers: read(card()), now })).toEqual([]);
  });

  it("says a card Windows can't use isn't working, once, though the devices list has no graphics cards", () => {
    const fs = deviceFindings([], { drivers: read(card({ problem: 43 })), now });
    expect(fs.map((f) => f.title)).toEqual(["NVIDIA GeForce RTX 3070 stopped after it reported a problem"]);
    // A card in a slot can't be tried in another USB port.
    expect(fs[0].next).toBe("Restart the PC. If it stays, install the newest driver from the maker's website, then restart.");
  });
});

describe("a device's words", () => {
  it("says its state in a word or two, and nothing for one that just works", () => {
    expect(deviceState(screen())).toBe("60 of 165 Hz");
    expect(deviceState({ kind: "usb", name: "T7", id: "u", usb: { now: 2, best: 3 } })).toBe("Slow USB port");
    expect(deviceState({ kind: "controller", name: "Pad", id: "p", problem: 43 })).toBe("Not working");
    expect(deviceState({ kind: "bluetooth", name: "Buds", id: "b", batteryPercent: 80 })).toBe("Battery 80%");
    expect(deviceState({ kind: "mouse", name: "G502", id: "m" })).toBe("");
    expect(tidyName("Intel(R) Wireless Bluetooth(R)")).toBe("Intel Wireless Bluetooth");
  });

  it("says what each device is doing in one line", () => {
    expect(deviceLine(screen())).toBe("60 of 165 Hz, HDR off");
    expect(deviceLine({ kind: "usb", name: "T7", id: "u", usb: { now: 2, best: 3 } })).toBe("On a USB 2 port, can do USB 3");
    expect(deviceLine({ kind: "mouse", name: "G502", id: "m" })).toBe("Working");
    expect(deviceLine({ kind: "mouse", name: "G502", id: "m", problem: 10 })).toBe("Couldn't start (code 10)");
  });
});

describe("the helper's device read", () => {
  it("keeps only what it knows, and drops what isn't a device", () => {
    const r = cleanDevices({ at: 5, devices: [{ kind: "mouse", name: " G502 ", id: "HID\\1", problem: 0 }, { kind: "toaster", name: "x", id: "y" }, { kind: "usb", name: "", id: "z" }, { kind: "bluetooth", name: "Buds", id: "b", batteryPercent: 250 }, null] }, 9);
    expect(r.at).toBe(5);
    expect(r.devices).toEqual([{ kind: "mouse", name: "G502", id: "HID\\1" }, { kind: "bluetooth", name: "Buds", id: "b" }]);
  });

  // A Logitech LIGHTSPEED receiver showed as "USB Receiver", and a webcam's microphone as "Capture Input terminal (AC Interface)" with no webcam.
  it("puts the maker in front of a bare name, lists cameras, and names a webcam's microphone after it", () => {
    const cam = "{5d2c4a1e-1111-4c3b-9a7f-0123456789ab}";
    const r = cleanDevices({ at: 5, devices: [
      { kind: "mouse", name: "USB Receiver", id: "HID\\VID_046D&PID_C547&MI_01&COL01\\8&1", maker: "(Standard system devices)" },
      { kind: "keyboard", name: "Razer BlackWidow V4", id: "HID\\VID_1532&PID_0287\\1" },
      { kind: "keyboard", name: "K70 RGB", id: "HID\\VID_0000&PID_0001\\1", maker: "Corsair Components, Inc." },
      { kind: "keyboard", name: "HID Keyboard Device", id: "HID\\VID_258A&PID_0049\\1", maker: "Microsoft" },
      { kind: "camera", name: "UVC Camera", id: "USB\\VID_12D1&PID_4321&MI_00\\7&1", container: cam },
      { kind: "audio", name: "Capture Input terminal (AC Interface)", id: "SWD\\MMDEVAPI\\{0.0.1.00000000}.{a1}", container: cam.toUpperCase() },
      { kind: "audio", name: "Speakers (Realtek(R) Audio)", id: "SWD\\MMDEVAPI\\{0.0.0.00000000}.{a2}", container: "{00000000-0000-0000-ffff-ffffffffffff}" },
      { kind: "audio", name: "Microphone (Realtek(R) Audio)", id: "SWD\\MMDEVAPI\\{0.0.1.00000000}.{a3}", container: "{00000000-0000-0000-ffff-ffffffffffff}" },
    ] }, 9);
    expect(r.devices.map((d) => d.name)).toEqual([
      "Logitech USB Receiver", "Razer BlackWidow V4", "Corsair Components K70 RGB", "Keyboard",
      "Huawei UVC Camera", "Huawei UVC Camera microphone", "Speakers (Realtek(R) Audio)", "Microphone (Realtek(R) Audio)",
    ]);
  });

  it("reads devices only on the PC itself, and says an older helper needs an update", async () => {
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    const base: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c) };
    const make = (link: HelperLink) => new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9 });
    const local = make({ ...base, devices: () => sim.devices() });
    const [pc] = await local.machines();
    const r = await local.devices!(pc.id);
    expect(r.kind === "done" && r.read.devices.length).toBeGreaterThan(0);
    expect(await local.devices!("someone-else")).toEqual({ kind: "unsupported", reason: "elsewhere" });
    const older = make(base);
    const [pc2] = await older.machines();
    expect(await older.devices!(pc2.id)).toEqual({ kind: "unsupported", reason: "update" });
    const cloud: RigClient = new CloudClient({ base: "https://example.invalid" });
    expect(cloud.devices).toBeUndefined();
  });

  it("gives both demo PCs their devices, with a finding each kind of PC would have", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    const atlas = await demo.devices("demo-atlas");
    const pebble = await demo.devices("demo-pebble");
    if (atlas.kind !== "done" || pebble.kind !== "done") throw new Error("no read");
    expect(titles(atlas.read.devices)).toEqual(expect.arrayContaining(["LG 27GP850, 60 of 165 Hz", "Samsung T7 on a USB 2 port"]));
    expect(atlas.read.devices.some((d) => d.kind === "bluetooth" && d.batteryPercent != null)).toBe(true);
    expect(titles(pebble.read.devices).length).toBeGreaterThan(0);
    await demo.apply("demo-atlas", [{ kind: "fix", call: { kind: "display.refreshRate", display: "LG 27GP850", hz: 165 } }], { by: "you" });
    const after = await demo.devices("demo-atlas");
    if (after.kind !== "done") throw new Error("no read");
    expect(titles(after.read.devices)).not.toContain("LG 27GP850, 60 of 165 Hz");
  });
});
