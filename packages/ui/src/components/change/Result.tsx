import type { ReactNode } from "react";
import { checkStep, DOWNLOAD_WORDS, errorReason, recipeChangeWords, type AppliedStep, type ApplyReply, type Command, type CommandStep, type FoundCommand, type HelperStep, type NativeStep, type RecipeStep, type ScreenLook, type StepOutcome, type UndoReply } from "@rig/core";
import { ChangeList, nativeOf } from "./native";
import { Arrow } from "../Arrow";
import { KeepBar, keepAsking } from "./Keep";
import { useState } from "react";
import { Claim, ClaudeSays, Fact, Printed, ReadCompare, Scripts, TouchList, Untied } from "./parts";
import { clip, declinedLine, limitLine, nativeReach, runCommands, sentinelWords, snapshotted, touchName, touchShort, undoneLine, undoReach, value } from "./words";

type Applied = Extract<ApplyReply, { outcome: "applied" }>;
type RolledBack = Extract<ApplyReply, { outcome: "rolledBack" }>;

/** Things that changed which the command didn't say it would. */
export function AlsoChanged({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <Fact label="Also changed" note="Rig saw these change too, and has no saved copy of them">
      <ul className="cc-plain">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </Fact>
  );
}

/** Everything Rig read about a command that ran: before and after, each place it touched, and what the script printed. */
export function AppliedRead({ reply, pcName }: { reply: Applied; pcName: string }) {
  return (
    <>
      <ReadCompare before={reply.result.before} after={reply.result.after} pcName={pcName} />
      <Fact label="What changed" note="read by Rig before and after"><TouchList label="What changed" rows={reply.result.touches} /></Fact>
      {reply.result.output.trim() && <Printed label="The change script printed" text={reply.result.output} />}
    </>
  );
}

function AppliedResult({ reply, pcName, tidy, undone }: { reply: Applied; pcName: string; tidy?: boolean; undone?: ReactNode }) {
  const read = (
    <>
      <ReadCompare before={reply.result.before} after={reply.result.after} pcName={pcName} />
      <Fact label="What changed" note="read by Rig before and after"><TouchList label="What changed" rows={reply.result.touches} /></Fact>
    </>
  );
  const printed = reply.result.output.trim() && <Printed label="The change script printed" text={reply.result.output} />;
  // In a dialog of its own, what Rig read before and after waits under Technical details, with what it read after an
  // undo in the same fold; what else changed stays out.
  if (tidy) return <><AlsoChanged items={reply.result.alsoChanged} /><TechFold>{read}{printed}{undone}</TechFold></>;
  return <>{read}<AlsoChanged items={reply.result.alsoChanged} />{printed}</>;
}

/** Technical details on a tidy card, or Details on one in the chat: closed until the person opens it. */
export function TechFold({ open, label = "Technical details", children }: { open?: boolean; label?: string; children: ReactNode }) {
  return (
    <details className="cc-tech" open={open}>
      <summary><Arrow />{label}</summary>
      <div className="cc-tech-body">{children}</div>
    </details>
  );
}

const changes = (native: NonNullable<ReturnType<typeof nativeOf>>, reply: Applied) => native.part.changes(native.op, reply.result.before, reply.result.after, native.look);

/** A native op's values before and after, as the helper read them. */
function NativeApplied({ step, reply, looks, undone }: { step: NativeStep; reply: Applied; looks?: ScreenLook[]; undone: boolean }) {
  const native = nativeOf(step.op, looks);
  return (
    <>
      {native?.part.done?.(native.op, reply.result, native.look, undone)}
      {native && !reply.result.stopped && changes(native, reply).length > 0 && <Fact label="What changed" note="read by Rig before and after"><ChangeList label="What changed" changes={changes(native, reply)} /></Fact>}
      <AlsoChanged items={reply.result.alsoChanged} />
    </>
  );
}

/** Why a change that was put back didn't go through: what stopped it in Rig's words, where that says more than that it failed, and the error it printed. */
export function whyStopped(reply: RolledBack) {
  const said = reply.error && !/^The change stopped with an error/.test(reply.error) ? reply.error : "";
  return { said, why: errorReason(reply.result.output || (reply.error ?? "")), printed: reply.result.output.trim() };
}

