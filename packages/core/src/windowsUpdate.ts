// Windows Update on the Safety tab: what's waiting, installing the chosen ones, pausing for a few weeks, hiding one that
// shouldn't be offered again, and uninstalling a recent update that came right before trouble.
//
// The list is read by the helper's own code through Windows Update's own interface (helper/RigHelper/WindowsUpdate.cs,
// the Microsoft.Update.Session searcher), only reading, and kept with the safety facts (UpdateStatus.list) so the
// website and Ask see it too. "Check now" asks Microsoft for anything new (an online search); otherwise the list is
// what Windows itself found at its last check.
//
// Every change is the native op `windowsUpdate`, made by the helper's own code after Windows' permission prompt:
//   install    the chosen updates, downloaded and installed the way Settings does. Tier 2, with a restore point first.
//              Rig never restarts the PC: an update that needs a restart says so. There's no undo in one step; an
//              update with a KB number can be uninstalled afterwards, which the result says.
//   hide       Windows stops offering an update (its IsHidden flag). Undo shows it again.
//   unhide     Windows offers a hidden update again. Undo hides it again.
//   pause      Windows' own pause, for 1 to 5 weeks: the values Settings, Windows Update, Pause updates writes. Undo
//              puts back what was there.
//   resume     ends a pause, like Settings' Resume updates. Undo pauses again as before.
//   uninstall  removes one installed update by its KB number, the documented way (wusa /uninstall, or DISM's
//              /Remove-Package where wusa can't). Tier 3: Rig can't put it back, though Windows Update offers it again.
// The op carries only the action and Windows Update's ids, a KB number or a number of weeks: never a script.

import type { NativeRule } from "./change";
import { COMPARED, troubleAround } from "./changeCheck";
import { classWords, compareVersions, versionWords } from "./drivers";
import { incidents } from "./incidents";
import type { PCEvent } from "./recordings";

// ----- The list -----

/** How Rig tags an update, from Windows Update's own classification. */
export type UpdateKind = "security" | "quality" | "driver" | "feature" | "definition" | "optional";

/** The tag's words on the list. */
export const KIND_LABEL: Record<UpdateKind, string> = {
  security: "Security", quality: "Fix", driver: "Driver", feature: "Feature", definition: "Definitions", optional: "Optional",
};

/** What an offered driver is for, and the driver its device uses now. */
export interface DriverOffer {
  /** Windows' device class, like "Display". */
  class: string;
  provider: string;
  /** The date its maker gave it, "2026-08-27", or "" when Windows doesn't say. */
  date: string;
  /** The driver the device uses now, whichever way it went in. Missing when no device here matches. */
  now?: { provider: string; version: string; date: string };
}

/** One update Windows Update offers and hasn't installed. */
export interface WaitingUpdate {
  /** Windows Update's own id for it (Identity.UpdateID), a GUID. */
  id: string;
  /** Its KB number, digits only, when it has one. Drivers have none. */
  kb?: string;
  /** Windows Update's title for it, clipped to one line. */
  title: string;
  kind: UpdateKind;
  /** The most it downloads, in bytes. */
  bytes?: number;
  /** Installing it may need a restart. */
  restart: boolean;
  /** Windows has already downloaded it. */
  downloaded?: boolean;
  /** It asks for licence terms or answers while it installs, so Rig leaves it to Settings. */
  settingsOnly?: boolean;
  /** For a driver, what it compares with. Missing from older helpers. */
  driver?: DriverOffer;
}

/** One update Windows installed recently, from its update history. */
export interface PastUpdate {
  kb?: string;
  title: string;
  kind: UpdateKind;
  /** When it was installed, in milliseconds. */
  at: number;
  /** False when the install failed. */
  ok: boolean;
  /** Rig uninstalled it since: "restart" while a restart is needed to finish, "done" once it's gone. */
  removed?: "restart" | "done";
}

/** What the helper last read from Windows Update. Missing from helpers before it. */
export interface UpdateList {
  /** When the list was read, in milliseconds. */
  checkedAt: number;
  /** True when that read asked Microsoft for anything new; false when it was what Windows found at its own last check. */
  online?: boolean;
  /** Offered and not installed, newest first as Windows lists them. A driver can be older than the one in use: count with waitingNow. */
  waiting: WaitingUpdate[];
  /** Hidden by someone, so Windows doesn't offer them. */
  hidden: WaitingUpdate[];
  /** Installs in the last 60 days, newest first. */
  recent: PastUpdate[];
  /** While updates are paused, until when, in milliseconds. */
  pausedUntil?: number | null;
  /** Windows' active hours: it restarts for an update only outside them. Hours on a 24-hour clock. */
  activeHours?: { start: number; end: number };
  /** A work or school turned pausing off by policy, so Rig won't pause or resume. */
  managed?: boolean;
}

