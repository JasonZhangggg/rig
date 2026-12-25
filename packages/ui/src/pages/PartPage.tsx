// One part's page on My PC: a head with what it is and how it is in one line, then the tabs with Find, Copy and Save
// picture at their right end, and what the picked tab holds. Most parts open on Specs: every fact Rig has of the part
// (pages/sheets.ts says which page draws it). The 3D view is on the tabs it's about: the board's slots and cables, the
// graphics card's ports.
// Storage has a page of its own (drives/Storage.tsx).
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { askAboutDriver, chipDriverLine, chipMakerOf, datedOn, formatTemp, manualLines, type Issue, type Part, type SheetPart, type TempUnit, type UnitFacts, spaceText, pausedLabel, seenLabel } from "@rig/core";
import { StageSlot, StageTools, getStage, isBeside, useWheelScrollsPage } from "../components/Stage";
import { arrowKeys } from "../components/modal";
import { useTip } from "../components/Tip";
import { pageZoom, reducedMotion } from "../appearance";
import { PartManual } from "../manuals/PartManual";
import { FromManual, useManualFacts } from "../manuals/manualFacts";
import { useApp, useAppSelector, useTemp, useTempText, useTempUnit } from "../state";
import { lastOnly } from "../heatWords";
import { issueAction, shopCatOf } from "./shared";
import { PartUpgrade, partOf, type PCUpgrades } from "./upgrades/PCUpgrades";
import { RenamePart, addModel, modelUnset } from "./modelNames";
import { useHomeIssues, useOpenIssue } from "./overview/widgets";
import { TempRange, rangePart, roomText, useTempRange } from "./TempRange";
import { BoardView } from "./board/BoardView";
import { BoardUsage, Fold } from "./board/BoardUsage";
import { BoardCables } from "./board/BoardCables";
import { BiosSpot } from "./board/BiosSpot";
import { AfterBios, BiosSettings } from "./board/BiosCard";
import { boardStage } from "./board/boardStage";
import { GpuView } from "./gpu/GpuView";
import { GpuPorts } from "./gpu/GpuPorts";
import { MemoryTest } from "./memory/MemoryTest";
import { gpuStage, useCard } from "./gpu/gpuStage";
import { CardModel } from "./gpu/CardPick";
import { drivesLine } from "./drives/StorageMap";
import { Storage } from "./drives/Storage";
import { askAbout } from "../askAbout";
import { GpuDriver } from "./devices/Drivers";
import { keepTab, keptTab } from "../nav";
import { Loading } from "../components/Loading";
import { Figures, SensorTable, ToolRow, UnitSwitch, Recorder } from "../components/sheet";
import { useSensorRows } from "./sensorRows";
import { useHere } from "./logs/Recorder";
import { useAsked } from "../components/DetailSheet";
import { SimplePage } from "./simple/SimplePage";
import { HAS_VIEWS, setView, useView, ViewSwitch, type View } from "./simple/view";
import { morePages, sheetPages, useUnits } from "./sheets";
import { useRuns, type Runs } from "./tuning/runs";
import { tunedParts, useToTry } from "./tuning/useTuning";

/** Its drawings load with the tab, not with the app. */
const TuningTab = lazy(() => import("./tuning/TuningTab").then((m) => ({ default: m.TuningTab })));

/** What a part's page says of it right now, in its one line: 2 to 5 words, and what needs doing with its button. */
export interface HeadLine {
  say?: string | null;
  /** The words are something to look at. */
  look?: boolean;
  /** `quiet` when it's an idea, not a problem: no amber dot, a plain button. */
  todo?: { text: string; act: string; onAct: () => void; quiet?: boolean } | null;
}

/** Memory's share in use as a bar under its figures, amber while Rig's memory-nearly-full finding is up. The figures say it in words. */
function MemoryBar({ share }: { share: number }) {
  const full = useAppSelector((c) => !!c.pc.issues?.some((i) => i.id === "mem-full"));
  return <div className={`mem-bar${full ? " is-look" : ""}`} aria-hidden="true"><span className="mem-bar-track"><i style={{ transform: `translateX(${Math.min(100, share * 100) - 100}%)` }} /></span></div>;
}

