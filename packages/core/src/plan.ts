// A plan: a fix in several steps in a row, with a restart and a check after it,
// the way a person at the keyboard would carry it out. Ask proposes one
// (propose_plan); every change step is still an ordinary step, checked by Rig's
// own code with its own tier, previewed with its current values, approved in
// the app and undone the usual way. A plan only adds the order, the Restart
// step (Rig's `restart` op), a Check step that reads the same things before the
// first change and again after, and where it stopped, which the desktop keeps
// with the chat so it survives the restart.
//
// Approving: one step at a time is the default. "Together" approves the green
// and amber steps that come next in one go, after Rig has read each one's
// current values; a red step and the restart always stop and ask on their own.

import { askTitle, cardTier, stepsTitle, type CheckContext, type PreviewReply, type Step, type Tier } from "./change";
import type { StepOutcome } from "./client";
import type { DiffRow } from "./model";
import type { OutsideKind } from "./outside";
import { checkRead, type PcReadResult, type PcReadSpec } from "./reads";
import { RESTART_SECONDS } from "./restart";

/** The most steps a plan holds, restart and check included. */
export const PLAN_MAX = 8;
/** The most reads one Check step compares. */
export const CHECK_READS = 4;
/** How long a check's label may be, in characters. */
export const CHECK_LABEL = 40;

/** One thing a Check step reads before the plan's first change and again after: Claude's short name for it and the read. */
export interface CheckRead { label: string; read: PcReadSpec }

/** What one read gave, in a few words: its value, or that it couldn't be read. */
export interface CheckValue { ok: boolean; value: string }

export type PlanItem =
  | {
      kind: "change";
      step: Step;
      /** Rig's tier for this step alone, from its own checker. */
      tier: Tier;
      /** What the step changes, as the card's rows; a fix's are read again with its current values when it's reviewed. */
      rows: DiffRow[];
      /** The helper's read and check, for a command, recipe or native step. */
      preview?: PreviewReply | null;
      /** What happened once it ran, and after Undo. */
      outcome?: StepOutcome | null;
      /** A catalog fix: the change it made in the log, and whether that was undone. */
      changeId?: string;
      undone?: boolean;
      /** A catalog fix that couldn't be made, in plain words. */
      error?: string;
      /** When Rig last read a catalog fix's current values for its rows (ISO time). */
      readAt?: string;
    }
  | {
      kind: "check";
      reads: CheckRead[];
      /** Read before the plan's first change. */
      before?: CheckValue[];
      beforeAt?: string;
      /** Read when the plan reached this step. */
      after?: CheckValue[];
      afterAt?: string;
    };

export type ChangeItem = Extract<PlanItem, { kind: "change" }>;
export type CheckItem = Extract<PlanItem, { kind: "check" }>;

export interface Plan {
  id: string;
  title: string;
  why?: string;
  items: PlanItem[];
  /** waiting: nothing ran yet. running: some steps ran. restarting: the restart is set and Rig waits for Windows to start again. done, stopped (a step failed), declined (Not now). */
  status: "waiting" | "running" | "restarting" | "done" | "stopped" | "declined";
  /** The person chose to approve the green and amber steps together. */
  together?: boolean;
  /** ISO time the restart was set, and the time Rig saw Windows had started again since. */
  restartAt?: string;
  resumedAt?: string;
  /** Every step it ran has been undone. */
  undone?: boolean;
  /** Rig read text from outside this PC earlier in the conversation. */
  tainted?: boolean;
  /** What kinds of text that was, for what the card says (`outsideNotice`). Missing on cards from before Rig kept it. */
  outside?: OutsideKind[];
}

export type ItemState = "waiting" | "ready" | "running" | "done" | "failed" | "refused" | "undone" | "restarting" | "cancelled";

export const isRestart = (i: PlanItem): boolean => i.kind === "change" && i.step.kind === "native" && i.step.op.name === "restart";

