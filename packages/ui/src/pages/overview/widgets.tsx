import { askAbout } from "../../askAbout";
import { copy, menuOn, type MenuEntry } from "../../components/Menu";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { coveredIssues, limitName, pausedLabel, shownAlerts, shownSummary, type HealthPart, type HistoryPoint, type Issue, type PC, type Stat, spaceText } from "@rig/core";
import { StageSlot } from "../../components/Stage";
import { useMarks, useTip, type TipContent } from "../../components/Tip";
import { Warm, useTween } from "../../components/common";
import { lastOnly } from "../../heatWords";
import { useActions, useAlertKindsOff, useApp, useTemp, useTempText, type Ctx } from "../../state";
import { useBackedUpElsewhere } from "../safety/useSafety";
import { alertRows, bySeverity, FINDING, dustIssue, issueAction, issueGo, openFreeSpace, partIcon, shortModel, shortType } from "../shared";
import type { OptValue, SizeName } from "./layout";
import { EmptyNote, useEased, useFit, useLeads } from "./parts";
import { PartByPart } from "./PartByPart";
import { Popover } from "./Popover";
import { openDetail } from "../../components/DetailSheet";
import { doneUndoKey, isDone, markDone, settleDone, stayAfterDone, useDone } from "./done";
import { StageMarks, figureLine, pickOf, pickedIssue, useFigureText, useLitPart, usePick } from "./PCStage";

export const Go = () => <svg className="f-go" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
/** A row's status, small: a filled mark for what needs a look or is a problem, a quiet ring with a check for what's only worth knowing. */
const Status = ({ sev }: { sev: string }) => (sev === "warn" || sev === "bad" ? (
  <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor" /><path d="M8 4.4v4.2" stroke="var(--surface)" strokeWidth="1.7" strokeLinecap="round" /><circle cx="8" cy="11.3" r="1" fill="var(--surface)" /></svg>
) : (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.25" /><path d="M5.4 8.3 7.2 10l3.4-3.9" /></svg>
));
/** Marks a finding done: a ring with a check, as in any to-do list. */
export const Check = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25" /><path d="m6.9 10.2 2.2 2.2 4-4.4" /></svg>;
const Chip = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" /><path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" strokeLinecap="round" /></svg>;
const Chat = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 18.5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8.5z" /></svg>;

/** What a widget knows about its tile: its size name and how many grid cells it covers. */
/** A tile's preset size, its columns and rows on the grid, the grid's columns, and its width in pixels. */
export interface TileBox { size: SizeName; span: number; rows: number; cols: number; px: number }
export interface WidgetProps { style: string; opts: Record<string, OptValue>; box: TileBox; editing: boolean }

const on = (opts: Record<string, OptValue>, key: string) => opts[key] !== false;
/** On the grid a tile has a fixed size and its lists drop what doesn't fit; in the phone's list every item shows. */
const fixed = (box: TileBox) => box.cols > 1;

/** True once Rig has scored the PC. A new PC reports 0 with nothing behind it until its first checkup. */
export const scored = (pc: { health: number; breakdown?: unknown[] }) => pc.health > 0 || (pc.breakdown?.length ?? 0) > 0;
const offList = (opts: Record<string, OptValue>, key: string) => (Array.isArray(opts[key]) ? (opts[key] as string[]) : []);

/** Alerts and findings in the order Home shows them, with what needs a look first. */
export function useHomeIssues() {
  const { pc } = useApp();
  const off = useAlertKindsOff();
  const alerts = shownAlerts(pc.alerts, off);
  const dust = dustIssue(pc);
  // Said on Safety: something Rig can't see keeps a copy.
  const [backedUp] = useBackedUpElsewhere(pc.id);
  const covered = coveredIssues(alerts);
  const found = (dust ? [...(pc.issues ?? []), dust] : pc.issues ?? []).filter((i) => !covered.has(i.id) && !(backedUp && i.id === "no-backup") && !(alerts.length && i.severity === "ok"));
  const every = bySeverity([...alertRows(alerts, pc.issues), ...found]);
  // What was marked done stays off Home, its pins and its counts while it's still found.
  const done = useDone(pc.id);
  const ids = every.map((i) => i.id).join("\n");
  useEffect(() => { settleDone(pc.id, ids ? ids.split("\n") : []); }, [pc.id, ids]);
  const issues = every.filter((i) => !isDone(done, i));
  const open = issues.filter((i) => i.severity === "warn" || i.severity === "bad");
  // The score comes from Rig's checks alone, so an alert that needs a look takes nothing off it.
  const unscored = open.filter((i) => i.id.startsWith("alert-"));
  return { issues, open, unscored, summary: shownSummary(pc, alerts) };
}

