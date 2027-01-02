import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { checkStep, currentCommand, DOWNLOAD_WORDS, helperStep, outsideNotice, outsideReason, taintedReason, recipeCaution, recipeDoes, recipeOf, recipeSetting, rulesVersion, takesEffectWords, type Allowed, type Command, type FoundCommand, type HelperStep, type OutsideKind, type PreviewReply, type RecipeStep, type Refused, type ScreenLook, type StepOutcome, type Tier, type Touch, type Verdict } from "@rig/core";
import { knownNative, nativeDoes, nativeOf, nativeOwnDoes, NativeWhat } from "./native";
import { stale } from "./order";
import { DownloadDone, keptBy } from "./DownloadDone";
import { BriefChanges, ClaudeSays, CommandList, Fact, GlanceFrame, NativeSays, Printed, RecipeSays, RigSays, Scripts, TouchGlance, Untied, type BriefChange } from "./parts";
import { ReadBack, ResultView, TechFold } from "./Result";
import { showAboveDock } from "./Settle";
import { DownloadProgress, isDownload } from "./DownloadProgress";
import { headline, redBack, redKind, redReasons, redWords, riskLine, runCommands, saidOnce, saidText, touchName, touchShort, undoPlan, value, type RedKind } from "./words";
import { useHoldSheet } from "../sheetHold";

export interface StepCardProps {
  /** A command, a native op, or one of Rig's recipes, which the card shows as the command it compiles to. */
  step: HelperStep | RecipeStep;
  /** What the helper read and checked. Missing until Rig has read the current settings. */
  preview?: PreviewReply | null;
  /** Set once the person has applied it. */
  outcome?: StepOutcome | null;
  pcName: string;
  /** "PC" or "laptop": the noun for the machine the card changes (core's machineWord). */
  word?: string;
  /** False on the website, where changes can't be made. */
  canApply: boolean;
  /** Rig read text from outside this PC earlier in the conversation. */
  tainted?: boolean;
  /** What kinds of text that was (Proposal.outside). */
  outside?: OutsideKind[];
  /** The person's own choice from a button of the app's, never from the chat: Keep it off on Changes, Storage Sense, the battery's charge limit. */
  byPerson?: boolean;
  /** A command the app built from Rig's own list, like removing a Store app on Windows settings: its title, and its sentence shown as Rig's, never as Claude's. */
  rigBuilt?: { title: string };
  /** The looks the proposal's screen steps came from. */
  looks?: ScreenLook[];
  declined?: boolean;
  /** "1 of 2", when the answer has more than one step. */
  place?: string;
  /** The earlier step this one waits for: steps run in order. `failed` means that step was put back, so this one won't run. */
  waitsFor?: { label: string; failed: boolean };
  /** Asks the helper to read the current settings and check the step, when there's no preview yet or it got too old to run. */
  onRead: () => Promise<void> | void;
  onApply: () => Promise<void> | void;
  /** `force` puts it back even though something else changed those places since. */
  onUndo: (force?: boolean) => Promise<void> | void;
  onDecline: () => void;
  /** The person asked for steps to do it themselves. */
  onSteps: () => void;
  /**
   * In a dialog of its own (the Windows settings page): what it does, the risk and the undo come first in plain words,
   * and the paths, what Rig read and the scripts wait closed under Technical details. Every step of the card is the same.
   */
  tidy?: boolean;
  /** One of Rig's recipes in a set the person opened: a short row with what it does, the same on every page. */
  row?: boolean;
}

type Ready = Extract<PreviewReply, { outcome: "ready" }>;

function useBusy(): [boolean, (f: () => Promise<void> | void) => void] {
  const [busy, setBusy] = useState(false);
  useHoldSheet(busy);
  return [busy, (f) => { setBusy(true); void (async () => f())().catch(() => {}).finally(() => setBusy(false)); }];
}

