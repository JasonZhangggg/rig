// Problems that lead somewhere without an AI: every finding has steps, a sudden shutdown can be explained, watched and
// called fixed, a load test the PC died in is remembered, and everyday words and error codes find the right thing.
import { describe, expect, it } from "vitest";
import {
  alertRules, cleanEvents, codeHelp, codeIn, explainStop, findings, oneEach, problemsFor, stepAlerts, stepsFor, stopNote, stopsView, suddenStops, TestRunner, troubleNow, withExplained, writtenAt, emptyAlertState,
  type HealthInput, type HistoryPoint, type LoadTestResult, type PCEvent, type RawEvent, type SecurityFacts,
} from "../src";
import { DemoClient, fixtures, simulate } from "../src/demo";
import { MemoryStore } from "../src/local";

const MIN = 60_000, DAY = 864e5;
const NOW = new Date("2026-12-22T19:52:00").getTime();
const inv = () => structuredClone(fixtures.atlas.inv);
const ev = (t: number, source: string, id: number, level: RawEvent["level"], message = "", facts?: Record<string, string>): RawEvent => ({ t, log: "System", source, id, level, message, ...(facts ? { facts } : {}) });
const boot = (t: number, sleeping = 0): RawEvent[] => [ev(t, "Microsoft-Windows-Kernel-Power", 41, "critical", "", { sleeping: String(sleeping), powerButton: "0" }), ev(t + 14_000, "EventLog", 6008, "error")];
const TIMES = [2, 3, 4, 5, 7].map((d) => NOW - d * DAY);
const stopsAt = (...ts: number[]) => oneEach(cleanEvents(ts.flatMap((t) => boot(t))));
const found = (o: Partial<HealthInput>) => findings({ inv: inv(), snap: null, facts: null, events: [], now: NOW, ...o });
const byId = (o: Partial<HealthInput>, id: string) => found(o).find((f) => f.id === id);

