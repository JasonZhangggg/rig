// After a Windows update, Rig checks whether its kept changes are still as it left them: big updates are known to put
// some settings back (services, background apps, privacy settings). The helper only reads ("step.drift"); nothing is
// made again without a new card the person approves. This file turns what the helper found into notes on the changes
// and one notification.

import type { Change } from "./client";
import { touchText } from "./change";

/** One step of a change that moved since Rig made it: the places now as they were before, and the places now neither. */
export interface DriftStep { undoId: string; back: string[]; changed: string[] }

/** What Rig found on a change after a Windows update. `build` is the Windows build it found it on. */
export interface ChangeDrift { at: string; build: string; steps: DriftStep[] }

export interface DriftFound { id: string; back: string[]; changed: string[] }

/** A command step of a change still applied, with the places it says it writes. */
const commandSteps = (c: Change) =>
  c.applied.flatMap((a) => (a.step.kind === "command" && a.undo.kind === "command" ? [{ undoId: a.undo.id, places: a.step.cmd.touches.map((t) => `${t.kind}:${touchText(t).toLowerCase()}`) }] : []));

/**
 * The helper's undo ids for the command steps of the changes still applied: what to ask it about. A step is left out when
 * a later applied change writes one of the same places, because that later change is what holds the place now (a change
 * made again from the Changes page, or another change to the same setting).
 */
export function driftIds(changes: readonly Change[]): string[] {
  const applied = changes.filter((c) => c.status === "applied").map((c) => ({ at: Date.parse(c.at), steps: commandSteps(c) }));
  return applied.flatMap((c) =>
    c.steps.filter((s) => !applied.some((o) => o.at > c.at && o.steps.some((os) => os.places.some((p) => s.places.includes(p))))).map((s) => s.undoId));
}

/**
 * What to save after a check: `put` is every change whose note is new, different or gone, and `news` the ones the person
 * hasn't heard about yet. Only the ids Rig asked about count, so a change left out of the ask loses its note, and a note
 * that reads the same as last time keeps its first date and build.
 */
export function driftChanges(changes: readonly Change[], asked: readonly string[], found: readonly DriftFound[], build: string, now: number): { put: Change[]; news: Change[] } {
  const ask = new Set(asked);
  const byId = new Map(found.filter((f) => ask.has(f.id) && f.back.length + f.changed.length > 0).map((f) => [f.id, f]));
  const at = new Date(now).toISOString();
  const put: Change[] = [], news: Change[] = [];
  for (const c of changes) {
    if (c.status !== "applied") continue;
    const steps = commandSteps(c).flatMap((s) => {
      const f = byId.get(s.undoId);
      return f ? [{ undoId: f.id, back: [...f.back].sort(), changed: [...f.changed].sort() }] : [];
    });
    if (!steps.length) {
      if (c.drift) { const { drift: _, ...rest } = c; put.push(rest); }
      continue;
    }
    if (c.drift && JSON.stringify(c.drift.steps) === JSON.stringify(steps)) continue;
    const next = { ...c, drift: { at, build, steps } };
    put.push(next);
    news.push(next);
  }
  return { put, news };
}

/** The one notification for what an update put back, or null when it put nothing back. */
export function driftNotice(drifted: readonly Change[]): { title: string; body: string } | null {
  const back = drifted.filter((c) => c.drift?.steps.some((s) => s.back.length > 0));
  const other = drifted.length - back.length;
  if (!drifted.length) return null;
  const n = back.length || drifted.length;
  const title = back.length
    ? `A Windows update put back ${n === 1 ? "one of your changes" : `${n} of your changes`}`
    : `Something changed ${n === 1 ? "one of your changes" : `${n} of your changes`} after a Windows update`;
  const names = (back.length ? back : drifted).slice(0, 3).map((c) => c.title);
  const more = (back.length ? back : drifted).length - names.length;
  const list = `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  const body = `${list}. You can make ${n === 1 ? "it" : "them"} again from Changes.${back.length && other ? ` ${other} more changed in another way.` : ""}`;
  return { title, body };
}

/** The words on a change Rig found moved, for the Changes page. */
export function driftLine(d: ChangeDrift): string {
  const back = d.steps.flatMap((s) => s.back), changed = d.steps.flatMap((s) => s.changed);
  if (back.length && !changed.length) return "After a Windows update, this is back to how it was before your change.";
  if (!back.length) return "After a Windows update, something else changed what this set.";
  return "After a Windows update, part of this is back to how it was, and part was changed another way.";
}
