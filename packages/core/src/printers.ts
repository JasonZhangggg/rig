// Printers on My PC's Devices tab: each printer Windows has, whether it's ready, how many jobs wait and whether they're
// stuck, which one is the default, and four things to do, each on Rig's usual card.
//
// The helper reads them with the devices (helper/RigHelper/Printers.cs): Win32_Printer and Win32_PrintJob, the print
// service's state and whether Windows picks the default printer itself (LegacyDefaultPrinterMode). Only reads.
//
// Two native ops, both Rig's own code calling Windows' print interface:
//   printer       as the person: `default` makes one printer the default (SetDefaultPrinter) and stops Windows picking
//                 it, since Windows would change it back at the next print; Undo puts both back exactly (tier 1).
//                 `testPage` has Windows print its test page; nothing to undo (tier 1).
//   printerAdmin  with admin rights, after Windows' prompt: `clearJobs` cancels every job waiting at one printer, and if
//                 Windows holds on to them, stops the print service, deletes only the waiting files in its own spool
//                 folder and starts it again, but only when no other printer has jobs waiting (tier 2: the jobs are
//                 gone, and get printed again from their app). `remove` deletes the printer from Windows (tier 3: it's
//                 added again from Windows' Printers & scanners page). Printers that come with Windows (Microsoft Print
//                 to PDF and the like) and shared printers on another PC aren't removed from here.

import type { NativeRule } from "./change";

export type PrinterState = "ready" | "printing" | "offline" | "paused" | "error";
/** What the printer itself reports, when it says. */
export type PrinterProblem = "noPaper" | "lowPaper" | "noToner" | "lowToner" | "doorOpen" | "jammed" | "service" | "binFull";
export type PrinterPort = "usb" | "network" | "file" | "other";

export interface Printer {
  name: string;
  isDefault: boolean;
  state: PrinterState;
  problem?: PrinterProblem;
  /** Jobs waiting in its queue. */
  jobs: number;
  /** Of those, the ones that are stuck: in error, blocked, or waiting at a printer that's offline, or waiting over ten minutes. */
  stuck: number;
  port: PrinterPort;
  /** One Windows comes with, that prints to a file or an app: Microsoft Print to PDF, XPS, OneNote, Fax. */
  builtIn: boolean;
  /** A printer shared from another PC (\\server\name): Windows' own settings remove it. */
  shared: boolean;
}

export interface PrintersRead {
  list: Printer[];
  /** Windows changes the default to the printer last used ("Let Windows manage my default printer"). Null when it couldn't be read. */
  windowsPicks: boolean | null;
  /** Windows' print service (Spooler). Nothing prints while it's stopped. */
  spooler: "running" | "stopped" | null;
}

const STATES: PrinterState[] = ["ready", "printing", "offline", "paused", "error"];
const PROBLEMS: PrinterProblem[] = ["noPaper", "lowPaper", "noToner", "lowToner", "doorOpen", "jammed", "service", "binFull"];
const PORTS: PrinterPort[] = ["usb", "network", "file", "other"];

export const PROBLEM_WORDS: Record<PrinterProblem, string> = {
  noPaper: "Out of paper", lowPaper: "Paper low", noToner: "Out of ink or toner", lowToner: "Ink or toner low",
  doorOpen: "A door or cover is open", jammed: "Paper jam", service: "Needs servicing", binFull: "Output tray full",
};
export const STATE_WORDS: Record<PrinterState, string> = { ready: "Ready", printing: "Printing", offline: "Offline", paused: "Paused", error: "Has a problem" };
export const PORT_WORDS: Record<PrinterPort, string> = { usb: "USB", network: "Network", file: "Prints to a file", other: "Other port" };

/** A printer's name as Windows lets one be named: printable, no control characters, a backslash only in a shared printer's \\server\name. */
export function printerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.trim();
  if (!n || n.length > 220 || n !== raw || /[\x00-\x1f\x7f]/.test(n)) return null;
  if (n.includes("\\")) return /^\\\\[^\\]+\\[^\\]+$/.test(n) ? n : null;
  return n;
}

