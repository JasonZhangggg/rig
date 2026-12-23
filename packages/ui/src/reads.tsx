// What the pages read from the PC, and remember: the devices, the drivers, the game settings, the event log. The last
// answer to each read is kept per client, PC and read for as long as the window is open, so a page you come back to is
// whole at once, at its full height, while a fresh answer comes in behind it. It lives in memory alone: signing out
// reloads the window, which drops it. A kept answer only shows; every card reads the PC again before it changes anything.
//
// "Not read yet", "couldn't be read" and "read, and there's nothing" stay three different things here, so a page never
// says one for another. ReadFailed is the one way a page says a read failed, with Try again.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { atWords, ownHistory, type Change, type HistoryPoint, type Range, type RigClient } from "@rig/core";
import { keepUnchanged, useActions, useAppSelector } from "./state";
import { whileShown } from "./whileShown";

type Shown<T> =
  /** Nothing here can read it: the website, or a helper too old. */
  | { state: "off" }
  /** Not read yet. `part` is what has come in so far, for a read that arrives in pieces. */
  | { state: "reading"; part?: T }
  /** The last answer and when it came. `failed` says why, when a later read of it failed. */
  | { state: "read"; value: T; at: number; failed?: string }
  | { state: "failed"; message: string };

export type Read<T> = Shown<T> & {
  /** A read is on its way, the first one or another. */
  checking: boolean;
  /** Reads it again. What's on screen stays until the answer comes. */
  again: () => void;
};

type Look<T> = (pcId: string, part: (value: T) => void) => Promise<T>;

/** A read that hasn't come back in this long is said to have failed, with a way to try again, and no longer holds up the next one. */
const STUCK_MS = 60_000;
/** What a failure says when the helper gave no reason. */
const NO_REASON = "Try again in a moment.";
/** What a read that hasn't come back says. The PC's own reads wait their turn behind a change Rig is making. */
const NO_ANSWER = "There's no answer yet, so the PC may be busy. It shows here once it comes.";
/** The browser's own words for a request that never got through, in Chrome, Safari and Firefox. */
const OFFLINE = /^(failed to fetch|fetch failed|load failed|network ?error)/i;
/** Why a read failed, as a sentence. Any other TypeError is a fault inside Rig, whose own words help nobody. */
export function reason(e: unknown): string {
  if (e instanceof TypeError) return OFFLINE.test(e.message) ? "Check your internet connection, then try again." : NO_REASON;
  const m = e instanceof Error ? e.message.trim() : "";
  return m ? m.replace(/^./, (c) => c.toUpperCase()).replace(/[^.!?…]$/, "$&.") : NO_REASON;
}

/** One read of one PC: its last answer, and the read on its way. Every screen that shows it shares this. */
class Kept<T> {
  private shown: Shown<T> & { checking: boolean } = { state: "reading", checking: false };
  private listeners = new Set<() => void>();
  /** The newest read on its way. `n` counts them, so an answer can be told from an older or a newer one. */
  private run: { n: number; at: number } | null = null;
  private runs = 0;
  /** Answers to reads that began before this one never show: a newer one has, or something changed since. */
  private oldest = 1;
  /** What was known of the PC's changes when it was last looked at. */
  private changes: string | null = null;
  private next: (() => void) | null = null;

  constructor(private pcId: string) {}

  get = () => this.shown;
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  private put(s: Shown<T>, checking: boolean) {
    this.shown = { ...s, checking };
    this.listeners.forEach((f) => f());
  }

  /**
   * Reads it. A read already on its way does for both, unless a change was made since it began or the person asked for
   * a fresh one: then another follows it, and the older answer never shows. `quiet` is for one that comes round by
   * itself every few seconds: it isn't "checking".
   */
  look(read: Look<T>, changes: string, { fresh, quiet }: { fresh?: boolean; quiet?: boolean } = {}) {
    if (!quiet && !this.shown.checking) this.put(this.shown, true);
    const run = this.run, waiting = !!run && Date.now() - run.at < STUCK_MS;
    const changed = this.changes !== null && this.changes !== changes;
    this.changes = changes;
    if (changed || (fresh && waiting)) this.oldest = this.runs + 1;
    if (!waiting) this.start(read);
    else if (this.oldest > run.n) this.next = () => this.start(read);
  }

  private start(read: Look<T>) {
    const run = (this.run = { n: ++this.runs, at: Date.now() });
    this.next = null;
    const before = () => (this.shown.state === "read" ? this.shown : null);
    const fail = (message: string) => { const old = before(); this.put(old ? { state: "read", value: old.value, at: old.at, failed: message } : { state: "failed", message }, false); };
    const late = setTimeout(() => { if (this.run === run) fail(NO_ANSWER); }, STUCK_MS);
    const end = (show: () => void) => {
      clearTimeout(late);
      const newest = this.run === run;
      if (newest) this.run = null;
      if (newest && this.next) { if (!this.shown.checking) this.put(this.shown, true); this.next(); return; }
      if (run.n >= this.oldest) show();
    };
    const part = (value: T) => { if (this.run === run && this.shown.state === "reading") this.put({ state: "reading", part: value }, true); };
    let answer: Promise<T>;
    try { answer = read(this.pcId, part); } catch (e) { answer = Promise.reject(e); }
    answer.then(
      // A slow answer that lands after a newer read began still shows: it's newer than what's on screen.
      (value) => end(() => { this.oldest = run.n; this.put({ state: "read", value: keepUnchanged(before()?.value, value), at: Date.now() }, !!this.run && this.shown.checking); }),
      (e) => end(() => { if (!this.run) fail(reason(e)); }),
    );
  }
}