/** True once the helper's preview has passed its expiry time. The card redraws when it does. */
function useStale(expiresAt?: string): boolean {
  const [, redraw] = useState(0);
  const old = expiresAt ? stale(expiresAt) : false;
  useEffect(() => {
    if (!expiresAt || old) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(Math.max(Date.parse(expiresAt) - Date.now(), 0) + 50, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [expiresAt, old]);
  return old;
}

/** `now`: what the card stands at. A button that goes with it (Undo) hands the keyboard to the card, never to the page. */
function Frame({ tone, title, chips, place, lead, focus, now, bare, children }: { now?: string; tone: "t2" | "t3" | "refused" | "plain"; title: string; chips: ReactNode; place?: string; lead?: ReactNode; focus?: boolean; bare?: boolean; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (focus) box.current?.focus({ preventScroll: true }); }, [focus]);
  const was = useRef(now);
  useEffect(() => {
    if (was.current !== now && (!document.activeElement || document.activeElement === document.body)) box.current?.focus({ preventScroll: true });
    was.current = now;
  }, [now]);
  return (
    <section ref={box} className={`proposal step-card ${tone}`} aria-label={title} tabIndex={focus || now ? -1 : undefined}>
      {lead}
      {/* A card alone in a dialog leaves its heading to the dialog's. */}
      {!bare && (
        <div className="proposal-head">
          <h3>{title}</h3>
          <span className="cc-chips">{place && <span className="faint cc-place">{place}</span>}{chips}</span>
        </div>
      )}
      {children}
    </section>
  );
}

const OutsideText = ({ read }: { read?: OutsideKind[] }) => <p className="cc-note cc-outside">{outsideNotice(read)}</p>;

const ElsewhereFoot = ({ pcName }: { pcName: string }) => (
  <div className="proposal-foot"><span className="faint">Changes are made in the Rig app on {pcName}. Open Rig there to apply this.</span></div>
);

function WaitFoot({ waitsFor, onDecline }: { waitsFor: NonNullable<StepCardProps["waitsFor"]>; onDecline: () => void }) {
  return (
    <div className="proposal-foot">
      <span className="faint">{waitsFor.failed ? `${waitsFor.label} didn't go through, so this one won't run.` : `Apply ${waitsFor.label} first.`}</span>
      <button className="btn ghost sm" type="button" onClick={onDecline}>Not now</button>
    </div>
  );
}

/** What differs between a command's card and a native op's: the heading, what changes, the risk and undo words, and the scripts. The rest of the card is the same. */
interface Look {
  title: string;
  /** Claude's sentence, or a recipe's. */
  does: string;
  /** The sentence as the card shows it: labelled as Claude's, or as Rig's own recipe. */
  says: ReactNode;
  /** Whose words `does` is: Rig's own, or the AI's, which Rig hasn't checked. */
  own: boolean;
  /** The values it changes, for a chat card's face: as they are now, and as they will be where Rig knows it. */
  brief: (ready?: Ready) => BriefChange[];
  /** The button's own words, and while it runs, for a change nothing runs in: "Download", "Downloading…". */
  act?: [string, string];
  /** Windows asks for permission before it runs. */
  admin: boolean;
  /** When the change is seen, for one of Rig's recipes. */
  when?: string;
  /** What the change costs, for a recipe that has a cost. */
  caution?: string;
  /** `what` is in plain words (a native op's), not paths and values, so a tidy card keeps it out of Technical details. */
  plainWhat?: boolean;
  whatLabel: string;
  /** What changes, with Rig's read of it once it has one. */
  what: (ready?: Ready) => ReactNode;
  /** What Rig read and found, under Claude's sentence. */
  facts: (ready?: Ready) => ReactNode;
  folds: (open?: boolean) => ReactNode;
  /** `saved`: Rig keeps a copy of everything it changes, so Undo puts all of it back. */
  amber: { risk: ReactNode; undo: ReactNode; noUndo: boolean; saved: boolean };
  red: { kind: RedKind; reasons: string[]; instead?: Readonly<Record<string, string | null>>; risk: string; undo: ReactNode; noUndo: boolean; words?: { head: string; chip: string; word: string } };
  /** What the person ticks before Apply, from Rig's read, or null. */
  confirm: (ready?: Ready) => string | null;
  /** What Rig checked before the card could be approved, shown with the risk and undo, not under Technical details. */
  checked?: (ready?: Ready) => ReactNode;
  /** What Review says runs. */
  exact: string;
  /** The change script's commands, as Rig found them. Native ops run none. */
  runs: FoundCommand[];
}

const key = (t: Touch) => `${t.kind}|${touchName(t)}`.toLowerCase();

function commandLook(cmd: Command, verdict: Verdict | undefined, pcName: string, word: string, recipe?: RecipeStep, rigBuilt?: { title: string }): Look {
  const commands = verdict?.commands ?? [];
  const admin = verdict?.status === "allowed" && verdict.admin;
  const runs = runCommands(cmd, commands);
  const plan = undoPlan(cmd, runs);
  const kind = verdict?.status === "allowed" ? redKind(cmd, verdict) : "none";
  const words = redWords(kind, word);
  const own = recipe && recipeOf(recipe.id);
  return {
    title: own ? own.title : rigBuilt ? rigBuilt.title : headline(cmd, commands, word), does: cmd.does, runs, own: !!own || !!rigBuilt, admin,
    brief: (ready) => {
      const read = new Map(ready?.touches.map((t) => [key(t.touch), t.value]));
      // One setting, whatever else goes with it, like hibernation and its file.
      const kept = cmd.touches.filter((t) => t.kind !== "other");
      const setting = recipe && kept.length === 1 ? recipeSetting(recipe, read.get(key(kept[0]))) : null;
      if (setting?.now) return [{ name: "", before: setting.now, after: setting.after }];
      return cmd.touches.flatMap((t) => (read.has(key(t)) ? [{ name: touchShort(t), before: value(read.get(key(t))!), said: true as const }] : []));
    },
    when: own ? takesEffectWords(own) : undefined, caution: recipe ? recipeCaution(recipe) : undefined,
    says: own ? <RecipeSays does={cmd.does} when={takesEffectWords(own)} caution={recipeCaution(recipe)} /> : rigBuilt ? <RigSays text={cmd.does} /> : <ClaudeSays text={cmd.does} />,
    whatLabel: own || rigBuilt ? "It changes" : "Claude says it changes",
    what: (ready) => {
      const read = new Map(ready?.touches.map((t) => [key(t.touch), t.value]));
      return <TouchGlance touches={cmd.touches.map((touch) => ({ touch, now: !ready ? undefined : read.has(key(touch)) ? read.get(key(touch))! : false }))} />;
    },
    facts: (ready) => (
      <>
        {ready && <Printed label={`The read script printed (on ${pcName})`} text={ready.read} />}
        {runs.length > 0 && <Fact label="What it runs" note="found by Rig"><CommandList commands={runs} /></Fact>}
      </>
    ),
    folds: (open) => <Scripts cmd={cmd} open={open} />,
    amber: { risk: riskLine(runs, admin), undo: own?.script ? `Yes. Undo turns ${own.title.toLowerCase()} back ${recipe!.params.state === "on" ? "off" : "on"}, the way Windows does it.` : <>{plan.line}<Untied names={plan.untied} /></>, noUndo: plan.kind === "none", saved: plan.kind === "saved" && !plan.untied.length },
    red: {
      kind, reasons: verdict?.status === "allowed" ? redReasons(verdict) : [], risk: `High. Read it slowly.${admin ? " Needs admin, so Windows asks first." : ""}`,
      undo: <>{redBack(kind, plan, word)}{kind !== "none" && <Untied names={plan.untied} />}</>, noUndo: words.word === "permanent",
    },
    exact: `These scripts are exactly what runs on ${pcName}.`,
    confirm: () => null,
  };
}

const nativeRisk: Record<Tier, string> = { 0: "Low.", 1: "Low.", 2: "Medium.", 3: "High. Read it slowly." };
const nativeBack = "Yes. Rig keeps how it was, and Undo puts it back.";

function nativeLook(native: NonNullable<ReturnType<typeof nativeOf>>, verdict: Verdict | undefined, pcName: string, word: string): Look {
  const { op, part, look } = native;
  const reasons = verdict?.status === "allowed" ? [...new Set(verdict.reasons)] : [];
  const tier = verdict?.status === "allowed" ? verdict.tier : 2;
  const own = part.red?.(op, word);
  return {
    title: part.title(op, look), does: part.does?.(op) ?? nativeDoes(op), own: !!part.does?.(op), ...(op.name === "download" ? { act: ["Download", "Downloading…"] as [string, string] } : {}), admin: verdict?.status === "allowed" && verdict.admin,
    brief: (ready) => (part.still?.(op) || op.name === "download" || op.name === "runInstaller" ? [] : part.changes(op, ready?.read, undefined, look).map((c) => ({ name: c.place, before: c.before, after: c.after }))),
    says: <NativeSays own={part.does?.(op) ?? null} said={nativeDoes(op)} />, whatLabel: "What changes", runs: [], plainWhat: true,
    what: (ready) => <NativeWhat op={op} part={part} read={ready?.read} look={look} />,
    facts: (ready) => part.more?.(op, ready?.read, pcName, look, word),
    folds: () => null,
    amber: { risk: <>{nativeRisk[tier]}{reasons.length > 0 && <ul className="cc-plain cc-reasons">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}</>, undo: part.undo?.(op) ?? (part.back && tier < 3 ? `Yes. ${part.back(op, look)}` : nativeBack), noUndo: false, saved: !part.undo },
    red: {
      kind: own?.kind ?? "lowers", reasons: verdict?.status === "allowed" ? redReasons(verdict) : [], risk: nativeRisk[3],
      undo: own?.undo ?? `${nativeBack} Until you undo it, the ${word} is less protected.`, noUndo: own?.noUndo ?? false, words: own?.words, instead: own?.instead,
    },
    exact: `This is exactly what changes on ${pcName}.`,
    confirm: (ready) => part.confirm?.(op, ready?.read) ?? null,
    ...(part.checked ? { checked: (ready?: Ready) => part.checked!(op, ready?.read) } : {}),
  };
}

/** How the card shows this step, or null for a native op this app doesn't know. */
function lookOf(step: HelperStep, verdict: Verdict | undefined, pcName: string, word: string, looks?: ScreenLook[], recipe?: RecipeStep, rigBuilt?: { title: string }): Look | null {
  if (step.kind === "command") return commandLook(step.cmd, verdict, pcName, word, recipe, rigBuilt);
  const native = nativeOf(step.op, looks);
  return native && nativeLook(native, verdict, pcName, word);
}

/** A step's heading, as its card shows it and the changes log keeps it. */
export function stepHeadline(step: HelperStep | RecipeStep, commands: FoundCommand[] = [], looks?: ScreenLook[], word = "PC"): string {
  if (step.kind === "recipe") return recipeOf(step.id) ? recipeDoes(step).replace(/\.$/, "") : "A change";
  if (step.kind === "command") return headline(step.cmd, commands, word);
  const native = nativeOf(step.op, looks);
  return native ? native.part.title(native.op, native.look) : "A change";
}

interface TierProps extends HelperCardProps { look: Look; verdict: Allowed; ready?: Ready; retry?: string }

/** A tidy card's top: what it does, the risk and the undo, in plain words, with a recipe's cost under them. */
function Summary({ look, ready, risk, undo, noUndo }: { look: Look; ready?: Ready; risk: ReactNode; undo: ReactNode; noUndo: boolean }) {
  return (
    <>
      <dl className="cc-sum">
        <div><dt>What it does</dt><dd>{look.does}{look.when && <span className="faint"> {look.when}</span>}</dd></div>
        {look.plainWhat && <div><dt>{look.whatLabel}</dt><dd>{look.what(ready)}</dd></div>}
        {look.checked && ready && <div><dt>Rig checked</dt><dd>{look.checked(ready)}</dd></div>}
        <div><dt>Risk</dt><dd>{risk}</dd></div>
        <div><dt>Undo</dt><dd className={noUndo ? "cc-no" : undefined}>{undo}</dd></div>
      </dl>
      {look.caution && <p className="callout warn"><strong>Read first:</strong> {look.caution}</p>}
    </>
  );
}

/** What Rig read and checked about one step: the glance, Claude's sentence and what Rig read. */
function Body({ look, ready, tainted, outside, retry, risk, undo, noUndo, tidy, saved, techOpen, brief, tier }: TierProps & { risk: ReactNode; undo: ReactNode; noUndo: boolean; saved?: boolean; techOpen?: boolean; brief?: boolean; /** The risk, in a word, on a chat card. A red card says it over everything else. */ tier?: ReactNode }) {
  if (tidy) {
    return (
      <>
        {tainted && <OutsideText read={outside} />}
        <Summary look={look} ready={ready} risk={risk} undo={saved ? "Yes. Rig saves how it was first, and Undo puts it back." : undo} noUndo={noUndo} />
        {retry && <p className="cc-note" role="status">{retry}</p>}
        <TechFold open={techOpen}>
          {!look.plainWhat && <Fact label={look.whatLabel}>{look.what(ready)}</Fact>}
          {look.facts(ready)}
          {look.folds()}
        </TechFold>
      </>
    );
  }
  if (brief) {
    // In the chat the card's face is what the person decides on: one sentence, the values now and after, how careful to
    // be and whether it goes back. Everything Rig read and found, and what runs, waits under Details, open on a red card.
    const said = look.own ? look.does : saidText(look.does);
    const undoes = noUndo ? null : saved ? "Can be undone" : null;
    return (
      <>
        {tainted && <OutsideText read={outside} />}
        <p className="cc-does">{said ?? "The AI didn't say what this does."}{said && !look.own && <span className="faint"> (the AI's words)</span>}{look.when && <span className="faint"> {look.when}</span>}</p>
        <BriefChanges changes={look.brief(ready)} />
        {look.caution && <p className="callout warn"><strong>Read first:</strong> {look.caution}</p>}
        {ready && look.checked?.(ready)}
        <p className="cc-tags">
          {tier}
          {undoes && <span>{undoes}</span>}
          {look.admin && <span>Windows asks for permission first</span>}
        </p>
        {!saved && !noUndo && <p className="cc-note cc-undo-note">{typeof undo === "string" ? undo.replace(/^Yes\. /, "") : undo}</p>}
        {retry && <p className="cc-note" role="status">{retry}</p>}
        <TechFold label="Details" open={techOpen}>
          <GlanceFrame label={look.whatLabel} what={look.what(ready)} risk={risk} undo={undo} noUndo={noUndo} />
          {look.facts(ready)}
          {tier && look.folds(techOpen)}
        </TechFold>
        {/* A red card shows exactly what runs, before its word can be typed. */}
        {!tier && look.folds(techOpen)}
      </>
    );
  }
  return (
    <>
      {/* The plain sentence first; the paths and values it touches come after it. */}
      {tainted && <OutsideText read={outside} />}
      {look.says && <div className="cc-facts">{look.says}</div>}
      <GlanceFrame label={look.whatLabel} what={look.what(ready)} risk={risk} undo={undo} noUndo={noUndo} />
      <div className="cc-facts">
        {look.checked?.(ready)}
        {look.facts(ready)}
        {retry && <p className="cc-note" role="status">{retry}</p>}
      </div>
    </>
  );
}

function ReadFirst({ busy, again, onRead }: { busy: boolean; again: boolean; onRead: () => void }) {
  return <button className="btn primary sm" type="button" disabled={busy} onClick={onRead}>{busy ? "Reading settings…" : again ? "Read again" : "Read current settings"}</button>;
}

/** A tier 1 step (a scan, a settings file Rig saves first) is low risk, and its chip says so; tier 2 asks for a look first. */
const tierChip = (tier: Tier) => (tier <= 1 ? <span className="chip ok">Low risk</span> : <span className="chip warn">Check first</span>);

/** A card in the chat, not one a page opened for the person: short, with the rest under Details. */
const inChat = (p: Pick<StepCardProps, "tidy" | "byPerson">) => !p.tidy && !p.byPerson;

/** Tier 1 and 2: look, then Review, then Apply. Apply wakes up a moment after Review, so a double press can't apply. */
function AmberCard(p: TierProps) {
  const [reviewing, setReviewing] = useState(false);
  const [armed, setArmed] = useState(false);
  const [busy, run] = useBusy();
  const foot = useRef<HTMLDivElement>(null);
  const review = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const brief = inChat(p);
  useEffect(() => { if (!p.ready) setReviewing(false); }, [p.ready]);
  useEffect(() => {
    if (!reviewing) {
      setArmed(false);
      if (back.current) review.current?.focus();
      back.current = false;
      return;
    }
    foot.current?.focus({ preventScroll: true });
    // The scripts open above the foot: Back and Apply come up into view once the card has grown.
    showAboveDock(foot.current);
    const t = setTimeout(() => setArmed(true), 500);
    return () => clearTimeout(t);
  }, [reviewing]);
  return (
    <Frame tone="t2" title={p.look.title} place={p.place} chips={brief ? null : tierChip(p.verdict.tier)}>
      <Body {...p} {...p.look.amber} brief={brief} tier={tierChip(p.verdict.tier)} techOpen={reviewing || undefined} />
      {!brief && p.look.folds(reviewing)}
      {busy && isDownload(p.step) ? <DownloadProgress /> : !p.canApply ? <ElsewhereFoot pcName={p.pcName} /> : p.waitsFor ? <WaitFoot waitsFor={p.waitsFor} onDecline={p.onDecline} /> : reviewing && p.ready ? (
        <div className="proposal-foot" ref={foot} tabIndex={-1} role="group" aria-label="Apply this change?">
          <span className="faint">{p.look.exact}</span>
          <button className="btn ghost sm" type="button" disabled={busy} onClick={() => { back.current = true; setReviewing(false); }}>Back</button>
          <button className="btn primary sm" type="button" disabled={!armed || busy} onClick={() => run(p.onApply)}>{busy ? p.look.act?.[1] ?? "Applying…" : p.look.act?.[0] ?? "Apply"}</button>
        </div>
      ) : (
        <div className="proposal-foot">
          <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onDecline}>Not now</button>
          {p.ready ? <button ref={review} className="btn primary sm" type="button" onClick={() => setReviewing(true)}>{p.look.act ? "Review" : "Show what runs"}</button> : <ReadFirst busy={busy} again={!!p.retry} onRead={() => run(p.onRead)} />}
        </div>
      )}
    </Frame>
  );
}

/**
 * Tier 2, for one of Rig's recipes the person opened from a button of the app's, like Storage Sense: one line with the
 * setting, its value now and after, and when it takes effect, with the buttons beside it. Undo is said only when it
 * can't put everything back. Everything Rig read and the scripts it runs open under "Show what runs". Approve wakes up
 * a moment after the read, so a double press can't apply. In a set (`row`) it also says what the change does, and one
 * that sets more than one value shows what runs before it can be applied, as it does on a card of its own.
 */
function PlainCard(p: TierProps & { recipe: RecipeStep }) {
  const [armed, setArmed] = useState(false);
  const [runs, setRuns] = useState(false);
  const [busy, run] = useBusy();
  const runsId = useId();
  const review = !recipeSetting(p.recipe);
  const live = !!p.ready && (!review || runs);
  useEffect(() => {
    setArmed(false);
    if (!live) return;
    const t = setTimeout(() => setArmed(true), 500);
    return () => clearTimeout(t);
  }, [live, p.ready]);
  const [touch] = (p.step as Extract<HelperStep, { kind: "command" }>).cmd.touches;
  const read = p.ready?.touches.find((t) => touch && key(t.touch) === key(touch));
  const s = recipeSetting(p.recipe, read ? read.value : undefined);
  const now = !p.ready ? "Not read yet" : s?.now ?? "Rig didn't read this";
  const own = recipeOf(p.recipe.id);
  const act = s?.turn === "on" ? "Turn on" : s?.turn === "off" ? "Turn off" : "Apply";
  const when = p.waitsFor ? (p.waitsFor.failed ? `${p.waitsFor.label} didn't go through, so this one won't run.` : `Apply ${p.waitsFor.label} first.`)
    : own ? takesEffectWords(own).replace(/\.$/, "") : null;
  const show = <button type="button" className="linkish cc-row-link" aria-expanded={runs} aria-controls={runsId} onClick={() => setRuns(!runs)}>Show what runs</button>;
  // In a set there's one row after another, so none of their buttons is filled, and what runs opens from beside them.
  const below = p.row && p.canApply, main = `btn sm${p.row ? "" : " primary"}`;
  return (
    <section className="proposal step-card t2 cc-row" aria-label={p.look.title}>
      <div className="cc-row-line">
        <div className="cc-row-text">
          <div className="cc-row-title"><h3>{p.look.title}</h3>{p.place && <span className="faint cc-place">{p.place}</span>}</div>
          {p.row && <p className="cc-row-does">{p.look.does}</p>}
          <p className="cc-row-sub">
            {s && (
              <span className="cc-row-change">
                <span className="sr-only">Now: </span><span className="cc-row-now">{now}</span>
                <span className="cc-arrow" aria-hidden="true"> → </span>
                <span className="sr-only">, after: </span><b>{s.after}</b>
              </span>
            )}
            {when && <span>{when}</span>}
            {!below && show}
          </p>
        </div>
        {p.canApply && (
          <div className="cc-row-acts">
            {below && show}
            <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onDecline}>Not now</button>
            {!p.waitsFor && (p.ready && !live ? <button className={main} type="button" onClick={() => setRuns(true)}>Review</button>
              : p.ready ? <button className={main} type="button" disabled={!armed || busy} onClick={() => run(p.onApply)}>{busy ? "Applying…" : act}</button> : <ReadFirst busy={busy} again={!!p.retry} onRead={() => run(p.onRead)} />)}
          </div>
        )}
      </div>
      {p.tainted && <OutsideText read={p.outside} />}
      {recipeCaution(p.recipe) && <p className="callout warn"><strong>Read first:</strong> {recipeCaution(p.recipe)}</p>}
      {!p.look.amber.saved && <p className={`cc-note${p.look.amber.noUndo ? " cc-no" : ""}`}>{p.look.amber.undo}</p>}
      {p.retry && <p className="cc-note" role="status">{p.retry}</p>}
      {!p.canApply && <p className="cc-note faint">Changes are made in the Rig app on {p.pcName}. Open Rig there to apply this.</p>}
      <div id={runsId} className="cc-row-runs" hidden={!runs}>
        <Body {...p} {...p.look.amber} look={p.row ? { ...p.look, says: null } : p.look} tainted={false} retry={undefined} />
        <p className="faint cc-note">{p.look.exact}</p>
        {p.look.folds(true)}
      </div>
    </section>
  );
}

/**
 * Tier 2 in a dialog of its own: the summary first, then Technical details closed, then the buttons. A recipe that sets
 * one value applies from here, like the plain card; anything else shows what runs first (Technical details opens), as
 * on the full card. Apply wakes up a moment after, so a double press can't apply.
 */
function TidyCard(p: TierProps) {
  const [reviewing, setReviewing] = useState(false);
  const [armed, setArmed] = useState(false);
  const [busy, run] = useBusy();
  const review = !(p.byPerson && p.recipe && recipeSetting(p.recipe));
  const setting = p.recipe && !review ? recipeSetting(p.recipe) : null;
  const act = setting?.turn === "on" ? "Turn on" : setting?.turn === "off" ? "Turn off" : "Apply";
  const live = !!p.ready && (!review || reviewing);
  useEffect(() => { if (!p.ready) setReviewing(false); }, [p.ready]);
  useEffect(() => {
    setArmed(false);
    if (!live) return;
    const t = setTimeout(() => setArmed(true), 500);
    return () => clearTimeout(t);
  }, [live]);
  return (
    <Frame tone="t2" title={p.look.title} place={p.place} bare={!p.place} chips={null}>
      <Body {...p} {...p.look.amber} techOpen={reviewing || undefined} />
      {busy && isDownload(p.step) ? <DownloadProgress /> : !p.canApply ? <ElsewhereFoot pcName={p.pcName} /> : p.waitsFor ? <WaitFoot waitsFor={p.waitsFor} onDecline={p.onDecline} /> : (
        <div className="proposal-foot">
          {live && review && <span className="faint">{p.look.exact}</span>}
          {live && review
            ? <button className="btn ghost sm" type="button" disabled={busy} onClick={() => setReviewing(false)}>Back</button>
            : <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onDecline}>Not now</button>}
          {!p.ready ? <ReadFirst busy={busy} again={!!p.retry} onRead={() => run(p.onRead)} />
            : live ? <button className="btn primary sm" type="button" disabled={!armed || busy} onClick={() => run(p.onApply)}>{busy ? "Applying…" : act}</button>
              : <button className="btn primary sm" type="button" onClick={() => setReviewing(true)}>Show what runs</button>}
        </div>
      )}
    </Frame>
  );
}