const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, 9999) : 0);

/** The helper's printers, read as outside data. */
export function cleanPrinters(raw: unknown): PrintersRead | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const list: Printer[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(r.list) ? r.list.slice(0, 40) : []) {
    const o = (x ?? {}) as Record<string, unknown>;
    // A name with a character Windows wouldn't put in one is dropped, not cleaned: a step must name the printer exactly.
    const name = typeof o.name === "string" ? o.name.trim() : "";
    if (!printerName(name) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const jobs = count(o.jobs);
    const p: Printer = {
      name,
      isDefault: o.isDefault === true,
      state: STATES.includes(o.state as PrinterState) ? (o.state as PrinterState) : "ready",
      jobs,
      stuck: Math.min(count(o.stuck), jobs),
      port: PORTS.includes(o.port as PrinterPort) ? (o.port as PrinterPort) : "other",
      builtIn: o.builtIn === true,
      shared: name.startsWith("\\\\"),
    };
    if (PROBLEMS.includes(o.problem as PrinterProblem)) p.problem = o.problem as PrinterProblem;
    list.push(p);
  }
  // Only one default: the first the helper marked.
  let def = false;
  for (const p of list) { if (p.isDefault && def) p.isDefault = false; def ||= p.isDefault; }
  return {
    list,
    windowsPicks: typeof r.windowsPicks === "boolean" ? r.windowsPicks : null,
    spooler: r.spooler === "running" || r.spooler === "stopped" ? r.spooler : null,
  };
}

const jobsWords = (n: number) => (n === 1 ? "1 job" : `${n} jobs`);

/** Whether a printer needs a look: offline, paused, with a problem, or with stuck jobs. Built-in file printers only for stuck jobs. */
export const printerNeedsLook = (p: Printer) => p.stuck > 0 || (!p.builtIn && (p.state === "offline" || p.state === "paused" || p.state === "error" || (!!p.problem && p.problem !== "lowPaper" && p.problem !== "lowToner")));

/** A printer that needs a look, as a row in the tab's list: what's wrong, and the first thing to do about it. */
export function printerFinding(p: Printer): { title: string; next: string; ask: string } {
  const what = p.builtIn ? "" : p.state === "offline" ? "is offline" : p.state === "paused" ? "is paused" : p.problem ? `says: ${PROBLEM_WORDS[p.problem].toLowerCase()}` : p.state === "error" ? "has a problem" : "";
  const stuck = p.stuck ? `${jobsWords(p.stuck)} stuck` : "";
  const title = what ? `${p.name} ${what}${stuck && ` with ${stuck}`}` : `${stuck || "Something is wrong"} at ${p.name}`;
  const on = p.port === "network" ? "Check it's on and on the same network as this PC" : "Check it's on and its cable is in at both ends";
  const next = p.builtIn ? "Clear them, then print again."
    : p.state === "offline" ? `${on}${stuck ? ". If the jobs stay stuck, clear them." : "."}`
      : p.state === "paused" ? "Nothing prints until its queue is started again."
        : p.problem || p.state === "error" ? "Its own screen or lights say what it needs. Jobs print once it's ready."
          : "Clear them, then print again.";
  return { title, next, ask: `My printer ${title.replace(p.name, `"${p.name}"`)}. How do I fix it?` };
}

/** A printer's state in a word or two, for the end of its line. */
export function printerState(p: Printer): string {
  if (p.builtIn) return p.stuck ? `${jobsWords(p.stuck)} stuck` : "To a file";
  if (p.state !== "ready" && p.state !== "printing") return STATE_WORDS[p.state];
  if (p.problem) return PROBLEM_WORDS[p.problem];
  if (p.stuck) return `${jobsWords(p.stuck)} stuck`;
  return p.isDefault && p.state === "ready" ? "Default" : STATE_WORDS[p.state];
}

