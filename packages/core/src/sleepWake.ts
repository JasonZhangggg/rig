// Sleep and wake: what stops this PC sleeping right now, what woke it lately (most of all at night), which timers will
// wake it, and which devices may. The Sleep and wake tab of My PC shows it, for desktops and laptops alike; a laptop's
// battery page keeps its own "While asleep" list of what each sleep cost.
//
// The read is the helper's own (`step.power`, helper/RigHelper/Power.cs), with admin rights, since `powercfg /requests`
// needs them: Windows' own text from powercfg /requests, /requestsoverride, /lastwake, /waketimers and /devicequery,
// Power-Troubleshooter's wake events (event 1, its WakeSourceText) from the last week, and the active plan's wake timer
// setting. The words are parsed here, so the desktop, the demo and the tests read them the same way. Only reads.
//
// What Rig can change, each on its usual card with the value now and an undo:
// - a device that wakes the PC: the native op `wake` with `device`, `powercfg /devicedisablewake` (undo: /deviceenablewake);
// - an app that keeps the PC awake: the native op `wake` with `app`, `powercfg /requestsoverride PROCESS <app> SYSTEM
//   DISPLAY AWAYMODE`, so Windows ignores its requests (undo: the same with no request types, which takes it off again);
// - wake timers for the power plan: the catalog's power.setting with the `wakeTimers` row in rules/fixes.json.
// The op carries only the device's name or the app's file name: the helper refuses one it doesn't find in its own read.

import type { NativeRule } from "./change";
import type { DiffRow } from "./model";
import { deviceMaker, withMaker } from "./devices";
import { wakeKind, wakeName, type WakeKind } from "./sleeps";
import { powerSettingOf, type ActionCall } from "./actions";

// ----- The helper's read -----

/** One wake from Power-Troubleshooter's event 1: when, and the source as Windows names it ("Device -Intel(R) Ethernet…"). */
export interface WakeEventRaw { t: number; source: string; /** When it went to sleep before, when the event says. */ slept?: number }

/** What `step.power` answers: Windows' own text from each powercfg read, missing where it failed. */
export interface SleepWakeRaw {
  requests?: string;
  overrides?: string;
  lastWake?: string;
  timers?: string;
  /** /devicequery wake_armed: the devices that may wake the PC now. */
  armed?: string;
  /** /devicequery wake_programmable: the devices that could be allowed to. */
  programmable?: string;
  wakes?: WakeEventRaw[];
  /** The devices powercfg gives only a stock name, by that name: what each really is, who made it and its USB port. */
  wakers?: { name: string; id: string; real?: string; maker?: string; port?: number }[];
  /** Allow wake timers on the active plan, plugged in and on battery: 0 off, 1 on, 2 important ones only. */
  wakeTimers?: { ac: number; dc: number } | null;
}

/** What a request keeps on: the screen, the PC itself, away mode (looks asleep, keeps running) or a task to finish. */
export type AwakeWhat = "screen" | "system" | "away" | "running";
export type AwakeBy = "app" | "driver" | "service" | "other";

/** One thing stopping the PC sleeping now. `exe` is an app's file name, which a request override takes. */
export interface AwakeReason { what: AwakeWhat; by: AwakeBy; name: string; exe?: string; why?: string }

export interface WakeEvent { t: number; name: string; kind: WakeKind; /** Between 10 PM and 7 AM, when nobody is likely to be at it. */ night: boolean; /** When it had gone to sleep, when Windows says. */ slept?: number }

export type TimerKind = "update" | "task" | "app";
export interface WakeTimerItem { name: string; kind: TimerKind; /** When it's due, as Windows wrote it ("3:30:00 AM on 12/22/2026"). */ at?: string; why?: string }

export type WakeDeviceKind = "network" | "wifi" | "keyboard" | "mouse" | "other";
/** `name` is Windows' own, which a change goes by; `label` is what the device really is, where that name is a stock one. */
export interface WakeDevice { name: string; kind: WakeDeviceKind; label?: string }

export type TimerSetting = "off" | "on" | "important";

export interface SleepWakeView {
  awake: AwakeReason[];
  /** Apps Windows is told to ignore, by file name. */
  ignored: string[];
  /** Wakes in the last week, newest first. */
  wakes: WakeEvent[];
  lastWake?: { name: string; kind: WakeKind };
  timers: WakeTimerItem[];
  devices: WakeDevice[];
  /** The plan's wake timer setting plugged in, and on battery (laptops). Missing when it wasn't read. */
  timerSetting?: { ac: TimerSetting; dc: TimerSetting };
  /** Which reads failed, by name, so the tab can say what it couldn't see rather than "none". */
  missing: ("requests" | "wakes" | "timers" | "devices")[];
}

