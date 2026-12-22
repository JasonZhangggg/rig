// Backups and recovery: the Safety tab's verdict and grid from the safety facts, the drives File History could use, and
// the three ops' rules (File History, Windows Backup, the restart into recovery options).
import { describe, expect, it } from "vitest";
import { agoText, backupDrives, backupView, checkStep, fileHistoryLine, nativeRows, recoveryRows, safetyRows, stepsTitle, type DriveMap, type SecurityFacts, type Step } from "../src";

const now = new Date(2026, 11, 21, 12).getTime();
const day = 864e5;
const sec = (backup: SecurityFacts["backup"], newestAt?: number): SecurityFacts => ({ readAt: now, backup, ...(newestAt ? { recovery: { restorePoints: { newestAt, count: 1 } } } : {}) });

describe("is anything backing this PC up", () => {
  it("says plainly when nothing is, and that a restore point can't bring back a failed drive", () => {
    const v = backupView(sec({ oneDrive: [], fileHistory: { state: "none" }, images: [] }, now - 3 * day), now);
    expect(v.verdict).toBe("not");
    expect(v.head).toBe("Your files are not backed up");
    expect(v.line).toBe("If this drive failed, your files would be gone. Rig didn't see File History, OneDrive or a system image.");
    expect(v.rows.map((r) => [r.what, r.state, r.by])).toEqual([
      ["Documents", "no", "Nothing"], ["Desktop", "no", "Nothing"], ["Pictures", "no", "Nothing"],
      ["Music, Videos and other folders in your user folder", "no", "Nothing"],
      ["Windows, apps and settings", "part", "Restore point, 3 days ago. It can't bring back a failed drive."],
    ]);
  });

  it("names what OneDrive keeps and what still has no copy", () => {
    const v = backupView(sec({ oneDrive: ["Desktop", "Documents", "Pictures"] }), now);
    expect(v.verdict).toBe("partly");
    expect(v.head).toBe("Some of your files are backed up");
    expect(v.line).toBe("Your other folders and Windows itself have no copy anywhere else.");
    expect(v.rows[0]).toEqual({ what: "Documents", state: "yes", by: "OneDrive" });
  });

  it("counts File History and a system image as the whole PC backed up, and says when File History fell behind", () => {
    const fresh = backupView(sec({ fileHistoryAt: now - day, fileHistory: { state: "on", target: "E:\\", targetName: "Backup Plus" }, images: [{ drive: "E:", at: now - 40 * day }] }), now);
    expect(fresh.verdict).toBe("backedUp");
    expect(fresh.rows.map((r) => r.by)).toEqual(["File History to E:, yesterday", "File History to E:, yesterday", "File History to E:, yesterday", "File History to E:, yesterday", `System image on E:, ${new Date(now - 40 * day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`]);
    const stale = backupView(sec({ fileHistoryAt: now - 20 * day, fileHistory: { state: "on", target: "E:\\" }, images: [{ drive: "E:", at: now - 40 * day }] }), now);
    expect(stale.rows[0].state).toBe("part");
    expect(stale.verdict).toBe("partly");
  });

  it("says it couldn't tell rather than guess", () => {
    expect(backupView(undefined, now)).toMatchObject({ verdict: "unknown", head: "Rig couldn't tell if your files are backed up" });
    expect(backupView(sec({ fileHistory: { state: "policy" }, oneDrive: [] }), now).line).toContain("Your organization turned File History off on this PC.");
  });

  it("offers the drives that aren't the one Windows is on, roomiest first", () => {
    const d = (o: Partial<DriveMap>): DriveMap => ({ model: "x", media: "ssd", sizeGb: 100, volumes: [], system: false, fills: [], health: { sev: "ok", text: "" }, unknown: [], ...o });
    expect(backupDrives([d({ system: true, volumes: ["C: Windows"] }), d({ volumes: ["D: Games"], freeGb: 1914, sizeGb: 3726 }), d({ volumes: ["E:"], model: "Backup Plus", freeGb: 3000, external: true })])).toEqual([
      { letter: "E", label: "Backup Plus", freeGb: 3000, sizeGb: 100, external: true },
      { letter: "D", label: "Games", freeGb: 1914, sizeGb: 3726, external: false },
    ]);
  });
});

