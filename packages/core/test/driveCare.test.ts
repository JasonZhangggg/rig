// Drive care: an error scan and an optimize for each drive, and TRIM turned back on, each through Rig's own change
// machinery with an honest tier, and the row's read of how Windows looks after the drive.

import { describe, expect, it } from "vitest";
import {
  canonicalNative, checkScript, checkStep, driveCareScript, driveLetters, nativeRows, optimizeAction, optimizedChip, optimizedLine, parseDriveCare,
  recipeCaution, recipeCommand, recipeSetting, scanNext, scanState, stepHash, stepsTitle, takesEffectWords, recipeOf, TRIM_ON, type Command, type Step,
} from "../src";

const care = (drive: unknown, action: unknown) => ({ kind: "native", op: { name: "driveCare", drive, action } }) as Step;

describe("a drive's scan and optimize", () => {
  it("keep only the drive's letter and which one, and refuse anything else in plain words", () => {
    expect(canonicalNative({ name: "driveCare", drive: "d:", action: "scan", script: "chkdsk D: /f" })).toEqual({ name: "driveCare", drive: "D", action: "scan" });
    for (const drive of ["", "CD", "1", "C:\\", "../C", null]) expect(canonicalNative({ name: "driveCare", drive, action: "scan" })).toBe("drive must be the drive's letter, like D.");
    for (const action of ["format", "repair", "spotfix", "", 1]) expect(canonicalNative({ name: "driveCare", drive: "C", action })).toBe("action must be scan, retrim or defrag.");
  });

  it("are honest about risk: a scan changes nothing, an optimize can't be undone but changes no file, and both ask Windows' permission", () => {
    const scan = checkStep(care("C", "scan"));
    expect(scan).toMatchObject({ status: "allowed", tier: 1, admin: true });
    expect(scan.status === "allowed" && scan.reasons.join(" ")).toMatch(/^Changes nothing: .*nothing to undo\.$/);
    for (const a of ["retrim", "defrag"]) {
      const v = checkStep(care("D", a));
      expect(v).toMatchObject({ status: "allowed", tier: 2, admin: true });
      expect(v.status === "allowed" && v.reasons.join(" ")).toMatch(/your files don't change, so there's nothing to undo/i);
    }
  });

  it("are titled for the changes log, and show the drive's state before and after", () => {
    expect(stepsTitle([care("D", "scan")])).toBe("Scanned D: for errors");
    expect(stepsTitle([care("C", "retrim")])).toBe("Optimized C: (retrim)");
    expect(nativeRows({ name: "driveCare", drive: "D", action: "scan" }, "D: Healthy", "D: Spot fix needed")).toEqual([["Health", "Healthy", "Spot fix needed"]]);
    // Before it runs, a scan's row says the health stays as it is: a scan only looks.
    expect(nativeRows({ name: "driveCare", drive: "D", action: "scan" }, "D: Healthy")).toEqual([["Health", "Healthy", "Unchanged"]]);
    expect(nativeRows({ name: "driveCare", drive: "D", action: "defrag" }, "D: 14% fragmented, Windows suggests optimizing")).toEqual([["Fragmented", "14%", "Less"]]);
  });

  it("name each value without the drive's letter, so a label's own colon never doubles it", () => {
    // The card writes "place:" and the title and its Drive line carry the letter: "Health of D:" read "Health of D::".
    for (const a of ["scan", "retrim", "defrag"] as const) {
      const [[place]] = nativeRows({ name: "driveCare", drive: "D", action: a }, "D: Healthy")!;
      expect(place).not.toMatch(/[A-Z]:$|:$/);
    }
  });

  it("approve exactly the drive and the action the card showed", async () => {
    expect(await stepHash(care("C", "scan"))).not.toBe(await stepHash(care("D", "scan")));
    expect(await stepHash(care("C", "scan"))).not.toBe(await stepHash(care("C", "retrim")));
  });

  it("optimize an SSD by retrim and a hard drive by defragmenting, and leave a drive Rig can't place to Windows", () => {
    expect(optimizeAction("nvme")).toBe("retrim");
    expect(optimizeAction("ssd")).toBe("retrim");
    expect(optimizeAction("hdd")).toBe("defrag");
    expect(optimizeAction("unknown")).toBeNull();
    expect(driveLetters({ volumes: ["C: Windows", "D:", "Other"] })).toEqual(["C", "D"]);
  });
});

