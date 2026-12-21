// Watch for it and tell me; check the fix worked. Ask sets these up from a chat (the watch_for tool) or from a card's
// "Check back in 7 days" after a change. They only count what Rig already keeps: the incidents in Windows' events
// (incidents.ts: blue screens, sudden shutdowns, hardware errors, graphics driver resets, disk errors, app crashes)
// and what a custom log wrote (probes.ts). Nothing here reads or changes the PC.
//
//   tell   each time it happens (until it ends), a Windows notification, and the chat shows when.
//   check  on the day, a result: how many since (the change, or when the watch began) against as many days before,
//          with Undo the fix when it didn't help.
//
// A watch that fired and hasn't been seen opens its chat the next time Rig's window comes to the front.

import { incidents, type IncidentKind } from "./incidents";
import type { PCEvent } from "./recordings";
import type { Change } from "./client";
import { CONDITION_MET, type CustomLog } from "./probes";

export type WatchWhat = IncidentKind | "problems" | "log";
export const WATCH_WHATS: WatchWhat[] = ["blueScreen", "shutdown", "hardware", "driverReset", "disk", "appCrash", "problems", "log"];
const PROBLEM_KINDS: IncidentKind[] = ["blueScreen", "shutdown", "hardware", "driverReset", "disk", "appCrash"];

export interface WatchResult {
  /** When Rig counted. */
  at: number;
  after: number;
  before: number;
  days: number;
  verdict: "better" | "same" | "worse" | "none";
  /** When each counted after-incident began, newest first, at most 10. */
  times: number[];
}

export interface Watch {
  id: string;
  machineId: string;
  /** The chat it was set up in, which it opens when it fires. */
  chatId?: string;
  what: WatchWhat;
  /** appCrash: one program by its file name, like game.exe. */
  app?: string;
  /** log: the custom log's id. */
  log?: string;
  /** What it counts, in the person's words: "blue screens", "crashes of Cyberpunk2077.exe". */
  label: string;
  mode: "tell" | "check";
  createdAt: number;
  /** tell: when it stops. check: when Rig checks back. */
  endsAt: number;
  /** The start of "since": the change it checks, or when it began. */
  since: number;
  change?: { id: string; title: string };
  /** tell: when each time it happened began, newest first, at most 20. */
  hits: number[];
  result?: WatchResult;
  state: "watching" | "done" | "stopped";
  /** It fired and its chat hasn't been opened since. */
  unseen?: true;
}

export const WATCH_LIMITS = { maxDays: 30, defaultDays: 7, max: 12 } as const;
const DAY = 864e5;

const WHAT_WORDS: Record<WatchWhat, [string, string]> = {
  blueScreen: ["blue screen", "blue screens"], shutdown: ["sudden shutdown", "sudden shutdowns"], hardware: ["hardware error", "hardware errors"],
  driverReset: ["graphics driver reset", "graphics driver resets"], disk: ["disk error", "disk errors"], appCrash: ["app crash", "app crashes"],
  problems: ["crash or shutdown", "crashes and shutdowns"], log: ["entry", "entries"],
};

/** "1 blue screen", "0 blue screens". */
export function countWords(n: number, w: Pick<Watch, "what" | "label" | "app">): string {
  if (w.what === "log") return `${n} ${n === 1 ? "entry" : "entries"} in "${w.label}"`;
  if (w.what === "appCrash" && w.app) return `${n} crash${n === 1 ? "" : "es"} of ${w.app}`;
  const [one, many] = WHAT_WORDS[w.what];
  return `${n} ${n === 1 ? one : many}`;
}

