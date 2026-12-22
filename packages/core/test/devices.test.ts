import { describe, expect, it } from "vitest";
import { CloudClient, LocalClient, MemoryStore, cleanDevices, deviceFindings, deviceGroups, deviceLine, devicesSummary, isTurnedOff, problemWords, type Device, type HelperLink, type RigClient } from "../src";
import { DemoClient, SimulatedLink, fixtures } from "../src/demo";

const screen = (over: Partial<Device> = {}): Device => ({ kind: "monitor", name: "LG 27GP850", id: "LG 27GP850", refreshHz: 60, maxRefreshHz: 165, hdr: "off", ...over });
const titles = (ds: Device[]) => deviceFindings(ds).map((f) => f.title);

describe("device findings", () => {
  it("offers the screen's best refresh rate through Rig's own fix", () => {
    const [f] = deviceFindings([screen({ hdr: undefined })]);
    expect(f.title).toBe("LG 27GP850, 60 of 165 Hz");
    expect(f.fix).toEqual([{ kind: "display.refreshRate", display: "LG 27GP850", hz: 165 }]);
    expect(f.fixLabel).toBe("Use 165 Hz");
    expect(f.ask).toContain("LG 27GP850");
  });

  it("leaves a screen alone when it already runs at its best, or its best is only a little faster", () => {
    expect(titles([screen({ refreshHz: 165, hdr: undefined }), screen({ name: "Dell P2422H", id: "Dell P2422H", refreshHz: 60, maxRefreshHz: 60, hdr: undefined }), screen({ refreshHz: 60, maxRefreshHz: 70, hdr: undefined })])).toEqual([]);
  });

  it("says HDR is off with the steps, and offers no button since Rig has no fix for it", () => {
    const [f] = deviceFindings([screen({ refreshHz: 165 })]);
    expect(f.title).toBe("HDR is off on LG 27GP850");
    expect(f.steps).toMatch(/Settings, System, Display/);
    expect(f.fix).toBeUndefined();
    expect(titles([screen({ refreshHz: 165, hdr: "on" })])).toEqual([]);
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
    expect(f.next).toMatch(/another USB port/);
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
    expect(deviceGroups([off]).map((g) => g.devices.map((d) => d.name))).toEqual([["Integrated Camera"]]);
  });

  it("says a Bluetooth battery is low, and shows any battery on the device's line", () => {
    const low: Device = { kind: "bluetooth", name: "MX Master 3S", id: "BTHLE\\DEV_1", batteryPercent: 15 };
    expect(titles([low])).toEqual(["MX Master 3S battery at 15%"]);
    expect(titles([{ ...low, batteryPercent: 80 }])).toEqual([]);
    expect(deviceLine({ ...low, batteryPercent: 80 })).toBe("Battery 80%");
  });

  it("puts problems first, then speed, then the rest", () => {
    const fs = deviceFindings([screen(), { kind: "bluetooth", name: "Mouse", id: "b", batteryPercent: 5 }, { kind: "mouse", name: "Pad", id: "m", problem: 10 }]);
    expect(fs.map((f) => f.what)).toEqual(["problem", "refresh", "battery", "hdr"]);
    // The refresh rate and HDR are worth knowing, not wrong.
    expect(devicesSummary(fs)).toBe("2 things need a look");
    expect(devicesSummary([])).toBe("Nothing needs a look");
  });
});

describe("device groups", () => {
  it("lists devices by kind in a fixed order, and leaves out empty kinds", () => {
    const gs = deviceGroups([{ kind: "usb", name: "T7", id: "u" }, screen(), { kind: "mouse", name: "G502", id: "m" }]);
    expect(gs.map((g) => g.label)).toEqual(["Monitors", "Mice", "USB"]);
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
      "Logitech USB Receiver", "Razer BlackWidow V4", "Corsair Components K70 RGB", "HID Keyboard Device",
      "Huawei UVC Camera", "Huawei UVC Camera microphone", "Speakers (Realtek(R) Audio)", "Microphone (Realtek(R) Audio)",
    ]);
    expect(deviceGroups(r.devices).map((g) => g.label)).toEqual(["Mice", "Keyboards", "Audio", "Cameras"]);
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
