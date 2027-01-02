// A change card in the chat. Every step goes the same three ways (Review, Apply, and Rig checks it), and the card says
// which one it's at and what the next press does. Everything to decide on is one list: what the AI says, what changes, the
// undo and the risk. What runs is open before Apply can be pressed. Once it ran, the card says first whether it worked.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { checkStep, currentCommand, DOWNLOAD_WORDS, helperStep, outsideReason, rulesVersion, settingValue, stepStand, taintedReason, type Command, type FoundCommand, type HelperStep, type Proposal, type RecipeStep, type Refused, type Step, type StepOutcome, type StepStand, type Verdict, writesPolicy } from "@rig/core";
import { Arrow } from "../Arrow";
import { DownloadDone, keptBy } from "./DownloadDone";
import { DownloadProgress, isDownload } from "./DownloadProgress";
import { ElsewhereFoot, lookOf, OutsideText, touchRow, useBusy, useStale, type Look, type Ready } from "./look";
import { knownNative, nativeDoes, nativeOf, nativeOwnDoes, stepCanUndo } from "./native";
import { Claim, CommandList, Fact, Pre, Printed, Scripts, TouchList, ValueRows, type ValueRow } from "./parts";
import { AlsoChanged, AppliedRead, ownPairs, readLabelOf, TechFold, UndoBar, Undone, whyStopped } from "./Result";
import { Settle, showAboveDock } from "./Settle";
import type { StepCardProps } from "./StepCard";
import { declinedLine, limitLine, redWords, saidOnce, saidText, sentinelWords, snapshotted, touchName, touchWhere, undoPlan } from "./words";

export type ChatStepProps = Omit<StepCardProps, "byPerson" | "tidy" | "row" | "place"> & {
  /** Its place in a card of several, from 1. */
  nth?: number;
  /** A step after this one still waits for the person. */
  more?: boolean;
  onSkip?: () => void;
  /** The card has one Undo for all its steps, so this step's own waits under its details. */
  undoBelow?: boolean;
};

type Tone = "ok" | "bad" | "quiet" | "red";
interface Status { text: string; tone: Tone }

/** One step, worked out once for its heading, its status and its body. */
interface Told {
  step: HelperStep | RecipeStep;
  helper?: HelperStep;
  recipe?: RecipeStep;
  look?: Look;
  verdict: Verdict;
  refused?: Refused;
  ready?: Ready;
  /** Why it has to be read again. */
  again?: string;
  /** What came of it, unless it has to be read again. */
  outcome?: StepOutcome;
  declined: boolean;
  title: string;
  status?: Status;
}

const refusal = (refused: string): Refused => ({ status: "refused", why: "refused", commands: [], rulesVersion, refused });
export const newerKind = refusal("This copy of Rig doesn't know this kind of change, so it won't make it. Update Rig, then ask again.");
export const tooOld = "This waited too long to run, so Rig needs to read the settings again. Nothing changed.";
export const AUTO_RAN = "Auto is on, so Rig made this small change without asking. To check each change first, pick Ask every time in the chat box.";

function statusOf(t: Pick<Told, "helper" | "look" | "verdict" | "outcome" | "declined">, word: string, looks: StepCardProps["looks"]): Status | undefined {
  const a = t.outcome?.apply, gone = t.outcome?.undo?.outcome === "undone";
  if (a?.outcome === "applied") {
    const native = t.helper!.kind === "native" ? nativeOf(t.helper!.op, looks) : null;
    const found = native?.part.found?.(native.op, a.result)?.chip;
    if (found) return { text: found.text, tone: found.tone === "ok" ? "ok" : found.tone === "warn" ? "bad" : "quiet" };
    if (gone) return { text: isDownload(t.helper!) ? "Deleted" : "Undone", tone: "quiet" };
    return a.result.stopped ? { text: "Stopped", tone: "bad" } : { text: isDownload(t.helper!) ? "Downloaded" : "Done", tone: "ok" };
  }
  if (a?.outcome === "rolledBack") return a.error?.includes(DOWNLOAD_WORDS.cancelled) ? { text: "Cancelled", tone: "quiet" } : { text: "Didn't work", tone: "bad" };
  if (t.declined) return { text: "Not now", tone: "quiet" };
  if (a) return { text: "Nothing changed", tone: "quiet" };
  if (t.verdict.status === "allowed" && t.verdict.tier === 3) return { text: (t.look!.red.words ?? redWords(t.look!.red.kind, word)).chip, tone: "red" };
  return undefined;
}

