// Performance's Apps, without its screen: columns and their order, the find box, what a process started, a service's
// commands as the rules see them, and what the demo answers.

import { describe, expect, it } from "vitest";
import {
  appStep, checkStep, columnText, columnTotal, columnValue, cpuTimeText, findApp, finds, inOrder, procApp, procsOf, readAppsUsed, rowWords, runningKind, serviceOff, serviceStartStep, serviceStep, startedBy, startupOff, statusWord,
  type HelperStep, type PCService, type RunningApp, type RunningProc,
} from "../src";
import { DemoClient } from "../src/demo";

const proc = (o: Partial<RunningProc> & { pid: number }): RunningProc => ({ exe: "a.exe", cpu: 1, memMb: 10, diskKBps: 0, ...o });
const app = (procs: RunningProc[], o: Partial<RunningApp> = {}): RunningApp => ({ key: "a.exe", name: "A", exe: "a.exe", pids: procs.map((p) => p.pid), cpu: 1, memMb: 10, diskKBps: 0, windows: [], procs, ...o });
const service = (o: Partial<PCService> = {}): PCService => ({ name: "Spooler", title: "Print Spooler", state: "Running", start: "Automatic", stops: true, ...o });
const when = (t: number) => `at ${t}`;

describe("an app's columns", () => {
  it("add up its processes, and leave what isn't one number to each of them", () => {
    const a = app([proc({ pid: 10, threads: 4, cpuS: 50, started: 900 }), proc({ pid: 11, threads: 6, cpuS: 30, started: 800 })]);
    expect(columnValue(a, "threads")).toBe(10);
    expect(columnValue(a, "cpuTime")).toBe(80);
    expect(columnValue(a, "started")).toBe(800);
    expect(columnValue(a, "pid")).toBeUndefined();
    expect(columnValue(a, "handles")).toBeUndefined();
    expect(columnValue(app([proc({ pid: 10 })]), "pid")).toBe(10);
    expect(columnValue(procsOf([app([proc({ pid: 10 })], { publisher: "Acme" })])[0], "publisher")).toBe("Acme");
  });
  it("say what's unusual about it and nothing else", () => {
    expect(statusWord(app([proc({ pid: 1 })]))).toBeUndefined();
    expect(statusWord(app([proc({ pid: 1 })], { hung: true }))).toBe("Not responding");
    // One resting process of several doesn't make the app a resting one.
    expect(statusWord(app([proc({ pid: 1, eco: true }), proc({ pid: 2 })], { eco: true }))).toBeUndefined();
    expect(statusWord(app([proc({ pid: 1, eco: true })], { eco: true }))).toBe("Efficiency mode");
    expect(statusWord(app([proc({ pid: 1, suspended: true })], { suspended: true }))).toBe("Paused");
  });
  it("read as a person says them", () => {
    expect([columnText("cpu", 12.4, when), columnText("memory", 2150, when), columnText("network", 340, when), columnText("pid", 12_345, when), columnText("handles", 12_345, when), columnText("started", 5, when), columnText("priority", "High", when), columnText("gpu", undefined, when)])
      .toEqual(["12%", "2.1 GB", "340 KB/s", "12345", "12,345", "at 5", "High", ""]);
    expect([cpuTimeText(48), cpuTimeText(725), cpuTimeText(7200), cpuTimeText(12_000)]).toEqual(["48 s", "12 min", "2 h", "3 h 20 min"]);
    expect(columnTotal("network", { cpu: 1, memUsedMb: 1, memTotalMb: 2, diskKBps: 0, netDownKBps: 5, netUpKBps: 2 })).toBe(7);
    expect(columnTotal("network", { cpu: 1, memUsedMb: 1, memTotalMb: 2, diskKBps: 0 })).toBeUndefined();
  });
});

describe("order and find", () => {
  const list = [{ n: "b", v: 2 }, { n: "a", v: 2 }, { n: "c", v: undefined }, { n: "d", v: 9 }];
  it("puts what has no value last either way, and settles a tie by name", () => {
    expect(inOrder(list, (x) => x.v, false, (x) => x.n).map((x) => x.n)).toEqual(["d", "a", "b", "c"]);
    expect(inOrder(list, (x) => x.v, true, (x) => x.n).map((x) => x.n)).toEqual(["a", "b", "d", "c"]);
  });
  it("finds an app by its name, program, publisher, window or process ID, every word of it", () => {
    const w = rowWords(app([proc({ pid: 4512 })], { name: "Google Chrome", exe: "chrome.exe", publisher: "Google LLC", windows: ["Inbox"] }));
    for (const q of ["chrome", "GOOGLE llc", "inbox", "4512", "google inbox"]) expect(finds(q, w), q).toBe(true);
    expect(finds("google outlook", w)).toBe(false);
  });
});

