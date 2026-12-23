// Sleep and wake: Windows' own powercfg words read the way the tab shows them, the headline a person sees, and the `wake`
// op's rules (what it keeps, its tier, its rows), with the wake timer setting through the catalog's power.setting.
import { describe, expect, it } from "vitest";
import {
  checkStep, parseDevices, parseLastWake, parseOverrides, parseRequests, parseTimers, powerSettingOf, sleepHeadline, sleepWakeView, stepsTitle, timerWhen, topNightWaker,
  validateCall, wakeDeviceName, wakeTimersOff, type Step,
} from "../src";
import { demoSleepWake } from "../src/demo/power";

const REQUESTS = [
  "DISPLAY:", "[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\Mozilla Firefox\\firefox.exe", "Playing video", "",
  "SYSTEM:", "[DRIVER] Realtek High Definition Audio (HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897\\5&2A3E8C0F&0&0001)", "An audio stream is currently in use.", "",
  "AWAYMODE:", "None.", "",
  "EXECUTION:", "[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\PlayHub\\PlayHubLauncher.exe", "Downloading game updates",
  "[SERVICE] \\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe (wuauserv)", "Windows Update is installing an update.", "",
  "PERFBOOST:", "[PROCESS] \\Device\\HarddiskVolume3\\Windows\\explorer.exe", "", "ACTIVELOCKSCREEN:", "None.",
].join("\r\n");

describe("reading powercfg", () => {
  it("lists what keeps the PC or its screen on, by app, driver and service, with each one's own reason", () => {
    expect(parseRequests(REQUESTS)).toEqual([
      { what: "screen", by: "app", name: "firefox.exe", exe: "firefox.exe", why: "Playing video" },
      { what: "system", by: "driver", name: "Realtek High Definition Audio", why: "An audio stream is currently in use." },
      { what: "running", by: "app", name: "PlayHubLauncher.exe", exe: "PlayHubLauncher.exe", why: "Downloading game updates" },
      { what: "running", by: "service", name: "wuauserv", why: "Windows Update is installing an update." },
    ]);
  });

  it("reads an idle PC as nothing, not as a request named None", () => {
    expect(parseRequests("DISPLAY:\r\nNone.\r\n\r\nSYSTEM:\r\nNone.\r\n\r\nAWAYMODE:\r\nNone.\r\n")).toEqual([]);
  });

  it("reads the apps Windows ignores, the last wake, wake timers and devices", () => {
    expect(parseOverrides("[SERVICE]\r\n\r\n[PROCESS]\r\nPlayHubLauncher.exe DISPLAY SYSTEM AWAYMODE\r\nvlc.exe DISPLAY\r\n\r\n[DRIVER]\r\nRealtek Audio SYSTEM\r\n")).toEqual(["PlayHubLauncher.exe", "vlc.exe"]);
    expect(parseLastWake("Wake History Count - 1\nWake History [0]\n  Wake Source Count - 1\n  Wake Source [0]\n    Type: Device\n    Instance Path: PCI\\VEN_8086&DEV_15F3\n    Friendly Name: Intel(R) Ethernet Controller I225-V\n")).toEqual({ name: "Intel Ethernet Controller I225-V", kind: "network" });
    expect(parseLastWake("Wake History Count - 0")).toBeUndefined();
    expect(parseLastWake("Wake Source [0]\n    Type: Fixed Feature\n    Power Button\n    Friendly Name: Power Button")).toEqual({ name: "Power Button", kind: "you" });
    expect(parseTimers([
      "Timer set by [SERVICE] \\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe (SystemEventsBroker) expires at 3:30:00 AM on 12/22/2026.",
      "  Reason: Windows will execute 'NT TASK\\PlayHub Nightly Update' scheduled task that requested waking the computer.",
      "Timer set by [SERVICE] \\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe (SystemEventsBroker) expires at 4:12:00 AM on 12/22/2026.",
      "  Reason: Windows will execute 'NT TASK\\Microsoft\\Windows\\UpdateOrchestrator\\Reboot' scheduled task that requested waking the computer.",
    ].join("\r\n"))).toEqual([
      { name: "PlayHub Nightly Update", kind: "task", at: "3:30:00 AM on 12/22/2026", why: "Windows will execute 'NT TASK\\PlayHub Nightly Update' scheduled task that requested waking the computer." },
      { name: "Windows Update", kind: "update", at: "4:12:00 AM on 12/22/2026", why: "Windows will execute 'NT TASK\\Microsoft\\Windows\\UpdateOrchestrator\\Reboot' scheduled task that requested waking the computer." },
    ]);
    expect(parseTimers("There are no active wake timers in the system.")).toEqual([]);
    expect(parseDevices("Intel(R) Ethernet Controller I225-V\r\nHID Keyboard Device\r\nHID-compliant mouse\r\n")).toEqual([
      { name: "Intel(R) Ethernet Controller I225-V", kind: "network" }, { name: "HID Keyboard Device", kind: "keyboard" }, { name: "HID-compliant mouse", kind: "mouse" },
    ]);
    expect(parseDevices("NONE\r\n")).toEqual([]);
  });

  it("keeps the last week's wakes, newest first, names a timer by its task, and says which reads failed", () => {
    const now = new Date(2026, 11, 21, 12).getTime();
    const v = sleepWakeView({
      wakes: [
        { t: new Date(2026, 11, 21, 1, 47).getTime(), source: "Device -Intel(R) Ethernet Controller I225-V" },
        { t: new Date(2026, 11, 21, 3, 30).getTime(), source: "Timer - Windows will execute 'NT TASK\\PlayHub Nightly Update' scheduled task that requested waking the computer." },
        { t: new Date(2026, 11, 21, 8, 5).getTime(), source: "Device -HID Keyboard Device" },
        { t: new Date(2026, 11, 10, 2, 0).getTime(), source: "Device -Intel(R) Ethernet Controller I225-V" },
        null as never,
      ],
      requests: "SYSTEM:\r\nNone.\r\n",
      armed: 42 as never,
    }, now);
    expect(v.wakes.map((w) => [w.name, w.kind, w.night])).toEqual([["HID Keyboard Device", "device", false], ["Timer: PlayHub Nightly Update", "timer", true], ["Intel Ethernet Controller I225-V", "network", true]]);
    expect(v.missing).toEqual(["timers", "devices"]);
  });
});

