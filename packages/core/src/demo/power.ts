// The demo PCs' sleep and wake read, in Windows' own words, so the tab parses the demo the same way it parses a real PC.
// Atlas, the desktop, is woken most nights by its network card and by a game launcher's wake timer, and the launcher keeps
// it awake while it downloads; Comet, the laptop, is woken twice by its Wi-Fi; Pebble sleeps as it should. Changes made in
// the demo (a device stopped waking the PC, an app ignored, wake timers off) show in the next read.

import type { Change } from "../client";
import type { SleepWakeRaw, WakeEventRaw } from "../sleepWake";

export const DEMO_ETHERNET = "Realtek Gaming 2.5GbE Family Controller";
export const DEMO_WIFI = "Intel(R) Wi-Fi 6E AX211 160MHz";
export const DEMO_LAUNCHER = "PlayHubLauncher.exe";
export const DEMO_LAUNCHER_TASK = "PlayHub Nightly Update";
const KEYBOARD = "HID Keyboard Device";
const MOUSE = "HID-compliant mouse";
const TOUCHPAD = "HID-compliant touch pad";

const H = 3_600_000;

/** The early hours of `daysAgo` days back at hh:mm local time, or null when that's still to come. */
function at(daysAgo: number, hh: number, mm: number, now: number): number | null {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hh, mm, 0, 0);
  return d.getTime() <= now ? d.getTime() : null;
}

const device = (name: string) => `Device -${name}`;
const timer = (task: string) => `Timer - Windows will execute 'NT TASK\\${task}' scheduled task that requested waking the computer.`;

function wakes(id: string, now: number): WakeEventRaw[] {
  const out: WakeEventRaw[] = [];
  const add = (daysAgo: number, hh: number, mm: number, source: string) => {
    const t = at(daysAgo, hh, mm, now);
    if (t != null) out.push({ t, source, slept: t - 3 * H });
  };
  if (id === "demo-atlas") {
    // The network card most nights, the launcher's timer on three, and the person in the morning.
    for (const [d, hh, mm] of [[0, 1, 47], [1, 2, 12], [2, 1, 33], [4, 0, 58], [5, 2, 41], [6, 1, 19]] as const) add(d, hh, mm, device(DEMO_ETHERNET));
    for (const d of [0, 2, 5]) add(d, 3, 30, timer(DEMO_LAUNCHER_TASK));
    for (const d of [1, 2, 3, 4, 5, 6]) add(d, 8, 4 + d, device(KEYBOARD));
  } else if (id === "demo-comet") {
    add(1, 2, 51, device(DEMO_WIFI));
    add(3, 4, 6, device(DEMO_WIFI));
    for (const d of [1, 2, 3, 4]) add(d, 7, 45 + d, "Power Button");
  } else {
    for (const d of [1, 2, 3, 4, 5, 6]) add(d, 7, 30 + d, device(KEYBOARD));
  }
  return out.sort((a, b) => b.t - a.t);
}

/** The changes made here and still made: which devices may no longer wake the PC, and which apps Windows ignores. */
function made(changes: readonly Change[]) {
  const noWake = new Set<string>(), ignored = new Set<string>();
  for (const c of [...changes].reverse()) {
    if (c.status !== "applied") continue;
    for (const a of c.applied) {
      if (a.step.kind !== "native" || a.step.op.name !== "wake") continue;
      const op = a.step.op;
      if ("device" in op) { if (op.allow) noWake.delete(op.device); else noWake.add(op.device); }
      else if (op.allow) ignored.delete(op.app.toLowerCase());
      else ignored.add(op.app.toLowerCase());
    }
  }
  return { noWake, ignored };
}

const clockWords = (t: number) => {
  const d = new Date(t);
  const h = d.getHours() % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, "0")}:00 ${d.getHours() < 12 ? "AM" : "PM"} on ${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
};

/** The helper's read on a demo PC. `wakeTimers` is the plan's setting as the demo's made-up settings hold it. */
export function demoSleepWake(id: string, changes: readonly Change[], wakeTimers: { ac: number; dc: number } | undefined, now = Date.now()): SleepWakeRaw {
  const { noWake, ignored } = made(changes);
  const atlas = id === "demo-atlas", comet = id === "demo-comet";
  const devices = atlas ? [DEMO_ETHERNET, KEYBOARD, MOUSE] : comet ? [DEMO_WIFI, KEYBOARD, TOUCHPAD] : [KEYBOARD, MOUSE];
  const launcherOn = atlas && !ignored.has(DEMO_LAUNCHER.toLowerCase());
  const requests = [
    "DISPLAY:", "None.", "",
    "SYSTEM:", ...(atlas ? ["[DRIVER] Realtek High Definition Audio (HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_14629D86&REV_1001\\5&2A3E8C0F&0&0001)", "An audio stream is currently in use."] : ["None."]), "",
    "AWAYMODE:", "None.", "",
    "EXECUTION:", ...(launcherOn ? [`[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\PlayHub\\${DEMO_LAUNCHER}`, "Downloading game updates"] : ["None."]), "",
    "PERFBOOST:", "None.", "",
    "ACTIVELOCKSCREEN:", "None.",
  ].join("\r\n");
  const overrides = ["[SERVICE]", "", "[PROCESS]", ...[...ignored].map((a) => `${a === DEMO_LAUNCHER.toLowerCase() ? DEMO_LAUNCHER : a} DISPLAY SYSTEM AWAYMODE`), "", "[DRIVER]", ""].join("\r\n");
  const next = new Date(now);
  next.setDate(next.getDate() + (next.getHours() >= 3 ? 1 : 0));
  next.setHours(3, 30, 0, 0);
  const timers = atlas
    ? [`Timer set by [SERVICE] \\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe (SystemEventsBroker) expires at ${clockWords(next.getTime())}.`, `  Reason: Windows will execute 'NT TASK\\${DEMO_LAUNCHER_TASK}' scheduled task that requested waking the computer.`].join("\r\n")
    : "There are no active wake timers in the system.";
  const list = wakes(id, now);
  const last = list.find((w) => w.t <= now);
  const lastName = last ? last.source.replace(/^Device -/, "").replace(/^Timer.*$/, "Timer") : null;
  const lastWake = last && lastName
    ? ["Wake History Count - 1", "Wake History [0]", "  Wake Source Count - 1", "  Wake Source [0]", lastName === "Power Button" ? "    Type: Fixed Feature" : lastName === "Timer" ? "    Type: Wake Timer" : "    Type: Device", `    ${lastName === "Timer" ? "Owner" : "Friendly Name"}: ${lastName === "Power Button" ? "Power Button" : lastName}`].join("\r\n")
    : "Wake History Count - 0";
  return {
    requests,
    overrides,
    lastWake,
    timers,
    armed: devices.filter((d) => !noWake.has(d)).join("\r\n") || "NONE",
    programmable: devices.join("\r\n"),
    wakes: list,
    wakeTimers: wakeTimers ?? null,
  };
}