describe("what a scan found", () => {
  it("reads Windows' own health words, and says plainly when there's nothing to do", () => {
    expect(scanState("C: Healthy")).toBe("healthy");
    expect(scanState("D: Full repair needed")).toBe("fullRepair");
    expect(scanState("D: Health not reported")).toBe("unknown");
    expect(scanNext("healthy", "C", true)).toEqual({ head: "No errors found on C:", text: "Windows checked it and found nothing to fix.", steps: [] });
  });

  it("gives a fix as steps for the person, with the restart the system drive needs, and never runs it", () => {
    const spot = scanNext("spotFix", "D", false);
    expect(spot.steps.at(-1)).toBe("Type chkdsk D: /spotfix and press Enter.");
    const full = scanNext("fullRepair", "C", true);
    expect(full.text).toMatch(/next restart/);
    expect(full.steps).toContain("Type chkdsk C: /f and press Enter.");
    expect(full.steps[0]).toMatch(/^Back up/);
    // Nothing in what the op runs could repair: the helper only scans and optimizes.
    expect(JSON.stringify(canonicalNative({ name: "driveCare", drive: "C", action: "scan" }))).not.toMatch(/chkdsk|spotfix|\/f/i);
  });
});

describe("TRIM turned back on", () => {
  const cmd = recipeCommand(TRIM_ON) as Command;

  it("is a recipe that sets the one value fsutil sets, shows it now, and saves it first for undo", () => {
    expect(cmd.touches).toEqual([{ kind: "registry", key: "HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem", value: "DisableDeleteNotification" }]);
    expect(cmd.run).toContain("-Name 'DisableDeleteNotification' -Type DWord -Value 0");
    expect(cmd.read).toBe("Get-ItemPropertyValue -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem' -Name 'DisableDeleteNotification'");
    expect(recipeSetting(TRIM_ON, "1")).toEqual({ name: "TRIM for SSDs", now: "Off", after: "On", turn: "on" });
    expect(checkStep(TRIM_ON)).toMatchObject({ status: "allowed", tier: 2, admin: true });
    expect(takesEffectWords(recipeOf("trim")!)).toBe("Takes effect after a restart.");
  });

  it("warns only when turning it off", () => {
    expect(recipeCaution(TRIM_ON)).toBeUndefined();
    expect(recipeCaution({ kind: "recipe", id: "trim", params: { state: "off" } })).toMatch(/^Without TRIM an SSD slows down/);
  });

  it("lets Ask read TRIM with fsutil, but never set it there", () => {
    expect(checkScript("fsutil behavior query DisableDeleteNotify", "read")).toMatchObject({ status: "allowed", tier: 0 });
    expect(checkScript("fsutil behavior set DisableDeleteNotify 0", "run")).toMatchObject({ status: "refused" });
  });
});

describe("the row's read", () => {
  it("is a plain read Rig allows as the person", () => {
    expect(checkScript(driveCareScript, "read")).toMatchObject({ status: "allowed", tier: 0, admin: false });
  });

  it("reads TRIM on when Windows has no value for it, the weekly optimize, and each drive's newest optimize", () => {
    // 639000576000000000 ticks is 2025-11-30 00:00, as the PC's own clock showed it.
    const read = parseDriveCare([
      "weekly=Ready",
      "opt=639000576000000000|The storage optimizer successfully completed retrim on Windows (C:)",
      "opt=638992227000000000|The storage optimizer successfully completed retrim on Windows (C:)",
      "opt=638996580000000000|The storage optimizer successfully completed defragmentation on Games (D:)",
      "end=1",
    ].join("\r\n"));
    expect(read).toEqual({ trim: "on", weekly: "on", last: { C: "2025-11-30 00:00", D: "2025-11-25 09:00" } });
    expect(parseDriveCare("trim=1\nweekly=Disabled\nend=1")).toEqual({ trim: "off", weekly: "off", last: {} });
    // A read that didn't finish says nothing about TRIM, rather than calling it on.
    expect(parseDriveCare("The read didn't finish in 20 seconds")).toEqual({ trim: null, weekly: null, last: {} });
  });

  it("says when each drive was last optimized in a few words", () => {
    const now = new Date(2026, 11, 20, 10, 0);
    expect(optimizedLine("2026-12-20 03:10", now)).toBe("Last optimized today.");
    expect(optimizedLine("2026-12-17 03:10", now)).toBe("Last optimized 3 days ago.");
    expect(optimizedLine("2026-11-02 03:10", now)).toBe("Last optimized on Nov 2.");
    expect(optimizedLine(undefined, now)).toBe("Windows' log doesn't say when it was last optimized.");
    // The row's chip: fine within a month, amber past it, grey when the log doesn't say.
    expect(optimizedChip("2026-12-17 03:10", now)).toEqual({ text: "Optimized 3 days ago", tone: "ok" });
    expect(optimizedChip("2026-12-20 03:10", now)).toEqual({ text: "Optimized today", tone: "ok" });
    expect(optimizedChip("2026-11-02 03:10", now)).toEqual({ text: "Optimized Nov 2", tone: "look" });
    expect(optimizedChip(undefined, now)).toEqual({ text: "Not in Windows' optimize log", tone: "quiet" });
  });
});
