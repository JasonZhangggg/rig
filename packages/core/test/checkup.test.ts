// The Safety tab's check-up, judged from the helper's read: what's on its list and its tiles, the hosts file's lines, what starts
// by itself, browser extensions, camera and microphone, and the Scan now op.
import { describe, expect, it } from "vitest";
import { canonicalNative, checkStep, checkupView, extensionOf, flaggedTaskStep, nativeRows, parseHosts, privacyAppName, safetyView, scanLineParts, stepsTitle, threatOf, type CheckupRaw, type Step } from "../src";
import { DemoClient } from "../src/demo";

const NOW = Date.UTC(2026, 11, 21, 12);
const DAY = 864e5;
const clean: CheckupRaw = {
  defender: { realTime: true, mode: "Normal", quickScanAt: NOW - 2 * DAY },
  threats: [], autoruns: [{ kind: "run", name: "OneDrive", path: "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe", signer: "Microsoft Corporation" }],
  hosts: "# Copyright (c) 1993-2009 Microsoft Corp.\r\n#\t127.0.0.1       localhost\r\n", extensions: [], privacy: [],
};

/** The tab from the check-up alone: nothing else was read. */
const tab = (raw: CheckupRaw) => safetyView(undefined, undefined, checkupView(raw, NOW), { now: NOW });
const tile = (raw: CheckupRaw, topic: string) => tab(raw).tiles.find((t) => t.topic === topic)!;