function RolledBackResult({ reply, native, word }: { reply: RolledBack; native: boolean; word: string }) {
  // The person's own Cancel isn't something that went wrong, and there was nothing to put back.
  if (reply.error?.includes(DOWNLOAD_WORDS.cancelled)) return <div className="cc-first" role="status"><b>{DOWNLOAD_WORDS.cancelled}</b><p>Ask Rig again when you want it.</p></div>;
  const { why, said } = whyStopped(reply);
  const touches = reply.result.touches;
  const saved = touches.filter((t) => snapshotted(t.touch));
  const left = reply.left ?? [];
  const lost = [...touches.filter((t) => !snapshotted(t.touch)).map((t) => <Claim key={touchName(t.touch)} text={touchName(t.touch)} max={96} />), ...reply.result.alsoChanged, ...left];
  return (
    <>
      <div className="cc-first" role="status">
        <b>Rig stopped this and put back what it had saved.</b>
      </div>
      <Fact label="Why">
        <ul className="cc-plain">
          {reply.sentinels.map((s) => (
            <li key={s.sentinel}>{native ? "It" : "The command"} changed {sentinelWords(s.sentinel, word)}, which Rig never lets {native ? "a change touch" : "a command change"}. It went from “{s.before}” to “{s.after}”.</li>
          ))}
          {reply.error && <li>{said || why.words || reply.error}</li>}
        </ul>
      </Fact>
      {saved.length > 0 && <Fact label="Rig put back"><TouchList label="Rig put back" nowWord="to" rows={saved.map((t) => ({ touch: t.touch, now: t.before }))} /></Fact>}
      {lost.length > 0 && <Fact label="Rig couldn't put back" note={left.length ? undefined : "it had no copy"}><ul className="cc-plain">{lost.map((x, i) => <li key={i}>{x}</li>)}</ul></Fact>}
      {!native && reply.result.output.trim() && <Printed label="The change script printed" text={reply.result.output} />}
    </>
  );
}

/** `folded`: what Rig read after the undo goes in the card's one Technical details, not here. */
export function Undone({ undo, readLabel, tidy, folded }: { undo: UndoReply; readLabel: string; tidy?: boolean; folded?: boolean }) {
  return (
    <div className="cc-undone" role="status">
      <p><b>{undoneLine(undo)}</b></p>
      {undo.outcome === "drifted" && undo.changed.length > 0 && <Fact label="Changed since"><ul className="cc-plain">{undo.changed.map((x) => <li key={x}>{x}</li>)}</ul></Fact>}
      {undo.outcome === "undone" && undo.left.length > 0 && <Fact label="Rig couldn't put back"><ul className="cc-plain">{undo.left.map((x) => <li key={x}>{x}</li>)}</ul></Fact>}
      {undo.outcome === "undone" && !folded && (tidy ? <TechFold><Printed label={readLabel} text={undo.printed} /></TechFold> : <Printed label={readLabel} text={undo.printed} />)}
    </div>
  );
}

interface Pair { name: string; before: string; after: string }
const moved = (x: Pair) => x.before !== x.after;

/** What a native op or one of Rig's settings changed, in Rig's own words: Hidden → Shown, never its registry value. Null for any other command. */
export function ownPairs(step: HelperStep, recipe: RecipeStep | undefined, a: Applied, looks?: ScreenLook[]): Pair[] | null {
  const native = step.kind === "native" ? nativeOf(step.op, looks) : null;
  const short = native?.part.readBack?.(native.op, a.result.before, a.result.after);
  if (short) return [short].filter(moved);
  if (native) return native.part.changes(native.op, a.result.before, a.result.after, native.look).map((c) => ({ name: c.place.split("›").pop()!.replace(/:$/, "").trim(), before: c.before, after: c.after })).filter(moved);
  const setting = recipe && recipeChangeWords(recipe, a.result.touches);
  return setting ? [setting].filter(moved) : null;
}

