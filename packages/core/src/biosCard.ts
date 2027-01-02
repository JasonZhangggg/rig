// The board's BIOS tab card: the settings that matter, each on or off as Windows reads them, with one plain line on why
// it matters. Windows reads them through the helper's firmware read (read_pc kind firmware, Firmware.Read in the
// helper); memory speed comes from the inventory, against the speed its part number is sold at. Rig changes none of
// these on a board like MSI's: it reads, explains, opens the manual at the page, and restarts into setup.

import { speedGap, transferRate } from "./diagnose";
import { overRated, ratingByPart } from "./memorySpeed";
import type { BootDiskRead } from "./bootDisk";
import type { BoardFacts } from "./model";

/** What Windows reads of the firmware, from the helper's firmware read. "unknown": Windows didn't say, or the helper is older. */
export interface FirmwareState {
  /** legacy: the PC starts in the older BIOS mode, which has no Secure Boot. */
  secureBoot: "on" | "off" | "legacy" | "unknown";
  /** none: Windows sees no security chip at all. */
  tpm: "on" | "off" | "none" | "unknown";
  virtualization: "on" | "off" | "unknown";
  bootMode: "UEFI" | "legacy" | "unknown";
  /** The speed the memory runs at now, MT/s. */
  memorySpeed?: number;
  driveEncryption: "on" | "off" | "unknown";
  /** Microsoft's 2023 Secure Boot certificates, which take over from the ones that began to run out in June 2026. */
  certs?: "updated" | "going" | "waiting" | "error";
}

/** The helper's firmware read as Rig's state, or null when the text isn't that read. */
export function firmwareStateOf(text: string | null | undefined): FirmwareState | null {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text ?? ""); } catch { return null; }
  if (!o || typeof o !== "object" || typeof o.makerTools !== "boolean") return null;
  const pick = <T extends string>(v: unknown, map: Record<string, T>): T | "unknown" => (typeof v === "string" && Object.hasOwn(map, v) ? map[v] : "unknown");
  const mts = typeof o.memorySpeed === "string" ? Number(o.memorySpeed) : NaN;
  const certs = pick(o.secureBootCerts, { updated: "updated", "in progress": "going", "not started": "waiting", error: "error" });
  return {
    secureBoot: pick(o.secureBoot, { on: "on", off: "off", "not supported": "legacy" }),
    tpm: pick(o.tpm, { on: "on", off: "off", "not found": "none" }),
    virtualization: pick(o.virtualization, { on: "on", off: "off" }),
    bootMode: pick(o.bootMode, { UEFI: "UEFI", legacy: "legacy" }),
    ...(Number.isInteger(mts) && mts > 0 ? { memorySpeed: mts } : {}),
    driveEncryption: pick(o.driveEncryption, { on: "on", off: "off" }),
    ...(certs === "unknown" ? {} : { certs }),
  };
}

export type BiosRowKey = "memory" | "secureBoot" | "tpm" | "virtualization" | "bootMode" | "certs";

export interface BiosRow {
  key: BiosRowKey;
  name: string;
  state: "on" | "off" | "unknown";
  /** The value in a few words: "On", "Runs at 4800 MT/s, made for 6000". */
  value: string;
  /** Its tile in the strip at the top of the card: a figure or a word, a small unit after it, and a short label. Missing: it has only its row. */
  tile?: { value: string; unit?: string; label: string };
  /** Why it matters, in one plain line. */
  why: string;
  /** Words to search the board's manual for this setting, the likeliest first. The first that finds a page wins. */
  find: string[];
  /** The question for the chat when it's off and the person may want it on: the chat gives the steps and the restart button. */
  ask?: string;
  /** The button's words for ask. */
  action?: "Show me how" | "Ask about it";
}

/** The memory profile's name in the BIOS, from who makes the processor. */
export function memoryProfile(cpu?: string): string {
  if (/\bAMD\b|Ryzen|Threadripper/i.test(cpu ?? "")) return "EXPO";
  if (/\bIntel\b|Core|Xeon/i.test(cpu ?? "")) return "XMP";
  return "XMP or EXPO";
}