/** Marks a finding done: it goes from Things to look at, with Undo in the note that says so. */
export function useMarkDone() {
  const { pc, toast } = useApp();
  const inUnit = useTempText();
  return (i: Issue) => {
    markDone(pc.id, i.id, undefined, i.at);
    toast(`Marked done: ${inUnit(i.title)}`, doneUndoKey(pc.id, i.id));
  };
}

/**
 * Opens an issue the way its row does, in the viewer's temperature unit. Asking about it leaves it in Things to look at:
 * only Mark done clears it, since an answer doesn't mean it's fixed.
 */
export function useOpenIssue() {
  const ctx = useApp();
  const inUnit = useTempText();
  return (i: Issue) => issueGo(i.ask ? { ...i, ask: inUnit(i.ask) } : i, ctx.pc, ctx);
}

/** What a right click on a finding lists, on Home and on Problems. */
export function useIssueMenu() {
  const { ask } = useActions(), inUnit = useTempText(), openIssue = useOpenIssue(), markDone = useMarkDone();
  return (i: Issue, line?: string, also?: MenuEntry): MenuEntry[] => [
    { label: issueAction(i), run: () => openIssue(i) }, also,
    !!i.ask && { label: "Ask about it", run: () => ask(inUnit(i.ask!), { fresh: true, about: [askAbout.finding(i)] }) },
    "line", { label: "Mark done", run: () => markDone(i) },
    { label: "Copy", run: () => copy([inUnit(i.title), line ?? inUnit(i.body)].filter(Boolean).join("\n")) },
  ];
}

// ----- Your PC -----

export interface HeroViews { heat: boolean; exploded: boolean; toggleHeat: () => void; toggleExploded: () => void }

export function PCWidget({ opts, box, points, unread }: WidgetProps & { points: HistoryPoint[] | null; unread: boolean }) {
  return <PartByPart points={points} unread={unread} names={on(opts, "specs")} box={box} />;
}

/** A live temperature that eases to each new reading. */
function Eased({ value }: { value: number }) {
  const temp = useTemp();
  return <>{temp(useEased(value), { mark: "degree" })}</>;
}

export const ExplodeIcon = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M10 2.8 15.5 6 10 9.2 4.5 6z" /><path d="m4.5 10.2 5.5 3.2 5.5-3.2M4.5 14l5.5 3.2 5.5-3.2" strokeLinecap="round" /></svg>;

/** The parts that get a block over the model, in the order a PC is read. Others with a temperature follow, to four. */
const BLOCK_PARTS = ["cpu", "gpu", "ram"];
const BLOCKS = 4;

/**
 * The PC in 3D, the larger part of Home: the model on the page, the main parts in a ruled list beside it, each with its
 * kind, its model and its temperature now at the right, and the views as plain buttons over its top left. Pins
 * on the model mark the parts something in Things to look at is about: pointing at one names it, pressing it says what
 * to do.
 */
