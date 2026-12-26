// An error code someone pasted, in plain words with what to do: Windows' own codes (0x80070005), a blue screen's stop
// code (0x116 or VIDEO_TDR_FAILURE) and Device Manager's ("code 43"). The meanings are Microsoft's own names for each
// (learn.microsoft.com, Windows Update error reference and System Error Codes); what to do is the repair Rig has for it.

import { stopCodes, type StopGroup } from "./diagnose";
import { problemWords } from "./devices";
import { stepsFor } from "./helpSteps";
import type { HelpLink, IssueStep, PC } from "./model";

type Group = "update" | "files" | "online" | "space" | "drive" | "access" | "busy" | "upgrade" | "app" | "activation" | "printer" | "graphics";

const link = (label: string, go: HelpLink["go"], more: Partial<HelpLink> = {}): HelpLink => ({ label, go, ...more });
const repair: IssueStep = { id: "repair", title: "Have Windows repair its own files", detail: "Repair the store first, then the system files. Nothing of yours changes.", open: link("Repair Windows", "safety", { detail: "repair" }) };
const reset: IssueStep = { id: "reset", title: "Reset Windows Update", detail: "It clears what's half downloaded and starts it fresh.", open: link("Repair Windows", "safety", { detail: "repair" }) };
const again: IssueStep = { id: "again", title: "Check for updates again", detail: "Restart first. Half the time that's enough.", open: link("See Windows Update", "safety", { detail: "updates" }) };
const net: IssueStep = { id: "net", title: "Check the connection", detail: "Rig checks the PC, the router and the internet in turn.", open: { label: "Check now", dialog: "netCheck" } };
const space: IssueStep = { id: "space", title: "Make room on the drive", detail: "Windows wants about 20 GB free for a big update.", open: link("Free up space", "pc", { part: "ssd", tab: "drives" }) };
const drivers: IssueStep = { id: "drivers", title: "Update or remove the driver in the way", detail: "Graphics, storage and antivirus drivers are the usual ones. Unplug USB devices you don't need too.", open: link("See the drivers", "devices", { detail: "drivers" }) };

const STEPS: Record<Group, IssueStep[]> = {
  update: [again, reset, repair],
  files: [repair, again],
  online: [net, { id: "clock", title: "Check the date and time", detail: "A clock that's wrong makes safe connections fail. Open Settings, Time & language, and choose Sync now." }, again],
  space: [space, again],
  drive: [
    { id: "drive", title: "Check the drive's health", detail: "This one means Windows couldn't read or write part of a drive.", open: link("See your drives", "pc", { part: "ssd", tab: "drives" }) },
    { id: "backup", title: "Back up what matters", detail: "Before trying anything else with that drive.", open: link("See your backup", "safety", { detail: "backup" }) },
    { id: "cable", title: "Try another cable or port", detail: "For a USB or SATA drive, a loose cable does this too." },
  ],
  access: [
    { id: "admin", title: "Try it as administrator", detail: "Right-click the app and choose Run as administrator." },
    { id: "folder", title: "Take the folder back", detail: "If it's a folder from an old drive or PC, Rig can give you access to it.", open: link("Fix folder access", "apps") },
    reset,
  ],
  busy: [{ id: "close", title: "Close what's using it", detail: "Another program has the file open. A restart closes them all.", open: link("See what's running", "running") }, again],
  upgrade: [drivers, space, again],
  app: [
    { id: "app", title: "Update or repair the app", detail: "Its own launcher usually has Verify or Repair.", open: link("Check for app updates", "apps") },
    { id: "runtimes", title: "Put Microsoft's runtimes in again", detail: "Many games need the Visual C++ ones, the x86 and x64 both, from Microsoft's own page." },
    repair,
  ],
  activation: [
    { id: "trouble", title: "Run Windows' own activation check", detail: "Open Settings, System, Activation and choose Troubleshoot. After a new motherboard, pick I changed hardware on this device recently." },
    net,
  ],
  graphics: [
    { id: "driver", title: "Put the graphics driver in fresh", detail: "Or go back to the one before, if this began after an update.", open: link("See the graphics card", "pc", { part: "gpu", tab: "specs" }) },
    { id: "clock", title: "Take off any overclock", detail: "Set the card back to how it came. A power limit that's raised counts too." },
    { id: "heat", title: "Look at how hot it gets", detail: "Rig shows the card's temperature while the game ran.", open: link("See the readings", "logs") },
  ],
  printer: [{ id: "printer", title: "Look at the printer", detail: "Rig shows each printer, its driver and a stuck queue.", open: link("See printers", "devices", { detail: "printers" }) }, again],
};

