// "Share a report": the facts people ask for when someone posts for help on a forum, on Reddit or to a friend, in one
// piece of Markdown that pastes well: the parts and their specs, health and temperatures, recent crashes with their stop
// codes, drivers, what Rig changed lately and the Windows version. The person picks the sections; personal details are
// left out by default (the PC's name, user names, serial numbers, IP and MAC addresses, file paths with a user name in
// them, email addresses), and the report says what it left out. Pure: the same input always makes the same report.

import type { Change } from "./client";
import { stopCode, stopCodes } from "./diagnose";
import { installedAt, versionWords, type DriversRead } from "./drivers";
import { BASIC_DRIVER, chipDriverLine } from "./graphicsDriver";
import { liveSpec, type PC } from "./model";
import { eventTitle, type PCEvent } from "./recordings";

export type ReportSection = "parts" | "health" | "crashes" | "drivers" | "changes" | "windows";
/** In the order the dialog lists them and the report prints them. */
export const REPORT_SECTIONS: { id: ReportSection; label: string; sub: string }[] = [
  { id: "parts", label: "Parts and specs", sub: "Processor, graphics, memory, board, drives" },
  { id: "health", label: "Health and temperatures", sub: "Temperatures now, drive health, what Rig flagged" },
  { id: "crashes", label: "Recent crashes and errors", sub: "Last 30 days, with stop codes" },
  { id: "drivers", label: "Drivers", sub: "Versions, and which changed lately" },
  { id: "changes", label: "Rig's recent changes", sub: "What Rig changed in the last 30 days" },
  { id: "windows", label: "Windows version", sub: "Edition and version" },
];

export type HideKind = "pcName" | "userName" | "serial" | "ip" | "mac" | "path" | "email";
/** `inLine` is how the report's last line names it. */
export const HIDE_KINDS: { id: HideKind; label: string; inLine: string }[] = [
  { id: "pcName", label: "PC name", inLine: "PC name" },
  { id: "userName", label: "User names", inLine: "user names" },
  { id: "serial", label: "Serial numbers", inLine: "serial numbers" },
  { id: "ip", label: "IP addresses", inLine: "IP addresses" },
  { id: "mac", label: "MAC addresses", inLine: "MAC addresses" },
  { id: "path", label: "File paths with your user name", inLine: "file paths with your user name" },
  { id: "email", label: "Email addresses", inLine: "email addresses" },
];
const MARK: Record<HideKind, string> = { pcName: "[PC name]", userName: "[user]", serial: "[serial]", ip: "[IP address]", mac: "[MAC address]", path: "[user]", email: "[email]" };

export interface ReportInput {
  pc: PC;
  /** Windows events, as client.events gives them. */
  events: readonly PCEvent[];
  changes: readonly Change[];
  /** The driver read, when the Rig app on the PC gave one. Without it the parts' own driver lines are used. */
  drivers?: DriversRead | null;
  now: number;
  /** Other names that are the person's own, to leave out: the account's name. */
  names?: string[];
  /** Serial numbers Rig knows, to leave out wherever they show. */
  serials?: string[];
}

export interface ShareReport {
  markdown: string;
  /** How many of each kind were left out. */
  hidden: Record<HideKind, number>;
  /** How many rows each section has, for the dialog's list. */
  counts: Record<ReportSection, number>;
}

const DAY = 864e5;
export const REPORT_DAYS = 30;

// ----- The privacy filter -----

