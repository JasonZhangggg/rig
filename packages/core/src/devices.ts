// The devices plugged into a PC, as the helper reads them when My PC's Devices tab opens (helper/RigHelper/Devices.cs),
// grouped by kind, and what Rig finds about them in plain words: a Device Manager problem code's meaning and fix, a
// fast drive on a slow USB port, a screen below its best refresh rate or with HDR off, a low Bluetooth battery.
// Printers (printers.ts) and drivers (drivers.ts) join the same list, so the tab's title counts all of it.
// The refresh rate has a fix in Rig's catalog; a device can be restarted or reinstalled and a Bluetooth device forgotten
// (deviceActions.ts). The rest gives steps and a question for Ask.

import type { ActionCall } from "./actions";
import type { CrashCausesView } from "./crashCauses";
import { findingAction } from "./deviceActions";
import { changedBeforeCrashes, classWords, crashesBegan, driverDumps, dumpsWords, oldGraphicsDriver, rollbackTarget, versionWords, type DriversRead } from "./drivers";
import { cleanPrinters, printerFinding, printerNeedsLook, type PrintersRead } from "./printers";
import type { PCEvent } from "./recordings";
import { cleanSound, isMicrophoneId, type Sound } from "./sound";

export type DeviceKind = "monitor" | "mouse" | "keyboard" | "audio" | "camera" | "controller" | "usb" | "bluetooth" | "other";

export interface Device {
  kind: DeviceKind;
  name: string;
  /** Windows' device instance id. A screen's is its name, the one the refresh rate fix takes. */
  id: string;
  /** Device Manager's problem code (ConfigManagerErrorCode). Missing when Windows reports none. */
  problem?: number;
  /** 0 to 100, for a Bluetooth device that tells Windows its battery. */
  batteryPercent?: number;
  /** A drive on a USB cable: the USB it runs at now, and the fastest it can do. */
  usb?: { now: 2 | 3; best: 2 | 3 };
  refreshHz?: number;
  maxRefreshHz?: number;
  /** A screen that can show HDR, and whether it's on. Missing when the screen can't. */
  hdr?: "on" | "off";
}

export interface DevicesRead {
  at: number;
  devices: Device[];
  /** Speakers and microphones with Windows' defaults (sound.ts). Missing from a helper too old to read them. */
  sound?: Sound;
  /** Printers, their queues and the print service (printers.ts). Missing from a helper too old to read them. */
  printers?: PrintersRead;
}

export type DevicesReply =
  | { kind: "done"; read: DevicesRead }
  /** elsewhere: it reads from the Rig app on that PC. update: this PC's helper is too old to read devices. */
  | { kind: "unsupported"; reason: "elsewhere" | "update" };

export interface DeviceFinding {
  id: string;
  /** The device's id, to mark its row and open it: a printer's is its name. */
  device: string;
  what: "problem" | "printer" | "crashes" | "refresh" | "slowPort" | "battery" | "oldDriver";
  title: string;
  /** What to do, in a sentence. */
  next: string;
  /** The longer how, for what the row opens. Empty when what it opens says it all itself. */
  steps: string;
  /** The question for Ask, naming the device. */
  ask: string;
  /** Rig's own catalog fix, when one does it: it goes through the review sheet like any other change. */
  fix?: ActionCall[];
}

const KINDS: readonly DeviceKind[] = ["monitor", "mouse", "keyboard", "audio", "camera", "controller", "usb", "bluetooth", "other"];

/** Code 45: Windows remembers the device but it isn't plugged in now. That's not a problem. */
const UNPLUGGED = 45;
/** Code 22: someone turned the device off in Device Manager, usually on purpose. Listed, never counted. */
const TURNED_OFF = 22;
/** A screen's best rate must reach this to count, as health.ts has it: 60 against 70 isn't worth a change. */
const SMOOTH_HZ = 75;
const LOW_BATTERY = 20;

const RESTART = "Restart the PC.";
const REPLUG = "Unplug it, wait a few seconds and plug it back in, or try another USB port.";
const DRIVER = "Install the newest driver from the maker's website, then restart.";

