import { describe, expect, it } from "vitest";
import { recoveryRows, type DriveMap, type RecoveryFacts, type SecurityFacts } from "../src";
import { DemoClient } from "../src/demo";

const DAY = 864e5;
const now = Date.UTC(2026, 11, 12, 12, 0);

const drive = (volume: string, files: number, extra: Partial<DriveMap> = {}): DriveMap => ({
  model: "Some SSD", media: "nvme", sizeGb: 1000, volumes: [volume], system: volume.startsWith("C:"), usedGb: files + 100, freeGb: 500,
  fills: [{ kind: "files", label: "Your files", gb: files }, { kind: "free", label: "Free", gb: 500 }], health: { sev: "ok", text: "Healthy" }, unknown: [], ...extra,
});

const recovery = (): RecoveryFacts => ({
  restorePoints: { count: 3, newestAt: Date.UTC(2026, 11, 9, 12, 0), drives: [{ drive: "C:", on: true }, { drive: "D:", on: false }] },
  encryption: [{ drive: "C:", state: "on", protectors: ["tpm", "recovery-key"], microsoftAccount: true }, { drive: "D:", state: "off", protectors: [] }],
});

const sec = (r: RecoveryFacts | undefined = recovery(), backup: SecurityFacts["backup"] = { oneDrive: ["Desktop", "Documents", "Pictures"] }): SecurityFacts => ({ readAt: now, backup, recovery: r });
const drives = [drive("C: Windows", 512), drive("D: Games", 64)];
const row = (s: SecurityFacts | undefined, id: string, d: DriveMap[] | undefined = drives) => recoveryRows(s, d, now).find((r) => r.id === id)!;

