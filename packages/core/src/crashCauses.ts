// Which driver caused a blue screen: the helper opens each small crash dump Windows kept (C:\Windows\Minidump) and reads
// what the dump itself records, without a debugger or symbols (helper/RigHelper/Minidump.cs). A small dump holds the
// list of drivers that were loaded, with where each sat in memory, the address the crash happened at, the stop code's
// four values and a piece of the crashing thread's stack. The likely cause is the first maker's driver among, in order:
// the driver Windows itself named as broken, the one the crash address falls in, the one a stop code value points into,
// and the first one on the stack. Windows' own kernel is named only when no maker's driver shows up.
//
// For that driver the helper adds what its file says about itself (maker, version, description), who signed it, and the
// devices that use it, so the Logs page's blue screens can say "Likely cause: nvlddmkm.sys, NVIDIA's graphics driver"
// and link to that device on the Devices tab's Drivers, where Roll back already is. Only reads, and only files on this PC.

import { stopCodes, type StopGroup } from "./diagnose";
import type { PCEvent } from "./recordings";

// ----- What the helper reads (step.crashes) -----

export type CauseBy = "named" | "address" | "value" | "stack";

export interface CrashCauseRaw {
  /** The driver's file name as the dump lists it: "nvlddmkm.sys". */
  file: string;
  by: CauseBy;
  /** The file on this PC, when Rig found it. */
  path?: string;
  /** The Windows service that loads it. */
  service?: string;
  /** From the file's own details: CompanyName, FileVersion, FileDescription. */
  maker?: string;
  version?: string;
  description?: string;
  /** Who validly signed the file, by its own signature or Windows' catalog. Missing: not signed, or not found. */
  signer?: string;
  /** Windows' device instance ids of the devices that use it. */
  devices?: string[];
  /** It's part of Windows itself (Microsoft's kernel or a Microsoft driver), not a maker's. */
  windows?: boolean;
}

export interface CrashDumpRaw {
  /** The dump's file name: "122126-10921-01.dmp". */
  file: string;
  /** When it was written, in ms. */
  at: number;
  /** "0x000000D1". */
  stopCode?: string;
  cause?: CrashCauseRaw;
  /** Why no cause was read, in plain words. */
  note?: string;
}

export interface CrashCausesRaw {
  dumps?: CrashDumpRaw[];
  /** CrashControl's CrashDumpEnabled: 0 none, 1 complete, 2 kernel, 3 small, 7 automatic. Missing: not read. */
  dumpSetting?: number;
}

// ----- What the screen shows -----

export interface CrashCause {
  file: string;
  by: CauseBy;
  /** What it is, in plain words: "NVIDIA's graphics driver", "Windows itself". */
  what: string;
  maker?: string;
  version?: string;
  signer?: string;
  service?: string;
  devices: string[];
  windows: boolean;
  /** How many of the dumps point at the same file. */
  count: number;
}

export interface CrashDump {
  file: string;
  at: number;
  code?: number;
  /** "DRIVER_IRQL_NOT_LESS_OR_EQUAL". */
  codeName?: string;
  /** What the stop code usually means, in a few plain words. */
  codeWords?: string;
  cause?: CrashCause;
  note?: string;
}

export interface CrashCausesView {
  /** Newest first. */
  dumps: CrashDump[];
  /** The driver most dumps point at, when one maker's driver shows up in more than one. */
  top?: { file: string; what: string; count: number; of: number; devices: string[] };
  /** Windows keeps no dump at a blue screen, so there's nothing to read the next time. */
  dumpsOff: boolean;
}

/** A few words per kind of stop code. */
const GROUP_WORDS: Record<StopGroup, string> = {
  driver: "a driver did something Windows doesn't allow",
  memory: "Windows found its memory in a state it shouldn't be",
  hardware: "the hardware reported an error it couldn't fix",
  graphics: "the graphics driver stopped responding",
  storage: "Windows couldn't read what it needed from a drive",
};

/** Windows' own kernel and core: when only these show up, the dump doesn't point at a maker's driver. */
const KERNEL = /^(ntoskrnl|ntkrnlmp|ntkrnlpa|ntkrpamp|hal|win32k|win32kbase|win32kfull)\.(exe|dll|sys)$/i;

