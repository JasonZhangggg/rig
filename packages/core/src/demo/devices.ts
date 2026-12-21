// The demo PCs' devices. Atlas, the tower: its LG runs at 60 of 165 Hz with HDR off, a Samsung T7 sits on a USB 2
// port, a controller stopped with code 43, and a Bluetooth headset reports its battery. Pebble, the laptop: HDR off on
// its OLED screen, a Bluetooth mouse nearly flat, and a dock's network adapter with no driver. Comet: nothing wrong, and
// its camera turned off in Device Manager on purpose. Screens come from the
// inventory, so a refresh rate the demo changed shows here too.
//
// Sound and printers: Atlas plays through its desk speakers with the headset beside them, and its HP OfficeJet is
// offline with three jobs stuck. Pebble's Brother laser is ready and default. Comet has only Windows' own PDF printer.
// The changes made here in the demo (a default speaker or printer, a device restarted, a Bluetooth device forgotten,
// jobs cleared, a printer removed) are played over what each PC reads, like the drivers tab does.

import type { Device, DevicesRead } from "../devices";
import type { Inventory } from "../telemetry";
import type { ScreenInfo } from "../screens";
import type { Change } from "../client";
import type { Command, HelperStep, NativeOp } from "../change";
import type { Endpoint, Sound } from "../sound";
import type { Printer, PrintersRead } from "../printers";
import { actionForProblem, bluetoothAddress, deviceActionCommand, type DeviceAction } from "../deviceActions";
import type { AnyDemoCard } from "./cards";

const HDR_SCREENS = new Set(["LG 27GP850"]);

/** Each screen with its HDR as the demo's Screens set it, once they've been read, else as the PC came. */
function screens(inv: Inventory, oled: boolean, layout?: ScreenInfo[]): Device[] {
  return inv.displays.map((d) => {
    const own = layout?.find((s) => s.name === d.name);
    const hdr = own ? own.hdr : HDR_SCREENS.has(d.name) || (oled && d.connection === "internal") ? "off" as const : null;
    return { kind: "monitor", name: d.name, id: d.name, refreshHz: d.refreshHz, maxRefreshHz: d.maxRefreshHz, ...(hdr ? { hdr } : {}) };
  });
}

/** An endpoint id in Windows' shape, made from a short number so each demo PC's are its own. */
const ep = (flow: 0 | 1, n: string) => `{0.0.${flow}.00000000}.{${n.padStart(8, "0")}-0000-4000-8000-00000000000${flow}}`;
const sw = (id: string) => `SWD\\MMDEVAPI\\${id}`;

const A_SPEAKERS = ep(0, "a1"), A_HEADPHONES = ep(0, "a2"), A_SHURE = ep(1, "a3"), A_HANDSFREE = ep(1, "a4");
const P_SPEAKERS = ep(0, "b1"), P_MIC = ep(1, "b2");
const C_SPEAKERS = ep(0, "c1");

const atlas: Device[] = [
  { kind: "mouse", name: "Logitech G502 X LIGHTSPEED", id: "HID\\VID_046D&PID_C547&MI_01&COL01\\8&1B2C3D4E&0&0000" },
  { kind: "keyboard", name: "Keychron K8 Pro", id: "HID\\VID_3434&PID_0280&MI_00\\8&2A3B4C5D&0&0000" },
  { kind: "audio", name: "Speakers (Realtek USB Audio)", id: sw(A_SPEAKERS) },
  { kind: "audio", name: "Headphones (WH-1000XM5)", id: sw(A_HEADPHONES) },
  { kind: "audio", name: "Microphone (Shure MV7+)", id: sw(A_SHURE) },
  { kind: "audio", name: "Headset (WH-1000XM5 Hands-Free)", id: sw(A_HANDSFREE) },
  { kind: "controller", name: "8BitDo Ultimate 2C", id: "USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4", problem: 43 },
  { kind: "usb", name: "Samsung T7", id: "SCSI\\DISK&VEN_SAMSUNG&PROD_PSSD_T7\\7&1A2B3C4D&0&000000", usb: { now: 2, best: 3 } },
  { kind: "usb", name: "Logitech USB Receiver", id: "USB\\VID_046D&PID_C547\\5&2B3C4D5E&0&3" },
  { kind: "bluetooth", name: "WH-1000XM5", id: "BTHENUM\\DEV_A0B1C2D3E4F5\\7&2D3B5A8&0&BLUETOOTHDEVICE_A0B1C2D3E4F5", batteryPercent: 80 },
  { kind: "bluetooth", name: "Intel(R) Wireless Bluetooth(R)", id: "USB\\VID_8087&PID_0033\\5&3C4D5E6F&0&14" },
];