describe("backups and recovery", () => {
  it("says what it read when everything is set up", () => {
    expect(recoveryRows(sec(), drives, now).map((r) => [r.title, r.line, r.state, r.chip])).toEqual([
      ["Restore points", "Newest Dec 9. System Protection on for C:", "ok", undefined],
      ["Drive encryption", "On for C:. The recovery key is saved to your Microsoft account.", "ok", undefined],
      ["If a drive died", "512 GB of your files on C: and 64 GB on D:", "part", undefined],
    ]);
    expect(row(sec(), "restore").why).toBe("Windows keeps 3 restore points, so a bad driver or update can be rolled back.");
    expect(row(sec(), "encryption").why).toMatch(/D: isn't encrypted\.$/);
    expect(row(sec(), "drive").why).toBe("Windows, apps and games can be put back. OneDrive keeps Desktop, Documents and Pictures. Your other folders have no copy anywhere else.");
  });

  it("never says something is fine that wasn't read", () => {
    const rows = recoveryRows(undefined, undefined, now);
    expect(rows.map((r) => r.state)).toEqual(["unknown", "unknown", "unknown"]);
    expect(rows.map((r) => r.line)).toEqual(["Rig couldn't read restore points", "Rig couldn't read drive encryption", "Rig hasn't measured the drives yet"]);
    // An older helper reads backup but not recovery.
    expect(row({ readAt: now, backup: { oneDrive: [] } }, "restore").state).toBe("unknown");
  });

  it("says what to do when System Protection is off", () => {
    const off = sec({ ...recovery(), restorePoints: { count: 0, drives: [{ drive: "C:", on: false }] } });
    expect(row(off, "restore")).toMatchObject({ state: "look", chip: "Off", line: "System Protection is off for C:" });
    expect(row(off, "restore").steps).toBe("Open Start, search for Create a restore point, select drive C:, choose Configure, then Turn on system protection.");
    expect(row(off, "restore").ask).toMatch(/System Protection is off for C:/);
  });

  it("says when there are no restore points yet", () => {
    const none = sec({ ...recovery(), restorePoints: { count: 0, drives: [{ drive: "C:", on: true }] } });
    expect(row(none, "restore")).toMatchObject({ state: "look", chip: "None yet", line: "No restore points yet. System Protection on for C:" });
    expect(row(none, "restore").steps).toMatch(/choose Create/);
  });

  it("flags encryption with no recovery key, and never alarms over where a key is kept", () => {
    // The log is read in Windows' own language, so not seeing the key saved is not knowing, never a reason to look.
    for (const microsoftAccount of [false, undefined]) {
      const unseen = sec({ ...recovery(), encryption: [{ drive: "C:", state: "on", protectors: ["tpm", "recovery-key"], microsoftAccount }] });
      expect(row(unseen, "encryption")).toMatchObject({ state: "ok", line: "On for C:. Rig couldn't tell where the recovery key is kept." });
      expect(row(unseen, "encryption").chip ?? row(unseen, "encryption").steps).toBeUndefined();
    }
    const keyless = sec({ ...recovery(), encryption: [{ drive: "C:", state: "on", protectors: ["tpm"] }] });
    expect(row(keyless, "encryption")).toMatchObject({ state: "look", chip: "No recovery key", line: "On for C:, with no recovery key" });
  });

  it("says it couldn't tell when the key protectors weren't read, instead of saying there's no recovery key", () => {
    const unread = sec({ ...recovery(), encryption: [{ drive: "C:", state: "on" }] });
    expect(row(unread, "encryption")).toMatchObject({ state: "unknown", line: "On for C:. Rig couldn't tell whether it has a recovery key." });
    expect(row(unread, "encryption").chip ?? row(unread, "encryption").steps).toBeUndefined();
    // A drive whose protectors were read with no recovery key still needs a look beside one that wasn't read.
    const both = sec({ ...recovery(), encryption: [{ drive: "C:", state: "on" }, { drive: "D:", state: "on", protectors: ["tpm"] }] });
    expect(row(both, "encryption")).toMatchObject({ state: "look", chip: "No recovery key", line: "On for D:, with no recovery key" });
  });

  it("says when encryption is off or paused", () => {
    expect(row(sec({ ...recovery(), encryption: [{ drive: "C:", state: "off", protectors: [] }] }), "encryption")).toMatchObject({ state: "none", line: "Off" });
    expect(row(sec({ ...recovery(), encryption: [] }), "encryption")).toMatchObject({ state: "none", line: "Off" });
    expect(row(sec({ ...recovery(), encryption: [{ drive: "C:", state: "paused", protectors: ["tpm", "recovery-key"], microsoftAccount: true }] }), "encryption")).toMatchObject({ state: "look", chip: "Paused", line: "Paused for C:" });
  });

  it("says what a dead drive would cost with no backup, or with File History", () => {
    expect(row(sec(recovery(), { oneDrive: [] }), "drive")).toMatchObject({ state: "none", why: "Windows, apps and games can be put back. If this drive failed, your files would be gone. Rig didn't see File History, OneDrive or a system image." });
    expect(row(sec(recovery(), { fileHistoryAt: now - 2 * DAY, oneDrive: [] }), "drive").why).toMatch(/File History copied your files 2 days ago, so you'd lose only what changed since\./);
    // A copy from late last night is yesterday's, by the calendar, even under 24 hours ago.
    const lateLastNight = new Date(now).setHours(0, 0, 0, 0) - 30 * 60_000;
    expect(row(sec(recovery(), { fileHistoryAt: lateLastNight, oneDrive: [] }), "drive").why).toMatch(/File History copied your files yesterday/);
    // Before the folder scan, what's used on each drive.
    const unscanned = drives.map((d) => ({ ...d, fills: [] }));
    expect(row(sec(), "drive", unscanned).line).toBe("612 GB used on C: and 164 GB on D:");
    expect(row(sec(), "drive", [...drives, drive("E:", 900, { external: true, system: false })]).line).toBe("512 GB of your files on C: and 64 GB on D:");
  });

  it("calls a laptop a laptop", () => {
    const off = sec({ ...recovery(), restorePoints: { count: 0, drives: [{ drive: "C:", on: false }] } });
    expect(recoveryRows(off, drives, now, "laptop")[0].ask).toMatch(/my laptop/);
  });

  it("reads every demo PC, with Comet's System Protection off", async () => {
    const pcs = await new DemoClient().machines();
    const of = (id: string) => pcs.find((p) => p.id === id)!;
    const rows = (id: string) => recoveryRows(of(id).security, of(id).drives, Date.now(), of(id).kind);
    // Atlas backs nothing up, so a dead drive would take its files with it.
    expect(rows("demo-atlas").map((r) => r.state)).toEqual(["ok", "ok", "none"]);
    expect(rows("demo-atlas")[1].line).toBe("On for C:. The recovery key is saved to your Microsoft account.");
    expect(rows("demo-pebble").map((r) => r.state)).toEqual(["ok", "ok", "ok"]);
    expect(rows("demo-comet").map((r) => [r.state, r.chip])).toEqual([["look", "Off"], ["ok", undefined], ["part", undefined]]);
  });
});
