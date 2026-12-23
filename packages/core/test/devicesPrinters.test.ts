import { describe, expect, it } from "vitest";
import {
  actionForProblem, bluetoothAddress, canonicalNative, checkStep, cleanDevices, cleanPrinters, cleanSound, cleanSoundTest, deviceActionCommand, deviceActions, deviceFindings, devicesSummary,
  findingAction, nativeRows, printerFacts, printerName, printerState, soundLine, stepsTitle, type Device, type Printer, type PrintersRead,
} from "../src";
import { DemoClient } from "../src/demo";

const SPEAKERS = "{0.0.0.00000000}.{000000a1-0000-4000-8000-000000000000}";
const HEADPHONES = "{0.0.0.00000000}.{000000a2-0000-4000-8000-000000000000}";
const MIC = "{0.0.1.00000000}.{000000a3-0000-4000-8000-000000000001}";

const printer = (name: string, o: Partial<Printer> = {}): Printer => ({ name, isDefault: false, state: "ready", jobs: 0, stuck: 0, port: "network", builtIn: false, shared: false, ...o });
const read = (list: Printer[], o: Partial<PrintersRead> = {}): PrintersRead => ({ list, windowsPicks: true, spooler: "running", ...o });

describe("the Devices tab's steps get Rig's own tiers", () => {
  const tier = (op: unknown) => { const v = checkStep({ kind: "native", op: op as never }); return v.status === "allowed" ? v.tier : v.refused; };

  it("a default speaker or microphone is green and puts back exactly", () => {
    expect(tier({ name: "audioDefault", flow: "render", endpoint: HEADPHONES })).toBe(1);
    expect(tier({ name: "audioDefault", flow: "capture", endpoint: MIC })).toBe(1);
  });

  it("refuses a default whose id isn't an endpoint, or whose flow doesn't match it", () => {
    expect(canonicalNative({ name: "audioDefault", flow: "render", endpoint: MIC })).toBe("That id is a microphone's, not a speaker's.");
    expect(canonicalNative({ name: "audioDefault", flow: "render", endpoint: "SWD\\MMDEVAPI\\x" })).toMatch(/endpoint must be/);
    expect(canonicalNative({ name: "audioDefault", flow: "both", endpoint: SPEAKERS })).toMatch(/flow must be/);
  });

  it("forgetting a Bluetooth device is red: Rig can't pair it again", () => {
    expect(tier({ name: "bluetoothForget", address: "a0:b1:c2:d3:e4:f5" })).toBe(3);
    expect(canonicalNative({ name: "bluetoothForget", address: "a0:b1:c2:d3:e4:f5" })).toEqual({ name: "bluetoothForget", address: "A0B1C2D3E4F5" });
    expect(canonicalNative({ name: "bluetoothForget", address: "not an address" })).toMatch(/12 hex digits/);
  });

  it("a default printer and a test page are green; clearing jobs is amber; removing a printer is red", () => {
    expect(tier({ name: "printer", printer: "Canon PIXMA TS6420", action: "default" })).toBe(1);
    expect(tier({ name: "printer", printer: "Canon PIXMA TS6420", action: "testPage" })).toBe(1);
    expect(tier({ name: "printerAdmin", printer: "HP OfficeJet Pro 9015e", action: "clearJobs" })).toBe(2);
    expect(tier({ name: "printerAdmin", printer: "HP OfficeJet Pro 9015e", action: "remove" })).toBe(3);
    const admin = checkStep({ kind: "native", op: { name: "printerAdmin", printer: "HP", action: "clearJobs" } });
    expect(admin.status === "allowed" && admin.admin).toBe(true);
    const asYou = checkStep({ kind: "native", op: { name: "printer", printer: "HP", action: "default" } });
    expect(asYou.status === "allowed" && asYou.admin).toBe(false);
  });

  it("won't remove a printer Windows comes with, or one shared from another PC", () => {
    expect(tier({ name: "printerAdmin", printer: "Microsoft Print to PDF", action: "remove" })).toMatch(/comes with Windows/);
    expect(tier({ name: "printerAdmin", printer: "\\\\office-pc\\HP LaserJet", action: "remove" })).toMatch(/shared from another PC/);
    // Clearing a shared printer's jobs is still fine.
    expect(tier({ name: "printerAdmin", printer: "\\\\office-pc\\HP LaserJet", action: "clearJobs" })).toBe(2);
  });

  it("takes a printer's name only as Windows writes one", () => {
    expect(printerName("HP OfficeJet Pro 9015e")).toBe("HP OfficeJet Pro 9015e");
    expect(printerName("\\\\office-pc\\HP LaserJet")).toBe("\\\\office-pc\\HP LaserJet");
    for (const bad of ["", " HP", "C:\\Windows\\HP", "HP\nOfficeJet", "x".repeat(221), 5]) expect(printerName(bad)).toBeNull();
    expect(canonicalNative({ name: "printer", printer: "HP", action: "delete" })).toMatch(/default or testPage/);
  });

  it("titles each in the changes log", () => {
    expect(stepsTitle([{ kind: "native", op: { name: "audioDefault", flow: "render", endpoint: HEADPHONES } }])).toBe("Changed the default speaker");
    expect(stepsTitle([{ kind: "native", op: { name: "printerAdmin", printer: "HP", action: "clearJobs" } }])).toBe("Cleared stuck print jobs");
    expect(stepsTitle([{ kind: "native", op: { name: "bluetoothForget", address: "A0B1C2D3E4F5" } }])).toBe("Forgot a Bluetooth device");
  });
});

