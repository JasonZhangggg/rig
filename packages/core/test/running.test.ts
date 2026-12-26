// Right now: every app as Task Manager groups it, and ending a frozen or hogging app or lowering its priority, each
// through Rig's own change machinery with an honest tier, never on Windows' own processes or Rig itself.

import { describe, expect, it } from "vitest";
import {
  appStep, buildPC, canonicalNative, checkStep, cleanRunning, findApp, groupRunning, leftAloneWhy, memText, nativeRows, rateText, runningKind, shareText, slowOrLoud, stepsTitle,
  appProcessRule, type AppProcessOp, type RunningApp, type Step,
} from "../src";
import { DemoClient, fixtures, simulate } from "../src/demo";

const op = (o: Record<string, unknown>) => ({ name: "appProcess", ...o });
const app = (o: Partial<RunningApp> & Pick<RunningApp, "exe">): RunningApp => ({ key: o.exe.toLowerCase(), name: o.exe, pids: [100], cpu: 0, memMb: 100, diskKBps: 0, windows: [], ...o });

describe("ending an app and its priority", () => {
  it("keep only the action, the programs and the process ids, in one form", () => {
    expect(canonicalNative(op({ action: "end", exe: " HandBrake.EXE ", pids: [7412, 7412, 7500], script: "taskkill /f /im handbrake.exe", also: [] })))
      .toEqual({ name: "appProcess", action: "end", exe: "HandBrake.EXE", pids: [7412, 7500] });
    expect(canonicalNative(op({ action: "lower", exe: "steam.exe", also: ["SteamWebHelper.exe", "steam.exe"], pids: [2744, 2810] })))
      .toEqual({ name: "appProcess", action: "lower", exe: "steam.exe", also: ["SteamWebHelper.exe"], pids: [2744, 2810] });
  });

  it("carry what to set for a priority or its cores, and nothing else", () => {
    const at = (raw: Record<string, unknown>) => canonicalNative(op({ exe: "chrome.exe", pids: [100], ...raw }));
    expect(at({ action: "priority", to: "High", cores: [1] })).toEqual({ name: "appProcess", action: "priority", exe: "chrome.exe", pids: [100], to: "High" });
    expect(at({ action: "priority", to: "Realtime" })).toBe("to must be High, Above normal, Normal, Below normal or Idle.");
    expect(at({ action: "cores", cores: [3, 0, 1, 1] })).toMatchObject({ cores: [0, 1, 3] });
    expect(at({ action: "end", since: 1000 })).toMatchObject({ since: 1000 });
    for (const since of ["1000", -1, 1.5, null]) expect(at({ action: "end", since })).toBe("since must be a time, in whole milliseconds.");
    for (const cores of [[], [-1], [64], ["1"], undefined]) expect(at({ action: "cores", cores })).toBe("cores must list processor cores by number, 0 to 63.");
    expect(at({ action: "eco", to: "High" })).toEqual({ name: "appProcess", action: "eco", exe: "chrome.exe", pids: [100] });
    expect(at({ action: "pause", exe: "svchost.exe" })).toMatch(/part of Windows itself/);
  });

  it("say what they changed, from the helper's line", () => {
    const said = (raw: Record<string, unknown>, before?: string, after?: string) => appProcessRule.rows!(canonicalNative(op({ exe: "chrome.exe", pids: [100], ...raw })) as AppProcessOp, before, after);
    expect(said({ action: "priority", to: "High" }, "chrome.exe: priority Normal")).toEqual([["Priority", "Normal", "High"]]);
    expect(said({ action: "cores", cores: [0, 1, 2, 3, 6] }, "chrome.exe: cores all 8", "chrome.exe: cores 0-3, 6 of 8")).toEqual([["Cores", "all 8", "0-3, 6 of 8"]]);
    expect(said({ action: "eco" }, "chrome.exe: efficiency off", "chrome.exe: efficiency on")).toEqual([["Efficiency mode", "Off", "On"]]);
    expect(said({ action: "pause" }, "chrome.exe: running", "chrome.exe: paused")).toEqual([["State", "Running", "Paused"]]);
    expect(said({ action: "close" }, "chrome.exe: running", "chrome.exe: running")).toEqual([["State", "Running", "Still open. It may be asking you to save"]]);
  });

  it("refuse in plain words what they can't be, and Windows' own processes and Rig itself whatever the action", () => {
    expect(canonicalNative(op({ action: "kill", exe: "a.exe", pids: [100] }))).toBe("action must be end, restartExplorer, lower, normal, close, priority, cores, eco, ecoOff, pause or resume.");
    for (const exe of ["chrome", "", "..\\a.exe", "C:\\a.exe", 5]) expect(canonicalNative(op({ action: "end", exe, pids: [100] }))).toBe("exe must be the program's file name, like chrome.exe.");
    for (const pids of [[], [4], [0], [1.5], ["100"], null]) expect(canonicalNative(op({ action: "end", exe: "a.exe", pids }))).toMatch(/^pids must/);
    for (const exe of ["csrss.exe", "lsass.exe", "svchost.exe", "dwm.exe", "winlogon.exe", "MsMpEng.exe", "services.exe", "smss.exe", "wininit.exe"]) {
      expect(canonicalNative(op({ action: "end", exe, pids: [100] }))).toBe(`${exe} is part of Windows itself, so Rig leaves it alone: ending it or changing its priority can crash Windows or sign you out.`);
      expect(canonicalNative(op({ action: "lower", exe, pids: [100] }))).toMatch(/part of Windows itself/);
    }
    expect(canonicalNative(op({ action: "end", exe: "steam.exe", also: ["lsass.exe"], pids: [100] }))).toMatch(/^lsass\.exe is part of Windows itself/);
    for (const exe of ["rig.exe", "RigHelper.exe", "rigrecorder.exe"]) expect(canonicalNative(op({ action: "end", exe, pids: [100] }))).toBe("That's Rig itself, so Rig won't end it or change its priority.");
    expect(canonicalNative(op({ action: "end", exe: "explorer.exe", pids: [100] }))).toBe("File Explorer runs your taskbar and desktop, so Rig only restarts it.");
    expect(canonicalNative(op({ action: "restartExplorer", exe: "chrome.exe", pids: [100] }))).toBe("Only File Explorer is restarted this way.");
    expect(canonicalNative(op({ action: "restartExplorer", exe: "explorer.exe", pids: [4512] }))).toEqual({ name: "appProcess", action: "restartExplorer", exe: "explorer.exe", pids: [4512] });
  });

  it("are honest about risk: ending loses what's unsaved and can't be undone, a priority comes back with Undo, and none asks for admin rights", () => {
    const end = checkStep({ kind: "native", op: op({ action: "end", exe: "excel.exe", pids: [9120] }) } as Step);
    expect(end).toMatchObject({ status: "allowed", tier: 2, admin: false });
    expect(end.status === "allowed" && end.reasons).toEqual(["Anything unsaved in it is lost, and Rig can't bring it back."]);
    expect(checkStep({ kind: "native", op: op({ action: "restartExplorer", exe: "explorer.exe", pids: [4512] }) } as Step)).toMatchObject({ status: "allowed", tier: 2 });
    for (const action of ["lower", "normal"]) expect(checkStep({ kind: "native", op: op({ action, exe: "handbrake.exe", pids: [7412] }) } as Step)).toMatchObject({ status: "allowed", tier: 1, admin: false });
    expect(checkStep({ kind: "native", op: op({ action: "end", exe: "csrss.exe", pids: [712] }) } as Step)).toMatchObject({ status: "refused" });
  });

  it("are titled for the changes log by the app's own name, and show its state before and after", () => {
    expect(stepsTitle([{ kind: "native", op: op({ action: "end", exe: "EXCEL.EXE", pids: [9120] }) } as Step])).toBe("Ended Excel");
    expect(stepsTitle([{ kind: "native", op: op({ action: "lower", exe: "HandBrake.exe", pids: [7412] }) } as Step])).toBe("Lowered HandBrake's priority");
    const end = canonicalNative(op({ action: "end", exe: "excel.exe", pids: [9120] }));
    if (typeof end === "string") throw new Error(end);
    expect(nativeRows(end, "excel.exe: running")).toEqual([["State", "Running", "Ended"]]);
    expect(nativeRows(end, "excel.exe: running", "excel.exe: not running")).toEqual([["State", "Running", "Ended"]]);
    expect(nativeRows(end, "excel.exe: running", "excel.exe: running")).toEqual([["State", "Running", "Still running"]]);
    const lower = canonicalNative(op({ action: "lower", exe: "handbrake.exe", pids: [7412] }));
    if (typeof lower === "string") throw new Error(lower);
    expect(nativeRows(lower, "handbrake.exe: priority Normal")).toEqual([["Priority", "Normal", "Below normal"]]);
    expect(nativeRows(lower, "handbrake.exe: priority Normal", "handbrake.exe: priority Below normal")).toEqual([["Priority", "Normal", "Below normal"]]);
  });

  it("make the step from a Right now row, with the app's programs and processes", () => {
    expect(appStep(app({ exe: "Steam.exe", also: ["steamwebhelper.exe"], pids: [1, 2] }), "lower")).toEqual({ kind: "native", op: { name: "appProcess", action: "lower", exe: "Steam.exe", also: ["steamwebhelper.exe"], pids: [1, 2] } });
  });
});

