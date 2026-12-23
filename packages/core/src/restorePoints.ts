// Restore points on the Safety tab: Windows' list of them, what made each, how much space they take, and the three
// things Rig can do about them, each through its own change machinery.
//
// The list, the space and System Protection per drive are read by the helper with the other safety facts
// (helper/RigHelper/Recovery.cs, RestorePointFacts in recovery.ts). Only reads.
//
// The native op `restorePoint` (helper/RigHelper/RestorePoint.cs) is Rig's own code calling Windows' SystemRestore class,
// with admin rights after Windows' prompt:
//   make    makes a restore point now. It changes no setting, so there is nothing to undo; Windows deletes the oldest ones
//           itself when their space runs out. Windows skips a new one made within a day of the last (unless
//           SystemRestorePointCreationFrequency says otherwise), so Rig says so first instead of failing quietly.
//   turnOn  turns System Protection on for the drive Windows is on. Rig doesn't turn it off again: that's on its never
//           list (Disable-ComputerRestore), so the card gives the person the steps instead of an Undo.
// The native op `openSystemRestore` starts Windows' own System Restore window (rstrui.exe) as the person, so Windows'
// own prompt asks first. Rig never rolls back by itself: the person picks the point and confirms in Windows' window.
// It comes only from a button the person pressed, after numbered steps that say what a roll back does.

import type { NativeRule } from "./change";
import type { Change } from "./client";
import type { RestorePointFacts, RestorePointItem, RestorePointSpace } from "./recovery";

export type RestorePointAction = "make" | "turnOn";
export const RESTORE_POINT_ACTIONS: readonly RestorePointAction[] = ["make", "turnOn"];

/** Makes a restore point now, or turns System Protection on for the drive Windows is on. Nothing else rides on it. */
export interface RestorePointOp {
  name: "restorePoint";
  action: RestorePointAction;
}

/** Opens Windows' own System Restore window. It carries nothing. */
export interface OpenSystemRestoreOp {
  name: "openSystemRestore";
}

/** What Rig's own restore points are called, by the helper before a change and by Make one now. */
export const RIG_POINT_PREFIX = "Rig:";
/** The description the helper gives a restore point made from the Safety tab. */
export const MADE_NOW_NAME = "Rig: made from the Safety tab";

/** The words for each, the same on the card, in the changes log and in Ask. */
export const RESTORE_POINT_WORDS: Record<RestorePointAction, { title: string; done: string; does: string; why: string; undo: string; place: string }> = {
  make: {
    title: "Make a restore point now",
    done: "Made a restore point",
    does: "Has Windows save a restore point now: a copy of Windows' settings, drivers and installed apps to go back to. Your files aren't in it and don't change.",
    why: "Changes no setting: it only adds a restore point. When their space is full, Windows deletes the oldest one to make room.",
    undo: "Nothing to undo: it changes no setting. Windows deletes old restore points by itself as their space runs out.",
    place: "Newest restore point",
  },
  turnOn: {
    title: "Turn on System Protection",
    done: "Turned on System Protection",
    does: "Turns on System Protection for the drive Windows is on, so Windows makes restore points before updates and driver installs, and Rig can make one before a change.",
    why: "Turns a protection on. It uses some of the drive's space for restore points, which Windows keeps within its limit.",
    undo: "Rig won't turn it off again: turning System Protection off deletes every restore point, so it's on Rig's never list. You can turn it off yourself: open Start, search for Create a restore point, choose Configure, then Disable system protection.",
    place: "System Protection",
  },
};

export const OPEN_RESTORE_WORDS = {
  title: "Open System Restore",
  done: "Opened System Restore",
  does: "Opens Windows' own System Restore window. Nothing changes until you pick a restore point there and choose Finish.",
  why: "Only opens a window. Windows asks for permission first, and System Restore asks again before it starts.",
  undo: "Nothing to undo: Rig only opens the window. Close it to leave everything as it is.",
  place: "System Restore",
  onlyYou: "Rig opens System Restore only when you press its button, on the Safety tab or under the steps",
} as const;