/** The longest value shown at figure size. */
const FIGURE_CHARS = 14;

/**
 * The result first, once a change is applied: what Rig read back, before and after, for the first value that changed,
 * with a tick. The full list is further down the card. Nothing shows once it's undone, or if nothing read differently.
 */
export function ReadBack({ step, recipe, outcome, looks }: { step: HelperStep; recipe?: RecipeStep; outcome: StepOutcome; looks?: ScreenLook[] }) {
  const a = outcome.apply;
  if (a.outcome !== "applied" || a.result.stopped || outcome.undo?.outcome === "undone") return null;
  // A step that only looks, like a scan, leads with what it found: nothing changed to read back.
  const native = step.kind === "native" ? nativeOf(step.op, looks) : null;
  const found = native?.part.found?.(native.op, a.result);
  if (found) return found.node;
  const changed = ownPairs(step, recipe, a, looks) ?? a.result.touches.map((t) => ({ name: touchShort(t.touch), before: value(t.before), after: value(t.after) })).filter(moved);
  if (!changed.length) return null;
  const [first] = changed;
  // A number or a word reads as a figure; anything longer is words, and is never cut short.
  const words = first.before.length > FIGURE_CHARS || first.after.length > FIGURE_CHARS;
  return (
    <div className="cc-readback">
      <p className="cc-readback-head">
        <svg className="cc-check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" pathLength="16" /></svg>
        Rig read it back{changed.length > 1 && <span className="faint"> (1 of {changed.length})</span>}
      </p>
      <p className="cc-readback-pair">
        <span className="cc-readback-name">{clip(first.name, 48)}</span>
        <span className={`cc-readback-values${words ? " is-words" : ""}`}><span className="cc-before">{clip(first.before, 80)}</span><span className="cc-arrow" aria-hidden="true">→</span><span className="sr-only"> changed to </span><b>{clip(first.after, 80)}</b></span>
      </p>
    </div>
  );
}

export interface ResultViewProps {
  step: HelperStep;
  outcome: StepOutcome;
  /** The commands the change script runs, as Rig found them. */
  runs: FoundCommand[];
  pcName: string;
  /** "PC" or "laptop", for the machine the change was made on. */
  word?: string;
  canApply: boolean;
  /** The looks the proposal's screen steps came from. */
  looks?: ScreenLook[];
  busy?: boolean;
  /** On a tidy card: what Rig read waits under Technical details. */
  tidy?: boolean;
  /** `force` puts it back even though something else changed those places since. */
  onUndo: (force?: boolean) => void;
}

/** Undo for a change that ran: what it can reach and its button, or Keep and Go back while a screen change waits. */
export function UndoBar({ step, outcome, runs, pcName, word = "PC", canApply, looks, busy, onUndo }: Omit<ResultViewProps, "tidy">) {
  const a = outcome.apply;
  const [asking, setAsking] = useState(() => a.outcome === "applied" && keepAsking(a.result.keep));
  if (a.outcome !== "applied") return null;
  const native = step.kind === "native" ? nativeOf(step.op, looks) : null;
  const own = native?.part.red?.(native.op, word);
  const reach = step.kind === "command" ? undoReach(step.cmd, a.undo, runs) : nativeReach(a.undo, own?.words ? own : undefined, native?.part.back?.(native.op, native.look));
  const ownButton = native?.part.button;
  const button = typeof ownButton === "function" ? ownButton(native!.op) : ownButton;
  const again = outcome.undo?.outcome === "failed";
  const drifted = outcome.undo?.outcome === "drifted";
  // While a screen change waits for Keep or Go back, Go back is its undo, so the usual Undo waits.
  const waiting = asking && !outcome.undo && canApply;
  return (
    <>
      {step.kind === "native" && a.result.keep && !outcome.undo && canApply && <KeepBar keep={a.result.keep} onBack={() => onUndo()} onKept={() => setAsking(false)} />}
      {drifted && canApply && (
        <div className="cc-undo">
          <p className="faint">Putting it back anyway sets these to what Rig saved, over whatever changed them since.</p>
          <button className="btn sm" type="button" disabled={busy} onClick={() => onUndo(true)}>{busy ? "Undoing…" : "Put back anyway"}</button>
        </div>
      )}
      {(!outcome.undo || again) && button !== "none" && !waiting && (
        <div className="cc-undo">
          {!again && <p className={reach.can ? "faint" : "cc-undo-line none"}>{reach.line}<Untied names={reach.untied} after />{reach.can && !canApply && <> Undo it in the Rig app on {pcName}.</>}</p>}
          {reach.can && canApply && <button className="btn sm" type="button" disabled={busy} onClick={() => onUndo()}>{busy ? (button ? native?.part.busy ?? "Turning it back on…" : "Undoing…") : again ? (button ? "Try again" : "Try undo again") : button ?? "Undo"}</button>}
        </div>
      )}
    </>
  );
}