/** What a watch set up from the chat or a card may hold; anything else is why not, in words for the model. */
export function checkWatch(input: Record<string, unknown>, fill: { id: string; machineId: string; chatId?: string; now: number; changes?: Change[]; logs?: string[] }): Watch | string {
  const what = input.what as WatchWhat;
  if (!WATCH_WHATS.includes(what)) return `what must be one of ${WATCH_WHATS.join(", ")}`;
  const mode = input.mode === "check" ? "check" : input.mode === "tell" ? "tell" : null;
  if (!mode) return "mode must be tell (each time it happens) or check (a result on the day)";
  const days = input.days == null ? WATCH_LIMITS.defaultDays : Number(input.days);
  if (!Number.isFinite(days) || days < 1 || days > WATCH_LIMITS.maxDays) return `days must be 1 to ${WATCH_LIMITS.maxDays}`;
  const app = typeof input.app === "string" && input.app.trim() ? input.app.trim() : undefined;
  if (app && (what !== "appCrash" || !/^[\w .\-()+]{1,80}\.exe$/i.test(app))) return "app is a program's file name like game.exe, and only with appCrash";
  const log = typeof input.log === "string" ? input.log : undefined;
  if (what === "log" && (!log || !(fill.logs ?? []).includes(log))) return `log must be a custom log's id: ${(fill.logs ?? []).join(", ") || "there are none; add one with add_custom_log first"}`;
  let change: Watch["change"];
  let since = fill.now;
  if (input.change_id != null) {
    const c = fill.changes?.find((x) => x.id === input.change_id);
    if (!c) return "change_id must be the id of a change in the PC block's changes";
    change = { id: c.id, title: c.title.slice(0, 120) };
    since = Date.parse(c.at) || fill.now;
  }
  const raw = typeof input.label === "string" ? input.label.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const label = raw || (app ? `crashes of ${app}` : WHAT_WORDS[what][1]);
  return {
    id: fill.id, machineId: fill.machineId, ...(fill.chatId ? { chatId: fill.chatId } : {}), what, ...(app ? { app } : {}), ...(what === "log" ? { log } : {}),
    label, mode, createdAt: fill.now, endsAt: fill.now + Math.round(days) * DAY, since, ...(change ? { change } : {}), hits: [], state: "watching",
  };
}

/** A custom log's entries as times: each event it logged, and each time its condition was met. */
export type LogTimes = (logId: string) => number[];

/** The times a custom log counts for a watch, from what the recorder wrote: each event, and each time its condition was met. */
export function logTimes(log: CustomLog, id: string): number[] {
  const e = log.entries.get(id);
  if (!e) return [];
  return [...e.events.map((x) => x.t), ...e.notes.filter((n) => n.text.startsWith(CONDITION_MET)).map((n) => n.t)];
}

/** When each counted thing began in a window, newest first. */
export function timesIn(w: Watch, events: readonly PCEvent[], logTimes: LogTimes, from: number, to: number): number[] {
  if (w.what === "log") return logTimes(w.log ?? "").filter((t) => t >= from && t < to).sort((a, b) => b - a);
  const kinds = w.what === "problems" ? PROBLEM_KINDS : [w.what];
  return incidents(events)
    .filter((i) => kinds.includes(i.kind) && i.start >= from && i.start < to)
    .filter((i) => !w.app || i.events.some((e) => Object.values(e.facts ?? {}).some((v) => v.toLowerCase() === w.app!.toLowerCase()) || e.message.toLowerCase().includes(w.app!.toLowerCase())))
    .map((i) => i.start).sort((a, b) => b - a);
}

/** A check's result: since the change (or the start) up to now, against as long before. */
export function watchResult(w: Watch, events: readonly PCEvent[], logTimes: LogTimes, now: number): WatchResult {
  const span = Math.max(DAY, now - w.since);
  const after = timesIn(w, events, logTimes, w.since, now);
  const before = timesIn(w, events, logTimes, w.since - span, w.since).length;
  const verdict = after.length === 0 && before === 0 ? "none" : after.length < before ? "better" : after.length > before ? "worse" : "same";
  return { at: now, after: after.length, before, days: Math.max(1, Math.round(span / DAY)), verdict, times: after.slice(0, 10) };
}

/** The result in one line: "Since Roll back the graphics driver: 0 blue screens in 7 days (4 in the 7 days before)." */
export function watchLine(w: Watch, r: WatchResult): string {
  const since = w.change ? `Since "${w.change.title}"` : "Since Rig started watching";
  const days = `${r.days} day${r.days === 1 ? "" : "s"}`;
  return `${since}: ${countWords(r.after, w)} in ${days} (${r.before} in the ${days} before).`;
}

/** What Rig says on the card about a result, after the line: about the fix when it checks one. */
export function verdictWords(w: Pick<Watch, "change">, r: Pick<WatchResult, "verdict">): string {
  const fix = !!w.change;
  switch (r.verdict) {
    case "better": return fix ? "It looks like the fix helped." : "It's happened less than before.";
    case "same": return fix ? "No change, so the fix may not have helped." : "About the same as before.";
    case "worse": return fix ? "It happens more since, so the fix didn't help." : "It's happened more than before.";
    case "none": return "It didn't happen before or since, so there's nothing to compare.";
  }
}