function canonical(raw: Record<string, unknown>): RestorePointOp | string {
  if (typeof raw.action !== "string" || !(RESTORE_POINT_ACTIONS as readonly string[]).includes(raw.action)) return "action must be make or turnOn.";
  return { name: "restorePoint", action: raw.action as RestorePointAction };
}

// ----- What the helper reads before and after (RestorePoint.cs Preview), one line each -----

/** "C: newest restore point #57 made 2026-12-20 14:02", "C: no restore points yet": the newest one's number and local time, or null. */
export function newestLine(line: string | undefined): { seq: number; at: string } | null {
  const m = /newest restore point #(\d+) made (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(line ?? "");
  return m ? { seq: Number(m[1]), at: m[2] } : null;
}

/** "C: System Protection on": on, off, or null when the line says neither. */
export function protectionLine(line: string | undefined): "on" | "off" | null {
  const m = /System Protection (on|off)\b/.exec(line ?? "");
  return m ? (m[1] as "on" | "off") : null;
}

/** On the viewer's own clock: "2:02 PM", or "14:02" where that's how clocks read. */
const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const DAY = 864e5;
/** Whole days between two moments by the local calendar. */
const calendarDays = (t: number, now: number) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY);

/** A moment as a person reads it on a timeline: "Today 2:02 PM", "Yesterday 2:02 PM", "Mon 9:10 AM", "Dec 3 2:02 PM", "Tomorrow 2:02 PM". */
export function pointWhen(at: number, now = Date.now()): string {
  const d = new Date(at);
  const days = calendarDays(at, now);
  if (days === 0) return `Today ${clock(d)}`;
  if (days === 1) return `Yesterday ${clock(d)}`;
  if (days === -1) return `Tomorrow ${clock(d)}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${clock(d)}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} ${clock(d)}`;
}

/** A local "2026-12-20 14:02" from the helper's line, as a moment. */
const lineMs = (at: string) => new Date(at.replace(" ", "T")).getTime();

function rows(op: RestorePointOp, before?: string, after?: string): [string, string, string][] {
  const w = RESTORE_POINT_WORDS[op.action];
  if (op.action === "make") {
    const said = (line?: string) => { const n = newestLine(line); return n ? pointWhen(lineMs(n.at)) : line?.trim() ? "None yet" : "As it is now"; };
    return [[w.place, before === undefined ? "As it is now" : said(before), after === undefined ? "A new one, now" : said(after)]];
  }
  const said = (line?: string) => { const p = protectionLine(line); return p === "on" ? "On" : p === "off" ? "Off" : "As it is now"; };
  return [[w.place, before === undefined ? "As it is now" : said(before), after === undefined ? "On" : said(after)]];
}

export const restorePointRule: NativeRule<RestorePointOp> = {
  canonical,
  // Making one changes no setting; turning System Protection on changes one, and Rig won't change it back. The helper gives the same.
  tier: (op) => (op.action === "make" ? 1 : 2),
  admin: true,
  reasons: (op) => [RESTORE_POINT_WORDS[op.action].why],
  title: (op) => RESTORE_POINT_WORDS[op.action].done,
  rows,
};

