// One piece of advice, opened: the setting itself to look at and move, what it comes to, exactly what to type, and the
// steps. It stands on a part's Tuning tab and opens under its line on the Tune page.
import { useEffect, useId, useRef, useState } from "react";
import { fitAt, isChange, keyOf, RISK_WORDS, standsAt, startOf, typedFor, type Advice, type AdviceChange, type PCEvent, type Risk, type ToolAt, type Typed } from "@rig/core";
import { OpensOutside } from "../../manuals/ManualOutline";
import { useActions, useAppSelector } from "../../state";
import { followLink } from "../shared";
import { CurveTool, curveFigs, FollowTool, followFigs } from "./CurveTool";
import { arrows, Figs, type Fig } from "./draw";
import { memoryFigs, MemoryTool } from "./MemoryTool";
import { powerFigs, PowerTool } from "./PowerTool";
import { PsuAsk } from "./PsuAsk";
import { TimingsAsk } from "./TimingsAsk";
import type { Runs } from "./runs";
import { Steps } from "./Steps";
import { VoltsTool, voltsFigs } from "./VoltsTool";

const Mark = ({ look }: { look: boolean }) => look
  ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 14.4 13.5H1.6zM8 6.4v3.4M8 11.7h.01" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
  : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const RISK_LOOK: Record<Risk, string> = { none: "", low: "", files: " is-files", crash: " is-crash", heat: " is-heat" };
export const RiskMark = ({ risk }: { risk: Risk }) => <span className={`tu-risk${RISK_LOOK[risk]}`}><Mark look={risk !== "none" && risk !== "low"} />{RISK_WORDS[risk]}</span>;

/** What to type, a well each: what changes in blue with what it was, the rest quiet. */
function Wells({ typed }: { typed: readonly Typed[] }) {
  return (
    <dl className="tu-wells" data-n={typed.length} aria-label="What to type">
      {typed.map((t) => <div key={t.what} className={t.on ? "is-on" : undefined}><dt>{t.what}</dt><dd><b>{t.to}</b><span>{t.on && t.now ? `was ${t.now}` : "\u00a0"}</span></dd></div>)}
    </dl>
  );
}
/** A setting with no scale of its own: what it is now, and what to try. */
function Plain({ a }: { a: AdviceChange }) {
  const [first, ...more] = a.set;
  if (more.length) return <Wells typed={typedFor(a)} />;
  return <div className="tu-plain"><span>{first.what}</span><p>{first.now && <><b>{first.now}</b><i aria-hidden="true">→</i><span className="sr-only">to</span></>}<b className="is-try">{first.to}</b></p></div>;
}

const NO_FIGS: Fig[] = [];
function figsOf(a: AdviceChange, at?: ToolAt): Fig[] {
  const t = a.tool;
  if (t?.kind === "memory" && at?.kind === "memory") return memoryFigs(t, at);
  if (t?.kind === "curve" && at?.kind === "curve") return curveFigs(t, at);
  if (t?.kind === "power" && at?.kind === "power") return powerFigs(t, at);
  if (t?.kind === "volts" && at?.kind === "volts") return voltsFigs(t, at);
  return t?.kind === "follow" ? followFigs(t) : NO_FIGS;
}
function Drawn({ a, at, onMove }: { a: AdviceChange; at?: ToolAt; onMove: (at: ToolAt) => void }) {
  const t = a.tool;
  if (t?.kind === "memory" && at?.kind === "memory") return <MemoryTool tool={t} at={at} onMove={onMove} />;
  if (t?.kind === "curve" && at?.kind === "curve") return <CurveTool tool={t} at={at} onMove={onMove} />;
  if (t?.kind === "power" && at?.kind === "power") return <PowerTool tool={t} at={at} onMove={onMove} />;
  if (t?.kind === "volts" && at?.kind === "volts") return <VoltsTool tool={t} at={at} onMove={onMove} />;
  return t?.kind === "follow" ? <FollowTool tool={t} /> : null;
}

/** Where its figures come from, on a press. */
function Sources({ a }: { a: Advice }) {
  const [open, setOpen] = useState(false), id = useId();
  return (
    <div className="tu-from">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Where this comes from</button>
      <ul id={id} hidden={!open}>{a.why && <li>{arrows(a.why)}</li>}{a.basis.map((b) => <li key={b.say}>{"url" in b ? <a href={b.url} target="_blank" rel="noreferrer">{arrows(b.say)}<OpensOutside /></a> : arrows(b.say)}</li>)}</ul>
    </div>
  );
}

