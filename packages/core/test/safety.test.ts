import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPC, checkupView, findings, safetyFindings, safetyRows, safetySummary, safetyView, updatesHead, type CheckupState, type SecurityFacts, type SystemFacts } from "../src";
import { DemoClient, fixtures, freshSecurity } from "../src/demo";

const DAY = 864e5;
const now = Date.UTC(2026, 10, 27, 12, 0);

/** A PC where everything was read and is fine. */
const fine = (): SecurityFacts => ({
  readAt: now,
  antivirus: [{ name: "Microsoft Defender Antivirus", enabled: true, upToDate: true }],
  defender: { realTime: true, signatureAgeDays: 0, quickScanAgeDays: 1, mode: "Normal" },
  firewall: { domain: true, private: true, public: true },
  updates: { lastInstalledAt: now - 3 * DAY, restartPending: false },
  backup: { oneDrive: ["Desktop", "Documents"] },
});

const row = (s: SecurityFacts | undefined, id: string) => safetyRows(s, now).find((r) => r.id === id)!;
const titles = (s: SecurityFacts | undefined) => safetyFindings(s, now).map((f) => f.title);

describe("safe and up to date", () => {
  it("calls a laptop a laptop in what it says and asks", () => {
    const off = { ...fine(), firewall: { domain: true, private: true, public: false } };
    const laptop = safetyRows(off, now, "laptop").find((r) => r.id === "firewall")!;
    expect(laptop.why).toBe("Other devices on public networks can reach this laptop while the firewall is off there.");
    expect(safetyRows(fine(), now, "laptop").map((r) => r.ask)).toContain("Is my laptop up to date with Windows updates?");
    expect(safetyFindings(off, now, "laptop")[0].body).toMatch(/^Other devices there can reach this laptop\./);
    expect(row(off, "firewall").why).toMatch(/reach this PC/);
  });

  it("says what it read when everything is fine, with no chips and no findings", () => {
    const rows = safetyRows(fine(), now);
    expect(rows.map((r) => [r.title, r.line, r.state, r.chip])).toEqual([
      ["Windows updates", "Last update 3 days ago", "ok", undefined],
      ["Virus protection", "Microsoft Defender, on, updated in the last day", "ok", undefined],
      ["Firewall", "On for every network", "ok", undefined],
      ["Backup", "OneDrive keeps Desktop and Documents", "part", undefined],
    ]);
    expect(safetyFindings(fine(), now)).toEqual([]);
    expect(safetySummary(rows)).toBe("Nothing needs a look");
  });

  // Defender's definitions and quick scan were both yesterday afternoon, and Rig said "updated today" and "scanned today".
  it("words Defender's update and scan by the calendar day they happened", () => {
    const morning = new Date(2026, 11, 13, 9, 0).getTime();
    const yesterday = (h: number, m: number) => new Date(2026, 11, 12, h, m).getTime();
    const s = { ...fine(), readAt: morning, defender: { realTime: true, signatureAgeDays: 0, quickScanAgeDays: 0, signatureUpdatedAt: yesterday(15, 21), quickScanAt: yesterday(12, 23), mode: "Normal" } };
    const r = safetyRows(s, morning).find((x) => x.id === "antivirus")!;
    expect(r.line).toBe("Microsoft Defender, on, updated yesterday");
    expect(r.why).toBe("Defender checks files as you open them, and last scanned the PC yesterday.");
    const later = new Date(2026, 11, 13, 16, 0).getTime();
    expect(safetyRows({ ...s, defender: { ...s.defender, signatureUpdatedAt: new Date(2026, 11, 13, 8, 0).getTime() } }, later).find((x) => x.id === "antivirus")!.line).toBe("Microsoft Defender, on, updated today");
  });

  it("never says something is fine that wasn't read", () => {
    const rows = safetyRows(undefined, now);
    expect(rows.map((r) => r.state)).toEqual(["unknown", "unknown", "unknown", "unknown"]);
    expect(rows.map((r) => r.line)).toEqual(["Rig couldn't read Windows Update", "Rig couldn't read virus protection", "Rig couldn't read the firewall", "Rig couldn't tell"]);
    expect(safetySummary(rows)).toBe("Not read yet");
    expect(safetyFindings(undefined, now)).toEqual([]);
    // Windows Server has no Security Center, and Defender answered without saying it's on.
    const server = { readAt: now, defender: { signatureAgeDays: 0 } } as SecurityFacts;
    expect(row(server, "antivirus").state).toBe("unknown");
    expect(titles(server)).toEqual([]);
    // A firewall profile that wasn't read isn't counted as on.
    expect(row({ readAt: now, firewall: { public: true } }, "firewall").line).toBe("On for public networks");
  });

  it("flags no antivirus on, with the steps in Windows and a question for the chat", () => {
    const s = { ...fine(), antivirus: [], defender: { realTime: false, mode: "Normal" } };
    expect(row(s, "antivirus")).toMatchObject({ state: "look", chip: "Off", line: "No antivirus found" });
    const [f] = safetyFindings(s, now);
    expect(f).toMatchObject({ category: "Drivers and updates", severity: "bad", title: "No virus protection is on", go: "chat" });
    expect(f.body).toMatch(/Windows Security, Virus & threat protection/);
    expect(f.ask).toMatch(/turn it back on/);
  });

  it("trusts another antivirus that's on, and leaves Defender's own list alone then", () => {
    const s = { ...fine(), antivirus: [{ name: "Norton 360", enabled: true, upToDate: true }, { name: "Microsoft Defender Antivirus", enabled: false }], defender: { realTime: false, signatureAgeDays: 40, mode: "Passive Mode" } };
    expect(row(s, "antivirus")).toMatchObject({ state: "ok", line: "Norton 360, on" });
    expect(titles(s)).toEqual([]);
  });

  it("flags the firewall off on a profile, unless another firewall looks after it", () => {
    const off = { ...fine(), firewall: { domain: true, private: true, public: false } };
    expect(row(off, "firewall")).toMatchObject({ state: "look", chip: "Off", line: "Off on public networks" });
    expect(titles(off)).toEqual(["Windows Firewall is off on public networks"]);
    const covered = { ...fine(), firewall: { ...off.firewall, products: [{ name: "ZoneAlarm", enabled: true }] } };
    expect(row(covered, "firewall").state).toBe("ok");
    expect(titles(covered)).toEqual([]);
  });

  it("flags a restart that has waited more than two days, but not a fresh one", () => {
    const fresh = { ...fine(), updates: { lastInstalledAt: now - DAY, restartPending: true, restartSince: now - DAY } };
    expect(row(fresh, "updates")).toMatchObject({ state: "ok", line: "Last update yesterday, restart to finish it" });
    expect(row(fresh, "updates").chip).toBeUndefined();
    expect(titles(fresh)).toEqual([]);
    const old = { ...fine(), updates: { lastInstalledAt: now - 3 * DAY, restartPending: true, restartSince: now - 3 * DAY } };
    expect(row(old, "updates")).toMatchObject({ state: "look", chip: "Restart waiting" });
    expect(titles(old)).toEqual(["Restart to finish a Windows update"]);
    expect(safetyFindings(old, now)[0].body).toMatch(/Update and restart/);
  });

  it("flags no update in 45 days or more", () => {
    expect(titles({ ...fine(), updates: { lastInstalledAt: now - 44 * DAY } })).toEqual([]);
    const s = { ...fine(), updates: { lastInstalledAt: now - 52 * DAY, restartPending: false } };
    expect(row(s, "updates")).toMatchObject({ state: "look", chip: "52 days", line: "Last update 52 days ago" });
    expect(titles(s)).toEqual(["No Windows update in 52 days"]);
  });

  it("flags Defender's virus definitions over a week old", () => {
    expect(titles({ ...fine(), defender: { realTime: true, signatureAgeDays: 7, mode: "Normal" } })).toEqual([]);
    const s = { ...fine(), defender: { realTime: true, signatureAgeDays: 9, mode: "Normal" } };
    expect(row(s, "antivirus")).toMatchObject({ state: "look", chip: "9 days old", line: "Microsoft Defender, on, updated 9 days ago" });
    expect(titles(s)).toEqual(["Virus definitions are 9 days old"]);
  });

  it("says plainly when no backup was found, without calling it a problem", () => {
    const s = { ...fine(), backup: { oneDrive: [] } };
    expect(row(s, "backup")).toMatchObject({ state: "none", line: "No File History or OneDrive folder backup" });
    expect(row(s, "backup").chip).toBeUndefined();
    expect(titles(s)).toEqual([]);
  });

  it("puts the problems in the health score under Drivers and updates", () => {
    const f: SystemFacts = { ...structuredClone(fixtures.atlas.facts), security: { ...fine(), firewall: { domain: true, private: false, public: true } } };
    const inv = structuredClone(fixtures.atlas.inv);
    const fs = findings({ inv, snap: null, facts: f, now });
    expect(fs.find((x) => x.id === "firewall-off")).toMatchObject({ category: "Drivers and updates", weight: 25 });
    const pc = buildPC(inv, null, f);
    expect(pc.breakdown?.find((b) => b.label === "Drivers and updates")?.sev).toBe("bad");
    expect(pc.security?.firewall?.private).toBe(false);
    // An older helper sends no safety readings: nothing changes.
    const { security: _s, ...old } = f;
    expect(findings({ inv, snap: null, facts: old, now }).some((x) => /firewall|virus|update in/i.test(x.title))).toBe(false);
  });

  it("calls a laptop a laptop in Things to look at", () => {
    const f: SystemFacts = { ...structuredClone(fixtures.pebble.facts), security: { ...fine(), firewall: { domain: true, private: false, public: true } } };
    const body = findings({ inv: structuredClone(fixtures.pebble.inv), snap: null, facts: f, now }).find((x) => x.id === "firewall-off")!.body;
    expect(body).toMatch(/this laptop/);
    expect(body).not.toMatch(/\bPC\b/);
  });
});

