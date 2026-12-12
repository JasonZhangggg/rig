// The task shorthand: turn one scheduled task off or on, by its folder and name. The run stops when the task is
// already that way, so undo (the opposite) puts back exactly what was there. Like a device, a task isn't snapshotted:
// the helper reads whether it's on for the card, and the undo script turns it back. The helper's watch on scheduled
// tasks lets a task this step names turn on or off and nothing else, so a step can't change what a task runs.
// commands.json refuses tasks that keep Windows updated, protected or able to restore itself, and Rig's own.

import type { Command } from "../change";
import recipesJson from "../rules/recipes.json";
import { plain, quote } from "./text";

export interface TaskShorthand {
  /** The task's whole name with its folder, as Task Scheduler shows it: \Microsoft\Windows\Autochk\Proxy. */
  path: string;
  enabled: boolean;
}

/** Folders Rig won't turn a task off in, folded. The same list is in commands.json, which checks every command. */
export const KEPT_TASK_FOLDERS = [
  "\\microsoft\\windows\\windows defender\\", "\\microsoft\\windows\\updateorchestrator\\", "\\microsoft\\windows\\windowsupdate\\",
  "\\microsoft\\windows\\waasmedic\\", "\\microsoft\\windows\\installservice\\", "\\microsoft\\windows\\bitlocker\\",
  "\\microsoft\\windows\\exploitguard\\", "\\microsoft\\windows\\systemrestore\\", "\\microsoft\\windows\\softwareprotectionplatform\\",
  "\\microsoft\\windows\\tpm\\",
];

/** The folder (with its \ at both ends) and the name, or null when the path isn't one task written out plainly. */
export function taskParts(path: unknown): { folder: string; name: string } | null {
  if (typeof path !== "string" || path.length > 260 || !plain(path) || path !== path.trim() || /[*?[\]"`$<>|/]/.test(path) || path.includes("\\\\")) return null;
  const m = /^(\\(?:[^\\]+\\)*)([^\\]+)$/.exec(path);
  // A . or .. folder could reach a task in a folder Rig keeps on.
  if (!m || m[2] !== m[2].trim() || m[2].endsWith(".") || m[1].split("\\").some((p) => p === "." || p === "..")) return null;
  return { folder: m[1], name: m[2] };
}

/** A command that turns one scheduled task off or on. */
export function taskCommand(raw: unknown): Command | string {
  const t = (raw ?? {}) as Partial<TaskShorthand>;
  const parts = taskParts(t.path);
  if (!parts) return "path must be one task's folder and name as Task Scheduler shows it, like \\Microsoft\\Windows\\Autochk\\Proxy, in plain letters with no wildcards";
  if (typeof t.enabled !== "boolean") return "enabled must be true (turn it on) or false (turn it off)";
  const folded = parts.folder.toLowerCase();
  const kept = KEPT_TASK_FOLDERS.some((f) => folded.startsWith(f));
  if (!t.enabled && kept) return "Rig won't turn off a task that keeps Windows updated, protected or able to restore itself";
  if (/^righelper-/i.test(parts.name)) return "Rig won't change the task that starts its own helper";
  const at = `-TaskPath ${quote(parts.folder)} -TaskName ${quote(parts.name)}`;
  const off = `Disable-ScheduledTask ${at}`, on = `Enable-ScheduledTask ${at}`;
  const found = `$t = Get-ScheduledTask ${at} -ErrorAction Stop`;
  const path = `${parts.folder}${parts.name}`;
  const run = t.enabled
    ? [found, `if ($t.State -ne 'Disabled') { throw ${quote("This task isn't turned off, so there is nothing to turn on.")} }`, on]
    : [found, `if ($t.State -eq 'Disabled') { throw ${quote("This task is already turned off.")} }`, off];
    // Turning one of those back on has no undo, since undo would turn it off: it gets Rig's strongest check instead.
  if (t.enabled && kept) {
    return { does: `Turns on the scheduled task ${path}, which keeps Windows updated, protected or able to restore itself. Rig doesn't turn these off, so there's no undo.`, read: `Get-ScheduledTask ${at} | Select-Object -Property TaskPath, TaskName, State, Description`, run: run.join("\n"), touches: [{ kind: "task", name: path }] };
  }
  return {
    does: t.enabled
      ? `Turns on the scheduled task ${path}, so Windows runs it on its schedule again. Undo turns it off again.`
      : `Turns off the scheduled task ${path}, so Windows stops running it. It isn't removed, and undo turns it on again.`,
    read: `Get-ScheduledTask ${at} | Select-Object -Property TaskPath, TaskName, State, Description`,
    run: run.join("\n"),
    undo: t.enabled ? off : on,
    touches: [{ kind: "task", name: path }],
  };
}

/** Windows' own scheduled tasks Rig knows are fine to turn off, each with what stops (recipes.json). */
export const TASKS_TO_TURN_OFF = recipesJson.tasks as { path: string; what: string }[];