describe("what would be lost, exactly", () => {
  const drives = [{ model: "x", media: "ssd", sizeGb: 465, volumes: ["C:"], system: true, fills: [{ kind: "files", label: "Your files", gb: 120 }], health: { sev: "ok", text: "" }, unknown: [], usedGb: 300 }] as DriveMap[];
  /** The card, the row above it and the "If a drive died" row, which have to say the same. */
  const said = (b: SecurityFacts["backup"]) => {
    const s = sec(b), v = backupView(s, now);
    const row = safetyRows(s, now).find((r) => r.id === "backup")!, dead = recoveryRows(s, drives, now).find((r) => r.id === "drive")!;
    return { v, row, dead, states: [v.verdict, row.state, dead.state], yours: v.rows.slice(0, 4).map((r) => r.state) };
  };
  const E = "E:\\", old = now - 200 * day, oldDay = agoText(old, now);

  it("File History off: an old copy isn't a backup", () => {
    const x = said({ oneDrive: [], fileHistoryAt: old, fileHistory: { state: "off" }, images: [] });
    expect(x.states).toEqual(["not", "none", "none"]);
    expect(x.yours).toEqual(["no", "no", "no", "no"]);
    expect(x.v.line).toBe(`File History is off, last copy ${oldDay}. Anything you changed or added since would be gone if this drive failed.`);
    expect(x.row.line).toBe(`File History is off, last copy ${oldDay}`);
    expect(x.row.why).toMatch(/^Anything you changed or added since would be gone/);
    // Off yesterday is off too, however fresh its last copy.
    expect(said({ oneDrive: [], fileHistoryAt: now - day, fileHistory: { state: "off" } }).states).toEqual(["not", "none", "none"]);
  });

  it("File History behind: says since when, and doesn't promise your files are safe", () => {
    const x = said({ oneDrive: [], fileHistoryAt: now - 20 * day, fileHistory: { state: "on", target: E }, images: [] });
    expect(x.states).toEqual(["partly", "part", "part"]);
    expect(x.v.head).toBe("Your backup is out of date");
    expect(x.v.line).toBe("File History last copied 20 days ago: plug in its drive so it catches up. Anything you changed or added since would be gone if this drive failed.");
    expect(x.row).toMatchObject({ line: "File History last copied 20 days ago", why: x.v.line });
    expect(x.dead.why).toContain(x.v.line);
    // OneDrive still keeps its folder whole while File History is behind.
    const both = said({ oneDrive: ["Documents"], fileHistoryAt: now - 20 * day, fileHistory: { state: "on", target: E } });
    expect(both.v.rows.slice(0, 4).map((r) => [r.state, r.by])).toEqual([["yes", "OneDrive"], ["part", "File History to E:, 20 days ago"], ["part", "File History to E:, 20 days ago"], ["part", "File History to E:, 20 days ago"]]);
    expect(both.v.line).toMatch(/would be gone if this drive failed, except what OneDrive keeps\.$/);
  });

  it("one folder on OneDrive: names everything that has no copy, in all three places", () => {
    const x = said({ oneDrive: ["Documents"], fileHistory: { state: "none" }, images: [] });
    expect(x.states).toEqual(["partly", "part", "part"]);
    expect(x.yours).toEqual(["yes", "no", "no", "no"]);
    expect(x.row).toMatchObject({ line: "OneDrive keeps Documents", why: "Desktop, Pictures, your other folders and Windows itself have no copy anywhere else." });
    expect(x.dead.why).toBe("Windows, apps and games can be put back. OneDrive keeps Documents. Desktop, Pictures, your other folders and Windows itself have no copy anywhere else.");
  });

  it("all three folders on OneDrive still leaves the rest", () => {
    const x = said({ oneDrive: ["Desktop", "Documents", "Pictures"], fileHistory: { state: "none" }, images: [] });
    expect(x.states).toEqual(["partly", "part", "part"]);
    expect(x.v.line).toBe("Your other folders and Windows itself have no copy anywhere else.");
  });

  it("File History just turned on isn't called a backup until Rig sees a copy", () => {
    const x = said({ oneDrive: [], fileHistory: { state: "on", target: E }, images: [] });
    expect(x.states).toEqual(["partly", "part", "part"]);
    expect(x.v.head).toBe("File History is on, with no copy seen yet");
    expect(x.v.line).toMatch(/don't count on it until it has/);
  });

  it("a system image alone holds your files as they were, no newer", () => {
    const x = said({ oneDrive: [], fileHistory: { state: "none" }, images: [{ drive: "E:", at: now - 40 * day }] });
    expect(x.states).toEqual(["partly", "part", "part"]);
    expect(x.v.head).toBe("Only a system image has your files");
    expect(x.v.line).toBe(`The system image is from ${agoText(now - 40 * day, now)}. Anything you changed or added since would be gone if this drive failed.`);
  });

  it("OneDrive not read: says it can't tell, not that your files are unprotected", () => {
    const x = said({ fileHistory: { state: "none" }, images: [] });
    expect(x.states).toEqual(["unknown", "unknown", "unknown"]);
    expect(x.v.line).toBe("It couldn't read which folders OneDrive keeps, and saw no File History or system image.");
  });

  it("File History copying is the one that says a failed drive doesn't take your files", () => {
    const x = said({ oneDrive: [], fileHistoryAt: now - day, fileHistory: { state: "on", target: E }, images: [] });
    expect(x.states).toEqual(["backedUp", "ok", "ok"]);
    expect(x.row.why).toBe(x.v.line);
    expect(x.dead.why).toBe("Windows, apps and games can be put back. File History copied your files yesterday, so you'd lose only what changed since.");
  });
});

describe("the backup and recovery ops", () => {
  const step = (op: Record<string, unknown>): Step => ({ kind: "native", op } as Step);

  it("turns on File History to a drive letter only, as the person, with an undo", () => {
    expect(checkStep(step({ name: "fileHistory", drive: "d:" }))).toMatchObject({ status: "allowed", tier: 1, admin: false });
    expect(checkStep(step({ name: "fileHistory", drive: "\\\\server\\share" })).status).toBe("refused");
    expect(stepsTitle([step({ name: "fileHistory", drive: "D" })])).toBe("Turned on File History to D:");
    expect(nativeRows({ name: "fileHistory", drive: "D" }, "File History: never set up", "File History: on, to D:\\ (Games)")).toEqual([["File History", "Never set up", "On, to D:"]]);
    expect(fileHistoryLine("File History: turned off by your organization")).toEqual({ state: "policy" });
  });

  it("restarts into recovery options only as a red, admin step that takes nothing but its name", () => {
    const v = checkStep(step({ name: "restartToRecovery", when: "now" }));
    expect(v).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(nativeRows({ name: "restartToRecovery" })).toEqual([["Next restart", "Starts Windows", "Opens recovery options"]]);
    expect(checkStep(step({ name: "openWindowsBackup" }))).toMatchObject({ status: "allowed", tier: 1 });
  });

  it("still refuses shutdown /o as a command: the native op is the one door", () => {
    const v = checkStep({ kind: "command", cmd: { does: "Restart into recovery", read: "Get-Date", run: "shutdown /r /o /t 60", undo: "shutdown /a", touches: [{ kind: "other", name: "restart" }] } });
    expect(v.status).toBe("refused");
  });
});

describe("the demo's File History", () => {
  it("hands the app a new safety object once File History is on, so a screen that keeps unchanged parts by identity draws it", async () => {
    const { DemoClient } = await import("../src/demo");
    const pace = DemoClient.pace;
    DemoClient.pace = 0;
    try {
      const demo = new DemoClient();
      const seen: SecurityFacts[] = [];
      const stop = demo.watch("demo-atlas", (pc) => { if (pc.security) seen.push(pc.security); });
      const was = seen[seen.length - 1];
      const preview = await demo.previewStep("demo-atlas", { kind: "native", op: { name: "fileHistory", drive: "D" } });
      if (preview.outcome !== "ready") throw new Error("not ready");
      await demo.applyStep("demo-atlas", preview.nonce, { title: "x", by: "you" });
      stop();
      const now = seen[seen.length - 1];
      expect(now).not.toBe(was);
      expect(was.backup?.fileHistory?.state).toBe("none");
      expect(now.backup?.fileHistory).toMatchObject({ state: "on", target: "D:\\", targetName: "Games" });
    } finally { DemoClient.pace = pace; }
  });
});