/** The readings of a part whose page has no drawing that says them: over its facts, each a figure with its name. */
function PartFigures({ id, part }: { id: string; part: Part }) {
  const { pc } = useApp();
  const unit = useTempUnit();
  // Storage says each drive's readings itself.
  if (id === "ssd") return null;
  const last = lastOnly(pc), label = last ? "At the last reading" : "Now";
  if (id === "ram") {
    const use = spec(part, "In use"), total = spec(part, "Total"), used = parseFloat(use ?? ""), all = parseFloat(total ?? "");
    if (!use || !(used >= 0) || !(all > 0)) return null;
    return <Figures label={label} figures={[{ name: "In use", value: use.replace(/\s*GB$/, ""), unit: "GB", of: `of ${total}` }, part.temp !== undefined && { name: "Temperature", value: formatTemp(part.temp, unit, { mark: "none" }), unit: unitMark(unit) }]}><MemoryBar share={used / all} /></Figures>;
  }
  return (
    <Figures label={label} figures={[
      part.temp !== undefined && { name: "Temperature", value: formatTemp(part.temp, unit, { mark: "none" }), unit: unitMark(unit), look: part.warn && !last },
      part.load !== undefined && { name: "Load", value: Math.round(part.load), unit: "%" },
      id !== "gpu" && !!part.clock && { name: "Clock", value: part.clock.replace(/\s*GHz$/, ""), unit: /GHz$/.test(part.clock) ? "GHz" : undefined },
      part.fan !== undefined && { name: id === "gpu" ? "Fans" : "Fan", value: part.fan ? part.fan.toLocaleString("en-US") : "Stopped", unit: part.fan ? "rpm" : undefined },
    ]} />
  );
}
const unitMark = (u: TempUnit) => (u === "f" ? "°F" : "°C");

/** "8° under its 88°C limit", in the viewer's unit (said as a guess when `guess`); the gap is a difference, so it's scaled but not offset. */
export function limitWords(temp: number | undefined, limit: number | undefined, unit: TempUnit = "c", guess?: boolean) {
  if (temp == null || !limit) return "running warm";
  const d = Math.round(limit - temp);
  const gap = formatTemp(Math.abs(limit - temp), unit, { delta: true, mark: "degree" });
  const lim = formatTemp(limit, unit);
  // A guessed limit is only where cards like it usually slow down, so it isn't called the card's own.
  const at = guess ? `the ${lim} where cards like it usually slow down` : `its ${lim} limit`;
  return d > 0 ? `${gap} under ${at}` : d < 0 ? `${gap} over ${at}` : `right at ${at}`;
}

/** A spec row's value by its name. */
const spec = (p: Part, k: string) => p.specs.find(([n]) => n === k)?.[1];

/** The tabs a part has: its specs first, then its sensors live, then what's its own. They sit in a row of their own under the head on every part, so they don't move from part to part. */
function tabsFor(id: string, part: Part, pc: ReturnType<typeof useApp>["pc"], ideas: number, main: boolean): [string, string][] {
  // Graphics built into the processor, with no card: its sensors come with those of a second chip.
  if (!pc.parts?.[id]) return [["specs", "Specs"], ...(id === "gpu" && pc.otherReadings?.length ? [["sensors", "Sensors"] as [string, string]] : [])];
  const up: [string, string][] = ideas ? [["upgrade", "Upgrade"]] : [];
  const tower = pc.kind === "tower";
  const specs: [string, string] = ["specs", "Specs"], manual: [string, string] = ["manual", "Manual"];
  const sensors: [string, string][] = pc.readings?.some((r) => r.part === id) || (rangePart(id) && part.temp !== undefined && part.limit) ? [["sensors", "Sensors"]] : [];
  const drivers: [string, string][] = part.driver ? [["drivers", part.driver.installed.startsWith("BIOS") ? "BIOS" : "Driver"]] : [];
  const card = pc.board ? !!pc.board.gpu : true;
  // The PC's other graphics chip, picked over the name: what Rig knows of that one alone.
  if (!main) return [specs, ...(pc.otherReadings?.length ? [["sensors", "Sensors"] as [string, string]] : []), ...(id === "gpu" ? [["drivers", "Driver"] as [string, string]] : [])];
  if (id === "gpu") return [specs, ...sensors, ...(tower && card ? [["ports", "Ports"] as [string, string]] : []), ["drivers", "Driver"], manual, ...up];
  if (id === "cpu") return [specs, ...sensors, ...drivers, manual, ...up];
  if (id === "motherboard" && pc.board) return [specs, ["slots", "Slots"], ["cables", "Cables"], ["bios", "BIOS"], ...sensors, manual];
  if (id === "ssd" && pc.drives?.length) return [["drives", "Drives"], ...sensors, manual, ...up];
  if (id === "ram") return [specs, ...sensors, ["test", "Test"], manual, ...up];
  if (id === "fans" || id === "psu") return [specs, ...sensors, ["view", "3D view"], manual, ...up];
  if (id === "case") return [["overview", "Overview"], ...sensors, manual, ...up];
  return [specs, ...sensors, ...drivers, manual, ...up];
}

