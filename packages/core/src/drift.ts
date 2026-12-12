// After a Windows update, Rig checks whether its kept changes are still as it left them: big updates are known to put
// some settings back (services, background apps, privacy settings). The helper only reads ("step.drift"); nothing is
// made again without a new card the person approves. This file turns what the helper found into notes on the changes
// and one notification.

import type { Change } from "./client";

/** One step of a change that moved since Rig made it: the places now as they were before, and the places now neither. */
export interface DriftStep { undoId: string; back: string[]; changed: string[] }

/** What Rig found on a change after a Windows update. `build` is the Windows build it found it on. */
export interface ChangeDrift { at: string; build: string; steps: DriftStep[] }

export interface DriftFound { id: string; back: string[]; changed: string[] }

/** The helper's undo ids for the command steps of the changes still applied: what to ask it about. */
export function driftIds(changes: readonly Change[]): string[] {
  return changes.filter((c) => c.status === "applied").flatMap((c) => c.applied.flatMap((a) => (a.step.kind === "command" && a.undo.kind === "command" ? [a.undo.id] : [])));
}

/** Each change with a step the helper found moved, with the note on it. Changes with nothing found are left out. */
export function driftChanges(changes: readonly Change[], found: readonly DriftFound[], build: string, now: number): Change[] {
  const byId = new Map(found.filter((f) => f.back.length + f.changed.length > 0).map((f) => [f.id, f]));
  const at = new Date(now).toISOString();
  return changes.flatMap((c) => {
    if (c.status !== "applied") return [];
    const steps = c.applied.flatMap((a) => {
      if (a.step.kind !== "command" || a.undo.kind !== "command") return [];
      const f = byId.get(a.undo.id);
      return f ? [{ undoId: f.id, back: f.back, changed: f.changed }] : [];
    });
    return steps.length ? [{ ...c, drift: { at, build, steps } }] : [];
  });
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