describe("what Right now shows", () => {
  it("keeps only what Rig shows from the helper's read, and drops what's malformed", () => {
    const r = cleanRunning({
      at: 5,
      apps: [
        { key: "a.exe", name: "A", exe: "a.exe", pids: [10, "x"], cpu: 140, memMb: -3, diskKBps: 12, windows: ["One", "", 3], hung: true, priority: "Below normal", icon: "data:image/png;base64,iVBORw0KGgo=" },
        { exe: "b.exe", pids: [11], cpu: 1, memMb: 2, diskKBps: 0, icon: "javascript:alert(1)", priority: "Turbo", service: true },
        { exe: "", pids: [12] }, { exe: "c.exe", pids: [] }, null,
      ],
      totals: { cpu: 50, memUsedMb: 8000, memTotalMb: 16000, diskKBps: 12, netDownKBps: 3 },
      processes: 120,
    });
    expect(r.apps).toEqual([
      { key: "a.exe", name: "A", exe: "a.exe", icon: "data:image/png;base64,iVBORw0KGgo=", pids: [10], cpu: 100, memMb: 0, diskKBps: 12, windows: ["One"], hung: true, priority: "Below normal" },
      { key: "b.exe", name: "B", exe: "b.exe", pids: [11], cpu: 1, memMb: 2, diskKBps: 0, windows: [], service: true },
    ]);
    expect(r.totals).toEqual({ cpu: 50, memUsedMb: 8000, memTotalMb: 16000, diskKBps: 12, netDownKBps: 3 });
    expect(r.processes).toBe(120);
  });

  it("lists apps with a window first, a frozen one at the top, then the background, busiest first", () => {
    const g = groupRunning([
      app({ exe: "chrome.exe", cpu: 4, windows: ["Gmail"] }), app({ exe: "excel.exe", cpu: 0, windows: ["Budget"], hung: true }),
      app({ exe: "handbrake.exe", cpu: 63, memMb: 1100, windows: ["Encoding"] }), app({ exe: "svchost.exe", cpu: 9, service: true, windows: [] }),
      app({ exe: "onedrive.exe", cpu: 0.2 }),
    ], "cpu");
    expect(g.apps.map((a) => a.exe)).toEqual(["excel.exe", "handbrake.exe", "chrome.exe"]);
    expect(g.background.map((a) => a.exe)).toEqual(["svchost.exe", "onedrive.exe"]);
    expect(groupRunning([app({ exe: "a.exe", memMb: 10, windows: ["x"] }), app({ exe: "b.exe", memMb: 900, windows: ["y"] })], "memory").apps[0].exe).toBe("b.exe");
  });

  it("says why it leaves an app alone", () => {
    expect(runningKind(app({ exe: "csrss.exe" }))).toBe("windows");
    expect(runningKind(app({ exe: "Rig.exe" }))).toBe("rig");
    expect(runningKind(app({ exe: "explorer.exe" }))).toBe("explorer");
    expect(runningKind(app({ exe: "spoolsv.exe", service: true }))).toBe("service");
    expect(runningKind(app({ exe: "chrome.exe" }))).toBe("app");
    expect(leftAloneWhy("windows")).toBe("Part of Windows itself. Ending it can crash Windows or sign you out, so Rig leaves it alone.");
    expect(leftAloneWhy("app")).toBeNull();
    expect(findApp([app({ exe: "steam.exe", also: ["steamwebhelper.exe"] })], "SteamWebHelper.exe")?.exe).toBe("steam.exe");
  });

  it("writes figures the way a person reads them", () => {
    expect([memText(820), memText(2150), rateText(340), rateText(12_700), shareText(0.4), shareText(63.4)]).toEqual(["820 MB", "2.1 GB", "340 KB/s", "12.4 MB/s", "0.4%", "63%"]);
  });
});

