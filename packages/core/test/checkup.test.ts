// The Safety tab's check-up, judged from the helper's read: the verdict, the tiles, the hosts file's lines, what starts
// by itself, browser extensions, camera and microphone, and the Scan now op.
import { describe, expect, it } from "vitest";
import { canonicalNative, checkStep, checkupView, extensionOf, goneTaskStep, nativeRows, parseHosts, privacyAppName, scanLineParts, stepsTitle, threatOf, type CheckupRaw, type Step } from "../src";
import { DemoClient } from "../src/demo";

const NOW = Date.UTC(2026, 11, 21, 12);
const DAY = 864e5;
const clean: CheckupRaw = {
  defender: { realTime: true, mode: "Normal", quickScanAt: NOW - 2 * DAY },
  threats: [], autoruns: [{ kind: "run", name: "OneDrive", path: "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe", signer: "Microsoft Corporation" }],
  hosts: "# Copyright (c) 1993-2009 Microsoft Corp.\r\n#\t127.0.0.1       localhost\r\n", extensions: [], privacy: [],
};

describe("the check-up's verdict", () => {
  it("says nothing was found when Defender is on and nothing needs a look", () => {
    const v = checkupView(clean, NOW);
    expect(v.verdict).toEqual({ tone: "ok", head: "Nothing found", line: "Defender is on, last scan 2 days ago." });
    expect(v.tiles.map((t) => [t.label, t.value, t.tone])).toEqual([
      ["Virus protection", "On · scanned 2 days ago", "ok"], ["Found before", "Nothing", "ok"], ["Starts by itself", "0 apps", "ok"],
      ["Hosts file", "Windows' own", "ok"], ["Browser extensions", "0", "ok"], ["Camera and microphone", "No app used them", "ok"],
    ]);
  });

  it("puts a threat Defender couldn't deal with first, in red", () => {
    const v = checkupView({ ...clean, threats: [{ name: "Trojan:Win32/Bad", severity: 5, status: 103, at: NOW - DAY }] }, NOW);
    expect(v.verdict.tone).toBe("bad");
    expect(v.verdict.head).toBe("Defender found a threat it hasn't dealt with");
    expect(v.tiles[1]).toMatchObject({ value: "1 threat not dealt with", tone: "bad" });
    expect(v.threats![0]).toMatchObject({ did: "Couldn't remove it", severity: "Severe", tone: "bad" });
  });

  it("says real-time protection is off, and an antivirus in charge isn't a problem", () => {
    expect(checkupView({ ...clean, defender: { realTime: false, mode: "Normal" } }, NOW).verdict).toMatchObject({ tone: "bad", head: "Defender's real-time protection is off" });
    const passive = checkupView({ ...clean, defender: { realTime: false, mode: "Passive Mode" } }, NOW);
    expect(passive.verdict.tone).toBe("ok");
    expect(passive.tiles[0].value).toBe("Another antivirus is in charge");
  });

  it("counts unsigned programs that start by themselves and outside extensions as things to look at", () => {
    const v = checkupView({
      ...clean,
      autoruns: [...clean.autoruns!, { kind: "task", name: "Updater", path: "C:\\Users\\A\\AppData\\Local\\Temp\\u.exe" }, { kind: "service", name: "Gone", path: "C:\\Old\\svc.exe", gone: true }],
      extensions: [{ browser: "Chrome", id: "x", name: "Deals", permissions: ["<all_urls>", "cookies"], store: false }],
    }, NOW);
    expect(v.verdict.tone).toBe("look");
    expect(v.verdict.head).toBe("No threats, 2 things to look at");
    expect(v.verdict.line).toBe("1 thing starts by itself that isn't signed or runs from an odd place. 1 thing set to start has no program left on the PC, so it does nothing. 1 browser extension from outside the store can read every site.");
    expect(v.autoruns!.map((a) => [a.name, a.flag])).toEqual([["Gone", "Its program is gone"], ["Updater", "Not signed, and runs from a temporary or downloads folder"], ["OneDrive", null]]);
  });

  // Two of the three "not signed" items on a real PC were Rig's own, and the third was a task whose program was gone.
  it("names Rig's own two programs as Rig's, and offers to turn off a task whose program is gone", () => {
    const own = [{ kind: "service" as const, name: "Rig background recorder", path: "C:\\Program Files\\Rig\\Recorder\\RigRecorder.exe" }, { kind: "task" as const, name: "RigHelper-S-1-5-21-1-2-3-1001", path: "C:\\Program Files\\Rig\\Helper\\RigHelper.exe" }];
    const v = checkupView({ ...clean, autoruns: [...clean.autoruns!, ...own, { kind: "task", name: "Microsoft\\Office\\OldUpdate", path: "C:\\Program Files\\Old\\u.exe", gone: true }] }, NOW);
    expect(v.autoruns!.filter((a) => a.own).map((a) => [a.name, a.flag])).toEqual([["Rig background recorder", null], ["Rig's helper", null]]);
    expect(v.verdict).toMatchObject({ head: "No threats, 1 thing to look at", line: "1 thing set to start has no program left on the PC, so it does nothing." });
    const step = goneTaskStep(v.autoruns!.find((a) => a.gone)!)!;
    expect(checkStep(step)).toMatchObject({ status: "allowed", tier: 2 });
    expect(step.kind === "command" && step.cmd.undo).toContain("Enable-ScheduledTask -TaskPath '\\Microsoft\\Office\\' -TaskName 'OldUpdate'");
    // The same names somewhere anyone can write are not Rig's, and a task that keeps Windows safe isn't offered.
    const fake = checkupView({ ...clean, autoruns: [{ kind: "service", name: "Rig background recorder", path: "C:\\Users\\Public\\Rig\\Recorder\\RigRecorder.exe" }, { kind: "task", name: "Microsoft\\Windows\\UpdateOrchestrator\\X", path: "C:\\x.exe", gone: true }] }, NOW);
    expect(fake.autoruns!.every((a) => a.flag && !a.own)).toBe(true);
    expect(fake.autoruns!.map(goneTaskStep)).toEqual([null, null]);
  });

  it("says what wasn't read, never that it's fine", () => {
    const v = checkupView({}, NOW);
    expect(v.tiles.every((t) => t.tone === "quiet" && t.value.startsWith("Not read") || t.id === "defender")).toBe(true);
    expect(v.verdict).toMatchObject({ tone: "quiet", head: "Rig couldn't read Defender" });
    expect(v.hosts.state).toBe("unread");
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
    const v = checkupView({ ...clean, hosts: "203.0.113.9 www.paypal.com\n" }, NOW);
    expect(v.verdict).toMatchObject({ tone: "bad", head: "The hosts file sends a well-known site somewhere else" });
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
    expect(privacyAppName("C:#Program Files#Zoom#bin#Zoom.exe", false)).toBe("Zoom.exe");
    const v = checkupView({ ...clean, privacy: [
      { what: "microphone", app: "C:#a#old.exe", lastUsedAt: NOW - DAY },
      { what: "microphone", app: "C:#a#live.exe", lastUsedAt: NOW - 5 * DAY, inUse: true },
    ] }, NOW);
    expect(v.privacy!.microphone.map((u) => u.app)).toEqual(["live.exe", "old.exe"]);
    expect(v.tiles[5]).toMatchObject({ value: "In use now by live.exe", tone: "look" });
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
    expect((await c.securityCheckup!("demo-atlas")).tiles[0].value).toMatch(/^On · scanned \d days ago$/);
    const p = await c.previewStep!("demo-atlas", scan("quick") as never, false);
    if (p.outcome !== "ready") throw new Error("not ready");
    expect((await c.applyStep!("demo-atlas", p.nonce, { title: "t", by: "you", why: "w" })).outcome).toBe("applied");
    expect((await c.securityCheckup!("demo-atlas")).tiles[0].value).toBe("On · scanned today");
    DemoClient.pace = 1;
  });
});