export function ModelWidget({ opts, editing, views }: Pick<WidgetProps, "style" | "opts" | "editing"> & { views: HeroViews }) {
  const { pc, set, go } = useApp();
  const { issues } = useHomeIssues();
  const openIssue = useOpenIssue();
  const markDone = useMarkDone();
  useLitPart();
  const names = on(opts, "specs"), reads = on(opts, "reads");
  const parts = pc.parts ?? {};
  const main = BLOCK_PARTS.filter((id) => parts[id] && (names || (reads && parts[id].temp != null)));
  const more = reads ? Object.keys(parts).filter((id) => !BLOCK_PARTS.includes(id) && parts[id].temp != null) : [];
  const ids = [...main, ...more].slice(0, BLOCKS);
  const open = (id: string) => { set({ selected: id, tab: "live" }); go("pc"); };
  return (
    <section className={`f-pc${ids.length ? "" : " no-side"}${views.exploded ? " is-exploded" : ""}`} aria-label={`${pc.name} in 3D`}>
      <div className="f-pc-in">
        {/* First for the keyboard, as it's read from the top: it sits over the tile's top left whatever its place here. */}
        <div className="f-pc-tools" role="group" aria-label="3D view">
          {on(opts, "views") && (
            <>
              <button type="button" aria-pressed={views.heat} onClick={views.toggleHeat}>Heat</button>
              <button type="button" aria-pressed={views.exploded} onClick={views.toggleExploded}>Exploded</button>
            </>
          )}
          <a className="f-open" href="#pc" aria-label="Open 3D view"><span aria-hidden="true">3D view</span></a>
          {views.heat && <p className="f-heat-key"><i aria-hidden="true" />Green is cool for that part, orange is near where it slows down</p>}
        </div>
        <div className="f-stage">
          <StageSlot id="hero-stage" zoom={false} spin={on(opts, "spin")} interactive={!editing} />
        </div>
        {!editing && <StageMarks issues={issues} heat={views.heat} card={false} onOpen={openIssue} onDone={markDone} />}
        {ids.length > 0 && (
          <div className="f-blocks" role="group" aria-label={reads ? (lastOnly(pc) ? "Parts and their temperatures at the last reading" : "Parts and their temperatures now") : "Parts"}>
            {ids.map((id) => {
              const p = parts[id];
              const shows = reads && p.temp != null;
              return (
                <button key={id} type="button" className={`f-block${p.warn ? " hot" : ""}`} onClick={() => open(id)}>
                  <span className="f-block-type">{shortType(p.type)}</span>
                  {shows && <b className="f-block-temp">{p.warn && <i className="f-blip hot" aria-hidden="true" />}<Eased value={p.temp!} />{p.warn && <Warm />}</b>}
                  {names && <span className="f-block-name" title={p.name}>{shortModel(p.name)}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

// ----- Health -----

/**
 * Which areas hold the score down, lowest first, in a line. Only the areas: what's wrong in each is Things to look at's
 * to say, once, beside what to do about it.
 */
export function healthWhy(breakdown: PC["breakdown"], fallback: string) {
  const low = (breakdown ?? []).filter((b) => b.sev !== "ok").sort((a, b) => a.value - b.value);
  if (low.length) return `Below full marks: ${low.map((b) => b.label).join(", ")}.${low.length === 1 ? " Every other check passed." : ""}`;
  return breakdown?.length ? "Every check passed." : fallback;
}

/** What still needs a look that the score doesn't count, so the score and Things to look at never seem to disagree. */
export const unscoredLine = (titles: string[]) => titles.length === 1
  ? `Not in the score, but still needs a look: ${titles[0]}.`
  : `Not in the score, but still needs a look: ${titles.length} things in Things to look at.`;

/** The card over the score: the lowest areas and their scores, or that every check passed. */
export function scoreTipOf(breakdown: PC["breakdown"], inUnit: (s: string) => string): TipContent {
  const low = (breakdown ?? []).filter((b) => b.sev !== "ok").sort((a, b) => a.value - b.value);
  return low.length
    ? { title: low.length === 1 ? "Lowest score" : "Lowest scores", rows: low.slice(0, 3).map((b) => ({ name: b.label, value: `${b.value}` })), note: low.length === 1 ? inUnit(low[0].note) : undefined }
    : { title: "Health", note: "Every check passed" };
}

export function HealthWidget({ style, opts, box, editing }: WidgetProps) {
  const { pc } = useApp();
  // The ring opens what the score is made of, on touch as with a mouse; the tip over it only says it in brief.
  const [at, setAt] = useState<HTMLElement | null>(null);
  // Focus comes back to the ring when what it opened closes; that shouldn't bring the tip up over the page again.
  const back = useRef(false);
  const { summary, unscored } = useHomeIssues();
  const ringC = 2 * Math.PI * 52;
  const known = scored(pc);
  // The ring lists the areas beside itself in a roomy tile even with the breakdown off (data-auto), since the room is there.
  const want = on(opts, "breakdown");
  const all = known && (want || style === "ring") ? pc.breakdown ?? [] : [];
  const [list, fits] = useFit<HTMLUListElement>(all.length, { on: fixed(box), min: 0, watch: style });
  const parts = all.slice(0, fits);
  const value = known ? pc.health : null;
  // The score counts up beside its ring as the ring draws in, the first time it shows.
  const counted = useTween(value);
  const label = known ? `Health ${pc.health} of 100` : "Health not scored yet";
  const t = useTip();
  const inUnit = useTempText();
  const scoreTip = scoreTipOf(pc.breakdown, inUnit);
  // The score is the areas' average, so an area's shortfall over their count is what it takes off the total.
  const partTip = (p: HealthPart): TipContent => {
    const cost = Math.round((100 - p.value) / Math.max(1, all.length));
    return cost > 0
      ? { title: p.label, rows: [{ name: "Off the health score", value: `${cost} ${cost === 1 ? "point" : "points"}` }] }
      : { title: p.label, note: "Full marks, nothing off the score" };
  };
  const scoreOn = known ? { tabIndex: 0, ...t.on(scoreTip) } : {};
  const breakdown = all.length > 0 && (
    <ul className="f-hparts" ref={list} data-auto={want ? undefined : ""}>
      {parts.map((p) => (
        <li key={p.label} className={p.sev} {...t.on(partTip(p))}>
          <span>{p.label}</span>
          <i aria-hidden="true"><i style={{ width: `${p.value}%` }} /></i>
          <b>{p.value}</b>
          {want && <small>{p.note}</small>}
        </li>
      ))}
    </ul>
  );
  // The ring with the score inside it on the left, and Health with the way to its readings beside it: one compact card.
  // Health small with its icon like every other widget, and the ring with the score inside it, as large as the tile
  // allows. A wide tile puts the ring on the left and what the score is missing beside it.
  if (style === "ring") {
    const level = known && pc.health < 75 ? "look" : undefined;
    const dial = (
      <>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="55" className="tr" />
          {value != null && <circle cx="60" cy="60" r="55" className="vl" pathLength={100} strokeDasharray={`${value} 100`} transform="rotate(-90 60 60)" />}
        </svg>
        <div aria-hidden="true"><b>{counted ?? "Soon"}</b>{known && <span>of 100</span>}</div>
      </>
    );
    return (
      <section className={`f-health f-hcard${known ? "" : " unscored"}`} data-style={style} data-level={level}>
        <div className="pl-head"><div><h2>Health</h2></div></div>
        {known && !editing ? (
          <button
            type="button" className="f-hcard-dial" aria-haspopup="dialog" aria-expanded={!!at} {...t.on(scoreTip)}
            onFocus={(e) => { if (back.current) back.current = false; else t.on(scoreTip).onFocus(e); }}
            onClick={(e) => { t.hide(); setAt(at ? null : e.currentTarget); }}
          >
            <span className="f-hcard-ring" role="img" aria-label={label}>{dial}</span>
          </button>
        ) : (
          <div className="f-hcard-dial" role="img" aria-label={label}>{dial}</div>
        )}
        {known && on(opts, "summary") && <span className="f-hcard-why">{healthWhy(pc.breakdown, summary)}</span>}
        {breakdown}
        {on(opts, "link") && <a className="f-link" href="#logs">See readings<Go /></a>}
        {at && (
          <Popover anchor={at} label={label} onClose={() => { back.current = true; setAt(null); }} width={320}>
            <div className="f-hpop">
              <p>{healthWhy(pc.breakdown, summary)}</p>
              {unscored.length > 0 && <p className="f-hpop-also">{unscoredLine(unscored.map((i) => inUnit(i.title)))}</p>}
              {(pc.breakdown?.length ?? 0) > 0 && (
                <ul>
                  {[...pc.breakdown!].sort((a, b) => a.value - b.value).map((p) => (
                    <li key={p.label} className={p.sev}>
                      <span><b>{p.label}</b>{p.sev !== "ok" && p.note && <small>{inUnit(p.note)}</small>}</span>
                      <i>{p.value}</i>
                    </li>
                  ))}
                </ul>
              )}
              <a className="f-link" href="#logs" onClick={() => setAt(null)}>See readings<Go /></a>
            </div>
          </Popover>
        )}
        {!at && t.node}
      </section>
    );
  }
  const text = (
    <div className="f-health-text">
      <h2>Health</h2>
      {on(opts, "summary") && <p>{known ? healthWhy(pc.breakdown, summary) : `Rig scores ${pc.name} once it has had a good look.`}</p>}
      <div className="f-health-links">
        {on(opts, "link") && <a className="f-link" href="#logs">See readings<Go /></a>}
      </div>
    </div>
  );
  return (
    <section className={`f-health${known ? "" : " unscored"}`} data-style={style} data-level={known && pc.health < 75 ? "look" : undefined}>
      <div className="f-health-main">
        {style === "number" ? (
          <div className="f-hnum" role="img" aria-label={label} {...scoreOn}>
            <b>{value ?? "Soon"}</b><span>{known ? "of 100" : "Not scored yet"}</span>
            <i style={{ "--v": `${value ?? 0}%` } as CSSProperties} />
          </div>
        ) : (
          <div className="f-ring" role="img" aria-label={label} {...scoreOn}>
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="52" className="tr" />
              {value != null && <circle cx="60" cy="60" r="52" className="vl" strokeDasharray={`${(ringC * value) / 100} ${ringC}`} transform="rotate(-90 60 60)" />}
            </svg>
            <div aria-hidden="true">{value != null ? <><b>{value}</b><span>of 100</span></> : <span>Not scored yet</span>}</div>
          </div>
        )}
        {text}
      </div>
      {breakdown}
      {t.node}
    </section>
  );
}

// ----- Things to look at -----

/** `asks`: whether its closing row of questions may show. Home turns it off when the Ask Rig widget is on the page. */
export function TodoWidget({ style, opts, box, asks = true }: WidgetProps & { asks?: boolean }) {
  const { pc, ask, go } = useApp();
  const inUnit = useTempText();
  const openIssue = useOpenIssue();
  const fig = useFigureText();
  const { issues: all, open } = useHomeIssues();
  const markDone = useMarkDone();
  const issueMenu = useIssueMenu();
  const issues = on(opts, "worth") ? all : open;
  // The row the 3D PC's pin is on. Pointing at a row, or moving to it with Tab, lights its pin too.
  const { pick, setPick } = usePick();
  const shown = pickedIssue(all, pick);
  const [list, fits] = useFit<HTMLUListElement>(issues.length, { on: fixed(box), reserve: 40, min: 0, watch: style });
  const rest = issues.length - fits;
  return (
    <section className="f-todo" data-style={style}>
      <div className="f-todo-head">
        <h2>Things to look at</h2>
        {/* The count says what it counts, so one thing to fix over three rows doesn't read as a mistake. */}
        {on(opts, "count") && open.length > 0 && (
          <span className="f-count">
            <b>{open.length} {open.length === 1 ? "needs" : "need"} a look</b>
          </span>
        )}
      </div>
      {issues.length > 0 ? (
        <ul className="f-todo-list" ref={list}>
          {issues.slice(0, fits).map((i) => (
            <li key={i.id} {...menuOn(inUnit(i.title), () => issueMenu(i))}>
              <button
                type="button" className={`f-todo-row ${i.severity}`} data-picked={shown === i ? "" : undefined} onClick={() => openIssue(i)}
                onPointerEnter={(e) => { if (e.pointerType === "mouse" && shown !== i) setPick(pickOf(i)); }} onFocus={() => { if (shown !== i) setPick(pickOf(i)); }}
              >
                <i className="f-todo-ico"><Status sev={i.severity} /></i>
                <span><b>{inUnit(i.title)}</b>{style !== "compact" && i.figure && <small className="f-todo-fig">{figureLine(i.figure, fig)}</small>}<small className="sr-only f-todo-act">{issueAction(i)}</small></span>
              </button>
              <button type="button" className="f-todo-done" aria-label={`Mark done: ${inUnit(i.title)}`} title="Mark done" onClick={(e) => { stayAfterDone(e.currentTarget); markDone(i); }}><Check /></button>
            </li>
          ))}
          {rest > 0 && (
            <li data-more="" className="f-more">
              <button type="button" className="f-link" aria-haspopup="dialog" onClick={() => openDetail(FINDING, "all")}>{fits ? (rest === 1 ? "One more to look at" : `${rest} more to look at`) : `See all ${rest}`}<Go /></button>
            </li>
          )}
        </ul>
      ) : (
        <div className="f-todo-empty"><i className="f-todo-ico"><Status sev="ok" /></i><p>Nothing to look at</p></div>
      )}
      {on(opts, "foot") && <button type="button" className="f-link f-todo-check" onClick={() => go("safety")}>Check safety<Go /></button>}
      {/* A few questions close the tile, so the next step after reading the list is one press away. */}
      {asks && on(opts, "asks") && style !== "compact" && (
        <div className="f-todo-asks" role="group" aria-labelledby="f-todo-asks">
          <h3 id="f-todo-asks">Ask Rig</h3>
          <div>{questions(pc.name).slice(0, 3).map((q) => <button key={q} type="button" onClick={() => ask(q)}>{q}</button>)}</div>
        </div>
      )}
    </section>
  );
}

// ----- Ask Rig -----

export const questions = (name: string) => [
  `Why is ${name} loud?`,
  "What should I upgrade first?",
  `How hot is too hot for ${name}?`,
  "What slows my startup?",
  `Is ${name} ready for new games?`,
];

export function AsksWidget({ style, opts, box }: WidgetProps) {
  const { pc, ask, set } = useApp();
  const all = questions(pc.name).slice(0, Number(opts.count) || 3);
  const [list, fits] = useFit<HTMLDivElement>(all.length, { on: fixed(box), watch: `${style}${opts.box}` });
  const asks = all.slice(0, fits);
  return (
    <section className="f-asks" data-style={style} aria-labelledby="f-asks-title">
      <h2 id="f-asks-title">Ask Rig</h2>
      {opts.box === true && (
        <button type="button" className="f-askbox" onClick={() => set({ palette: true })}><Chat /><span>Ask anything about {pc.name}</span></button>
      )}
      <div className="f-asks-list" role="group" aria-label="Ask Rig" ref={list}>
        {asks.map((q) => <button key={q} type="button" onClick={() => ask(q)}>{q}<Go /></button>)}
      </div>
    </section>
  );
}

// ----- Storage -----


export function StorageWidget({ style, opts, box }: WidgetProps) {
  const { pc, set, go } = useApp();
  const t = useTip();
  const st = pc.storage;
  // With several drives, the list is one line per drive (what's free on each) rather than per letter.
  const perDrive = (pc.drives ?? []).filter((d) => d.model !== "Other drives");
  // One figure for several drives says so: C: can be nearly full while they're half empty together.
  const several = perDrive.length > 1;
  const rows = several
    ? perDrive.map((d) => ({ key: `${d.model}-${d.volumes[0] ?? ""}`, label: [d.volumes.map((v) => v.split(" ")[0]).join(" "), d.model].filter(Boolean).join(" "), value: `${spaceText(d.freeGb ?? 0)} free`, free: false, pct: d.usedGb != null && d.freeGb != null && d.usedGb + d.freeGb > 0 ? Math.round((d.usedGb / (d.usedGb + d.freeGb)) * 100) : undefined }))
    : (st?.slices ?? []).map((s) => ({ key: s.label, label: s.label, value: spaceText(s.gb), free: s.label === "Free", pct: undefined as number | undefined }));
  const [drives, fits] = useFit<HTMLUListElement>(rows.length, { on: fixed(box), min: 0, watch: style });
  // The bar's segments: what fills the drives, then the free space. One Tab stop; a segment opens the drives' map.
  const free = (st?.slices ?? []).filter((s) => s.label === "Free").reduce((n, s) => n + s.gb, 0);
  const segs = [...(st?.slices ?? []).filter((s) => s.label !== "Free"), ...(free > 0 ? [{ label: "Free", gb: free }] : [])];
  const lead = useLeads();
  const usedShare = st?.totalGb ? Math.round(((st.totalGb - free) / st.totalGb) * 100) : null;
  // The share used counts up the first time it shows; it changes too rarely to need more.
  const counted = useTween(usedShare);
  const shareOf = (gb: number) => `${Math.round((gb / (st?.totalGb || 1)) * 100)}%`;
  const m = useMarks({
    n: segs.length,
    tip: (i) => ({ title: segs[i].label, rows: [{ name: segs[i].label === "Free" ? "Free" : "Used", value: spaceText(segs[i].gb) }, { name: "Of all space", value: shareOf(segs[i].gb) }] }),
    onPick: lead.drives,
  });
  if (!st || !st.totalGb) {
    return (
      <section className="f-store" data-style={style}>
        <div className="pl-head"><div><h2><a className="f-store-open" href="#pc/ssd">Storage</a></h2></div></div>
        <EmptyNote ghost={false}>Rig hasn't read the drives yet. How full they are shows up here soon.</EmptyNote>
      </section>
    );
  }
  const used = st.totalGb - free;
  const pct = usedShare ?? 0;
  const c = 2 * Math.PI * 44;
  const list = on(opts, "list");
  return (
    <section className="f-store" data-style={style}>
      <div className="pl-head">
        <div><h2><a className="f-store-open" href="#pc/ssd">Storage</a></h2>{style !== "number" && <span className="f-faint">{spaceText(free)} free of {spaceText(st.totalGb)}</span>}</div>
        {style !== "number" && <div className="pl-figure"><b>{counted ?? pct}%</b><span>{several ? "Used, all drives" : "Used"}</span></div>}
      </div>
      {style === "ring" ? (
        <div className="f-store-ring" role="img" aria-label={`${pct}% used${several ? " across all drives" : ""}, ${spaceText(free)} free`} {...t.on({ title: "All drives", rows: [{ name: "Used", value: spaceText(used) }, { name: "Free", value: spaceText(free) }] })}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="44" className="tr" />
            <circle cx="50" cy="50" r="44" className="vl" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 50 50)" />
          </svg>
          <div aria-hidden="true"><b>{spaceText(free)}</b><span>free</span></div>
        </div>
      ) : style === "number" ? (
        <div className="f-store-num"><b>{spaceText(free)}</b><span>free of {spaceText(st.totalGb)}{several && " on all drives"}</span></div>
      ) : (
        <div className="f-store-bar" role="img" aria-label={`${pct}% used${several ? " across all drives" : ""}, ${spaceText(free)} free`} {...m.groupProps}>
          {segs.map((s, i) => <i key={s.label} className={s.label === "Free" ? "free" : undefined} data-n={s.label === "Free" ? undefined : i % 3} style={{ flexGrow: s.gb }} {...m.mark(i)} />)}
        </div>
      )}
      {m.node}
      {style === "bar" && <div className="f-store-free" aria-hidden="true"><b>{spaceText(free)}</b><span>free</span></div>}
      {list && (
        <ul className="f-store-list" ref={drives}>
          {rows.slice(0, fits).map((r, i) => (
            <li key={r.key} className={r.free ? "free" : r.pct !== undefined ? "drive" : undefined} data-full={r.pct !== undefined && r.pct >= 90 ? "" : undefined}>
              {r.pct === undefined && <i data-n={i % 3} aria-hidden="true" />}
              <span>{r.label}</span><b>{r.value}</b>
              {r.pct !== undefined && <i className="f-store-mini" aria-hidden="true"><i style={{ width: `${r.pct}%` }} /></i>}
            </li>
          ))}
        </ul>
      )}
      {/* The Free up space list is on the drives' map, which a PC has once Rig has read its drives. */}
      {(pc.drives?.length ?? 0) > 0 && <button type="button" className="f-link f-store-clear" onClick={() => openFreeSpace({ set, go })}>Free up space<Go /></button>}
      {t.node}
    </section>
  );
}

// ----- Right now -----

/** A reading's share of its scale: a percentage as is, a temperature against its part's safe limit. */
function share(s: Stat, limits: { CPU?: number; GPU?: number }) {
  if (s.unit === "%") return s.value / 100;
  const limit = limits[s.label as "CPU" | "GPU"];
  return limit ? s.value / limit : null;
}

export function LiveWidget({ style, opts, box }: WidgetProps) {
  const { pc } = useApp();
  const temp = useTemp();
  const off = offList(opts, "off");
  const all = (pc.stats ?? []).filter((s) => !off.includes(s.label));
  const [list, fits] = useFit<HTMLUListElement>(all.length, { on: fixed(box), watch: `${style}${on(opts, "notes")}` });
  const stats = all.slice(0, fits);
  const limits = { CPU: pc.parts?.cpu?.limit, GPU: pc.parts?.gpu?.limit };
  const value = (s: Stat) => (s.unit === "°C" ? temp(s.value, { mark: "degree" }) : `${s.value}${s.unit}`);
  const t = useTip();
  const meterTip = (s: Stat): TipContent => {
    const limit = s.unit === "°C" ? limits[s.label as "CPU" | "GPU"] : undefined;
    const guess = s.label === "GPU" && pc.parts?.gpu?.limitGuess;
    if (limit == null) return { title: s.label, rows: [{ name: "Now", value: value(s) }], note: s.note || undefined };
    return {
      title: s.label,
      rows: [{ name: "Now", value: value(s) }, { name: limitName(s.label === "GPU" ? "gpu" : "cpu", guess), value: `${guess ? "about " : ""}${temp(limit, { mark: "degree" })}` }],
      note: s.value >= limit && !guess ? "At its limit" : s.note || undefined,
    };
  };
  return (
    <section className="f-live" data-style={style}>
      <div className="pl-head"><div><h2>{pausedLabel(pc) ? "Last readings" : "Right now"}</h2><span className="f-faint">{pausedLabel(pc) ?? (pc.online ? "Live from " + pc.name : "Last readings from " + pc.name)}</span></div></div>
      {stats.length ? (
        <ul className="f-live-list" ref={list}>
          {stats.map((s) => {
            const f = share(s, limits);
            return (
              <li key={s.label} className={s.warn ? "hot" : undefined} {...(style === "meters" && f != null ? t.on(meterTip(s)) : {})}>
                <span>{s.label}</span>
                <b>{value(s)}{s.warn && <Warm />}</b>
                {/* Figures and List show the bar only in a tall tile, where it fills the room under the figure. */}
                {style !== "list" && f != null && <i className={`f-meter${style === "meters" ? "" : " auto"}`} aria-hidden="true"><i style={{ width: `${Math.min(100, f * 100)}%` }} /></i>}
                {on(opts, "notes") && s.note && <small>{s.note}</small>}
              </li>
            );
          })}
          {t.node}
        </ul>
      ) : (
        <EmptyNote ghost={false}>{pc.stats?.length ? "Every reading is switched off. Turn some back on in this widget's options." : `Live readings show up here once ${pc.name} reports them.`}</EmptyNote>
      )}
    </section>
  );
}

// ----- Parts -----

export function PartsWidget({ style, opts, box }: WidgetProps) {
  const { pc, set, go } = useApp();
  const temp = useTemp();
  const off = offList(opts, "off");
  const found = Object.entries(pc.parts ?? {});
  const parts = found.filter(([id]) => !off.includes(id));
  const [list, fits] = useFit<HTMLUListElement>(parts.length, { on: fixed(box), reserve: 44, watch: `${style}${on(opts, "temps")}` });
  const rest = parts.length - fits;
  return (
    <section className="f-parts" data-style={style}>
      <div className="pl-head"><div><h2>Parts</h2>{parts.length > 0 && <span className="f-faint">{parts.length} {parts.length === 1 ? "part" : "parts"} in {pc.name}</span>}</div></div>
      {parts.length ? (
        <ul className="f-parts-list" ref={list}>
          {parts.slice(0, fits).map(([id, p]) => (
            <li key={id}>
              <button type="button" onClick={() => { set({ selected: id, tab: "live" }); go("pc"); }}>
                <i aria-hidden="true">{partIcon[id] ?? <Chip />}</i>
                <span><small>{shortType(p.type)}</small><b>{p.name}</b></span>
                {on(opts, "temps") && p.temp != null && <em className={p.warn ? "hot" : undefined}>{temp(p.temp, { mark: "degree" })}</em>}
              </button>
            </li>
          ))}
          {rest > 0 && (
            <li data-more="" className="f-more">
              <a className="f-link" href="#pc">{`See all ${parts.length} parts`}<Go /></a>
            </li>
          )}
        </ul>
      ) : (
        <EmptyNote ghost={false}>{found.length ? "Every part is switched off. Turn some back on in this widget's options." : `Rig lists each part here once it has had a look inside ${pc.name}.`}</EmptyNote>
      )}
    </section>
  );
}

/** The labels a "set" option picks from, read from the PC. */
export function sourceItems(source: "fans" | "stats" | "parts", ctx: Pick<Ctx, "pc">): [string, string][] {
  const { pc } = ctx;
  if (source === "fans") return (pc.fans ?? []).map((f) => [f.label, f.label]);
  if (source === "stats") return (pc.stats ?? []).map((s) => [s.label, s.label]);
  return Object.entries(pc.parts ?? {}).map(([id, p]) => [id, shortType(p.type)]);
}
