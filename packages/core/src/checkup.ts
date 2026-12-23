// Security check-up, on the Safety tab: "Do I have a virus?", "pop-ups keep appearing", "my browser opens weird sites".
// One verdict at the top, then six tiles, each opening its own list:
//   Virus protection   Microsoft Defender's state, when it last scanned, and Scan now (the native op `defenderScan`)
//   Found before       what Defender found, when, and what it did about it (quarantined, removed, allowed, couldn't)
//   Starts by itself   services, scheduled tasks, Run entries and the Startup folders that aren't Windows' own, with who
//                      signed each file; one with no valid signature, or that runs from a temp or downloads folder, is flagged
//   Hosts file         Windows' own, or each extra line with where it sends the name; a line that sends a well-known site
//                      somewhere else is flagged red. Rig never writes the hosts file: putting it back is steps for the person
//   Browser extensions by browser, with each one's name and what it may do, read from the extension's own manifest in the
//                      profile folder (never the browser's settings); one from outside the store that can read every site
//                      is flagged
//   Camera and microphone  the apps Windows recorded using each, and when; one using it now says so
//
// The read is the helper's own (`step.checkup`, helper/RigHelper/Checkup.cs), with admin rights, since Defender's threat
// history and the hosts file need them. Everything is judged here, so the app, the demo and the tests agree.

import type { HelperStep, NativeRule } from "./change";
import { taskCommand } from "./shorthands/task";
import type { DiffRow } from "./model";

// ----- The helper's read -----

export interface DefenderRaw {
  /** Defender's real-time protection. */
  realTime?: boolean;
  /** "Normal" when Defender is the antivirus in charge, "Passive Mode" when another one is. */
  mode?: string;
  quickScanAt?: number;
  fullScanAt?: number;
  signatureUpdatedAt?: number;
}

export interface ThreatRaw {
  name: string;
  /** Defender's SeverityID: 1 low, 2 moderate, 4 high, 5 severe. */
  severity?: number;
  /** Defender's ThreatStatusID for the newest detection. */
  status?: number;
  /** When it was first found, and when what Defender did last changed. */
  at?: number;
  changedAt?: number;
  /** The first file or place it was found in. */
  where?: string;
  /** Defender still counts it as active. */
  active?: boolean;
}

export type AutorunKind = "service" | "task" | "run" | "startup";

export interface AutorunRaw {
  kind: AutorunKind;
  name: string;
  /** The program it starts. */
  path?: string;
  /** Who validly signed that program. Missing: no valid signature, or the file wasn't found. */
  signer?: string;
  /** The program's file is missing. */
  gone?: boolean;
  /** For you only (the person's own Run key or Startup folder) or for everyone on the PC. */
  scope?: "you" | "pc";
}

export interface ExtensionRaw {
  browser: string;
  id: string;
  name: string;
  version?: string;
  permissions?: string[];
  /** It updates from the browser's own store (its manifest's update address is the store's). */
  store?: boolean;
}

export interface PrivacyRaw {
  what: "camera" | "microphone";
  /** A Store app's package name, or a program's path with # for \ as Windows keeps it. */
  app: string;
  packaged?: boolean;
  lastUsedAt?: number;
  /** Windows says it's using it now. */
  inUse?: boolean;
}

/** What `step.checkup` answers. A part missing (or null) wasn't read. */
export interface CheckupRaw {
  defender?: DefenderRaw | null;
  threats?: ThreatRaw[] | null;
  autoruns?: AutorunRaw[] | null;
  /** The hosts file's text, at most 64 KB. */
  hosts?: string | null;
  extensions?: ExtensionRaw[] | null;
  privacy?: PrivacyRaw[] | null;
}

// ----- What the tab shows -----

export type Tone = "ok" | "look" | "bad" | "quiet";

export interface Threat {
  name: string;
  severity: string;
  /** What Defender did, in a few words, and whether it's dealt with. */
  did: string;
  tone: Tone;
  at?: number;
  where?: string;
}

