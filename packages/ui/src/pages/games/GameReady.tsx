// Ready for games, at the head of the Games page: one verdict ("Ready for games: 5 of 7") with a pip per check, then
// each check as a row with a dot, what it does for games, its value now → what Rig suggests, and its own Change. A
// change goes through the machinery that owns it (packages/core/src/gameReady.ts): a catalog fix through the review
// sheet, a recipe or the DirectX op on Rig's card under its row. Once Rig has changed a row, the row offers Undo, from
// the same change in Changes. Only in the Rig app on the PC itself: the website can't read these.

import { useState } from "react";
import { readyRows, readyVerdict, type Change, type FirmwareState, type GameReadyRead, type HelperStep, type ReadyRow, type RecipeStep, type Step } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { ReviewButton } from "../../components/ReviewButton";
import { ReadFailed, readValue, useHoldBack, useRead } from "../../reads";
import { followLink } from "../shared";
import { useActions, useData, useStillPC } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";

/** Two steps make the same kind of change: the same kind of fix, recipe or op. A recipe can be stored as the command it compiles to. */
function sameStep(a: Step, b: Step): boolean {
  if (a.kind === "fix" && b.kind === "fix") return a.call.kind === b.call.kind;
  if (a.kind === "native" && b.kind === "native") return JSON.stringify(a.op) === JSON.stringify(b.op);
  const recipeId = (s: Step) => (s.kind === "recipe" ? s.id : s.kind === "command" ? (/HwSchMode/.test(s.cmd.run) ? "hags" : /HistoricalCaptureEnabled/.test(s.cmd.run) ? "backgroundRecording" : null) : null);
  return recipeId(a) !== null && recipeId(a) === recipeId(b);
}

/** The newest change still made that made this row ready, for its Undo. */
function madeBy(row: ReadyRow, changes: Change[]): Change | undefined {
  return row.ready && row.want ? changes.find((c) => c.status === "applied" && c.applied.some((a) => sameStep(a.step as Step, row.want!))) : undefined;
}

/** Nothing read yet: what the rows are named and why they matter is known all the same. */
const ASSUMED = { secureBoot: "on", tpm: "on" } as const;
const NOT_READ: GameReadyRead = { hags: null, dx: null, capture: null, history: null, policy: null, build: null };

export function GameReady() {
  const { client, toggleChange, set, go } = useActions();
  const pc = useStillPC();
  const here = useHere();
  const { changes } = useData("changes");
  const [open, setOpen] = useState<string | null>(null);
  const from = useRead<GameReadyRead>("gameReady", here && client.gameReady && ((id) => client.gameReady!(id)));
  // Secure Boot and the security chip come from the slower firmware read; the list waits for both, so no row lands above another.
  const fw = useRead<FirmwareState | null>("firmware", here && client.firmware && ((id) => client.firmware!(id)));
  const wait = useHoldBack(fw), firmware = readValue(fw);
  const rowsOf = (read: GameReadyRead) => readyRows({ read, firmware: wait ? ASSUMED : firmware, gameMode: pc.settings?.gameMode, plans: pc.settings?.powerPlans, displays: pc.displays ?? [], kind: pc.kind });
  if (from.state === "off") return null;
  if (from.state !== "read" || wait) {
    // Its own answer can be in while the firmware's isn't: that's still reading.
    const reading = from.state !== "failed";
    return (
      <section className={reading ? "card gr is-reading" : "card gr"} aria-labelledby="gr-h" aria-busy={reading || from.checking}>
        <h2 id="gr-h" className="gr-title">{reading ? "Checking the settings games care about…" : "Rig couldn't read the settings games care about"}</h2>
        <ReadFailed read={from} what="them" said />
        {reading && <p className="muted gr-sub">Each change shows what it is now first, and Undo puts it back.</p>}
        {/* The first time, the rows' names hold their room, so the games under them don't move when the values come. */}
        {reading && (
          <ul className="gr-list">
            {rowsOf(NOT_READ).map((r) => (
              <li key={r.id} className="gr-row">
                <span className="gr-dot is-quiet" aria-hidden="true" />
                <div className="gr-name"><b>{r.name}</b><span className="faint">{r.why}</span></div>
                <div className="gr-vals"><span className="gr-now" aria-hidden="true">…</span></div>
                <div className="gr-act" />
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  const rows = rowsOf(from.value);
  const v = readyVerdict(rows);
  const counted = rows.filter((r) => !r.maybe);
  const todo = counted.filter((r) => !r.ready);
  const has = (part?: string) => !part || !!pc.parts?.[part];
  const why = (r: ReadyRow) => `You chose ${r.name} from Ready for games on the Games page.`;
  return (
    <section className="card gr" aria-labelledby="gr-h">
      <div className="gr-head">
        <div className="gr-verdict">
          <h2 id="gr-h" className="gr-title">{v.headline}</h2>
          <p className="muted gr-sub">{todo.length ? `${todo.length === 1 ? "One setting" : `${todo.length} settings`} could help your games. Each change shows what it is now first, and Undo puts it back.` : "Every setting Rig checks for games is set the way it suggests."}</p>
        </div>
        <ol className="gr-pips" aria-label={`${v.ready} of ${v.total} ready`}>
          {counted.map((r) => <li key={r.id} className={r.ready ? "is-ready" : "is-look"} title={`${r.name}: ${r.ready ? "ready" : "worth a change"}`} />)}
        </ol>
      </div>
      <ReadFailed read={from} what="the settings games care about" />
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
                <span className="sr-only">{r.ready ? "Ready: " : r.maybe ? (r.suggest ? "If your screen has it: " : "") : "Worth a change: "}</span>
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
                {r.step && (r.step.kind === "fix" ? <ReviewButton steps={[r.step]} why={why(r)}>Change…</ReviewButton>
                  : <OpenButton id="gr-card" open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)}>Change…</OpenButton>)}
                {r.open && has(r.open.part) && <button type="button" className="btn sm" onClick={() => followLink(r.open!, { set, go })}>{r.open.label}</button>}
                {!r.step && made && <button type="button" className="btn sm" onClick={() => void toggleChange(made.id)}>Undo</button>}
              </div>
              {open === r.id && r.step && r.step.kind !== "fix" && (
                <OpenCard id="gr-card" className="gr-card">
                  <RecipeCard step={r.step as HelperStep | RecipeStep} title={`${r.name}: ${r.suggest}`} why={why(r)}
                    onClose={() => setOpen(null)} onChanged={from.again} />
                </OpenCard>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