describe("what the tab says", () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  const atlas = sleepWakeView(demoSleepWake("demo-atlas", [], { ac: 1, dc: 1 }, now), now);

  it("leads with the nights a desktop woke on its own, and what woke it most", () => {
    expect(topNightWaker(atlas)).toEqual({ name: "Intel Ethernet Controller I225-V", kind: "network", times: 6 });
    expect(sleepHeadline(atlas)).toEqual({ tone: "look", head: "Woke up 9 times at night this week", line: "Mostly Intel Ethernet Controller I225-V (6 times). Nobody was using it, so it's power and wear for nothing." });
    expect(atlas.awake.map((a) => a.name)).toEqual(["Realtek High Definition Audio", "PlayHubLauncher.exe"]);
    expect(atlas.timers).toMatchObject([{ name: "PlayHub Nightly Update", kind: "task" }]);
    expect(atlas.timerSetting).toEqual({ ac: "on", dc: "on" });
  });

  it("says a PC that sleeps as it should does", () => {
    const pebble = sleepWakeView(demoSleepWake("demo-pebble", [], { ac: 1, dc: 1 }, now), now);
    expect(sleepHeadline(pebble)).toEqual({ tone: "ok", head: "Sleeps when it should", line: "Nothing is keeping it awake, and it didn't wake at night this week." });
  });

  it("drops a device stopped from waking it, and an app Windows ignores, from the next read", () => {
    const changes = [
      { status: "applied", applied: [{ step: { kind: "native", op: { name: "wake", device: "Intel(R) Ethernet Controller I225-V", allow: false } } }] },
      { status: "applied", applied: [{ step: { kind: "native", op: { name: "wake", app: "PlayHubLauncher.exe", allow: false } } }] },
    ] as never;
    const after = sleepWakeView(demoSleepWake("demo-atlas", changes, { ac: 1, dc: 1 }, now), now);
    expect(after.devices.map((d) => d.name)).toEqual(["HID Keyboard Device", "HID-compliant mouse"]);
    expect(after.awake.map((a) => a.name)).toEqual(["Realtek High Definition Audio"]);
    expect(after.ignored).toEqual(["PlayHubLauncher.exe"]);
  });
});

