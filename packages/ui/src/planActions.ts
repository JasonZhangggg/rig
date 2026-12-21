// What a plan card's buttons do. Every change still goes the one way a step goes: a catalog fix through client.apply,
// a command, recipe or native op through the helper's preview, its nonce and apply, and Undo the same. The plan only
// keeps the order, takes the check's reads before the first change, records the restart, goes on after it, and undoes
// what it ran newest first. Where it stands lives on its chat message, which the desktop keeps in its own store.

import {
  checkOf, checkValue, helperStep, isRestart, itemState, machineWord, nextIndex, resumeDue, resumed, settle, stepsTitle, togetherRun, undoOrder,
  type ChangeItem, type ChatMessage, type Plan, type PlanItem, type PreviewReply, type RigClient, type StepOutcome,
} from "@rig/core";
import { nativeNoUndo, nativeParts, stale, stepHeadline } from "./components/change";
import { undoPlan } from "./components/change/words";

export type PlanAct =
  /** Reads a step's current values (the helper's preview, or a fix's rows). */
  | { kind: "read"; index: number }
  | { kind: "apply"; index: number }
  /** Undo on one step's own card. `force` puts it back even though something else changed those places since. */
  | { kind: "undo"; index: number; force?: boolean }
  /** One step at a time, or the green and amber steps together. */
  | { kind: "together"; on: boolean }
  /** Reads every step "together" would approve, so each shows its values before the one approval. */
  | { kind: "readRun" }
  | { kind: "applyRun" }
  /** Runs the check's reads now. */
  | { kind: "check" }
  /** Sees whether Windows has started again since the plan's restart, and goes on if it has. */
  | { kind: "resume" }
  /** Sets the restart up again after Cancel. */
  | { kind: "restartAgain" }
  | { kind: "undoAll" }
  | { kind: "decline" };

/** The app opened at this moment: Windows closes it at a restart, so a later start means the restart happened, where Windows' start time can't be read. */
export const APP_OPENED = Date.now();

/** Whether the plan's Undo can put this step back: Rig's own fixes and recipes can, a command or op only with a way back. */
export function planCanUndo(i: ChangeItem): boolean {
  const s = i.step;
  if (s.kind === "fix" || s.kind === "recipe") return true;
  if (s.kind === "command") return undoPlan(s.cmd, []).kind !== "none";
  if (isRestart(i) || nativeNoUndo(s.op)) return false;
  const part = nativeParts[s.op.name] as { button?: string | ((op: unknown) => string | undefined) };
  return (typeof part.button === "function" ? part.button(s.op) : part.button) !== "none";
}

export interface PlanDeps {
  client: RigClient;
  pcId: string;
  /** The plan on a message of the chat on screen. */
  planOf: (messageId: string) => Plan | undefined;
  /** Changes the plan where it lives: on screen, or in the saved chat it came from. */
  patch: (messageId: string, f: (p: Plan) => Plan) => void;
  toast: (msg: string) => void;
  fail: (msg: string) => void;
  refreshChanges: () => Promise<void>;
  pcName: () => string;
  pcKind: () => string;
}

const at = <T,>(items: PlanItem[], k: number, f: (i: ChangeItem) => T): PlanItem[] =>
  items.map((i, n) => (n === k && i.kind === "change" ? { ...i, ...f(i) } : i));