export interface WatchNotice { title: string; body: string; watchId: string }

/**
 * One look at every watch: a tell watch's new times since it last told (each a notice), a check that's due (its result
 * and a notice), and watches past their end. Returns the watches as they stand now and what to tell the person.
 */
export function stepWatches(list: Watch[], events: readonly PCEvent[], logTimes: LogTimes, now: number): { list: Watch[]; notices: WatchNotice[] } {
  const notices: WatchNotice[] = [];
  const out = list.map((w): Watch => {
    if (w.state !== "watching") return w;
    if (w.mode === "check") {
      if (now < w.endsAt) return w;
      const result = watchResult(w, events, logTimes, now);
      notices.push({ watchId: w.id, title: "Rig checked back", body: `${watchLine(w, result)} Open Rig to see more.` });
      return { ...w, result, state: "done", unseen: true };
    }
    const newest = w.hits[0] ?? w.createdAt;
    const fresh = timesIn(w, events, logTimes, Math.max(newest + 1, w.createdAt), Math.min(now, w.endsAt) + 1);
    const next: Watch = fresh.length ? { ...w, hits: [...fresh, ...w.hits].slice(0, 20), unseen: true } : w;
    if (fresh.length) notices.push({ watchId: w.id, title: `Rig saw it: ${w.label}`, body: `${fresh.length === 1 ? "It happened" : `It happened ${fresh.length} times`}, the last at ${new Date(fresh[0]).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}. Open Rig to see more.` });
    return now >= w.endsAt ? { ...next, state: "done" } : next;
  });
  return { list: out, notices };
}

/** Watches as they may be kept: anything malformed dropped. */
export function cleanWatches(raw: unknown): Watch[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((w): w is Watch => !!w && typeof w === "object" && typeof (w as Watch).id === "string" && WATCH_WHATS.includes((w as Watch).what)
    && ((w as Watch).mode === "tell" || (w as Watch).mode === "check") && typeof (w as Watch).endsAt === "number" && Array.isArray((w as Watch).hits)).slice(-50);
}

/** The watches the chat sees in the PC block. */
export function describeWatches(list: Watch[], timeZone?: string): object[] {
  const when = (t: number) => new Date(t).toLocaleString("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" });
  return list.filter((w) => w.state === "watching").slice(0, WATCH_LIMITS.max).map((w) => ({
    id: w.id, label: w.label, mode: w.mode, [w.mode === "check" ? "checksOn" : "until"]: when(w.endsAt), ...(w.change ? { change: w.change.title } : {}), told: w.hits.length,
  }));
}

/**
 * Keeps the watches in a small store and looks at them: the Rig app on the PC (LocalClient) and the demo use the same.
 * `notify` sends a Windows notification.
 */
export class WatchKeeper {
  constructor(private o: { get(): Promise<unknown>; set(v: Watch[]): Promise<void>; notify(n: { title: string; body: string }): void; now(): number }) {}

  async list(): Promise<Watch[]> { return cleanWatches(await this.o.get()); }

  async add(w: Watch): Promise<Watch> {
    const all = await this.list();
    if (all.filter((x) => x.state === "watching").length >= WATCH_LIMITS.max) throw new Error(`Rig already watches for ${WATCH_LIMITS.max} things. Stop one first.`);
    await this.o.set([...all.filter((x) => x.id !== w.id), w]);
    return w;
  }

  async patch(id: string, f: (w: Watch) => Watch): Promise<Watch[]> {
    const all = (await this.list()).map((w) => (w.id === id ? f(w) : w));
    await this.o.set(all);
    return all;
  }

  stop = (id: string) => this.patch(id, (w) => ({ ...w, state: w.state === "watching" ? "stopped" : w.state }));
  seen = (id: string) => this.patch(id, ({ unseen: _u, ...w }) => w);

  /** Looks at every watch against what Rig holds now, keeps what changed and sends each notice. */
  async step(events: readonly PCEvent[], logTimes: LogTimes): Promise<Watch[]> {
    const before = await this.list();
    if (!before.some((w) => w.state === "watching")) return before;
    const { list, notices } = stepWatches(before, events, logTimes, this.o.now());
    if (notices.length || JSON.stringify(list) !== JSON.stringify(before)) await this.o.set(list);
    for (const n of notices) this.o.notify({ title: n.title, body: n.body });
    return list;
  }
}
