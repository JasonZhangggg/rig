// Where the person got to in a guided check (components/Guided.tsx), per PC and kept on this device: the thing to try can
// be a restart, a memory test or a night's sleep, and "Did that help?" has to be there after it. What it found is kept as
// it was, so coming back to it reads the same. Nothing here can change the PC: a card reads and checks its step again.
// One problem doesn't end another: each keeps its own place, the one being worked on first.

import { useSyncExternalStore } from "react";
import type { CheckRow, GuideAnswers, GuideCause, GuideId } from "@rig/core";

export interface GuideRun {
  guide: GuideId;
  answers: GuideAnswers;
  /** The answers in words, for Ask at the end. */
  said: string[];
  rows: CheckRow[];
  causes: GuideCause[];
  /** Which one is being tried. Past the last: they all have been. */
  at: number;
  /** The ones passed over without trying, by id. */
  skipped?: string[];
  /** When it began, in epoch ms. */
  since: number;
  /** A step took the person to another page, so the question follows them there until it's answered or put away. */
  out?: boolean;
}

const KEY = "rig.guide";
/** Long enough for a week without an overclock, or a few nights. */
const KEEP_MS = 21 * 864e5;
type Store = Record<string, GuideRun[]>;

let raw: string | null | undefined;
let cache: Store = {};
const watchers = new Set<() => void>();
const whole = (r: unknown): r is GuideRun => {
  const x = r as GuideRun | null;
  return !!x && typeof x === "object" && typeof x.guide === "string" && Array.isArray(x.causes) && x.causes.every((c) => !!c?.step?.title) && Array.isArray(x.rows) && Array.isArray(x.said) && Number.isInteger(x.at) && Date.now() - x.since < KEEP_MS;
};

function read(): Store {
  let now: string | null = null;
  try { now = localStorage.getItem(KEY); } catch { return cache; }
  if (now === raw) return cache;
  raw = now;
  try { cache = Object.fromEntries(Object.entries(JSON.parse(now ?? "{}") as Record<string, unknown>).map(([id, l]) => [id, Array.isArray(l) ? l.filter(whole) : []] as const).filter(([, l]) => l.length)); } catch { cache = {}; }
  return cache;
}

/** Keeps where they are in one problem, as the one being worked on. Another one's question stops following them about, and waits in the list. */
export const keepGuide = (pcId: string, run: GuideRun) => put(pcId, [run, ...others(pcId, run.guide).map((r) => (r.out ? { ...r, out: false } : r))]);
/** Drops a problem that's done with. */
export const dropGuide = (pcId: string, guide: GuideId) => put(pcId, others(pcId, guide));
const others = (pcId: string, guide: GuideId) => (read()[pcId] ?? []).filter((r) => r.guide !== guide);
function put(pcId: string, runs: GuideRun[]) {
  const { [pcId]: _was, ...rest } = read();
  cache = runs.length ? { ...rest, [pcId]: runs } : rest;
  try { raw = JSON.stringify(cache); localStorage.setItem(KEY, raw); } catch { /* full or blocked: kept for this visit */ }
  watchers.forEach((f) => f());
}

const subscribe = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
const NONE: GuideRun[] = [];
/** The checks still going on this PC, the one being worked on first. */
export const useGuideRuns = (pcId: string): GuideRun[] => useSyncExternalStore(subscribe, () => read()[pcId] ?? NONE, () => NONE);
/** The one being worked on, or null. */
export const useGuideRun = (pcId: string): GuideRun | null => useGuideRuns(pcId)[0] ?? null;