export interface Autorun {
  kind: AutorunKind;
  name: string;
  path?: string;
  signer?: string;
  microsoft: boolean;
  /** Why it's flagged, or null. */
  flag: string | null;
  scope?: "you" | "pc";
  /** One of Rig's own two programs, which aren't signed: what it does. */
  own?: string;
  /** The program it starts isn't on the PC any more, so it does nothing. */
  gone?: true;
}

export type HostKind = "blocks" | "local" | "sends";
export interface HostLine { names: string[]; to: string; kind: HostKind; tone: Tone; /** What the line does, in a few words. */ says: string }

export interface Extension { browser: string; id: string; name: string; version?: string; can: string[]; store: boolean; flag: string | null }

export interface DeviceUse { app: string; lastUsedAt?: number; inUse: boolean }

export interface CheckupTile { id: "defender" | "threats" | "autoruns" | "hosts" | "extensions" | "privacy"; label: string; value: string; tone: Tone }

export interface CheckupView {
  verdict: { tone: Tone; head: string; line: string };
  tiles: CheckupTile[];
  defender: { state: "on" | "off" | "passive" | "unknown"; quickScanAt?: number; fullScanAt?: number };
  threats: Threat[] | null;
  autoruns: Autorun[] | null;
  hosts: { state: "default" | "changed" | "unread"; lines: HostLine[] };
  extensions: Extension[] | null;
  privacy: { camera: DeviceUse[]; microphone: DeviceUse[] } | null;
}

const text = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const time = (v: unknown, now: number) => (typeof v === "number" && Number.isFinite(v) && v > 946684800000 && v <= now + 864e5 ? v : undefined);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const DAY = 864e5;

// ----- Threats -----

const SEVERITY: Record<number, string> = { 1: "Low", 2: "Moderate", 4: "High", 5: "Severe" };
/** Defender's ThreatStatusID: what it did, and whether that leaves the PC safe. */
const STATUS: Record<number, [string, Tone]> = {
  1: ["Found, not dealt with yet", "bad"],
  2: ["Cleaned", "ok"],
  3: ["Quarantined", "ok"],
  4: ["Removed", "ok"],
  5: ["Allowed by you", "look"],
  6: ["Blocked", "ok"],
  102: ["Couldn't quarantine it", "bad"],
  103: ["Couldn't remove it", "bad"],
  104: ["Couldn't allow it", "look"],
  105: ["Left alone", "look"],
  107: ["Couldn't block it", "bad"],
};

export function threatOf(t: ThreatRaw, now: number): Threat | null {
  const name = text(t.name, 100);
  if (!name) return null;
  const [did, tone] = STATUS[t.status ?? -1] ?? (t.active ? ["Still active", "bad" as Tone] : ["Not known", "look" as Tone]);
  const at = time(t.changedAt, now) ?? time(t.at, now);
  const where = text(t.where, 200);
  return { name, severity: SEVERITY[t.severity ?? -1] ?? "Unknown", did: t.active && tone === "ok" ? `${did}, but still active` : did, tone: t.active && tone === "ok" ? "bad" : tone, ...(at ? { at } : {}), ...(where ? { where } : {}) };
}

// ----- Starts by itself -----

const MS_SIGNER = /^Microsoft (Windows|Corporation)\b/i;
/** Places a program that starts by itself shouldn't normally live: temp, downloads, the public profile. */
const ODD_PLACE = /\\(Temp|Tmp|Downloads|Users\\Public|AppData\\Local\\Temp)\\/i;

/** Rig's own two programs that start by themselves, in Program Files, where only an admin can put or change one (RecorderSetup.cs, HelperTask.cs). */
const RIGS_OWN: { kind: AutorunKind; path: RegExp; name: string; does: string }[] = [
  { kind: "service", path: /^[A-Z]:\\Program Files\\Rig\\Recorder\\RigRecorder\.exe$/i, name: "Rig background recorder", does: "Rig's own. It keeps temperatures and events while Rig is closed." },
  { kind: "task", path: /^[A-Z]:\\Program Files\\Rig\\Helper\\RigHelper\.exe$/i, name: "Rig's helper", does: "Rig's own. It reads sensors, and runs only when Rig opens." },
];