/** Drivers people meet most, by file, so the line says what it is even when the file's details weren't read. */
const KNOWN: Record<string, string> = {
  "nvlddmkm.sys": "NVIDIA's graphics driver",
  "nvhda64v.sys": "NVIDIA's HDMI sound driver",
  "amdkmdag.sys": "AMD's graphics driver",
  "atikmdag.sys": "AMD's graphics driver",
  "atikmpag.sys": "AMD's graphics driver",
  "igdkmd64.sys": "Intel's graphics driver",
  "igdkmdn64.sys": "Intel's graphics driver",
  "igdkmdnd64.sys": "Intel's graphics driver",
  "rt640x64.sys": "Realtek's network driver",
  "rtwlane.sys": "Realtek's Wi-Fi driver",
  "netwtw10.sys": "Intel's Wi-Fi driver",
  "netwtw08.sys": "Intel's Wi-Fi driver",
  "e2f68.sys": "Intel's network driver",
  "ibtusb.sys": "Intel's Bluetooth driver",
  "rtkvhd64.sys": "Realtek's sound driver",
  "dxgkrnl.sys": "Windows' graphics core",
  "dxgmms2.sys": "Windows' graphics memory manager",
  "storport.sys": "Windows' storage driver",
  "stornvme.sys": "Windows' NVMe drive driver",
  "ndis.sys": "Windows' network core",
  "tcpip.sys": "Windows' network core",
  "wdf01000.sys": "Windows' driver framework",
  "fltmgr.sys": "Windows' file filter manager",
  "ntfs.sys": "Windows' file system",
};