describe("the demo's safety readings", () => {
  // The demo moves its readings to "now", and "yesterday" is by the calendar day, so a run just after midnight read the
  // day-and-a-bit-old update as "2 days ago". Pin the clock to midday, like the rest of this file.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(now); });
  afterEach(() => { vi.useRealTimers(); });
  it("read as a few minutes old: Atlas waits on a restart since yesterday, Pebble's virus definitions are 9 days old", async () => {
    const shifted = freshSecurity(fixtures.atlas.facts, now).security!;
    expect(now - shifted.readAt).toBe(5 * 60_000);
    const demo = new DemoClient();
    const pcs = await demo.machines();
    const atlas = pcs.find((p) => p.id === "demo-atlas")!;
    const pebble = pcs.find((p) => p.id === "demo-pebble")!;
    // A restart waiting a day isn't a problem yet: the line says so, with no chip and nothing added to Home.
    expect(safetyRows(atlas.security).filter((r) => r.state === "look")).toEqual([]);
    expect(safetyRows(atlas.security)[0].line).toBe("Last update yesterday, restart to finish it, 3 updates waiting");
    expect(atlas.issues?.some((i) => /restart/i.test(i.title))).toBe(false);
    expect(safetyRows(pebble.security).filter((r) => r.state === "look").map((r) => r.chip)).toEqual(["9 days old"]);
    expect(safetyRows(pebble.security).find((r) => r.id === "backup")!.line).toBe("File History copied 2 days ago, and a system image");
  });
});

