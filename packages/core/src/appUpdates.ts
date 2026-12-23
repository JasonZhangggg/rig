// Apps: update all on one card.
//
// The list is what `winget upgrade` prints, read by the helper's worker as the person (helper/RigHelper/AppUpdates.cs):
// each app with an update, its winget id, the version installed and the newest one. Reading changes nothing.
//
// Updating is the native op `appUpdate`: the apps the person ticked, each with the version it has now (`from`) and the
// version the card showed (`to`), on one card with one approval. The helper's worker runs winget for each in turn, as the
// person and never with admin rights, exactly `winget upgrade --exact --id <id> --source <source> --version <to>` with
// winget's own silent and agreement switches, the same form the `app` shorthand writes. It writes how far it has come to
// the step's progress file, so the card shows which app it's on. An app whose update fails stays as it was and is listed
// with what winget said; the others keep their update.
//
// Each app's installer is the maker's own program and accepts the app's licence, and nothing puts an app's old version back
// exactly, so the card is red (tier 3) with one typed word for the whole list, not one per app. Undo tries each updated
// app the way the `app` shorthand's undo does: it uninstalls it and installs the version it had, where winget still has it.
// Store apps can't go back to an older version, so they say so.
//
// The rules that hold for winget hold here too: never a remote-control or password-reading tool (the winget row's `never`
// words in rules/commands.json), and only winget's own catalog or the Microsoft Store, by id.

import type { NativeRule } from "./change";
import type { DiffRow } from "./model";
import rulesJson from "./rules/commands.json";

export type AppUpdateSource = "winget" | "msstore";

/** One app `winget upgrade` lists with a newer version. */
export interface AppUpdate {
  /** winget's id for it, like Discord.Discord, or the Store's, like 9NBLGGH4NNS1. */
  id: string;
  /** The name winget shows. Free text the app's maker wrote: shown, never given to the model. */
  name: string;
  /** The version installed now. */
  version: string;
  /** The newest version the source offers. */
  available: string;
  source: AppUpdateSource;
}

/** What the helper read. */
export interface AppUpdatesRead {
  /** When it was read, in milliseconds. */
  at: number;
  apps: AppUpdate[];
  /** Rows winget listed that Rig can't update from here (a version it doesn't know, a cut-off id), by name. */
  skipped?: string[];
}

export type AppUpdatesReply =
  | { kind: "done"; read: AppUpdatesRead }
  /** elsewhere: it reads from the Rig app on that PC. update: this PC's helper is too old. */
  | { kind: "unsupported"; reason: "elsewhere" | "update" }
  /** winget isn't there, or the read failed: in plain words. */
  | { kind: "failed"; message: string };

/** One app on the card: its id and source, the version it has and the version it gets. */
export interface AppUpdateItem {
  id: string;
  source: AppUpdateSource;
  from: string;
  to: string;
}

export interface AppUpdateOp {
  name: "appUpdate";
  apps: AppUpdateItem[];
}

/** How many apps one card updates at most: the worker runs them one at a time, each for up to 15 minutes. */
export const MAX_APP_UPDATES = 20;

// The same shapes the app shorthand takes (shorthands/app.ts).
const WINGET_ID = /^[A-Za-z0-9][A-Za-z0-9+_-]*(\.[A-Za-z0-9+_-]+)+$/;
const STORE_ID = /^[A-Za-z0-9]{12,14}$/;
const VERSION = /^[0-9A-Za-z]+([.+_-][0-9A-Za-z]+){0,15}$/;

export const APP_UPDATE_WORDS = {
  op: `An appUpdate step needs apps: 1 to ${MAX_APP_UPDATES} of the apps winget lists with an update, each with its id, source (winget or msstore), from (the version installed now) and to (the newer version), as read_pc showed them.`,
  tier: "Each app's own installer runs and accepts its licence for you, and Rig can't promise to put an old version back exactly, so it asks once for the whole list.",
  person: "winget runs as you, never with admin rights. An app whose installer needs them asks with Windows' own prompt.",
  undo: "Undo tries each updated app: it uninstalls it and installs the version you had, where winget still offers it. Store apps can't go back.",
  title: (n: number) => `Updated ${n === 1 ? "1 app" : `${n} apps`}`,
  ask: (n: number) => `Update ${n === 1 ? "1 app" : `${n} apps`}`,
  none: "Every app winget knows is up to date.",
  missing: "winget (Windows' App Installer) isn't set up for your account, so Rig can't list app updates. Get App Installer from the Microsoft Store, then check again.",
} as const;