/** Tier 3: what can't be undone comes first, what runs is open to read, and Apply works only once the card's word is typed. */
function RedCard(p: TierProps) {
  const [typed, setTyped] = useState("");
  const [ticked, setTicked] = useState(false);
  const [busy, run] = useBusy();
  const id = useId();
  const { kind } = p.look.red;
  const reasons = saidOnce(p.look.red.reasons, kind, p.look.title, p.look.does, { ...p.look.red.instead, [taintedReason]: outsideReason(p.outside) ?? taintedReason });
  const words = p.look.red.words ?? redWords(kind, p.word);
  const tick = p.look.confirm(p.ready);
  const ok = typed.trim().toLowerCase() === words.word && (!tick || ticked);
  const lead = (
    <div className="cc-first" role="note">
      <b>{words.head}</b>
      {reasons.length > 0 && <ul className="cc-plain">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
    </div>
  );
  return (
    <Frame tone="t3" title={p.look.title} place={p.place} lead={lead} bare={p.tidy && !p.place} chips={<span className="chip tier-red">{words.chip}</span>}>
      {/* After outside text the card's own reasons say why it asks for the word, so the general note isn't repeated. */}
      <Body {...p} {...p.look.red} tainted={p.tainted && !p.verdict.reasons.includes(taintedReason)} brief={inChat(p)} techOpen={inChat(p) || undefined} />
      {!p.tidy && !inChat(p) && p.look.folds()}
      {busy && isDownload(p.step) ? <DownloadProgress /> : !p.canApply ? <ElsewhereFoot pcName={p.pcName} /> : p.waitsFor ? <WaitFoot waitsFor={p.waitsFor} onDecline={p.onDecline} /> : p.ready ? (
        <>
          {tick && <label className="cc-confirm"><input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} disabled={busy} /> {tick}</label>}
          <div className="cc-confirm">
            <label id={`${id}-word`} htmlFor={id}>Type <b>{words.word}</b>{tick ? " and tick the box" : ""} to turn on Apply.</label>
            <input id={id} className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={busy} />
          </div>
          <div className="proposal-foot">
            <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onDecline}>Not now</button>
            <button className="btn danger sm" type="button" disabled={!ok || busy} aria-describedby={ok ? undefined : `${id}-word`} onClick={() => run(p.onApply)}>{busy ? "Applying…" : "Apply"}</button>
          </div>
        </>
      ) : (
        <div className="proposal-foot">
          <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onDecline}>Not now</button>
          <ReadFirst busy={busy} again={!!p.retry} onRead={() => run(p.onRead)} />
        </div>
      )}
    </Frame>
  );
}