describe("what a process started", () => {
  const of = (procs: RunningProc[], o: Partial<RunningApp> = {}) => procsOf([app(procs, o)]);
  it("is all of it, itself first, and never a process that only took an old one's number", () => {
    const procs = of([proc({ pid: 10, started: 100 }), proc({ pid: 11, parent: 10, started: 200, exe: "b.exe" }), proc({ pid: 12, parent: 11, started: 300 }), proc({ pid: 13, parent: 10, started: 50 }), proc({ pid: 14, started: 10 })]);
    expect(startedBy(procs, 10)).toMatchObject({ exe: "a.exe", also: ["b.exe"], pids: [10, 11, 12] });
    expect(startedBy(procs, 14)).toBeNull();
    expect(startedBy(procs, 99)).toBeNull();
  });
  it("is left alone when part of Windows is among it", () => {
    expect(startedBy(of([proc({ pid: 10 }), proc({ pid: 11, parent: 10, exe: "svchost.exe" })]), 10)).toBe("It started part of Windows");
  });
  it("keeps a single process's own state when it's looked at as an app", () => {
    const [, second] = of([proc({ pid: 10, window: true }), proc({ pid: 11, name: "Helper", priority: "High", eco: true })], { hung: true, windows: ["One"] });
    expect(procApp(second)).toMatchObject({ name: "Helper", pids: [11], windows: [], priority: "High", eco: true });
    expect(procApp(second).hung).toBeFalsy();
  });
  it("is Rig when it belongs to Rig, whatever its own program is called", () => {
    const [, view] = of([proc({ pid: 10, exe: "rig.exe" }), proc({ pid: 11, exe: "msedgewebview2.exe" })], { exe: "rig.exe" });
    expect(runningKind(procApp(view))).toBe("rig");
    expect(runningKind(procApp(of([proc({ pid: 12, exe: "msedgewebview2.exe" })])[0]))).toBe("app");
  });
  it("is picked with when it started, so another on the same number later isn't it", () => {
    const list = of([proc({ pid: 10, started: 100 }), proc({ pid: 11, started: 250 })]);
    expect(appStep(list[0].app, "end").op.since).toBe(250);
    expect(appStep(procApp(list[0]), "pause").op).toEqual({ name: "appProcess", action: "pause", exe: "a.exe", pids: [10], since: 100 });
    // Not said when even one of them doesn't say.
    expect(appStep(of([proc({ pid: 10, started: 100 }), proc({ pid: 11 })])[0].app, "end").op.since).toBeUndefined();
  });
});