const amd = (cpu?: string) => /\bAMD\b|Ryzen|Threadripper/i.test(cpu ?? "");

const words = (s: "on" | "off" | "unknown") => (s === "on" ? "On" : s === "off" ? "Off" : "Not known");

const bootModeRow = (mode: FirmwareState["bootMode"]): BiosRow => ({
  key: "bootMode", name: "Boot mode", state: mode === "UEFI" ? "on" : mode === "legacy" ? "off" : "unknown",
  value: mode === "UEFI" ? "UEFI" : mode === "legacy" ? "Legacy (CSM)" : "Not known",
  tile: { value: mode === "UEFI" ? "UEFI" : mode === "legacy" ? "Legacy" : "Not known", label: "Boot mode" },
  why: mode === "legacy"
    ? "Secure Boot and Windows 11 need UEFI. Switching an installed Windows needs its drive converted first, or it won't start."
    : "Secure Boot and Windows 11 need UEFI mode.",
  find: ["Boot Mode Select", "WHQL", "CSM"],
  ...(mode === "legacy" ? { action: "Ask about it" as const, ask: "My PC starts in legacy (CSM) BIOS mode. How do I move it to UEFI without breaking Windows?" } : {}),
});

/**
 * The BIOS settings that matter, in order: memory speed, Secure Boot, the security chip, virtualization, boot mode.
 * Without a firmware read (the website, or a read that failed: null) only the memory row is there, since that comes from
 * the inventory, and Boot mode when `boot`, the system disk's own read, says Windows starts the older way: the steps to
 * switch open from that row.
 */