describe("restart and reinstall a device", () => {
  const pad: Device = { kind: "controller", name: "8BitDo Ultimate 2C", id: "USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4", problem: 43 };

  it("both are red cards on pnputil, since neither can be undone, and need admin rights", () => {
    for (const a of ["restart", "reinstall"] as const) {
      const cmd = deviceActionCommand(a, pad.id, pad.name);
      if (typeof cmd === "string") throw new Error(cmd);
      const v = checkStep({ kind: "command", cmd });
      expect(v.status).toBe("allowed");
      if (v.status !== "allowed") return;
      expect(v.tier).toBe(3);
      expect(v.admin).toBe(true);
      expect(v.commands.filter((c) => c.script === "run").map((c) => c.says)).toContain(a === "restart" ? "pnputil: restarts a device" : "pnputil: removes a device");
    }
  });

  it("each stops for a kind of device Windows needs before pnputil runs", () => {
    const cmd = deviceActionCommand("reinstall", pad.id, pad.name);
    if (typeof cmd === "string") throw new Error(cmd);
    const lines = cmd.run.split("\n");
    expect(lines[1]).toMatch(/'System', 'DiskDrive'/);
    expect(lines.slice(2)).toEqual(["pnputil /remove-device 'USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4'", "pnputil /scan-devices"]);
  });

  it("offers neither for a screen, a drive or an id Rig can't quote", () => {
    expect(deviceActions({ kind: "monitor", name: "LG", id: "LG 27GP850" })).toEqual([]);
    expect(deviceActions({ kind: "usb", name: "Samsung T7", id: "SCSI\\DISK&VEN_SAMSUNG&PROD_PSSD_T7\\7&1" })).toEqual([]);
    expect(deviceActions({ kind: "usb", name: "Stick", id: "USBSTOR\\DISK&VEN_SANDISK\\1" })).toEqual([]);
    expect(deviceActions({ kind: "mouse", name: "Odd", id: "HID\\VID_1'2\\1" })).toEqual([]);
    expect(deviceActions(pad)).toEqual(["restart", "reinstall"]);
    expect(deviceActionCommand("restart", "SCSI\\DISK&VEN_X\\1", "x")).toMatch(/drives/);
  });

  it("a problem's main button is the action that usually clears it, or none", () => {
    expect(actionForProblem(43)).toBe("restart");
    expect(actionForProblem(10)).toBe("restart");
    expect(actionForProblem(19)).toBe("reinstall");
    expect(actionForProblem(28)).toBeNull();
    expect(actionForProblem(22)).toBeNull();
    expect(findingAction(pad)).toBe("restart");
    expect(findingAction({ ...pad, id: "SCSI\\DISK&VEN_X\\1", problem: 10 })).toBeNull();
  });

  it("reads a paired Bluetooth device's address, and none for the PC's own radio", () => {
    expect(bluetoothAddress("BTHENUM\\DEV_A0B1C2D3E4F5\\7&2D3B5A8&0&BLUETOOTHDEVICE_A0B1C2D3E4F5")).toBe("A0B1C2D3E4F5");
    expect(bluetoothAddress("BTHLE\\DEV_d4e5f6a7b8c9\\7&3E4F5A6B&0&D4E5F6A7B8C9")).toBe("D4E5F6A7B8C9");
    expect(bluetoothAddress("USB\\VID_8087&PID_0033\\5&3C4D5E6F&0&14")).toBeNull();
    expect(bluetoothAddress("BTHLEDEVICE\\{0000180F-0000-1000-8000-00805F9B34FB}_DEV_VID&02046D\\8&1")).toBeNull();
  });
});