/** With Tuning after Sensors, on a part Rig has advice for or whose setting the person changed. */
function withTuning(tabs: [string, string][], id: string, pc: ReturnType<typeof useApp>["pc"], main: boolean, runs: Runs): [string, string][] {
  const part = sheetPages[id]?.sheet;
  if (!main || !part || !(tunedParts(pc).has(part) || runs.runs.some((r) => r.advice.part === part))) return tabs;
  const at = tabs.findIndex(([t]) => t === "sensors") + 1 || 1;
  return [...tabs.slice(0, at), ["tuning", "Tuning"], ...tabs.slice(at)];
}

/** A tab a link asked for by an older name: Heat is under Sensors now, Overview and Battery life are Specs, and the board's driver is its BIOS. */
function pickTab(want: string, id: string, tabs: [string, string][]) {
  const alias = want === "drivers" || want === "driver" ? (id === "motherboard" ? "bios" : "drivers") : want === "heat" ? "sensors" : want === "overview" || want === "life" ? "specs" : want === "specs" ? "overview" : want;
  return tabs.some(([t]) => t === want) ? want : tabs.some(([t]) => t === alias) ? alias : tabs[0][0];
}

/** Tabs whose body starts with no heading: the panel gets one only a screen reader hears. */
const UNTITLED = new Set(["sensors", "tuning", "specs", "view", "test", "bios", "drivers", "upgrade"]);
/** The tab that shows a part alone in 3D. The case is its first, beside its table. */
const SOLO: Record<string, string> = { fans: "view", psu: "view", case: "overview" };

/** A part's own page. */
export function PartPage({ id, ups }: { id: string; ups: PCUpgrades }) {
  const { ui, pc, set } = useApp();
  // One of the PC's parts, or a page of its own for what isn't in the 3D PC: a screen, the network, Windows.
  const part = pc.parts?.[id] ?? morePages(pc)[id];
  const ideas = ups.list?.filter((u) => partOf(u, pc) === id) ?? [];
  const sheet = useUnits(id);
  // The part as the rest of Rig has it is its main unit; another one picked over the name has its own facts alone.
  const main = !sheet.def?.turns || !sheet.unit || sheet.unit === sheet.units[0];
  const tabs = withTuning(tabsFor(id, part, pc, ideas.length, main), id, pc, main, useRuns());
  // Moving to another part (a link, the address) starts it on its own first tab, unless the same move asked for a tab.
  const seen = useRef({ id, tab: ui.tab });
  const carried = seen.current.id !== id && seen.current.tab === ui.tab && keptTab(id) !== ui.tab;
  useEffect(() => {
    const moved = seen.current.id !== id;
    seen.current = { id, tab: moved && carried ? "" : ui.tab };
    if (moved && carried && ui.tab) set({ tab: "" });
  });
  const tab = pickTab(carried ? "" : ui.tab, id, tabs);
  // Back to this part opens it here.
  useEffect(() => keepTab(id, tab));
  const tabRow = useRef<HTMLDivElement>(null);
  const pickTabBy = (t: string) => {
    set({ tab: t });
    // On a phone the tabs sit well down the page: a new tab brings them up under the bar, so its start is in view.
    const el = tabRow.current;
    if (el && typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  };
  const tabList = tabs.length > 1 && (
    <div ref={tabRow} className="tabs part-tabs" role="tablist" aria-label={`${part.name} details`} onKeyDown={arrowKeys("tab")}>
      {tabs.map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => pickTabBy(t)}>{l}</button>)}
    </div>
  );
  // Before the helper's first answers a part has its sensors and no facts: Simple shows those, and the facts join under them.
  const simpleUnit = useMemo((): UnitFacts | undefined => sheet.unit ?? (sheet.def && pc.unitsReading ? { part: sheet.def.sheet, id: "", name: part.name, main: true, facts: {} } : undefined), [sheet.unit, sheet.def, pc.unitsReading, part.name]);
  // Simple and Full, where a part has both and Rig knows enough of it. A fact that was searched for is on Full alone, so
  // finding one shows Full here without changing what the person picked.
  const [fullFor, setFullFor] = useState<string | null>(null), view = useView();
  const both = HAS_VIEWS.has(id) && tab === tabs[0][0] && (id === "ssd" ? !!pc.drives?.length : !!simpleUnit), simple = both && view === "simple" && fullFor !== id;
  useAsked(simple ? [`fact-${id}`, `sheet-${id}`] : [], () => setFullFor(id));
  useEffect(() => setFullFor((was) => (was === id ? was : null)), [id]);
  const pickView = (v: View) => { setFullFor(null); setView(v); };
  const body = useTabFade(tab);
  const big = (id === "gpu" && tab === "ports") || (id === "motherboard" && (tab === "slots" || tab === "cables")) || SOLO[id] === tab;
  return (
    <div className={`page pc-page is-part part-page${big ? " has-stage" : ""}`} data-part={id}>
      <PartHead part={part} id={id} sheet={sheet} main={main} tuning={tab === "tuning"} views={both && <ViewSwitch at={simple ? "simple" : "full"} onPick={pickView} />} saysHere={(i) => !simple && i.go === "pc" && i.part === id && pickTab(i.tab ?? "", id, tabs) === tab} />
      <ToolRow tabs={tabList}>
        <div ref={body} className="part-body" role="tabpanel" aria-label={tabs.find(([t]) => t === tab)?.[1]}>
          {/* A tab whose body has no heading of its own gets one for moving by headings, named as its tab is. */}
          {UNTITLED.has(tab) && <h2 className="sr-only">{tabs.find(([t]) => t === tab)?.[1]}</h2>}
          <TabBody id={id} simple={simple ? simpleUnit ?? true : false} part={part} sheet={sheet} main={main} tab={tab} ideas={ideas} ups={ups} onTab={pickTabBy} />
        </div>
      </ToolRow>
    </div>
  );
}

