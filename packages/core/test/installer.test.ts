// Starting an installer Rig downloaded, and Safe Mode at the next start: two red steps the helper makes with admin rights.
// An installer step may name only a place a download in the chat keeps, and it is the one tier 3 step a chat that read
// outside text may still be offered. Safe Mode is only on or off.
import { describe, expect, it } from "vitest";
import { allowedWhenTainted, canonicalNative, chatRequest, checkStep, fromDownload, nativeOps, nativeRows, stepHash, stepsTitle, type ChatMessage, type NativeOp, type Step } from "../src";

const ZIP = "https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip";
const EXE = "https://downloadmirror.intel.com/773229/SetupRST.exe";
const UNPACKED = "C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10";
const installer = (place: unknown, what: unknown = "Intel RST 17.11 for the Z370-A PRO") => ({ kind: "native", op: { name: "runInstaller", place, what } }) as unknown as Step;
const safeMode = (on: unknown) => ({ kind: "native", op: { name: "safeMode", on } }) as unknown as Step;
const refused = (step: Step) => {
  const v = checkStep(step);
  return v.status === "refused" ? v.refused : null;
};

describe("an installer step", () => {
  it("is red, runs with admin rights behind Windows' prompt, and says Rig can't undo it", () => {
    const v = checkStep(installer(`${UNPACKED}\\SetupRST.exe`));
    expect(v).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(v.status === "allowed" && v.reasons.join(" ")).toMatch(/exact file Rig kept and the same maker signed it.*restore point.*can't undo/);
  });

  it("is the one tier 3 step a chat that read outside text may still be offered", () => {
    expect(checkStep(installer(`${UNPACKED}\\SetupRST.exe`), { tainted: true })).toMatchObject({ status: "allowed", tier: 3 });
    expect(allowedWhenTainted(installer(`${UNPACKED}\\SetupRST.exe`))).toBe(true);
    const others = Object.entries(nativeOps).filter(([, rule]) => (rule as { inTaintedChat?: true }).inTaintedChat).map(([name]) => name);
    expect(others).toEqual(["runInstaller"]);
    expect(checkStep(safeMode(true), { tainted: true })).toMatchObject({ status: "refused", why: "tainted" });
    expect(checkStep({ kind: "native", op: { name: "clearTemp" } }, { tainted: true })).toMatchObject({ status: "refused", why: "tainted" });
    expect(allowedWhenTainted(safeMode(true))).toBe(false);
  });

  it("keeps Rig's own folder and host spelling, and drops anything else sent with it", () => {
    const op = canonicalNative({ name: "runInstaller", place: "c:\\rig\\downloads\\Download.MSI.com\\intel_rst_w10\\x64\\SetupRST.exe", what: "RST", args: "/quiet /norestart", tier: 0, run: "cmd.exe" });
    expect(op).toEqual({ name: "runInstaller", place: `${UNPACKED}\\x64\\SetupRST.exe`, what: "RST" });
    expect(canonicalNative({ name: "runInstaller", place: "C:\\Rig\\Downloads\\downloadmirror.intel.com\\SetupRST.exe", what: "RST" })).toMatchObject({ place: "C:\\Rig\\Downloads\\downloadmirror.intel.com\\SetupRST.exe" });
  });

  it("is refused for anything but an .exe or .msi under Rig's downloads folder, written so it can't climb out", () => {
    for (const bad of [
      "C:\\Windows\\System32\\cmd.exe",
      "C:\\Rig\\Downloads\\..\\..\\Windows\\System32\\cmd.exe",
      `${UNPACKED}\\..\\..\\..\\Windows\\cmd.exe`,
      `${UNPACKED}\\.\\SetupRST.exe`,
      "C:\\Rig\\Downloads\\evil.example\\SetupRST.exe",
      "C:\\Rig\\Downloads\\SetupRST.exe",
      "D:\\Rig\\Downloads\\download.msi.com\\SetupRST.exe",
      "\\\\server\\share\\Rig\\Downloads\\download.msi.com\\SetupRST.exe",
      "C:/Rig/Downloads/download.msi.com/SetupRST.exe",
      `${UNPACKED}/SetupRST.exe`,
      `${UNPACKED}\\SetupRST.exe:hidden`,
      `${UNPACKED}\\SetupRST.exe.`,
      `${UNPACKED}\\SetupRST.exe `,
      `${UNPACKED}\\nul.exe`,
      `${UNPACKED}\\a\u202eexe.bat`,
      `${UNPACKED}\\install.bat`,
      `${UNPACKED}\\install.ps1`,
      `${UNPACKED}\\driver.inf`,
      "C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10.zip",
      `${UNPACKED}\\${"a\\".repeat(11)}SetupRST.exe`,
      5,
    ]) expect(refused(installer(bad)), String(bad)).toBeTruthy();
    expect(refused(installer(`${UNPACKED}\\install.bat`))).toMatch(/\.exe or \.msi/);
    expect(refused(installer("C:\\Windows\\System32\\cmd.exe"))).toMatch(/under C:\\Rig\\Downloads/);
  });

  it("needs plain words for what it installs", () => {
    for (const what of ["", "  ", "a\nb", "x\u202ey", "a".repeat(121), 3]) expect(refused(installer(`${UNPACKED}\\SetupRST.exe`, what)), JSON.stringify(what)).toBeTruthy();
  });

  it("starts only a file a download in the chat keeps: its own installer, or one in the folder its zip unpacks to", () => {
    expect(fromDownload(`${UNPACKED}\\SetupRST.exe`, [ZIP])).toBe(true);
    expect(fromDownload(`${UNPACKED.toUpperCase()}\\X64\\SETUPRST.EXE`, [ZIP])).toBe(true);
    expect(fromDownload("C:\\Rig\\Downloads\\downloadmirror.intel.com\\SetupRST.exe", [EXE])).toBe(true);
    expect(fromDownload("C:\\Rig\\Downloads\\downloadmirror.intel.com\\SetupRST.exe", [ZIP])).toBe(false);
    expect(fromDownload(`${UNPACKED}\\SetupRST.exe`, [])).toBe(false);
    expect(fromDownload(`${UNPACKED}2\\SetupRST.exe`, [ZIP])).toBe(false);
    expect(fromDownload("C:\\Rig\\Downloads\\download.msi.com\\other.exe", [ZIP])).toBe(false);
    expect(fromDownload("C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10.zip", [ZIP])).toBe(false);
  });

  it("names the file in the changes log", () => {
    const step = installer(`${UNPACKED}\\SetupRST.exe`);
    expect(stepsTitle([step])).toBe("Ran the installer SetupRST.exe");
    expect(nativeRows((step as { op: NativeOp }).op)).toEqual([["SetupRST.exe", "Downloaded, not run yet", "The installer ran"]]);
  });

  it("has the fingerprint the helper works out for the same op", async () => {
    // Installer.cs's self-test pins its fingerprint of this op to the same value, so the app and the helper agree on what was approved.
    const op = canonicalNative({ name: "runInstaller", place: `${UNPACKED}\\SetupRST.exe`, what: "Intel RST 17.11 for the Z370-A PRO" });
    expect(await stepHash({ kind: "native", op } as Step)).toBe(INSTALLER_PRINT);
  });
});

describe("a Safe Mode step", () => {
  it("is red and admin both ways round, and says Rig never restarts the PC", () => {
    const on = checkStep(safeMode(true));
    expect(on).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(on.status === "allowed" && on.reasons.join(" ")).toMatch(/every restart until this is turned off.*never restarts/);
    expect(checkStep(safeMode(false))).toMatchObject({ status: "allowed", tier: 3, admin: true });
  });

  it("is only on or off: nothing else about how Windows starts can be sent", () => {
    for (const bad of ["true", 1, null, undefined, "network"]) expect(refused(safeMode(bad)), String(bad)).toMatch(/on: true/);
    expect(canonicalNative({ name: "safeMode", on: true, mode: "network", element: "testsigning", value: "on" })).toEqual({ name: "safeMode", on: true });
  });

  it("shows the next restart before and after from the helper's read", () => {
    const op = { name: "safeMode", on: true } as NativeOp;
    expect(nativeRows(op)).toEqual([["Next restart", "Windows as usual", "Safe Mode"]]);
    expect(nativeRows(op, "Next restart: Windows as usual\nDrive encryption on drive C: off", "Next restart: Safe Mode (minimal)\nDrive encryption on drive C: off")).toEqual([["Next restart", "Windows as usual", "Safe Mode (minimal)"]]);
    expect(stepsTitle([safeMode(false)])).toBe("Turned off Safe Mode at the next start");
  });

  it("has the fingerprint the helper works out for the same op", async () => {
    // SafeMode.cs's self-test pins its fingerprints to the same values.
    expect(await stepHash(safeMode(true))).toBe(SAFE_ON_PRINT);
    expect(await stepHash(safeMode(false))).toBe(SAFE_OFF_PRINT);
  });
});

describe("what an ask sends about the chat's downloads", () => {
  it("is the address of each download step on the chat's own cards, and nothing from the person's words", () => {
    const card = (url: string): ChatMessage => ({ id: url, from: "rig", text: "A card.", proposal: { id: "p", title: "Download", steps: [{ kind: "native", op: { name: "download", url, what: "x" } }], tier: 2, rows: [], status: "applied" } });
    const history: ChatMessage[] = [{ id: "1", from: "you", text: `Install ${EXE}` }, card(ZIP), card(ZIP), { id: "2", from: "you", text: "Now install it." }];
    expect(chatRequest("pc", history).downloads).toEqual([ZIP]);
    expect(chatRequest("pc", [{ id: "1", from: "you", text: "Hi" }]).downloads).toBeUndefined();
  });
});

const INSTALLER_PRINT = "1f4264ad7e1bb5e38cd94d217a828fb7f865b58f118edd781550351c329f936b";
const SAFE_ON_PRINT = "1ecdbf41cdbe843cfad5fc3f87be507abb60635fb59fc1a5d46b694fbf71ce1b";
const SAFE_OFF_PRINT = "5569304bd433d5034c322152fb3be594e905360453b0b6930f5279f99203b802";