/** Device Manager's problem codes (Microsoft's list), each as what it means here and what to do. */
const PROBLEMS: Record<number, [short: string, why: string, fix: string]> = {
  1: ["isn't set up right", "Windows couldn't set the device up.", DRIVER],
  3: ["has a damaged driver", "Its driver may be damaged, or Windows is short of memory.", `Close some apps and restart. If it stays, ${DRIVER.toLowerCase()}`],
  10: ["couldn't start", "Windows tried to start the device and it didn't answer.", `${REPLUG} If it stays, ${DRIVER.toLowerCase()}`],
  12: ["clashes with another device", "Two devices want the same resources.", "Turn off a device you don't use, or update the BIOS from the board maker's site."],
  14: ["needs a restart", "The device works after Windows restarts.", RESTART],
  18: ["needs its driver again", "Its driver has to be installed again.", DRIVER],
  19: ["has damaged settings in Windows", "Windows' record of the device is incomplete or damaged.", `Uninstall the device in Device Manager, restart, and let Windows find it again. ${DRIVER}`],
  21: ["is being removed", "Windows is removing the device.", RESTART],
  22: ["is turned off", "Someone turned the device off in Windows.", "Turn it on in Device Manager (right-click it, Enable device), or ask Rig to."],
  24: ["is missing or has no driver", "Windows can't find the device, or it's missing a driver.", `${REPLUG} ${DRIVER}`],
  28: ["has no driver", "Windows has no driver for the device, so it can't use it.", DRIVER],
  29: ["is turned off in the BIOS", "The PC's firmware turned the device off.", "Turn it on in the BIOS setup, or ask Rig how for this PC."],
  31: ["has a driver that didn't load", "Windows couldn't load the device's driver.", DRIVER],
  32: ["has its driver set not to start", "The device's driver is turned off.", DRIVER],
  33: ["can't be set up", "Windows can't tell what the device needs. The device may be faulty.", "Try it in another port or PC. If it fails there too, contact its maker."],
  34: ["needs setting up by hand", "Windows can't set the device up by itself.", "Follow the maker's instructions for setting it up."],
  35: ["isn't known to the BIOS", "The PC's firmware doesn't list the device.", "Update the BIOS from the board maker's site."],
  37: ["has a driver that failed to start", "The device's driver failed when it started.", DRIVER],
  38: ["has an old copy of its driver loaded", "An earlier copy of the driver is still in memory.", RESTART],
  39: ["has a missing or damaged driver", "The driver may be damaged or missing.", DRIVER],
  40: ["is missing its driver's settings", "Windows' record of the driver is missing.", DRIVER],
  41: ["can't be found", "Windows loaded the driver but can't find the device.", `${REPLUG} If you removed it, uninstall it in Device Manager.`],
  42: ["is listed twice", "Windows found the same device twice.", RESTART],
  43: ["stopped after it reported a problem", "The device told Windows something went wrong, so Windows stopped it. A cable or port can cause this, or the device may be failing.", `${REPLUG} If it stays, ${DRIVER.toLowerCase()}`],
  44: ["was shut down by an app", "An app or service turned the device off.", RESTART],
  46: ["is waiting for Windows to shut down", "Windows is shutting down.", RESTART],
  47: ["is ready to be unplugged", "It was prepared for safe removal.", "Unplug it and plug it back in."],
  48: ["is blocked for a known problem", "Windows blocked its driver because it causes problems.", "Get a newer driver from the maker's website."],
  49: ["can't be added", "Windows' list of devices is too full.", "Restart. If it stays, ask Rig how to clear old devices out."],
  50: ["couldn't take all its settings", "Windows couldn't apply all the device's settings.", RESTART],
  51: ["is waiting for another device", "It starts after another device does.", "This usually clears by itself. Restart if it stays."],
  52: ["has an unsigned driver", "Windows can't check who made the driver, so it won't load it.", "Get a signed driver from the maker's website."],
  54: ["is failing and resetting", "The device failed and Windows is resetting it.", "Wait a minute. Restart if it stays."],
  56: ["is still being set up", "Windows is still setting the device up.", "Wait a minute, then restart if it stays."],
};