const pebble: Device[] = [
  { kind: "mouse", name: "ASUS Precision Touchpad", id: "HID\\ASUE140A&COL01\\5&1A2B3C4D&0&0000" },
  { kind: "keyboard", name: "Standard PS/2 Keyboard", id: "ACPI\\ASUS2001\\4&1F2E3D4C&0" },
  { kind: "audio", name: "Speakers (Realtek(R) Audio)", id: sw(P_SPEAKERS) },
  { kind: "audio", name: "Microphone Array (Intel Smart Sound)", id: sw(P_MIC) },
  { kind: "usb", name: "Realtek USB GbE Family Controller", id: "USB\\VID_0BDA&PID_8153\\000001000000", problem: 28 },
  { kind: "bluetooth", name: "MX Master 3S", id: "BTHLE\\DEV_D4E5F6A7B8C9\\7&3E4F5A6B&0&D4E5F6A7B8C9", batteryPercent: 15 },
  { kind: "bluetooth", name: "Intel(R) Wireless Bluetooth(R)", id: "USB\\VID_8087&PID_0036\\5&4D5E6F7A&0&10" },
];

const comet: Device[] = [
  { kind: "mouse", name: "ASUS Precision Touchpad", id: "HID\\ASUF1416&COL01\\5&2B3C4D5E&0&0000" },
  { kind: "keyboard", name: "Standard PS/2 Keyboard", id: "ACPI\\ASUS2002\\4&2E3D4C5B&0" },
  { kind: "audio", name: "Speakers (Realtek(R) Audio)", id: sw(C_SPEAKERS) },
  { kind: "controller", name: "Xbox Wireless Controller", id: "USB\\VID_045E&PID_0B12\\3039363431313739383135353630" },
  { kind: "bluetooth", name: "MediaTek Bluetooth Adapter", id: "USB\\VID_0E8D&PID_0717\\000000000" },
  { kind: "camera", name: "Integrated Camera", id: "USB\\VID_13D3&PID_56FB&MI_00\\6&2A3B4C5D&0&0000", problem: 22 },
];

const end = (id: string, name: string, isDefault = false, isCalls = isDefault): Endpoint => ({ id, name, isDefault, isCalls });

const SOUND: Record<"atlas" | "pebble" | "comet", Sound> = {
  atlas: {
    outputs: [end(A_SPEAKERS, "Speakers (Realtek USB Audio)", true), end(A_HEADPHONES, "Headphones (WH-1000XM5)")],
    inputs: [end(A_SHURE, "Microphone (Shure MV7+)", true), end(A_HANDSFREE, "Headset (WH-1000XM5 Hands-Free)")],
  },
  pebble: { outputs: [end(P_SPEAKERS, "Speakers (Realtek(R) Audio)", true)], inputs: [end(P_MIC, "Microphone Array (Intel Smart Sound)", true)] },
  comet: { outputs: [end(C_SPEAKERS, "Speakers (Realtek(R) Audio)", true)], inputs: [] },
};

const pr = (name: string, o: Partial<Printer>): Printer => ({ name, isDefault: false, state: "ready", jobs: 0, stuck: 0, port: "network", builtIn: false, shared: false, ...o });
const PDF = pr("Microsoft Print to PDF", { port: "file", builtIn: true });

const PRINTERS: Record<"atlas" | "pebble" | "comet", PrintersRead> = {
  atlas: {
    list: [pr("HP OfficeJet Pro 9015e", { isDefault: true, state: "offline", jobs: 3, stuck: 3 }), pr("Canon PIXMA TS6420", { port: "usb" }), PDF],
    windowsPicks: true, spooler: "running",
  },
  pebble: { list: [pr("Brother HL-L2350DW", { isDefault: true }), PDF, pr("OneNote (Desktop)", { port: "file", builtIn: true })], windowsPicks: false, spooler: "running" },
  comet: { list: [{ ...PDF, isDefault: true }], windowsPicks: true, spooler: "running" },
};

