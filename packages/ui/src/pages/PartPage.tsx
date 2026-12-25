// One part's page on My PC, built the same way for every part: a head with what it is and its one verdict, a lede
// sentence that carries its readings with a quiet list of facts beside it, then the tabs and what the picked tab holds.
// Most parts open on Specs: every fact Rig has of the part, in cards (pages/sheets.ts says which page draws it). The 3D
// view stays where it says more than a small picture does: the board's slots and cables, the graphics card's ports.
// Storage has a page of its own (drives/Storage.tsx).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { builtIn, cleanGain, askAboutDriver, chipDriverLine, chipMakerOf, datedOn, formatTemp, limitName, manualLines, type Issue, type Part, type TempUnit, type UnitFacts, rebarAdvice, spaceText, pausedLabel, runsHot, seenLabel } from "@rig/core";
import { StageSlot, StageTools, getStage, isBeside, useWheelScrollsPage } from "../components/Stage";
import { arrowKeys } from "../components/modal";
import { useTip } from "../components/Tip";
import { pageZoom, reducedMotion } from "../appearance";
import { PartManual } from "../manuals/PartManual";
import { FromManual, useManualFacts } from "../manuals/manualFacts";
import { useApp, useAppSelector, useTemp, useTempText, useTempUnit } from "../state";
import { lastOnly } from "../heatWords";
import { CLEAN_EVERY, daysSince, issueAction, partOfShopCat, shopCatOf } from "./shared";
import { PartUpgrade, partOf, type PCUpgrades } from "./upgrades/PCUpgrades";
import { PsuWatts } from "./upgrades/Shop";
import { PartsEditor } from "./PartsEditor";
import { useHomeIssues, useOpenIssue } from "./overview/widgets";
import { TempRange, rangePart, roomText, useTempRange, whenText } from "./TempRange";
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
import { oneSettingAway } from "./gpu/RebarSheet";
import { openDetail } from "../components/DetailSheet";
import { drivesLine } from "./drives/StorageMap";
import { Storage } from "./drives/Storage";
import { FansNow } from "./fans/FansNow";
import { CoolerAsk } from "./fans/CoolerAsk";
import { BatteryHealth, BatteryLife, ChargeBar, batteryLede, capacityOf } from "./battery/Battery";
import { Lede, LedeBlock, N } from "../components/Lede";
import { HeatLine, type HeatBand } from "../components/HeatLine";
import { askAbout } from "../askAbout";
import { GpuDriver } from "./devices/Drivers";
import { useHistory } from "../reads";
import { keepTab, keptTab } from "../nav";
import { Loading } from "../components/Loading";
import { SensorTable, UnitSwitch } from "../components/sheet";
import { useSensorRows } from "./sensorRows";
import { useHere } from "./logs/Recorder";
import { hasSheet, morePages, useUnits } from "./sheets";

/**
 * What a part's page leads with: one sentence carrying its readings. Every part says them in the sentence, with no
 * block of facts beside it; what doesn't fit is in the part's table.
 */
export interface PartLedeData { say: ReactNode | null }

/** The lede under a part's head: the sentence, and the heat line under it. */
function PartLede({ id, part }: { id: string; part: Part }) {
  const { say } = usePartLede(id, part);
  const battery = useAppSelector((c) => c.pc.battery);
  if (!say) return null;
  return (
    <LedeBlock className="part-lede">
      <div className="lede-main">
        <Lede>{say}</Lede>
        <PartHeatLine id={id} part={part} />
        {id === "ram" && <MemoryBar part={part} />}
        {id === "battery" && battery && <ChargeBar battery={battery} part={part} />}
      </div>
    </LedeBlock>
  );
}

/**
 * Under the sentence, the part's temperature on one thin line from cool to past its limit: where it usually sits at
 * rest and when busy, the week's hottest as a tick, and the reading now riding along it. Its cool end, its limit and
 * each mark are named under it, so the line reads without the Sensors tab's key.
 */