/** A problem code in plain words. An unknown one still says what to try. */
export function problemWords(code: number): { short: string; why: string; fix: string; known: boolean } {
  const p = PROBLEMS[code];
  return p
    ? { short: p[0], why: p[1], fix: p[2], known: true }
    : { short: `has a problem (code ${code})`, why: "Windows reports a problem with this device that Rig has no words for yet.", fix: `${RESTART} If it stays, unplug it and plug it back in, then ${DRIVER.toLowerCase()}`, known: false };
}

/** Whether a person can unplug it: a part on the board or in a slot can't be tried in another port. */
const unplugs = (id: string) => /^(usb|hid|bth|scsi|sd|hidbth)/i.test(id);
/** What to do about a problem, for this device. */
const fixFor = (id: string, p: { fix: string }) => (unplugs(id) ? p.fix : p.fix.replace(REPLUG, RESTART));

export const isTurnedOff = (d: Device) => d.problem === TURNED_OFF;
const hasProblem = (d: Device) => !!d.problem && d.problem !== UNPLUGGED && d.problem !== TURNED_OFF;
const slowPort = (d: Device) => d.usb?.best === 3 && d.usb.now === 2;
const belowBest = (d: Device) => d.refreshHz != null && d.maxRefreshHz != null && d.maxRefreshHz > d.refreshHz && d.maxRefreshHz >= SMOOTH_HZ;
const lowBattery = (d: Device) => d.batteryPercent != null && d.batteryPercent <= LOW_BATTERY;

const ORDER: DeviceFinding["what"][] = ["problem", "printer", "crashes", "slowPort", "battery", "refresh", "oldDriver"];

/** What else the tab reads that can need a look. */
export interface DeviceContext {
  printers?: PrintersRead;
  drivers?: DriversRead;
  /** What Windows logged and the crash dumps it kept, to tell whether a driver's crashes began after it changed. */
  events?: readonly PCEvent[];
  crashes?: CrashCausesView | null;
  now?: number;
}