/** The winget row's never words for an install or update (remote-control and password-reading tools), from the shared rules. */
const NEVER = ((rulesJson.commands as unknown as { name: string; when?: { has?: string[]; contains?: string[]; never?: string }[] }[]).find((c) => c.name === "winget")?.when ?? [])
  .filter((w) => w.never && w.contains?.length && w.has?.includes("upgrade"))
  .map((w) => ({ says: w.never!, contains: w.contains!.map((c) => c.toLowerCase()) }));

/** Why Rig never updates this app, in the rules' words, or null. */
export function appNever(id: string): string | null {
  const low = id.toLowerCase();
  return NEVER.find((n) => n.contains.some((c) => low.includes(c)))?.says ?? null;
}

const idOk = (id: unknown, source: AppUpdateSource): id is string => typeof id === "string" && id.length <= 128 && (source === "winget" ? WINGET_ID : STORE_ID).test(id);
const versionOk = (v: unknown): v is string => typeof v === "string" && v.length <= 64 && VERSION.test(v);

function canonical(raw: Record<string, unknown>): AppUpdateOp | string {
  const list = raw.apps;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_APP_UPDATES) return APP_UPDATE_WORDS.op;
  const apps: AppUpdateItem[] = [];
  for (const a of list as Record<string, unknown>[]) {
    if (!a || typeof a !== "object") return APP_UPDATE_WORDS.op;
    const source = a.source;
    if (source !== "winget" && source !== "msstore") return "Each app's source must be winget (winget's community catalog) or msstore (the Microsoft Store).";
    const id = source === "msstore" && typeof a.id === "string" ? a.id.toUpperCase() : a.id;
    if (!idOk(id, source)) return source === "winget" ? "Each app's id must be its winget id from read_pc, like Discord.Discord." : "Each Store app's id must be its Microsoft Store id from read_pc, like 9NBLGGH4NNS1.";
    if (!versionOk(a.from) || !versionOk(a.to)) return "Each app needs from and to: version numbers as winget shows them, like 1.0.9170.";
    if (a.from === a.to) return `${id} is already at ${a.to}, so there is nothing to update.`;
    if (apps.some((x) => x.id.toLowerCase() === id.toLowerCase())) return `${id} is on the list twice.`;
    apps.push({ id, source, from: a.from, to: a.to });
  }
  return { name: "appUpdate", apps };
}

// ----- What the helper reads before and after (AppUpdates.cs Preview) -----
//
// One line per app, in the op's order: "Discord.Discord: 1.0.9170", or "Discord.Discord: not installed".
// After Apply, its own words on each app go out as what it printed (`says`), one line each:
//   "Discord.Discord: updated", "Valve.Steam: failed: <winget's words, or its exit code>", "X: not started: <why>".

/** Each app's line: its id and the version read, or null when it isn't installed. */
export function appLines(read: string | undefined): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const l of (read ?? "").split(/\r?\n/)) {
    const at = l.lastIndexOf(": ");
    if (at <= 0) continue;
    const v = l.slice(at + 2).trim();
    m.set(l.slice(0, at).trim().toLowerCase(), v === "not installed" ? null : v);
  }
  return m;
}

export type AppOutcome = "updated" | "failed" | "notStarted" | "unknown";

/** How each app on the card came out, from what the helper read after and its own words. */
export function appOutcomes(op: AppUpdateOp, after: string | undefined, said: string | undefined): { item: AppUpdateItem; outcome: AppOutcome; now: string | null; why?: string }[] {
  const now = appLines(after);
  const words = new Map<string, string>();
  for (const l of (said ?? "").split(/\r?\n/)) {
    const at = l.indexOf(": ");
    if (at > 0) words.set(l.slice(0, at).trim().toLowerCase(), l.slice(at + 2).trim());
  }
  return op.apps.map((item) => {
    const key = item.id.toLowerCase();
    const v = now.has(key) ? now.get(key)! : null;
    const w = words.get(key) ?? "";
    const why = /^(failed|not started): /.exec(w) ? w.replace(/^(failed|not started): /, "") : undefined;
    const outcome: AppOutcome = v !== null && v !== item.from ? "updated" : w.startsWith("not started") ? "notStarted" : w.startsWith("failed") || v === item.from ? "failed" : "unknown";
    return { item, outcome, now: v, ...(why ? { why } : {}) };
  });
}

function rows(op: AppUpdateOp, before?: string, after?: string): DiffRow[] {
  const was = appLines(before), now = appLines(after);
  const word = (m: Map<string, string | null>, id: string, fallback: string) => (m.has(id.toLowerCase()) ? m.get(id.toLowerCase()) ?? "Not installed" : fallback);
  return op.apps.map((a) => [a.id, before === undefined ? a.from : word(was, a.id, a.from), after === undefined ? a.to : word(now, a.id, "Not read")]);
}