function PartHeatLine({ id, part }: { id: string; part: Part }) {
  const unit = useTempUnit();
  const read = useTempRange(rangePart(id), part.temp, part.limit, part.limitGuess);
  const width = useWidth<HTMLDivElement>();
  const last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  if (part.temp === undefined || !part.limit) return null;
  const range = read?.range ?? null, peak = range?.peak;
  // From a little under the coolest thing on it to a little past the limit, as the Heat tab's ribbon runs.
  const coolest = Math.min(35, range?.resting?.low ?? 99, part.temp);
  const lo = Math.floor((coolest - 5) / 10) * 10 - 5;
  const hi = Math.max(part.limit + 8, Math.ceil(Math.max(part.temp, peak?.temp ?? 0)) + 3);
  const bands: HeatBand[] = [];
  if (range?.resting) bands.push({ from: range.resting.low, to: range.resting.high, quiet: true });
  if (range?.busy) bands.push({ from: range.busy.low, to: range.busy.high });
  const t = (c: number) => formatTemp(c, unit);
  const pct = (c: number) => ((Math.min(hi, Math.max(lo, c)) - lo) / (hi - lo)) * 100;
  const at = pct(part.limit);
  // The marks' names, each centred under its mark, the first ones first where two would touch.
  const marks = markNames(width.px, [
    { at: 0, text: t(lo), align: "start" },
    { at, text: part.limitGuess ? `about ${t(part.limit)}` : `${t(part.limit)} limit`, align: "end" },
    ...(peak ? [{ at: pct(peak.temp), text: "week's hottest" }] : []),
    ...(range?.busy ? [{ at: (pct(range.busy.low) + pct(range.busy.high)) / 2, text: range.gaming ? "in games" : "when busy" }] : []),
    ...(range?.resting ? [{ at: (pct(range.resting.low) + pct(range.resting.high)) / 2, text: "at rest" }] : []),
  ]);
  return (
    <div ref={width.ref} className="part-hl">
      <HeatLine
        now={part.temp} nowName={last ? "At the last reading" : "Now"} limit={part.limit} limitName={limitName(id, part.limitGuess)} guess={part.limitGuess} lo={lo} hi={hi} bands={bands} ticks={peak ? [peak.temp] : []} look={part.warn}
        text={`${t(part.temp)} ${last ? "at the last reading" : "now"}, on a line up to ${part.limitGuess ? `about ${t(part.limit)}, where cards like it usually slow down` : `its ${t(part.limit)} limit`}.${range?.busy ? ` It usually sits at ${t(range.busy.low)} to ${t(range.busy.high)} when busy.` : ""}${peak ? ` Its hottest this week was ${t(peak.temp)}.` : ""}`}
      />
      <div className="part-hl-ends" aria-hidden="true">
        {marks.map((m) => (
          <span key={m.text} className={m.align === "end" ? "part-hl-limit" : m.align === "start" ? undefined : "part-hl-mark"}
            style={m.align === "end" ? { right: `${100 - m.at}%` } : m.align === "start" ? undefined : { left: `${m.at}%` }}>{m.text}</span>
        ))}
      </div>
    </div>
  );
}

interface MarkName { at: number; text: string; align?: "start" | "end" }

/**
 * Which marks' names fit under a line `px` wide: each, in order, unless it would come within 8 px of one already placed
 * or run off either end. Widths are reckoned from the 12 px type, close enough to keep names apart.
 */
function markNames(px: number, marks: MarkName[]) {
  const box = (m: MarkName) => {
    const w = m.text.length * 6.4, x = (m.at / 100) * px;
    return m.align === "start" ? [x, x + w] : m.align === "end" ? [x - w, x] : [x - w / 2, x + w / 2];
  };
  const placed: [MarkName, number[]][] = [];
  for (const m of marks) {
    const [a, b] = box(m);
    if (m.align === undefined && (a < 0 || b > px)) continue;
    if (placed.some(([, [c, d]]) => a < d + 8 && b > c - 8)) continue;
    placed.push([m, [a, b]]);
  }
  return placed.map(([m]) => m);
}

/** An element's width, kept as it changes. Before it's measured, a line's usual width. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [px, setPx] = useState(560);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (el.clientWidth) setPx(el.clientWidth); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, px };
}

/**
 * Under the memory sentence, what's in use as a bar along all of it, "10.3 / 32 GB" beside it, amber while Rig's
 * memory-nearly-full finding is up. The sentence says the same numbers, so a screen reader hears them there, once.
 */
function MemoryBar({ part }: { part: Part }) {
  const full = useAppSelector((c) => !!c.pc.issues?.some((i) => i.id === "mem-full"));
  const use = spec(part, "In use"), total = spec(part, "Total");
  const used = parseFloat(use ?? ""), all = parseFloat(total ?? "");
  if (!use || !total || !(used >= 0) || !(all > 0)) return null;
  return (
    <div className={`mem-bar${full ? " is-look" : ""}`} aria-hidden="true">
      <span className="mem-bar-track"><i style={{ transform: `translateX(${Math.min(100, (used / all) * 100) - 100}%)` }} /></span>
      <span className="mem-bar-said"><b>{use.replace(/\s*GB$/, "")}</b> / {total}</span>
    </div>
  );
}

/** What a load figure means, in a few words. */
const loadWords = (load: number) => (load < 15 ? "Mostly resting" : load < 50 ? "Light work" : load < 85 ? "Busy" : "Working flat out");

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