export interface StageProps { a: Advice; runs: Runs; events?: PCEvent[]; setPsu: (watts: number | undefined) => void; /** Where the line on the Tune page had it. */ from?: ToolAt; /** Under its own line, which has its name and risk already. */ bare?: boolean }
export function AdviceStage(props: StageProps) {
  // Another piece starts afresh on its own values, and so does this one once the log gives it others.
  const start = isChange(props.a) && props.a.tool ? startOf(props.a.tool) : undefined;
  return <Opened key={`${keyOf(props.a)} ${JSON.stringify(start)}`} {...props} />;
}
function Opened({ a, runs, events, setPsu, from, bare }: StageProps) {
  const h = useId(), run = runs.of(keyOf(a)), change = isChange(a) ? a : undefined;
  const [at, move] = useState<ToolAt | undefined>(() => (change?.tool ? fitAt(change.tool, run?.at) ?? fitAt(change.tool, from) ?? startOf(change.tool) : undefined));
  // Set and being tested: the values stay as they were typed.
  const still = !!run && (run.step === "test" || run.step === "keep"), tool = useRef<HTMLDivElement>(null);
  useEffect(() => { tool.current?.toggleAttribute("inert", still); }, [still]);
  // Its line on the Tune page was moved while it's open.
  useEffect(() => { if (from) move(from); }, [from]);
  const Section = bare ? "div" : "section";
  if (!change) return (
    <Section className="tu-stage" aria-labelledby={bare ? undefined : h}>
      {!bare && <div className="tu-head"><h2 id={h}>{a.title}</h2></div>}
      <Wait a={a} setPsu={setPsu} />
      <Sources a={a} />
    </Section>
  );
  const shown = still ? run.at ?? at : at, stands = still ? null : standsAt(change, shown);
  const reset = stands?.say === "Your own curve" && change.tool, wells = still ? run.typed : typedFor(change, shown), figs = figsOf(change, shown);
  return (
    <Section className="tu-stage" aria-labelledby={bare ? undefined : h}>
      <div className="tu-head">
        {bare ? <span /> : <h2 id={h}>{change.title}</h2>}
        <div>
          {!bare && <RiskMark risk={change.risk} />}
          <span className={`tu-flag${stands?.start ? " is-start" : stands?.look ? " is-look" : ""}`} role="status">{still ? (run.failed ? "Going back" : run.kept ? "Kept" : "Set, being tested") : stands?.say}{reset && <button type="button" onClick={() => move(startOf(reset))}>Reset</button>}</span>
        </div>
      </div>
      {change.tool ? <div ref={tool} className="tu-tool"><Drawn a={change} at={shown} onMove={move} /></div> : <Plain a={run?.typed.length ? { ...change, set: run.typed as [Typed, ...Typed[]] } : change} />}
      {figs.length > 0 ? <Figs figs={figs} /> : <Figs figs={[{ name: "You get", value: arrows(change.gain) }]} />}
      {change.tool && <Wells typed={wells} />}
      <Steps a={change} at={still ? undefined : shown} run={run} runs={runs} events={events} />
      <Sources a={change} />
    </Section>
  );
}

/** Rig has to see something first: what, and how far it is. */
function Wait({ a, setPsu }: { a: Advice; setPsu: (watts: number | undefined) => void }) {
  const { set, go } = useActions(), pc = useAppSelector((c) => c.pc);
  if (a.state !== "waiting") return null;
  if (a.id === "mem.timings") return <TimingsAsk pc={pc} need={a.need} />;
  if (a.id === "psu.room") return <PsuAsk onWatts={setPsu} />;
  const link = a.opens && !("change" in a.opens) ? a.opens : undefined;
  return (
    <div className="tu-wait">
      <b>{a.need}</b>
      {a.seen && <><span className="tu-bar" role="progressbar" aria-label="Seen so far" aria-valuemin={0} aria-valuemax={a.seen.of} aria-valuenow={a.seen.have}><i style={{ transform: `scaleX(${Math.min(1, a.seen.have / a.seen.of)})` }} /></span><span>{a.seen.have} of {a.seen.of} minutes seen</span></>}
      {link && <button type="button" className="btn" onClick={() => followLink(link, { set, go })}>{link.label}</button>}
    </div>
  );
}