const kept = new WeakMap<RigClient, Map<string, Kept<unknown>>>();

function keptFor<T>(client: RigClient, pcId: string, key: string): Kept<T> {
  let mine = kept.get(client);
  if (!mine) kept.set(client, (mine = new Map()));
  const at = `${pcId}\n${key}`;
  let k = mine.get(at);
  if (!k) mine.set(at, (k = new Kept(pcId)));
  return k as Kept<T>;
}

const appNames = new WeakMap<RigClient, Map<string, string>>();
/** Remembers what Windows calls each app with an update, by its id, so a card can name it once it's off the list too. */
export function keepAppNames(client: RigClient, apps: readonly { id: string; name: string }[]) {
  const names = appNames.get(client) ?? new Map<string, string>();
  for (const a of apps) if (a.name) names.set(a.id.toLowerCase(), a.name);
  appNames.set(client, names);
}
/** Those names, by id in lower case. Undefined until an app list was read, and for a card shown outside the app. */
export const useAppNames = () => appNames.get((useActions() as { client: RigClient } | null)?.client ?? NOBODY);
const NOBODY = {} as RigClient;

/**
 * A read of the PC on screen: its last answer at once if there is one, and a fresh one behind it, on opening and again
 * after any change made or undone in Rig. `read` is null where it can't be made.
 */
export function useRead<T>(key: string, read: Look<T> | null | undefined | false, { onChange = true, also = "", everyMs }: {
  /** Off for a read no change of Rig's touches, or a slow one its page reads again by itself. */
  onChange?: boolean;
  /** Anything else about the PC that means the answer has changed: a new word reads it again. */
  also?: string;
  /** Reads it again this often too, while the window is in view. */
  everyMs?: number;
} = {}): Read<T> {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const changed = useAppSelector((c) => (onChange ? c.data.changed : 0), Object.is);
  const now = `${changed}\n${also}`;
  const entry = useMemo(() => keptFor<T>(client, pcId, key), [client, pcId, key]);
  const shown = useSyncExternalStore(entry.subscribe, entry.get, entry.get);
  const [asked, setAsked] = useState(0);
  const latest = useRef({ read, now });
  latest.current = { read, now };
  const on = !!read;
  const seen = useRef<{ entry: Kept<T>; now: string; asked: number } | null>(null);
  useEffect(() => {
    const was = seen.current?.entry === entry ? seen.current : null;
    seen.current = { entry, now, asked };
    if (!on) { seen.current = null; return; }
    if (was && was.asked === asked && was.now === now) return;
    entry.look(latest.current.read as Look<T>, now, { fresh: !!was && was.asked !== asked });
  }, [entry, on, now, asked]);
  useEffect(() => {
    if (!on || !everyMs) return;
    return whileShown(() => entry.look(latest.current.read as Look<T>, latest.current.now, { quiet: true }), everyMs);
  }, [entry, on, everyMs]);
  const again = useCallback(() => setAsked((n) => n + 1), []);
  return useMemo(() => (on ? { ...shown, checking: shown.checking || shown.state === "reading", again } : { state: "off", checking: false, again }), [on, shown, again]);
}

/** The answer a page can show now, or null when there is none: say why from the read itself. */
export const readValue = <T,>(r: Read<T>): T | null => (r.state === "read" ? r.value : null);

/** How long what's under a part waits for its first read. A slower one shows the rest, and pushes it down once. */
const HOLD_BACK_MS = 5000;

/**
 * True while what sits under a part should wait for it: the first time only, so nothing on screen is pushed down by an
 * answer that lands late, and not for ever, so one slow read doesn't keep a page empty.
 */
export function useHoldBack(...reads: Pick<Read<unknown>, "state">[]): boolean {
  const waiting = reads.some((r) => r.state === "reading");
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setLate(true), HOLD_BACK_MS);
    return () => clearTimeout(t);
  }, [waiting]);
  return waiting && !late;
}

/**
 * Says that a read failed, and offers to try again. The button stays where it is while Rig tries, says so, and keeps
 * the keyboard; once the answer takes its place, the keyboard goes to the section's heading. With an older answer still
 * on screen it says when that's from. Nothing shows while there's nothing to say.
 */