/** What a printer says of itself, in order. */
export function printerFacts(p: Printer): { text: string; tone: "ok" | "look" | "quiet" }[] {
  const out: { text: string; tone: "ok" | "look" | "quiet" }[] = [];
  out.push({ text: STATE_WORDS[p.state], tone: p.state === "ready" || p.state === "printing" ? "ok" : p.builtIn ? "quiet" : "look" });
  if (p.problem) out.push({ text: PROBLEM_WORDS[p.problem], tone: p.problem === "lowPaper" || p.problem === "lowToner" ? "quiet" : "look" });
  if (p.jobs) out.push({ text: p.stuck ? `${jobsWords(p.stuck)} stuck` : `${jobsWords(p.jobs)} waiting`, tone: p.stuck ? "look" : "quiet" });
  out.push({ text: p.shared ? "Shared from another PC" : PORT_WORDS[p.port], tone: "quiet" });
  return out;
}

/** What to try for an offline or broken printer that Rig can't fix from here. */
export function printerSteps(p: Printer): string[] | null {
  if (p.builtIn) return null;
  if (p.state === "offline") {
    return p.port === "network"
      ? ["Check the printer is on and its screen shows no error.", "Check it's on the same Wi-Fi or network as this PC: its own menu shows the network it's on.", "Turn the printer off and on again, wait a minute, then look here again."]
      : ["Check the printer is on and the USB cable is in at both ends.", "Try another USB port on the PC, then look here again."];
  }
  if (p.state === "paused") return ["Open Settings, Bluetooth & devices, Printers & scanners, pick the printer, Open print queue, then Printer, and untick Pause printing."];
  if (p.problem === "jammed" || p.problem === "doorOpen" || p.problem === "noPaper" || p.problem === "noToner" || p.problem === "service" || p.problem === "binFull" || p.state === "error") return ["Fix it on the printer itself: its screen or lights say what it needs. Jobs print once it's ready."];
  return null;
}

// ----- The ops -----

export type PrinterAction = "default" | "testPage";
export type PrinterAdminAction = "clearJobs" | "remove";

export interface PrinterOp { name: "printer"; printer: string; action: PrinterAction }
export interface PrinterAdminOp { name: "printerAdmin"; printer: string; action: PrinterAdminAction }

export const PRINTER_WORDS = {
  default: {
    title: (n: string) => `Make ${n} the default printer`,
    done: "Changed the default printer",
    does: (n: string) => `Makes ${n} the printer apps pick first. Windows stops picking the default itself, since it would change it back at your next print.`,
    why: "Rig noted the default printer and whether Windows picks it, and puts both back exactly on Undo.",
  },
  testPage: {
    title: (n: string) => `Print a test page on ${n}`,
    done: "Printed a test page",
    does: (n: string) => `Has Windows print its test page on ${n}: one page with the printer's name and driver, to check it prints.`,
    why: "Prints one page. Nothing on the PC changes, so there's nothing to undo.",
  },
  clearJobs: {
    title: (n: string) => `Clear stuck jobs on ${n}`,
    done: "Cleared stuck print jobs",
    does: (n: string) => `Cancels every job waiting at ${n}. If Windows holds on to them, Rig restarts Windows' print service and deletes only those waiting files.`,
    why: "The jobs are cancelled and can't come back: print them again from their app. Nothing else changes.",
  },
  remove: {
    title: (n: string) => `Remove ${n}`,
    done: "Removed a printer",
    does: (n: string) => `Removes ${n} from Windows, with any jobs waiting at it. Its driver stays, so adding it again is quick.`,
    why: "Rig can't add it back: add it again from Settings, Bluetooth & devices, Printers & scanners, Add device.",
  },
} as const;

/** Printers Windows comes with, which Rig won't remove: they're turned off in Windows features instead. */
export const BUILT_IN_PRINTERS = /^(microsoft print to pdf|microsoft xps document writer|onenote( \(desktop\)| for windows 10)?|send to onenote( 20\d\d)?|fax)$/i;

