// Plans: several steps in a row with a restart and a check. Rig's own rules for what a plan may hold, where it stands
// after each step, when it goes on after the restart, what its Undo puts back and in what order, and the check's values.
import { describe, expect, it } from "vitest";
import {
  checkRows, checkStep, checkValueText, cimTime, itemState, itemTitle, newPlan, nextIndex, progress, resumeDue, resumed, settle, stoppedAt, togetherRun, undoOrder,
  type ApplyReply, type ChangeItem, type Plan, type PlanItem, type PlanPart, type Step,
} from "../src";
import { LocalClient, MemoryStore, type PcReadSpec } from "../src";
import { DemoClient, SimulatedLink, fixtures } from "../src/demo";

DemoClient.pace = 0;

const gameMode: Step = { kind: "fix", call: { kind: "windows.gameMode", enabled: true } };
const plan: Step = { kind: "fix", call: { kind: "power.plan", guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c" } };
const amber: Step = { kind: "command", cmd: { does: "Turns on seconds.", read: "Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced' -Name ShowSecondsInSystemClock", run: "Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced' -Name ShowSecondsInSystemClock -Value 1", touches: [{ kind: "registry", key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced", value: "ShowSecondsInSystemClock" }] } };
const red: Step = { kind: "native", op: { name: "memoryTest", when: "nextRestart" } };
const check: PlanPart = { check: [{ label: "Game Mode", read: { kind: "registry", key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled" } }, { label: "Power plan", read: { kind: "cmdlet", command: "powercfg /getactivescheme" } }] };
const part = (step: Step): PlanPart => ({ step, rows: [] });

const make = (parts: PlanPart[]) => {
  const p = newPlan("p1", "Fix stutter in games", "Because.", parts);
  if (typeof p === "string") throw new Error(p);
  return p;
};
const applied = (): ApplyReply => ({ outcome: "applied", result: { before: "", after: "", touches: [], output: "", alsoChanged: [] }, undo: { kind: "native", id: "u1", outside: [], fingerprint: "f" } as never });
const done = (p: Plan, k: number): Plan => ({
  ...p,
  items: p.items.map((i, n) => (n !== k || i.kind !== "change" ? i : i.step.kind === "fix" ? { ...i, changeId: `c${k}` } : { ...i, outcome: { apply: applied() } })),
});

describe("the restart op", () => {
  it("is Rig's own red step behind Windows' prompt, and takes nothing but its name", () => {
    expect(checkStep({ kind: "native", op: { name: "restart", shutdown: "/r /t 0 /m \\\\other" } } as never)).toMatchObject({ status: "allowed", tier: 3, admin: true });
  });
});

describe("making a plan", () => {
  it("works out each step's tier with Rig's own checker", () => {
    const p = make([part(gameMode), part(amber), part(red), { restart: true }, check]);
    expect(p.items.map((i) => (i.kind === "change" ? i.tier : "check"))).toEqual([1, 2, 3, 3, "check"]);
    expect(p.status).toBe("waiting");
    expect(p.items.map((i) => itemTitle(i))).toEqual(["Turn Game Mode on", "Turn on seconds", "Set Windows' memory test for the next restart", "Restart the PC", "Check it worked"]);
  });

  it("holds 2 to 8 steps, a change before the restart, one restart and one check, the check after the restart", () => {
    expect(newPlan("p", "t", "", [part(gameMode)], { tainted: false })).toMatch(/2 to 8 steps/);
    expect(newPlan("p", "t", "", Array(9).fill(part(gameMode)))).toMatch(/2 to 8 steps/);
    expect(newPlan("p", "t", "", [{ restart: true }, part(gameMode)])).toMatch(/restart comes after the changes/);
    expect(newPlan("p", "t", "", [part(gameMode), { restart: true }, { restart: true }])).toMatch(/at most one restart/);
    expect(newPlan("p", "t", "", [part(gameMode), check, { restart: true }])).toMatch(/check comes after the restart/);
    expect(newPlan("p", "t", "", [part(gameMode), check, check])).toMatch(/at most one check/);
    expect(newPlan("p", "t", "", [check, part(gameMode)])).toMatch(/after the changes it checks/);
  });

  it("holds a check's reads to reads that only look at a setting, with a short name each", () => {
    const bad = (reads: unknown[]) => newPlan("p", "t", "", [part(gameMode), { check: reads }]);
    expect(bad([])).toMatch(/1 to 4 reads/);
    expect(bad(Array(5).fill({ label: "x", read: { kind: "firmware" } }))).toMatch(/1 to 4 reads/);
    expect(bad([{ label: "", read: { kind: "firmware" } }])).toMatch(/label/);
    expect(bad([{ label: "Crashes", read: { kind: "log", source: "crashes" } }])).toMatch(/not a log/);
    expect(bad([{ label: "Remove", read: { kind: "cmdlet", command: "Remove-Item C:\\x" } }])).toMatch(/^Check read 1: /);
    expect(typeof bad([{ label: "BIOS", read: { kind: "firmware", extra: 1 } }])).toBe("object");
  });
});

describe("where a plan stands", () => {
  const p0 = make([part(gameMode), part(plan), { restart: true }, check]);

  it("goes in order, and stops at a step that failed or was refused", () => {
    expect(nextIndex(p0)).toBe(0);
    const p1 = settle(done(p0, 0));
    expect(p1.status).toBe("running");
    expect(nextIndex(p1)).toBe(1);
    expect(progress(p1)).toEqual({ done: 1, total: 4 });
    const failed = settle({ ...p1, items: p1.items.map((i, k) => (k === 1 ? { ...(i as ChangeItem), error: "No." } : i)) });
    expect(failed.status).toBe("stopped");
    expect(stoppedAt(failed)).toBe(1);
  });

  it("waits for Windows after the restart, and goes on only once Windows has started again since", () => {
    const set = "2026-12-20T10:00:00.000Z";
    const p = settle({ ...done(done(done(p0, 0), 1), 2), restartAt: set });
    expect(p.status).toBe("restarting");
    expect(itemState(p, p.items[2])).toBe("restarting");
    expect(nextIndex(p)).toBe(2);
    const at = Date.parse(set);
    expect(resumeDue(p, at - 3600e3, at + 10_000)).toBe(false);
    expect(resumeDue(p, at + 90_000, at + 10_000)).toBe(true);
    // Where Windows' start time can't be read, an app that opened after the minute was up counts.
    expect(resumeDue(p, null, at + 30_000)).toBe(false);
    expect(resumeDue(p, null, at + 61_000)).toBe(true);
    const back = settle(resumed(p, new Date(at + 120_000)));
    expect(back.status).toBe("running");
    expect(nextIndex(back)).toBe(3);
    expect(resumeDue(back, at + 90_000, at + 61_000)).toBe(false);
  });

  it("waits at the restart again after Cancel", () => {
    const p = settle({ ...done(done(done(p0, 0), 1), 2), restartAt: "2026-12-20T10:00:00.000Z" });
    const cancelled = settle({ ...p, items: p.items.map((i, k) => (k === 2 ? { ...(i as ChangeItem), outcome: { apply: applied(), undo: { outcome: "undone", printed: "", left: [] } } } : i)) });
    expect(itemState(cancelled, cancelled.items[2])).toBe("cancelled");
    expect(cancelled.status).toBe("running");
    expect(cancelled.restartAt).toBeUndefined();
    expect(resumeDue(cancelled, Date.now(), Date.now())).toBe(false);
  });

  it("is done once the check has read after", () => {
    const p = settle(resumed({ ...done(done(done(p0, 0), 1), 2), restartAt: "2026-12-20T10:00:00.000Z", status: "restarting" }, new Date()));
    const checked = settle({ ...p, items: p.items.map((i) => (i.kind === "check" ? { ...i, after: [{ ok: true, value: "1" }, { ok: true, value: "High performance" }] } : i)) });
    expect(checked.status).toBe("done");
    expect(nextIndex(checked)).toBe(-1);
  });
});

describe("approving together", () => {
  it("takes the green and amber steps in a row, and stops before a red step, the restart or a check", () => {
    expect(togetherRun(make([part(gameMode), part(amber), part(red), part(plan), { restart: true }, check]))).toEqual([0, 1]);
    const p = make([part(gameMode), part(plan), { restart: true }, check]);
    expect(togetherRun(p)).toEqual([0, 1]);
    expect(togetherRun(done(done(p, 0), 1))).toEqual([]);
    expect(togetherRun(make([part(red), part(gameMode)]))).toEqual([]);
  });
});

describe("the plan's Undo", () => {
  it("puts back what ran, newest first, never the restart, and skips a step with nothing to undo", () => {
    const p = done(done(done(done(make([part(gameMode), part(amber), part(red), { restart: true }, check]), 0), 1), 2), 3);
    expect(undoOrder(p, () => true)).toEqual([2, 1, 0]);
    expect(undoOrder(p, (i) => i.step.kind !== "native")).toEqual([1, 0]);
    // A step not run yet isn't undone.
    expect(undoOrder(done(make([part(gameMode), part(plan)]), 0), () => true)).toEqual([0]);
  });

  it("stops the plan once a step was undone", () => {
    const p = done(make([part(gameMode), part(plan)]), 0);
    const undone = settle({ ...p, items: p.items.map((i, k): PlanItem => (k === 0 ? { ...(i as ChangeItem), undone: true } : i)) });
    expect(itemState(undone, undone.items[0])).toBe("undone");
    expect(undone.status).toBe("stopped");
  });
});

describe("the check's values", () => {
  it("says each read in a few words", () => {
    expect(checkValueText(JSON.stringify({ key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled", data: 1, type: "DWord" }))).toBe("1");
    expect(checkValueText(JSON.stringify({ key: "HKCU\\x", value: "Y", data: null, type: "absent" }))).toBe("Not set");
    expect(checkValueText("Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)")).toBe("High performance");
    expect(checkValueText(JSON.stringify([{ ConfiguredClockSpeed: 6000 }]))).toBe("6000");
    expect(checkValueText(JSON.stringify([{ a: 1 }, { a: 2 }]))).toBe("2 found");
    expect(checkValueText(JSON.stringify([]))).toBe("None");
    expect(checkValueText("Status : Running")).toBe("Running");
    expect(checkValueText(JSON.stringify({ Enabled: true }))).toBe("On");
  });

  it("marks each read changed or the same, and leaves out what it couldn't compare", () => {
    const rows = checkRows({ kind: "check", reads: [{ label: "A", read: { kind: "firmware" } }, { label: "B", read: { kind: "firmware" } }, { label: "C", read: { kind: "firmware" } }],
      before: [{ ok: true, value: "0" }, { ok: true, value: "x" }, { ok: false, value: "Couldn't read" }], after: [{ ok: true, value: "1" }, { ok: true, value: "x" }, { ok: true, value: "y" }] });
    expect(rows.map((r) => r.changed)).toEqual([true, false, null]);
  });

  it("reads Windows' start time from a CIM date", () => {
    expect(cimTime("20261220091503.500000+060")).toBe(Date.UTC(2026, 11, 20, 8, 15, 3, 500));
    expect(cimTime("20261220091503.000000-300")).toBe(Date.UTC(2026, 11, 20, 14, 15, 3));
    expect(cimTime("yesterday")).toBeNull();
    expect(cimTime(42)).toBeNull();
  });
});

describe("the demo", () => {
  it("restarts once the restart's minute is up, and reads the check from its settings", async () => {
    const c = new DemoClient({ stutter: true });
    const before = (await c.bootedAt("demo-atlas"))!;
    const preview = await c.previewStep("demo-atlas", { kind: "native", op: { name: "restart" } });
    expect(preview).toMatchObject({ outcome: "ready", verdict: { tier: 3 } });
    const a = await c.applyStep("demo-atlas", (preview as { nonce: string }).nonce, { by: "rig" });
    expect(a.outcome).toBe("applied");
    await new Promise((r) => setTimeout(r, 600));
    expect((await c.bootedAt("demo-atlas"))!).toBeGreaterThan(before);
    // The check's reads follow the demo PC's settings.
    const got = await c.readPc("demo-atlas", [{ id: "a", kind: "registry", key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled" }, { id: "b", kind: "cmdlet", command: "powercfg /getactivescheme" }, { id: "c", kind: "firmware" }]);
    expect(got.map((g) => (g.ok ? checkValueText(g.text) : g.error))).toEqual(["0", "Balanced", "The demo reads only its own examples."]);
  });
});

describe("the desktop", () => {
  it("reads when Windows last started through the helper's CIM read, and answers a check's reads the way the chat's are", async () => {
    const reads: PcReadSpec[] = [];
    const link = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.UTC(2026, 11, 20, 12) });
    Object.assign(link, { read: async (spec: PcReadSpec) => { reads.push(spec); return spec.kind === "cim" ? JSON.stringify([{ LastBootUpTime: "20261220091503.500000+060" }]) : JSON.stringify({ key: "HKCU\\x", value: "Y", data: 1, type: "DWord" }); } });
    const client = new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9 });
    await client.start();
    const id = client.id;
    expect(await client.bootedAt(id)).toBe(Date.UTC(2026, 11, 20, 8, 15, 3, 500));
    expect(reads.at(-1)).toEqual({ kind: "cim", class: "Win32_OperatingSystem", properties: ["LastBootUpTime"] });
    const got = await client.readPc(id, [{ id: "a", kind: "registry", key: "HKCU\\x", value: "Y" }, { id: "b", kind: "cmdlet", command: "Remove-Item C:\\x" }]);
    expect(got[0]).toMatchObject({ id: "a", ok: true });
    expect(got[1]).toMatchObject({ id: "b", ok: false });
    expect(await client.bootedAt("another-pc")).toBeNull();
    client.stop();
  });
});
