import { useEffect, useState } from "react";
import {
  checkRows, helperStep, isRestart, itemState, itemTitle, machineWord, nativeRows, nextIndex, progress, togetherRun, undoOrder,
  type ChangeItem, type CheckItem, type ChatMessage, type DiffRow, type ItemState, type Plan, type PlanItem,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { dateText } from "../../dateText";
import { planCanUndo, type PlanAct } from "../../planActions";
import { useActions, useStillPC } from "../../state";

/** A step's risk in a few words, in its colour: Rig's tier, never the model's. */
function risk(i: PlanItem): { tone: "ok" | "warn" | "bad" | "info"; text: string } {
  if (i.kind === "check") return { tone: "info", text: "Only reads" };
  if (isRestart(i)) return { tone: "bad", text: "Asks first" };
  return i.tier <= 1 ? { tone: "ok", text: "Undoes easily" } : i.tier === 2 ? { tone: "warn", text: "Rig can undo" } : { tone: "bad", text: "Asks first" };
}

/** Each class written out, as the stylesheet check reads them. */
const TONE_CLASS = { ok: "tone-ok", warn: "tone-warn", bad: "tone-bad", info: "tone-info" } as const;
const METER_CLASS = { done: "m-done", bad: "m-bad", warn: "m-warn", now: "m-now", next: "m-next" } as const;

const STATE_WORD: Record<ItemState, string> = {
  waiting: "", ready: "Read", running: "Running", done: "Done", failed: "Didn't go through", refused: "Rig won't do this", undone: "Undone", restarting: "Restarting", cancelled: "Cancelled",
};

/** What the step changes, before and after: a fix's rows, or a native op's from the helper's read. */
function rowsOf(i: ChangeItem): DiffRow[] {
  if (i.step.kind === "fix") return i.rows;
  if (isRestart(i)) return [];
  const read = i.preview?.outcome === "ready" ? i.preview.read : undefined;
  const after = i.outcome?.apply.outcome === "applied" ? i.outcome.apply.result.after : undefined;
  return i.step.kind === "native" ? nativeRows(i.step.op, read, after) ?? [] : [];
}

function Rows({ rows }: { rows: DiffRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="plan-rows">
      {rows.map(([what, was, to]) => <li key={what}><span>{what}</span><s>{was}</s><span aria-hidden="true">→</span><b>{to}</b></li>)}
    </ul>
  );
}

/** The check: each read's name, its value before the plan and after, and whether it moved. */
function CheckTable({ c, word }: { c: CheckItem; word: string }) {
  const rows = checkRows(c);
  return (
    <div className="plan-check">
      <table aria-label="Before and after">
        <thead><tr><th scope="col"><span className="sr-only">Setting</span></th><th scope="col">Before</th><th scope="col">After</th><th scope="col"><span className="sr-only">Result</span></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td className={r.before && !r.before.ok ? "faint" : undefined}>{r.before?.value ?? "Not read"}</td>
              <td className={r.after && !r.after.ok ? "faint" : undefined}>{r.after?.value ?? "Not yet"}</td>
              <td>{r.changed === null ? (r.after ? <span className="chip warn">Couldn't compare</span> : null) : r.changed ? <span className="chip ok">Changed</span> : <span className="chip info">Same</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="faint">{c.afterAt ? `Rig read these before the first change and again ${c.beforeAt ? "after" : "now"}` : `Rig reads these before the first change, and again when the plan gets here`}, on this {word}. The names are Claude's; the values are Windows'.</p>
    </div>
  );
}

/** The restart's line on whether Rig opens again by itself after it. */
function AfterRestartLine() {
  const { host } = useActions();
  const auto = host.autostart;
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { if (auto) void auto.get().then(setOn, () => setOn(null)); }, [auto]);
  if (!auto || on === null) return null;
  if (on) return <p className="plan-note is-ok">Rig starts with Windows, so it opens this plan again after the restart.</p>;
  return (
    <p className="plan-note is-warn">
      Rig doesn't start with Windows. Open Rig after the restart to finish the plan, or{" "}
      <button type="button" className="f-link" onClick={() => void auto.set(true).then(() => setOn(true), () => {})}>start Rig with Windows</button>.
    </p>
  );
}

/**
 * A plan Ask proposed: its steps on a vertical track, each with Rig's colour for its risk, what it does and where it
 * stands. The step that's next opens its own card, the same card it would have alone; the restart counts down with
 * Cancel; the check shows before and after. Where it stands is kept on the chat message, so it survives the restart.
 */
export function PlanCard({ m }: { m: ChatMessage & { plan: Plan } }) {
  const { client, plan: act, ask } = useActions();
  const pc = useStillPC();
  const word = machineWord(pc.kind);
  const p = m.plan;
  const go = (a: PlanAct) => act(m.id, a);
  const [busy, setBusy] = useState(false);
  const press = (a: PlanAct) => { setBusy(true); void go(a).finally(() => setBusy(false)); };
  const next = nextIndex(p);
  const { done, total } = progress(p);
  const run = p.together ? togetherRun(p) : [];
  const runReady = run.length > 0 && run.every((k) => { const i = p.items[k] as ChangeItem; return i.step.kind === "fix" ? !!i.readAt : i.preview?.outcome === "ready"; });
  const greens = p.items.filter((i) => i.kind === "change" && !isRestart(i) && i.tier <= 2).length;
  const undoable = undoOrder(p, planCanUndo);
  const open = p.status !== "declined" && !p.undone;
  const canApply = client.caps.applyChanges;

  // While the restart waits, Rig looks every few seconds whether Windows has started again: in the app on the PC that
  // happens when it opens after the restart; in the demo, once the minute is up.
  useEffect(() => {
    if (p.status !== "restarting") return;
    void go({ kind: "resume" });
    const t = setInterval(() => void go({ kind: "resume" }), 2000);
    return () => clearInterval(t);
  }, [p.status]);

  // A fix that's next reads its current values, so its row shows the PC as it is now.
  const nextItem = next >= 0 ? p.items[next] : undefined;
  useEffect(() => {
    if (!open || !canApply || nextItem?.kind !== "change" || nextItem.step.kind !== "fix" || nextItem.changeId) return;
    void go({ kind: "read", index: next });
  }, [next, open]);

  const status = p.status === "declined" ? { tone: "info", text: "Not now" }
    : p.undone ? { tone: "info", text: "Undone" }
    : p.status === "done" ? { tone: "ok", text: "Done" }
    : p.status === "stopped" ? { tone: "bad", text: "Stopped" }
    : p.status === "restarting" ? { tone: "warn", text: "Restarting" }
    : p.status === "running" ? { tone: "info", text: `${done} of ${total} done` }
    : { tone: "info", text: "Not started" };

  const bootedLine = p.resumedAt && (
    <p className="plan-note is-ok" role="status">Back after the restart: Windows started again on {dateText(Date.parse(p.resumedAt), { month: "short", day: "numeric" })} at {dateText(Date.parse(p.resumedAt), { hour: "numeric", minute: "2-digit" })}, and Rig went on with the plan.</p>
  );

  return (
    <section className={`proposal plan-card${p.status === "done" ? " is-done" : ""}`} aria-label={`Plan: ${p.title}`}>
      <div className="proposal-head">
        <div className="plan-title">
          <span className="plan-kicker">Plan · {total} steps</span>
          <h3>{p.title}</h3>
        </div>
        <span className={`chip ${status.tone}`}>{status.text}</span>
      </div>
      {p.why && <p className="plan-why">{p.why}</p>}
      <div className="plan-meter" role="img" aria-label={`${done} of ${total} steps done`}>
        {p.items.map((i, k) => <i key={k} className={METER_CLASS[meterTone(p, i, k === next && open)]} />)}
      </div>
      {p.tainted && <p className="cc-note cc-outside">This was suggested after reading outside text, like a web page. Check each step is what you asked for.</p>}
      {open && greens > 1 && (p.status === "waiting" || p.status === "running") && canApply && (
        <div className="plan-mode" role="radiogroup" aria-label="How to approve">
          <button type="button" role="radio" aria-checked={!p.together} className={!p.together ? "on" : undefined} onClick={() => void go({ kind: "together", on: false })}>One step at a time</button>
          <button type="button" role="radio" aria-checked={!!p.together} className={p.together ? "on" : undefined} onClick={() => void go({ kind: "together", on: true })}>Green and amber together</button>
        </div>
      )}
      {bootedLine}
      <ol className="plan-track" aria-label="Steps">
        {p.items.map((i, k) => {
          const st = itemState(p, i);
          const now = open && k === next;
          const r = risk(i);
          const cls = st === "done" ? "is-done" : st === "failed" || st === "refused" ? "is-bad" : st === "undone" || st === "cancelled" ? "is-undone" : now ? "is-now" : "is-next";
          const inRun = run.includes(k);
          return (
            <li key={k} className={`plan-step ${cls} ${TONE_CLASS[r.tone]}${isRestart(i) ? " is-restart" : ""}`} aria-current={now ? "step" : undefined}>
              <span className="plan-node" aria-hidden="true">{st === "done" ? "✓" : st === "failed" || st === "refused" ? "!" : isRestart(i) ? "↻" : k + 1}</span>
              <div className="plan-body">
                <div className="plan-line">
                  <b>{itemTitle(i, word)}</b>
                  <span className={`chip ${r.tone}`}>{r.text}</span>
                  {STATE_WORD[st] && st !== "ready" && <span className="plan-state">{STATE_WORD[st]}</span>}
                  {now && st !== "restarting" && <span className="plan-state is-next">Next</span>}
                </div>
                {i.kind === "change" && !(now && !inRun && i.step.kind !== "fix") && <Rows rows={rowsOf(i)} />}
                {i.kind === "change" && i.step.kind === "fix" && i.error && <p className="cc-note cc-no" role="alert">{i.error}</p>}
                {i.kind === "check" && (i.before || i.after || now) && <CheckTable c={i} word={word} />}
                {isRestart(i) && (now || st === "restarting") && <AfterRestartLine />}
                {/* The next step opens its own card, the same card it would have alone. */}
                {now && i.kind === "change" && !inRun && i.step.kind !== "fix" && typeof helperStep(i.step) !== "string" && (
                  <StepCard step={i.step} preview={i.preview} outcome={i.outcome} pcName={pc.name} word={word} canApply={canApply} tainted={p.tainted}
                    place={`Step ${k + 1} of ${total}`}
                    onRead={() => go({ kind: "read", index: k })} onApply={() => go({ kind: "apply", index: k })}
                    onUndo={(force) => go({ kind: "undo", index: k, force })} onDecline={() => go({ kind: "decline" })}
                    onSteps={() => ask("Show me the steps to do this myself.")} />
                )}
                {!now && st === "restarting" && i.kind === "change" && i.step.kind !== "fix" && (
                  <StepCard step={i.step} preview={i.preview} outcome={i.outcome} pcName={pc.name} word={word} canApply={canApply} tainted={p.tainted}
                    onRead={() => {}} onApply={() => {}} onUndo={(force) => go({ kind: "undo", index: k, force })} onDecline={() => go({ kind: "decline" })} onSteps={() => {}} />
                )}
                {now && st === "cancelled" && canApply && (
                  <div className="proposal-foot"><span className="faint">The restart was cancelled. Set it again when you're ready.</span><button type="button" className="btn sm" onClick={() => void go({ kind: "restartAgain" })}>Restart again…</button></div>
                )}
                {now && i.kind === "change" && i.step.kind === "fix" && !inRun && canApply && st !== "failed" && (
                  <div className="proposal-foot plan-act">
                    <span className="faint">Rig's own fix: it notes the old value and puts it back on undo.</span>
                    <button type="button" className="btn primary sm" disabled={busy} onClick={() => press({ kind: "apply", index: k })}>{busy ? "Applying…" : "Apply"}</button>
                  </div>
                )}
                {now && i.kind === "check" && !i.after && (
                  <div className="proposal-foot plan-act"><span className="faint">It only reads.</span><button type="button" className="btn sm" disabled={busy} onClick={() => press({ kind: "check" })}>{busy ? "Checking…" : "Check now"}</button></div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {open && p.together && run.length > 0 && canApply && (
        <div className="plan-together" role="group" aria-label="Approve together">
          <p className="cc-note">{runReady
            ? `Rig read ${run.length === 1 ? `step ${run[0] + 1}` : `steps ${run.slice(0, -1).map((k) => k + 1).join(", ")} and ${run[run.length - 1] + 1}`} as they are now. Approve them together, and Rig runs them in order. ${p.items.some((i) => isRestart(i) || (i.kind === "change" && i.tier === 3)) ? "A red step or the restart still asks on its own." : ""}`.trim()
            : `Rig reads each of the next ${run.length === 1 ? "step" : `${run.length} steps`} first, so you see what changes before you approve.`}</p>
          <div className="proposal-foot">
            {runReady
              ? <button type="button" className="btn primary sm" disabled={busy} onClick={() => press({ kind: "applyRun" })}>{busy ? "Applying…" : `Approve ${run.length === 1 ? "1 step" : `${run.length} steps`}`}</button>
              : <button type="button" className="btn sm" disabled={busy} onClick={() => press({ kind: "readRun" })}>{busy ? "Reading…" : `Read ${run.length === 1 ? "1 step" : `${run.length} steps`}`}</button>}
          </div>
        </div>
      )}
      {(p.status === "done" || p.status === "stopped" || p.status === "running" || p.status === "declined") && undoable.length > 0 && !p.undone && canApply && (
        <div className="proposal-foot plan-undo">
          <span className="faint">Undo puts back {undoable.length === 1 ? "the step that ran" : `the ${undoable.length} steps that ran`}, newest first{p.restartAt ? ". The restart has nothing to put back" : ""}.</span>
          <button type="button" className="btn sm" disabled={busy} onClick={() => press({ kind: "undoAll" })}>{busy ? "Undoing…" : "Undo the plan"}</button>
        </div>
      )}
      {open && p.status === "waiting" && canApply && (
        <div className="proposal-foot"><span className="faint">Nothing changes until you approve a step.</span><button type="button" className="f-link" onClick={() => void go({ kind: "decline" })}>Not now</button></div>
      )}
      {!canApply && <div className="proposal-foot"><span className="faint">Plans run in the Rig app on {pc.name}. Open Rig there to start this one.</span></div>}
    </section>
  );
}

/** One segment of the meter: done green, the step that's next in ink, a failed one red, the rest quiet. */
function meterTone(p: Plan, i: PlanItem, now: boolean): keyof typeof METER_CLASS {
  const st = itemState(p, i);
  if (st === "done") return "done";
  if (st === "failed" || st === "refused") return "bad";
  if (st === "restarting") return "warn";
  return now ? "now" : "next";
}