/** Everything worth a look, problems first: the devices, the printers, and the drivers behind new crashes. */
export function deviceFindings(devices: readonly Device[], { printers, drivers, events = [], crashes, now = Date.now() }: DeviceContext = {}): DeviceFinding[] {
  const out: DeviceFinding[] = [];
  for (const d of devices) {
    const add = (what: DeviceFinding["what"], f: Omit<DeviceFinding, "id" | "device" | "what">) => out.push({ id: `${what}:${d.id}`, device: d.id, what, ...f });
    if (hasProblem(d)) {
      const p = problemWords(d.problem!), fixes = findingAction(d);
      add("problem", {
        title: `${d.name} ${p.short}`,
        next: fixes === "restart" ? `Restarting it often clears this. If not, ${unplugs(d.id) ? "unplug it and try another port" : "restart the PC"}.` : fixes === "reinstall" ? "Setting it up again usually fixes this. If not, install the maker's newest driver." : fixFor(d.id, p),
        steps: `${p.why} ${fixFor(d.id, p)} Windows reports it as problem code ${d.problem} in Device Manager.`,
        ask: `My ${d.name} shows problem code ${d.problem} in Device Manager${p.known ? ` (it ${p.short})` : ""}. How do I fix it?`,
      });
    }
    if (belowBest(d)) {
      add("refresh", {
        title: `${d.name}, ${d.refreshHz} of ${d.maxRefreshHz} Hz`,
        next: `Games and scrolling look smoother at ${d.maxRefreshHz} Hz. Nothing else changes.`,
        steps: "Rig shows the rate now and after before anything changes, and you can undo it from Changes. Check your cable can carry the higher rate: DisplayPort, or HDMI 2.0 or newer.",
        ask: `My ${d.name} runs at ${d.refreshHz} Hz but can do ${d.maxRefreshHz} Hz. Should I change it, and does my cable allow it?`,
        fix: [{ kind: "display.refreshRate", display: d.id, hz: d.maxRefreshHz! }],
      });
    }
    if (slowPort(d)) {
      add("slowPort", {
        title: `${d.name} on a USB 2 port`,
        next: "Plug it into a USB 3 port, often blue or marked SS, for much faster copies.",
        steps: "The drive can do USB 3 but runs at USB 2 speed now. Use the cable that came with it: a USB 2 cable or hub holds it back too. On a desktop, the ports on the back of the board are usually the fastest.",
        ask: `My ${d.name} runs at USB 2 speed but can do USB 3. Which port on this PC should I use?`,
      });
    }
    if (lowBattery(d)) {
      add("battery", {
        title: `${d.name} battery at ${d.batteryPercent}%`,
        next: "Charge it soon.",
        steps: "Windows reads this from the device itself, so it can lag a little behind the device's own light or app.",
        ask: `My ${d.name} battery is at ${d.batteryPercent}%. How long will it last, and how do I make it last longer?`,
      });
    }
  }
  if (printers?.spooler === "stopped") {
    out.push({
      id: "printer:service", device: "", what: "printer", title: "Windows' print service is stopped, so nothing prints",
      next: "Restart the PC: the service starts with it.", steps: "", ask: "Windows' print service (Spooler) is stopped, so nothing prints. How do I start it, and why did it stop?",
    });
  } else {
    for (const p of printers?.list.filter(printerNeedsLook) ?? []) out.push({ id: `printer:${p.name}`, device: p.name, what: "printer", steps: "", ...printerFinding(p) });
  }
  for (const d of drivers?.devices ?? []) {
    const kind = classWords(d.class).toLowerCase(), version = versionWords(d.current), back = rollbackTarget(d);
    if (d.problem && d.problem !== UNPLUGGED && d.problem !== TURNED_OFF && !devices.some((x) => x.id.toUpperCase() === d.device.toUpperCase())) {
      const p = problemWords(d.problem);
      out.push({ id: `driver-problem:${d.device}`, device: d.device, what: "problem", title: `${tidyName(d.name)} ${p.short}`, next: fixFor(d.device, p), steps: `${p.why} ${fixFor(d.device, p)} Windows reports it as problem code ${d.problem} in Device Manager.`, ask: `My ${d.name} shows problem code ${d.problem} in Device Manager. How do I fix it?` });
    }
    const link = changedBeforeCrashes(d, events, now), dumps = driverDumps(d, crashes);
    if (link || dumps) {
      out.push({
        id: `crashes:${d.device}`, device: d.device, what: "crashes",
        title: link ? crashesBegan(d, link) : dumpsWords(dumps!).replace(/, this driver$/, `, your ${kind} driver`),
        next: [link && dumps ? `${dumps.count === dumps.of ? dumps.of === 1 ? "The crash dump points" : dumps.of === 2 ? "Both crash dumps point" : "Every crash dump points" : `${dumps.count} of ${dumps.of} crash dumps point`} at it too.` : "", back ? `Going back to ${versionWords(back)} is a quick way to check.` : "Installing the maker's newest one is a good next step."].filter(Boolean).join(" "),
        steps: "", ask: `Crashes began after my ${kind} driver changed to ${version}. What should I do?`,
      });
    } else if (oldGraphicsDriver(d, now)) {
      out.push({ id: `old-driver:${d.device}`, device: d.device, what: "oldDriver", title: "Graphics driver is over a year old", next: "Newer ones fix crashes and run new games better.", steps: "", ask: "How do I update my graphics driver safely?" });
    }
  }
  return out.sort((a, b) => ORDER.indexOf(a.what) - ORDER.indexOf(b.what));
}

/**
 * What could be better but isn't wrong: a screen under its best rate or an old graphics driver, as Home's findings for
 * them have it. Listed apart, never counted as needing a look. HDR left off is a matter of taste, so only its screen says it.
 */
