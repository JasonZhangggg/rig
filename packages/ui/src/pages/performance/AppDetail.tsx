// What opens under an app's row: its windows and processes, and what Rig can do about it, each on the usual card.
import { useEffect, useRef, useState } from "react";
import { APP_PROCESS_WORDS, appStep, appTitle, helperStep, leftAloneWhy, runningKind, type AppProcessAction, type HelperStep, type PreviewReply, type RunningApp, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { useActions, useAppSelector, useMachineWord } from "../../state";

export function AppDetail({ app, ended, card, onCard, onDone }: {
  app: RunningApp; ended: boolean; card: AppProcessAction | null; onCard: (a: AppProcessAction | null) => void; onDone: () => void;
}) {
  const kind = runningKind(app), why = leftAloneWhy(kind);
  const lowered = app.priority === "Below normal" || app.priority === "Idle";
  const programs = [app.exe, ...(app.also ?? [])].join(", ");
  const act = (a: AppProcessAction, words: string, main?: boolean) => <OpenButton id="rn-card" open={card === a} className={main ? "btn sm primary" : "btn sm"} onToggle={() => onCard(card === a ? null : a)}>{words}</OpenButton>;
  return (
    <div className="rn-detail">
      {app.hung && !ended && (
        <p className="rn-hung-line"><span className="chip bad">Not responding</span>{`Windows says ${app.name} isn't responding. It may come back by itself in a minute. If it doesn't, end it.`}</p>
      )}
      <dl className="rn-facts">
        {app.windows.length > 0 && (
          <div className="rn-fact rn-windows"><dt>{app.windows.length === 1 ? "Window" : `${app.windows.length} windows`}</dt><dd><ul>{app.windows.map((w, i) => <li key={`${i}${w}`}>{w}</li>)}</ul></dd></div>
        )}
        <div className="rn-fact"><dt>Processes</dt><dd>{app.pids.length}</dd></div>
        <div className="rn-fact"><dt>Program</dt><dd>{programs}</dd></div>
        {app.priority && <div className="rn-fact"><dt>Priority</dt><dd>{app.priority}</dd></div>}
      </dl>
      {ended ? null : why && kind !== "explorer" ? <p className="rn-why faint">{why}</p> : (
        <div className="rn-acts">
          {kind === "explorer" ? (
            <>
              {act("restartExplorer", "Restart File Explorer…")}
              <span className="rn-why faint">{why}</span>
            </>
          ) : (
            <>
              {act("end", "End this app…", app.hung)}
              {/* The one that's open stays as Close, even once what it did would put the other in its place. */}
              {(card === "lower" || card === "normal" ? card === "normal" : lowered) ? act("normal", "Back to normal…") : act("lower", "Lower priority…")}
            </>
          )}
        </div>
      )}
      {card && <OpenCard id="rn-card"><AppCard key={card} step={appStep(app, card)} title={APP_PROCESS_WORDS[card].title(appTitle(app.exe))} why={`You chose to ${card === "end" ? "end" : card === "restartExplorer" ? "restart" : card === "lower" ? "lower the priority of" : "set back to normal"} ${card === "restartExplorer" ? "File Explorer" : app.name} from Performance.`} onClose={() => onCard(null)} onDone={onDone} /></OpenCard>}
    </div>
  );
}

/** The step's card: it reads as it opens, then waits for the person, like the drive rows' cards. */
function AppCard({ step, title, why, onClose, onDone }: { step: HelperStep; title: string; why: string; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const built = helperStep(step);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the app", async () => {
    if (!client.previewStep || typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, built, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) {
    return (
      <div className="rn-own">
        <p className="muted">To do it yourself: press Ctrl+Shift+Esc to open Task Manager, right-click the app, then choose End task, or Go to details and Set priority.</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("start this", async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        onDone();
      })}
      onUndo={(force) => run("undo it", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
        onDone();
      })}
      onDecline={onClose}
      onSteps={() => setSteps(true)} />
  );
}