describe("sound", () => {
  it("reads the defaults from the helper as outside data", () => {
    const s = cleanSound({ outputs: [{ id: SPEAKERS, name: "Speakers", isDefault: true, isCalls: true }, { id: MIC, name: "Wrong flow" }, { id: HEADPHONES, name: "  " }], inputs: [{ id: MIC.toUpperCase(), name: "Mic", isDefault: true }] });
    expect(s).toEqual({ outputs: [{ id: SPEAKERS, name: "Speakers", isDefault: true, isCalls: true }], inputs: [{ id: MIC, name: "Mic", isDefault: true, isCalls: false }] });
    expect(cleanSound(undefined)).toBeUndefined();
  });

  it("the card shows the default before and after, and the calls device only when it was set apart", () => {
    const op = { name: "audioDefault", flow: "render", endpoint: HEADPHONES } as const;
    const before = "Default: Speakers (Realtek USB Audio) | Calls: Speakers (Realtek USB Audio) | Picked: Headphones (WH-1000XM5)";
    expect(soundLine(before)).toEqual({ default: "Speakers (Realtek USB Audio)", calls: "Speakers (Realtek USB Audio)", picked: "Headphones (WH-1000XM5)" });
    expect(nativeRows(op, before)).toEqual([["Default speaker", "Speakers (Realtek USB Audio)", "Headphones (WH-1000XM5)"]]);
    expect(nativeRows(op, "Default: Speakers | Calls: Headset | Picked: Headphones")).toEqual([["Default speaker", "Speakers", "Headphones"], ["For calls", "Headset", "Headphones"]]);
  });

  it("the meter's answer is only levels, capped, and a refusal says what to do", () => {
    expect(cleanSoundTest({ levels: [5, 200, -3, "x"] })).toEqual({ kind: "heard", levels: [5, 100, 0, 0] });
    expect(cleanSoundTest({ played: true })).toEqual({ kind: "played" });
    const no = cleanSoundTest({ reason: "privacy" });
    expect(no.kind === "failed" && no.message).toMatch(/Let desktop apps access your microphone/);
  });
});