describe("a service's steps", () => {
  const verdict = (step: HelperStep) => checkStep(step, { tainted: false, byPerson: true });
  it("start, stop and restart one service by its own name, on an amber card that asks for admin rights", () => {
    for (const [action, run] of [["start", "Start-Service -Name 'Spooler'"], ["stop", "Stop-Service -Name 'Spooler'"], ["restart", "Restart-Service -Name 'Spooler'"]] as const) {
      const { step, title } = serviceStep(service(), action);
      expect(step.kind === "command" && step.cmd.run).toBe(run);
      expect(title).toMatch(/^(Start|Stop|Restart) Print Spooler$/);
      expect(verdict(step)).toMatchObject({ status: "allowed", tier: 2, admin: true });
    }
    const own = serviceStep({ name: "Ann's Service", title: "x" }, "stop").step;
    expect(own.kind === "command" && own.cmd.run).toBe("Stop-Service -Name 'Ann''s Service'");
  });
  it("are red for Windows' own protections, and refused for Rig's service and a way into the PC", () => {
    expect(verdict(serviceStep({ name: "WinDefend", title: "x" }, "stop").step)).toMatchObject({ status: "allowed", tier: 3 });
    expect(verdict(serviceStep({ name: "RigRecorder", title: "x" }, "stop").step).status).toBe("refused");
    expect(verdict(serviceStep({ name: "RemoteRegistry", title: "x" }, "start").step).status).toBe("refused");
  });
  it("say why one can't be done now", () => {
    expect(serviceOff(service(), "start")).toBe("It's running");
    expect(serviceOff(service(), "stop")).toBeNull();
    expect(serviceOff(service({ stops: undefined }), "restart")).toBe("Windows doesn't let it be stopped");
    expect(serviceOff(service({ state: "Stopped", start: "Off" }), "start")).toMatch(/^It's turned off/);
    expect(serviceOff(service({ state: "Stopped", start: "When needed" }), "start")).toBeNull();
    expect(serviceOff(service({ name: "a*" }), "stop")).toMatch(/Rig can't write/);
  });
  it("change how it starts through the service step", () => {
    const made = serviceStartStep(service(), "When needed");
    expect(typeof made !== "string" && made.step.kind === "command" && made.step.cmd.run).toBe("Set-Service -Name 'Spooler' -StartupType Manual");
    expect(typeof serviceStartStep({ name: "Steam Client Service", title: "x" }, "Off")).toBe("string");
  });
});

it("leaves a Store app's switch and a one-time start to Windows", () => {
  expect(startupOff({ from: "Registry" })).toBeNull();
  expect(startupOff({ from: "Store app" })).toMatch(/Settings/);
  expect(startupOff({ from: "Registry, next sign-in only" })).toMatch(/once/);
});

describe("the demo PC", () => {
  const id = "demo-atlas";
  const start = async () => { DemoClient.pace = 0; const c = new DemoClient(); await c.machines(); return c; };
  const make = async (c: DemoClient, step: HelperStep) => {
    const p = await c.previewStep(id, step), a = await c.applyStep(id, p.outcome === "ready" ? p.nonce : "", { by: "you" });
    return { p, a, undo: () => c.undoStep(id, a.outcome === "applied" ? a.undo.id : "") };
  };
  it("gives each process every field, adding up to its app", async () => {
    const c = await start(), read = await c.runningApps(id), chrome = findApp(read.apps, "chrome.exe")!;
    expect(chrome.publisher).toBe("Google LLC");
    expect(chrome.procs!.map((p) => p.pid)).toEqual(chrome.pids);
    expect(chrome.procs!.reduce((s, p) => s + p.memMb, 0)).toBeCloseTo(chrome.memMb, 3);
    for (const p of procsOf(read.apps)) for (const k of ["threads", "handles", "commitMb", "started", "cpuS", "priority", "user", "kind", "netKBps"] as const) expect(p[k], `${p.exe} ${k}`).toBeDefined();
  });
  it("shows each action until it's undone, on one process or all of an app", async () => {
    const c = await start(), at = async (exe: string) => findApp((await c.runningApps(id)).apps, exe)!, chrome = await at("chrome.exe"), one = { ...chrome, pids: [chrome.pids[2]] };
    const eco = await make(c, appStep(one, "eco"));
    expect(eco.p).toMatchObject({ read: "chrome.exe: efficiency off" });
    expect((await at("chrome.exe")).procs![2].eco).toBe(true);
    await eco.undo();
    expect((await at("chrome.exe")).procs![2].eco).toBeUndefined();
    const pause = await make(c, appStep(chrome, "pause"));
    expect(await at("chrome.exe")).toMatchObject({ suspended: true, cpu: 0 });
    await pause.undo();
    await make(c, appStep(chrome, "priority", { to: "High" }));
    expect((await at("chrome.exe")).priority).toBe("High");
    const cores = await make(c, appStep(chrome, "cores", { cores: [0, 1, 2, 3] }));
    expect(cores.a).toMatchObject({ outcome: "applied", result: { before: "chrome.exe: cores all 16", after: "chrome.exe: cores 0-3 of 16" } });
    expect((await c.appLook(id, chrome.pids[0])).cores).toEqual([0, 1, 2, 3]);
    await make(c, appStep(one, "end"));
    expect((await at("chrome.exe")).pids).toHaveLength(chrome.pids.length - 1);
    await make(c, appStep(await at("spotify.exe"), "close"));
    expect(await at("spotify.exe")).toBeUndefined();
  });
  it("stops a service and starts it again on Undo", async () => {
    const c = await start(), of = async () => (await c.services(id)).find((s) => s.name === "Spooler")!, stop = await make(c, serviceStep(await of(), "stop").step);
    expect(stop.a.outcome).toBe("applied");
    expect(await of()).toMatchObject({ state: "Stopped" });
    await stop.undo();
    expect(await of()).toMatchObject({ state: "Running", stops: true });
    expect((await c.services(id)).length).toBeGreaterThan(40);
  });
  it("lists every startup app the switch knows by the same name, and one person signed in by no one's name", async () => {
    const c = await start(), names = (await c.startupEntries(id)).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["Steam", "Discord", "NVIDIA Broadcast", "Phone Link"]));
    expect(await c.pcUsers(id)).toMatchObject([{ name: "Demo", me: true }]);
    const day = await c.appsUsed(id, Date.now() - 864e5, Date.now());
    expect(day!.apps.find((a) => a.key === "chrome.exe")!.cpuS).toBeGreaterThan(60);
  });
});

describe("what apps used before", () => {
  it("is asked for again until Windows' record is read", async () => {
    const answers = [{ reading: true }, { reading: true }, { from: 1, to: 2, apps: [{ key: "a.exe", name: "A", cpuS: 3 }] }];
    expect((await readAppsUsed(async () => answers.shift(), 0))?.apps.map((a) => [a.name, a.cpuS])).toEqual([["A", 3]]);
    expect(answers).toEqual([]);
    expect(await readAppsUsed(async () => null, 0)).toBeNull();
    await expect(readAppsUsed(async () => ({ reading: true }), 0, 3)).rejects.toThrow("too long");
  });
});
