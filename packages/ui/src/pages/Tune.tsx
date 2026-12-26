// Tune: what makes the PC faster or quieter, in one place, with what each change kept from it gained, and on a tab of its
// own the tests that say whether each part is as fast as it should be. First the settings
// Rig has worked out for these parts, each on a line of its own (tuning/Rulers.tsx). Tune makes no change itself. A row or
// a tile opens the tool: the startup apps list, Storage, the check-ups, or a sheet with the same card the chat shows for each step (openDetail("tune", id): "background", "power" or a kept change's id).

import { lazy, Suspense, useState } from "react";
import { bootLine, gainedText, memoryGbOf, recipeOf, tuneRows, type BootSummary, type KeptTune, type PowerPlanRow, type RecipeStep, type Route, type TryTune, type TuneInput, type TuneRun, wentWrong } from "@rig/core";
import { RecipeCard, SetCards } from "../components/change";
import { DetailSheet, useDetail } from "../components/DetailSheet";
import { OpenButton, OpenCard } from "../components/InPlace";
import { Loading } from "../components/Loading";
import { PageRow, PageRows, PageSection, PageTiles, type PageTile } from "../components/PageList";
import { RollingNumber } from "../components/RollingNumber";
import { netCheckQuestion } from "../components/NetCheck";
import { ReadFailed, useChangesRead } from "../reads";
import { TabsHead } from "../components/TabsHead";
import { useActions, useAppSelector, useMachineWord, useUI } from "../state";
import { TestTab } from "./test/TestTab";
import { BeforeAfter, canUndoOrRedo, useMeasures } from "./Changes";
import { useHere } from "./logs/Recorder";
import { openFreeSpace } from "./shared";
import { dateText } from "../dateText";
import { useRuns } from "./tuning/runs";

/** Its drawings load with the page, not with the app. */
const Rulers = lazy(() => import("./tuning/Rulers").then((m) => ({ default: m.Rulers }))), KeptRun = lazy(() => import("./tuning/KeptRun").then((m) => ({ default: m.KeptRun })));

/** Only what Tune reads, so the page draws again when one of these changes, not with every reading. */
function useTunePC(): { name: string; pc: TuneInput["pc"]; memoryGb?: number; boot?: BootSummary } {
  return useAppSelector((c) => ({
    name: c.pc.name,
    boot: c.pc.settings?.boot,
    memoryGb: memoryGbOf(c.pc),
    pc: {
      kind: c.pc.kind,
      settings: { startup: c.pc.settings?.startup, powerPlans: c.pc.settings?.powerPlans },
      drives: c.pc.drives?.filter((d) => d.system).map(({ system, freeGb, sizeGb }) => ({ system, freeGb, sizeGb })),
    },
  }), (a, b) => JSON.stringify(a) === JSON.stringify(b));
}

/** Windows' hidden plan Rig can add on a desktop, as a recipe, so its card says what it costs first. */
const ULTIMATE: RecipeStep = { kind: "recipe", id: "ultimatePlan", params: {} };

/** Rulers shows this part's settings first, asked for with openDetail: "gpu". */
export const TUNE_PART = "tune-part";

const TABS: readonly [Route, string][] = [["tune", "Tuning"], ["test", "Tests"]];

export function Tune() {
  const { route } = useUI();
  if (route !== "test") return <Tuning />;
  return <div className="page pg-focus"><TabsHead title="Tune" tabs={TABS} at="test" /><TestTab /></div>;
}