export const appUpdateRule: NativeRule<AppUpdateOp> = {
  canonical,
  tier: () => 3,
  reasons: () => [APP_UPDATE_WORDS.tier, APP_UPDATE_WORDS.person],
  title: (op) => APP_UPDATE_WORDS.title(op.apps.length),
  never: (op) => op.apps.map((a) => appNever(a.id)).find((x) => x) ?? null,
  rows,
};

// ----- The Apps list -----

/** Whether Rig can put this app on the card: an id it can check, versions it can read, and not a tool it never installs. */
export function canUpdate(a: AppUpdate): boolean {
  return idOk(a.source === "msstore" ? a.id.toUpperCase() : a.id, a.source) && versionOk(a.version) && versionOk(a.available) && a.version !== a.available && !appNever(a.id);
}

/** Why an app on the list has no tick, or null when it can go on the card. */
export function whyNotUpdate(a: AppUpdate): string | null {
  if (appNever(a.id)) return "Rig never updates remote-control or password tools";
  if (!versionOk(a.version) || !versionOk(a.available)) return "winget doesn't say which version it has";
  return canUpdate(a) ? null : "Rig can't read this one's id";
}

/** The card's op for the ticked apps. */
export const appUpdateOp = (apps: AppUpdate[]): AppUpdateOp => ({ name: "appUpdate", apps: apps.slice(0, MAX_APP_UPDATES).map((a) => ({ id: a.id, source: a.source, from: a.version, to: a.available })) });

/** "Major", "Minor" or "Patch": how big the jump is, from the first number that differs. */
export function jumpOf(from: string, to: string): "major" | "minor" | "patch" {
  const a = from.split(/[.+_-]/), b = to.split(/[.+_-]/);
  if (a[0] !== b[0]) return "major";
  if (a[1] !== b[1]) return "minor";
  return "patch";
}

/** A version named for its year and month, like 7-Zip's 24.09 or Ubuntu's 24.04: a month under ten keeps its zero. */
const YEAR_MONTH = /^[1-4]\d\.0[0-9](?!\d)/;

/**
 * Whether an update may change how the app works: its first number moves. Not for an app that counts up every few weeks,
 * like a browser (Chrome 131 to 132), or is named for its year (2024.1 to 2025.3, 24.09 to 25.00), whose new version is
 * its ordinary, often its security, update. A first number that goes down, or changes from one kind of counting to
 * the other, is the maker numbering it anew, so that's a big jump whatever the numbers are.
 */
export function bigJump(a: Pick<AppUpdate, "version" | "available">): boolean {
  if (jumpOf(a.version, a.available) !== "major") return false;
  const first = (v: string) => Number(/^\d+/.exec(v)?.[0] ?? 0);
  const from = first(a.version), to = first(a.available), years = (n: number) => n >= 1990 && n < 2100;
  if (to < from || years(from) !== years(to)) return true;
  if (years(from) || YEAR_MONTH.test(a.version) || YEAR_MONTH.test(a.available)) return false;
  // Past 40 it counts up often. One just under it is the same app on its way there.
  return from < 40 && !(to >= 40 && to - from <= 2);
}

/** The list as the model sees it: ids, versions and sources, never the names makers wrote. */
export const appUpdatesForModel = (read: AppUpdatesRead | undefined) =>
  read && { checked: new Date(read.at).toISOString(), apps: read.apps.filter(canUpdate).slice(0, 40).map((a) => ({ id: a.id, source: a.source, from: a.version, to: a.available })) };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");

/**
 * The helper's answer as Rig keeps it: `{ apps: [{ id, name, version, available, source }], skipped?: [...] }`, or
 * `{ error }` when winget isn't there or failed. Anything else in it is dropped; it's text from outside.
 */
export function cleanAppUpdates(raw: unknown, now: number): AppUpdatesReply {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (typeof o.error === "string") return { kind: "failed", message: o.missing === true ? APP_UPDATE_WORDS.missing : `Rig couldn't list app updates. ${str(o.error, 300)}`.trim() };
  const apps: AppUpdate[] = [];
  for (const x of Array.isArray(o.apps) ? o.apps.slice(0, 200) : []) {
    const a = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    const source = a.source === "msstore" ? "msstore" : a.source === "winget" ? "winget" : null;
    const id = str(a.id, 128), version = str(a.version, 64), available = str(a.available, 64);
    if (!source || !id || !version || !available || apps.some((p) => p.id.toLowerCase() === id.toLowerCase())) continue;
    apps.push({ id, name: str(a.name, 80) || id, version, available, source });
  }
  const skipped = (Array.isArray(o.skipped) ? o.skipped : []).map((s) => str(s, 80)).filter(Boolean).slice(0, 50);
  return { kind: "done", read: { at: now, apps, ...(skipped.length ? { skipped } : {}) } };
}