const SECTIONS: Record<string, AwakeWhat | null> = { DISPLAY: "screen", SYSTEM: "system", AWAYMODE: "away", EXECUTION: "running", PERFBOOST: null, ACTIVELOCKSCREEN: null };
const BY: Record<string, AwakeBy> = { PROCESS: "app", DRIVER: "driver", SERVICE: "service" };
const lines = (text: string) => text.replace(/\r/g, "").split("\n");
/** The file name at the end of a Windows path, kernel paths (\Device\HarddiskVolume3\…) too. */
const baseName = (path: string) => path.trim().split(/[\\/]/).pop() ?? path.trim();
/** "Realtek High Definition Audio (HDAUDIO\FUNC_01&…)": the name without the device path in brackets. */
const noDevicePath = (s: string) => s.replace(/\s*\([A-Z]+\\[^)]*\)\s*$/i, "").trim();
/** "\Device\…\svchost.exe (WpnService)": a service's own name in brackets, else the program's. */
const serviceName = (s: string) => /\(([^()\\]+)\)\s*$/.exec(s)?.[1]?.trim() ?? baseName(s.replace(/\s*\(.*\)\s*$/, ""));
const EXE = /^[A-Za-z0-9 ._()+-]{1,96}\.exe$/i;

/** powercfg /requests: each request under the sections that keep the PC or its screen on, in Windows' order. */
export function parseRequests(text: string): AwakeReason[] {
  const out: AwakeReason[] = [];
  let what: AwakeWhat | null = null;
  let last: AwakeReason | null = null;
  for (const raw of lines(text)) {
    const line = raw.trim();
    const head = /^([A-Z]+):$/.exec(line);
    if (head && head[1] in SECTIONS) { what = SECTIONS[head[1]]; last = null; continue; }
    if (!what || !line) { last = null; continue; }
    const item = /^\[([A-Z ]+)\]\s*(.*)$/.exec(line);
    if (item) {
      const by = BY[item[1].trim()] ?? "other";
      const body = item[2].trim();
      const exe = by === "app" ? baseName(body) : undefined;
      const name = by === "app" ? exe! : by === "driver" ? noDevicePath(body) : by === "service" ? serviceName(body) : body || item[1].trim().toLowerCase();
      last = { what, by, name, ...(exe && EXE.test(exe) ? { exe } : {}) };
      out.push(last);
      continue;
    }
    // The line under a request says why, in the app's or driver's own words. "None." ends an empty section.
    if (last && !last.why && !/^none\.?$/i.test(line)) last.why = line.slice(0, 160);
  }
  return out;
}