describe("Right now in the demo", () => {
  it("shows an app hogging the processor and one that isn't responding, and follows what's done to them", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    await demo.machines();
    const read = await demo.runningApps!("demo-atlas");
    const g = groupRunning(read.apps, "cpu");
    expect(g.apps[0]).toMatchObject({ name: "Microsoft Excel", hung: true });
    expect(g.apps[1]).toMatchObject({ name: "HandBrake" });
    expect(g.apps[1].cpu).toBeGreaterThan(55);
    expect(read.totals.memTotalMb).toBe(fixtures.atlas.inv.memory.totalMb);

    const hb = findApp(read.apps, "handbrake.exe")!;
    const lower = await demo.previewStep!("demo-atlas", appStep(hb, "lower"));
    expect(lower).toMatchObject({ outcome: "ready", read: "handbrake.exe: priority Normal", verdict: { tier: 1 } });
    const applied = await demo.applyStep!("demo-atlas", lower.outcome === "ready" ? lower.nonce : "", { by: "you" });
    expect(applied.outcome).toBe("applied");
    expect(findApp((await demo.runningApps!("demo-atlas")).apps, "handbrake.exe")?.priority).toBe("Below normal");
    await demo.undoStep!("demo-atlas", applied.outcome === "applied" ? applied.undo.id : "");
    expect(findApp((await demo.runningApps!("demo-atlas")).apps, "handbrake.exe")?.priority).toBe("Normal");

    const excel = findApp(read.apps, "excel.exe")!;
    const end = await demo.previewStep!("demo-atlas", appStep(excel, "end"));
    expect(end).toMatchObject({ outcome: "ready", read: "excel.exe: running", verdict: { tier: 2 } });
    const ended = await demo.applyStep!("demo-atlas", end.outcome === "ready" ? end.nonce : "", { by: "you" });
    expect(ended).toMatchObject({ outcome: "applied", result: { after: "excel.exe: not running" } });
    expect(findApp((await demo.runningApps!("demo-atlas")).apps, "excel.exe")).toBeUndefined();
  });
});