/**
 * A new tab's body fades in quickly, so the swap reads as one change rather than a cut. A 3D view that stays from one
 * tab to the next (the board's Slots and Cables) stays still; only what changed beside it fades.
 */
function useTabFade(tab: string) {
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef({ tab, stage: null as Element | null });
  useEffect(() => {
    const el = ref.current;
    const stage = el?.querySelector(".part-stage") ?? null;
    const before = was.current;
    was.current = { tab, stage };
    if (!el || before.tab === tab || reducedMotion() || typeof el.animate !== "function") return;
    const kept = stage !== null && stage === before.stage;
    const changed = kept ? el.querySelectorAll(":scope > :not(.part-split), :scope > .part-split > :not(.part-stage)") : el.children;
    for (const c of changed) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
  });
  return ref;
}

/** The head: back to every part, what it is, its name, and how it is in one line. */
function PartHead({ part, id, sheet, main, tuning, saysHere, views }: { /** Its switch between Simple and Full, where it has both. */ views: ReactNode; part: Part; id: string; sheet: Sheets; main: boolean; /** Its Tuning tab is open. */ tuning: boolean; saysHere: (i: Issue) => boolean }) {
  // Picking a part moves the keyboard to its name, so what comes next is the part's own page.
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (document.activeElement === document.body || document.activeElement?.closest(".pc-side, .stage-card, .part-list")) h.current?.focus({ preventScroll: true }); }, [part.name]);
  return (
    <div className="page-head part-head">
      <div className="part-head-text">
        <button type="button" className="f-link part-back" onClick={() => getStage().scene.select(null)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          All parts
        </button>
        {/* Storage covers every drive, so it's titled for all of them; each drive's name is on its own card. */}
        {id !== "ssd" && part.type !== part.name && (
          <div className="ps-kind">
            <p className="part-kind">{part.type}</p>
            {sheet.def?.turns && sheet.unit && <UnitSwitch units={sheet.units} at={sheet.unit.id} onPick={sheet.pick} label={`Which ${part.type.toLowerCase()}`} />}
          </div>
        )}
        <h1 ref={h} tabIndex={-1}>{id === "ssd" ? "Storage" : main ? part.name : sheet.unit!.name}</h1>
        {tuning && sheet.def ? <TuningStatus key={`${id} tuning`} id={id} part={part} sheet={sheet} main={main} saysHere={saysHere} of={sheet.def.sheet} />
          : <PartStatus key={`${id} ${sheet.unit?.id}`} id={id} part={part} sheet={sheet} main={main} saysHere={saysHere} />}
      </div>
      {views}
    </div>
  );
}

const noLine = (): HeadLine => ({});

/** The same line on the Tuning tab: how many settings are worth a try, in place of how the part is. */
const TuningStatus = ({ of, ...rest }: Parameters<typeof PartStatus>[0] & { of: SheetPart }) => <PartStatus {...rest} instead={useToTry(of)} />;

