// What his PC's logs hold, in the shape Windows and Rig's recorder write them: five sudden stops in a week, two on the
// way to sleep, a month of services and sleeps, a crash of Rig's own helper, and games played while Rig's app was closed.
import { describe, expect, it } from "vitest";
import {
  RIG_EVENT, cleanEvents, eventSays, eventTitle, gameAmong, gameLibrary, insightContext, logSummary, oneEach, sleepWakeView, stopDuring, stopsView, topNightWaker, weekEvenings, weekStory,
  type HelperLink, type MachineSync, type RawEvent, type RecorderLink,
} from "../src";
import { rig, snap } from "./livePc";

const SEC = 1000, MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const at = (s: string) => new Date(s).getTime();
const NOW = at("2026-12-22T19:52:00");
const e = (t: number, source: string, id: number, level: RawEvent["level"], over: Partial<RawEvent> = {}): RawEvent => ({ t, log: "System", source, id, level, message: "", ...over });

/** One sudden stop as Windows writes it at the next start: Kernel-Power 41 first, EventLog 6008 some seconds later. */
const boot = (t: number, sleeping = 0, powerButton = "0"): RawEvent[] => [
  e(t, "Microsoft-Windows-Kernel-Power", 41, "critical", { message: "The system has rebooted without cleanly shutting down first.", facts: { sleeping: String(sleeping), powerButton } }),
  e(t + 14 * SEC, "EventLog", 6008, "error", { message: "The previous system shutdown at 10:34:12 PM on 12/20/2026 was unexpected." }),
];
const BOOTS: [number, number][] = [["2026-12-15T21:10:00", 0], ["2026-12-17T08:02:00", 4], ["2026-12-18T19:30:00", 0], ["2026-12-19T09:15:00", 4], ["2026-12-20T22:36:00", 0]].map(([t, s]) => [at(t as string), s as number]);
const WINDOWS = BOOTS.flatMap(([t, s]) => boot(t, s));
/** The recorder's word on the last four: when it last wrote, and when Windows started again. */
const START = BOOTS.slice(1).map(([t, s]) => ({ k: "start", t: t + 100 * SEC, boot: t - 3 * SEC, prev: { t: t - (s ? 9 * HOUR : 4 * MIN), state: s ? "asleep" : "running", clean: false } }));

const recorderOf = (records: unknown[]): RecorderLink => {
  let sent = false;
  return { status: async () => ({ supported: true, service: "running" }), set: async () => {}, read: async () => { const page = { records: sent ? [] : records, cursor: { file: "x", offset: 1 }, more: false }; sent = true; return page; } };
};

async function pc(o: { events?: HelperLink["events"]; log?: unknown[] }) {
  const r = rig({ start: "2026-12-22T19:52:00", link: { events: o.events ?? (async (since: number) => WINDOWS.filter((x) => x.t >= since)) } });
  // The recorder is an option of the client; livePc makes one without it.
  (r.client as unknown as { o: { recorder: RecorderLink | null } }).o.recorder = o.log ? recorderOf(o.log) : null;
  await r.client.events("jason");
  await r.client.tick();
  return r;
}