/** Rig said no. There is nothing to apply; the person can ask for steps to do it themselves. */
export function RefusedCard({ step, verdict, place, onSteps }: { step: HelperStep | RecipeStep; verdict: Refused; place?: string; onSteps: () => void }) {
  return (
    <Frame tone="refused" title="Rig won't make this change" place={place} chips={<span className="chip quiet">Nothing changed</span>}>
      <div className="cc-facts">
        <p className="cc-refused">{verdict.refused}{verdict.why === "never" && " Rig never makes this change, whoever asks."}</p>
        {step.kind === "command" ? <ClaudeSays text={step.cmd.does} /> : step.kind === "native" && <NativeSays own={nativeOwnDoes(step.op)} said={nativeDoes(step.op)} />}
      </div>
      {step.kind === "command" && <Scripts cmd={step.cmd} />}
      <div className="proposal-foot">
        <span className="faint">You can still do this yourself.</span>
        <button className="btn sm primary" type="button" onClick={onSteps}>Show me the steps</button>
      </div>
    </Frame>
  );
}

const refusal = (refused: string): Refused => ({ status: "refused", why: "refused", commands: [], rulesVersion, refused });
/** A native op of a kind this copy of Rig doesn't know, from a newer Rig. */
const newerKind = refusal("This copy of Rig doesn't know this kind of change, so it won't make it. Update Rig, then ask again.");

