// The board's BIOS tab card, from the helper's firmware read and the memory Windows reports.
import { describe, expect, it } from "vitest";
import { biosRows, firmwareStateOf, type FirmwareState } from "../src";

/** The helper's read_pc firmware answer on an MSI board: no maker tools, and Windows' own reads. */
const read = (o: Record<string, unknown> = {}) => JSON.stringify({
  maker: "not Dell, HP or Lenovo", makerTools: false, next: "Rig changes firmware settings only on Dell, HP and Lenovo PCs.",
  tpm: "off", secureBoot: "off", virtualization: "off", bootMode: "UEFI", memorySpeed: "2133", biosVersion: "7B48v2D", secureBootCerts: "not started",
  driveEncryption: "off", firmwareSetupFromWindows: "yes", ...o,
});

describe("the firmware read as the BIOS card's state", () => {
  it("reads each setting, and memory speed as a number", () => {
    expect(firmwareStateOf(read())).toEqual({ secureBoot: "off", tpm: "off", virtualization: "off", bootMode: "UEFI", memorySpeed: 2133, driveEncryption: "off", certs: "waiting" });
  });

  it("says what Windows couldn't read, and what an older helper didn't, as not known", () => {
    expect(firmwareStateOf(read({ secureBoot: "not supported", tpm: "not found", virtualization: "not known", bootMode: undefined, memorySpeed: "not known", secureBootCerts: "not known" })))
      .toEqual({ secureBoot: "legacy", tpm: "none", virtualization: "unknown", bootMode: "unknown", driveEncryption: "off" });
  });

  it("is null for anything that isn't the firmware read", () => {
    expect(firmwareStateOf("Rig couldn't read it.")).toBeNull();
    expect(firmwareStateOf(JSON.stringify({ tpm: "on" }))).toBeNull();
    expect(firmwareStateOf(null)).toBeNull();
  });
});

describe("the BIOS card's rows", () => {
  const msi = { memory: [{ gb: 8, mts: 2133, partNumber: "CMK16GX4M2B3200C16" }, { gb: 8, mts: 2133, partNumber: "CMK16GX4M2B3200C16" }] };
  const intel = "Intel Core i7-8700K";
  const off: FirmwareState = { secureBoot: "off", tpm: "off", virtualization: "off", bootMode: "UEFI", memorySpeed: 2133, driveEncryption: "off" };

  it("on an MSI board with everything off, says why each matters and offers Show me how for each", () => {
    const rows = biosRows(msi, off, intel);
    expect(rows.map((r) => [r.name, r.state, r.value, r.action ?? null])).toEqual([
      ["Memory speed (XMP)", "off", "Runs at 2133 MT/s, made for 3200", "Show me how"],
      ["Secure Boot", "off", "Off", "Show me how"],
      ["Security chip (TPM)", "off", "Off", "Show me how"],
      ["Virtualization", "off", "Off", "Show me how"],
      ["Boot mode", "on", "UEFI", null],
    ]);
    expect(rows.map((r) => r.why)).toEqual([
      "XMP runs memory at the speed it's made for. Off, it runs at a slower standard speed.",
      "Windows 11 needs it. It stops malware that loads before Windows.",
      "Windows 11 needs it. BitLocker and Windows Hello keep their keys in it. On this board it's Intel PTT.",
      "WSL, Android apps on Windows and emulators need it.",
      "Secure Boot and Windows 11 need UEFI mode.",
    ]);
    // The strip of tiles at the top of the card: one figure or word each, memory against its rated speed.
    expect(rows.map((r) => [r.tile!.label, r.tile!.value, r.tile!.unit ?? null])).toEqual([
      ["Memory (XMP)", "2133", "of 3200 MT/s"],
      ["Secure Boot", "Off", null],
      ["TPM", "Off", null],
      ["Virtualization", "Off", null],
      ["Boot mode", "UEFI", null],
    ]);
    expect(rows[0].ask).toBe("My memory runs at 2133 MT/s but is rated for 3200. How do I turn on XMP in my BIOS?");
    expect(rows[2].ask).toBe("The security chip (TPM) is off on my PC. How do I turn on Intel PTT in my BIOS?");
    // The manual is searched by MSI's own words for each, likeliest first.
    expect(rows[0].find[0]).toBe("X.M.P.");
    expect(rows[3].find[0]).toBe("Intel Virtualization Tech");
  });

  it("says where the 2023 Secure Boot certificates are, only while Secure Boot is on, and asks for nothing Windows does by itself", () => {
    const certs = (fw: Partial<FirmwareState>) => biosRows(undefined, { ...off, secureBoot: "on", ...fw }).find((r) => r.key === "certs");
    expect(certs({ certs: "updated" })).toMatchObject({ state: "on", value: "Renewed" });
    expect(certs({ certs: "going" })).toMatchObject({ value: "Windows is renewing them" });
    expect(certs({ certs: "waiting" })!.action).toBeUndefined();
    expect(certs({ certs: "error" })).toMatchObject({ state: "off", value: "Windows couldn't renew them", action: "Ask about it" });
    expect(certs({ secureBoot: "off", certs: "error" })).toBeUndefined();
    expect(certs({})).toBeUndefined();
  });

  it("uses AMD's words on an AMD board, and offers nothing for what's on", () => {
    const rows = biosRows({ memory: [{ gb: 16, mts: 6000, partNumber: "CMK32GX5M2B6000C30" }] }, { ...off, secureBoot: "on", tpm: "on", virtualization: "on" }, "AMD Ryzen 7 7800X3D");
    expect(rows.map((r) => [r.name, r.value, r.action ?? null])).toEqual([
      ["Memory speed (EXPO)", "Runs at 6000 MT/s, its rated speed", null],
      ["Secure Boot", "On", null],
      ["Security chip (TPM)", "On", null],
      ["Virtualization", "On", null],
      ["Boot mode", "UEFI", null],
    ]);
    expect(rows[2].why).toMatch(/AMD fTPM\.$/);
    expect(rows[3].find[0]).toBe("SVM Mode");
  });

  it("doesn't guess XMP from a part number it can't read, and shows only memory without a firmware read", () => {
    const rows = biosRows({ memory: [{ gb: 8, mts: 2400, partNumber: "M378A1K43CB2-CTD" }] }, null, intel);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: "unknown", value: "Runs at 2400 MT/s", tile: { value: "2400", unit: "MT/s", label: "Memory (XMP)" } });
    expect(rows[0].why).toMatch(/can't tell this kit's rated speed/);
    expect(rows[0].ask).toBeUndefined();
  });

  it("in legacy mode, leaves Secure Boot to the boot mode, and only asks about moving to UEFI", () => {
    const rows = biosRows(msi, { ...off, secureBoot: "legacy", bootMode: "legacy" }, intel);
    const sb = rows.find((r) => r.key === "secureBoot")!;
    expect(sb).toMatchObject({ state: "off", value: "Off: the PC starts in legacy mode", tile: { value: "Off", label: "Secure Boot" } });
    expect(sb.ask).toBeUndefined();
    const mode = rows.find((r) => r.key === "bootMode")!;
    expect(mode).toMatchObject({ state: "off", value: "Legacy (CSM)", tile: { value: "Legacy", label: "Boot mode" }, action: "Ask about it" });
    expect(mode.why).toMatch(/needs its drive converted first, or it won't start/);
  });
});