/** The tabs a part has: its specs first (a laptop owner opens the battery for how long it lasts), then its sensors live, then what's its own. They sit in a row of their own under the head on every part, so they don't move from part to part. */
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
  if (id === "battery" && pc.battery) return [["life", "Battery life"], specs, ...sensors, manual, ...up];
  if (id === "ram") return [specs, ...sensors, ["test", "Test"], manual, ...up];
  if (id === "fans" || id === "psu" || id === "case") return [["overview", "Overview"], ...(hasSheet(pc, id) ? [specs] : []), ...sensors, manual, ...up];
  return [specs, ...sensors, ...drivers, manual, ...up];
}

/** A tab a link asked for by an older name: Heat is under Sensors now, Overview is Specs, and the board's driver is its BIOS. */
function pickTab(want: string, id: string, tabs: [string, string][]) {
  const alias = want === "drivers" || want === "driver" ? (id === "motherboard" ? "bios" : "drivers") : want === "heat" ? "sensors" : want === "overview" ? "specs" : want === "specs" ? "overview" : want;
  return tabs.some(([t]) => t === want) ? want : tabs.some(([t]) => t === alias) ? alias : tabs[0][0];
}

/** Parts the head shows a small picture of, on the tabs without the big view of it. Their head keeps the picture's
 *  height on every tab, so the tabs under it don't move as you switch. */
const THUMB = new Set(["cpu", "gpu", "motherboard", "board", "ram", "ssd"]);
/** Tabs whose body starts with no heading: the panel gets one only a screen reader hears. */
const UNTITLED = new Set(["sensors", "specs", "test", "bios", "drivers", "upgrade"]);
/** Parts whose first tab is the part alone in 3D beside its table, and that tab. */
const SOLO: Record<string, string> = { fans: "overview", psu: "overview", case: "overview" };

/** A part's own page. */
export function PartPage({ id, ups }: { id: string; ups: PCUpgrades }) {
  const { ui, pc, set } = useApp();
  // One of the PC's parts, or a page of its own for what isn't in the 3D PC: a screen, the network, Windows.
  const part = pc.parts?.[id] ?? morePages(pc)[id];
  const ideas = ups.list?.filter((u) => partOf(u, pc) === id) ?? [];
  const sheet = useUnits(id);
  // The part as the rest of Rig has it is its main unit; another one picked over the name has its own facts alone.
  const main = !sheet.def?.turns || !sheet.unit || sheet.unit === sheet.units[0];
  const tabs = tabsFor(id, part, pc, ideas.length, main);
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
  const tabList = (
    <div ref={tabRow} className="tabs part-tabs" role="tablist" aria-label={`${part.name} details`} onKeyDown={arrowKeys("tab")}>
      {tabs.map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => pickTabBy(t)}>{l}</button>)}
    </div>
  );
  const body = useTabFade(tab);
  const big = (id === "gpu" && tab === "ports") || (id === "motherboard" && (tab === "slots" || tab === "cables")) || SOLO[id] === tab;
  const canThumb = THUMB.has(id) && !!pc.parts?.[id], thumb = canThumb && !big;
  return (
    <div className={`page pc-page is-part part-page${big ? " has-stage" : ""}`} data-part={id}>
      <PartHead part={part} id={id} sheet={sheet} main={main} thumb={thumb} canThumb={canThumb} saysHere={(i) => i.go === "pc" && i.part === id && pickTab(i.tab ?? "", id, tabs) === tab} />
      {main && <PartLede id={id} part={part} />}
      {tabs.length > 1 && tabList}
      <div ref={body} className="part-body" role="tabpanel" aria-label={tabs.find(([t]) => t === tab)?.[1]}>
        {/* A tab whose body has no heading of its own gets one for moving by headings, named as its tab is. */}
        {UNTITLED.has(tab) && <h2 className="sr-only">{tabs.find(([t]) => t === tab)?.[1]}</h2>}
        <TabBody id={id} part={part} sheet={sheet} main={main} tab={tab} ideas={ideas} ups={ups} onTab={pickTabBy} />
      </div>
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

/** The head: back to every part, what it is, its name, its one verdict, and for some a small picture of it. */
function PartHead({ part, id, sheet, main, thumb, canThumb, saysHere }: { part: Part; id: string; sheet: Sheets; main: boolean; thumb: boolean; canThumb: boolean; saysHere: (i: Issue) => boolean }) {
  // Picking a part moves the keyboard to its name, so what comes next is the part's own page.
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (document.activeElement === document.body || document.activeElement?.closest(".pc-side, .stage-card, .part-list")) h.current?.focus({ preventScroll: true }); }, [part.name]);
  // A page opened from its address (Back, a link) shows the part alone in the 3D scene too, for its picture.
  const inScene = useAppSelector((c) => !!c.pc.parts?.[id], Object.is);
  useEffect(() => { if (inScene) getStage().scene.select(id); }, [id, inScene]);
  return (
    <div className={`page-head part-head${canThumb ? " can-thumb" : ""}`}>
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
        {main && <PartStatus id={id} part={part} unit={sheet.unit} saysHere={saysHere} />}
      </div>
      {thumb && <div className="part-thumb" aria-hidden="true"><StageSlot id="part-thumb" interactive={false} zoom={false} /></div>}
    </div>
  );
}