/** The helper's answer to "updates": whether a read is running, and the last one finished. */
export interface UpdatesCheck {
  running: boolean;
  list?: UpdateList;
  /** Why the last read failed, in plain words. */
  error?: string;
}

// ----- Drivers Windows offers that the PC is already past -----
//
// Windows Update marks a driver as not installed unless it put that very one in. Someone who installed the maker's own,
// newer driver keeps being offered the older one, so an offer counts as waiting only when it's newer than what's in use.

const makerWord = (provider: string) => /nvidia|intel|advanced micro|\bamd\b|realtek|qualcomm|broadcom|mediatek/i.exec(provider)?.[0].toLowerCase().replace("advanced micro", "amd") ?? provider.trim().toLowerCase();

/** The driver version at the end of an offer's title: "NVIDIA - Display - 32.0.15.6094", or the newer "Logitech Driver Update (123.331.1.0)". */
const titleVersion = (title: string) => { const m = / (?:- (\d{1,5}(?:\.\d{1,5}){1,3})|\((\d{1,5}(?:\.\d{1,5}){1,3})\))$/.exec(title.trim()); return m?.[1] ?? m?.[2]; };

/**
 * Whether the driver in use is the one an offer would replace. An extension or a component goes in beside the device's own
 * driver and is numbered apart from it; and Windows' own driver never stands in for the maker's, however new its date.
 */
const replaces = (d: DriverOffer) => !/^(extension|softwarecomponent)s?$/i.test(d.class) && !(/^microsoft/i.test(d.now?.provider ?? "") && !/^microsoft/i.test(d.provider));
/** Some makers date every driver of a kind 1968 so that others win over it: a date like that says nothing about which is newer. */
const realDate = (d: string) => d >= "1990";

/** "same" or "newer" when the device already uses this driver or a newer one, else null. */
export function alreadyHave(u: WaitingUpdate): "same" | "newer" | null {
  const d = u.driver, now = d?.now;
  if (u.kind !== "driver" || !d || !now || !replaces(d)) return null;
  const offered = titleVersion(u.title);
  // Two makers number their drivers their own way, so only the same maker's versions compare; otherwise the dates do.
  if (offered && now.version && makerWord(d.provider) === makerWord(now.provider)) {
    const by = compareVersions(now.version, offered);
    return by > 0 ? "newer" : by === 0 ? "same" : null;
  }
  return realDate(d.date) && realDate(now.date) ? (now.date > d.date ? "newer" : now.date === d.date ? "same" : null) : null;
}

/** The updates that really wait: everything offered but drivers the PC already has, or has newer. */
export const waitingNow = (list: UpdateList): WaitingUpdate[] => list.waiting.filter((u) => !alreadyHave(u));
/** The drivers Windows still offers though the PC has the same or a newer one. */
export const alreadyPast = (list: UpdateList): WaitingUpdate[] => list.waiting.filter(alreadyHave);

const MB = 1024 * 1024;

/** "642 MB", "1.2 GB", "under 1 MB". */
export function sizeWords(bytes: number | undefined): string {
  if (bytes == null || bytes <= 0) return "";
  if (bytes < MB) return "under 1 MB";
  if (bytes < 1024 * MB) return `${Math.round(bytes / MB)} MB`;
  return `${(bytes / (1024 * MB)).toFixed(1)} GB`;
}

/** The update as people name it: its KB number, or its title for a driver. */
export const updateName = (u: { kb?: string; title: string }) => (u.kb ? `KB${u.kb}` : u.title);

/** Whether Rig preselects it: security updates and fixes yes; drivers, optional ones and feature updates are a choice. */
export const preselected = (u: WaitingUpdate) => !u.settingsOnly && (u.kind === "security" || u.kind === "quality" || u.kind === "definition");

/**
 * The status line: "2 updates waiting, 1 needs a restart", "Up to date", "Paused until Dec 27". Only a pause needs a look:
 * a waiting update is one Windows installs by itself, so the Windows updates row over it (safety.ts) says it's fine too.
 */