describe("updates, said once", () => {
  const waiting = [{ id: "x", kb: "5050575", title: "2026-12 Cumulative Update", kind: "security" as const, restart: true }, { id: "y", title: "Realtek - MEDIA", kind: "driver" as const, restart: false }];
  const list = (o: object = {}) => ({ checkedAt: now, waiting, hidden: [], recent: [], ...o });
  const updates = (u: object) => row({ ...fine(), updates: { lastInstalledAt: now - 4 * DAY, restartPending: false, ...u } }, "updates");

  it("says updates are paused, as the Windows Update list does, not that they keep coming", () => {
    const l = list({ pausedUntil: now + 12 * DAY }), r = updates({ list: l });
    expect(r).toMatchObject({ state: "look", chip: "Paused", line: "Paused until Dec 9, 2 updates waiting", why: "Windows installs nothing until then, security fixes included." });
    expect(updatesHead(l, now)).toEqual({ text: "Paused until Dec 9: 2 updates waiting, 1 needs a restart", tone: "look" });
    // A pause that ended is no pause.
    expect(updates({ list: list({ pausedUntil: now - DAY }) }).state).toBe("ok");
    // Long without an update and paused: the row knows why.
    expect(updates({ lastInstalledAt: now - 50 * DAY, list: l })).toMatchObject({ chip: "50 days", line: "Last update 50 days ago, paused until Dec 9, 2 updates waiting" });
  });

  it("doesn't count a driver older than the one in use as waiting, as the list under the row doesn't", () => {
    const old = { id: "z", title: "NVIDIA - Display - 32.0.15.6094", kind: "driver" as const, restart: false, driver: { provider: "NVIDIA", now: { version: "32.0.15.6636", provider: "NVIDIA" } } };
    const l = list({ waiting: [old] });
    expect(updatesHead(l, now).text).toBe("Up to date");
    expect(updates({ lastInstalledAt: now - 4 * DAY, list: l }).line).toBe("Last update 4 days ago");
    expect(updates({ lastInstalledAt: now - 4 * DAY, list: list({ waiting: [old, ...waiting] }) }).line).toBe("Last update 4 days ago, 2 updates waiting");
  });

  it("calls Windows up to date only when nothing waits, and names a waiting security update", () => {
    const both = updates({ restartPending: true, restartSince: now - DAY, list: list() });
    expect(both.line).toBe("Last update 4 days ago, restart to finish it, 2 updates waiting");
    expect(both.why).toBe("One restart finishes an update. Restart when it suits you. A security update is waiting. Windows installs it by itself, or you can start it now in Windows Update.");
    expect(updates({ list: list({ waiting: [waiting[1]] }) })).toMatchObject({ state: "ok", line: "Last update 4 days ago, 1 update waiting", why: "The update waiting isn't a security one." });
    expect(updates({ restartPending: true, restartSince: now - DAY, list: list({ waiting: [] }) }).why).toMatch(/^Windows is up to date apart from one restart/);
  });
});