describe("a problem Rig finds", () => {
  // Every id the checks can give, each as it comes out of a PC with that problem.
  const ids = [
    "crashes", "app-crash-graphics", "app-crash-system", "app-crash-addon-rtss", "app-crash-module-x", "driver-resets", "whea-fatal", "whea-corrected", "mem-test-failed", "disk-errors", "disk-status-a", "disk-spare-a", "disk-hot-a", "disk-a",
    "cpu-hot", "cpu-warm", "cpu-hot-idle", "gpu-hot", "gpu-warm", "gpu-hotspot-hot", "gpu-hotspot-gap", "gpu-vram-hot", "mem-full", "mem-slow", "mem-small", "bios-intel-fix", "bios-am5-fix", "gpu-driver-old", "needs-admin", "needs-driver", "sensors-off", "win10",
    "update-restart", "update-old", "antivirus-off", "defender-signatures", "antivirus-old", "firewall-off", "windows-on-hdd", "no-backup", "sleep-drain",
    "alert-too-hot:cpu", "alert-too-hot:gpu", "alert-fan-stopped:gpu", "alert-hotter-than-usual:gpu", "alert-drive-wearing:a", "alert-protection:antivirus-off",
  ];
  it.each(ids)("%s says what to do in order, in plain words", (id) => {
    for (const kind of ["tower", "laptop"] as const) {
      const steps = stepsFor({ id }, { kind });
      expect(steps.length, id).toBeGreaterThan(0);
      expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
      for (const s of steps) {
        expect(s.title).toMatch(/^[A-Z][^.]+$/);
        expect(`${s.title} ${s.detail}`).not.toMatch(/—|ask rig|\bAI\b/i);
        if (kind === "laptop") expect(`${s.title} ${s.detail}`).not.toMatch(/case fan|side panel|graphics card again/);
      }
    }
  });

  it("never leaves asking an AI as the only way on", () => {
    // Every finding the code can make that opens Ask has steps of its own.
    const bad = { ...inv(), disks: inv().disks.map((d) => ({ ...d, status: "unhealthy" as const })) };
    const list = findings({ inv: bad, snap: simulate(inv(), NOW, { activity: { cpu: 1, gpu: 1, game: null }, dust: 3 }), facts: fixtures.atlas.facts, now: NOW, events: oneEach(cleanEvents([...TIMES.flatMap((t) => boot(t)), ev(NOW - DAY, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error", "The bugcheck was: 0x00000124 (0x0)."), ev(NOW - DAY, "Microsoft-Windows-WHEA-Logger", 18, "error"), ev(NOW - DAY, "disk", 7, "error")])) });
    expect(list.length).toBeGreaterThan(4);
    for (const f of list.filter((f) => f.go === "chat" && !f.fix && !f.open)) expect(stepsFor(f, { kind: "tower" }).length, f.id).toBeGreaterThan(0);
  });

  it("puts going back to the old driver first when the crashes began after a new one", () => {
    const events = oneEach(cleanEvents([
      ev(NOW - 20 * DAY, "Service Control Manager", 7031, "error", "The X service terminated unexpectedly."),
      ev(NOW - 3 * DAY, "Microsoft-Windows-UserPnp", 20001, "info", "Driver Management concluded the process to install driver nv_dispi.inf for Device Instance ID PCI with the following status: 0x0."),
      ev(NOW - 2 * DAY, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error", "The bugcheck was: 0x00000116 (0x0)."),
    ]));
    const f = byId({ events }, "crashes")!;
    expect(f.hint).toEqual({ points: "graphics", change: "driver" });
    const steps = stepsFor(f, { kind: "tower" });
    expect(steps.map((s) => s.title).slice(0, 2)).toEqual(["Go back to the driver before", "See which driver Windows blamed"]);
    // The same step isn't there twice.
    expect(steps.filter((s) => s.id === "driver")).toHaveLength(1);
  });
});

describe("a sudden shutdown", () => {
  const events = oneEach(cleanEvents(TIMES.flatMap((t, i) => boot(t, i === 1 || i === 3 ? 4 : 0))));

  it("starts with a raised power limit, when Rig read one", () => {
    const v = stopsView(events, { kind: "tower", limits: {}, power: { watts: 231, usual: 220 } }, NOW)!;
    expect(v.steps[0]).toMatchObject({ title: "Set the graphics card's power limit back", detail: expect.stringContaining("It's set to 231 W, over its usual 220 W") });
    const g = inv(); g.gpus[0].limits = { powerW: 231, defaultPowerW: 220 };
    expect(byId({ inv: g, events }, "shutdowns")!.body).toMatch(/Set the graphics card's power limit back first\.$/);
    // One that was lowered asks less of the power supply, so it isn't a cause.
    expect(stopsView(events, { kind: "tower", limits: {}, power: { watts: 180, usual: 220 } }, NOW)!.steps[0].id).toBe("power");
  });

  it("isn't counted once the person says what it was, and is again when they take it back", () => {
    let said = explainStop({}, writtenAt(events[0]), "power", NOW);
    said = explainStop(said, writtenAt(events[1]), "button", NOW);
    const list = withExplained(events, said);
    expect(byId({ events: list }, "shutdowns")!.title).toBe("The PC turned off without shutting down 3 times");
    expect(list.slice(0, 2).map(stopNote)).toEqual(["The power went out.", "You held the power button."]);
    // The row stays in the log, and folding the list again keeps what was said.
    expect(oneEach(list).filter((e) => e.kind === "shutdown")).toHaveLength(5);
    expect(suddenStops(withExplained(events, explainStop(said, writtenAt(events[0]), null, NOW)), NOW, 30)).toHaveLength(4);
    // All of them explained: nothing to look at.
    expect(byId({ events: withExplained(events, Object.fromEntries(events.map((e) => [writtenAt(e), "power" as const]))) }, "shutdowns")).toBeUndefined();
  });

  it("looks fixed after two quiet weeks, says what changed, and comes back by itself", () => {
    const old = stopsAt(...TIMES.map((t) => t - 13 * DAY)), last = Math.max(...old.map((e) => e.t));
    const g = inv(); g.gpus[0].limits = { powerW: 220, defaultPowerW: 220 };
    const f = byId({ inv: g, events: old, limitChange: { at: last + 2 * 36e5, from: 231 } }, "shutdowns-fixed")!;
    expect(f.severity).toBe("info");
    expect(f.title).toBe("No sudden shutdowns for 15 days");
    expect(f.body).toMatch(/^None for 15 days, since the graphics card's power limit went from 231 W to 220 W on Dec 7\. Looks fixed\./);
    const again = [...stopsAt(NOW - 36e5), ...old];
    expect(byId({ events: again }, "shutdowns-fixed")).toBeUndefined();
    expect(byId({ events: again }, "shutdowns")!.title).toContain("6 times");
    // Three quiet days aren't enough to say so.
    expect(stopsView(events, { kind: "tower", limits: {} }, NOW)!.since).toMatchObject({ fixed: false, line: "None for 2 days. Two weeks without one would say it's fixed." });
  });
});

describe("a load test the PC died in", () => {
  const pc = new DemoClient()["view"]("demo-atlas");
  const snap = (at: number) => simulate(fixtures.atlas.inv, at, { activity: { cpu: 1, gpu: 1, game: null } });
  /** Runs a test and "turns the PC off" after a few readings; what's left is only what was on disk. */
  async function died() {
    const store = new MemoryStore();
    let t = NOW, over = false;
    const src = { start: async () => ({ running: true }), state: async () => { t += 5000; return { running: !over }; }, stop: async () => ({ running: false }), snapshot: () => snap(t), pc: () => pc, now: () => t, pollMs: 1 };
    const first = new TestRunner(src, store);
    await first.start({ kind: "load", target: "gpu", minutes: 5 });
    while (t < NOW + 130_000) await new Promise((r) => setTimeout(r, 2));
    // The power goes: this runner never gets to finish.
    const kept = structuredClone(await store.get("pc-test-now"));
    over = true;
    const disk = new MemoryStore(); await disk.set("pc-test-now", kept);
    const back = NOW + 5 * MIN;
    return { disk, at: t, after: new TestRunner({ ...src, now: () => back }, disk) };
  }

  it("is a result that says so, and the shutdown's own finding, with what to do", async () => {
    const { after, disk } = await died();
    const events = stopsAt(NOW + 4 * MIN);
    await after.settle(events);
    const r = after.view().results[0] as LoadTestResult;
    expect(r).toMatchObject({ stopped: "off", target: "gpu", off: { at: writtenAt(events[0]) } });
    expect(r.ranFor).toBeGreaterThan(100);
    expect(await disk.get("pc-test-now")).toBeNull();
    const f = byId({ events, cutTest: after.cut(), now: NOW + 10 * MIN }, "shutdowns-test")!;
    // One is enough: Rig knows what it was doing.
    expect(f.title).toMatch(/^The PC turned off 2 min( \d+ s)? into the graphics card test$/);
    expect(f.body).toMatch(/^Nothing was hot: \d+°C at most\. That points at power/);
    // Explained as the power going out, it's no longer Rig's to solve.
    expect(byId({ events: withExplained(events, { [writtenAt(events[0])]: "power" }), cutTest: after.cut(), now: NOW + 10 * MIN }, "shutdowns-test")).toBeUndefined();
  });

  it("is let go when only Rig was closed", async () => {
    const { after } = await died();
    await after.settle([]);
    expect(after.view().results).toEqual([]);
    expect(after.cut()).toBeNull();
  });
});

describe("the new alerts", () => {
  const step = (o: { events?: PCEvent[]; security?: SecurityFacts; now?: number; inv?: HealthInput["inv"]; history?: HistoryPoint[] }, state = emptyAlertState()) => {
    const now = o.now ?? NOW, pc = o.inv ?? inv(), facts = o.security ? { ...fixtures.atlas.facts, security: o.security } : null, events = o.events ?? [];
    return stepAlerts(state, { inv: pc, snap: null, history: o.history ?? [], now, events, trouble: troubleNow({ inv: pc, snap: null, facts, events, now }) });
  };
  it("say a sudden shutdown once, with how warm it was, and end when it's explained or a day old", () => {
    const events = stopsAt(NOW - 10 * MIN);
    const { alerts, state } = step({ events, history: [{ t: NOW - 20 * MIN, cpu: 61, gpu: 70, busy: false }] });
    expect(alerts).toMatchObject([{ kind: "stopped", severity: "warn", title: "The PC turned off by itself", since: new Date(events[0].t).toISOString() }]);
    expect(alerts[0].detail).toContain("nothing was over 70°C");
    // The same stop, read again from the recorder a moment off, is the same alert.
    const again = step({ events: events.map((e) => ({ ...e, facts: { ...e.facts, restarted: String(writtenAt(e) + 60_000) } })), now: NOW + MIN }, state);
    expect(again.alerts.map((a) => a.id)).toEqual(alerts.map((a) => a.id));
    expect(step({ events: withExplained(events, { [writtenAt(events[0])]: "power" }) }).alerts).toEqual([]);
    expect(step({ events, now: NOW + DAY }).alerts).toEqual([]);
  });
  it("take a shutdown's alert away the moment the person says what it was, and bring it back when they take that back", () => {
    const events = stopsAt(NOW - 10 * MIN), first = step({ events });
    const told = step({ events: withExplained(events, { [writtenAt(events[0])]: "power" }), now: NOW + 1000 }, first.state);
    expect(told.alerts).toEqual([]);
    expect(step({ events, now: NOW + 2000 }, told.state).alerts.map((a) => a.id)).toEqual(first.alerts.map((a) => a.id));
    // Events that couldn't be read for a moment say nothing about it, so it stays.
    expect(step({ now: NOW + 1000 }, first.state).alerts).toHaveLength(1);
  });
  it("don't say it turned off by itself when Windows says the power button was held in", () => {
    const [e] = stopsAt(NOW - 10 * MIN);
    expect(step({ events: [{ ...e, facts: { ...e.facts, powerButton: String(e.t) } }] }).alerts).toEqual([]);
  });
  it("say a blue screen, a failing drive and protection that has been off for a while", () => {
    expect(step({ events: oneEach(cleanEvents([ev(NOW - MIN, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error", "The bugcheck was: 0x00000124 (0x0).")])) }).alerts[0].title).toBe("Windows crashed");
    const bad = inv(); bad.disks[0].status = "unhealthy";
    const drive = step({ inv: bad }).alerts;
    expect(drive.map((a) => [a.kind, a.severity])).toEqual([["drive-failing", "bad"]]);
    const off: SecurityFacts = { readAt: NOW, antivirus: [{ name: "Windows Defender", enabled: false }] };
    const first = step({ security: off });
    expect(first.alerts).toEqual([]);
    let state = first.state, alerts = first.alerts;
    for (let t = NOW + MIN; t <= NOW + 16 * MIN; t += MIN) ({ state, alerts } = step({ security: off, now: t }, state));
    expect(alerts.map((a) => a.title)).toEqual(["No virus protection is on"]);
  });
  it("each have a switch in Settings", () => {
    expect(alertRules.filter((r) => ["stopped", "drive-failing", "protection"].includes(r.kind)).map((r) => r.label)).toEqual(["It crashed or turned off by itself", "A drive may be failing", "Virus protection or the firewall is off"]);
  });
});

describe("a slow PC", () => {
  it("is told that Windows runs from a hard drive, and that an SSD is already inside", () => {
    const pc = inv();
    const sys = pc.volumes.find((v) => v.letter === "C:")!.disk;
    pc.disks = pc.disks.map((d) => (d.number === sys ? { ...d, media: "hdd" as const, model: "ST2000DM008" } : { ...d, media: "ssd" as const, sizeGb: 4000 }));
    const f = byId({ inv: pc }, "windows-on-hdd")!;
    expect(f.title).toBe("Windows runs from a hard drive");
    if (pc.disks.length > 1) expect(f.body).toContain("There's an SSD inside already");
    expect(stepsFor(f, { kind: "tower" }).map((s) => s.title)).toEqual(["Back up what matters now", "Move Windows to an SSD"]);
    expect(byId({}, "windows-on-hdd")).toBeUndefined();
  });
  it("is told when 8 GB fills up most days, and not after one busy evening", () => {
    const small = inv(); small.memory.totalMb = 8192;
    const week = (high: number): HistoryPoint[] => Array.from({ length: 200 }, (_, i) => ({ t: NOW - i * 10 * MIN, cpu: 40, gpu: 40, busy: false, mem: i % 10 < high ? 92 : 60 }));
    expect(byId({ inv: small, history: week(5) }, "mem-small")?.title).toBe("8 GB of memory is often full");
    expect(byId({ inv: small, history: week(1) }, "mem-small")).toBeUndefined();
    expect(byId({ history: week(5) }, "mem-small")).toBeUndefined();
  });
});

describe("an error code", () => {
  it.each([
    ["error 0x80070005", "win:0x80070005", /refused access/], ["80240034", "win:0x80240034", /didn't finish downloading/], ["code 43", "device:43", /stopped after it reported a problem/],
    ["Stop 0x116", "stop:0x116", /blue screen/], ["VIDEO_TDR_FAILURE", "stop:0x116", /blue screen/], ["0x000000d1", "stop:0xD1", /blue screen/], ["0x0000011b", "win:0x11B", /shared printer/],
  ])("%s is read, and says what it means and what to do", (typed, id, says) => {
    expect(codeIn(typed)).toBe(id);
    const h = codeHelp(id, { kind: "tower" })!;
    expect(h.title).toMatch(says);
    expect(h.known).toBe(true);
    expect(h.steps.length).toBeGreaterThan(0);
  });
  it("says so when Rig doesn't know it, and never takes a part's name for one", () => {
    expect(codeHelp(codeIn("0x80041234")!, { kind: "tower" })!.title).toBe("Rig doesn't know 0x80041234");
    for (const q of ["rtx 4070", "cs2", "990 pro", "code", "ddr5 6000"]) expect(codeIn(q), q).toBeNull();
  });
});

describe("what's wrong, in everyday words", () => {
  it("fits the PC, and points at what Rig already found", async () => {
    const pc = await new Promise<Parameters<typeof problemsFor>[0]>((r) => { const c = new DemoClient({ stops: true }); const end = c.watch("demo-atlas", (p) => { r(p); setTimeout(() => end()); }); });
    const list = problemsFor(pc);
    expect(list.length).toBeGreaterThanOrEqual(25);
    expect(list.find((p) => p.id === "turns-off")!.finding?.id).toBe("shutdowns");
    expect(list.some((p) => p.id === "battery")).toBe(false);
  });
});