export function ReadFailed({ read, what, said, className = "", chart }: {
  read: Pick<Read<unknown>, "checking" | "again"> & Shown<unknown>;
  /** "the devices": the sentence is "Rig couldn't read the devices." */
  what: string;
  /** The heading over it already says what couldn't be read, so only why shows. */
  said?: boolean;
  className?: string;
  /** In a chart's or a long list's place, sized like an empty one so the page doesn't jump when the answer comes. */
  chart?: boolean;
}) {
  const at = useAt(read.state === "read" ? read.at : 0);
  const why = read.state === "failed" ? read.message : read.state === "read" ? read.failed : undefined;
  if (why === undefined) return null;
  const words = read.state === "read" ? `Rig couldn't read ${what} again just now, so this is from ${at}.` : said ? why : `Rig couldn't read ${what}. ${why}`;
  return (
    <div className={`${chart ? "chart chart-empty lg-failed" : "read-failed"}${className ? ` ${className}` : ""}`}>
      <div className={chart ? "lg-failed-body" : "read-failed-body"} role={chart ? "alert" : undefined}>
        <p className="muted" role={chart ? undefined : "status"}>{words}</p>
        <TryAgain checking={read.checking} again={read.again} />
      </div>
    </div>
  );
}

/** When an answer came: "2:10 PM", with the day once it isn't today. Said anew past midnight, so it stays true while it's on screen. */
export function useAt(t: number): string {
  const [day, setDay] = useState(() => new Date().toDateString());
  useEffect(() => {
    const timer = setTimeout(() => setDay(new Date().toDateString()), new Date().setHours(24, 0, 1, 0) - Date.now());
    return () => clearTimeout(timer);
  }, [day]);
  return atWords(t);
}

function TryAgain({ checking, again }: { checking: boolean; again: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // Runs while the button is still on the page, so whether it has the keyboard can still be told.
  useLayoutEffect(() => {
    const b = ref.current!;
    return () => {
      if (document.activeElement !== b) return;
      const heading = b.closest("[aria-labelledby]")?.getAttribute("aria-labelledby");
      queueMicrotask(() => {
        const h = heading && document.getElementById(heading);
        if (!h || (document.activeElement && document.activeElement !== document.body)) return;
        if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
        h.focus({ preventScroll: true });
      });
    };
  }, []);
  return <button ref={ref} type="button" className="btn sm" aria-disabled={checking || undefined} onClick={() => { if (!checking) again(); }}>{checking ? "Trying again…" : "Try again"}</button>;
}

/** "Check again", for reading once more what's already on screen. It says so while it does, and keeps the keyboard. */
export function CheckAgain({ read, onPress, className = "f-link" }: { read: Pick<Read<unknown>, "checking" | "again">; /** What else the press does, like closing an open card. */ onPress?: () => void; className?: string }) {
  return <button type="button" className={className} aria-disabled={read.checking || undefined} onClick={() => { if (read.checking) return; onPress?.(); read.again(); }}>{read.checking ? "Checking…" : "Check again"}</button>;
}

/** The changes made on the PC, told apart from "not read yet" and "couldn't be read". */
export function useChangesRead(): Read<Change[]> {
  const { refreshChanges } = useActions();
  const { changes, state } = useAppSelector((c) => ({ changes: c.data.changes, state: c.data.changesRead }));
  const [checking, setChecking] = useState(false);
  const again = useCallback(() => { setChecking(true); void refreshChanges().finally(() => setChecking(false)); }, [refreshChanges]);
  if (state === "reading" && !changes.length) return { state, checking: true, again };
  if (state === "failed" && !changes.length) return { state, message: NO_REASON, checking, again };
  return { state: "read", value: changes, at: 0, checking, again };
}

/** The PC's recorded history over a range, and whether it could be read. */
export interface HistoryRead {
  /** Null until the PC's first range is read, and when it couldn't be: `read` says which. */
  points: HistoryPoint[] | null;
  /** The range the points are for, which lags the one asked for until the new one arrives. */
  range: Range | null;
  read: Read<HistoryPoint[]>;
}

/**
 * The on-screen PC's recorded history over a range. Moving to another range keeps the last one on screen until the new
 * one arrives, so nothing blinks out; `range` says which one is showing.
 */
export function useHistoryRead(range: Range): HistoryRead {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const read = useRead<HistoryPoint[]>(`history:${range}`, (id) => client.history(id, range), { onChange: false });
  const last = useRef<{ pcId: string; range: Range; points: HistoryPoint[] } | null>(null);
  if (read.state === "read") last.current = { pcId, range, points: read.value };
  const mine = read.state !== "failed" && last.current?.pcId === pcId ? last.current : null;
  // The drive's older points can be another drive's, which this PC says from when.
  const driveFrom = useAppSelector((c) => c.pc.parts?.ssd?.recordedFrom, Object.is);
  const all = mine?.points ?? null;
  const points = useMemo(() => all && ownHistory(all, driveFrom), [all, driveFrom]);
  return { points, range: mine?.range ?? null, read };
}

/**
 * The on-screen PC's recorded history over a range. Null while it's read, empty when there is none or it couldn't be
 * read: for a chart that shows more when there's history and has nothing to say without it.
 */
export function useHistory(range: Range): HistoryPoint[] | null {
  const h = useHistoryRead(range);
  return h.read.state === "failed" ? NO_POINTS : h.points;
}
const NO_POINTS: HistoryPoint[] = [];