/** Windows' codes by number: what each says, and the kind of fix it needs. */
const CODES: Record<number, [string, Group]> = {
  0x80070002: ["Windows couldn't find a file it needs", "update"],
  0x80070003: ["Windows couldn't find a folder it needs", "update"],
  0x80070005: ["Windows was refused access", "access"],
  0x8007000d: ["A file Windows needs is damaged", "files"],
  0x8007000e: ["Windows ran out of memory for it", "busy"],
  0x80070017: ["Windows couldn't read part of a drive or disc", "drive"],
  0x80070020: ["Another program is using the file", "busy"],
  0x80070057: ["Windows was given something it can't use", "update"],
  0x80070070: ["There isn't enough free space", "space"],
  0x80070422: ["A Windows service it needs is turned off", "update"],
  0x8007045d: ["A drive or device gave an error while Windows used it", "drive"],
  0x80070490: ["Part of Windows' own files is missing", "files"],
  0x80070643: ["An update's installer failed", "update"],
  0x80004005: ["Something failed, and Windows doesn't say what", "update"],
  0x80073712: ["Windows' own store of files is damaged", "files"],
  0x800f081f: ["Windows couldn't find the files to repair or add this", "files"],
  0x800f0831: ["An earlier update this one needs is missing", "files"],
  0x800f0922: ["An update couldn't finish, often for lack of room or a lost connection", "space"],
  0x80240017: ["The update isn't for this PC", "update"],
  0x80240022: ["Every update in the batch failed", "update"],
  0x80240034: ["The update didn't finish downloading", "update"],
  0x8024402c: ["Windows Update couldn't find its server", "online"],
  0x80072ee2: ["The connection took too long", "online"],
  0x80072ee7: ["Windows couldn't find the server", "online"],
  0x80072efd: ["Windows couldn't connect to the server", "online"],
  0x80072f8f: ["The safe connection failed, most often because the clock is wrong", "online"],
  0x80131500: ["The Microsoft Store couldn't connect", "online"],
  0xc1900101: ["A driver stopped the Windows upgrade", "upgrade"],
  0xc1900200: ["This PC doesn't meet what the Windows version needs", "upgrade"],
  0xc1900208: ["An app that doesn't work with the new Windows version is in the way", "upgrade"],
  0xc0000005: ["The app touched memory it isn't allowed to, and crashed", "app"],
  0xc000007b: ["The app and one of the files it loads don't match", "app"],
  0xc0000142: ["A file the app needs didn't start", "app"],
  0xc0000409: ["The app stopped itself after its memory was damaged", "app"],
  0xc004c003: ["Microsoft's server didn't accept this Windows key", "activation"],
  0xc004f034: ["Windows has no valid key", "activation"],
  0xc004f074: ["Windows couldn't reach the server that activates it", "activation"],
  0xc004f211: ["Windows was activated on other hardware", "activation"],
  0x803f7001: ["Windows has no valid license on this PC", "activation"],
  0xef: ["A part of Windows it can't run without stopped, so it crashed", "files"],
  0x887a0005: ["The graphics card stopped answering, or its driver restarted", "graphics"],
  0x887a0006: ["The graphics card froze on what the app sent it", "graphics"],
  0x887a0007: ["The graphics driver restarted while the app was using it", "graphics"],
  0x11b: ["Windows couldn't connect to a shared printer", "printer"],
  0x709: ["Windows couldn't use or set that printer", "printer"],
};

/** The names people paste for some of those codes. The blue screens' own names are in stopCodes. */
const NAMES: Record<string, number> = { CRITICAL_PROCESS_DIED: 0xef, DXGI_ERROR_DEVICE_REMOVED: 0x887a0005, DXGI_ERROR_DEVICE_HUNG: 0x887a0006, DXGI_ERROR_DEVICE_RESET: 0x887a0007 };