function resultChip(o: StepOutcome, step: HelperStep, looks?: ScreenLook[]) {
  const a = o.apply.outcome;
  // A step that only looks says what it found, not that something was applied.
  const native = a === "applied" && step.kind === "native" ? nativeOf(step.op, looks) : null;
  const found = native && o.apply.outcome === "applied" ? native.part.found?.(native.op, o.apply.result) : null;
  if (found) return <span className={`chip ${found.chip.tone}`}>{found.chip.text}</span>;
  if (a === "applied" && step.kind === "native" && step.op.name === "download") return <span className={`chip ${o.undo?.outcome === "undone" ? "quiet" : "ok"}`}>{o.undo?.outcome === "undone" ? "Deleted" : "Downloaded"}</span>;
  if (a === "applied") return o.undo?.outcome === "undone" ? <span className="chip quiet">Undone</span> : <span className="chip ok">Applied</span>;
  if (o.apply.outcome === "rolledBack" && o.apply.error?.includes(DOWNLOAD_WORDS.cancelled)) return <span className="chip quiet">Cancelled</span>;
  return <span className="chip quiet">{a === "rolledBack" ? "Put back" : "Nothing changed"}</span>;
}

const AUTO_RAN = "Auto is on, so Rig made this small change without asking. To check each change first, pick Ask every time in the chat box.";

