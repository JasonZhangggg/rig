// Findings about live readings, held steady: a processor that sits at its "warm" line would otherwise put its finding
// up and take it down every few seconds, and the score with it. They start and stop the way alerts do (alerts.ts
// track): after a while over the line, and only once clearly back under it.

import { track, holdingIds, type AlertTiming, type Track } from "./alerts";
import { findings, type Finding, type HealthInput } from "./health";
import { findSensor } from "./telemetry";

/** How long a live reading has to be over its line before Rig calls it something to look at, and back under it before Rig stops. */
export const LIVE_HOLD_MS = 30_000;
const timing: AlertTiming = { clearMs: LIVE_HOLD_MS, cooldownMs: 0 };

/** Whether a finding judges a reading from this moment: a temperature, or memory in use. */
export const isLive = (id: string) => /^(cpu|gpu)-(hot|warm)$|^gpu-(hotspot-(hot|gap)|vram-hot)$|^disk-hot-|^mem-full$/.test(id);
/** The same part at its other strength: warm and at its limit are one finding, never both at once. */
const otherOf = (id: string) => (/^(cpu|gpu)-hot$/.test(id) ? id.replace("hot", "warm") : /^(cpu|gpu)-warm$/.test(id) ? id.replace("warm", "hot") : null);

/** What's kept from one reading to the next. */
export interface Steady { tracks: Record<string, Track<Finding>>; loads: { t: number; v: number }[] }
export const emptySteady = (): Steady => ({ tracks: {}, loads: [] });

const held = (input: HealthInput, s: Steady): HealthInput => ({ ...input, holding: holdingIds(s), loadLately: Math.max(0, ...s.loads.map((x) => x.v)) });

/** Moves what's held on by one reading. */
export function stepSteady(s: Steady, input: HealthInput, now: number): Steady {
  const load = findSensor(input.snap, "cpu", "load", /total/i)?.value;
  const next: Steady = { tracks: s.tracks, loads: [...s.loads.filter((x) => x.t <= now && now - x.t < LIVE_HOLD_MS), ...(load != null ? [{ t: now, v: load }] : [])] };
  const found = findings(held(input, next)).filter((f) => isLive(f.id)).flatMap((f) => {
    const now = { ...f, holdMs: LIVE_HOLD_MS };
    // Between warm and at its limit, the one that's up stays until the other has lasted, so there's no gap between them.
    const other = s.tracks[f.id]?.alert ? undefined : s.tracks[otherOf(f.id) ?? ""]?.alert;
    return other ? [now, { ...other, holdMs: 0 }] : [now];
  });
  return { ...next, tracks: track<Finding>(s.tracks, found.map(({ since: _s, ...f }: typeof found[number] & { since?: unknown }) => f), now, timing) };
}

/** This reading's findings, with the ones about live readings shown only while they're held. Without `s`, as they are. */
export function steadied(input: HealthInput, s: Steady | undefined): Finding[] {
  if (!s) return findings(input);
  const now = findings(held(input, s));
  const shown = now.filter((f) => !isLive(f.id) || s.tracks[f.id]?.alert);
  // One that has just dropped under its line, or waits for the part's other strength to last, stays in the words it had.
  const staying = Object.entries(s.tracks).flatMap(([id, t]) => (t.alert && !shown.some((f) => f.id === id || f.id === otherOf(id)) ? [t.alert] : []));
  return [...staying.map(({ since: _s, ...f }) => f), ...shown];
}