describe("the wake op", () => {
  const step = (op: Record<string, unknown>): Step => ({ kind: "native", op: { name: "wake", ...op } } as Step);

  it("keeps only the device's name or the app's file name, and whether to allow it", () => {
    const v = checkStep(step({ device: "Intel(R) Ethernet Controller I225-V", allow: false, extra: "x" }));
    expect(v).toMatchObject({ status: "allowed", tier: 1, admin: true });
    expect(checkStep(step({ app: "PlayHubLauncher.exe", allow: false }))).toMatchObject({ status: "allowed", tier: 2, admin: true });
    expect(stepsTitle([step({ device: "HID-compliant mouse", allow: false })])).toBe("Stopped HID-compliant mouse waking the PC");
    expect(stepsTitle([step({ app: "PlayHubLauncher.exe", allow: false })])).toBe("Stopped PlayHubLauncher.exe keeping the PC awake");
  });

  it("refuses a name that could carry anything else to powercfg", () => {
    for (const op of [{ device: "x\" & del", allow: false }, { device: "a`b", allow: false }, { app: "..\\cmd.exe", allow: false }, { app: "steam", allow: false }, { app: "a.exe", device: "b", allow: false }, { device: "Mouse" }]) {
      expect(checkStep(step(op)).status, JSON.stringify(op)).toBe("refused");
    }
  });

  it("turns wake timers off through the catalog's own power setting, plugged in and on battery", () => {
    const call = wakeTimersOff();
    expect(validateCall(call)).toBeNull();
    expect(powerSettingOf("SUB_SLEEP", "RTCWAKE")?.choices).toEqual(["Off", "On", "Important wake timers only"]);
    expect(call).toMatchObject({ kind: "power.setting", ac: 0, dc: 0 });
  });
});

describe("the tab's words", () => {
  const now = new Date(2026, 11, 22, 21, 0).getTime();
  it("says when a timer goes off the way a person would", () => {
    expect(timerWhen("3:30:00 AM on 12/23/2026", now)).toBe("tonight at 3:30 AM");
    expect(timerWhen("11:15:00 PM on 12/22/2026", now)).toBe("tonight at 11:15 PM");
    expect(timerWhen("9:00:00 AM on 12/23/2026", now)).toBe("tomorrow at 9:00 AM");
    expect(timerWhen("9:00:00 AM on 12/26/2026", now)).toBe("on Sat, Dec 26 at 9:00 AM");
    // Tonight's small hours, seen from inside them; tomorrow night's aren't tonight yet.
    expect(timerWhen("3:30:00 AM on 12/23/2026", new Date(2026, 11, 23, 1, 0).getTime())).toBe("tonight at 3:30 AM");
    expect(timerWhen("3:30:00 AM on 12/24/2026", new Date(2026, 11, 23, 1, 0).getTime())).toBe("tomorrow at 3:30 AM");
  });

  it("leaves a date written another way alone, rather than guess", () => {
    expect(timerWhen("03:30:00 on 23/12/2026", now)).toBe("at 03:30:00 on 23/12/2026");
    expect(timerWhen("3:30:00 AM on 23/12/2026", now)).toBe("at 3:30 AM on 23/12/2026");
    expect(timerWhen("3:30:00 AM on 5/1/2027", now)).toBe("at 3:30 AM on 5/1/2027");
  });

  it("calls a device what it is, not what its driver is called", () => {
    expect(wakeDeviceName({ name: "HID-compliant mouse", kind: "mouse" })).toBe("A mouse");
    expect(wakeDeviceName({ name: "HID Keyboard Device (001)", kind: "keyboard" })).toBe("A keyboard");
    expect(wakeDeviceName({ name: "HID-compliant mouse", kind: "mouse", label: "Logitech G502 X" })).toBe("Logitech G502 X");
    expect(wakeDeviceName({ name: "Intel(R) Ethernet Controller I225-V", kind: "network" })).toBe("Intel Ethernet Controller I225-V");
  });
});