export function autorunOf(a: AutorunRaw): Autorun | null {
  const name = text(a.name, 120);
  if (!name || !["service", "task", "run", "startup"].includes(a.kind)) return null;
  const path = text(a.path, 260) || undefined, signer = text(a.signer, 80) || undefined;
  const microsoft = !!signer && MS_SIGNER.test(signer);
  const own = a.gone ? undefined : RIGS_OWN.find((o) => o.kind === a.kind && path !== undefined && o.path.test(path));
  if (own) return { kind: a.kind, name: own.name, path, ...(signer ? { signer } : {}), microsoft: false, flag: null, own: own.does, ...(a.scope ? { scope: a.scope } : {}) };
  const flag = a.gone ? "Its program is gone" : !signer ? (path && ODD_PLACE.test(path) ? "Not signed, and runs from a temporary or downloads folder" : "No valid signature") : path && ODD_PLACE.test(path) ? "Runs from a temporary or downloads folder" : null;
  return { kind: a.kind, name, ...(path ? { path } : {}), ...(signer ? { signer } : {}), microsoft, flag, ...(a.gone ? { gone: true as const } : {}), ...(a.scope ? { scope: a.scope } : {}) };
}

/** Turning off a scheduled task whose program is gone, which undo turns back on. Null where Rig can't: not a task, or one it leaves alone. */
export function goneTaskStep(a: Autorun): HelperStep | null {
  // The helper cuts a very long name, and a cut one could be another task's.
  if (!a.gone || a.kind !== "task" || a.name.length >= 120) return null;
  const cmd = taskCommand({ path: `\\${a.name}`, enabled: false });
  return typeof cmd === "string" ? null : { kind: "command", cmd };
}

export const AUTORUN_KIND_WORDS: Record<AutorunKind, string> = { service: "Service", task: "Scheduled task", run: "Run at sign-in", startup: "Startup folder" };

// ----- Hosts file -----

/** Sites people log in to or get updates from: one sent somewhere else is how a hijack looks. */
const WELL_KNOWN = /(^|\.)(microsoft|windowsupdate|windows|live|office|office365|outlook|bing|msn|google|gstatic|youtube|gmail|apple|icloud|amazon|paypal|facebook|instagram|whatsapp|twitter|x|netflix|steampowered|steamcommunity|epicgames|discord|github|bankofamerica|chase|wellsfargo|citi|hsbc|barclays|santander|mcafee|norton|avast|kaspersky|malwarebytes|bitdefender|eset)\.(com|net|org|co\.uk|me)$/i;
const BLOCK_TO = /^(0\.0\.0\.0|127(\.\d{1,3}){3}|::1?|0:0:0:0:0:0:0:[01])$/;
const LOCAL_TO = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|f[cd][0-9a-f]{2}:.*|fe80:.*)$/i;
const IP = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]{2,39})$/i;
const NAME = /^[a-z0-9_.*-]{1,253}$/i;

/** The lines in a hosts file that do something, each judged. Comments and blank lines, and localhost itself, are Windows' own. */
export function parseHosts(content: string): HostLine[] {
  const out: HostLine[] = [];
  for (const raw of content.replace(/\r/g, "").split("\n").slice(0, 2000)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const [to, ...rest] = line.split(/\s+/);
    const names = rest.filter((n) => NAME.test(n)).map((n) => n.toLowerCase()).filter((n) => n !== "localhost");
    if (!IP.test(to) || !names.length) continue;
    if (BLOCK_TO.test(to)) {
      const known = names.some((n) => WELL_KNOWN.test(n));
      out.push({ names, to, kind: "blocks", tone: known ? "look" : "quiet", says: known ? `Blocks ${names.length === 1 ? "a site" : "sites"} Windows or your apps may need` : `Blocks ${names.length === 1 ? "this name" : "these names"}` });
    } else if (LOCAL_TO.test(to)) {
      const known = names.some((n) => WELL_KNOWN.test(n));
      out.push({ names, to, kind: "local", tone: known ? "bad" : "quiet", says: known ? `Sends a well-known site to a device on your network` : `Points to a device on your network` });
    } else {
      const known = names.some((n) => WELL_KNOWN.test(n));
      out.push({ names, to, kind: "sends", tone: known ? "bad" : "look", says: known ? "Sends a well-known site somewhere else" : "Sends this name to another address" });
    }
  }
  return out.slice(0, 200);
}