const POINTS: Record<StopGroup, string> = {
  hardware: "It points at the hardware: an overclock or memory speed that isn't steady, or a failing part.",
  memory: "It points at memory, or a driver that damaged what's in it.",
  graphics: "It points at the graphics driver or the card.",
  storage: "It points at a drive Windows reads from.",
  driver: "It points at a driver.",
};

/** A code in plain words, with what to do. */
export interface CodeHelp { id: string; code: string; title: string; body: string; steps: IssueStep[]; known: boolean; ask: string }

const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;

/** The code in what someone typed or pasted, whichever kind it is, or null when there's none. */
export function codeIn(q: string): string | null {
  const said = q.replace(/[\s-]+/g, "_").replace(/^_+|_+$/g, "");
  // The longest name in it: "Stop code: DRIVER_IRQL_NOT_LESS_OR_EQUAL" also holds IRQL_NOT_LESS_OR_EQUAL.
  const [name, id] = [...Object.entries(stopCodes).map(([n, c]) => [c.name, `stop:${hex(Number(n))}`] as const), ...Object.entries(NAMES).map(([w, n]) => [w, `win:${hex(n)}`] as const)]
    .filter(([w]) => new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`, "i").test(said)).sort((a, b) => b[0].length - a[0].length)[0] ?? [];
  if (name && id) return id;
  const h = /\b0x([0-9a-f]{1,8})\b/i.exec(q) ?? /\b([89ac][0-9a-f]{7})\b/i.exec(q);
  if (h) {
    const n = parseInt(h[1], 16);
    if (/\b(stop|bug ?check|blue ?screen|bsod)\b/i.test(q) ? n in stopCodes : !(n in CODES) && n in stopCodes) return `stop:${hex(n)}`;
    return n ? `win:${hex(n)}` : null;
  }
  const d = /\bcode\s*:?\s*#?(\d{1,2})\b/i.exec(q);
  return d && +d[1] > 0 ? `device:${+d[1]}` : null;
}

/** What a code from codeIn means here. */
export function codeHelp(id: string, pc: Parameters<typeof stepsFor>[1] & Pick<PC, "kind">): CodeHelp | null {
  const [kind, raw] = id.split(":");
  if (kind === "device") {
    const n = Number(raw), w = problemWords(n);
    return { id, code: `Code ${n}`, known: w.known, title: `Code ${n}: a device ${w.short}`, body: `Device Manager gives this code. ${w.why}`,
      steps: [{ id: "fix", title: "Find the device", detail: w.fix, open: link("See devices", "devices") }, { id: "driver", title: "Try its other driver", detail: "Rig can restart it, put its driver in again, or go back to the one before.", open: link("See the drivers", "devices", { detail: "drivers" }) }],
      ask: `Device Manager shows code ${n} for a device. What does it mean and how do I fix it?` };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (kind === "stop") {
    const c = stopCodes[n];
    if (!c) return null;
    return { id, code: hex(n), known: true, title: `${hex(n)}: a blue screen`, body: `Windows calls it ${c.name}. ${POINTS[c.points]}`, steps: stepsFor({ id: "crashes", hint: { points: c.points } }, pc), ask: `Windows crashed with ${hex(n)} (${c.name}). What's causing it?` };
  }
  const c = CODES[n];
  if (!c) return { id, code: hex(n), known: false, title: `Rig doesn't know ${hex(n)}`, body: "It isn't one of the codes Rig has words for. What you were doing when it came up says the most.", steps: [again, repair], ask: `Windows shows error ${hex(n)}. What does it mean and how do I fix it?` };
  return { id, code: hex(n), known: true, title: `${hex(n)}: ${c[0][0].toLowerCase()}${c[0].slice(1)}`.replace(": windows", ": Windows").replace(": microsoft", ": Microsoft"), body: "", steps: STEPS[c[1]], ask: `Windows shows error ${hex(n)}: ${c[0].toLowerCase()}. How do I fix it?` };
}