/** What the card says about a step, from Rig's own check of it, the helper's read and what came of it. */
function useTold(p: ChatStepProps): Told {
  // Until it's made, a change an older Rig wrote shows the script that would run now.
  const helper = p.step.kind === "recipe" ? helperStep(p.step) : p.step.kind === "command" && !p.outcome ? { ...p.step, cmd: currentCommand(p.step.cmd) } : p.step;
  const fresh = p.preview?.outcome === "ready" ? p.preview : undefined;
  const old = useStale(fresh?.expiresAt);
  const no = (refused: Refused): Told => ({ step: p.step, helper: typeof helper === "string" ? undefined : helper, verdict: refused, refused, declined: false, title: "Rig won't make this change", status: { text: "Nothing changed", tone: "quiet" } });
  if (typeof helper === "string") return no(refusal(`${helper}.`));
  if (helper.kind === "native" && !knownNative(helper.op)) return no(newerKind);
  const verdict = p.preview?.verdict ?? checkStep(helper, { tainted: !!p.tainted, looks: p.looks });
  const recipe = p.step.kind === "recipe" ? p.step : undefined;
  const look = lookOf(helper, verdict, p.pcName, p.word ?? "PC", p.looks, recipe, p.rigBuilt);
  const a = p.outcome?.apply;
  // An apply that came back expired or refused goes back to the card, to read again.
  const back = a?.outcome === "expired" || a?.outcome === "refused" || (a?.outcome === "declined" && (!fresh || old));
  const nothingRan = a?.outcome === "limit" || a?.outcome === "declined";
  const outcome = p.outcome && !back && !(p.declined && nothingRan) ? p.outcome : undefined;
  if (!look || (verdict.status === "refused" && !outcome)) return no(verdict.status === "refused" ? verdict : refusal("This isn't a kind of change Rig makes."));
  const again = a?.outcome === "refused" ? `Rig didn't run this, so nothing changed. ${a.verdict.refused}` : back || (fresh && old) ? tooOld : undefined;
  const t = { step: p.step, helper, recipe, look, verdict, outcome, declined: !!p.declined && !outcome, ready: back || old ? undefined : fresh, again };
  const kept = outcome && keptBy(helper, outcome);
  return { ...t, title: kept ? kept.file : look.ask, status: statusOf(t, p.word ?? "PC", p.looks) };
}

const TONES: Record<Tone, string> = { ok: "chip ok", bad: "chip bad", quiet: "chip quiet", red: "chip tier-red" };
const StatusWord = ({ s }: { s?: Status }) => (s ? <span className={TONES[s.tone]}>{s.text}</span> : null);

const Row = ({ label, tone, children }: { label: string; tone?: string; children: ReactNode }) => (
  <div><dt>{label}</dt><dd className={tone}>{children}</dd></div>
);