function DoneCard(p: HelperCardProps & { look: Look; outcome: StepOutcome; focus: boolean }) {
  const [busy, run] = useBusy();
  const a = p.outcome.apply.outcome;
  const brief = inChat(p);
  const kept = keptBy(p.step, p.outcome);
  if (kept && brief) {
    return (
      <Frame tone="plain" title={kept.file} place={p.place} chips={resultChip(p.outcome, p.step, p.looks)} focus={p.focus} now={p.outcome.undo?.outcome ?? "done"}>
        <DownloadDone kept={kept} canApply={p.canApply} busy={busy} onDelete={() => run(() => p.onUndo())} />
      </Frame>
    );
  }
  return (
    <Frame tone="plain" title={p.look.title} place={p.place} chips={resultChip(p.outcome, p.step, p.looks)} focus={p.focus} now={p.outcome.undo?.outcome ?? "done"}>
      <ReadBack step={p.step} recipe={p.recipe} outcome={p.outcome} looks={p.looks} />
      <div className="cc-facts">
        {p.outcome.auto && a === "applied" && <p className="cc-note" role="status">{AUTO_RAN}</p>}
        {!p.tidy && !brief && p.look.says}
        <ResultView step={p.step} outcome={p.outcome} runs={p.look.runs} pcName={p.pcName} word={p.word} canApply={p.canApply} looks={p.looks} busy={busy} tidy={p.tidy} brief={brief ? <>{p.look.says}{p.look.folds()}</> : undefined} onUndo={(force) => run(() => p.onUndo(force))} />
      </div>
      {!p.tidy && !brief && p.look.folds()}
      {p.canApply && (a === "limit" || a === "declined") && (
        <div className="proposal-foot">
          <button className="btn ghost sm" type="button" disabled={busy} onClick={p.onDecline}>Not now</button>
          {a === "declined" && <button className="btn primary sm" type="button" disabled={busy} onClick={() => run(p.onApply)}>{busy ? "Applying…" : "Apply again"}</button>}
        </div>
      )}
    </Frame>
  );
}