function canonicalPrinter(raw: Record<string, unknown>): PrinterOp | string {
  const printer = printerName(raw.printer);
  if (!printer) return "printer must be the printer's name, as the devices read gives it.";
  if (raw.action !== "default" && raw.action !== "testPage") return "action must be default or testPage.";
  return { name: "printer", printer, action: raw.action };
}

function canonicalAdmin(raw: Record<string, unknown>): PrinterAdminOp | string {
  const printer = printerName(raw.printer);
  if (!printer) return "printer must be the printer's name, as the devices read gives it.";
  if (raw.action !== "clearJobs" && raw.action !== "remove") return "action must be clearJobs or remove.";
  return { name: "printerAdmin", printer, action: raw.action };
}

// ----- What the helper reads before and after (Printers.cs Preview), one line each -----

/** "Default: HP OfficeJet | Windows picks: on | Picked: Canon TS6420 (Ready)" */
export function defaultLine(line: string | undefined): { default: string; windowsPicks: boolean; picked: string } | null {
  const m = /^Default: (.*) \| Windows picks: (on|off) \| Picked: (.*)$/.exec(line?.trim() ?? "");
  return m ? { default: m[1], windowsPicks: m[2] === "on", picked: m[3].replace(/ \([^()]*\)$/, "") } : null;
}

/** "HP OfficeJet: 3 jobs waiting", "HP OfficeJet: removed": the number waiting, or null when it's gone or unread. */
export function jobsLine(line: string | undefined): number | null {
  const m = /: (\d+) jobs? waiting/.exec(line ?? "");
  return m ? Number(m[1]) : null;
}

export const removedLine = (line: string | undefined) => /: not installed$/.test(line?.trim() ?? "");

function printerRows(op: PrinterOp, before?: string, after?: string): [string, string, string][] {
  if (op.action === "testPage") return [];
  const b = defaultLine(before), a = defaultLine(after);
  const out: [string, string, string][] = [["Default printer", b?.default ?? "As it is now", a?.default ?? op.printer]];
  if (!b || b.windowsPicks || (a && a.windowsPicks)) out.push(["Windows picks the default", b ? (b.windowsPicks ? "On" : "Off") : "As it is now", a ? (a.windowsPicks ? "On" : "Off") : "Off"]);
  return out;
}

function adminRows(op: PrinterAdminOp, before?: string, after?: string): [string, string, string][] {
  if (op.action === "clearJobs") {
    const b = jobsLine(before), a = jobsLine(after);
    return [["Jobs waiting", b === null ? "As it is now" : String(b), after === undefined ? "0" : a === null ? "0" : String(a)]];
  }
  return [["Printer", before === undefined ? "As it is now" : removedLine(before) ? "Not installed" : "Installed", after === undefined ? "Removed" : removedLine(after) ? "Removed" : "Still there"]];
}

export const printerRule: NativeRule<PrinterOp> = {
  canonical: canonicalPrinter,
  tier: () => 1,
  reasons: (op) => [PRINTER_WORDS[op.action].why],
  title: (op) => PRINTER_WORDS[op.action].done,
  rows: printerRows,
};

export const printerAdminRule: NativeRule<PrinterAdminOp> = {
  canonical: canonicalAdmin,
  tier: (op) => (op.action === "clearJobs" ? 2 : 3),
  admin: true,
  reasons: (op) => [PRINTER_WORDS[op.action].why],
  title: (op) => PRINTER_WORDS[op.action].done,
  refusal: (op) => (op.action === "remove" && BUILT_IN_PRINTERS.test(op.printer)
    ? { why: "refused", refused: `${op.printer} comes with Windows, so Rig doesn't remove it. Turn it off in Windows features instead.` }
    : op.action === "remove" && op.printer.startsWith("\\\\")
      ? { why: "refused", refused: "This printer is shared from another PC. Remove it in Settings, Bluetooth & devices, Printers & scanners." }
      : undefined),
  rows: adminRows,
};