describe("what the check-up puts on the Safety tab", () => {
  it("has nothing to do when nothing needs a look, and says each part's state", () => {
    const v = tab(clean);
    expect(v.todos).toEqual([]);
    expect(v.tiles.slice(6).map((t) => [t.label, t.value, t.look])).toEqual([
      ["Starts by itself", "0 programs", false], ["Browser extensions", "None", false], ["Threats found", "None", false],
      ["Camera and microphone", "Not used", false], ["Website redirects", "None", false],
    ]);
  });

  it("puts a threat Defender couldn't deal with first, as a problem", () => {
    const raw = { ...clean, threats: [{ name: "Trojan:Win32/Bad", severity: 5, status: 103, at: NOW - DAY }], extensions: [{ browser: "Chrome", id: "x", name: "Deals", permissions: ["<all_urls>"], store: false }] };
    expect(tab(raw).todos.map((t) => [t.title, t.bad])).toEqual([["Defender found a threat it hasn't dealt with", true], ["Deals can read every site you open", false]]);
    expect(tile(raw, "threats").value).toBe("1 not dealt with");
    expect(checkupView(raw, NOW).threats![0]).toMatchObject({ did: "Couldn't remove it", severity: "Severe", tone: "bad" });
  });

  it("doesn't ask about a threat the person allowed themselves, or an app on a call", () => {
    const v = tab({ ...clean, threats: [{ name: "PUA:Win32/X", status: 5, at: NOW - DAY }], privacy: [{ what: "microphone", app: "C:#a#Discord.exe", inUse: true }] });
    expect(v.todos).toEqual([]);
    expect(v.tiles.slice(8, 10).map((t) => t.value)).toEqual(["1 allowed by you", "Discord, right now"]);
  });

  it("asks for a scan when Defender is in charge and hasn't scanned for weeks, not when another antivirus is", () => {
    const facts = { readAt: NOW, antivirus: [{ name: "Microsoft Defender", enabled: true }], defender: { realTime: true, signatureAgeDays: 0 } };
    const of = (defender: CheckupRaw["defender"]) => safetyView(facts, undefined, checkupView({ ...clean, defender }, NOW), { now: NOW }).todos.map((t) => [t.title, t.action]);
    expect(of({ realTime: true, mode: "Normal", quickScanAt: NOW - 20 * DAY })).toContainEqual([expect.stringMatching(/^Defender last scanned on /), "Run a scan"]);
    expect(of({ realTime: true, mode: "Normal" })).toContainEqual(["Defender hasn't scanned this PC yet", "Run a scan"]);
    expect(of({ realTime: false, mode: "Normal" })).toContainEqual(["Defender's real-time protection is off", "See how"]);
    expect(of({ realTime: false, mode: "Passive Mode" }).filter(([t]) => /Defender/.test(t))).toEqual([]);
  });

  it("puts what starts by itself on the list once, by name when it's one", () => {
    const temp = { kind: "task" as const, name: "Updater", path: "C:\\Users\\A\\AppData\\Local\\Temp\\u.exe" }, gone = { kind: "service" as const, name: "Gone", path: "C:\\Old\\svc.exe", gone: true };
    const of = (...more: NonNullable<CheckupRaw["autoruns"]>) => tab({ ...clean, autoruns: [...clean.autoruns!, ...more] }).todos.map((t) => [t.title, t.line]);
    expect(of(temp)).toEqual([["Updater starts by itself", "It isn't signed, and runs from a temporary or downloads folder."]]);
    expect(of(gone)).toEqual([["A leftover still starts by itself", "Gone's program is gone, so it does nothing. You can turn it off."]]);
    expect(of(temp, gone)).toEqual([["2 programs that start by themselves need a look", "Updater and Gone."]]);
    expect(checkupView({ ...clean, autoruns: [...clean.autoruns!, temp, gone] }, NOW).autoruns!.map((a) => [a.name, a.flag])).toEqual([["Gone", "Its program is gone"], ["Updater", "Not signed, and runs from a temporary or downloads folder"], ["OneDrive", null]]);
  });

  // Two of the three "not signed" items on a real PC were Rig's own, and the third was a task whose program was gone.
  it("names Rig's own two programs as Rig's, and offers to turn off a task whose program is gone", () => {
    const own = [{ kind: "service" as const, name: "Rig background recorder", path: "C:\\Program Files\\Rig\\Recorder\\RigRecorder.exe" }, { kind: "task" as const, name: "RigHelper-S-1-5-21-1-2-3-1001", path: "C:\\Program Files\\Rig\\Helper\\RigHelper.exe" }];
    const v = checkupView({ ...clean, autoruns: [...clean.autoruns!, ...own, { kind: "task", name: "Microsoft\\Office\\OldUpdate", path: "C:\\Program Files\\Old\\u.exe", gone: true }] }, NOW);
    expect(v.autoruns!.filter((a) => a.own).map((a) => [a.name, a.flag])).toEqual([["Rig background recorder", null], ["Rig's helper", null]]);
    const step = flaggedTaskStep(v.autoruns!.find((a) => a.gone)!)!;
    expect(checkStep(step)).toMatchObject({ status: "allowed", tier: 2 });
    expect(step.kind === "command" && step.cmd.undo).toContain("Enable-ScheduledTask -TaskPath '\\Microsoft\\Office\\' -TaskName 'OldUpdate'");
    // The same names somewhere anyone can write are not Rig's, and a task that keeps Windows safe isn't offered.
    const fake = checkupView({ ...clean, autoruns: [{ kind: "service", name: "Rig background recorder", path: "C:\\Users\\Public\\Rig\\Recorder\\RigRecorder.exe" }, { kind: "task", name: "Microsoft\\Windows\\UpdateOrchestrator\\X", path: "C:\\x.exe", gone: true }] }, NOW);
    expect(fake.autoruns!.every((a) => a.flag && !a.own)).toBe(true);
    expect(fake.autoruns!.map(flaggedTaskStep)).toEqual([null, null]);
  });

  it("says what wasn't read, never that it's fine", () => {
    expect(tab({}).tiles.every((t) => t.value === "Not read" && !t.look)).toBe(true);
    expect(tab({}).title).toBe("Not read yet");
    expect(checkupView({}, NOW).hosts.state).toBe("unread");
  });
});

describe("the hosts file", () => {
  it("reads Windows' own file, comments and localhost only, as nothing", () => {
    expect(parseHosts("# comment\r\n127.0.0.1 localhost\r\n::1 localhost\r\n")).toEqual([]);
  });

  it("tells blocking from sending elsewhere, and flags a well-known site sent somewhere else", () => {
    const lines = parseHosts("0.0.0.0 ads.example.net # block\n10.0.0.5 nas.home\n203.0.113.9 www.paypal.com paypal.com\n0.0.0.0 settings-win.data.microsoft.com\n198.51.100.2 myapp.test\n");
    expect(lines.map((l) => [l.kind, l.tone, l.says])).toEqual([
      ["blocks", "quiet", "Blocks this name"],
      ["local", "quiet", "Points to a device on your network"],
      ["sends", "bad", "Sends a well-known site somewhere else"],
      ["blocks", "look", "Blocks a site Windows or your apps may need"],
      ["sends", "look", "Sends this name to another address"],
    ]);
    expect(tab({ ...clean, hosts: "203.0.113.9 www.paypal.com\n" }).todos).toMatchObject([{ topic: "hosts", bad: true, title: "www.paypal.com is sent somewhere else" }]);
    expect(tile({ ...clean, hosts: "0.0.0.0 ads.example.net\n0.0.0.0 b.example.net\n10.0.0.5 nas.home\n" }, "hosts")).toMatchObject({ value: "2 sites blocked, 1 sent elsewhere", look: false });
  });
});