export function updatesHead(list: UpdateList | undefined, now = Date.now()): { text: string; tone: "ok" | "look" | "quiet" } {
  if (!list) return { text: "Not checked yet", tone: "quiet" };
  const offers = waitingNow(list);
  const n = offers.length;
  const restart = offers.filter((u) => u.restart).length;
  const paused = pausedUntil(list, now);
  const waiting = n === 0 ? "Up to date" : `${n} update${n === 1 ? "" : "s"} waiting${restart ? `, ${restart} need${restart === 1 ? "s" : ""} a restart` : ""}`;
  if (paused) return { text: `Paused until ${dayWords(paused, now)}${n ? `: ${waiting}` : ""}`, tone: "look" };
  return { text: waiting, tone: n === 0 ? "ok" : "quiet" };
}

/** Until when updates are paused, or null when they aren't (a pause that ended reads as none). */
export function pausedUntil(list: UpdateList | undefined, now = Date.now()): number | null {
  const t = list?.pausedUntil;
  return t != null && t > now ? t : null;
}

const D = 864e5;

/** "Dec 27", or "Jan 3": the year only for a day most of a year away, since a pause or a recent update is never that far. */
export function dayWords(at: number, now = Date.now()): string {
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(Math.abs(at - now) > 300 * D ? { year: "numeric" } : {}) });
}