const virus = (s: SecurityFacts, v: CheckupState) => safetyView(s, undefined, v, { now }).tiles.find((t) => t.topic === "antivirus")!.value;

describe("Defender's last scan", () => {
  it("is the later of its quick and full scans, on both halves of the tab", () => {
    const times = { quickScanAt: now - 9 * DAY, fullScanAt: now - 2 * DAY };
    expect(row({ ...fine(), defender: { ...fine().defender, ...times } }, "antivirus").why).toBe("Defender checks files as you open them, and last scanned the PC 2 days ago.");
    const facts = { ...fine(), defender: { ...fine().defender, ...times } };
    expect(virus(facts, checkupView({ defender: { realTime: true, mode: "Normal", ...times } }, now))).toBe("On, scanned 2 days ago");
    // The website has no check-up, and says the same from the PC's facts.
    expect(virus(facts, "off")).toBe("On, scanned 2 days ago");
  });

  it("reads the same in both places on the demo PCs it can check", async () => {
    const demo = new DemoClient();
    for (const pc of (await demo.machines()).filter((p) => p.id === "demo-atlas" || p.id === "demo-comet")) {
      const why = safetyRows(pc.security, Date.now(), pc.kind).find((r) => r.id === "antivirus")!;
      const v = await demo.securityCheckup(pc.id);
      const said = safetyView(pc.security, pc.drives, v).tiles.find((t) => t.topic === "antivirus")!.value.replace(/^On, scanned /, "");
      if (why.state === "ok") expect(why.why).toContain(`last scanned the ${pc.kind === "laptop" ? "laptop" : "PC"} ${said}.`);
    }
  });
});