/** The part's one verdict: Home's finding about it with its next step, or what its readings add up to. */
/**
 * The page's one verdict under the part's name: Home's finding for it with its next step, unless the open tab is where
 * that finding points and says it in full; else how it's doing in a line.
 */
function PartStatus({ id, part, unit: facts, saysHere }: { id: string; part: Part; unit?: UnitFacts; saysHere: (i: Issue) => boolean }) {
  const { pc, ask, set } = useApp();
  const { issues } = useHomeIssues();
  const openIssue = useOpenIssue();
  const temp = useTemp();
  const unit = useTempUnit();
  const inUnit = useTempText();
  const read = useTempRange(rangePart(id), part.temp, part.limit, part.limitGuess);
  const issue = issues.find((i) => i.part === id && i.severity !== "ok" && !saysHere(i));
  if (issue) {
    const look = issue.severity === "warn" || issue.severity === "bad";
    return (
      <div className={`part-status${look ? " is-look" : ""}`} role="status">
        <p>{inUnit(issue.title)}</p>
        {/* A finding that opens this page on another tab: the button opens that tab. */}
        <button type="button" className="btn primary sm" onClick={() => openIssue(issue)}>{issueAction(issue)}</button>
      </div>
    );
  }
  if (part.warn && part.temp !== undefined && !lastOnly(pc)) {
    return (
      <div className="part-status is-look" role="status">
        <p>{`${temp(part.temp)}, ${limitWords(part.temp, part.limit, unit, part.limitGuess)}`}</p>
        <button type="button" className="btn primary sm" onClick={() => ask(`My ${part.type.toLowerCase()} is at ${temp(part.temp)}, ${limitWords(part.temp, part.limit, unit, part.limitGuess)}. What should I do?`, { fresh: true, about: [askAbout.part(id, part, true)] })}>Ask what to do</button>
      </div>
    );
  }
  // Its readings are in the lines around this one, so it says when they're from while none come in.
  const paused = part.temp !== undefined || part.load !== undefined || part.fan !== undefined ? pausedLabel(pc) ?? (pc.online ? null : seenLabel(pc)) : null;
  if (paused) return <p className="part-status">{paused}</p>;
  if (id === "gpu" && facts && !part.asleep && oneSettingAway(rebarAdvice(facts, pc.parts?.motherboard?.name))) {
    return (
      <div className="part-status">
        <p>Resizable BAR is off, and only a BIOS setting is left</p>
        <button type="button" className="btn sm" onClick={() => { set({ tab: "specs" }); openDetail("rebar", "steps"); }}>See what to do</button>
      </div>
    );
  }
  const line = statusLine(id, part, pc, read?.room ? roomText(read.room, unit, part.limitGuess) : null, part.temp !== undefined ? temp(part.temp) : undefined);
  return line ? <p className={`part-status${read && read.room.degrees < 0 ? " is-look" : ""}`}>{line}</p> : null;
}