const which = (inv: Inventory): "atlas" | "pebble" | "comet" => (inv.machine.kind !== "laptop" ? "atlas" : inv.machine.id === "demo-comet" ? "comet" : "pebble");

/** The pnputil action and device a demo device command names, from its change script. */
function commandAction(cmd: Command): { action: DeviceAction; id: string } | null {
  const m = /pnputil \/(restart|remove)-device '([^']+)'/.exec(cmd.run);
  return m ? { action: m[1] === "restart" ? "restart" : "reinstall", id: m[2] } : null;
}

/** Each applied change's step, oldest first. */
function appliedSteps(changes: readonly Change[] = []): HelperStep[] {
  const out: HelperStep[] = [];
  for (const c of [...changes].reverse()) {
    if (c.status !== "applied") continue;
    for (const a of c.applied) if (a.step.kind === "native" || a.step.kind === "command") out.push(a.step);
  }
  return out;
}

/** Sets one endpoint as the default for apps and calls in its list. */
const setDefault = (list: Endpoint[], id: string) => { if (list.some((e) => e.id === id)) for (const e of list) { e.isDefault = e.id === id; e.isCalls = e.id === id; } };

/** The demo PC's devices, sound and printers, with the changes made here played over them. */
export function demoDevices(inv: Inventory, now: number, changes?: readonly Change[], layout?: ScreenInfo[]): DevicesRead {
  const pc = which(inv);
  const rest = pc === "atlas" ? atlas : pc === "comet" ? comet : pebble;
  let devices: Device[] = [...screens(inv, pc === "pebble", layout), ...structuredClone(rest)];
  const sound = structuredClone(SOUND[pc]);
  const printers = structuredClone(PRINTERS[pc]);
  for (const step of appliedSteps(changes)) {
    if (step.kind === "command") {
      const a = commandAction(step.cmd);
      const d = a && devices.find((x) => x.id === a.id);
      if (d && actionForProblem(d.problem) === a.action) delete d.problem;
      continue;
    }
    const op: NativeOp = step.op;
    if (op.name === "audioDefault") setDefault(op.flow === "render" ? sound.outputs : sound.inputs, op.endpoint);
    else if (op.name === "bluetoothForget") {
      const gone = devices.find((d) => bluetoothAddress(d.id) === op.address);
      if (!gone) continue;
      // Its sound devices go with it, as Windows' do.
      const goneAudio = (e: Endpoint) => e.name.includes(gone.name);
      devices = devices.filter((d) => d !== gone && !(d.kind === "audio" && d.name.includes(gone.name)));
      for (const flow of [sound.outputs, sound.inputs]) {
        const wasDefault = flow.some((e) => goneAudio(e) && e.isDefault);
        flow.splice(0, flow.length, ...flow.filter((e) => !goneAudio(e)));
        if (wasDefault && flow[0]) setDefault(flow, flow[0].id);
      }
    } else if (op.name === "printer" && op.action === "default") {
      for (const p of printers.list) p.isDefault = p.name === op.printer;
      printers.windowsPicks = false;
    } else if (op.name === "printerAdmin") {
      const p = printers.list.find((x) => x.name === op.printer);
      if (!p) continue;
      if (op.action === "clearJobs") { p.jobs = 0; p.stuck = 0; }
      else printers.list = printers.list.filter((x) => x !== p);
    }
  }
  return { at: now, devices, sound, printers };
}

// ----- The cards the Devices tab opens, made from what the demo PC reads now -----

let made = 0;
const jobsText = (n: number) => `${n} ${n === 1 ? "job" : "jobs"} waiting`;

/** The helper's line for the defaults, as Audio.cs writes it. */
function soundLineOf(sound: Sound, flow: "render" | "capture", picked: string): string {
  const list = flow === "render" ? sound.outputs : sound.inputs;
  const name = (e?: Endpoint) => e?.name ?? "None";
  return `Default: ${name(list.find((e) => e.isDefault))} | Calls: ${name(list.find((e) => e.isCalls))} | Picked: ${name(list.find((e) => e.id === picked))}`;
}