export const worthKnowing = (f: Pick<DeviceFinding, "what">) => f.what === "refresh" || f.what === "oldDriver";

/** The tab's title, in Safety's words: how many of the rows under it need a look. */
export function devicesSummary(findings: readonly DeviceFinding[]): string {
  const n = findings.filter((f) => !worthKnowing(f)).length;
  return n === 0 ? "Nothing needs a look" : n === 1 ? "One thing needs a look" : `${n} things need a look`;
}

/** A device's name without the marks Windows writes in it: "Intel(R) Wireless Bluetooth(R)" as "Intel Wireless Bluetooth". */
export const tidyName = (name: string) => name.replace(/\((r|tm|c)\)|[®™©]/gi, "").replace(/\s+/g, " ").trim();

/** A device's state in a word or two, for the end of its line. Nothing for one that just works. */
export function deviceState(d: Device): string {
  if (isTurnedOff(d)) return "Turned off";
  if (hasProblem(d)) return "Not working";
  if (d.kind === "monitor" && d.refreshHz != null) return belowBest(d) ? `${d.refreshHz} of ${d.maxRefreshHz} Hz` : `${d.refreshHz} Hz`;
  if (d.batteryPercent != null) return `Battery ${d.batteryPercent}%`;
  return d.usb ? (slowPort(d) ? "Slow USB port" : `USB ${d.usb.now}`) : "";
}

/** One grey line under a device's name. */
export function deviceLine(d: Device): string {
  if (isTurnedOff(d)) return "Turned off in Windows";
  if (hasProblem(d)) {
    const p = problemWords(d.problem!);
    if (!p.known) return `Problem code ${d.problem}`;
    const s = p.short.replace(/^(is|has) /, "");
    return `${s[0].toUpperCase()}${s.slice(1)} (code ${d.problem})`;
  }
  const parts: string[] = [];
  if (d.refreshHz != null) parts.push(d.maxRefreshHz != null && d.maxRefreshHz > d.refreshHz ? `${d.refreshHz} of ${d.maxRefreshHz} Hz` : `${d.refreshHz} Hz`);
  if (d.hdr) parts.push(`HDR ${d.hdr}`);
  if (d.usb) parts.push(d.usb.now < d.usb.best ? `On a USB ${d.usb.now} port, can do USB ${d.usb.best}` : `USB ${d.usb.now}`);
  if (d.batteryPercent != null) parts.push(`Battery ${d.batteryPercent}%`);
  return parts.length ? parts.join(", ") : "Working";
}

const isKind = (k: unknown): k is DeviceKind => (KINDS as readonly unknown[]).includes(k);
const text = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const whole = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
const gen = (v: unknown) => (v === 2 || v === 3 ? v : undefined);