describe("Slow or loud with Right now", () => {
  it("puts an app that isn't responding first, and links it and a busy app to their rows", () => {
    const { inv, facts } = fixtures.atlas;
    const snap = simulate(inv, Date.UTC(2026, 10, 20, 15, 0), { activity: { cpu: 1, gpu: 0.05, game: null } });
    const { findings: _f, ...pc } = buildPC(inv, snap, facts);
    const running = [app({ exe: "EXCEL.EXE", name: "Microsoft Excel", windows: ["Budget"], hung: true, memMb: 1420 }), app({ exe: "HandBrake.exe", name: "HandBrake", cpu: 70, windows: ["Encoding"] })];
    const a = slowOrLoud({ pc, processes: [{ name: "HandBrake.exe", cpu: 70, memMb: 1100 }], running, now: Date.UTC(2026, 10, 20, 15, 0) });
    expect(a.causes[0]).toMatchObject({ id: "not-responding", title: "Microsoft Excel isn't responding", step: { kind: "go", route: "running", app: "excel.exe", label: "Show the app" } });
    expect(a.causes[0].evidence).toBe("Windows marks its window as not responding, 1.4 GB of memory");
    const busy = a.causes.find((c) => c.id === "cpu-busy");
    expect(busy?.step).toEqual({ kind: "go", label: "Show the app", route: "running", app: "handbrake.exe" });
    // Without Right now's read, the same cause asks instead.
    expect(slowOrLoud({ pc, processes: [{ name: "HandBrake.exe", cpu: 70, memMb: 1100 }], now: Date.UTC(2026, 10, 20, 15, 0) }).causes.find((c) => c.id === "cpu-busy")?.step.kind).toBe("ask");
  });
});