export const openSystemRestoreRule: NativeRule<OpenSystemRestoreOp> = {
  canonical: () => ({ name: "openSystemRestore" }),
  tier: () => 1,
  reasons: () => [OPEN_RESTORE_WORDS.why],
  // From the steps and the Safety tab's button only: the chat gives the steps, and the person opens it.
  refusal: (_op, ctx) => (ctx.byPerson ? undefined : { why: "refused", refused: `${OPEN_RESTORE_WORDS.onlyYou}.` }),
  title: () => OPEN_RESTORE_WORDS.done,
  rows: (_op, before, after) => [[OPEN_RESTORE_WORDS.place, before?.trim() ? (/isn't open/.test(before) ? "Closed" : "Open") : "As it is now", after === undefined ? "Open" : /isn't open/.test(after) ? "Closed" : "Open"]],
};

// ----- What made each restore point -----

export type PointSource = "rig" | "update" | "driver" | "install" | "uninstall" | "windows" | "other";

/** Short labels for the timeline's chips. */
export const POINT_SOURCE_LABEL: Record<PointSource, string> = {
  rig: "Rig", update: "Windows Update", driver: "Driver install", install: "App install", uninstall: "App removed", windows: "Windows checkpoint", other: "Other",
};

/** What made a restore point, from its description first (Rig's own, Windows Update) and then Windows' type for it. */
export function pointSource(p: Pick<RestorePointItem, "name" | "type">): PointSource {
  const name = p.name.trim();
  if (name.startsWith(RIG_POINT_PREFIX)) return "rig";
  if (/windows update|windows modules installer|\bKB\d{6,}\b/i.test(name) || p.type === 17 || p.type === 18) return "update";
  if (p.type === 7 || /scheduled checkpoint|automatic restore point/i.test(name)) return "windows";
  if (p.type === 10 || /\bdriver\b/i.test(name)) return "driver";
  if (p.type === 1 || /\b(uninstall|removed?)\b/i.test(name)) return "uninstall";
  if (p.type === 0 || /\binstall/i.test(name)) return "install";
  return "other";
}

/**
 * The applied changes that name this restore point as their last resort, newest first: the helper stores the one it
 * made, or found from the last day, with each change it makes (HelperUndo.restorePoint).
 */
export function changesFor(seq: number, changes: readonly Change[]): Change[] {
  return changes.filter((c) => c.applied.some((a) => a.undo.kind !== "fix" && a.undo.restorePoint?.seq === seq));
}

/** Making a restore point or opening System Restore changes no setting a roll back could take back. */
const settingFree = (c: Change) => c.applied.every((a) => a.step.kind === "native" && (a.step.op.name === "openSystemRestore" || (a.step.op.name === "restorePoint" && a.step.op.action === "make")));

/** Changes Rig made after a restore point that are still in place: a roll back to it takes them back too. */
export function changesAfter(at: number, changes: readonly Change[]): Change[] {
  return changes.filter((c) => c.status === "applied" && Date.parse(c.at) > at && !settingFree(c));
}

// ----- Make one now: when Windows will make one -----

/** Windows' wait between restore points, in minutes: its own day, unless SystemRestorePointCreationFrequency says otherwise. */
export const waitMinutes = (r: Pick<RestorePointFacts, "everyMinutes">) => r.everyMinutes ?? 1440;

/** When Windows will make a new restore point, or null when it would now. */
export function nextPointAt(r: Pick<RestorePointFacts, "newestAt" | "everyMinutes">, now = Date.now()): number | null {
  const wait = waitMinutes(r);
  if (r.newestAt == null || wait <= 0) return null;
  const next = r.newestAt + wait * 60_000;
  return next > now ? next : null;
}

/** Why there's no Make one now yet, in plain words, or null when Windows would make one. */
export function waitLine(r: Pick<RestorePointFacts, "newestAt" | "everyMinutes">, now = Date.now()): string | null {
  const next = nextPointAt(r, now);
  if (next == null || r.newestAt == null) return null;
  const wait = waitMinutes(r);
  const often = wait === 1440 ? "at most one a day" : wait % 60 === 0 ? `at most one every ${wait / 60 === 1 ? "hour" : `${wait / 60} hours`}` : `at most one every ${wait} minutes`;
  return `Windows made one ${pointWhen(r.newestAt, now).replace(/^(Today|Yesterday|Tomorrow)/, (w) => w.toLowerCase())} and makes ${often}, so a new one can be made from ${pointWhen(next, now).replace(/^(Today|Yesterday|Tomorrow)/, (w) => w.toLowerCase())}. The one it has is there to go back to.`;
}

// ----- The space they use -----

const gb = (bytes: number) => {
  const g = bytes / 1024 ** 3;
  return g >= 100 ? `${Math.round(g)} GB` : g >= 10 ? `${g.toFixed(0)} GB` : g >= 1 ? `${g.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
};

/** The space meter's words and fill. `share` is how full the space is, 0 to 1, or null with no limit. */
export function spaceWords(s: RestorePointSpace, drive = "C:"): { used: string; limit: string; share: number | null; full: boolean } {
  const used = `Uses ${gb(s.usedBytes)}`;
  if (s.noLimit || s.maxBytes == null) return { used, limit: "no limit set", share: null, full: false };
  const pct = s.driveBytes ? Math.round((s.maxBytes / s.driveBytes) * 100) : null;
  const share = s.maxBytes > 0 ? Math.min(1, s.usedBytes / s.maxBytes) : 1;
  return { used, limit: `of up to ${gb(s.maxBytes)}${pct != null ? ` (${pct}% of ${drive})` : ""}`, share, full: share >= 0.9 };
}

// ----- Roll back: Windows' own window, with steps first -----

/** What a roll back to this point does, each as one short line for the panel's facts. */
export function rollbackFacts(word: string, after: number): { what: string; tone: "warn" | "ok" | "info" }[] {
  return [
    { what: `Restarts the ${word}. It takes 15 minutes or more, and can't be stopped once it starts.`, tone: "warn" },
    { what: "Apps, drivers and updates installed after it are removed.", tone: "warn" },
    { what: "Your files stay: documents, photos and downloads don't change.", tone: "ok" },
    ...(after > 0 ? [{ what: `${after === 1 ? "1 change Rig made" : `${after} changes Rig made`} after it ${after === 1 ? "is" : "are"} taken back too.`, tone: "info" as const }] : []),
    { what: "You can undo it: Windows makes a restore point of its own first.", tone: "ok" },
  ];
}