describe("printers", () => {
  const said = (r: PrintersRead) => deviceFindings([], { printers: r }).map((f) => f.title);

  it("lists each printer that needs a look, with how many jobs are stuck and the first thing to check", () => {
    const r = read([printer("Canon PIXMA TS6420", { port: "usb" }), printer("HP OfficeJet Pro 9015e", { isDefault: true, state: "offline", jobs: 3, stuck: 3 }), printer("Brother HL", { state: "paused" }), printer("Epson", { problem: "jammed", state: "error" })]);
    expect(said(r)).toEqual(["HP OfficeJet Pro 9015e is offline with 3 jobs stuck", "Brother HL is paused", "Epson says: paper jam"]);
    expect(deviceFindings([], { printers: r })[0].next).toBe("Check it's on and on the same network as this PC. If the jobs stay stuck, clear them.");
    // One plugged in by its cable isn't told about the network.
    expect(deviceFindings([], { printers: read([printer("Canon", { port: "usb", state: "offline" })]) })[0].next).toBe("Check it's on and its cable is in at both ends.");
  });

  it("says nothing of printers that are ready, or low on ink", () => {
    expect(said(read([printer("Brother HL-L2350DW"), printer("HP", { problem: "lowToner" }), printer("Microsoft Print to PDF", { builtIn: true, port: "file" })]))).toEqual([]);
  });

  it("names the printer for stuck jobs at one of Windows' own, and only the print service once that's stopped", () => {
    expect(said(read([printer("Microsoft Print to PDF", { builtIn: true, jobs: 1, stuck: 1 })]))).toEqual(["1 job stuck at Microsoft Print to PDF"]);
    expect(said(read([printer("A", { state: "offline" })], { spooler: "stopped" }))).toEqual(["Windows' print service is stopped, so nothing prints"]);
  });

  it("says a printer's state in a word or two", () => {
    expect([printer("A", { isDefault: true }), printer("B"), printer("C", { state: "offline", stuck: 2, jobs: 2 }), printer("D", { problem: "lowPaper" }), printer("E", { builtIn: true })].map(printerState)).toEqual(["Default", "Ready", "Offline", "Paper low", "To a file"]);
  });

  it("what a printer says of itself: its state, what it reports, its queue and its port", () => {
    expect(printerFacts(printer("HP", { state: "offline", jobs: 3, stuck: 3, problem: "lowToner" })).map((f) => `${f.text}:${f.tone}`)).toEqual(["Offline:look", "Ink or toner low:quiet", "3 jobs stuck:look", "Network:quiet"]);
    expect(printerFacts(printer("\\\\pc\\HP", { shared: true, jobs: 1 })).map((f) => f.text)).toEqual(["Ready", "1 job waiting", "Shared from another PC"]);
  });

  it("reads the helper's list as outside data: one default, stuck never more than waiting", () => {
    const r = cleanPrinters({ list: [{ name: "A", isDefault: true, jobs: 2, stuck: 9, state: "nonsense" }, { name: "B", isDefault: true, port: "usb" }, { name: "bad\u0007" }], windowsPicks: false, spooler: "running" })!;
    expect(r.list.map((p) => [p.name, p.isDefault, p.state, p.jobs, p.stuck, p.port])).toEqual([["A", true, "ready", 2, 2, "other"], ["B", false, "ready", 0, 0, "usb"]]);
    expect(r.windowsPicks).toBe(false);
  });

  it("the cards' rows: the default printer and Windows picking it, and the jobs waiting", () => {
    const def = { name: "printer", printer: "Canon PIXMA TS6420", action: "default" } as const;
    expect(nativeRows(def, "Default: HP OfficeJet Pro 9015e | Windows picks: on | Picked: Canon PIXMA TS6420 (Ready)")).toEqual([["Default printer", "HP OfficeJet Pro 9015e", "Canon PIXMA TS6420"], ["Windows picks the default", "On", "Off"]]);
    expect(nativeRows({ name: "printerAdmin", printer: "HP", action: "clearJobs" }, "HP: 3 jobs waiting", "HP: 0 jobs waiting")).toEqual([["Jobs waiting", "3", "0"]]);
    expect(nativeRows({ name: "printerAdmin", printer: "HP", action: "remove" }, "HP: installed, 0 jobs waiting", "HP: not installed")).toEqual([["Printer", "Installed", "Removed"]]);
  });

  it("an old helper's read has no sound or printers, so those sections don't show", () => {
    expect(cleanDevices({ devices: [] }, 1)).toEqual({ at: 1, devices: [] });
  });
});

