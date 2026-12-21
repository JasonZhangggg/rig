// Backups and recovery: the Safety tab's verdict and grid from the safety facts, the drives File History could use, and
// the three ops' rules (File History, Windows Backup, the restart into recovery options).
import { describe, expect, it } from "vitest";
import { backupDrives, backupView, checkStep, fileHistoryLine, nativeRows, stepsTitle, type DriveMap, type SecurityFacts, type Step } from "../src";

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