/** "Today", "Yesterday", "3 days ago", or the day. */
export function agoWords(at: number, now = Date.now()): string {
  const days = Math.floor((new Date(new Date(now).toDateString()).getTime() - new Date(new Date(at).toDateString()).getTime()) / D);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago` : dayWords(at, now);
}

/** An hour of the day on the viewer's own clock: "5:00 PM", or "17:00" where that's how clocks read. */
const clock = (h: number) => new Date(2000, 0, 1, ((h % 24) + 24) % 24).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** When Windows restarts for an update by itself: "Windows restarts for it outside your active hours (after 17:00)". */
export function restartWhen(list: UpdateList | undefined): string {
  const a = list?.activeHours;
  return a ? `Windows restarts for it by itself outside your active hours, after ${clock(a.end)} and before ${clock(a.start)}, or restart when it suits you.` : "Windows restarts for it by itself outside your active hours, or restart when it suits you.";
}

/** The same in a few words, for the Safety tab's list of what to do. */
export function restartSoon(list: UpdateList | undefined): string {
  const a = list?.activeHours;
  return a ? `Windows restarts by itself after ${clock(a.end)}.` : "Windows restarts by itself when you're away.";
}

// ----- An update that came right before trouble -----

/** How long an installed update is offered for uninstalling: Windows itself keeps a quality update removable about that long. */
export const UNINSTALL_DAYS = 30;

/** The Malicious Software Removal Tool's KB: it runs once and leaves nothing installed. */
const RUNS_ONCE = "890830";

/** Whether Rig offers to uninstall it: a security update or fix with a KB number that installed, in the last 30 days. */
export const canUninstall = (u: PastUpdate, now = Date.now()) =>
  u.ok && !u.removed && !!u.kb && (u.kind === "security" || u.kind === "quality") && now - u.at <= UNINSTALL_DAYS * D && u.kb !== RUNS_ONCE;

/**
 * What Windows logged after an update, the same way the Changes page checks a change (changeCheck.ts): serious
 * incidents in the week after it against the weeks before. Lines only when there's clearly more after than before. It says what
 * came after the update, never that the update caused it.
 */
export function troubleAfter(u: PastUpdate, events: readonly PCEvent[] | null | undefined, now = Date.now()): string[] {
  // Defender's definitions and the removal tool change nothing in Windows itself, so they're never the one to look at.
  if (!events?.length || !u.ok || u.kind === "definition" || u.kb === RUNS_ONCE) return [];
  return troubleAround(u.at, events, now, "this update");
}

/** The serious incidents since `from`, for the recent updates timeline: the same kinds the check above compares. */
export function troubleMarks(events: readonly PCEvent[] | null | undefined, from: number): { at: number; word: string }[] {
  if (!events?.length) return [];
  return incidents(events).filter((i) => i.start >= from).flatMap((i) => {
    const k = COMPARED.find((c) => c.kind === i.kind);
    return k ? [{ at: i.start, word: k.one }] : [];
  });
}

/**
 * An update's title without what every Windows update says, for the list: "2026-12 Cumulative Update" for
 * "2026-12 Cumulative Update for Windows 11 Version 24H2 for x64-based Systems (KB5050575)". The full title stays on hover.
 */
export function updateShortTitle(title: string): string {
  const t = title
    .replace(/\s*\(KB\d{6,8}\)/i, "")
    .replace(/\s+-\s+KB\d{6,8}\b/i, "")
    .replace(/\s+for\s+(Microsoft\s+server\s+operating\s+system|Windows\s+1\d|x64|x86|ARM64)\b.*$/i, "")
    .replace(/,?\s+for\s+x64$/i, "")
    .trim();
  return t || title;
}

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Windows' device classes, as people say them. */
const DEVICE_WORDS: Record<string, string> = { media: "sound", display: "graphics", net: "network", bluetooth: "Bluetooth", hdc: "storage", scsiadapter: "storage", printer: "printer", monitor: "screen", camera: "camera", image: "camera", mouse: "mouse", keyboard: "keyboard", firmware: "firmware", usb: "USB" };

/**
 * An update as people would say it: "December security update" for "2026-12 Cumulative Update for Windows 11…", "Realtek
 * sound driver" for "Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1". One Rig doesn't know keeps its short title.
 */
export function updatePlainTitle(u: { title: string; kind: UpdateKind }): string {
  const t = u.title;
  if (/malicious software removal/i.test(t)) return "Malware removal tool";
  if (/security intelligence update/i.test(t)) return "Defender's virus list";
  const m = /^(\d{4})-(\d{2})\s+(.*)$/.exec(t), month = m && MONTH[Number(m[2]) - 1];
  if (month) {
    if (/\.NET/i.test(t)) return `${month} .NET update`;
    if (/preview/i.test(t)) return `${month} preview update`;
    if (/^(security |cumulative |dynamic )*update\b/i.test(m![3])) return u.kind === "security" ? `${month} security update` : `${month} update`;
  }
  const d = /^(.+?) - ([A-Za-z]+) - \d[\d.]*$/.exec(t.trim());
  if (d) {
    const maker = d[1].replace(/,?\s+(semiconductor|corp(oration)?|inc|ltd|co|electronics|technologies|computer)\b.*$/i, "").trim();
    const what = DEVICE_WORDS[d[2].toLowerCase()];
    return what === "firmware" ? `${maker} firmware` : `${maker} ${what ? `${what} ` : ""}driver`;
  }
  return updateShortTitle(t);
}

// ----- The op -----

export type WindowsUpdateAction = "install" | "hide" | "unhide" | "pause" | "resume" | "uninstall";
export const WINDOWS_UPDATE_ACTIONS: readonly WindowsUpdateAction[] = ["install", "hide", "unhide", "pause", "resume", "uninstall"];

/** One change to Windows Update. Only the fields its action uses are kept. */
export interface WindowsUpdateOp {
  name: "windowsUpdate";
  action: WindowsUpdateAction;
  /** install, hide, unhide: Windows Update's ids for the updates, as the list gives them. */
  ids?: string[];
  /** pause: for how many weeks, 1 to 5, as Settings offers. */
  weeks?: number;
  /** uninstall: the KB number, digits only. */
  kb?: string;
}

/** How many updates one card installs at most. */
export const MAX_INSTALL = 10;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KB = /^\d{6,8}$/;

function canonical(raw: Record<string, unknown>): WindowsUpdateOp | string {
  const action = raw.action;
  if (typeof action !== "string" || !(WINDOWS_UPDATE_ACTIONS as readonly string[]).includes(action)) return "action must be install, hide, unhide, pause, resume or uninstall.";
  switch (action as WindowsUpdateAction) {
    case "install": case "hide": case "unhide": {
      const ids = Array.isArray(raw.ids) ? raw.ids.map((x) => (typeof x === "string" ? x.trim().toLowerCase() : "")) : [];
      const most = action === "install" ? MAX_INSTALL : 1;
      if (ids.length === 0 || ids.length > most || !ids.every((x) => GUID.test(x)) || new Set(ids).size !== ids.length) {
        return action === "install" ? `ids must be 1 to ${MAX_INSTALL} of Windows Update's ids for the updates, from the list.` : "ids must be one of Windows Update's ids for an update, from the list.";
      }
      return { name: "windowsUpdate", action: action as WindowsUpdateAction, ids };
    }
    case "pause": {
      const w = raw.weeks;
      if (typeof w !== "number" || !Number.isInteger(w) || w < 1 || w > 5) return "weeks must be a whole number from 1 to 5.";
      return { name: "windowsUpdate", action: "pause", weeks: w };
    }
    case "resume":
      return { name: "windowsUpdate", action: "resume" };
    case "uninstall": {
      const kb = typeof raw.kb === "string" ? raw.kb.trim().replace(/^kb/i, "") : typeof raw.kb === "number" ? String(raw.kb) : "";
      if (!KB.test(kb)) return "kb must be the update's KB number, like 5046617.";
      return { name: "windowsUpdate", action: "uninstall", kb };
    }
  }
}