/**
 * The one line under the part's name: how it is now, then Home's finding for it with its button, unless the open tab is
 * where that finding points and says it in full.
 */
function PartStatus({ id, part, sheet, main, saysHere, instead }: { id: string; part: Part; sheet: Sheets; main: boolean; saysHere: (i: Issue) => boolean; /** Said in place of how it is now. */ instead?: string | null }) {
  const { pc, ask } = useApp();
  const { issues } = useHomeIssues();
  const openIssue = useOpenIssue();
  const temp = useTemp(), unit = useTempUnit(), inUnit = useTempText();
  const read = useTempRange(rangePart(id), part.temp, part.limit, part.limitGuess);
  // A part's page is one kind of part for as long as this is drawn (its key), so which hook it is never changes.
  const own = (sheet.def?.useHeadLine ?? noLine)({ part, unit: sheet.unit, main });
  if (!main) return <StateLine {...own} />;
  const issue = issues.find((i) => i.part === id && i.severity !== "ok" && !saysHere(i));
  const near = part.temp !== undefined ? `${temp(part.temp)}, ${limitWords(part.temp, part.limit, unit, part.limitGuess)}` : "";
  const todo: HeadLine["todo"] = issue ? { text: inUnit(issue.title), act: issueAction(issue), onAct: () => openIssue(issue), quiet: issue.severity !== "warn" && issue.severity !== "bad" }
    : part.warn && near && !lastOnly(pc) ? { text: near, act: "Ask what to do", onAct: () => ask(`My ${part.type.toLowerCase()} is at ${near}. What should I do?`, { fresh: true, about: [askAbout.part(id, part, true)] }) }
    : own.todo;
  // While no readings come in, the line says when they're from.
  const paused = part.temp !== undefined || part.load !== undefined || part.fan !== undefined ? pausedLabel(pc) ?? (pc.online ? null : seenLabel(pc)) : null;
  const room = read?.room && !own.say ? roomText(read.room, unit, part.limitGuess) : null;
  const say = paused ?? own.say ?? (todo ? null : statusLine(id, part, pc, room, part.temp !== undefined ? temp(part.temp) : undefined));
  if (instead) return <StateLine say={instead} todo={todo} />;
  return <StateLine say={say} look={!paused && (own.say ? own.look : !!room && read!.room.degrees < 0)} todo={todo} />;
}

/** "Resting", and beside it "Resizable BAR is off" with its button. */
export function StateLine({ say, look, todo }: HeadLine) {
  if (!say && !todo) return null;
  return (
    <div className="part-status" role="status">
      {say && <p className={look ? "is-look" : undefined}>{say}</p>}
      {todo && <div className={`part-todo${todo.quiet ? "" : " is-look"}`}><p>{todo.text}</p><button type="button" className={`btn sm${todo.quiet ? "" : " primary"}`} onClick={todo.onAct}>{todo.act}</button></div>}
    </div>
  );
}