/** Steps to put the hosts file back to Windows' own, since Rig never writes it. */
export const HOSTS_STEPS: readonly string[] = [
  "Open Start, type Notepad, right-click it and choose Run as administrator.",
  "In Notepad choose File, Open, and open C:\\Windows\\System32\\drivers\\etc\\hosts (set the file type to All files).",
  "Delete every line that doesn't start with #, then save.",
  "If Defender or another app put a line back, run a full scan from this card.",
];

// ----- Browser extensions -----

const PERMISSION_WORDS: [RegExp, string][] = [
  [/^(<all_urls>|\*:\/\/\*\/\*|https?:\/\/\*\/\*)$/, "Reads and changes every site"],
  [/^(tabs|history|webNavigation|topSites)$/, "Sees what you browse"],
  [/^cookies$/, "Reads your cookies"],
  [/^proxy$/, "Can route your traffic"],
  [/^(webRequest|webRequestBlocking|declarativeNetRequest\w*)$/, "Can change or block web traffic"],
  [/^nativeMessaging$/, "Talks to programs on this PC"],
  [/^management$/, "Manages your other extensions"],
  [/^debugger$/, "Can take over pages"],
  [/^downloads$/, "Manages your downloads"],
  [/^(clipboardRead)$/, "Reads your clipboard"],
  [/^geolocation$/, "Knows your location"],
  [/^(search|searchProvider)$/, "Changes your search"],
];
const BROAD = /^(<all_urls>|\*:\/\/\*\/\*|https?:\/\/\*\/\*)$/;

export function extensionOf(x: ExtensionRaw): Extension | null {
  const name = text(x.name, 80), id = text(x.id, 80), browser = text(x.browser, 20);
  if (!name || !id || !browser) return null;
  const perms = (Array.isArray(x.permissions) ? x.permissions : []).map((p) => text(p, 80)).filter(Boolean).slice(0, 60);
  const can = [...new Set(perms.map((p) => PERMISSION_WORDS.find(([re]) => re.test(p))?.[1]).filter((w): w is string => !!w))];
  const broad = perms.some((p) => BROAD.test(p));
  const store = x.store === true;
  const flag = !store && broad ? "Not from the store, and reads every site" : !store && perms.includes("proxy") ? "Not from the store, and can route your traffic" : null;
  const version = text(x.version, 30);
  return { browser, id, name, ...(version ? { version } : {}), can, store, flag };
}

// ----- Camera and microphone -----