const weeksWords = (n: number | undefined) => `${n ?? 1} week${n === 1 ? "" : "s"}`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Each action's tier and why: the same in the helper's check (WindowsUpdate.cs). */
export const WINDOWS_UPDATE_TIERS: Record<WindowsUpdateAction, 1 | 2 | 3> = { install: 2, hide: 2, unhide: 1, pause: 2, resume: 1, uninstall: 3 };
export const WINDOWS_UPDATE_WHY: Record<WindowsUpdateAction, string> = {
  install: "Windows installs them the way Settings does, after Rig makes a restore point. Rig never restarts your PC.",
  hide: "Windows stops offering this update until you show it again. Undo shows it again.",
  unhide: "Windows offers this update again.",
  pause: "Windows won't install any update, security fixes too, until the pause ends. Undo puts it back as it was.",
  resume: "Windows goes back to installing updates by itself.",
  uninstall: "Meant for an update that came right before trouble. Windows Update offers it again later, unless you hide it.",
};

/** The changes log's title for each action. */
export function windowsUpdateTitle(op: WindowsUpdateOp): string {
  switch (op.action) {
    case "install": return `Installed ${count(op.ids?.length ?? 0, "Windows update")}`;
    case "hide": return "Hid a Windows update";
    case "unhide": return "Showed a hidden Windows update again";
    case "pause": return `Paused Windows updates for ${weeksWords(op.weeks)}`;
    case "resume": return "Resumed Windows updates";
    case "uninstall": return `Uninstalled update KB${op.kb}`;
  }
}

// ----- What the helper reads before and after (WindowsUpdate.cs Preview) -----
//
// install, hide, unhide: one line per update, in the op's order: "KB5048667: waiting", "Realtek - MEDIA: hidden".
//   States: waiting, downloaded, installed, installed, restart needed, hidden, not offered; after a failed install,
//   "waiting, the install failed (0x80240022)".
// pause, resume: "Paused until 2026-12-27 14:00" (the PC's local time) or "Not paused".
// uninstall: "KB5046617: installed", "KB5046617: removed, restart needed" or "KB5046617: not installed".

/** One update's line: its name and state. */
export function updateLines(read: string | undefined): { name: string; state: string }[] {
  return (read ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const at = l.lastIndexOf(": ");
    return at > 0 ? { name: l.slice(0, at), state: l.slice(at + 2) } : { name: l, state: "" };
  });
}

/** The words for a state, capitalised, for the card. */
export function stateWords(state: string): string {
  const s = state.trim();
  if (!s) return "Not read";
  return s[0].toUpperCase() + s.slice(1);
}

/** A state in a word or two, for a card's before and after: the restart and a failure's code are said beside it. */
export function stateShort(state: string): string {
  const s = state.trim();
  if (isInstalled(s)) return "Installed";
  if (failedCode(s)) return "Failed";
  return stateWords(s);
}

/** Whether a state is installed, with or without a restart to finish it. */
export const isInstalled = (state: string) => /^installed/.test(state.trim());
export const needsRestart = (state: string) => /restart needed/.test(state);
export const failedCode = (state: string) => /failed \((0x[0-9a-f]{8})\)/i.exec(state)?.[1] ?? null;

/** "Paused until 2026-12-27 14:00": the day it ends, or null for "Not paused". */
export function pauseLine(line: string | undefined): string | null {
  return /^Paused until (\d{4}-\d{2}-\d{2})/.exec(line?.trim() ?? "")?.[1] ?? null;
}