const tooOld = "This waited too long to run, so Rig needs to read the settings again. Nothing changed.";

/** The card's props once a recipe is the command it compiles to. */
interface HelperCardProps extends StepCardProps { step: HelperStep; recipe?: RecipeStep }

/** One command, native or recipe step: the card for its tier, a refusal, or what happened after Apply. A recipe is shown as the command it compiles to, under its own title. */
export function StepCard(p: StepCardProps) {
  // Until it's made, a change an older Rig wrote shows the script that would run now.
  if (p.step.kind === "command" && !p.outcome) return <HelperCard {...p} step={{ ...p.step, cmd: currentCommand(p.step.cmd) }} />;
  if (p.step.kind !== "recipe") return <HelperCard {...p} step={p.step} />;
  const step = helperStep(p.step);
  if (typeof step === "string") return <RefusedCard step={p.step} verdict={refusal(`${step}.`)} place={p.place} onSteps={p.onSteps} />;
  return <HelperCard {...p} step={step} recipe={p.step} />;
}

/** An apply that came back expired or refused goes back to the card, to read again. */
function HelperCard(p: HelperCardProps) {
  const pressed = useRef(false);
  const a = p.outcome?.apply;
  const fresh = p.preview?.outcome === "ready" ? p.preview : undefined;
  const old = useStale(fresh?.expiresAt);
  const back = a?.outcome === "expired" || a?.outcome === "refused" || (a?.outcome === "declined" && (!fresh || old));
  const nothingRan = a?.outcome === "limit" || a?.outcome === "declined";
  const verdict = p.preview?.verdict ?? checkStep(p.step, { tainted: !!p.tainted, looks: p.looks, byPerson: p.byPerson });
  if (p.step.kind === "native" && !knownNative(p.step.op)) return <RefusedCard step={p.step} verdict={newerKind} place={p.place} onSteps={p.onSteps} />;
  const look = lookOf(p.step, verdict, p.pcName, p.word ?? "PC", p.looks, p.recipe, p.rigBuilt);
  if (look && p.outcome && !back && !(p.declined && nothingRan)) return <DoneCard {...p} tidy={p.tidy || p.row} look={look} outcome={p.outcome} focus={pressed.current} />;
  if (verdict.status === "refused" || !look) return <RefusedCard step={p.step} verdict={verdict.status === "refused" ? verdict : refusal("This isn't a kind of change Rig makes.")} place={p.place} onSteps={p.onSteps} />;
  if (p.declined) {
    return (
      <Frame tone="plain" title={look.title} place={p.place} chips={<span className="chip quiet">Not now</span>}>
        <div className="cc-facts">{!inChat(p) && look.says}<p className="cc-note">This step didn't run, so it changed nothing on {p.pcName}.</p></div>
        {inChat(p) ? <TechFold label="Details">{look.says}{look.folds()}</TechFold> : look.folds()}
      </Frame>
    );
  }
  const ready = back || old ? undefined : fresh;
  const retry = a?.outcome === "refused" ? `Rig didn't run this, so nothing changed. ${a.verdict.refused} Read again to check it fresh.` : back || (fresh && old) ? tooOld : undefined;
  if (verdict.tier !== 3 && p.tidy) {
    return <TidyCard {...p} look={look} verdict={verdict} ready={ready} retry={retry} onApply={() => { pressed.current = true; return p.onApply(); }} />;
  }
  if (verdict.tier !== 3 && p.byPerson && p.recipe && (p.row || recipeSetting(p.recipe))) {
    return <PlainCard {...p} recipe={p.recipe} look={look} verdict={verdict} ready={ready} retry={retry} onApply={() => { pressed.current = true; return p.onApply(); }} />;
  }
  const Card = verdict.tier === 3 ? RedCard : AmberCard;
  return <Card {...p} tidy={p.tidy || p.row} look={look} verdict={verdict} ready={ready} retry={retry} onApply={() => { pressed.current = true; return p.onApply(); }} />;
}