// Makers of mice, keyboards, controllers, cameras and headsets, by the USB vendor id in a device's id. Chip makers
// whose parts go into other brands' devices are left out, since their name isn't the device's maker.
const USB_MAKERS: Record<string, string> = {
  "046D": "Logitech", "1532": "Razer", "1B1C": "Corsair", "045E": "Microsoft", "054C": "Sony", "057E": "Nintendo",
  "1038": "SteelSeries", "3434": "Keychron", "1E7D": "ROCCAT", "0B05": "ASUS", "413C": "Dell", "17EF": "Lenovo",
  "046A": "Cherry", "05AC": "Apple", "2DC8": "8BitDo", "0738": "Mad Catz", "0E6F": "PDP", "0B0E": "Jabra",
  "047F": "Poly", "1395": "EPOS", "1050": "Yubico", "12D1": "Huawei", "0FD9": "Elgato", "2833": "Meta", "28DE": "Valve",
  "3297": "ZSA",
};
/** What Windows writes for a driver's maker when the device's own maker isn't known. */
const NO_MAKER = /^\(?(standard|generic|compatible)\b|^microsoft\b|^windows\b|^\(?unknown/i;
/** Kinds whose name Rig puts the maker in front of: a monitor's name comes from the inventory, an audio endpoint's and a Bluetooth device's are what Windows' own settings show. */
const MAKER_KINDS = new Set<DeviceKind>(["mouse", "keyboard", "camera", "controller", "usb"]);

/** The device's maker: Windows' own when it names one, or the USB vendor in its id. */
export function deviceMaker(id: string, maker?: string): string | undefined {
  if (maker && !NO_MAKER.test(maker)) return maker;
  const vid = id.match(/VID[_&](?:02)?([0-9A-F]{4})(?![0-9A-F])/i)?.[1]?.toUpperCase();
  return vid ? USB_MAKERS[vid] : undefined;
}

/** "USB Receiver" as "Logitech USB Receiver": the maker in front when the name doesn't already have it. */
export function withMaker(name: string, maker?: string): string {
  if (!maker) return name;
  let m = maker.trim();
  for (let was = ""; was !== m;) { was = m; m = m.replace(/,?\s+(inc|ltd|llc|corp|corporation|co|gmbh|technologies|technology)\.?,?$/i, "").trim(); }
  return !m || name.toLowerCase().includes(m.toLowerCase()) ? name : `${m} ${name}`;
}

/** The container Windows gives every built-in part: it groups nothing. */
const PC_ITSELF = /^\{?0{8}-0{4}-0{4}-f{4}-f{12}\}?$/i;

/** The helper's answer, read as outside data: unknown kinds, blank names and figures out of range are dropped. */
export function cleanDevices(raw: unknown, now: number): DevicesRead {
  const r = (raw ?? {}) as { at?: unknown; devices?: unknown; sound?: unknown; printers?: unknown };
  const devices: Device[] = [];
  // Each device's container (Windows' id for one physical thing), to name a webcam's microphone after the webcam.
  const containers = new Map<Device, string>();
  for (const x of Array.isArray(r.devices) ? r.devices : []) {
    const o = (x ?? {}) as Record<string, unknown>;
    const id = text(o.id, 400);
    let name = text(o.name);
    if (!isKind(o.kind) || !name || !id) continue;
    // What Windows calls a mouse or keyboard whose own name it doesn't know says nothing to a person.
    name = name.replace(/^HID-compliant mouse$/i, "Mouse").replace(/^HID Keyboard Device$/i, "Keyboard");
    if (MAKER_KINDS.has(o.kind)) name = withMaker(name, deviceMaker(id, text(o.maker, 60) || undefined));
    const d: Device = { kind: o.kind, name, id };
    const container = text(o.container, 40);
    if (container && !PC_ITSELF.test(container)) containers.set(d, container.toLowerCase());
    const problem = whole(o.problem, 1, 999);
    if (problem) d.problem = problem;
    const battery = whole(o.batteryPercent, 0, 100);
    if (battery != null) d.batteryPercent = battery;
    const usb = o.usb as { now?: unknown; best?: unknown } | undefined;
    const usbNow = gen(usb?.now), usbBest = gen(usb?.best);
    if (usbNow && usbBest) d.usb = { now: usbNow, best: usbBest };
    const hz = whole(o.refreshHz, 1, 1000), maxHz = whole(o.maxRefreshHz, 1, 1000);
    if (hz) d.refreshHz = hz;
    if (hz && maxHz) d.maxRefreshHz = Math.max(hz, maxHz);
    if (o.hdr === "on" || o.hdr === "off") d.hdr = o.hdr;
    devices.push(d);
  }
  // Windows names a webcam's microphone after a part inside it ("Capture Input terminal (AC Interface)").
  for (const d of devices) {
    const c = containers.get(d);
    if (d.kind !== "audio" || !c || !isMicrophoneId(d.id)) continue;
    const cam = devices.find((x) => x.kind === "camera" && containers.get(x) === c);
    if (cam) d.name = `${cam.name} microphone`;
  }
  const sound = cleanSound(r.sound), printers = cleanPrinters(r.printers);
  return { at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : now, devices, ...(sound ? { sound } : {}), ...(printers ? { printers } : {}) };
}