function statusLine(id: string, part: Part, pc: ReturnType<typeof useApp>["pc"], room: string | null, temp?: string): string | null {
  if (room) return cap(room);
  if (part.asleep) return "Asleep";
  if (id === "motherboard" || id === "board") {
    const bios = spec(part, "BIOS");
    return [bios ? `BIOS ${bios}` : null, temp].filter(Boolean).join(", ") || null;
  }
  if (id === "ram") {
    const slots = spec(part, "Slots used");
    return slots ? `${slots} slots filled` : null;
  }
  if (id === "ssd" && pc.drives?.length) return drivesLine(pc.drives);
  if (id === "case") return null;
  return part.sub ?? null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Sheets = ReturnType<typeof useUnits>;

/** The Specs tab: the part's sheet once the helper's answers are here, and what older Rigs send until then. */
function SheetTab({ id, part, sheet, main }: { id: string; part: Part; sheet: Sheets; main: boolean }) {
  const { pc } = useApp();
  const here = useHere();
  const coming = useMemo((): UnitFacts | null => (sheet.def ? { part: sheet.def.sheet, id: "", name: part.name, main: true, facts: {} } : null), [sheet.def, part.name]);
  const unit = sheet.unit ?? (pc.unitsReading || sheet.def?.whole ? coming : null);
  if (sheet.def && unit) {
    const { Page, turns, sheet: table } = sheet.def;
    return <>{!sheet.def.live && <PartFigures id={id} part={part} />}<Page id={id} part={part} sheet={table} unit={unit} units={turns || !sheet.units.length ? [unit] : sheet.units} main={main} /></>;
  }
  return (
    <>
      <PartFigures id={id} part={part} />
      {id === "ssd" && !pc.drives?.length && <Space />}
      {sheet.def && !pc.units && !here && <p className="ps-card ps-strip-note">Update Rig on {pc.name} to see everything about this part.</p>}
      <Specs part={part} id={id} />
    </>
  );
}

/** The Sensors tab: how warm it runs, then every sensor of the part, live. */
function SensorsTab({ id, part, sheet, main }: { id: string; part: Part; sheet: Sheets; main: boolean }) {
  const rows = useSensorRows(id, part, main ? undefined : sheet.unit);
  // A reading near its limit is amber here too, while the part's page says so.
  const hot = useMemo(() => new Set(part.warn && main ? rows.flatMap((r) => (r.reading?.type === "temperature" && Math.round(r.reading.value ?? 0) === part.temp ? [r.reading.id] : [])) : []), [rows, part.warn, part.temp, main]);
  const recording = useMemo(() => sheet.def?.recording?.(rows, sheet.unit), [sheet.def, sheet.unit, rows]);
  return (
    <>
      {recording && <Recorder of={recording} />}
      {main && part.temp !== undefined && part.limit && rangePart(id) && <TempRange part={{ ...part, temp: part.temp, limit: part.limit }} id={rangePart(id)!} />}
      <SensorTable id={id} rows={rows} hot={hot} />
    </>
  );
}

/** The graphics card's driver: every version Windows keeps, and the way back to one. */
function DriverTab({ id, part, sheet, main }: { id: string; part: Part; sheet: Sheets; main: boolean }) {
  const { pc } = useApp();
  const name = main ? part.detected?.name ?? part.name : sheet.unit!.name;
  const chip = pc.graphics?.find((g) => g.name === name);
  return (
    <div className="card part-specs">
      {main ? <GpuDriver name={name} driver={part.driver} maker={chipMakerOf(part)} ask={part.driver && <AskDriver id={id} part={part} />} />
        : <GpuDriver name={name} driver={chip && chipDriverLine(chip)} maker={chip?.maker} />}
    </div>
  );
}

/** What the picked tab holds. */
function TabBody({ id, simple, part, sheet, main, tab, ideas, ups, onTab }: { id: string; /** Simple is picked, with the unit it's about. */ simple: UnitFacts | boolean; part: Part; sheet: Sheets; main: boolean; tab: string; ideas: NonNullable<PCUpgrades["list"]>; ups: PCUpgrades; onTab: (t: string) => void }) {
  const { set } = useApp();
  switch (tab) {
    case "ports": return <Split stage="gpu" label="Outputs and power"><GpuPorts /></Split>;
    case "slots": return <Split stage="board" label="Slots and headers"><BoardUsage /></Split>;
    case "cables": return <Split stage="board" label="Power cables"><BoardCables /></Split>;
    case "sensors": return <SensorsTab id={id} part={part} sheet={sheet} main={main} />;
    case "tuning": return <Suspense fallback={null}><TuningTab part={sheet.def!.sheet} unit={sheet.unit} /></Suspense>;
    case "test": return <MemoryTest />;
    case "manual": return <>{id === "ram" && !part.soldered && <ManualFacts part="memory" />}<PartManual id={id} about={part.name} /></>;
    case "drives": return <Storage part={part} simple={!!simple} facts={<ManualFacts part="storage" />} />;
    case "bios": case "drivers": {
      if (id === "gpu") return <DriverTab id={id} part={part} sheet={sheet} main={main} />;
      const under = tab === "bios" && <><Specs part={part} id={id} skip={["BIOS"]} /><ManualFacts part="board" /></>;
      if (tab === "bios" && id === "motherboard") return <><BiosSettings id={id} part={part} /><AfterBios><BiosSpot />{under}</AfterBios></>;
      return <><Driver id={id} part={part} />{under}</>;
    }
    case "upgrade": return <PartUpgrade ideas={ideas} ups={ups} shop={shopCatOf[id] && <a className="btn sm" href="#upgrades" onClick={() => set({ shopCat: shopCatOf[id] })}>See parts that fit</a>} />;
    case "view": return <Split stage="part" label={null} />;
    // Until the model is known the card opens on "Rig can't see your case": a label over it would say it twice.
    case "overview": return <><PartFigures id={id} part={part} /><Split stage="part" label={modelUnset(part) ? null : "Case"}><CaseModel part={part} onTab={onTab} /></Split></>;
    default: return typeof simple === "object" ? <SimplePage id={id} part={part} sheet={sheet.def!.sheet} unit={simple} units={sheet.def!.turns || !sheet.units.length ? [simple] : sheet.units} main={main} /> : <SheetTab id={id} part={part} sheet={sheet} main={main} />;
  }
}

/** The big 3D view beside a tab's list, kept in view while a long list scrolls past it. */
function Split({ stage, label, children }: { stage: "board" | "gpu" | "part"; label: string | null; /** The list beside it. Without one the view has the whole width. */ children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useWheelScrollsPage(ref);
  // The board and the graphics card are drawn on their own; any other part is the PC's own scene with only it shown.
  const store = stage === "board" ? boardStage : stage === "gpu" ? gpuStage : { pick: () => {}, reset: () => getStage().scene.resetView() };
  // A click (not a drag) on the board or card picks what's under the pointer, and its row in the list comes into view.
  const down = useRef<{ x: number; y: number } | null>(null);
  const [intro] = useState(() => !reducedMotion());
  // The shared scene was last framed for wherever it stood before (a small picture, Home): frame it again for this view.
  useEffect(() => {
    if (stage !== "part") return;
    const f = requestAnimationFrame(() => getStage().scene.resetView());
    return () => cancelAnimationFrame(f);
  }, [stage]);
  // On a wide window the view is as tall as the room under the tabs, so the page fits the window; it then stays in
  // view, as tall, while a longer list beside it scrolls.
  useLayoutEffect(() => {
    const el = ref.current;
    const split = el?.parentElement;
    if (!el || !split || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      if (!isBeside(split)) { el.style.removeProperty("height"); return; }
      // From the split, which scrolls away with the page: the view itself sticks, so its own top would be the scroll's.
      const top = split.getBoundingClientRect().top + window.scrollY;
      el.style.height = `${Math.round(Math.min(760, Math.max(420, (window.innerHeight - top) / pageZoom() - 28)))}px`;
    };
    fit();
    // The page changes width without the window doing so (Ask opens beside it, the sidebar folds).
    const ro = new ResizeObserver(fit);
    ro.observe(split);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
  return (
    <div className={`part-split${children ? "" : " is-alone"}`}>
      <section ref={ref} className="stage-card part-stage" data-stage={stage} aria-label="3D view"
        onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          if (d && e.button === 0 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) store.pick();
        }}>
        {stage === "board" ? <BoardView intro={intro} /> : stage === "gpu" ? <GpuView intro={intro} /> : <StageSlot id="part-stage" />}
        <StageTools el={ref} onReset={() => store.reset()} />
      </section>
      {children && (
        <section className="card part-side" aria-labelledby={label ? "part-side-h" : undefined}>
          {label && <h2 id="part-side-h" className="part-side-h">{label}</h2>}
          {children}
        </section>
      )}
    </div>
  );
}

/** A line of a part's table: its name, what it is at the right, and anything to show under it. */
interface TableRow { key: string; name: string; value?: ReactNode; under?: ReactNode }

/** A part's table beside its 3D view, ruled as the graphics card's ports are: a name to a line, what it is at the right. */
function PartTable({ label, rows }: { label: string; rows: TableRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="bu-groups" aria-label={label}>
      {rows.map((r) => <Fold key={r.key} id={`pt-${r.key.replace(/\W+/g, "-").toLowerCase()}`} title={r.name} count={r.value != null ? <span className="num bu-count">{r.value}</span> : undefined} cells={r.under} />)}
    </ul>
  );
}

/** A part's specs as table rows. */
function specRows(part: Part, id: string, inUnit: (v: string) => string, skip: string[] = []): TableRow[] {
  return part.specs.filter(([k]) => !skip.includes(k) && !(id === "ssd" && k === "Other drives")).map(([k, v]) => ({ key: k, name: k, value: inUnit(v) }));
}

/** A part's specs as an older Rig sends them, in a two-column list. The graphics card adds which model it is. */
function Specs({ part, id, skip = [] }: { part: Part; id: string; skip?: string[] }) {
  const inUnit = useTempText();
  const card = useCard();
  const rows = part.specs.filter(([k]) => !skip.includes(k) && !(id === "ssd" && k === "Other drives"));
  const gpu = id === "gpu" && !!card;
  if (!rows.length && !gpu && !part.soldered) return null;
  return (
    <div className="card part-specs">
      {rows.length > 0 && <dl className="spec-grid">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{inUnit(v)}</dd></div>)}</dl>}
      {id === "gpu" && card && <CardModel model={card.shape.model} source={card.shape.source} likely={card.shape.likely} />}
      {part.soldered && <p className="part-note faint">Soldered to the board, so it can't be upgraded.</p>}
    </div>
  );
}

/** Asks whether there's a newer driver, or how to get the maker's first one. */
function AskDriver({ id, part }: { id: string; part: Part }) {
  const { ask } = useApp();
  const asked = askAboutDriver(part.driver!, part.name, chipMakerOf(part));
  return <button className="btn ghost sm" type="button" onClick={() => ask(asked.question, { fresh: true, about: [askAbout.part(id, part)] })}>{asked.label}</button>;
}

/** The BIOS a laptop or an older board's part runs, or a part's driver, and a way to ask whether there's a newer one. */
function Driver({ id, part }: { id: string; part: Part }) {
  const { ask } = useApp();
  const d = part.driver;
  if (!d) return null;
  const bios = d.installed.startsWith("BIOS");
  const released = datedOn(d.note);
  return (
    <section className="part-driver" aria-label={bios ? "BIOS" : "Driver"}>
      <dl className="spec-grid">
        <div><dt>{bios ? "BIOS version" : "Driver"}</dt><dd>{d.installed.replace(/^BIOS /, "")}</dd></div>
        {d.latest && <div><dt>Latest</dt><dd>{d.latest}</dd></div>}
        {released && <div><dt>Released</dt><dd>{released}</dd></div>}
      </dl>
      <div className="detail-actions">
        {bios ? <button className="btn primary sm" type="button" onClick={() => ask(`Is there a newer ${part.type.toLowerCase()} BIOS for my ${part.name}? I have ${d.installed}.`, { fresh: true, about: [askAbout.part(id, part)] })}>Ask if there's a newer one</button>
          : <AskDriver id={id} part={part} />}
      </div>
      <p className="faint detail-note">Rig never installs {bios ? "BIOS updates" : "drivers"} by itself.</p>
    </section>
  );
}

/** What the board's manual says about this part, each line with its page. */
function ManualFacts({ part }: { part: Parameters<typeof manualLines>[0] }) {
  const facts = useManualFacts();
  return facts ? <FromManual lines={manualLines(part, facts)} manualId={facts.manualId} /> : null;
}

/**
 * The case: Windows can't see it, so until the person names the model, the page is the way to name it. Once named, its
 * rows, beside a big picture of it, since it is the thing.
 */
function CaseModel({ part, onTab }: { part: Part; onTab: (t: string) => void }) {
  const unset = modelUnset(part);
  // The model the person named, here or in Your parts: one name, kept with the PC's edits, the same everywhere.
  const named = unset && part.detected ? part.name : undefined;
  const inUnit = useTempText();
  if (!unset) return <div className="bu part-model"><PartTable label="Specs" rows={specRows(part, "case", inUnit)} /></div>;
  if (named) {
    return (
      <div className="part-model">
        <section className="part-named" aria-labelledby="part-named-h">
          <span className="label">Model</span>
          <h2 id="part-named-h">{named}</h2>
          <p className="faint">You added it. <RenamePart /></p>
        </section>
      </div>
    );
  }
  return (
    <section className="part-empty" aria-labelledby="part-empty-h">
      <h2 id="part-empty-h">Rig can't see your case</h2>
      <p className="muted">Windows doesn't report it. Tell Rig the model and it finds the manual.</p>
      <div className="part-empty-acts">
        <button type="button" className="btn primary" onClick={() => addModel("case", () => onTab("manual"))}>Add its model…</button>
      </div>
    </section>
  );
}

/** How full the drives are, from an older helper that sends no map of each drive. */
function Space() {
  const { pc } = useApp();
  const st = pc.storage;
  const t = useTip();
  if (!st) return <Loading>Reading drives…</Loading>;
  return (
    <div className="space">
      <div className="space-head"><span className="label">Space</span><span className="faint">{spaceText(st.totalGb)}</span></div>
      <div className="space-bar" aria-hidden="true">
        {st.slices.map((x) => (
          <i key={x.label} className={x.label === "Free" ? "free" : undefined} style={{ flexGrow: x.gb }}
            {...t.on({ title: x.label, rows: [{ name: "Size", value: spaceText(x.gb) }, { name: "Share", value: `${Math.round((x.gb / st.totalGb) * 100)}%` }] })} />
        ))}
      </div>
      {t.node}
      <table className="kv"><tbody>{st.slices.map((x) => <tr key={x.label}><th>{x.label}</th><td className="num">{spaceText(x.gb)}</td></tr>)}</tbody></table>
    </div>
  );
}