/** Where one step stands, from what Rig recorded for it. */
export function itemState(plan: Pick<Plan, "resumedAt">, i: PlanItem): ItemState {
  if (i.kind === "check") return i.after ? "done" : "waiting";
  if (i.step.kind === "fix") return i.error ? "failed" : i.changeId ? (i.undone ? "undone" : "done") : "waiting";
  const a = i.outcome?.apply;
  if (a?.outcome === "applied") {
    if (i.outcome?.undo?.outcome === "undone") return isRestart(i) ? "cancelled" : "undone";
    return isRestart(i) && !plan.resumedAt ? "restarting" : a.result.stopped ? "failed" : "done";
  }
  if (a && (a.outcome === "rolledBack" || a.outcome === "refused" || a.outcome === "limit")) return "failed";
  if (i.preview?.outcome === "refused") return "refused";
  if (i.preview?.outcome === "ready") return "ready";
  return "waiting";
}

const passed = (s: ItemState) => s === "done";
const blocking = (s: ItemState) => s === "failed" || s === "refused" || s === "undone";

/** The step to do next, counted from 0, or -1 when every step is done. */
export function nextIndex(plan: Plan): number {
  return plan.items.findIndex((i) => !passed(itemState(plan, i)));
}

/** The step that stopped the plan (it failed, Rig refused it, or it was undone), or -1. */
export function stoppedAt(plan: Plan): number {
  const at = nextIndex(plan);
  return at >= 0 && blocking(itemState(plan, plan.items[at])) ? at : -1;
}

/** A green or amber change step that isn't the restart: the kind "together" approves without stopping. */
export const runsTogether = (i: PlanItem): i is ChangeItem => i.kind === "change" && !isRestart(i) && i.tier <= 2;

/**
 * The steps "together" approves in one go from the next step on: the green and amber ones in a row, up to the first red
 * step, the restart or a check. Empty when the next step must ask on its own.
 */
export function togetherRun(plan: Plan): number[] {
  const out: number[] = [];
  const from = nextIndex(plan);
  if (from < 0 || stoppedAt(plan) >= 0) return out;
  for (let k = from; k < plan.items.length; k++) {
    const i = plan.items[k];
    if (!runsTogether(i)) break;
    out.push(k);
  }
  return out;
}

/** The plan's check step and where it is, if it has one. */
export function checkOf(plan: Plan): { at: number; item: CheckItem } | null {
  const at = plan.items.findIndex((i) => i.kind === "check");
  return at < 0 ? null : { at, item: plan.items[at] as CheckItem };
}

/** The plan's restart step and where it is, if it has one. */
export function restartOf(plan: Plan): { at: number; item: ChangeItem } | null {
  const at = plan.items.findIndex(isRestart);
  return at < 0 ? null : { at, item: plan.items[at] as ChangeItem };
}

/**
 * Whether Windows has started again since the plan's restart was set, so the plan goes on: from when Windows last started,
 * or, where that can't be read, from when the app opened (Windows closes it at the restart).
 */
export function resumeDue(plan: Plan, bootedAt: number | null, appOpenedAt: number): boolean {
  if (plan.status !== "restarting" || !plan.restartAt || plan.resumedAt) return false;
  const r = restartOf(plan);
  if (!r || itemState(plan, r.item) !== "restarting") return false;
  const set = Date.parse(plan.restartAt);
  return bootedAt != null ? bootedAt > set : appOpenedAt > set + RESTART_SECONDS * 1000;
}

/** The plan after Rig saw Windows had started again: the restart is done, and the steps after it are next. */
export function resumed(plan: Plan, at: Date): Plan {
  return { ...plan, status: "running", resumedAt: at.toISOString() };
}

/**
 * The steps the plan's Undo puts back, in the order it puts them back: every step it ran that can be undone, newest
 * first. The restart is never among them, and neither is a step that has nothing to undo (`canUndo` says which).
 */
export function undoOrder(plan: Plan, canUndo: (i: ChangeItem) => boolean): number[] {
  const out: number[] = [];
  plan.items.forEach((i, k) => {
    if (i.kind !== "change" || isRestart(i) || itemState(plan, i) !== "done" || !canUndo(i)) return;
    out.push(k);
  });
  return out.reverse();
}