/** The label over what was read once Undo ran. */
export const readLabelOf = (step: HelperStep) => (step.kind === "command" ? "After undo, the read script printed" : "After undo, Rig read");

/** What happened after Apply: before and after, what else changed, a rollback, and Undo with what it can reach. */
export function ResultView({ step, outcome, runs, pcName, word = "PC", canApply, looks, busy, tidy, onUndo }: ResultViewProps) {
  const a = outcome.apply;
  if (a.outcome === "expired") return <p className="cc-note">This card was too old to run, so nothing changed on {pcName}. Ask again and Rig will read the settings fresh.</p>;
  if (a.outcome === "refused") return <p className="cc-note"><b>Rig didn't run this, so nothing changed on {pcName}.</b> {a.verdict.refused}</p>;
  if (a.outcome === "rolledBack") return <RolledBackResult reply={a} native={step.kind === "native"} word={word} />;
  if (a.outcome === "limit") return <p className="cc-note" role="status">{limitLine(a.until, pcName)}</p>;
  if (a.outcome === "declined") return <p className="cc-note" role="status">{declinedLine(pcName)}</p>;
  const readLabel = readLabelOf(step);
  return (
    <>
      {tidy && step.kind === "command" ? (
        // On a tidy card the undo's line comes first, then one Technical details for everything Rig read.
        <>
          {outcome.undo && <Undone undo={outcome.undo} tidy folded readLabel={readLabel} />}
          <AppliedResult reply={a} pcName={pcName} tidy undone={outcome.undo?.outcome === "undone" && <Printed label={readLabel} text={outcome.undo.printed} />} />
        </>
      ) : (
        <>
          {step.kind === "command" ? <AppliedResult reply={a} pcName={pcName} /> : <NativeApplied step={step} reply={a} looks={looks} undone={outcome.undo?.outcome === "undone"} />}
          {outcome.undo ? <Undone undo={outcome.undo} tidy={tidy} readLabel={readLabel} /> : null}
        </>
      )}
      <UndoBar step={step} outcome={outcome} runs={runs} pcName={pcName} word={word} canApply={canApply} looks={looks} busy={busy} onUndo={onUndo} />
    </>
  );
}

/** A command step in the changes log: Claude's sentence, Rig's before and after, and the scripts that ran. */
export function StepRecord({ applied }: { applied: Extract<AppliedStep, { step: CommandStep }> }) {
  const cmd = applied.step.cmd;
  const reach = undoReach(cmd, applied.undo, recordRuns(cmd));
  return (
    <div className="cc-record">
      <ClaudeSays text={cmd.does} />
      {applied.verify && <ReadCompare before={applied.verify.before} after={applied.verify.after} />}
      <AlsoChanged items={applied.undo.outside} />
      <p className="faint cc-reach">{reach.line}<Untied names={reach.untied} after /></p>
      <Scripts cmd={{ ...cmd, undo: applied.undo.script ?? cmd.undo }} />
    </div>
  );
}

/** The change script's commands for a logged step, by Rig's own check of it. */
export function recordRuns(cmd: Command): FoundCommand[] {
  const v = checkStep({ kind: "command", cmd });
  return runCommands(cmd, v.commands);
}