describe("the Safety tab's list of what to do", () => {
  const nothing: CheckupState = checkupView({ defender: { realTime: true, mode: "Normal", quickScanAt: now - DAY }, threats: [], autoruns: [], hosts: "", extensions: [], privacy: [] }, now);
  const recovery = { restorePoints: { count: 3, newestAt: now - DAY, drives: [{ drive: "C:", on: true }] }, encryption: [] };
  const backup = { fileHistoryAt: now - DAY, oneDrive: [], fileHistory: { state: "on" as const, target: "E:\\" } };
  const safe = (over: Partial<SecurityFacts> = {}): SecurityFacts => ({ ...fine(), backup, recovery, ...over });
  const view = (s: SecurityFacts | undefined, v: CheckupState = nothing, more = {}) => safetyView(s, undefined, v, { now, ...more });

  it("counts what's on the list and nothing else, with one row and one marked tile for each", () => {
    const v = view(safe({ backup: { oneDrive: [] }, updates: { lastInstalledAt: now - DAY, restartPending: true, restartSince: now - DAY }, firewall: { domain: true, private: true, public: false } }));
    expect(v.title).toBe("3 things to do");
    // The firewall is a problem now, so it leads.
    expect(v.todos.map((t) => [t.topic, t.title])).toEqual([["firewall", "The firewall is off on public networks"], ["updates", "Restart to finish an update"], ["backup", "Your files aren't backed up"]]);
    expect(v.tiles.filter((t) => t.look).map((t) => t.topic)).toEqual(["updates", "firewall", "backup"]);
  });

  it("only says nothing needs doing once everything was read", () => {
    expect(view(safe()).title).toBe("Nothing needs doing");
    expect(view(safe(), "reading").title).toBe("Nothing needs doing so far");
    expect(view(safe(), "failed").title).toBe("Nothing needs doing in what Rig could read");
    expect(view(safe({ firewall: undefined })).title).toBe("Nothing needs doing in what Rig could read");
    expect(view(undefined, "reading").title).toBe("Not read yet");
    expect(view(safe({ backup: { oneDrive: ["Documents", "Desktop", "Pictures"] } })).title).toBe("Nothing needs doing, but only some of your files are backed up");
  });

  it("asks for a backup until the person says another app keeps one, and says when File History stopped", () => {
    const none = safe({ backup: { oneDrive: [] } });
    expect(view(none).todos.map((t) => t.action)).toEqual(["Set up a backup"]);
    expect(view(none, nothing, { backedUpElsewhere: true })).toMatchObject({ title: "Nothing needs doing", todos: [] });
    const stale = view(safe({ backup: { ...backup, fileHistoryAt: now - 40 * DAY } }));
    expect(stale.todos).toMatchObject([{ topic: "backup", title: "Your backup is out of date", line: "File History last copied 40 days ago. Plug in its drive so it catches up." }]);
  });

  it("leaves out what the website can't read, rather than calling it not read", () => {
    const v = view(safe(), "off");
    expect(v.tiles.map((t) => t.topic)).toEqual(["updates", "antivirus", "firewall", "backup", "restore", "encryption"]);
    expect(v.title).toBe("Nothing needs doing");
  });
});