/** What the filter knows to look for, beyond the patterns every report is checked for. */
export interface ScrubContext {
  pcNames: string[];
  userNames: string[];
  serials: string[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
/** A user's folder: C:\Users\jason\..., also with forward slashes, and \\?\ or a UNC share in front. */
const USER_PATH = /\b([A-Za-z]:[\\/]+Users[\\/]+)((?:[^\\/:*?"<>|\r\n,;]+?(?=[\\/]))|[^\\/:*?"<>|\s,;)\]']+)/gi;
/** DOMAIN\user as Windows writes an account in events: "DESKTOP-4K2J8QP\jason". */
const ACCOUNT = /\b(?:[A-Z][A-Z0-9-]{1,14})\\([A-Za-z][A-Za-z0-9._-]{0,19})\b/g;
/** The names Windows gives a PC it sets up: DESKTOP-4K2J8QP, LAPTOP-9H3KD02L. */
const DEFAULT_PC = /\b(?:DESKTOP|LAPTOP|WIN)-[A-Z0-9]{6,11}\b/g;
const MAC = /\b[0-9A-Fa-f]{2}(?:([:-])[0-9A-Fa-f]{2}){5}\b/g;
/** IPv6, written in full or with ::. A version number has no colons, so it never matches. */
const IPV6 = /(?<![0-9A-Fa-f:])(?:(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}|::(?:ffff:)?(?:\d{1,3}\.){3}\d{1,3})(?:%[0-9A-Za-z]+)?(?![0-9A-Fa-f:])/g;
/** IPv4: four parts of 0 to 255, not inside a longer run of dotted numbers (a version like 32.0.15.6590). */
const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g;
/** A serial written with its label: "Serial number: 2K4719…", "S/N ABC123", "SerialNumber=…". */
const SERIAL_LABELLED = /\b(serial(?:\s*number|\s*no\.?)?|s\/n|sn)(\s*[:=#]?\s*)([A-Za-z0-9][A-Za-z0-9_-]{3,40})\b/gi;

export const emptyHidden = (): Record<HideKind, number> => ({ pcName: 0, userName: 0, serial: 0, ip: 0, mac: 0, path: 0, email: 0 });

/**
 * Leaves the personal details out of one piece of text, counting each kind into `tally`. Only the kinds in `hide` are
 * left out. User names found in a path or an account (DOMAIN\user) are added to the context, so the same name is left
 * out wherever else it shows.
 */
export function scrubText(text: string, ctx: ScrubContext, hide: ReadonlySet<HideKind>, tally: Record<HideKind, number>): string {
  let s = text;
  /** `to` gives null to leave a find as it is, uncounted. */
  const swap = (re: RegExp, kind: HideKind, to: (m: string, ...g: string[]) => string | null) => {
    if (!hide.has(kind)) return;
    s = s.replace(re, (m: string, ...g: string[]) => { const r = to(m, ...g); if (r === null) return m; tally[kind]++; return r; });
  };
  // Learn the user names first, so a path's name is left out elsewhere too.
  for (const m of s.matchAll(USER_PATH)) remember(ctx.userNames, m[2]);
  for (const m of s.matchAll(ACCOUNT)) remember(ctx.userNames, m[1]);
  swap(EMAIL, "email", () => MARK.email);
  swap(USER_PATH, "path", (_m, root: string, name: string) => (/^(public|default|all users)$/i.test(name) ? null : `${root}${MARK.path}`));
  swap(ACCOUNT, "userName", (m, name: string) => m.replace(new RegExp(`\\\\${escape(name)}$`), `\\${MARK.userName}`));
  swap(MAC, "mac", () => MARK.mac);
  swap(IPV6, "ip", () => MARK.ip);
  swap(IPV4, "ip", () => MARK.ip);
  if (hide.has("serial")) {
    for (const serial of ctx.serials.filter((x) => x.trim().length >= 4)) swap(new RegExp(escape(serial.trim()), "g"), "serial", () => MARK.serial);
    swap(SERIAL_LABELLED, "serial", (_m, label: string, gap: string) => `${label}${gap}${MARK.serial}`);
  }
  swap(DEFAULT_PC, "pcName", () => MARK.pcName);
  for (const name of ctx.pcNames.filter((n) => n.trim().length >= 2)) swap(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name.trim())}(?![\\p{L}\\p{N}])`, "giu"), "pcName", () => MARK.pcName);
  for (const name of ctx.userNames.filter((n) => n.trim().length >= 3)) swap(new RegExp(`(?<![\\p{L}\\p{N}\\[])${escape(name.trim())}(?![\\p{L}\\p{N}\\]])`, "giu"), "userName", () => MARK.userName);
  return s;
}

function remember(list: string[], name: string | undefined) {
  const n = name?.trim();
  if (!n || /^(public|default|all users|\[user\])$/i.test(n) || list.some((x) => x.toLowerCase() === n.toLowerCase())) return;
  list.push(n);
}

// ----- The report -----

const cell = (s: string) => s.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim() || "—";
const row = (cells: string[]) => `| ${cells.map(cell).join(" | ")} |`;
const table = (head: string[], rows: string[][]) => [row(head), `|${head.map(() => "---").join("|")}|`, ...rows.map(row)].join("\n");
const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const when = (t: number) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** A part that only holds Rig's placeholder ("Your case", Model: Not set yet) says nothing to a reader. */
const placeholder = (p: { name: string; specs: [string, string][] }) => p.specs.some(([l, v]) => l === "Model" && v === "Not set yet");
const SERIAL_LABEL = /serial|s\/n|\bsn\b|uuid|service tag/i;

/** A blue screen's stop code in the way forums write it: "0x116 VIDEO_TDR_FAILURE". */
function stopWords(e: PCEvent): string | null {
  if (!(e.kind === "crash" && /bugcheck|systemerrorreporting/i.test(e.source))) return null;
  const c = stopCode(e.message) ?? (e.facts?.stopCode ? parseInt(e.facts.stopCode, 16) : null);
  if (c == null || !Number.isFinite(c)) return null;
  return `0x${c.toString(16).toUpperCase()}${stopCodes[c] ? ` ${stopCodes[c].name}` : ""}`;
}

/** What else an event says that helps someone reading: the faulting module and exception code of an app crash, a driver's name. */
function eventDetail(e: PCEvent): string {
  const stop = stopWords(e);
  if (stop) return `Stop code ${stop}`;
  if (e.kind === "crash") {
    // The module's full path says which app or add-on it belongs to; its user folder is left out with the rest.
    const mod = /faulting module path:\s*([^,\r\n]+)/i.exec(e.message)?.[1]?.trim() ?? /faulting module name:\s*([^,\s]+)/i.exec(e.message)?.[1];
    const code = /exception code:\s*(0x[0-9a-f]+)/i.exec(e.message)?.[1];
    return [mod && `in ${mod}`, code && `exception ${code}`].filter(Boolean).join(", ");
  }
  if (e.kind === "driver") return /driver (\S+) stopped/i.exec(e.message)?.[1] ?? e.source;
  if (e.kind === "shutdown") return e.id === 41 ? "Kernel-Power 41" : `${e.source.replace(/^Microsoft-Windows-/i, "")} ${e.id}`;
  return `${e.source.replace(/^Microsoft-Windows-/i, "")} ${e.id}`;
}

const PLUGS: Record<string, string> = { hdmi: "HDMI", displayport: "DisplayPort", dvi: "DVI", vga: "VGA", "usb-c": "USB-C", internal: "built-in", wireless: "wireless", other: "other" };

/** The order a forum post lists parts in. */
const PART_RANK = ["cpu", "gpu", "ram", "motherboard", "board", "ssd", "psu", "case", "chassis", "battery"];
const rank = (k: string) => (PART_RANK.includes(k) ? PART_RANK.indexOf(k) : PART_RANK.length);

const PROBLEM_KINDS = new Set(["crash", "shutdown", "hardware", "driver", "disk"]);

export function shareReport(input: ReportInput, include: readonly ReportSection[], hideList: readonly HideKind[] = HIDE_KINDS.map((k) => k.id)): ShareReport {
  const { pc, now } = input;
  const hide = new Set(hideList);
  const hidden = emptyHidden();
  const ctx: ScrubContext = {
    pcNames: [pc.name],
    userNames: [...(input.names ?? []).filter(Boolean)],
    serials: [...(input.serials ?? []), ...(pc.drives ?? []).flatMap((d) => (d.blank?.serial ? [d.blank.serial] : []))],
  };
  const s = (t: string) => scrubText(t, ctx, hide, hidden);
  const counts = { parts: 0, health: 0, crashes: 0, drivers: 0, changes: 0, windows: 0 } as Record<ReportSection, number>;
  const out: string[] = [];
  const since = now - REPORT_DAYS * DAY;
  const word = pc.kind === "laptop" ? "laptop" : "PC";
  const on = (id: ReportSection) => include.includes(id);

  out.push(`## My ${word}${on("windows") && pc.os ? `: ${s(pc.os)}` : ""}`);

  if (on("windows")) {
    const bios = pc.board?.bios;
    const lines = [
      `- **Windows:** ${s(pc.os || "Not read")}`,
      `- **Kind:** ${pc.kind === "laptop" ? "Laptop" : "Desktop"}${pc.model?.source === "library" ? `, ${s(pc.model.label)}` : ""}`,
      ...(bios ? [`- **BIOS:** ${s(bios.version)}${bios.date ? ` (${bios.date})` : ""}`] : []),
    ];
    counts.windows = lines.length;
    out.push("", "### Windows", "", ...lines);
  }

  if (on("parts")) {
    const parts = Object.entries(pc.parts ?? {})
      .filter(([k, p]) => k !== "fans" && !placeholder(p))
      .sort(([a], [b]) => rank(a) - rank(b));
    const rows = parts.flatMap(([, p]) => {
      // Every drive gets a row of its own, however many there are.
      const more = p.specs.filter(([l]) => /^Drive \d+$/.test(l)).map(([, v]) => { const at = v.indexOf(", "); return [p.type, s(at < 0 ? v : v.slice(0, at)), s(at < 0 ? "" : v.slice(at + 2))]; });
      const specs = p.specs.filter((sp) => !/^Drive \d+$/.test(sp[0]) && !liveSpec(sp) && sp[0] !== "Slows down at" && sp[0] !== "Made for up to" && sp[0] !== "Life left" && sp[0] !== "Windows health check" && sp[0] !== "Written so far" && sp[0] !== "Drives in this PC");
      const serials = specs.filter(([l]) => SERIAL_LABEL.test(l));
      if (hide.has("serial")) hidden.serial += serials.length;
      const shown = specs.filter(([l]) => !hide.has("serial") || !SERIAL_LABEL.test(l)).slice(0, 4);
      return [[p.type.replace(/ and cooler$/, ""), s(p.name), s(shown.map(([l, v]) => `${l}: ${v}`).join("; "))], ...more];
    });
    // The graphics chips Windows lists, when there's more than one (a laptop's or a processor's own).
    for (const g of (pc.graphics ?? []).filter((g) => !rows.some((r) => r[1] === g.name)).slice(0, 2)) rows.push([g.integrated ? "Built-in graphics" : "Graphics", s(g.name), chipDriverLine(g) ? `Driver ${chipDriverLine(g)!.installed}` : ""]);
    for (const d of (pc.displays ?? []).slice(0, 3)) rows.push(["Screen", s(d.name), `${d.width}×${d.height}, ${d.refreshHz} Hz${d.maxRefreshHz && d.maxRefreshHz > d.refreshHz ? ` (can do ${d.maxRefreshHz} Hz)` : ""}${d.connection ? `, ${PLUGS[d.connection] ?? d.connection}` : ""}`]);
    counts.parts = rows.length;
    out.push("", "### Parts", "", rows.length ? table(["Part", "Model", "Specs"], rows) : "_Rig hasn't read the parts yet._");
  }

  if (on("health")) {
    const temps = Object.entries(pc.parts ?? {}).filter(([, p]) => p.temp != null || p.load != null).map(([, p]) => [
      p.type.replace(/ and cooler$/, ""), p.temp != null ? `${Math.round(p.temp)}°C` : "—", p.tempMax != null ? `${Math.round(p.tempMax)}°C` : "—",
      p.limit != null ? `${p.limitGuess ? "about " : ""}${p.limit}°C` : "—", p.load != null ? `${Math.round(p.load)}%` : "—",
    ]);
    const drives = (pc.drives ?? []).map((d) => [
      s(d.model), d.health.text, d.lifeLeft != null ? `${d.lifeLeft}%` : "—", d.temp != null ? `${Math.round(d.temp)}°C` : "—",
      d.powerOnHours != null ? `${d.powerOnHours.toLocaleString("en-US")} h` : "—",
    ]);
    const flags = [...(pc.alerts ?? []).map((a) => a.title), ...(pc.issues ?? []).filter((i) => !(pc.alerts ?? []).some((a) => a.covers?.includes(i.id))).map((i) => i.title)].slice(0, 6);
    counts.health = temps.length + drives.length + flags.length;
    out.push("", "### Health and temperatures", "", `Read ${when(pc.seenAt ? Date.parse(pc.seenAt) : now)}.`);
    if (temps.length) out.push("", table(["Part", "Now", "Highest today", "Limit", "Load"], temps));
    if (drives.length) out.push("", table(["Drive", "Windows' health check", "Life left", "Temp", "Powered on"], drives));
    if (flags.length) out.push("", "What Rig flagged:", "", ...flags.map((f) => `- ${s(f)}`));
  }

  if (on("crashes")) {
    const problems = input.events.filter((e) => e.t >= since && PROBLEM_KINDS.has(e.kind) && e.level !== "info").sort((a, b) => b.t - a.t);
    const tally = new Map<string, number>();
    for (const e of problems) { const t = eventTitle(e); tally.set(t, (tally.get(t) ?? 0) + 1); }
    const blue = problems.filter((e) => stopWords(e));
    const rows = problems.slice(0, 12).map((e) => [when(e.t), eventTitle(e), eventDetail(e)].map(s));
    counts.crashes = problems.length;
    out.push("", `### Crashes and errors (last ${REPORT_DAYS} days)`, "");
    if (!problems.length) out.push("None in Windows' logs.");
    else {
      out.push(`${problems.length} in all: ${[...tally].map(([t, n]) => `${n} × ${s(t)}`).join(", ")}.${blue.length ? "" : " No blue screens."}`, "", table(["When", "What", "Details"], rows));
      if (problems.length > rows.length) out.push("", `_And ${problems.length - rows.length} older._`);
    }
  }

  if (on("drivers")) {
    const changed = (t?: number) => (t != null && t >= since ? `Changed ${day(t)}` : "");
    const rows = input.drivers?.devices.length
      ? [
        ...input.drivers.devices.slice(0, 15).map((d) => [s(d.name), d.current.provider, versionWords(d.current), d.current.date, changed(installedAt(d))]),
        // The read lists only makers' drivers, so a card still on Windows' own would be missing without a word.
        ...(pc.graphics ?? []).filter((g) => g.basic).map((g) => [s(g.name), "Windows", `${BASIC_DRIVER}${g.maker ? `; ${g.maker}'s isn't in yet` : ""}`, "", ""]),
      ]
      : Object.values(pc.parts ?? {}).filter((p) => p.driver && !/^BIOS /.test(p.driver.installed)).map((p) => [s(p.name), "", s(p.driver!.installed), "", ""]);
    counts.drivers = rows.length;
    out.push("", "### Drivers", "", rows.length ? table(["Device", "Maker", "Version", "Date", "Lately"], rows) : "_Rig hasn't read the drivers on this PC. Open the Rig app on it to include them._");
  }

  if (on("changes")) {
    const recent = input.changes.filter((c) => Date.parse(c.at) >= since).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 10);
    counts.changes = recent.length;
    out.push("", `### What Rig changed (last ${REPORT_DAYS} days)`, "", recent.length
      ? table(["When", "Change", "Now"], recent.map((c) => [day(Date.parse(c.at)), s(c.title), c.status === "undone" ? "Undone" : "In place"]))
      : "Nothing.");
  }

  const left = HIDE_KINDS.filter((k) => hide.has(k.id)).map((k) => k.inLine);
  out.push("", "---", `_Made with Rig on ${day(now)}.${left.length ? ` Left out: ${left.join(", ")}.` : ""}_`);
  return { markdown: out.join("\n"), hidden, counts };
}

/** The file name for Save as file: "pc-report-2026-12-20.md". */
export const reportFileName = (now: number) => `pc-report-${new Date(now).toISOString().slice(0, 10)}.md`;