function statusLine(id: string, part: Part, pc: ReturnType<typeof useApp>["pc"], room: string | null, temp?: string): string | null {
  if (room) return cap(room);
  if (part.asleep) return "Asleep, to save power. It wakes when a game needs it.";
  if (id === "motherboard" || id === "board") {
    const bios = spec(part, "BIOS");
    // The board's page has no lede, so the line under its name carries the BIOS it runs and how warm it is.
    return [bios ? `BIOS ${bios}` : null, temp].filter(Boolean).join(", ") || null;
  }
  if (id === "ram") {
    // How much is in use leads the page as its sentence, so the line under the name is the slots it fills.
    const slots = spec(part, "Slots used");
    return slots ? `${slots} slots filled` : null;
  }
  if (id === "ssd" && pc.drives?.length) return drivesLine(pc.drives);
  if (id === "fans") {
    const rpm = fanFigures(part);
    const spinning = rpm.filter((f) => f.rpm > 0).length;
    const days = daysSince(pc.cleanedAt);
    const fans = !rpm.length ? null : spinning === rpm.length ? `${spinning} ${spinning === 1 ? "fan" : "fans"} spinning` : `${spinning} of ${rpm.length} fans spinning`;
    return [fans, days == null ? null : days === 0 ? "cleaned today" : `cleaned ${days} ${days === 1 ? "day" : "days"} ago`].filter(Boolean).join(", ") || null;
  }
  // The time left is a figure under the name, so the verdict is how far it charges.
  if (id === "battery" && pc.battery) return pc.battery.charge ? `${pc.battery.charge.line}.` : null;
  if (id === "psu" || id === "case") return null;
  return part.sub ?? null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Each fan's speed, from the part's rows ("Fan 1", "773 rpm"), the graphics card's ("Graphics 1") included, as the list under it has them. */
function fanFigures(part: Part) {
  return part.specs.filter(([, v]) => /rpm/.test(v)).map(([k, v]) => ({ name: k, rpm: Number(v.replace(/[^\d]/g, "")) || 0, text: v }));
}

const lowerFirst = (t: string) => (/^(Yesterday|Today|Earlier|Last)\b/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

/** The sentence a part's page leads with, from the readings it has. */
function usePartLede(id: string, part: Part): PartLedeData {
  const { pc } = useApp();
  const temp = useTemp();
  const unit = useTempUnit();
  const read = useTempRange(rangePart(id), part.temp, part.limit, part.limitGuess);
  const none: PartLedeData = { say: null };
  if (id === "battery" && pc.battery) return batteryLede(pc.battery);
  // A board's temperature says little on its own: it sits under the name with the BIOS, so the Slots view comes up sooner.
  if (id === "motherboard" || id === "board") return none;
  // Storage says each drive's readings in its own lede; fans one figure per fan in their body.
  if ((id === "ssd" && pc.drives?.length) || (id === "fans" && fanFigures(part).length)) return none;
  const fan = part.fan;
  // A graphics card's clock at rest means little and reads like a fault, so only the processor's shows, as its speed now.
  const clock = id !== "gpu" ? part.clock : undefined;
  const load = part.load;
  const loadBit = load !== undefined ? <>, {loadWords(load).toLowerCase()} at <N tick={load} step={10}>{load}%</N> load</> : null;
  // Its speed and fan ride in the sentence, so no block of facts sits beside it: ", running at 4.6 GHz with its fan at
  // 900 rpm", or the sentence itself when there's nothing before it.
  // A fan at 0 rpm is resting, as a graphics card's does when it's cool, and isn't said.
  const fanAt = fan ? <N tick={fan} step={250}>{`${fan.toLocaleString("en-US")} rpm`}</N> : null;
  // A graphics card's driver gives one speed for all its fans, and most cards have two or three, so it isn't "its fan".
  const fans = id === "gpu" ? "fans" : "fan";
  const runs = clock ? <>, running at <N>{clock}</N>{fanAt && <> with its {fans} at {fanAt}</>}</> : fanAt ? <>, its {fans} at {fanAt}</> : null;
  const runsAlone = clock ? <>Running at <N>{clock}</N>{fanAt && <> with its {fans} at {fanAt}</>}.</> : fanAt ? <>Its {fans} {id === "gpu" ? "are" : "is"} at {fanAt}.</> : null;
  if (id === "ram") {
    // Its speed is in the table beside the 3D view, with the slots and sticks.
    const use = spec(part, "In use"), total = spec(part, "Total");
    if (!use || !total) return none;
    return { say: <><N tick={parseFloat(use)} step={1}>{use}</N> of <N>{total}</N> in use{load !== undefined && <>, about <N tick={load} step={3}>{Math.round(load)}%</N></>}.</> };
  }
  if (part.temp === undefined) {
    if (part.asleep) return none;
    return { say: load !== undefined ? <>{cap(loadWords(load).toLowerCase())} at <N tick={load} step={10}>{load}%</N> load{runs}.</> : runsAlone };
  }
  const now = <N tick={part.temp} step={3} tone={part.warn && "look"}>{temp(part.temp)}</N>;
  if (id === "cpu" || id === "gpu") {
    const peak = read?.range?.peak;
    const at = peak && (read!.room.from === "week" && read!.room.at ? whenText(read!.room.at, read!.room.game ?? undefined) : peak.at ? whenText(peak.at) : undefined);
    const hot = !!peak && runsHot(peak.temp, part.limit, { guess: part.limitGuess, ...(id === "cpu" ? { cpu: part.name, kind: pc.kind, load: peak.load } : {}) });
    // Past or close to the limit is said in words, not only by the number's color.
    const near = peak && part.limit && hot ? `, ${peak.temp >= part.limit ? "past" : "close to"} the ${formatTemp(part.limit, unit)} ${id === "gpu" && !part.limitGuess ? "it's made to run up to" : "where it slows itself down"}` : "";
    // The limit is the bar's to mark, and the sentence says it once the part runs near it.
    return { say: <>{now} {lastOnly(pc) ? "at the last reading" : "now"}{loadBit}{runs}.{peak && <> Its hottest this week was <N tone={hot && "look"}>{temp(peak.temp)}</N>{at && `, ${lowerFirst(at)}`}{near}.</>}</> };
  }
  // A part with no week of history: the reading against its limit, where it has one, and its hottest today.
  return {
    say: <>{now} {lastOnly(pc) ? "at the last reading" : "now"}{loadBit}{runs}{part.limit ? `, ${limitWords(part.temp, part.limit, unit, part.limitGuess)}` : ""}.{part.tempMax !== undefined && part.tempMax > part.temp && <> Its hottest today was <N>{temp(part.tempMax)}</N>.</>}</>,
  };
}

type Sheets = ReturnType<typeof useUnits>;

/** The Specs tab: the part's sheet once the helper's answers are here, and what older Rigs send until then. */
function SheetTab({ id, part, sheet }: { id: string; part: Part; sheet: Sheets }) {
  const { pc } = useApp();
  const here = useHere();
  const coming = useMemo((): UnitFacts | null => (sheet.def ? { part: sheet.def.sheet, id: "", name: part.name, main: true, facts: {} } : null), [sheet.def, part.name]);
  const unit = sheet.unit ?? (pc.unitsReading ? coming : null);
  if (sheet.def && unit) {
    const { Page, what, turns, sheet: table } = sheet.def;
    return <Page id={id} part={part} sheet={table} what={what} unit={unit} units={turns || !sheet.units.length ? [unit] : sheet.units} />;
  }
  return (
    <>
      {id === "ssd" && !pc.drives?.length && <Space />}
      {sheet.def && !pc.units && !here && <p className="ps-card ps-strip-note">Update Rig on {pc.name} to see everything about this part.</p>}
      <Specs part={part} id={id} />
    </>
  );
}

/** The Sensors tab: every sensor of the part, live, then how warm it runs. */
function SensorsTab({ id, part, sheet, main }: { id: string; part: Part; sheet: Sheets; main: boolean }) {
  const rows = useSensorRows(id, part, main ? undefined : sheet.unit);
  // A reading near its limit is amber here too, while the part's page says so.
  const hot = useMemo(() => new Set(part.warn && main ? rows.flatMap((r) => (r.reading?.type === "temperature" && Math.round(r.reading.value ?? 0) === part.temp ? [r.reading.id] : [])) : []), [rows, part.warn, part.temp, main]);
  return (
    <>
      <SensorTable id={id} rows={rows} what={id === "gpu" && sheet.unit && builtIn(sheet.unit) ? "this chip" : id === "ssd" && sheet.units.length > 1 ? "these drives" : sheet.def?.what ?? "this part"} hot={hot} />
      {main && part.temp !== undefined && part.limit && rangePart(id) && <TempRange part={{ ...part, temp: part.temp, limit: part.limit }} id={rangePart(id)!} />}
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
function TabBody({ id, part, sheet, main, tab, ideas, ups, onTab }: { id: string; part: Part; sheet: Sheets; main: boolean; tab: string; ideas: NonNullable<PCUpgrades["list"]>; ups: PCUpgrades; onTab: (t: string) => void }) {
  const { pc, set } = useApp();
  switch (tab) {
    case "ports": return <Split stage="gpu" label="Outputs and power"><GpuPorts /></Split>;
    case "slots": return <Split stage="board" label="Slots and headers"><BoardUsage /></Split>;
    case "cables": return <Split stage="board" label="Power cables"><BoardCables /></Split>;
    case "sensors": return <SensorsTab id={id} part={part} sheet={sheet} main={main} />;
    case "test": return <MemoryTest />;
    case "manual": return <>{id === "ram" && !part.soldered && <ManualFacts part="memory" />}<PartManual id={id} about={part.name} /></>;
    case "drives": return <Storage part={part} facts={<ManualFacts part="storage" />} />;
    case "life": return pc.battery ? <BatteryLife battery={pc.battery} part={part} /> : null;
    case "bios": case "drivers": {
      if (id === "gpu") return <DriverTab id={id} part={part} sheet={sheet} main={main} />;
      const under = tab === "bios" && <><Specs part={part} id={id} skip={["BIOS"]} /><ManualFacts part="board" /></>;
      if (tab === "bios" && id === "motherboard") return <><BiosSettings id={id} part={part} /><AfterBios><BiosSpot />{under}</AfterBios></>;
      return <><Driver id={id} part={part} />{under}</>;
    }
    case "upgrade": return <PartUpgrade ideas={ideas} ups={ups} shop={shopCatOf[id] && <a className="btn sm" href="#upgrades" onClick={() => set({ shopCat: shopCatOf[id] })}>See parts that fit</a>} />;
    case "overview":
      // The page itself is "Fans", so its side says what's in it.
      if (id === "fans") return <Split stage="part" label="Each fan"><FansBody part={part} ideas={ideas} /></Split>;
      // Until the model is known the card opens on "Rig can't see your power supply" (or case): a label over it would say it twice.
      return <Split stage="part" label={modelUnset(part) ? null : id === "psu" ? "Power supply" : "Case"}><ModelBody id={id} part={part} onTab={onTab} /></Split>;
    default: return <SheetTab id={id} part={part} sheet={sheet} />;
  }
}

/** The big 3D view beside a tab's list, kept in view while a long list scrolls past it. */
function Split({ stage, label, children }: { stage: "board" | "gpu" | "part"; label: string | null; children: ReactNode }) {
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
    <div className="part-split">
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
      <section className="card part-side" aria-labelledby={label ? "part-side-h" : undefined}>
        {label && <h2 id="part-side-h" className="part-side-h">{label}</h2>}
        {children}
      </section>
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
  // The battery's health line above the rows already says what a full charge holds, so its row goes.
  const said = id === "battery" && capacityOf(part) ? ["Capacity now"] : [];
  const rows = part.specs.filter(([k]) => !skip.includes(k) && !said.includes(k) && !(id === "ssd" && k === "Other drives"));
  const gpu = id === "gpu" && !!card;
  if (!rows.length && !gpu && !part.soldered) return null;
  return (
    <div className="card part-specs">
      {id === "battery" && <BatteryHealth part={part} />}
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

/** Under a part's table: the one upgrade worth making, opened by a quiet label. */
function SideUpgrade({ ideas, cat, none }: { ideas: NonNullable<PCUpgrades["list"]>; cat: string; none?: ReactNode }) {
  if (!ideas.length && !none) return null;
  return (
    <section className="part-side-sec" aria-labelledby={`${cat}-up-h`}>
      <h2 id={`${cat}-up-h`} className="part-side-h">Upgrade</h2>
      {ideas.length ? <UpgradeIdea u={ideas[0]} cat={cat} /> : typeof none === "string" ? <p className="muted">{none}</p> : none}
    </section>
  );
}

/** Fans: each fan's speed a line of the table, then when the dust was last cleaned out and the upgrade worth making. */
function FansBody({ part, ideas }: { part: Part; ideas: NonNullable<PCUpgrades["list"]> }) {
  const inUnit = useTempText();
  const { pc } = useApp();
  // Every fan, the card's too, is a line in the list above, so the table keeps only what isn't a fan's speed. With fans in the list, stopped ones
  // included, "No fan speeds reported" would contradict it.
  const listed = (pc.readings ?? []).some((r) => r.type === "fan" && r.value != null);
  const fanNames = part.specs.filter(([, v]) => /rpm|^stopped$/i.test(v) || (listed && /^no fan speeds reported$/i.test(v))).map(([k]) => k);
  const rest: TableRow[] = specRows(part, "fans", inUnit, fanNames);
  return (
    <div className="bu">
      <FansNow />
      <CoolerAsk />
      {rest.length > 0 && <PartTable label="Fans" rows={rest} />}
      <ManualFacts part="fans" />
      <section className="part-side-sec" aria-labelledby="dust-h"><h2 id="dust-h" className="part-side-h">Dust</h2><DustClean /></section>
      <TooLoud />
      <SideUpgrade ideas={ideas} cat="fans" />
    </div>
  );
}

/** The way to quieter fans: Slow or loud? finds what's making them spin up. */
function TooLoud() {
  const { set } = useApp();
  return (
    <section className="part-side-sec" aria-labelledby="loud-h">
      <h2 id="loud-h" className="part-side-h">Too loud?</h2>
      <p className="muted">Rig finds what's making the fans spin up and what to do about it.</p>
      <button type="button" className="btn sm" onClick={() => set({ slowLoud: true })}>Find out why</button>
    </section>
  );
}

/** When the dust was last cleaned out, so Rig can remind you when it's due. */
function DustClean() {
  const { pc, client, toast } = useApp();
  const days = daysSince(pc.cleanedAt);
  // What it gained: the same game before and after, once it has been played enough since.
  const inUnit = useTempText();
  const at = pc.cleanedAt ? Date.parse(pc.cleanedAt) : null, since = at == null ? null : Date.now() - at;
  const points = useHistory("30d");
  const g = at != null && points ? cleanGain(points, at, Date.now(), pc) : null;
  const what = g && (g.part === "gpu" ? "graphics card" : "processor"), less = g ? g.before - g.after : 0;
  const gain = g && (less >= 2 ? `In ${g.game} the ${what} ran at ${g.before}°C before and runs at ${g.after}°C since.` : `In ${g.game} the ${what} runs about as warm as before, ${g.after}°C, so dust wasn't what kept it warm.`);
  // The date before "I cleaned it today", so Undo can put it back. Null: nothing to undo in this visit.
  const [before, setBefore] = useState<{ at: string | undefined } | null>(null);
  const save = (cleanedAt: string | undefined) => client.rename(pc.id, { cleanedAt }).catch(() => toast("Couldn't save that. Try again."));
  const cleaned = () => { setBefore({ at: pc.cleanedAt }); void save(new Date().toISOString()); };
  const undo = () => { const was = before; setBefore(null); if (was) void save(was.at); };
  return (
    <div className="dust">
      <p>{days == null ? "Tell Rig when you clean the dust out and it will remind you when it's due." : days === 0 ? `Cleaned today. Rig will remind you in ${CLEAN_EVERY} days.` : `Last cleaned ${days} ${days === 1 ? "day" : "days"} ago. Rig suggests every ${CLEAN_EVERY} days.`}</p>
      {since != null && since < 30 * 864e5 && points && <p className="dust-gain">{gain ? inUnit(gain) : `Play a game you played before for an hour, and Rig says what it gained.`}</p>}
      {days !== 0 && <button type="button" className="btn sm dust-done" onClick={cleaned}>I cleaned it today</button>}
      {days === 0 && before && <button type="button" className="f-link dust-done" onClick={undo}>Undo</button>}
    </div>
  );
}

/** A power supply or case whose model the person hasn't named yet. */
const modelUnset = (part: Part) => part.specs.some(([k, v]) => k === "Model" && v.startsWith("Not set"));

/**
 * The power supply and the case: Windows can't see either, so until the person names the model, the page is the way to
 * name it. Once named, its rows; the case keeps a big picture of itself, since it is the thing.
 */
function ModelBody({ id, part, onTab }: { id: string; part: Part; onTab: (t: string) => void }) {
  const unset = modelUnset(part);
  const name = id === "psu" ? "power supply" : "case";
  // The model the person named, here or in Your parts: one name, kept with the PC's edits, the same everywhere.
  const named = unset && part.detected ? part.name : undefined;
  const [renaming, setRenaming] = useState(false);
  const changeBtn = useRef<HTMLButtonElement>(null);
  const inUnit = useTempText();
  // The Manual tab's form takes the keyboard, so the next key goes on from the field to fill in, not the top of the window.
  const addModel = () => {
    onTab("manual");
    requestAnimationFrame(() => document.getElementById(`am-${id}-maker`)?.focus());
  };
  const watts = id === "psu" && <PsuWatts />;
  if (!unset) {
    return (
      <div className="bu part-model">
        <PartTable label="Specs" rows={specRows(part, id, inUnit)} />
        {watts}
      </div>
    );
  }
  if (named) {
    return (
      <div className="part-model">
        <section className="part-named" aria-labelledby="part-named-h">
          <span className="label">Model</span>
          <h2 id="part-named-h">{named}</h2>
          <p className="faint">You added it. <button ref={changeBtn} type="button" className="f-link" onClick={() => setRenaming(true)}>Change…</button></p>
        </section>
        {/* Changed where every name is changed, so it is the same name everywhere. */}
        {renaming && <PartsEditor onClose={() => { setRenaming(false); requestAnimationFrame(() => changeBtn.current?.focus({ preventScroll: true })); }} />}
        {watts}
      </div>
    );
  }
  return (
    <section className="part-empty" aria-labelledby="part-empty-h">
      <h2 id="part-empty-h">Rig can't see your {name}</h2>
      <p className="muted">Windows doesn't report it. Tell Rig the model and it finds the manual.{id === "psu" ? " Add the wattage and Rig checks what it can power." : ""}</p>
      <div className="part-empty-acts">
        <button type="button" className="btn primary" onClick={addModel}>Add its model…</button>
      </div>
      {watts}
    </section>
  );
}

/** The one upgrade worth making for this part, in a line, with the parts that fit as the card's next step. */
function UpgradeIdea({ u, cat }: { u: NonNullable<PCUpgrades["list"]>[number]; cat: string }) {
  const { pc, set, ask } = useApp();
  return (
    <div className="part-up">
      <p className="part-up-title">{u.title}</p>
      {u.gain && <p className="muted">{u.gain}</p>}
      <div className="detail-actions">
        <a className="btn primary sm" href="#upgrades" onClick={() => set({ shopCat: cat })}>See parts that fit</a>
        {u.fit !== "no" && <button className="f-link" type="button" onClick={() => ask(`${u.title}: what exactly should I buy for ${pc.name}, and will it fit?`, { fresh: true, about: [askAbout.upgrade(partOfShopCat(cat), u.title)] })}>Ask what to buy</button>}
      </div>
    </div>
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