/** The steps in Windows' window, for this point. `button`: it's opened with Rig's button; otherwise by hand. */
export function rollbackSteps(p: Pick<RestorePointItem, "at" | "name">, now = Date.now(), button = true): string[] {
  return [
    "Save your work and close your apps.",
    button ? "Press Open System Restore, then Apply on Rig's card, and choose Yes when Windows asks." : "Open Start, type rstrui and press Enter, then choose Yes when Windows asks.",
    "Choose \"Choose a different restore point\" if Windows offers one, then Next.",
    `Pick the one from ${pointWhen(p.at, now).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase())}${p.name.trim() ? `, "${p.name.trim().slice(0, 80)}"` : ""}. Scan for affected programs shows what will be removed.`,
    "Choose Next, then Finish, then Yes. Leave the PC on until it has restarted.",
  ];
}

// ----- For the model: what's there, without the descriptions other programs wrote -----

/** A short summary of restore points for the chat's PC block: no descriptions, only what made each and when. */
export function restorePointsForModel(r: RestorePointFacts | undefined, systemDrive: string, now = Date.now(), at: (t: number) => string = (t) => new Date(t).toISOString()) {
  if (!r) return undefined;
  const sys = r.drives?.find((d) => d.drive === systemDrive)?.on;
  const next = nextPointAt(r, now);
  return {
    systemProtection: sys == null ? "unknown" : sys ? "on" : "off",
    count: r.count,
    newest: r.points?.slice(0, 8).map((p) => ({ seq: p.seq, at: at(p.at), madeBy: pointSource(p) })),
    canMakeNow: sys === true && next == null,
    ...(next != null ? { nextCanBeMadeAt: at(next) } : {}),
    ...(r.space ? { space: { usedGB: Math.round((r.space.usedBytes / 1024 ** 3) * 10) / 10, ...(r.space.maxBytes != null && !r.space.noLimit ? { maxGB: Math.round((r.space.maxBytes / 1024 ** 3) * 10) / 10 } : { noLimit: true }) } } : {}),
  };
}