describe("threats, extensions and camera use", () => {
  it("says what Defender did with each threat", () => {
    expect(threatOf({ name: "PUA:Win32/X", severity: 1, status: 3, at: NOW }, NOW)).toMatchObject({ did: "Quarantined", tone: "ok", severity: "Low" });
    expect(threatOf({ name: "PUA:Win32/X", status: 3, active: true }, NOW)).toMatchObject({ did: "Quarantined, but still active", tone: "bad" });
    expect(threatOf({ name: "X", status: 5 }, NOW)).toMatchObject({ did: "Allowed by you", tone: "look" });
  });

  it("puts an extension's permissions in plain words", () => {
    const x = extensionOf({ browser: "Edge", id: "a", name: "Helper", permissions: ["proxy", "tabs", "nativeMessaging"], store: false })!;
    expect(x.can).toEqual(["Can route your traffic", "Sees what you browse", "Talks to programs on this PC"]);
    expect(x.flag).toBe("Not from the store, and can route your traffic");
    expect(extensionOf({ browser: "Edge", id: "a", name: "", store: true })).toBeNull();
  });

  it("names apps the way people know them, and puts the one using it now first", () => {
    expect(privacyAppName("Microsoft.WindowsCamera_8wekyb3d8bbwe", true)).toBe("Windows Camera");
    expect(privacyAppName("C:#Program Files#Zoom#bin#Zoom.exe", false)).toBe("Zoom");
    const v = checkupView({ ...clean, privacy: [
      { what: "microphone", app: "C:#a#old.exe", lastUsedAt: NOW - DAY },
      { what: "microphone", app: "C:#a#live.exe", lastUsedAt: NOW - 5 * DAY, inUse: true },
    ] }, NOW);
    expect(v.privacy!.microphone.map((u) => u.app)).toEqual(["live", "old"]);
  });
});

describe("Scan now", () => {
  const scan = (s: unknown) => ({ kind: "native", op: { name: "defenderScan", scan: s } }) as unknown as Step;

  it("is a green card that keeps only the kind of scan and has nothing to undo", () => {
    expect(checkStep(scan("quick"))).toMatchObject({ status: "allowed", tier: 1, admin: true });
    expect(checkStep(scan("offline")).status).toBe("refused");
    expect(canonicalNative({ name: "defenderScan", scan: "full", args: "-Restore" })).toEqual({ name: "defenderScan", scan: "full" });
    expect(stepsTitle([scan("quick")])).toBe("Ran a Defender quick scan");
    expect(stepsTitle([scan("full")])).toBe("Started a Defender full scan");
  });

  it("shows the last scan and the threats found, now and after", () => {
    expect(scanLineParts("Last quick scan 2026-12-18 10:20; 2 threats found")).toEqual({ last: "2026-12-18 10:20", threats: 2 });
    expect(scanLineParts("Full scan started 2026-12-21 09:00; 1 threat found")).toEqual({ last: "2026-12-21 09:00", threats: 1 });
    expect(nativeRows({ name: "defenderScan", scan: "quick" }, "Last quick scan never; 0 threats found")).toEqual([["Last quick scan", "Never", "Now"], ["Threats found", "0", "What the scan finds"]]);
  });

  it("reads the demo's last scan again once a scan ran there", async () => {
    DemoClient.pace = 0;
    const c = new DemoClient();
    expect((await c.securityCheckup!("demo-atlas")).defender.quickScanAt).toBeLessThan(Date.now() - 2 * DAY);
    const p = await c.previewStep!("demo-atlas", scan("quick") as never, false);
    if (p.outcome !== "ready") throw new Error("not ready");
    expect((await c.applyStep!("demo-atlas", p.nonce, { title: "t", by: "you", why: "w" })).outcome).toBe("applied");
    expect((await c.securityCheckup!("demo-atlas")).defender.quickScanAt).toBeGreaterThan(Date.now() - 60_000);
    DemoClient.pace = 1;
  });
});