const text = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const FILE = /^[\w.+-]{1,64}\.(sys|exe|dll)$/i;
const DEVICE = /^[\w&\\.#{}-]{3,200}$/;
const BY: readonly CauseBy[] = ["named", "address", "value", "stack"];

/** "0x000000D1" as a number, or undefined. */
export const stopNumber = (s: string | undefined) => (s && /^0x[0-9a-f]{1,8}$/i.test(s) ? parseInt(s, 16) : undefined);

/** A maker's name as people say it: "NVIDIA Corporation" is NVIDIA. */
export function makerWord(maker: string | undefined): string | undefined {
  const m = text(maker, 60).replace(/[,.]?\s+(Corporation|Corp\.?|Inc\.?|Incorporated|Ltd\.?|Limited|Co\.?|LLC|GmbH|Semiconductor|Technologies|Technology)\b\.?/gi, "").trim();
  if (!m) return undefined;
  return /^advanced micro devices/i.test(m) ? "AMD" : /^microsoft/i.test(m) ? "Microsoft" : m;
}

/** What a driver is, in a few words: the known name, else its maker's own description, else its file. */
export function causeWhat(file: string, windows: boolean, maker?: string, description?: string): string {
  const k = KNOWN[file.toLowerCase()];
  if (KERNEL.test(file)) return "Windows itself";
  if (k) return k;
  const m = makerWord(maker);
  const d = text(description, 60);
  if (d && m && !windows) return `${m}'s ${d.replace(new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`, "i"), "")}`;
  if (d) return d;
  return windows ? "part of Windows" : m ? `a driver from ${m}` : "a driver";
}

/** The helper's answer, read as outside data: anything that doesn't fit is dropped. */
export function crashCausesView(raw: CrashCausesRaw | null | undefined, now = Date.now()): CrashCausesView {
  const r = raw ?? {};
  const dumps: CrashDump[] = [];
  for (const x of Array.isArray(r.dumps) ? r.dumps.slice(0, 50) : []) {
    const o = (x ?? {}) as unknown as Record<string, unknown>;
    const file = text(o.file, 80);
    const at = typeof o.at === "number" && Number.isFinite(o.at) && o.at > 0 && o.at <= now + 864e5 ? o.at : null;
    if (!/^[\w.-]{1,80}\.dmp$/i.test(file) || at == null) continue;
    const code = stopNumber(text(o.stopCode, 12));
    const known = code != null ? stopCodes[code] : undefined;
    const d: CrashDump = { file, at, ...(code != null ? { code } : {}), ...(known ? { codeName: known.name, codeWords: GROUP_WORDS[known.points] } : {}) };
    const c = (o.cause ?? null) as Record<string, unknown> | null;
    const cfile = c ? text(c.file, 64) : "";
    if (c && FILE.test(cfile)) {
      const windows = c.windows === true || KERNEL.test(cfile);
      const maker = text(c.maker, 60) || undefined, version = text(c.version, 40).split(" ")[0] || undefined, signer = text(c.signer, 80) || undefined, service = text(c.service, 60) || undefined;
      d.cause = {
        file: cfile, by: BY.includes(c.by as CauseBy) ? (c.by as CauseBy) : "stack", what: causeWhat(cfile, windows, maker, text(c.description, 80)),
        ...(maker ? { maker } : {}), ...(version && /^[\d.]{1,30}$/.test(version) ? { version } : {}), ...(signer ? { signer } : {}), ...(service && /^[\w.-]+$/.test(service) ? { service } : {}),
        devices: (Array.isArray(c.devices) ? c.devices : []).map((v) => text(v, 200)).filter((v) => DEVICE.test(v)).slice(0, 5), windows, count: 0,
      };
    } else {
      const note = text(o.note, 120);
      if (note) d.note = note;
    }
    dumps.push(d);
  }
  dumps.sort((a, b) => b.at - a.at);
  const counts = new Map<string, number>();
  for (const d of dumps) if (d.cause) counts.set(d.cause.file.toLowerCase(), (counts.get(d.cause.file.toLowerCase()) ?? 0) + 1);
  for (const d of dumps) if (d.cause) d.cause.count = counts.get(d.cause.file.toLowerCase()) ?? 1;
  const makers = dumps.filter((d) => d.cause && !d.cause.windows).sort((a, b) => b.cause!.count - a.cause!.count);
  const lead = makers[0]?.cause;
  return {
    dumps,
    ...(lead && lead.count >= 2 ? { top: { file: lead.file, what: lead.what, count: lead.count, of: dumps.length, devices: lead.devices } } : {}),
    dumpsOff: r.dumpSetting === 0,
  };
}

/** The dump file a blue screen event names ("A dump was saved in: C:\WINDOWS\Minidump\122126-10921-01.dmp"). */
export function eventDumpFile(e: Pick<PCEvent, "message">): string | null {
  return /\\minidump\\([\w.-]{1,80}\.dmp)/i.exec(e.message ?? "")?.[1] ?? null;
}

/** Windows writes the dump as it restarts and logs the blue screen a minute or two later. */
const NEAR_MS = 30 * 60_000;

/** The dump for one blue screen event: the file it names, else the dump written closest before it, within half an hour. */
export function dumpForEvent(e: Pick<PCEvent, "t" | "message">, view: CrashCausesView | null | undefined): CrashDump | undefined {
  if (!view) return undefined;
  const file = eventDumpFile(e);
  if (file) {
    const named = view.dumps.find((d) => d.file.toLowerCase() === file.toLowerCase());
    if (named) return named;
  }
  return view.dumps.filter((d) => Math.abs(e.t - d.at) <= NEAR_MS).sort((a, b) => Math.abs(e.t - a.at) - Math.abs(e.t - b.at))[0];
}

/** How the dump points at it, in a few words that follow "From the crash dump Windows kept:". */
export const BY_WORDS: Record<CauseBy, string> = {
  named: "Windows named this driver when it stopped",
  address: "the crash happened inside this driver",
  value: "the stop code points into this driver",
  stack: "this driver was working when Windows stopped",
};

/** The likely cause as the row says it: "nvlddmkm.sys, NVIDIA's graphics driver". */
export function causeLine(c: CrashCause): string {
  return `${c.file}, ${c.what}`;
}

/** The facts under it: maker and version, and how often it showed up. */
export function causeFacts(c: CrashCause, of: number): string[] {
  const out: string[] = [];
  const m = makerWord(c.maker);
  if (m || c.version) out.push([m, c.version && `version ${c.version}`].filter(Boolean).join(", "));
  if (of > 1) out.push(c.count === 1 ? `In 1 of ${of} crash dumps` : `In ${c.count} of ${of} crash dumps`);
  if (c.windows) out.push("Part of Windows: the real cause is often another driver or memory");
  else if (!c.signer) out.push("No valid signature");
  return out;
}