describe("a sudden shutdown", () => {
  it("is one shutdown in Logs, on Home, in the week and in Ask, however many logs have it", async () => {
    const r = await pc({ log: START });
    const events = await r.client.events("jason");
    const stops = events.filter((x) => x.kind === "shutdown");
    expect(stops).toHaveLength(5);
    expect(stops.map(eventTitle)).toEqual(Array(5).fill("Turned off without shutting down"));
    // At the moment it stopped, where Rig's recorder saw it, and each of the other events still findable.
    expect(stops[0].t).toBe(BOOTS[4][0] - 4 * MIN);
    expect(stops[0].also?.map((a) => `${a.source} ${a.id}`).sort()).toEqual(["EventLog 6008", "Microsoft-Windows-Kernel-Power 41", "Rig recorder 10"]);
    const issue = r.client.view().issues!.find((i) => i.id === "shutdowns")!;
    expect(issue.title).toBe("The PC turned off without shutting down 5 times");
    expect(logSummary(events, NOW)!.incidents).toMatchObject({ last7Days: { shutdown: 5 }, last30Days: { shutdown: 5 } });
    const week = weekStory({ points: [{ t: NOW - HOUR, cpu: 40, gpu: 40, busy: false }], events }, insightContext({ kind: "tower" }, NOW));
    expect(week.marks.filter((m) => m.kind === "shutdown")).toHaveLength(4);
    expect(week.headline.rest).toMatch(/turned off suddenly 4 times/);
  });

  it("is on Home, not \"nothing needs a look\" at 100, with what it means and the page that says what to check", async () => {
    const r = await pc({ log: START });
    const view = r.client.view(), issue = view.issues!.find((i) => i.id === "shutdowns")!;
    expect(view.health).toBeLessThan(100);
    expect(view.summary).not.toMatch(/Nothing needs a look/);
    expect(issue).toMatchObject({ severity: "bad", go: "events", action: "See what to check" });
    expect(issue.body).toContain("2 of the 5 came while it was going to sleep or asleep.");
    expect(issue.body).toContain("Windows wrote no crash code and no hardware error for any of them.");
    expect(issue.body).toMatch(/power button held in, looks the same to Windows/);
  });

  it("still reaches Home when Windows' own log can't be read, from Rig's recorder", async () => {
    const r = await pc({ events: async () => { throw new Error("The helper took too long to answer."); }, log: START });
    expect(r.client.view().issues!.find((i) => i.id === "shutdowns")?.title).toBe("The PC turned off without shutting down 4 times");
    expect(r.logs.filter((l) => l.startsWith("warn events:"))).toHaveLength(1);
  });

  it("isn't pushed out of the list by a noisy app", () => {
    const noise = Array.from({ length: 400 }, (_, i) => e(NOW - i * 5 * MIN, "Application Error", 1000, "error", { log: "Application", message: `Faulting application name: noisy.exe, version: 1.0.0.${i}` }));
    expect(cleanEvents([...noise, ...WINDOWS]).filter((x) => x.kind === "shutdown")).toHaveLength(10);
  });

  it("counts two that came minutes apart as two, and one with a month off after it as one", () => {
    const t = at("2026-12-10T12:00:00");
    expect(oneEach(cleanEvents([...boot(t), ...boot(t + 4 * MIN)]))).toHaveLength(2);
    const long = cleanEvents([...boot(t), e(t - 20 * DAY, "Rig recorder", RIG_EVENT.unclean, "critical", { facts: { restarted: String(t + 5 * SEC) } })]);
    expect(oneEach(long).map((x) => x.t)).toEqual([t - 20 * DAY]);
  });

  it("isn't one when only Rig's recorder was restarted, as an update does", async () => {
    const r = await pc({ events: async () => [], log: [{ k: "start", t: NOW - HOUR, boot: NOW - 2 * DAY, prev: { t: NOW - HOUR - MIN, state: "running", clean: false } }] });
    expect(await r.client.events("jason")).toEqual([]);
  });

  it("is part of the blue screen that caused it, not a shutdown of its own", () => {
    const t = BOOTS[0][0];
    const list = oneEach(cleanEvents([...boot(t), e(t + 40 * SEC, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error", { message: "The bugcheck was: 0x00000124 (0x0)." })]));
    expect(list.map(eventTitle)).toEqual(["Windows crashed (blue screen)"]);
  });

  it("says what to check in order: power first, then sleep, any overclock, load, memory, heat, drivers and the BIOS", () => {
    const events = cleanEvents(WINDOWS);
    const v = stopsView(events, { kind: "tower", limits: { cpu: 100, gpu: 93 }, history: BOOTS.slice(3).map(([t]) => ({ t: t - 10 * MIN, cpu: 48, gpu: 54, busy: false })) }, NOW)!;
    expect(v.steps.map((s) => s.id)).toEqual(["power", "sleep", "overclock", "load", "memory", "heat", "driver", "bios"]);
    expect(v.steps.find((s) => s.id === "heat")!.detail).toBe("Rig has readings from just before 2 of the 5, 54°C at most, so heat doesn't look like the cause.");
    const laptop = stopsView(events, { kind: "laptop", limits: {} }, NOW)!;
    expect(laptop.steps.slice(0, 2).map((s) => s.id)).toEqual(["power", "battery"]);
    expect(laptop.steps.map((s) => s.detail).join(" ")).not.toMatch(/power supply|motherboard/);
    // Hot just before: heat comes first.
    expect(stopsView(events, { kind: "tower", limits: { cpu: 100, gpu: 93 }, history: [{ t: BOOTS[4][0] - 5 * MIN, cpu: 60, gpu: 92, busy: true }] }, NOW)!.steps[0].id).toBe("heat");
  });

  it("says so when the power button was held in", () => {
    const [stop] = oneEach(cleanEvents(boot(NOW - HOUR, 0, "131728546170882432")));
    expect(stopDuring(stop)).toBe("button");
    expect(stopsView([stop], { kind: "tower", limits: {} }, NOW)!.says.join(" ")).toContain("The power button was held in.");
  });
});

describe("a month of events", () => {
  // 236 start-type changes and 36 installs, several in the same minute, and 23 sleeps with 24 wakes, none written by Rig's recorder.
  const services = Array.from({ length: 236 }, (_, i) => e(NOW - 29 * DAY + Math.floor(i / 4) * 11 * HOUR + (i % 4) * 5 * SEC, "Service Control Manager", 7040, "info", { facts: { service: ["Claude", "Background Intelligent Transfer Service", "IsolationSession", "Windows Modules Installer"][i % 4], was: "auto start", now: "demand start" } }));
  const installs = Array.from({ length: 36 }, (_, i) => e(NOW - 28 * DAY + i * 18 * HOUR, "Service Control Manager", 7045, "info", { facts: { service: "IsolationSession", file: "vmwp.exe" } }));
  const sleeps = Array.from({ length: 23 }, (_, i) => e(NOW - (i + 1) * DAY, "Microsoft-Windows-Kernel-Power", 42, "info", { facts: { reason: "4", state: "4" } }));
  const wakes = Array.from({ length: 24 }, (_, i) => e(NOW - i * DAY - 14 * HOUR, "Microsoft-Windows-Power-Troubleshooter", 1, "info"));
  const all = [...WINDOWS, ...services, ...installs, ...sleeps, ...wakes];
  const count = (list: { source: string; id: number }[], id: number) => list.filter((x) => x.id === id).length;

  it("is counted whole: services, installs, sleeps and wakes, each as often as Windows wrote it", async () => {
    const r = await pc({ events: async (since) => all.filter((x) => x.t >= since) });
    const list = await r.client.events("jason");
    expect([count(list, 7040), count(list, 7045)]).toEqual([236, 36]);
    expect([list.filter((x) => eventTitle(x) === "Went to sleep").length, list.filter((x) => eventTitle(x) === "Woke up").length]).toEqual([23, 24]);
    // Read again five minutes on, nothing is counted twice or lost.
    r.c.t += 6 * MIN;
    expect(await r.client.events("jason")).toHaveLength(list.length);
    // Ask's count of installs and updates isn't one of Windows' own service changes.
    expect(logSummary(list, NOW)!.installsAndUpdates.last30Days).toBe(0);
  });

  it("names the service, and says what changed", () => {
    const list = cleanEvents([...services.slice(0, 2), installs[0]]);
    expect(list.map(eventTitle).sort()).toEqual(["The Background Intelligent Transfer service's start type changed", "The Claude service's start type changed", "The IsolationSession service was installed"]);
    expect(eventSays(list.find((x) => x.facts?.service === "Claude")!)).toBe("It was set to auto start and is now demand start.");
  });

  it("counts a sleep Rig's recorder wrote too once", () => {
    const [sleep] = sleeps;
    const list = oneEach(cleanEvents([sleep, e(sleep.t - 2 * SEC, "Rig recorder", RIG_EVENT.sleep, "info", { message: "Went to sleep." })]));
    expect(list.map(eventTitle)).toEqual(["Went to sleep"]);
  });

  it("keeps when the PC slept and which services changed off the account", async () => {
    const sent: MachineSync[] = [];
    const r = await pc({ events: async (since) => all.filter((x) => x.t >= since) });
    (r.client as unknown as { cloud: unknown }).cloud = { signedIn: async () => true, upload: async (_id: string, s: MachineSync) => { sent.push(s); return {}; }, sync: async (_id: string, s: MachineSync) => { sent.push(s); return {}; } };
    await r.client.sync().catch(() => {});
    const events = sent[0]?.events;
    expect(events?.length).toBe(5);
    expect(events!.every((x) => x.kind === "shutdown")).toBe(true);
  });
});

it("lists a crash of Rig's helper once, by a name a person knows", () => {
  const t = NOW - 2 * DAY;
  const list = oneEach(cleanEvents([
    e(t, ".NET Runtime", 1026, "error", { log: "Application", message: "Application: RigHelper.exe CoreCLR Version: 8.0.1125.51716 .NET Version: 8.0.11 Description: The process was terminated due to an unhandled exception." }),
    e(t + 400, "Application Error", 1000, "error", { log: "Application", message: "Faulting application name: RigHelper.exe, version: 0.3.12.0, time stamp: 0x66f00000 Faulting module name: KERNELBASE.dll" }),
  ]));
  expect(list.map(eventTitle)).toEqual(["Rig's helper crashed"]);
});

describe("a day Rig's app was closed", () => {
  const SUN = at("2026-12-20T13:00:00");
  const sensors = snap(SUN).sensors.filter((s) => /temperature|load|fan/.test(s.type));
  const top = (name: string, gpu: number) => [{ name, cpu: 30, memMb: 9000, gpu, gpus: { "NVIDIA GeForce GTX 1080": gpu } }, { name: "chrome.exe", cpu: 2, memMb: 900 }];
  /** Two hours on Sunday in the recorder's log: an hour of Halo Infinite, then an hour of Marathon that took the card to 71°C. */
  const lines: unknown[] = [{ k: "sensors", t: SUN, list: sensors.map((s) => [s.id, s.hw, s.hwName, s.type, s.name]) }];
  for (let t = SUN; t < SUN + 2 * HOUR; t += 30 * SEC) {
    const halo = t < SUN + HOUR;
    lines.push({ k: "s", t, v: snap(t, { gpu: halo ? 66 : 71, gpuLoad: 92, load: 45 }).sensors.filter((s) => /temperature|load|fan/.test(s.type)).map((s) => s.value), ...(t % MIN === 0 ? { top: halo ? top("HaloInfinite.exe", 88) : top("Marathon-Win64-Shipping.exe", 91) } : {}) });
  }
  const scan = { running: false, at: NOW, volumes: [], games: ["Halo Infinite", "Marathon", "Counter-Strike Global Offensive"] };

  it("has its temperatures and its games on Home, in Games and in Logs, with one figure for the hours", async () => {
    const r = await pc({ events: async () => [], log: undefined });
    (r.client as unknown as { scan: unknown }).scan = scan;
    (r.client as unknown as { o: { recorder: unknown } }).o.recorder = recorderOf(lines);
    r.c.t += 2 * MIN;
    await r.client.tick();
    await r.client.events("jason");
    const points = await r.client.history("jason", "7d"), ctx = insightContext(r.client.view(), r.c.t);
    const lib = gameLibrary(points, ctx), week = weekEvenings(points, ctx, 6), story = weekStory({ points }, ctx);
    expect(lib.games.map((g) => [g.name, Math.round(g.hours * 10) / 10, g.peak]).sort()).toEqual([["Halo Infinite", 1, 66], ["Marathon", 1, 71]]);
    const sunday = week.days.find((d) => new Date(d.day).getDay() === 0)!;
    expect(sunday.sessions.flatMap((s) => s.play.map((p) => p.name)).sort()).toEqual(["Halo Infinite", "Marathon"]);
    expect(story.figures.hottest.now).toBe(71);
    expect(new Set([lib.hours, week.hours, story.figures.played.now!].map((h) => h.toFixed(2)))).toEqual(new Set(["2.00"]));
    // A day with nothing read says that, not that nothing ran.
    expect(week.days.find((d) => new Date(d.day).getDay() === 6)!.read).toBe(false);
    // It's kept after the log lets it go, and never sent to the account.
    expect(await r.store.get("historyFromLog")).toHaveLength(12);
  });

  it("names a game only when one that's installed or was played keeps the graphics card busy", () => {
    const names = ["Halo Infinite", "Marathon"];
    expect(gameAmong(top("HaloInfinite.exe", 88), names)).toBe("Halo Infinite");
    expect(gameAmong(top("blender.exe", 95), names)).toBeNull();
    expect(gameAmong(top("HaloInfinite.exe", 4), names)).toBeNull();
  });
});

describe("sleep and wake", () => {
  it("shows each night it slept, also when Windows doesn't know what woke it", () => {
    // Power-Troubleshooter 1 with "Wake Source: Unknown": the times are there and the source is empty.
    const wakes = [1, 2, 3, 4].map((d) => ({ t: NOW - d * DAY + 12 * HOUR, source: "", slept: NOW - d * DAY + 4 * HOUR }));
    const v = sleepWakeView({ requests: "SYSTEM:\r\nNone.", wakes, timers: "", armed: "NONE" }, NOW);
    expect(v.wakes).toHaveLength(4);
    expect(v.wakes[0]).toMatchObject({ kind: "unknown", name: "Windows didn't say what", slept: wakes[0].slept });
    // Most often it's the person at the power button, so it isn't counted as waking on its own.
    expect(topNightWaker(v)).toBeNull();
  });

  it("names the real device behind Windows' stock names, and tells two alike apart", () => {
    const v = sleepWakeView({
      armed: "HID Keyboard Device (003)\r\nHID-compliant mouse (002)\r\nHID Keyboard Device\r\nHID Keyboard Device (001)\r\nIntel(R) Ethernet Connection (2) I219-V\r\n", wakes: [{ t: NOW - HOUR, source: "Device -HID Keyboard Device (003)" }],
      wakers: [
        { name: "HID Keyboard Device (003)", id: "HID\\VID_046D&PID_C547&MI_01&COL01\\8&1B2C3D4E&0&0000", real: "USB Receiver", port: 3 },
        { name: "HID-compliant mouse (002)", id: "HID\\VID_1532&PID_0084&MI_00\\7&1", port: 4 },
        { name: "HID Keyboard Device", id: "HID\\VID_0C45&PID_7016\\7&2", port: 6 },
        { name: "HID Keyboard Device (001)", id: "HID\\VID_046D&PID_C547&MI_01\\8&2", real: "USB Receiver", port: 9 },
      ],
    }, NOW);
    expect(Object.fromEntries(v.devices.map((d) => [d.name, d.label]))).toEqual({
      "HID Keyboard Device (003)": "Logitech USB Receiver (USB port 3)", "HID-compliant mouse (002)": "Razer mouse", "HID Keyboard Device": "Keyboard on USB port 6",
      "HID Keyboard Device (001)": "Logitech USB Receiver (USB port 9)", "Intel(R) Ethernet Connection (2) I219-V": undefined,
    });
    expect(v.wakes[0].name).toBe("Logitech USB Receiver (USB port 3)");
  });
});
