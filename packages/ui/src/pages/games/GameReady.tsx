// Ready for games, at the head of the Games page: one verdict ("Ready for games: 5 of 7") with a pip per check, then
// each check as a row with a dot, what it does for games, its value now → what Rig suggests, and its own Change. A
// change goes through the machinery that owns it (packages/core/src/gameReady.ts): a catalog fix through the review
// sheet, a recipe or the DirectX op on Rig's card under its row. Once Rig has changed a row, the row offers Undo, from
// the same change in Changes. Only in the Rig app on the PC itself: the website can't read these.

import { useEffect, useState } from "react";
import { readyRows, readyVerdict, type Change, type GameReadyRead, type HelperStep, type ReadyRow, type RecipeStep, type Step } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { useActions, useData, useStillPC } from "../../state";
import { useHere } from "../logs/Recorder";

type Load = { state: "reading" } | { state: "read"; read: GameReadyRead } | { state: "failed" };

/** Two steps make the same kind of change: the same kind of fix, recipe or op. A recipe can be stored as the command it compiles to. */
function sameStep(a: Step, b: Step): boolean {
  if (a.kind === "fix" && b.kind === "fix") return a.call.kind === b.call.kind;
  if (a.kind === "native" && b.kind === "native") return JSON.stringify(a.op) === JSON.stringify(b.op);
  const recipeId = (s: Step) => (s.kind === "recipe" ? s.id : s.kind === "command" ? (/HwSchMode/.test(s.cmd.run) ? "hags" : /HistoricalCaptureEnabled/.test(s.cmd.run) ? "backgroundRecording" : null) : null);
  return recipeId(a) !== null && recipeId(a) === recipeId(b);
}

/** The newest change still made that made this row ready, for its Undo. */
function madeBy(row: ReadyRow, changes: Change[]): Change | undefined {
  return row.ready ? changes.find((c) => c.status === "applied" && c.applied.some((a) => sameStep(a.step as Step, row.want))) : undefined;
}

export function GameReady() {
  const { client, review, toggleChange } = useActions();
  const pc = useStillPC();
  const here = useHere();
  const { changes } = useData("changes");
  const [load, setLoad] = useState<Load>({ state: "reading" });
  const [open, setOpen] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const can = here && !!client.gameReady;
  useEffect(() => {
    if (!can) return;
    let live = true;
    client.gameReady!(pc.id).then((read) => live && setLoad({ state: "read", read })).catch(() => live && setLoad({ state: "failed" }));
    return () => { live = false; };
  }, [can, client, pc.id, tries, changes]);
  if (!can) return null;
  if (load.state !== "read") {
    return (
      <section className="card gr" aria-labelledby="gr-h" aria-busy={load.state === "reading"}>
        <h2 id="gr-h" className="gr-title">{load.state === "reading" ? "Checking the settings games care about…" : "Rig couldn't read the settings games care about"}</h2>
        {load.state === "failed" && <button type="button" className="btn sm" onClick={() => { setLoad({ state: "reading" }); setTries((n) => n + 1); }}>Try again</button>}
      </section>
    );
  }
  const rows = readyRows({ read: load.read, gameMode: pc.settings?.gameMode, plans: pc.settings?.powerPlans, displays: pc.displays ?? [], kind: pc.kind });
  const v = readyVerdict(rows);
  const counted = rows.filter((r) => !r.maybe);
  const todo = counted.filter((r) => !r.ready);
  const change = (r: ReadyRow) => {
    if (!r.step) return;
    if (r.step.kind === "fix") void review([r.step], { by: "you", why: `You chose ${r.name} from Ready for games on the Games page.` });
    else setOpen(open === r.id ? null : r.id);
  };
  return (
    <section className="card gr" aria-labelledby="gr-h">
      <div className="gr-head">
        <div className="gr-verdict">
          <h2 id="gr-h" className="gr-title">{v.headline}</h2>
          <p className="muted gr-sub">{todo.length ? `${todo.length === 1 ? "One setting" : `${todo.length} settings`} could make games smoother. Each change shows what it is now first, and Undo puts it back.` : "Every setting Rig checks for games is set the way it suggests."}</p>
        </div>
        <ol className="gr-pips" aria-label={`${v.ready} of ${v.total} ready`}>
          {counted.map((r) => <li key={r.id} className={r.ready ? "is-ready" : "is-look"} title={`${r.name}: ${r.ready ? "ready" : "worth a change"}`} />)}
        </ol>
      </div>
      <ul className="gr-list">
        {rows.map((r) => {
          const made = madeBy(r, changes);
          return (
            <li key={r.id} className={`gr-row ${r.ready ? "is-ready" : r.maybe ? "is-maybe" : "is-look"}`}>
              <span className="gr-dot" aria-hidden="true" />
              <div className="gr-name">
                <b>{r.name}</b>
                <span className="faint">{r.why}</span>
              </div>
              <div className="gr-vals">
                <span className="sr-only">{r.ready ? "Ready: " : r.maybe ? "If your screen has it: " : "Worth a change: "}</span>
                {r.suggest ? (
                  <>
                    <span className="gr-now">{r.now}</span>
                    <span className="gr-arrow" aria-hidden="true">→</span><span className="sr-only"> Rig suggests </span>
                    <b className="gr-to">{r.suggest}</b>
                    {(r.when || r.note) && <span className="gr-note faint">{[r.note, r.when && `Takes effect ${r.when}.`].filter(Boolean).join(" ")}</span>}
                  </>
                ) : <b className="gr-to">{r.now}</b>}
              </div>
              <div className="gr-act">
                {r.step && <button type="button" className="btn sm" aria-expanded={r.step.kind === "fix" ? undefined : open === r.id} onClick={() => change(r)}>{open === r.id ? "Close" : "Change"}</button>}
                {!r.step && made && <button type="button" className="btn sm" onClick={() => void toggleChange(made.id)}>Undo</button>}
              </div>
              {open === r.id && r.step && r.step.kind !== "fix" && (
                <div className="gr-card">
                  <RecipeCard step={r.step as HelperStep | RecipeStep} title={`${r.name}: ${r.suggest}`} why={`You chose ${r.name} from Ready for games on the Games page.`}
                    onClose={() => setOpen(null)} onChanged={() => setTries((n) => n + 1)} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