export function biosRows(board: Pick<BoardFacts, "memory"> | undefined, fw: FirmwareState | null | undefined, cpu?: string, boot?: Pick<BootDiskRead, "bootMode"> | null): BiosRow[] {
  const rows: BiosRow[] = [];
  const profile = memoryProfile(cpu);
  const sticks = (board?.memory ?? []).map((m) => ({ speedMhz: m.mts, partNumber: m.partNumber }));
  if (sticks.some((m) => m.speedMhz)) {
    const name = `Memory speed (${profile})`;
    const why = `Off, memory runs at a slower standard speed.`;
    const find = amd(cpu) ? ["EXPO", "DOCP", "XMP"] : ["X.M.P.", "XMP", "EXPO"];
    const gap = speedGap(sticks);
    const rated = ratingByPart(sticks.map((m) => m.partNumber))?.mts;
    const running = Math.min(...sticks.filter((m) => m.speedMhz).map((m) => transferRate(m.speedMhz!, m.partNumber)));
    const label = `Memory (${profile})`;
    if (gap) rows.push({ key: "memory", name, state: "off", value: `Runs at ${gap.running} MT/s, made for ${gap.rated}`, tile: { value: `${gap.running}`, unit: `of ${gap.rated} MT/s`, label }, why, find, action: "Show me how", ask: `My memory runs at ${gap.running} MT/s but is rated for ${gap.rated}. How do I turn on ${profile} in my BIOS?` });
    else if (rated && overRated(running, rated)) rows.push({ key: "memory", name, state: "unknown", value: `Runs at ${running} MT/s, overclocked. Rated for ${rated}`, tile: { value: `${running}`, unit: `MT/s, rated ${rated}`, label }, why: "It runs over what its sticks are rated for, so the speed was likely set by hand.", find });
    else if (rated && running >= rated * 0.97) rows.push({ key: "memory", name, state: "on", value: `Runs at ${running} MT/s, its rated speed`, tile: { value: `${running}`, unit: `of ${rated} MT/s`, label }, why, find });
    else if (rated) rows.push({ key: "memory", name, state: "unknown", value: `Runs at ${running} MT/s, made for ${rated}`, tile: { value: `${running}`, unit: `of ${rated} MT/s`, label }, why, find });
    // Without a speed from its part number, Rig can't tell whether the profile is on, so it doesn't guess.
    else rows.push({ key: "memory", name, state: "unknown", value: `Runs at ${running} MT/s`, tile: { value: `${running}`, unit: "MT/s", label }, why: `${why} Rig can't tell this kit's rated speed from its part number.`, find });
  }
  if (!fw) return fw === null && boot?.bootMode === "legacy" ? [...rows, bootModeRow("legacy")] : rows;

  const legacy = fw.bootMode === "legacy" || fw.secureBoot === "legacy";
  rows.push({
    key: "secureBoot", name: "Secure Boot", state: fw.secureBoot === "legacy" ? "off" : fw.secureBoot,
    value: fw.secureBoot === "legacy" ? "Off: the PC starts in legacy mode" : words(fw.secureBoot),
    tile: { value: fw.secureBoot === "legacy" ? "Off" : words(fw.secureBoot), label: "Secure Boot" },
    why: "Windows 11 needs it. It stops malware that loads before Windows.",
    find: ["Secure Boot"],
    ...(fw.secureBoot === "off" && !legacy ? { action: "Show me how" as const, ask: "Secure Boot is off on my PC. How do I turn it on in my BIOS?" } : {}),
  });
  // Only with Secure Boot on: off, no certificate is checked at all.
  if (fw.certs && fw.secureBoot === "on") rows.push({
    key: "certs", name: "Secure Boot certificates", state: fw.certs === "updated" ? "on" : fw.certs === "error" ? "off" : "unknown",
    value: { updated: "Renewed", going: "Windows is renewing them", waiting: "Not renewed yet", error: "Windows couldn't renew them" }[fw.certs],
    why: fw.certs === "updated" ? "The first ones began to run out in June 2026. This PC has the new ones."
      : fw.certs === "error" ? "The first ones began to run out in June 2026. The PC still starts, but gets no new protection against malware that loads before Windows. A newer BIOS from the board's maker most often fixes it."
        : "The first ones began to run out in June 2026. Windows renews them by itself with its updates, so keep those coming. The PC still starts either way.",
    find: ["Secure Boot"],
    ...(fw.certs === "error" ? { action: "Ask about it" as const, ask: "Windows couldn't put the 2023 Secure Boot certificates in my PC's firmware. What should I do?" } : {}),
  });
  const chip = amd(cpu) ? "AMD fTPM" : "Intel PTT";
  rows.push({
    key: "tpm", name: "Security chip (TPM)", state: fw.tpm === "none" ? "off" : fw.tpm,
    value: fw.tpm === "none" ? "Off: Windows sees none" : words(fw.tpm),
    tile: { value: fw.tpm === "none" ? "None" : words(fw.tpm), label: "TPM" },
    why: `Windows 11, BitLocker and Hello need it. Here: ${chip}.`,
    find: amd(cpu) ? ["fTPM", "Trusted Computing", "TPM"] : ["Security Device Support", "Trusted Computing", "PTT", "TPM"],
    ...(fw.tpm === "off" || fw.tpm === "none" ? { action: "Show me how" as const, ask: `The security chip (TPM) is off on my PC. How do I turn on ${chip} in my BIOS?` } : {}),
  });
  rows.push({
    key: "virtualization", name: "Virtualization", state: fw.virtualization, value: words(fw.virtualization),
    tile: { value: words(fw.virtualization), label: "Virtualization" },
    why: "WSL, Android apps on Windows and emulators need it.",
    find: amd(cpu) ? ["SVM Mode", "SVM", "Virtualization"] : ["Intel Virtualization Tech", "Virtualization", "VT-x"],
    ...(fw.virtualization === "off" ? { action: "Show me how" as const, ask: `Virtualization is off on my PC. How do I turn on ${amd(cpu) ? "SVM Mode" : "Intel Virtualization Technology"} in my BIOS?` } : {}),
  });
  rows.push(bootModeRow(fw.bootMode));
  return rows;
}