/** How many steps are done, of how many. A restart counts once Windows has started again; a check once it has read. */
export function progress(plan: Plan): { done: number; total: number } {
  return { done: plan.items.filter((i) => passed(itemState(plan, i))).length, total: plan.items.length };
}

/**
 * The plan's status once a step changed: restarting while the restart waits for Windows, done when every step is,
 * stopped at a step that failed, was refused or was undone, running once a step ran, waiting before.
 */
export function settle(plan: Plan): Plan {
  if (plan.status === "declined") return plan;
  const r = restartOf(plan);
  const rs = r ? itemState(plan, r.item) : null;
  if (rs === "restarting") return { ...plan, status: "restarting" };
  // Cancel stopped the restart: the plan waits at it again.
  const p = rs === "cancelled" && plan.restartAt ? { ...plan, restartAt: undefined } : plan;
  if (nextIndex(p) < 0) return { ...p, status: "done" };
  if (stoppedAt(p) >= 0) return { ...p, status: "stopped" };
  const started = p.items.some((i) => { const st = itemState(p, i); return st === "done" || st === "cancelled"; });
  return { ...p, status: started ? "running" : "waiting" };
}

/** A step's name on the plan's track, as something to do: "Turn Game Mode on", "Restart the PC". */
export function itemTitle(i: PlanItem, word = "PC"): string {
  if (i.kind === "check") return i.reads.length === 1 ? `Check ${i.reads[0].label}` : "Check it worked";
  if (isRestart(i)) return `Restart the ${word}`;
  return askTitle(stepsTitle([i.step]));
}

// ----- The check: values in a few words, before and after -----

const META = /^(PS|__)/;
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function scalar(v: unknown): string {
  if (v === null || v === undefined) return "Not set";
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (typeof v === "string") return oneLine(v) || "Empty";
  if (typeof v === "number") return String(v);
  return oneLine(JSON.stringify(v));
}

/**
 * What a read printed, in a few words for the check's row: a registry value's data, a single property's value, or the
 * name in brackets at the end of a line such as powercfg's "Power Scheme GUID: … (High performance)".
 */
export function checkValueText(text: string): string {
  const t = text.trim();
  try {
    let j: unknown = JSON.parse(t);
    if (Array.isArray(j)) {
      if (j.length === 0) return "None";
      if (j.length > 1) return `${j.length} found`;
      j = j[0];
    }
    if (j && typeof j === "object") {
      const o = j as Record<string, unknown>;
      if ("data" in o && "value" in o) return o.type === "absent" ? "Not set" : scalar(o.data);
      const keys = Object.keys(o).filter((k) => !META.test(k));
      if (keys.length === 1) return short(scalar(o[keys[0]]));
      return short(keys.slice(0, 3).map((k) => `${k}: ${scalar(o[k])}`).join(", "));
    }
    return short(scalar(j));
  } catch { /* plain text */ }
  const line = oneLine(t);
  if (!line) return "Empty";
  const named = /\(([^()]{1,40})\)$/.exec(line);
  if (named) return named[1];
  const at = line.lastIndexOf(" : ");
  return short(at > 0 && !line.includes("\n") ? line.slice(at + 3) : line);
}

export function checkValue(r: PcReadResult | undefined): CheckValue {
  if (!r) return { ok: false, value: "Not read" };
  return r.ok ? { ok: true, value: checkValueText(r.text) } : { ok: false, value: "Couldn't read" };
}

/** The check's rows: each read's name, its value before and after, and whether it moved. */
export function checkRows(c: CheckItem): { label: string; before: CheckValue | null; after: CheckValue | null; changed: boolean | null }[] {
  return c.reads.map((r, k) => {
    const before = c.before?.[k] ?? null;
    const after = c.after?.[k] ?? null;
    const changed = before?.ok && after?.ok ? before.value !== after.value : null;
    return { label: r.label, before, after, changed };
  });
}

/** Each step's own tier, worked out by Rig. A refused step comes back as "refused". */
export function planTiers(steps: Step[]): (Tier | "refused")[] {
  return steps.map((s) => cardTier([s]));
}