const pauseWords = (line: string | undefined) => {
  const day = pauseLine(line);
  if (!day) return line?.trim() ? "Not paused" : "As it is now";
  const d = new Date(`${day}T12:00:00`);
  return `Paused to ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
};

function rows(op: WindowsUpdateOp, before?: string, after?: string): [string, string, string][] {
  switch (op.action) {
    case "install": case "hide": case "unhide": {
      const was = updateLines(before), now = updateLines(after);
      const want = op.action === "install" ? "Installed" : op.action === "hide" ? "Hidden" : "Offered";
      return (op.ids ?? []).map((_id, i) => [was[i]?.name ?? now[i]?.name ?? `Update ${i + 1}`, before === undefined ? "As it is now" : stateShort(was[i]?.state ?? ""), after === undefined ? want : stateShort(now[i]?.state ?? "")]);
    }
    case "pause": {
      const end = new Date(Date.now() + (op.weeks ?? 1) * 7 * D);
      // "Paused to Dec 27" stays short enough for the card's big before and after.
      return [["Windows Update", pauseWords(before), after === undefined ? `Paused to ${end.toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : pauseWords(after)]];
    }
    case "resume":
      return [["Windows Update", pauseWords(before), after === undefined ? "Not paused" : pauseWords(after)]];
    case "uninstall": {
      const word = (l?: string) => { const st = updateLines(l)[0]?.state ?? ""; return /^removed/.test(st) ? "Removed" : stateWords(st); };
      return [[`KB${op.kb}`, before === undefined ? "Installed" : word(before), after === undefined ? "Removed" : word(after)]];
    }
  }
}

export const windowsUpdateRule: NativeRule<WindowsUpdateOp> = {
  canonical,
  tier: (op) => WINDOWS_UPDATE_TIERS[op.action],
  // Installing, hiding and pausing need admin rights; so does Windows Update's own interface for a change.
  admin: true,
  reasons: (op) => [WINDOWS_UPDATE_WHY[op.action]],
  title: windowsUpdateTitle,
  rows,
};

/** What an install's result says about each update afterwards, and which can be uninstalled. */
export function installOutcome(op: WindowsUpdateOp, after: string | undefined): { name: string; state: string; ok: boolean; restart: boolean; uninstall: boolean }[] {
  const lines = updateLines(after);
  return (op.ids ?? []).map((_id, i) => {
    const l = lines[i] ?? { name: `Update ${i + 1}`, state: "" };
    const ok = isInstalled(l.state);
    return { name: l.name, state: l.state, ok, restart: needsRestart(l.state), uninstall: ok && /^KB\d+$/.test(l.name) };
  });
}

// ----- For Ask -----

/** Makers whose name the model may see as Rig's own word; any other name was written by someone else. */
const KNOWN_MAKER: Record<string, string> = { nvidia: "NVIDIA", amd: "AMD", intel: "Intel", realtek: "Realtek" };

/** What a driver offer is for, in Rig's own words and version numbers, with the one in use beside it. */
function offerForModel(u: WaitingUpdate) {
  const d = u.driver;
  if (u.kind !== "driver" || !d) return {};
  const maker = KNOWN_MAKER[makerWord(d.provider)], offered = titleVersion(u.title);
  const words = (version: string, provider: string) => (/^\d+(\.\d+){1,3}$/.test(version) ? versionWords({ version, provider }) : undefined);
  const version = offered && words(offered, d.provider), inUse = d.now && replaces(d) && words(d.now.version, d.now.provider);
  return { for: classWords(d.class), ...(maker ? { maker } : {}), ...(version ? { version } : {}), ...(inUse ? { inUseNow: inUse } : {}) };
}

/** The list as the model sees it: ids, KB numbers, kinds and sizes, never the titles other people wrote. */
export function updatesForModel(list: UpdateList | undefined, now = Date.now()) {
  if (!list) return undefined;
  const one = (u: WaitingUpdate) => ({ id: u.id, ...(u.kb ? { kb: u.kb } : {}), kind: u.kind, ...(u.bytes ? { mb: Math.round(u.bytes / MB) } : {}), restart: u.restart, ...(u.settingsOnly ? { settingsOnly: true } : {}), ...offerForModel(u) });
  const past = alreadyPast(list);
  return {
    checked: new Date(list.checkedAt).toISOString(),
    waiting: waitingNow(list).slice(0, 20).map(one),
    ...(past.length ? { alreadyHaveSameOrNewer: past.slice(0, 10).map(one) } : {}),
    hidden: list.hidden.slice(0, 10).map(one),
    recent: list.recent.slice(0, 12).map((u) => ({ ...(u.kb ? { kb: u.kb } : {}), kind: u.kind, at: new Date(u.at).toISOString(), ok: u.ok, ...(u.removed ? { removed: u.removed } : {}), canUninstall: canUninstall(u, now) })),
    pausedUntil: pausedUntil(list, now) ? new Date(list.pausedUntil!).toISOString() : null,
    ...(list.managed ? { managed: true } : {}),
  };
}