/** powercfg /requestsoverride: the apps Windows ignores, by file name. */
export function parseOverrides(text: string): string[] {
  const out: string[] = [];
  let inApps = false;
  for (const raw of lines(text)) {
    const line = raw.trim();
    const head = /^\[([A-Z]+)\]$/.exec(line);
    if (head) { inApps = head[1] === "PROCESS"; continue; }
    if (!inApps || !line) continue;
    const name = line.replace(/(\s+(DISPLAY|SYSTEM|AWAYMODE|EXECUTION))+\s*$/i, "").trim();
    if (EXE.test(name) && !out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out;
}

/** powercfg /lastwake: the first wake source's friendly name, or its description, and what kind it is. */
export function parseLastWake(text: string): { name: string; kind: WakeKind } | undefined {
  const field = (k: string) => new RegExp(`^\\s*${k}:\\s*(.+)$`, "mi").exec(text)?.[1]?.trim();
  const type = field("Type");
  const name = field("Friendly Name") || field("Description") || (type && !/device/i.test(type) ? type : undefined);
  if (!name) return undefined;
  const said = /timer/i.test(type ?? "") ? `Timer ${name}` : name;
  return { name: wakeName(name), kind: /power button|lid/i.test(`${type} ${name}`) ? "you" : wakeKind(said) };
}

/** powercfg /waketimers: each timer, who set it, when it's due and why. */
export function parseTimers(text: string): WakeTimerItem[] {
  const out: WakeTimerItem[] = [];
  for (const raw of lines(text)) {
    const set = /^\s*Timer set by \[([A-Z]+)\]\s*(.+?)(?:\s+expires at\s+(.+?))?\.?\s*$/i.exec(raw);
    if (set) {
      const who = set[1].toUpperCase() === "SERVICE" ? serviceName(set[2]) : baseName(set[2].replace(/\s*\(.*\)\s*$/, ""));
      out.push({ name: who, kind: "app", ...(set[3] ? { at: set[3].trim() } : {}) });
      continue;
    }
    const why = /^\s*Reason:\s*(.+)$/i.exec(raw);
    const t = out[out.length - 1];
    if (!why || !t || t.why) continue;
    t.why = why[1].trim().slice(0, 200);
    // A scheduled task asked for it: its name says more than the service that holds the timer.
    const task = /'NT TASK\\(.+?)'/i.exec(t.why);
    if (task) { t.name = task[1].split("\\").pop()!.trim() || t.name; t.kind = "task"; }
    if (/updateorchestrator|windows ?update|\bUSO\b|update orchestrator/i.test(t.why)) { t.kind = "update"; if (task) t.name = "Windows Update"; }
  }
  return out;
}

/** powercfg /devicequery: one device per line; "NONE" when there are none. */
export function parseDevices(text: string): WakeDevice[] {
  const seen = new Set<string>();
  const out: WakeDevice[] = [];
  for (const raw of lines(text)) {
    const name = raw.trim();
    if (!name || /^none\.?$/i.test(name) || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, kind: deviceKind(name) });
  }
  return out;
}

export function deviceKind(name: string): WakeDeviceKind {
  if (/keyboard/i.test(name)) return "keyboard";
  if (/mouse|pointing|touchpad|trackpad/i.test(name)) return "mouse";
  const k = wakeKind(name);
  return k === "wifi" ? "wifi" : k === "network" ? "network" : "other";
}

/** What woke it, as a short name: a timer by the scheduled task that set it, a device by its name without the maker's marks. */
export function wakeEventName(source: string): string {
  if (/^\s*timer\b/i.test(source)) {
    const task = /'NT TASK\\(.+?)'/i.exec(source)?.[1]?.split("\\").pop()?.trim();
    return task ? `Timer: ${task}` : "A wake timer";
  }
  return wakeName(source) || "Windows didn't say what";
}

const KIND_WORD: Partial<Record<WakeDeviceKind, string>> = { keyboard: "keyboard", mouse: "mouse" };

/** What "HID Keyboard Device (003)" really is: "Logitech USB Receiver", else its maker and kind, else its kind and USB port. Undefined when Windows knows no more. */
export function wakerLabel(name: string, w: { id: string; real?: string; maker?: string; port?: number }): string | undefined {
  const maker = deviceMaker(w.id, w.maker), kind = KIND_WORD[deviceKind(name)] ?? "device";
  if (w.real) return withMaker(w.real, maker);
  if (maker) return withMaker(kind, maker);
  const Kind = kind[0].toUpperCase() + kind.slice(1);
  return w.port ? `${Kind} on USB port ${w.port}` : /^BTH/i.test(w.id) || /_VID&/i.test(w.id) ? `Bluetooth ${kind}` : undefined;
}

const text = (x: unknown) => (typeof x === "string" && x.trim() ? x.replace(/\s+/g, " ").trim().slice(0, 80) : undefined);
/** The labels by Windows' name. Two devices with one label each get their USB port, or their own number, so they can be told apart. */
function wakerLabels(raw: SleepWakeRaw["wakers"]): Map<string, string> {
  const list = (Array.isArray(raw) ? raw : []).flatMap((w) => {
    const name = text(w?.name), id = text(w?.id);
    if (!name || !id) return [];
    const port = Number.isInteger(w.port) && w.port! > 0 && w.port! < 100 ? w.port : undefined;
    const label = wakerLabel(name, { id: w.id, real: text(w.real), maker: text(w.maker), port });
    return label ? [{ name, label, port }] : [];
  });
  return new Map(list.map((w) => {
    const twins = list.filter((x) => x.label === w.label && deviceKind(x.name) === deviceKind(w.name));
    if (twins.length < 2 || /USB port/.test(w.label)) return [w.name, w.label];
    const apart = w.port && twins.filter((x) => x.port === w.port).length === 1 ? `USB port ${w.port}` : `${twins.indexOf(w) + 1} of ${twins.length}`;
    return [w.name, `${w.label} (${apart})`];
  }));
}

const str = (x: unknown) => (typeof x === "string" ? x : undefined);

const timerSetting = (v: number): TimerSetting => (v === 0 ? "off" : v === 2 ? "important" : "on");
const nightAt = (t: number) => { const h = new Date(t).getHours(); return h >= 22 || h < 7; };
const WEEK = 7 * 864e5;

/** The tab's view of the helper's read. Wakes older than a week are left out, and a wake Windows names twice in a row once. */
export function sleepWakeView(raw: SleepWakeRaw, now = Date.now()): SleepWakeView {
  raw = { ...raw, requests: str(raw.requests), overrides: str(raw.overrides), lastWake: str(raw.lastWake), timers: str(raw.timers), armed: str(raw.armed), programmable: str(raw.programmable), wakes: Array.isArray(raw.wakes) ? raw.wakes : undefined };
  const missing: SleepWakeView["missing"] = [];
  if (raw.requests == null) missing.push("requests");
  if (raw.wakes == null) missing.push("wakes");
  if (raw.timers == null) missing.push("timers");
  if (raw.armed == null) missing.push("devices");
  const labels = wakerLabels(raw.wakers);
  const labelOf = (source: string) => labels.get(source.replace(/^\s*device\s*-\s*/i, "").trim());
  const wakes = (raw.wakes ?? [])
    .filter((w) => !!w && typeof w === "object" && Number.isFinite(w.t) && w.t <= now + 60_000 && w.t >= now - WEEK && typeof w.source === "string")
    .sort((a, b) => b.t - a.t)
    .filter((w, i, all) => i === 0 || Math.abs(all[i - 1].t - w.t) > 60_000)
    .map((w): WakeEvent => ({
      t: w.t, name: labelOf(w.source) ?? wakeEventName(w.source), kind: wakeKind(w.source), night: nightAt(w.t),
      ...(Number.isFinite(w.slept) && w.slept! < w.t && w.t - w.slept! < 30 * 864e5 ? { slept: w.slept } : {}),
    }));
  const last = raw.lastWake ? parseLastWake(raw.lastWake) : undefined;
  const wt = raw.wakeTimers;
  return {
    awake: raw.requests ? parseRequests(raw.requests) : [],
    ignored: raw.overrides ? parseOverrides(raw.overrides) : [],
    wakes,
    ...(last ? { lastWake: last } : {}),
    timers: raw.timers ? parseTimers(raw.timers) : [],
    devices: raw.armed ? parseDevices(raw.armed).map((d) => { const label = labels.get(d.name); return label ? { ...d, label } : d; }) : [],
    ...(wt && Number.isInteger(wt.ac) && Number.isInteger(wt.dc) ? { timerSetting: { ac: timerSetting(wt.ac), dc: timerSetting(wt.dc) } } : {}),
    missing,
  };
}

// ----- Words -----

export const WAKE_KIND_LABEL: Record<WakeKind, string> = { wifi: "Wi-Fi", network: "Network card", device: "Keyboard, mouse or USB", timer: "Timer", you: "You", other: "Other", unknown: "Windows didn't say" };
export const TIMER_SETTING_LABEL: Record<TimerSetting, string> = { off: "Off", on: "On", important: "Important ones only" };

/** Wakes on their own: not the person pressing a key, the power button or opening the lid. One Windows named nothing for is most often the button, so it isn't called one. */
export const onItsOwn = (w: Pick<WakeEvent, "kind">) => w.kind !== "you" && w.kind !== "unknown";

/** The thing that woke it most at night this week, and how often, or null. */
export function topNightWaker(v: Pick<SleepWakeView, "wakes">): { name: string; kind: WakeKind; times: number } | null {
  const counts = new Map<string, { name: string; kind: WakeKind; times: number }>();
  for (const w of v.wakes) {
    if (!w.night || !onItsOwn(w)) continue;
    const c = counts.get(w.name) ?? { name: w.name, kind: w.kind, times: 0 };
    c.times++;
    counts.set(w.name, c);
  }
  return [...counts.values()].sort((a, b) => b.times - a.times)[0] ?? null;
}

export type SleepVerdict = "ok" | "look" | "unknown";

/** The tab's headline and its tone: night wakes first, then what keeps it awake now. */
export function sleepHeadline(v: SleepWakeView, word = "PC"): { tone: SleepVerdict; head: string; line: string } {
  const nights = v.wakes.filter((w) => w.night && onItsOwn(w));
  const top = topNightWaker(v);
  if (nights.length >= 2 && top) {
    return { tone: "look", head: `Woke up ${nights.length} times at night this week`, line: `Mostly ${top.name} (${top.times} ${top.times === 1 ? "time" : "times"}). Nobody was using it, so it's power and wear for nothing.` };
  }
  if (v.awake.some((a) => a.what !== "screen" || a.by === "app")) {
    const n = v.awake.length;
    return { tone: "look", head: n === 1 ? "1 thing is stopping it sleeping" : `${n} things are stopping it sleeping`, line: `While these run, the ${word} won't go to sleep by itself.` };
  }
  if (v.missing.includes("requests") && v.missing.includes("wakes")) return { tone: "unknown", head: "Rig couldn't read sleep and wake", line: `Windows didn't answer. Open this tab again in a minute.` };
  return { tone: "ok", head: "Sleeps when it should", line: nights.length ? `It woke once at night this week. Nothing is keeping it awake now.` : `Nothing is keeping it awake, and it didn't wake at night this week.` };
}

/** One row's words for a device allowed to wake the PC, with what stopping it costs. */
export function deviceWhy(d: WakeDevice, word = "PC"): string {
  switch (d.kind) {
    case "network": case "wifi": return `Network traffic can wake the ${word}. Most people don't need it unless they connect from far away.`;
    case "keyboard": return `A key press wakes the ${word}. Stop it and you'd wake it with the power button.`;
    case "mouse": return `Moving the mouse wakes the ${word}, which a bumped desk can do. Stop it and a key or the power button still wakes it.`;
    default: return `This device can wake the ${word}.`;
  }
}

/** A device by what a person would call it: the one Rig matched, or its kind when Windows only has a driver's name for it ("HID-compliant mouse"). */
export function wakeDeviceName(d: WakeDevice): string {
  if (d.label) return d.label;
  if (/^(HID|USB|PS\/2)\b/i.test(d.name) && (d.kind === "mouse" || d.kind === "keyboard")) return d.kind === "mouse" ? "A mouse" : "A keyboard";
  return d.name.replace(/\((r|tm|c)\)/gi, "").replace(/\s+/g, " ").trim();
}

/** The hour a night is over, in what Rig calls it: from then on "tonight" is the one to come, and the last one is "last night". */
export const NIGHT_OVER_H = 5;

/**
 * When a wake timer goes off, in words: "tonight at 3:30 AM". Windows writes the date the way the PC's region does, so
 * only the US order is read, and anything else stays as it was written.
 */
export function timerWhen(at: string, now = Date.now()): string {
  const plain = at.replace(/:00 (AM|PM)/, " $1");
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})? (AM|PM) on (\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(at);
  if (!m) return `at ${plain}`;
  const hour = (Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0), when = new Date(Number(m[6]), Number(m[4]) - 1, Number(m[5]), hour, Number(m[2]));
  // A date that isn't one, or one long gone or far off, is a region that writes the day first.
  if (when.getMonth() !== Number(m[4]) - 1 || when.getTime() < now - 864e5 || when.getTime() > now + 60 * 864e5) return `at ${plain}`;
  const clock = `${m[1]}:${m[2]} ${m[3]}`, today = new Date(now).setHours(0, 0, 0, 0), day = new Date(when).setHours(0, 0, 0, 0);
  const days = Math.round((day - today) / 864e5), small = hour < 6;
  // The small hours belong to the night before them.
  if ((days === 0 && (small || hour >= 18)) || (days === 1 && small && new Date(now).getHours() >= NIGHT_OVER_H)) return `tonight at ${clock}`;
  if (days === 0) return `today at ${clock}`;
  if (days === 1) return `tomorrow at ${clock}`;
  return `on ${when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} at ${clock}`;
}