/** "Microsoft.WindowsCamera_8wekyb3d8bbwe" is Windows Camera; "C:#Program Files#Zoom#bin#Zoom.exe" is Zoom.exe. */
export function privacyAppName(app: string, packaged: boolean): string {
  const a = text(app, 300);
  if (!packaged) return a.split(/[#\\/]/).pop() || a;
  const name = a.replace(/_[a-z0-9]{13}$/i, "").split(".").pop() ?? a;
  return name.replace(/([a-z])([A-Z])/g, "$1 $2");
}

function uses(list: PrivacyRaw[], what: "camera" | "microphone", now: number): DeviceUse[] {
  const out = new Map<string, DeviceUse>();
  for (const p of list) {
    if (p.what !== what || !text(p.app)) continue;
    const app = privacyAppName(p.app, p.packaged === true);
    const lastUsedAt = time(p.lastUsedAt, now);
    const was = out.get(app);
    if (was && (was.lastUsedAt ?? 0) >= (lastUsedAt ?? 0) && !p.inUse) continue;
    out.set(app, { app, ...(lastUsedAt ? { lastUsedAt } : {}), inUse: p.inUse === true || was?.inUse === true });
  }
  return [...out.values()].sort((a, b) => Number(b.inUse) - Number(a.inUse) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0)).slice(0, 30);
}

// ----- The verdict -----

/** When Defender last scanned, quick or full, whichever was later. */
export const lastScanAt = (d: { quickScanAt?: number; fullScanAt?: number }): number | undefined => Math.max(d.quickScanAt ?? 0, d.fullScanAt ?? 0) || undefined;

/** "today", "yesterday", "3 days ago", "on Nov 2". */
export function dayAgo(t: number, now: number): string {
  const mid = (x: number) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((mid(now) - mid(t)) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return `on ${new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

export function checkupView(raw: CheckupRaw | null | undefined, now = Date.now()): CheckupView {
  const r = raw ?? {};
  const d = r.defender ?? null;
  const quickScanAt = time(d?.quickScanAt, now), fullScanAt = time(d?.fullScanAt, now);
  const passive = !!d?.mode && !/^normal/i.test(d.mode);
  const state: CheckupView["defender"]["state"] = !d ? "unknown" : passive ? "passive" : d.realTime === false ? "off" : d.realTime === true ? "on" : "unknown";
  const threats = Array.isArray(r.threats) ? r.threats.map((t) => threatOf(t, now)).filter((t): t is Threat => !!t).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)) : null;
  const autoruns = Array.isArray(r.autoruns) ? r.autoruns.map(autorunOf).filter((a): a is Autorun => !!a).sort((a, b) => Number(!!b.flag) - Number(!!a.flag) || Number(a.microsoft) - Number(b.microsoft) || a.name.localeCompare(b.name)) : null;
  const hostLines = typeof r.hosts === "string" ? parseHosts(r.hosts) : [];
  const hosts: CheckupView["hosts"] = { state: typeof r.hosts !== "string" ? "unread" : hostLines.length ? "changed" : "default", lines: hostLines };
  const extensions = Array.isArray(r.extensions) ? r.extensions.map(extensionOf).filter((x): x is Extension => !!x).sort((a, b) => Number(!!b.flag) - Number(!!a.flag) || a.browser.localeCompare(b.browser) || a.name.localeCompare(b.name)) : null;
  const privacy = Array.isArray(r.privacy) ? { camera: uses(r.privacy, "camera", now), microphone: uses(r.privacy, "microphone", now) } : null;

  const lastScan = lastScanAt({ quickScanAt, fullScanAt });
  const openThreats = threats?.filter((t) => t.tone === "bad") ?? [];
  const recent = threats?.filter((t) => t.at != null && now - t.at <= 30 * DAY) ?? [];
  const oddStarts = autoruns?.filter((a) => a.flag && !a.microsoft) ?? [];
  const goneStarts = oddStarts.filter((a) => a.gone), unsure = oddStarts.filter((a) => !a.gone);
  const badHosts = hostLines.filter((h) => h.tone === "bad"), lookHosts = hostLines.filter((h) => h.tone === "look");
  const oddExtensions = extensions?.filter((x) => x.flag) ?? [];
  const live = privacy ? [...privacy.camera, ...privacy.microphone].filter((u) => u.inUse) : [];

  const tiles: CheckupTile[] = [
    {
      id: "defender", label: "Virus protection",
      value: state === "on" ? (lastScan ? `On · scanned ${dayAgo(lastScan, now)}` : "On · never scanned") : state === "off" ? "Real-time protection off" : state === "passive" ? "Another antivirus is in charge" : "Not read",
      tone: state === "on" ? (lastScan && now - lastScan <= 14 * DAY ? "ok" : "look") : state === "off" ? "bad" : "quiet",
    },
    {
      id: "threats", label: "Found before",
      value: !threats ? "Not read" : openThreats.length ? `${plural(openThreats.length, "threat")} not dealt with` : threats.length ? `${plural(threats.length, "threat")}, all dealt with` : "Nothing",
      tone: !threats ? "quiet" : openThreats.length ? "bad" : threats.some((t) => t.tone === "look") ? "look" : "ok",
    },
    {
      id: "autoruns", label: "Starts by itself",
      value: !autoruns ? "Not read" : `${plural(autoruns.filter((a) => !a.microsoft).length, "app")}${oddStarts.length ? ` · ${oddStarts.length} to look at` : ""}`,
      tone: !autoruns ? "quiet" : oddStarts.length ? "look" : "ok",
    },
    {
      id: "hosts", label: "Hosts file",
      value: hosts.state === "unread" ? "Not read" : hosts.state === "default" ? "Windows' own" : plural(hostLines.length, "extra line"),
      tone: hosts.state === "unread" ? "quiet" : badHosts.length ? "bad" : lookHosts.length ? "look" : "ok",
    },
    {
      id: "extensions", label: "Browser extensions",
      value: !extensions ? "Not read" : `${extensions.length}${oddExtensions.length ? ` · ${oddExtensions.length} to look at` : ""}`,
      tone: !extensions ? "quiet" : oddExtensions.length ? "look" : "ok",
    },
    {
      id: "privacy", label: "Camera and microphone",
      value: !privacy ? "Not read" : live.length ? `In use now by ${live[0].app}` : (() => {
        const last = [...privacy.camera, ...privacy.microphone].filter((u) => u.lastUsedAt).sort((a, b) => b.lastUsedAt! - a.lastUsedAt!)[0];
        return last ? `${last.app}, ${dayAgo(last.lastUsedAt!, now)}` : "No app used them";
      })(),
      tone: !privacy ? "quiet" : live.length ? "look" : "ok",
    },
  ];

  // The verdict: Defender's own word first, then what Rig found to look at.
  // What starts by itself is one thing to look at, whatever was found there: the same way its tile counts it.
  const starts = [
    unsure.length ? `${plural(unsure.length, "thing")} ${unsure.length === 1 ? "starts" : "start"} by ${unsure.length === 1 ? "itself" : "themselves"} that ${unsure.length === 1 ? "isn't" : "aren't"} signed or ${unsure.length === 1 ? "runs" : "run"} from an odd place` : "",
    goneStarts.length ? `${plural(goneStarts.length, "thing")} set to start ${goneStarts.length === 1 ? "has" : "have"} no program left on the PC, so ${goneStarts.length === 1 ? "it does" : "they do"} nothing` : "",
  ].filter(Boolean).join(". ");
  const looks = [
    starts,
    badHosts.length ? "The hosts file sends a well-known site somewhere else" : lookHosts.length || hostLines.some((h) => h.kind === "sends") ? `The hosts file has ${plural(hostLines.length, "extra line")}` : "",
    oddExtensions.length ? `${plural(oddExtensions.length, "browser extension")} from outside the store can read every site` : "",
  ].filter(Boolean);
  let tone: Tone, head: string;
  if (openThreats.length) { tone = "bad"; head = `Defender found ${openThreats.length === 1 ? "a threat" : `${openThreats.length} threats`} it hasn't dealt with`; }
  else if (state === "off") { tone = "bad"; head = "Defender's real-time protection is off"; }
  else if (badHosts.length) { tone = "bad"; head = "The hosts file sends a well-known site somewhere else"; looks.splice(looks.indexOf("The hosts file sends a well-known site somewhere else"), 1); }
  else if (state === "unknown" && !threats) { tone = looks.length ? "look" : "quiet"; head = looks.length ? looks.shift()! : "Rig couldn't read Defender"; }
  else { tone = looks.length ? "look" : "ok"; head = looks.length ? `No threats, ${plural(looks.length, "thing")} to look at` : "Nothing found"; }
  const line = looks.length
    ? looks.join(". ")
    : tone === "ok" ? [state === "on" ? "Defender is on" : state === "passive" ? "Another antivirus is in charge" : "", recent.length ? `it dealt with ${plural(recent.length, "threat")} this month` : lastScan ? `last scan ${dayAgo(lastScan, now)}` : ""].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase())
    : openThreats.length ? "Scan now, then see Found before for what it is and where." : state === "off" ? "Turn it back on in Windows Security, Virus & threat protection." : "";
  return {
    verdict: { tone, head: head.replace(/^./, (c) => c.toUpperCase()), line: line && !/\.$/.test(line) ? `${line}.` : line },
    tiles, defender: { state, ...(quickScanAt ? { quickScanAt } : {}), ...(fullScanAt ? { fullScanAt } : {}) },
    threats, autoruns, hosts, extensions, privacy,
  };
}

// ----- Scan now: the native op `defenderScan` -----

export type ScanKind = "quick" | "full";
export interface DefenderScanOp { name: "defenderScan"; scan: ScanKind }

export const SCAN_WORDS: Record<ScanKind, { button: string; title: string; done: string; does: string; why: string }> = {
  quick: {
    button: "Quick scan", title: "Run a quick scan with Microsoft Defender", done: "Ran a Defender quick scan",
    does: "Defender checks the places threats usually hide: running apps, what starts by itself and the system folders. It takes a few minutes and you can keep working.",
    why: "Only looks. Defender quarantines anything it finds, as it always does, and there's nothing for Rig to undo: a quarantined file can be restored in Windows Security, Protection history.",
  },
  full: {
    button: "Full scan", title: "Start a full scan with Microsoft Defender", done: "Started a Defender full scan",
    does: "Defender checks every file on every drive. It runs in the background and takes an hour or more; the PC is a little slower until it's done.",
    why: "Only looks. Defender quarantines anything it finds, as it always does, and there's nothing for Rig to undo: a quarantined file can be restored in Windows Security, Protection history.",
  },
};

function canonicalScan(raw: Record<string, unknown>): DefenderScanOp | string {
  return raw.scan === "quick" || raw.scan === "full" ? { name: "defenderScan", scan: raw.scan } : "scan must be quick or full.";
}

/**
 * The helper's one line before and after (Checkup.cs), local time: "Last quick scan 2026-12-18 10:20; 2 threats found", or
 * after a full scan starts, "Full scan started 2026-12-21 10:20; 2 threats found". The count is Defender's whole history.
 */
export function scanLineParts(line: string | undefined): { last?: string; threats?: number } {
  const m = /(?:Last (?:quick|full) scan|Full scan started) (\d{4}-\d{2}-\d{2} \d{2}:\d{2}|never)/.exec(line ?? "");
  const t = /(\d+) threats? found/.exec(line ?? "");
  return { ...(m ? { last: m[1] === "never" ? "Never" : m[1] } : {}), ...(t ? { threats: Number(t[1]) } : {}) };
}

function scanRows(op: DefenderScanOp, before?: string, after?: string): DiffRow[] {
  const b = scanLineParts(before), a = scanLineParts(after);
  const label = op.scan === "quick" ? "Last quick scan" : "Last full scan";
  return [
    [label, b.last ?? "As it is now", after === undefined ? (op.scan === "quick" ? "Now" : "Starts now") : a.last ?? "Not read"],
    ["Threats found", b.threats != null ? String(b.threats) : "As it is now", after === undefined ? "What the scan finds" : a.threats != null ? String(a.threats) : "Not read"],
  ];
}

export const defenderScanRule: NativeRule<DefenderScanOp> = {
  canonical: canonicalScan,
  // A scan only looks, like drive care's error scan: what Defender does with a find is what it does by itself at any
  // time. Only -Scan runs; MpCmdRun's other forms stay with its own row in commands.json. The helper's check gives the same.
  tier: () => 1,
  admin: true,
  reasons: (op) => [SCAN_WORDS[op.scan].why],
  title: (op) => SCAN_WORDS[op.scan].done,
  rows: scanRows,
};