function Tuning() {
  const { name, pc, memoryGb, boot } = useTunePC();
  const { set, go, client } = useActions();
  const word = useMachineWord();
  const here = useHere();
  const changes = useAppSelector((c) => c.data.changes, Object.is);
  const measures = useMeasures(changes);
  const { kept, trying, plans } = tuneRows({ pc, changes, measures, memoryGb });
  const [open, setOpen] = useDetail("tune"), [line, setLine] = useDetail("tuning"), [part, setPart] = useDetail(TUNE_PART);
  const canSet = here && client.caps.applyChanges && !!client.previewStep && !!client.applyStep && !!client.undoStep;
  // As the sheet was opened, so a step doesn't go from under its card once it's made.
  const [steps, setSteps] = useState<RecipeStep[]>([]);
  const tryIt = (t: TryTune): (() => void) | undefined => {
    if (t.tool === "startupApps") return () => set({ startupApps: true });
    if (t.tool === "freeSpace") return () => openFreeSpace({ set, go });
    return canSet ? () => { setSteps(t.steps!); setOpen("background"); } : undefined;
  };
  const background = steps.length ? steps : trying.find((t) => t.tool === "backgroundApps")?.steps ?? [];
  const inUse = plans.find((p) => p.active);
  const tiles: PageTile[] = [
    { id: "slow", label: "Slow or loud?", value: "Check what's busy or hot now", onOpen: () => set({ slowLoud: true }) },
    { id: "net", label: netCheckQuestion(word), value: "Check the connection", onOpen: () => set({ netCheck: true }) },
    ...(plans.length > 0 ? [{ id: "power", label: "Power plan", value: inUse?.name ?? "None in use", onOpen: () => setOpen("power") }] : []),
  ];
  const shown = kept.find((k) => k.change.id === open);
  return (
    <div className="page pg-focus tn-page">
      <TabsHead title="Tune" tabs={TABS} at="tune" />
      <div className="tn-main">
        <p className="muted">{boot ? `${bootLine(boot)}.` : `Make ${name} faster or quieter.`}</p>
        <Suspense fallback={null}><Rulers open={line} onOpen={setLine} part={part} onShown={() => setPart(null)} /></Suspense>
        {trying.length > 0 && (
          <PageSection id="tn-try-h" title="Worth trying">
            <PageRows label="Worth trying">
              {trying.map((t) => <PageRow key={t.tool} title={t.title} line={t.tool === "backgroundApps" && !canSet ? `${t.meta} You can do this from Rig on ${name}.` : t.meta} onOpen={tryIt(t)} goes={t.tool === "freeSpace"} />)}
            </PageRows>
          </PageSection>
        )}
        <PageSection id="tn-check-h" title="Checks and power"><PageTiles label="Checks and power" tiles={tiles} /></PageSection>
        <Kept kept={kept} gb={memoryGb} onOpen={setOpen} onLine={setLine} />
      </div>
      {open === "background" && canSet && background.length > 0 && (
        <DetailSheet title="Stop background apps" line="Each frees a little memory and processor time. Not now skips just that one." onClose={() => { setSteps([]); setOpen(null); }}>
          <SetCards steps={background} label="Stop background apps" why="You chose to stop apps running in the background." titleOf={(s) => `${recipeOf(s.id)!.title} off`} onClose={() => { setSteps([]); setOpen(null); }} />
        </DetailSheet>
      )}
      {open === "power" && <PowerPlans plans={plans} tower={pc.kind !== "laptop"} onClose={() => setOpen(null)} />}
      {shown && <KeptSheet k={shown} gb={memoryGb} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Kept({ kept, gb, onOpen, onLine }: { kept: KeptTune[]; gb?: number; onOpen: (id: string) => void; /** Opens a setting in the list over this. */ onLine: (key: string) => void }) {
  const read = useChangesRead(), runs = useRuns(), tuned = runs.runs.filter((r) => r.kept), [shown, setShown] = useDetail("tune-run"), run = tuned.find((r) => r.key === shown);
  const back = (r: TuneRun) => { setShown(null); runs.put(wentWrong(r, Date.now())); onLine(r.key); };
  return (
    <PageSection id="tn-kept-h" title="Kept, and what it gained">
      <PageRows label="Kept, and what it gained">
        {tuned.map((r) => <PageRow key={r.key} title={r.advice.title} line={`${r.typed.filter((t) => t.on).map((t) => `${t.what} ${t.to}`).slice(0, 3).join(", ")}. Set by hand, ${dateText(r.kept!, { month: "short", day: "numeric" })}`} onOpen={() => setShown(r.key)} action={<button className="btn sm ghost" type="button" aria-label={`Go back: ${r.advice.title}`} onClick={() => back(r)}>Go back</button>} />)}
        {kept.length ? kept.map((k) => <PageRow key={k.change.id} title={k.change.title} line={<Gained k={k} gb={gb} />} wrap look={k.verdict === "heavier"} onOpen={() => onOpen(k.change.id)} action={<UndoIt k={k} />} />)
          : tuned.length ? null : read.state === "reading" ? <li className="lr-say"><Loading>Reading what you've changed…</Loading></li>
          : read.state === "failed" ? <li className="lr-say"><ReadFailed read={read} what="the changes" /></li>
          : <li className="lr-say">Nothing yet</li>}
      </PageRows>
      {run && <DetailSheet title={run.advice.title} line={`Set by hand, ${dateText(run.kept!, { month: "short", day: "numeric" })}`} onClose={() => setShown(null)}><Suspense fallback={null}><KeptRun run={run} /></Suspense></DetailSheet>}
    </PageSection>
  );
}

function UndoIt({ k }: { k: KeptTune }) {
  const { toggleChange, client } = useActions();
  const [busy, setBusy] = useState(false);
  const c = k.change;
  if (!client.caps.applyChanges || !canUndoOrRedo(c)) return null;
  return (
    <button className="btn sm ghost" type="button" aria-label={busy ? undefined : `Undo: ${c.title}`} disabled={busy}
      onClick={() => { setBusy(true); void toggleChange(c.id).finally(() => setBusy(false)); }}>{busy ? "Undoing…" : "Undo"}</button>
  );
}

function KeptSheet({ k, gb, onClose }: { k: KeptTune; gb?: number; onClose: () => void }) {
  return (
    <DetailSheet title={k.change.title} line={gainedText(k.measure, gb).gained} actions={<UndoIt k={k} />} onClose={onClose}>
      {k.change.why && <p className="muted">{k.change.why}</p>}
      {k.measure && <BeforeAfter m={k.measure} />}
    </DetailSheet>
  );
}

/** What a kept change gained, its figures counting up from nothing as the measurement comes in. */
function Gained({ k, gb }: { k: KeptTune; gb?: number }) {
  const m = k.measure;
  if (m?.status !== "done" || k.verdict === "same") return <>{k.gained}</>;
  return <RollingNumber value={m.lines.map((l) => l.after - l.before)}
    format={(ds) => gainedText({ ...m, lines: m.lines.map((l, i) => ({ ...l, after: l.before + ds[i] })) }, gb).gained} />;
}

function PowerPlans({ plans, tower, onClose }: { plans: PowerPlanRow[]; tower: boolean; onClose: () => void }) {
  const { review, client } = useActions();
  const here = useHere();
  const word = useMachineWord();
  const [reading, setReading] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const ultimate = recipeOf(ULTIMATE.id)!;
  // Offered only on a desktop that doesn't have it yet; WinUtil and others add it under the same name.
  const offerUltimate = tower && here && client.caps.applyChanges && !!client.previewStep && !plans.some((p) => /ultimate/i.test(p.name));
  const pick = (p: PowerPlanRow) => {
    setReading(p.guid);
    void review([{ kind: "fix", call: { kind: "power.plan", guid: p.guid } }], { by: "you", why: `You chose the ${p.name} plan on Tune.` }).finally(() => setReading(null));
  };
  return (
    <DetailSheet title="Power plan" line={plans.length === 1 && !offerUltimate ? `It's the only plan on this ${word}` : "How hard Windows lets the processor work"} onClose={onClose}>
      <ul className="tn-plans">
        {plans.map((p) => (
          <li key={p.guid}>
            <span className="lr-what"><b>{p.name}</b>{p.hint && <span>{p.hint}</span>}</span>
            {p.active ? <span className="lr-end">In use</span>
              : <button className="btn sm" type="button" aria-label={`Switch to ${p.name}`} aria-disabled={reading === p.guid || undefined} onClick={() => reading == null && pick(p)}>{reading === p.guid ? "Reading settings…" : "Switch…"}</button>}
          </li>
        ))}
        {offerUltimate && (
          <li>
            <span className="lr-what"><b>{ultimate.title}</b><span>Hidden in Windows. {ultimate.caution}</span></span>
            <OpenButton id="tn-plan" open={adding} label={`Add the ${ultimate.title}`} onToggle={() => setAdding(!adding)}>Add…</OpenButton>
            {adding && <OpenCard id="tn-plan"><RecipeCard step={ULTIMATE} title={`Add the ${ultimate.title}`} why="You chose to add this plan on Tune." onClose={() => setAdding(false)} /></OpenCard>}
          </li>
        )}
      </ul>
    </DetailSheet>
  );
}