/** The wake timer setting as a power.setting call: off for plugged in and battery alike. */
export function wakeTimersOff(): ActionCall {
  const info = powerSettingOf("SUB_SLEEP", "RTCWAKE")!;
  return { kind: "power.setting", subgroup: info.subgroup, setting: info.setting, ac: 0, dc: 0 };
}

// ----- The `wake` native op -----

/** A device stopped from waking the PC (allow false) or let again, or an app's requests ignored (allow false) or heeded again. */
export type WakeOp =
  | { name: "wake"; device: string; allow: boolean }
  | { name: "wake"; app: string; allow: boolean };

const DEVICE = /^[\x20-\x7e]{1,200}$/;
const DEVICE_BAD = /["`$%^|<>]/;

export const WAKE_WORDS = {
  op: "A wake step needs device (a device's name from powercfg /devicequery wake_armed) or app (an app's file name like steam.exe from powercfg /requests), and allow: false to stop it, true to let it again.",
  deviceTitle: (d: string, allow: boolean) => (allow ? `Let ${d} wake the PC` : `Stop ${d} waking the PC`),
  deviceDone: (d: string, allow: boolean) => (allow ? `Let ${d} wake the PC` : `Stopped ${d} waking the PC`),
  appTitle: (a: string, allow: boolean) => (allow ? `Let ${a} keep the PC awake again` : `Stop ${a} keeping the PC awake`),
  appDone: (a: string, allow: boolean) => (allow ? `Let ${a} keep the PC awake again` : `Stopped ${a} keeping the PC awake`),
  deviceWhy: "Only changes whether this one device may wake the PC. Undo lets it again.",
  appWhy: "Windows ignores this app's requests to stay awake, so the PC sleeps on time even while it runs. A video or download in it may stop when the PC sleeps. Undo takes the override off.",
  devicePlace: "Can wake the PC",
  appPlace: "Keeps the PC awake",
} as const;

/** "Intel(R) Ethernet Controller I225-V: can wake this PC" / "…: can't wake this PC". */
export function wakeLine(line: string | undefined): boolean | null {
  return /: can wake this PC$/m.test(line ?? "") ? true : /: can't wake this PC$/m.test(line ?? "") ? false : null;
}
/** "steam.exe: can keep this PC awake" / "steam.exe: Windows ignores it". */
export function ignoredLine(line: string | undefined): boolean | null {
  return /: Windows ignores it$/m.test(line ?? "") ? true : /: can keep this PC awake$/m.test(line ?? "") ? false : null;
}

function canonical(raw: Record<string, unknown>): WakeOp | string {
  if (typeof raw.allow !== "boolean") return WAKE_WORDS.op;
  const hasDevice = typeof raw.device === "string", hasApp = typeof raw.app === "string";
  if (hasDevice === hasApp) return WAKE_WORDS.op;
  if (hasDevice) {
    const device = (raw.device as string).trim();
    if (!DEVICE.test(device) || DEVICE_BAD.test(device)) return "device must be the device's name as powercfg /devicequery wake_armed prints it.";
    return { name: "wake", device, allow: raw.allow };
  }
  const app = (raw.app as string).trim();
  if (!EXE.test(app) || /^\./.test(app)) return "app must be the app's file name, like steam.exe, as powercfg /requests prints it.";
  return { name: "wake", app, allow: raw.allow };
}

function rows(op: WakeOp, before?: string, after?: string): DiffRow[] {
  const yesNo = (v: boolean | null, fallback: string) => (v === null ? fallback : v ? "Yes" : "No");
  if ("device" in op) {
    return [[WAKE_WORDS.devicePlace, before === undefined ? "As it is now" : yesNo(wakeLine(before), "As it is now"), after === undefined ? (op.allow ? "Yes" : "No") : yesNo(wakeLine(after), op.allow ? "Yes" : "No")]];
  }
  const said = (v: boolean | null, fallback: string) => (v === null ? fallback : v ? "No, Windows ignores it" : "Yes");
  return [[WAKE_WORDS.appPlace, before === undefined ? "As it is now" : said(ignoredLine(before), "As it is now"), after === undefined ? (op.allow ? "Yes" : "No, Windows ignores it") : said(ignoredLine(after), op.allow ? "Yes" : "No, Windows ignores it")]];
}

export const wakeRule: NativeRule<WakeOp> = {
  canonical,
  // A device only stops waking the PC; an app's requests ignored can cut a download or a video short. The helper gives the same.
  tier: (op) => ("device" in op ? 1 : 2),
  admin: true,
  reasons: (op) => ["device" in op ? WAKE_WORDS.deviceWhy : WAKE_WORDS.appWhy],
  title: (op) => ("device" in op ? WAKE_WORDS.deviceDone(op.device, op.allow) : WAKE_WORDS.appDone(op.app, op.allow)),
  rows,
};