describe("the demo", () => {
  it("Atlas: clearing the HP's stuck jobs and making the Canon default show in the next read, and Undo puts them back", async () => {
    DemoClient.pace = 0;
    const c = new DemoClient();
    const first = await c.devices!("demo-atlas");
    if (first.kind !== "done") throw new Error("no read");
    expect(deviceFindings([], { printers: first.read.printers }).map((f) => f.title)).toEqual(["HP OfficeJet Pro 9015e is offline with 3 jobs stuck"]);
    const clear = await c.previewStep!("demo-atlas", { kind: "native", op: { name: "printerAdmin", printer: "HP OfficeJet Pro 9015e", action: "clearJobs" } });
    if (clear.outcome !== "ready") throw new Error("not ready");
    expect(clear.verdict.tier).toBe(2);
    expect(clear.read).toBe("HP OfficeJet Pro 9015e: 3 jobs waiting");
    await c.applyStep!("demo-atlas", clear.nonce, { title: "Cleared", by: "you" });
    const def = await c.previewStep!("demo-atlas", { kind: "native", op: { name: "printer", printer: "Canon PIXMA TS6420", action: "default" } });
    if (def.outcome !== "ready") throw new Error("not ready");
    const applied = await c.applyStep!("demo-atlas", def.nonce, { title: "Default", by: "you" });
    const after = await c.devices!("demo-atlas");
    if (after.kind !== "done") throw new Error("no read");
    const hp = after.read.printers!.list.find((p) => p.name === "HP OfficeJet Pro 9015e")!;
    expect([hp.jobs, hp.isDefault]).toEqual([0, false]);
    expect(after.read.printers!.list.find((p) => p.isDefault)?.name).toBe("Canon PIXMA TS6420");
    if (applied.outcome === "applied") await c.undoStep!("demo-atlas", applied.undo.id);
    const back = await c.devices!("demo-atlas");
    expect(back.kind === "done" && back.read.printers!.list.find((p) => p.isDefault)?.name).toBe("HP OfficeJet Pro 9015e");
    DemoClient.pace = 1;
  });

  it("Atlas: the headphones become the default speaker, the controller's restart clears code 43, and forgetting the headset takes its sound devices", async () => {
    DemoClient.pace = 0;
    const c = new DemoClient();
    const r = await c.devices!("demo-atlas");
    if (r.kind !== "done") throw new Error("no read");
    const phones = r.read.sound!.outputs.find((e) => e.name.startsWith("Headphones"))!;
    const p1 = await c.previewStep!("demo-atlas", { kind: "native", op: { name: "audioDefault", flow: "render", endpoint: phones.id } });
    if (p1.outcome !== "ready") throw new Error("not ready");
    expect(p1.verdict.tier).toBe(1);
    expect(nativeRows({ name: "audioDefault", flow: "render", endpoint: phones.id }, p1.read)).toEqual([["Default speaker", "Speakers (Realtek USB Audio)", "Headphones (WH-1000XM5)"]]);
    await c.applyStep!("demo-atlas", p1.nonce, { title: "x", by: "you" });
    const pad = r.read.devices.find((d) => d.problem === 43)!;
    const cmd = deviceActionCommand("restart", pad.id, pad.name);
    if (typeof cmd === "string") throw new Error(cmd);
    const p2 = await c.previewStep!("demo-atlas", { kind: "command", cmd });
    if (p2.outcome !== "ready") throw new Error("not ready");
    expect(p2.verdict.tier).toBe(3);
    await c.applyStep!("demo-atlas", p2.nonce, { title: "x", by: "you" });
    const p3 = await c.previewStep!("demo-atlas", { kind: "native", op: { name: "bluetoothForget", address: "A0B1C2D3E4F5" } });
    if (p3.outcome !== "ready") throw new Error("not ready");
    expect(p3.read).toBe("Paired: WH-1000XM5");
    await c.applyStep!("demo-atlas", p3.nonce, { title: "x", by: "you" });
    const after = await c.devices!("demo-atlas");
    if (after.kind !== "done") throw new Error("no read");
    expect(after.read.devices.find((d) => d.id === pad.id)?.problem).toBeUndefined();
    expect(after.read.devices.some((d) => d.name.includes("WH-1000XM5"))).toBe(false);
    // The headphones went with the headset, so the speakers are the default again.
    expect(after.read.sound!.outputs.map((e) => [e.name, e.isDefault])).toEqual([["Speakers (Realtek USB Audio)", true]]);
    const heard = await c.soundTest!("demo-atlas", "capture", after.read.sound!.inputs[0].id);
    expect(heard.kind === "heard" && heard.levels.length).toBe(10);
    DemoClient.pace = 1;
  });
});

describe("the Devices tab's title counts its printers", () => {
  it("counts each printer that needs a look with the findings, and a stopped print service once", () => {
    const sum = (ds: Device[], printers: PrintersRead) => devicesSummary(deviceFindings(ds, { printers }));
    const off = printer("HP OfficeJet", { state: "offline" }), ok = printer("Brother HL"), pdf = printer("Microsoft Print to PDF", { builtIn: true });
    expect(sum([], read([ok, pdf]))).toBe("Nothing needs a look");
    expect(sum([], read([off, ok]))).toBe("One thing needs a look");
    expect(sum([], read([off, printer("Canon", { state: "error" })], { spooler: "stopped" }))).toBe("One thing needs a look");
    const pad: Device = { id: "u", kind: "usb", name: "Pad", problem: 43 };
    expect(sum([pad], read([off]))).toBe("2 things need a look");
  });
});

describe("the demo PCs' firmware", () => {
  it("reads the same boot mode and Secure Boot wherever Rig asks", async () => {
    const c = new DemoClient();
    for (const id of ["demo-atlas", "demo-pebble", "demo-comet"]) {
      const f = await c.firmware(id), b = await c.bootDisk(id);
      expect([id, f?.bootMode.toLowerCase()]).toEqual([id, b?.bootMode]);
      expect([id, f?.secureBoot === "legacy" ? "not supported" : f?.secureBoot]).toEqual([id, b?.secureBoot]);
    }
  });
});