/** What the change does: the AI's sentence under its name, or Rig's own. */
function Does({ look }: { look: Look }) {
  const said = look.own ? look.does : saidText(look.does);
  return <Row label={look.own ? "What it does" : "Claude says"}>{said ?? <span className="faint">Claude didn't say what this does.</span>}{look.when && ` ${look.when}`}</Row>;
}

/** How many values a card lists before the rest wait below. */
const SHOWN = 4;

const STAGES = ["Review", "Apply", "Rig checks it"] as const;
/** Where this step is on its way, and what the next press does. */
function Stages({ at, children }: { at: 0 | 1; children: ReactNode }) {
  return (
    <div className="cs-next">
      <ol className="cs-stages" aria-label="Where this change is">
        {STAGES.map((s, i) => <li key={s} className={i === at ? "is-now" : undefined} aria-current={i === at ? "step" : undefined}>{s}</li>)}
      </ol>
      <p>{children}</p>
    </div>
  );
}

/** The step before it ran: one list to decide on, what runs, then Review and Apply. Apply wakes up a moment after what runs is open, so a double press can't apply. */
function Asking({ p, t, reviewing, onReview, onBack }: { p: ChatStepProps; t: Told; reviewing: boolean; onReview: () => Promise<void>; onBack: () => void }) {
  const look = t.look!, ready = t.ready;
  const red = t.verdict.status === "allowed" && t.verdict.tier === 3;
  const live = !!ready && (red || reviewing);
  const [armed, setArmed] = useState(false);
  const [typed, setTyped] = useState("");
  const [ticked, setTicked] = useState(false);
  const [busy, run] = useBusy();
  const [making, setMaking] = useState(false);
  const foot = useRef<HTMLDivElement>(null);
  const review = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  // Back gives way to Not now in the same spot, which wakes a moment later, so a double press can't turn the change down.
  const [backed, setBacked] = useState(false);
  useEffect(() => { if (!backed) return; const timer = setTimeout(() => setBacked(false), 500); return () => clearTimeout(timer); }, [backed]);
  const id = useId();
  useEffect(() => {
    setArmed(false);
    if (!live) {
      if (back.current) review.current?.focus();
      back.current = false;
      return;
    }
    if (reviewing) {
      foot.current?.focus({ preventScroll: true });
      // What runs opens above the foot: Back and Apply come up into view once the card has grown.
      showAboveDock(foot.current);
    }
    const timer = setTimeout(() => setArmed(true), 500);
    return () => clearTimeout(timer);
  }, [live]);
  const { undo, noUndo } = red ? look.red : look.amber;
  const rows = look.rows(ready);
  const cmd = t.helper!.kind === "command" ? t.helper!.cmd : null;
  // Rig reads what a setting is now; what it becomes is only known from the script, so the card says where to look.
  const unknown = ready && cmd?.touches.some((x, i) => x.kind !== "other" && rows[i]?.before !== undefined && rows[i].after === undefined);
  // Where Rig can't work out from the script what it writes, what it changes is only what the AI says.
  const listed = !!cmd && rows.length > 0 && !look.own && !look.proven;
  const words = look.red.words ?? redWords(look.red.kind, p.word);
  const reasons = red ? saidOnce(look.red.reasons, look.red.kind, look.title, look.does, { ...look.red.instead, [taintedReason]: outsideReason(p.outside) ?? taintedReason }) : [];
  const tick = red ? look.confirm(ready) : null;
  const ok = armed && (!red || (typed.trim().toLowerCase() === words.word && (!tick || ticked)));
  const seen = t.helper!.kind === "command" ? "exactly what runs" : "exactly what changes";
  const apply = look.act?.[0] ?? (p.nth ? `Apply step ${p.nth}` : "Apply");
  const go = () => { setMaking(true); run(async () => { try { await p.onApply(); } finally { setMaking(false); } }); };
  return (
    <>
      {red && (
        <div className="cc-first" role="note">
          <b>{words.head}</b>
          {reasons.length > 0 && <ul className="cc-plain">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
        </div>
      )}
      {/* After outside text a red card's own reasons say why it asks for the word, so the general note isn't repeated. */}
      {p.tainted && !(t.verdict.status === "allowed" && t.verdict.reasons.includes(taintedReason)) && <OutsideText read={p.outside} />}
      <dl className="cs-facts">
        <Does look={look} />
        <Row label="Changes">
          {rows.length ? <ValueRows rows={rows} label="What it changes" max={SHOWN} /> : look.plainWhat ? look.what(ready) : "Nothing is listed."}
          {(listed || unknown) && <span className="faint">{[listed && "Claude listed this.", unknown && "The new value is in the change script below."].filter(Boolean).join(" ")}</span>}
        </Row>
        {look.checked && ready && <Row label="Rig checked">{look.checked(ready)}</Row>}
        {/* A change the helper makes says its own undo: a download has nothing to save first, Undo deletes the file. */}
        <Row label="Undo" tone={noUndo ? "cc-no" : undefined}>{!red && look.amber.saved && !look.plainWhat ? "Yes. Rig saves how it is now, and Undo puts it back." : undo}</Row>
        <Row label="Risk" tone={red ? "cs-risk is-high" : t.verdict.status === "allowed" && t.verdict.tier <= 1 ? "cs-risk is-low" : "cs-risk"}>{red ? look.red.risk : look.amber.risk}</Row>
      </dl>
      {look.caution && <p className="callout warn"><strong>Read first:</strong> {look.caution}</p>}
      <TechFold label={t.helper!.kind === "command" ? "What runs" : "Details"} open={live || red || undefined}>
        {cmd ? <Scripts cmd={cmd} open={live || red} read={false} /> : look.folds()}
        <MoreFold open={red || t.helper!.kind !== "command"} bare={t.helper!.kind !== "command"}>
          {(cmd ? rows.length > SHOWN || cmd.touches.some(touchWhere) : rows.length > 0) && <Fact label={look.whatLabel}>{look.what(ready)}</Fact>}
          {look.facts(ready)}
          {cmd && <Fact label="How Rig reads it" id={`${id}-read`}><Pre text={cmd.read} labelledBy={`${id}-read`} /></Fact>}
        </MoreFold>
      </TechFold>
      {t.again && <p className="cc-note" role="status">{t.again}</p>}
      {making && isDownload(t.helper!) ? <DownloadProgress /> : !p.canApply ? <ElsewhereFoot pcName={p.pcName} /> : p.waitsFor ? (
        <div className="cs-foot"><p className="cs-next">{p.waitsFor.failed ? `${p.waitsFor.label} didn't go through, so this one won't run.` : `Apply ${p.waitsFor.label} first.`}</p><button className="btn ghost sm" type="button" onClick={p.onDecline}>Not now</button></div>
      ) : (
        <>
          {live && red && (
            <>
              {tick && <label className="cc-confirm"><input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} disabled={busy} /> {tick}</label>}
              <div className="cc-confirm">
                <label id={`${id}-word`} htmlFor={id}>Type <b>{words.word}</b>{tick ? " and tick the box" : ""} to turn on Apply.</label>
                <input id={id} className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={busy} />
              </div>
            </>
          )}
          <div className="cs-foot" ref={foot} tabIndex={live ? -1 : undefined} {...(live ? { role: "group", "aria-label": "Apply this change?" } : {})}>
            <Stages at={live ? 1 : 0}>
              {making ? (look.admin ? "If Windows asks for permission, choose Yes." : "Making the change, then checking it.")
                : live ? `${look.admin ? "This makes the change now, once Windows has your permission." : "This makes the change now."}${p.more && p.nth ? ` Step ${p.nth + 1} comes after.` : ""}`
                  : `Next you see ${seen}. Nothing changes yet.`}
            </Stages>
            <div className="cs-acts">
              {live && !red ? <button key="back" className="btn ghost sm" type="button" disabled={busy} onClick={() => { back.current = true; setBacked(true); onBack(); }}>Back</button>
                : p.onSkip ? <button key="no" className="btn ghost sm" type="button" disabled={busy || backed} onClick={p.onSkip}>Skip</button>
                  : <button key="no" className="btn ghost sm" type="button" disabled={busy || backed} onClick={p.onDecline}>Not now</button>}
              {live ? <button className={red ? "btn danger sm" : "btn primary sm"} type="button" disabled={!ok || busy} aria-describedby={red && !ok ? `${id}-word` : undefined} onClick={go}>{making ? look.act?.[1] ?? "Applying…" : apply}</button>
                : <button ref={review} className="btn primary sm" type="button" disabled={busy} onClick={() => run(onReview)}>{busy ? "Reading…" : t.again ? "Review again" : "Review"}</button>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Under what runs: the places it changes, the commands Rig found and what it read. Open where nothing else is there. */
function MoreFold({ open, bare, children }: { open: boolean; bare: boolean; children: ReactNode }) {
  if (bare) return <>{children}</>;
  return <details className="cc-fold cs-found" open={open || undefined}><summary><Arrow />More details</summary><div className="cs-more">{children}</div></details>;
}

/** The values that read differently now, in plain words. */
function changedRows(t: Told, looks: StepCardProps["looks"]): ValueRow[] {
  const a = t.outcome!.apply;
  if (a.outcome !== "applied" || a.result.stopped) return [];
  return ownPairs(t.helper!, t.recipe, a, looks) ?? a.result.touches.filter((x) => x.before !== x.after).map((x) => ({ ...touchRow(x.touch), before: settingValue(x.touch, x.before), after: settingValue(x.touch, x.after) }));
}

const Tick = () => <svg className="cs-tick" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** It ran: whether it worked, each value before and after, then what Undo can put back. */
function Ran({ p, t }: { p: ChatStepProps; t: Told }) {
  const [busy, run] = useBusy();
  const o = t.outcome!, a = o.apply, look = t.look!, step = t.helper!;
  if (a.outcome !== "applied") return null;
  const native = step.kind === "native" ? nativeOf(step.op, p.looks) : null;
  const gone = o.undo?.outcome === "undone";
  const found = native?.part.found?.(native.op, a.result);
  const rows = changedRows(t, p.looks);
  const later = step.kind === "native" && step.op.name === "firmware", restarting = step.kind === "native" && step.op.name === "restart";
  const undo = <UndoBar step={step} outcome={o} runs={look.runs} pcName={p.pcName} word={p.word} canApply={p.canApply} looks={p.looks} busy={busy} onUndo={(force) => run(() => p.onUndo(force))} />;
  // A screen change that waits for Keep, and an undo that didn't go through, are never folded away.
  const folded = p.undoBelow && !a.result.keep && !(o.undo && !gone);
  return (
    <>
      {found ? found.node : gone || a.result.stopped ? null : (
        <div className="cs-result" role="status">
          {!p.nth && !restarting && <p className="cs-worked"><Tick />{later ? "It's set, and applies at the next restart." : rows.length ? "It worked. Rig checked it afterwards." : native?.part.done || native?.part.nothing ? "It ran." : a.result.before !== a.result.after ? "It worked. Details shows what changed." : "It ran, and nothing reads differently."}</p>}
          <ValueRows rows={rows} label="What changed" max={8} />
        </div>
      )}
      {o.auto && <p className="cc-note" role="status">{AUTO_RAN}</p>}
      {native?.part.done?.(native.op, a.result, native.look, gone)}
      {!gone && look.when && look.when !== "Takes effect now." && <p className="cc-note">{look.when}</p>}
      {o.undo && <Undone undo={o.undo} folded readLabel={readLabelOf(step)} />}
      {!gone && <AlsoChanged items={a.result.alsoChanged} />}
      <TechFold label="Details">
        {folded && undo}
        <dl className="cs-facts"><Does look={look} /></dl>
        {step.kind === "command" && <AppliedRead reply={a} pcName={p.pcName} />}
        {look.folds()}
        {gone && <AlsoChanged items={a.result.alsoChanged} />}
        {o.undo?.outcome === "undone" && <Printed label={readLabelOf(step)} text={o.undo.printed} />}
      </TechFold>
      {!folded && undo}
    </>
  );
}

/** Rig kept a copy of everything the command could change, so a rollback put all of it back. */
const putsAllBack = (cmd: Command, runs: FoundCommand[]) => { const plan = undoPlan(cmd, runs); return plan.kind === "saved" && !plan.untied.length; };

/** It didn't work, or Rig stopped it: what state that leaves things in, and the real reason. */
function Failed({ p, t }: { p: ChatStepProps; t: Told }) {
  const a = t.outcome!.apply;
  if (a.outcome !== "rolledBack") return null;
  // The person's own Cancel isn't something that went wrong, and there was nothing to put back.
  if (a.error?.includes(DOWNLOAD_WORDS.cancelled)) return <p className="cc-note" role="status">Nothing was kept. Ask Rig again when you want it.</p>;
  const command = t.helper!.kind === "command";
  const touches = a.result.touches, saved = touches.filter((x) => snapshotted(x.touch)), left = a.left ?? [];
  const lost = [...touches.filter((x) => !snapshotted(x.touch)).map((x) => <Claim key={touchName(x.touch)} text={touchName(x.touch)} max={96} />), ...a.result.alsoChanged, ...left];
  const { why, said, printed } = whyStopped(a);
  const whole = !lost.length && (t.helper!.kind !== "command" || putsAllBack(t.helper!.cmd, t.look!.runs));
  return (
    <>
      <p className="cs-failed" role="status">{a.sentinels.length ? "Rig stopped this, and put back what it had saved." : whole ? "This didn't work, and Rig put everything back how it was." : "This didn't work. Rig put back what it had saved."}</p>
      <dl className="cs-facts">
        {a.sentinels.map((s) => <Row key={s.sentinel} label="Why">It changed {sentinelWords(s.sentinel, p.word)}, which Rig never lets a {command ? "command" : "change"} change. It went from “{s.before}” to “{s.after}”.</Row>)}
        {!a.sentinels.length && (
          <>
            {(said || !printed || why.own) && <Row label="Why">{said || why.words || "It stopped without saying why."}</Row>}
            {printed && !why.own && <Row label={said ? "It printed" : "The error"}>{why.words}</Row>}
          </>
        )}
        {lost.length > 0 && <Row label="Not put back">{left.length ? "Rig couldn't put these back:" : "Rig had no copy of these:"}<ul className="cc-plain">{lost.map((x, i) => <li key={i}>{x}</li>)}</ul></Row>}
      </dl>
      <TechFold label="Details">
        <dl className="cs-facts"><Does look={t.look!} /></dl>
        {printed && <Printed label="What it printed" text={a.result.output} />}
        {a.error && !said && <p className="cc-note">{a.error}</p>}
        {saved.length > 0 && <Fact label="Rig put back"><TouchList label="Rig put back" nowWord="to" rows={saved.map((x) => ({ touch: x.touch, now: x.before }))} /></Fact>}
        {t.look!.folds()}
      </TechFold>
    </>
  );
}

/** Rig said no. There is nothing to apply; the person can ask for steps to do it themselves. */
function No({ p, t }: { p: ChatStepProps; t: Told }) {
  const no = t.refused!, step = t.step;
  const does = step.kind === "command" ? { own: false, text: saidText(step.cmd.does) } : step.kind === "native" ? { own: !!nativeOwnDoes(step.op), text: nativeOwnDoes(step.op) ?? nativeDoes(step.op) } : null;
  // A policy on a PC a work or school manages is theirs to change, so there are no steps round it.
  const theirs = step.kind !== "native" && !!t.helper && t.helper.kind === "command" && writesPolicy(t.helper.cmd) && p.preview?.outcome === "refused";
  return (
    <>
      <p className="cc-refused" role="status">{no.refused}{no.why === "never" && " Rig never makes this change, whoever asks."}</p>
      {does?.text && <dl className="cs-facts"><Row label={does.own ? "What it does" : "Claude says"}>{does.text}</Row></dl>}
      {step.kind === "command" && <TechFold label="What it would have run"><Scripts cmd={step.cmd} /><CommandList commands={no.commands} /></TechFold>}
      {(!theirs || p.onSkip) && <div className="cs-foot">
        {!theirs && <p className="cs-next">You can still do this yourself.</p>}
        <div className="cs-acts">
          {p.onSkip && <button className="btn ghost sm" type="button" onClick={p.onSkip}>Skip</button>}
          {!theirs && <button className="btn sm" type="button" onClick={p.onSteps}>Show me the steps</button>}
        </div>
      </div>}
    </>
  );
}

/** Nothing ran: Windows didn't get its yes, or the day's bigger changes are used up. */
function NotRun({ p, t }: { p: ChatStepProps; t: Told }) {
  const [busy, run] = useBusy();
  const a = t.outcome!.apply, asked = a.outcome === "declined";
  return (
    <>
      <p className="cc-note" role="status">{a.outcome === "limit" ? limitLine(a.until, p.pcName) : declinedLine(p.pcName)}</p>
      <dl className="cs-facts"><Does look={t.look!} /></dl>
      {p.canApply && (
        <div className="cs-foot">
          <div className="cs-acts">
            <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onSkip ?? p.onDecline}>{p.onSkip ? "Skip" : "Not now"}</button>
            {asked && <button className="btn primary sm" type="button" disabled={busy} onClick={() => run(p.onApply)}>{busy ? "Applying…" : "Apply again"}</button>}
          </div>
        </div>
      )}
    </>
  );
}

function StepBody({ p, t }: { p: ChatStepProps; t: Told }) {
  const [reviewing, setReviewing] = useState(false);
  const [busy, run] = useBusy();
  if (t.refused) return <No p={p} t={t} />;
  const a = t.outcome?.apply.outcome;
  const kept = t.outcome && keptBy(t.helper!, t.outcome);
  if (kept) return <DownloadDone kept={kept} canApply={p.canApply} busy={busy} onDelete={() => run(() => p.onUndo())} />;
  if (a === "applied") return <Ran p={p} t={t} />;
  if (a === "rolledBack") return <Failed p={p} t={t} />;
  if (a) return <NotRun p={p} t={t} />;
  if (t.declined) {
    return (
      <>
        <p className="cc-note">This didn't run, so it changed nothing on {p.pcName}.</p>
        <TechFold label="Details"><dl className="cs-facts"><Does look={t.look!} /></dl>{t.look!.folds()}</TechFold>
      </>
    );
  }
  // A fresh read starts the step over: the word typed, the box ticked and Apply's wait.
  return (
    <Asking key={t.ready?.nonce ?? "none"} p={p} t={t} reviewing={reviewing} onBack={() => setReviewing(false)}
      onReview={async () => { setReviewing(true); if (!t.ready) await p.onRead(); }} />
  );
}

/** A button that goes with the press on it (Apply, Undo) hands the keyboard to the card, never to the page. */
function useKeepFocus(now: string) {
  const box = useRef<HTMLElement>(null);
  const was = useRef(now);
  useEffect(() => {
    if (was.current !== now && (!document.activeElement || document.activeElement === document.body)) box.current?.focus({ preventScroll: true });
    was.current = now;
  }, [now]);
  return box;
}

const standing = (o?: StepOutcome | null) => `${o?.apply.outcome ?? ""}${o?.undo?.outcome ?? ""}`;

/** One step alone: a card with its name, where it stands and its body. */
export function ChatCard(p: ChatStepProps) {
  const t = useTold(p);
  const box = useKeepFocus(`${standing(p.outcome)}${t.refused ? "no" : ""}`);
  return (
    <section ref={box} className="proposal step-card cs-card cs-scope" aria-label={t.title} tabIndex={-1}>
      <div className="cs-head"><h3>{t.title}</h3><StatusWord s={t.status} /></div>
      <StepBody p={p} t={t} />
    </section>
  );
}

/** A step inside a card that names it already, like a plan's. */
export function ChatStep(p: ChatStepProps) {
  return <div className="cs-scope cs-in"><StepBody p={p} t={useTold(p)} /></div>;
}

const MARK: Partial<Record<StepStand, string>> = { done: "is-done", failed: "is-bad", refused: "is-bad" };

/** One step on the track. Only the one that's next is open to decide on; one that ran keeps its result in view. */
function TrackStep({ p, stand, now }: { p: ChatStepProps & { nth: number }; stand: StepStand; now: boolean }) {
  const t = useTold(p);
  const word = stand === "skipped" ? { text: "Skipped", tone: "quiet" as const } : (stand === "open" && !now) || stand === "done" || stand === "failed" ? undefined : t.status;
  const shown = now || stand === "done" || stand === "failed" || stand === "refused" || (stand === "undone" && !!p.outcome);
  return (
    <li className={`cs-step ${MARK[stand] ?? (now ? "is-now" : "is-quiet")}`} aria-current={now ? "step" : undefined}>
      <span className="cs-node" aria-hidden="true">{stand === "done" ? <Tick /> : stand === "failed" || stand === "refused" ? "!" : p.nth}</span>
      <div className="cs-body">
        <div className="cs-line"><h4>{t.title}</h4><StatusWord s={word} /></div>
        {shown && <Settle><StepBody p={p} t={t} /></Settle>}
      </div>
    </li>
  );
}

const count = (n: number, of: number) => (n === of ? (of === 2 ? "Both changes" : `All ${of} changes`) : n === 1 ? "1 change" : `${n} changes`);

export interface ChatTrackProps {
  proposal: Proposal;
  /** What each step's card needs, by its place in `proposal.steps`. */
  stepProps: (index: number) => Omit<ChatStepProps, "nth" | "more" | "undoBelow">;
  /** Places in `proposal.steps` the card shows, in order. */
  at: number[];
  canApply: boolean;
  onDecline: () => void;
  onUndoAll?: () => Promise<void> | void;
}

/** Several steps on one card, in the order they run: one open at a time, and the next opens once it's settled. */
export function ChatTrack({ proposal: p, stepProps, at, canApply, onDecline, onUndoAll }: ChatTrackProps) {
  const [busy, run] = useBusy();
  // While a step is read or made, the card can't be turned down from under it.
  const [working, setWorking] = useState(false);
  const during = (f: () => Promise<void> | void) => async () => { setWorking(true); try { await f(); } finally { setWorking(false); } };
  const propsOf = (i: number) => { const s = stepProps(i); return { ...s, onRead: during(s.onRead), onApply: during(s.onApply) }; };
  const stands = at.map((i) => stepStand(p, i));
  const stopped = stands.some((s) => s === "failed" || s === "refused" || s === "undone");
  const open = p.status === "declined" || stopped ? -1 : stands.indexOf("open");
  const ran = stands.filter((s) => s === "done").length, n = at.length;
  // A step that can't be put back says so itself, in sight, and the card's one Undo isn't for it.
  const canUndo = (i: number) => stepCanUndo(p.steps[i] as Exclude<Step, { kind: "fix" }>);
  const back = at.filter((i, k) => stands[k] === "done" && canUndo(i)).length;
  const box = useKeepFocus(stands.join());
  const list = useRef<HTMLOListElement>(null);
  const was = useRef(open);
  // The next step opens under the one that just ran: its buttons come up into view.
  useEffect(() => {
    if (was.current !== open && open >= 0) showAboveDock(list.current?.querySelector<HTMLElement>(".cs-step.is-now .cs-foot") ?? null);
    was.current = open;
  }, [open]);
  const bad = stands.find((s) => s === "failed" || s === "refused");
  const status: Status = open >= 0 ? { text: `Step ${open + 1} of ${n}`, tone: "quiet" } : bad ? { text: `Stopped at step ${stands.indexOf(bad) + 1}`, tone: "bad" }
    : ran === n ? { text: "Done", tone: "ok" } : ran ? { text: `${ran} of ${n} done`, tone: "ok" } : stands.includes("undone") ? { text: "Undone", tone: "quiet" } : { text: p.status === "declined" ? "Not now" : "Skipped", tone: "quiet" };
  const undone = stands.filter((s) => s === "undone").length;
  const last = bad ? stands.indexOf(bad) + 1 : 0;
  const sum = open >= 0 ? null : bad ? [ran && `${count(ran, n)} before it worked.`, last < n && `Nothing after step ${last} ran.`].filter(Boolean).join(" ") || null
    : ran ? `${count(ran, n)} worked. Rig checked ${ran === 1 ? "it" : "them"} afterwards.` : undone ? null : `Nothing changed.`;
  return (
    <section ref={box} className="proposal step-card cs-card cs-scope" aria-label={p.title} tabIndex={-1}>
      <div className="cs-head"><div><span className="cs-kicker">Claude {open >= 0 ? "suggests" : "suggested"} {n} changes</span><h3>{p.title}</h3></div>{open >= 0 ? <span className="cs-place">{status.text}</span> : <StatusWord s={status} />}</div>
      {sum && <p className="cs-sum" role="status">{sum}</p>}
      <ol className="cs-track" aria-label="Steps" ref={list}>
        {at.map((i, k) => (
          <TrackStep key={i} stand={stands[k]} now={k === open} p={{ ...propsOf(i), nth: k + 1, onSkip: stands[k] === "open" ? stepProps(i).onSkip : undefined, more: stands.slice(k + 1).includes("open"), undoBelow: stands[k] === "done" && !!onUndoAll && canUndo(i) }} />
        ))}
      </ol>
      {canApply && stands.filter((s) => s === "open").length > 1 && open >= 0 && (
        <div className="cs-end">
          <p>{ran ? "The steps you've applied stay as they are." : "Each step asks you first."}</p>
          <button className="btn ghost sm" type="button" disabled={working} onClick={onDecline}>{ran ? "Skip the rest" : "Skip all"}</button>
        </div>
      )}
      {canApply && open < 0 && back > 0 && onUndoAll && (
        <div className="cs-end">
          <p>Undo puts back what Rig saved.</p>
          <button className="btn sm" type="button" disabled={busy} onClick={() => run(onUndoAll)}>{busy ? "Undoing…" : back === 1 ? "Undo" : back === 2 ? "Undo both" : `Undo all ${back}`}</button>
        </div>
      )}
    </section>
  );
}