/**
 * A CIM date and time, like Win32_OperatingSystem's LastBootUpTime ("20261220091503.500000+060": local time, then the
 * offset from UTC in minutes), in ms. Null for anything else.
 */
export function cimTime(v: unknown): number | null {
  const m = typeof v === "string" ? /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.(\d{1,6}))?([+-])(\d{3})$/.exec(v.trim()) : null;
  if (!m) return null;
  const [, y, mo, d, h, mi, se, frac, sign, off] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se, frac ? Math.floor(Number(`0.${frac}`) * 1000) : 0);
  const t = utc - (sign === "-" ? -1 : 1) * Number(off) * 60_000;
  return Number.isFinite(t) ? t : null;
}

// ----- Making one -----

/** One part of a plan as it's proposed: a change step with its rows, the restart, or a check. */
export type PlanPart = { step: Step; rows: DiffRow[] } | { restart: true } | { check: unknown[] };

/** A check's reads, each held to what reads may do; or what is wrong, in plain words for the model. */
export function checkReads(raw: unknown[]): CheckRead[] | string {
  if (!Array.isArray(raw) || !raw.length || raw.length > CHECK_READS) return `A check names 1 to ${CHECK_READS} reads.`;
  const out: CheckRead[] = [];
  for (const [k, x] of raw.entries()) {
    const r = (x ?? {}) as { label?: unknown; read?: unknown };
    const label = typeof r.label === "string" ? oneLine(r.label) : "";
    if (!label || label.length > CHECK_LABEL) return `Check read ${k + 1}: label must be a short name for what it reads, up to ${CHECK_LABEL} characters, like "Game Mode".`;
    const spec = checkRead(r.read);
    if (typeof spec === "string") return `Check read ${k + 1}: ${spec}`;
    if (spec.kind === "screen" || spec.kind === "log") return `Check read ${k + 1}: a check reads a setting (registry, cim, cmdlet, script, gpu or firmware), not ${spec.kind === "log" ? "a log" : "an app's window"}.`;
    out.push({ label, read: spec });
  }
  return out;
}

/**
 * A plan from its parts, with each change step's tier worked out by Rig's own checker; or what is wrong with it, in plain
 * words for the model. A plan holds 2 to PLAN_MAX steps, at least one change before any restart, at most one restart
 * and one check, and the check comes after the restart.
 */
export function newPlan(id: string, title: string, why: string, parts: PlanPart[], ctx: CheckContext = { tainted: false }): Plan | string {
  if (parts.length < 2 || parts.length > PLAN_MAX) return `A plan has 2 to ${PLAN_MAX} steps. For a single change use propose_change.`;
  const items: PlanItem[] = [];
  for (const [k, part] of parts.entries()) {
    if ("check" in part) {
      if (items.some((i) => i.kind === "check")) return "A plan has at most one check step.";
      if (!items.some((i) => i.kind === "change" && !isRestart(i))) return "A check comes after the changes it checks.";
      const reads = checkReads(part.check);
      if (typeof reads === "string") return reads;
      items.push({ kind: "check", reads });
    } else if ("restart" in part) {
      if (items.some(isRestart)) return "A plan has at most one restart.";
      if (items.some((i) => i.kind === "check")) return "The check comes after the restart, so the restart goes before it.";
      if (!items.some((i) => i.kind === "change")) return "A restart comes after the changes that need it.";
      const step: Step = { kind: "native", op: { name: "restart" } };
      const tier = cardTier([step], ctx);
      items.push({ kind: "change", step, tier: tier === "refused" ? 3 : tier, rows: [] });
    } else {
      const tier = cardTier([part.step], ctx);
      if (tier === "refused") return `Step ${k + 1} isn't allowed.`;
      items.push({ kind: "change", step: part.step, tier, rows: part.rows });
    }
  }
  if (!items.some((i) => i.kind === "change" && !isRestart(i))) return "A plan needs at least one change.";
  return { id, title: oneLine(title).slice(0, 80) || "A plan", ...(why.trim() ? { why: why.trim().slice(0, 300) } : {}), items, status: "waiting", ...(ctx.tainted ? { tainted: true } : {}) };
}