const CLASS: Partial<Record<Device["kind"], string>> = { controller: "HIDClass", audio: "AudioEndpoint", bluetooth: "Bluetooth", mouse: "Mouse", keyboard: "Keyboard", camera: "Camera" };
const pnpRead = (d: Device, ok: boolean) => [
  `FriendlyName : ${d.name}`, `Class        : ${CLASS[d.kind] ?? "USB"}`, `Status       : ${ok ? "OK" : "Error"}`,
  `Problem      : ${ok ? "CM_PROB_NONE" : `CM_PROB_${d.problem}`}`, `InstanceId   : ${d.id}`,
].join("\n");

/**
 * A card for one of the Devices tab's steps, made from the demo PC's read now so its Now and After match the picture,
 * or null when the step isn't one of them.
 */
export function demoDeviceCard(read: DevicesRead, step: HelperStep): AnyDemoCard | null {
  const n = ++made;
  const base = { ask: "", asks: /(?!)/, says: "", key: `devices:${n}` as const };
  if (step.kind === "command") {
    const a = commandAction(step.cmd);
    const d = a && read.devices.find((x) => x.id === a.id);
    if (!a || !d) return null;
    const cmd = deviceActionCommand(a.action, d.id, d.name);
    if (typeof cmd === "string") return null;
    const fixed = !d.problem || actionForProblem(d.problem) === a.action;
    const output = a.action === "restart"
      ? `Restarting device:  ${d.id}\nDevice restarted successfully.`
      : `Removing device:  ${d.id}\nDevice removed successfully.\nScanning for device hardware changes.\nScan complete.`;
    return { ...base, title: cmd.does, cmd: step.cmd, read: pnpRead(d, !d.problem), values: [["On", "On"]], after: pnpRead(d, fixed), output };
  }
  const op = step.op;
  const sound = read.sound, printers = read.printers;
  switch (op.name) {
    case "audioDefault": {
      if (!sound) return null;
      const list = op.flow === "render" ? sound.outputs : sound.inputs;
      if (!list.some((e) => e.id === op.endpoint)) return null;
      const after = structuredClone(sound);
      setDefault(op.flow === "render" ? after.outputs : after.inputs, op.endpoint);
      return { ...base, title: "Change the default", op, read: soundLineOf(sound, op.flow, op.endpoint), values: [], after: soundLineOf(after, op.flow, op.endpoint) };
    }
    case "bluetoothForget": {
      const d = read.devices.find((x) => bluetoothAddress(x.id) === op.address);
      return d ? { ...base, title: `Forget ${d.name}`, op, read: `Paired: ${d.name}`, values: [], after: "Not paired" } : null;
    }
    case "printer": {
      const p = printers?.list.find((x) => x.name === op.printer);
      if (!printers || !p) return null;
      const state = p.state === "offline" ? "Offline" : "Ready";
      if (op.action === "testPage") return { ...base, title: `Print a test page on ${p.name}`, op, read: `${p.name}: ${state}`, values: [], after: `${p.name}: Printing` };
      const def = printers.list.find((x) => x.isDefault)?.name ?? "None";
      const picks = printers.windowsPicks ? "on" : "off";
      return { ...base, title: `Make ${p.name} the default printer`, op, read: `Default: ${def} | Windows picks: ${picks} | Picked: ${p.name} (${state})`, values: [], after: `Default: ${p.name} | Windows picks: off | Picked: ${p.name} (${state})` };
    }
    case "printerAdmin": {
      const p = printers?.list.find((x) => x.name === op.printer);
      if (!p) return null;
      if (op.action === "clearJobs") return { ...base, title: `Clear stuck jobs on ${p.name}`, op, read: `${p.name}: ${jobsText(p.jobs)}`, values: [], after: `${p.name}: ${jobsText(0)}`, output: `Cancelled ${p.jobs} ${p.jobs === 1 ? "job" : "jobs"}.` };
      return { ...base, title: `Remove ${p.name}`, op, read: `${p.name}: installed, ${jobsText(p.jobs)}`, values: [], after: `${p.name}: not installed` };
    }
    default:
      return null;
  }
}

/** What the demo's microphone meter hears: a voice that rises and falls, so the meter moves like a real one. */
export function demoLevels(t: number): number[] {
  return Array.from({ length: 10 }, (_, i) => Math.max(0, Math.min(100, Math.round(34 + 30 * Math.sin(t / 260 + i * 0.6) + 12 * Math.sin(i * 2.1 + t / 90)))));
}
