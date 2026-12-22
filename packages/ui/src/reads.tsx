// What the pages read from the PC, and remember: the devices, the drivers, the game settings, the event log. The last
// answer to each read is kept per client, PC and read for as long as the window is open, so a page you come back to is
// whole at once, at its full height, while a fresh answer comes in behind it. It lives in memory alone: signing out
// reloads the window, which drops it. A kept answer only shows; every card reads the PC again before it changes anything.
//
// "Not read yet", "couldn't be read" and "read, and there's nothing" stay three different things here, so a page never
// says one for another. ReadFailed is the one way a page says a read failed, with Try again.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ownHistory, type Change, type HistoryPoint, type Range, type RigClient } from "@rig/core";
import { keepUnchanged, useActions, useAppSelector } from "./state";
import { ago } from "./pages/games/words";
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

/** A read that hasn't come back in this long no longer holds up the next one. */
const STUCK_MS = 60_000;
/** What a failure says when the helper gave no reason. */
const NO_REASON = "Try again in a moment.";
/** Why a read failed, as a sentence. A TypeError is the browser's own "Failed to fetch": no connection. */
export function reason(e: unknown): string {
  if (e instanceof TypeError) return "Check your internet connection, then try again.";
  const m = e instanceof Error ? e.message.trim() : "";
  return m ? m.replace(/^./, (c) => c.toUpperCase()).replace(/[^.!?…]$/, "$&.") : NO_REASON;
}

/** One read of one PC: its last answer, and the read on its way. Every screen that shows it shares this. */
class Kept<T> {
  private shown: Shown<T> & { checking: boolean } = { state: "reading", checking: false };
  private listeners = new Set<() => void>();
  private run: { at: number; changes: string | null } | null = null;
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
  look(read: Look<T>, changes: string | null, { fresh, quiet }: { fresh?: boolean; quiet?: boolean } = {}) {
    if (!quiet && !this.shown.checking) this.put(this.shown, true);
    if (this.run && Date.now() - this.run.at < STUCK_MS) {
      const changed = this.run.changes !== null && changes !== null && this.run.changes !== changes;
      if (changed || fresh) this.next = () => this.start(read, changes);
      return;
    }
    this.start(read, changes);
  }

  private start(read: Look<T>, changes: string | null) {
    const run = (this.run = { at: Date.now(), changes });
    this.next = null;
    const end = (s: () => Shown<T>) => {
      if (this.run !== run) return;
      this.run = null;
      if (this.next) this.next(); else this.put(s(), false);
    };
    const before = () => (this.shown.state === "read" ? this.shown : null);
    const part = (value: T) => { if (this.run === run && this.shown.state === "reading") this.put({ state: "reading", part: value }, true); };
    let answer: Promise<T>;
    try { answer = read(this.pcId, part); } catch (e) { answer = Promise.reject(e); }
    answer.then(
      (value) => end(() => ({ state: "read", value: keepUnchanged(before()?.value, value), at: Date.now() })),
      (e) => end(() => { const old = before(); return old ? { state: "read", value: old.value, at: old.at, failed: reason(e) } : { state: "failed", message: reason(e) }; }),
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

/** The changes made and undone on the PC, as one word that's different once any is. Null until they're read. */
const changesKey = (read: boolean, changes: Change[]) => (read ? changes.map((c) => c.id + c.status).join() : null);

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
  const changes = useAppSelector((c) => (onChange ? changesKey(c.data.changesRead === "read", c.data.changes) : null), Object.is);
  const now = changes === null ? null : `${changes}\n${also}`;
  const entry = useMemo(() => keptFor<T>(client, pcId, key), [client, pcId, key]);
  const shown = useSyncExternalStore(entry.subscribe, entry.get, entry.get);
  const [asked, setAsked] = useState(0);
  const latest = useRef({ read, now });
  latest.current = { read, now };
  const on = !!read;
  const seen = useRef<{ entry: Kept<T>; now: string | null; asked: number } | null>(null);
  useEffect(() => {
    const was = seen.current?.entry === entry ? seen.current : null;
    seen.current = { entry, now, asked };
    if (!on) { seen.current = null; return; }
    // The list of changes arriving isn't a change.
    if (was && was.asked === asked && (was.now === null || was.now === now)) return;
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
 * on screen it says how old that is. Nothing shows while there's nothing to say.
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
  const why = read.state === "failed" ? read.message : read.state === "read" ? read.failed : undefined;
  if (why === undefined) return null;
  const words = read.state === "read" ? `Rig couldn't read ${what} again just now, so this is from ${ago(read.at)}.` : said ? why : `Rig couldn't read ${what}. ${why}`;
  return (
    <div className={`${chart ? "chart chart-empty lg-failed" : "read-failed"}${className ? ` ${className}` : ""}`}>
      <div className={chart ? "lg-failed-body" : "read-failed-body"} role={chart ? "alert" : undefined}>
        <p className="muted" role={chart ? undefined : "status"}>{words}</p>
        <TryAgain checking={read.checking} again={read.again} />
      </div>
    </div>
  );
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