/** The plan's actions for the PC on screen, for one press. Each step goes through the same client calls as its own card would. */
export function planActions(d: PlanDeps) {
  const { client, pcId } = d;
  const word = () => machineWord(d.pcKind() as Parameters<typeof machineWord>[0]);
  // What this call has written so far, so each step reads the plan as it now is, before the screen has drawn it.
  const latest = new Map<string, Plan>();
  const fresh = (id: string) => latest.get(id) ?? d.planOf(id);
  const put = (id: string, f: (p: Plan) => Plan) => {
    const was = fresh(id);
    if (!was) return;
    const next = f(was);
    latest.set(id, next);
    d.patch(id, () => next);
  };
  const set = (id: string, f: (p: Plan) => Plan) => put(id, (p) => settle(f(p)));
  const can = () => client.caps.applyChanges && !!client.previewStep && !!client.applyStep && !!client.undoStep;
  const meta = (p: Plan, i: ChangeItem, id: string, commands: Extract<PreviewReply, { outcome: "ready" }>["verdict"]["commands"] = []) => ({
    title: i.step.kind === "fix" ? stepsTitle([i.step]) : stepHeadline(i.step, commands, undefined, word()),
    why: p.why, by: "rig" as const, from: { proposalId: p.id, messageId: id },
  });

  /** The check's reads, as the helper answers them, in a few words each. */
  async function readCheck(p: Plan): Promise<{ values: ReturnType<typeof checkValue>[]; at: string } | null> {
    const c = checkOf(p);
    if (!c || !client.readPc) return null;
    const got = await client.readPc(pcId, c.item.reads.map((r, k) => ({ ...r.read, id: `check-${k}` }))).catch(() => []);
    return { values: c.item.reads.map((_, k) => checkValue(got.find((g) => g.id === `check-${k}`))), at: new Date().toISOString() };
  }

  /** Before the first change: the check's reads as things are now, kept on the plan. */
  async function before(id: string) {
    const p = fresh(id);
    const c = p && checkOf(p);
    if (!p || !c || c.item.before) return;
    const r = await readCheck(p);
    if (r) put(id, (q) => ({ ...q, items: q.items.map((i) => (i.kind === "check" ? { ...i, before: r.values, beforeAt: r.at } : i)) }));
  }

  /** The check's reads again, when the plan has reached it. */
  async function check(id: string) {
    const p = fresh(id);
    const c = p && checkOf(p);
    if (!p || !c || nextIndex(p) !== c.at) return;
    const r = await readCheck(p);
    if (r) set(id, (q) => ({ ...q, items: q.items.map((i) => (i.kind === "check" ? { ...i, after: r.values, afterAt: r.at } : i)) }));
  }

  /**
   * What comes next once a step settled: the check runs by itself, since it only reads, and the next command or op is
   * read so its card shows the PC as it is, as Read current settings would.
   */
  async function onward(id: string) {
    const p = fresh(id);
    if (!p || p.status === "declined" || p.status === "restarting") return;
    const k = nextIndex(p);
    if (k < 0) return;
    const i = p.items[k];
    if (i.kind === "check") await check(id);
    else if (i.step.kind !== "fix" && !i.preview && !i.outcome && !(p.together && togetherRun(p).includes(k))) await read(id, k);
  }

  async function read(id: string, k: number) {
    const p = fresh(id);
    const i = p?.items[k];
    if (!p || !i || i.kind !== "change" || p.status === "declined") return;
    if (i.step.kind === "fix") {
      const rows = await client.preview(pcId, [i.step]);
      put(id, (q) => ({ ...q, items: at(q.items, k, () => ({ rows, error: undefined, readAt: new Date().toISOString() })) }));
      return;
    }
    const h = helperStep(i.step);
    if (typeof h === "string" || !client.previewStep) return;
    const preview = await client.previewStep(pcId, h, !!p.tainted);
    put(id, (q) => ({ ...q, items: at(q.items, k, () => ({ preview, outcome: null })) }));
  }

  /** Runs one step; true when it went through. */
  async function apply(id: string, k: number): Promise<boolean> {
    let p = fresh(id);
    const i0 = p?.items[k];
    if (!p || !i0 || i0.kind !== "change" || p.status === "declined" || nextIndex(p) !== k) return false;
    if (itemState(p, i0) === "done") return true;
    await before(id);
    p = fresh(id)!;
    const i = p.items[k] as ChangeItem;
    if (i.step.kind === "fix") {
      try {
        const change = await client.apply(pcId, [i.step], meta(p, i, id));
        set(id, (q) => ({ ...q, items: at(q.items, k, () => ({ changeId: change.id, undone: false, error: undefined })) }));
      } catch (e) {
        set(id, (q) => ({ ...q, items: at(q.items, k, () => ({ error: e instanceof Error && e.message ? e.message : "Rig couldn't make this change, so nothing was changed." })) }));
        return false;
      }
    } else {
      const pv = i.preview;
      if (pv?.outcome !== "ready" || !client.applyStep) return false;
      if (stale(pv.expiresAt)) { put(id, (q) => ({ ...q, items: at(q.items, k, () => ({ preview: null })) })); return false; }
      const apply = await client.applyStep(pcId, pv.nonce, meta(p, i, id, pv.verdict.commands));
      const restart = isRestart(i) && apply.outcome === "applied";
      set(id, (q) => ({ ...q, ...(restart ? { restartAt: new Date().toISOString(), resumedAt: undefined } : {}), items: at(q.items, k, () => ({ outcome: { apply } as StepOutcome })) }));
      if (apply.outcome !== "applied") return false;
    }
    await d.refreshChanges();
    return true;
  }

  async function undo(id: string, k: number, force?: boolean) {
    const p = fresh(id);
    const i = p?.items[k];
    const was = i?.kind === "change" ? i.outcome : null;
    if (!p || !i || i.kind !== "change" || was?.apply.outcome !== "applied" || !client.undoStep) return;
    if (force ? was.undo?.outcome !== "drifted" : was.undo?.outcome === "undone") return;
    const back = await client.undoStep(pcId, was.apply.undo.id, force);
    set(id, (q) => ({ ...q, items: at(q.items, k, (x) => ({ outcome: { ...x.outcome!, undo: back } })) }));
    await d.refreshChanges();
  }

  async function run(id: string) {
    const p = fresh(id);
    if (!p) return;
    for (const k of togetherRun(p)) {
      const q = fresh(id)!;
      const i = q.items[k] as ChangeItem;
      // Every step was read before the one approval; one too old to run is read again and waits for a fresh approval.
      if (i.step.kind === "fix" ? !i.readAt : i.preview?.outcome !== "ready" || stale(i.preview.expiresAt)) { await read(id, k); return; }
      if (!(await apply(id, k))) return;
    }
  }

  async function undoAll(id: string) {
    const p = fresh(id);
    if (!p) return;
    let left = 0;
    for (const k of undoOrder(p, planCanUndo)) {
      const i = fresh(id)!.items[k] as ChangeItem;
      if (i.step.kind === "fix") {
        if (!i.changeId) continue;
        try { await client.undo(pcId, i.changeId); } catch { left++; break; }
        put(id, (q) => ({ ...q, items: at(q.items, k, () => ({ undone: true })) }));
      } else {
        await undo(id, k);
        if ((fresh(id)!.items[k] as ChangeItem).outcome?.undo?.outcome !== "undone") { left++; break; }
      }
    }
    set(id, (q) => ({ ...q, undone: left === 0 }));
    await d.refreshChanges();
    d.toast(left ? "Rig stopped undoing at a step it couldn't put back. The steps after it are back as they were." : "Undone: every step of the plan that could be put back.");
  }

  async function resume(id: string) {
    const p = fresh(id);
    if (!p || p.status !== "restarting") return;
    const booted = client.bootedAt ? await client.bootedAt(pcId).catch(() => null) : null;
    if (!resumeDue(fresh(id)!, booted, APP_OPENED)) return;
    set(id, (q) => resumed(q, new Date()));
    await onward(id);
  }

  return async (id: string, act: PlanAct) => {
    const p = fresh(id);
    if (!p) return;
    const changes = act.kind !== "check" && act.kind !== "resume" && act.kind !== "together" && act.kind !== "decline";
    if (changes && !can()) { d.toast(`Changes can only be made in the Rig app on ${d.pcName()}.`); return; }
    try {
      switch (act.kind) {
        case "read": return await read(id, act.index);
        case "apply": if (await apply(id, act.index)) await onward(id); return;
        case "undo": return await undo(id, act.index, act.force);
        case "together": put(id, (q) => ({ ...q, together: act.on })); return;
        case "readRun": for (const k of togetherRun(p)) await read(id, k); return;
        case "applyRun": await run(id); await onward(id); return;
        case "check": return await check(id);
        case "resume": return await resume(id);
        case "restartAgain": {
          const r = p.items.findIndex(isRestart);
          if (r < 0 || itemState(p, p.items[r]) !== "cancelled") return;
          set(id, (q) => ({ ...q, restartAt: undefined, items: at(q.items, r, () => ({ preview: null, outcome: null })) }));
          return await read(id, r);
        }
        case "undoAll": return await undoAll(id);
        case "decline": {
          const ran = p.items.filter((i) => itemState(p, i) === "done").length;
          put(id, (q) => ({ ...q, status: "declined" }));
          d.toast(!ran ? "Okay, nothing was changed." : `Okay. ${ran === 1 ? "The step that ran stays" : `The ${ran} steps that ran stay`}; the rest won't run. Undo them from the plan or in Changes.`);
          return;
        }
      }
    } catch (e) {
      d.fail(`Rig couldn't do that step. ${e instanceof Error ? e.message : ""} Try again, and if it keeps happening, restart Rig.`.replace(/\s+/g, " ").trim());
    }
  };
}

/** The newest saved chats' plans waiting on a restart, newest first: where the app looks when it opens. */
export function waitingPlans(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((m) => m.plan?.status === "restarting");
}
