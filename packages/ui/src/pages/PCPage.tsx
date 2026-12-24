import { pageZoom } from "../appearance";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { coolers, formatTemp, machineWord, type Issue, type Part, type Route, type TempUnit, pausedLabel } from "@rig/core";
import { StageSlot, StageTools, getStage, hoverPart, isBeside, useStageHover, useWheelScrollsPage } from "../components/Stage";
import { useActions, useApp, useAppSelector, useTemp, useTempText, useTempUnit } from "../state";
import { replaceHash } from "../nav";
import { ManualsTab } from "../manuals/ManualsTab";
import { pcAccents } from "../themes";
import { issueAction } from "./shared";
import { isPlaceholderName } from "./partNames";
import { morePages } from "./sheets";
import { useUpgrades } from "./upgrades/PCUpgrades";
import { SafetyTab } from "./safety/SafetyTab";
import { DevicesTab } from "./devices/DevicesTab";
import { DevicePage } from "./devices/DevicePage";
import { deviceAt } from "./devices/deviceKinds";
import { SleepWakeTab } from "./sleep/SleepWakeTab";
import { TestTab } from "./test/TestTab";
import { AppsTab } from "./apps/AppsTab";
import { UpgradesTab } from "./upgrades/Shop";
import { Warm } from "../components/common";
import { hotAtLast } from "../heatWords";
import { PartPage, limitWords } from "./PartPage";
import { PartsEditor } from "./PartsEditor";
import { PickContext, StageMarks, useLitPart, type HomePick } from "./overview/PCStage";
import { ExplodeIcon, useHomeIssues, useMarkDone, useOpenIssue } from "./overview/widgets";

export { limitWords };

/** The tabs of My PC, each its own address so a link opens the right one. */
const pcViews: [Route, string][] = [["pc", "Parts"], ["upgrades", "Upgrades"], ["manuals", "Manuals and drivers"], ["safety", "Safety"], ["devices", "Devices"], ["sleep", "Sleep and wake"], ["apps", "Apps and setup"], ["test", "Test"]];

export function PCPage() {
  const { ui, pc, set } = useApp();
  const [customize, setCustomize] = useState(false);
  // Your parts opens from Customize and takes its place.
  const [partsOpen, setPartsOpen] = useState(false);
  const customizeBtn = useRef<HTMLButtonElement>(null);
  const closeCustomize = () => { setCustomize(false); customizeBtn.current?.focus(); };
  // Escape closes the open panel: Customize first, then the part.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || ui.palette || ui.review) return;
      // A dialog over the page (Which card is it?, the manual) closes itself; the part stays open under it.
      if (document.querySelector('[aria-modal="true"]')) return;
      if (customize) closeCustomize();
      else if (ui.selected) getStage().scene.select(null);
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  });
  const ups = useUpgrades();
  const unit = useTempUnit();
  const parts = pc.parts ?? {};
  const more = useMemo(() => morePages({ parts: pc.parts, units: pc.units }), [pc.parts, pc.units]);
  const list = Object.entries(parts);
  const view = pcViews.some(([r]) => r === ui.route) ? ui.route : "pc";
  const viewRef = useRef<HTMLDivElement>(null);
  useFitStage(viewRef, `${view}:${ui.selected ?? ""}`);
  // The wheel over the 3D PC scrolls the page unless the person is working the model.
  const stageRef = useRef<HTMLElement>(null);
  useWheelScrollsPage(stageRef, `${view}:${ui.selected ?? ""}`);
  // A picked part takes over the page: its name is the title and its readings get the room the list had.
  const picked = view === "pc" && ui.selected && (parts[ui.selected] || more[ui.selected]) ? ui.selected : null;
  // A part's address this PC doesn't have (a link or bookmark from another PC) opens the list in its place, so Back
  // doesn't return to it, and the 3D view shows the whole PC again rather than the part it last showed alone.
  const missing = ui.route === "pc" && !!ui.selected && list.length > 0 && !parts[ui.selected] && !more[ui.selected];
  useEffect(() => {
    if (!missing || !/^#pc\/./.test(location.hash)) return;
    replaceHash("pc");
    getStage().scene.select(null);
  }, [missing]);
  // The same pins and card as Home's 3D PC, on the whole PC; a part's own page has its readings instead.
  const [pick, setPick] = useState<HomePick>({ issue: null, part: null, lit: false });
  const shared = useMemo(() => ({ pick, setPick }), [pick]);
  const { issues, open } = useHomeIssues();
  const inUnit = useTempText();
  // How the PC is doing, in the same words as Home. On Parts alone: every other tab has a title of its own, which counts
  // what's on it. That readings stopped is said on each. It sits under the tabs, so they stay put between one and another.
  const paused = pausedLabel(pc);
  const sub = `${paused ? `${paused}. ` : ""}${partsSummary(list.map(([, v]) => v), pc.name, pc.online && !paused, unit, open.map((i) => inUnit(i.title)), hotAtLast(pc))}`;
  const openIssue = useOpenIssue();
  const markDone = useMarkDone();
  // Leaving a part (Escape, All parts) takes away what had the keyboard, so it goes back to that part's row.
  const was = useRef(picked);
  useEffect(() => {
    const left = was.current;
    was.current = picked;
    if (!left || picked || (document.activeElement && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(`.pc-side button[data-part="${left}"]`)?.focus({ preventScroll: true });
  }, [picked]);
  // A picked part has a page of its own, built the same way for every part.
  if (picked) return <PartPage id={picked} ups={ups} />;
  // So has a screen, a network adapter and a sound device, opened from Devices.
  const device = view === "devices" ? deviceAt(ui.sub) : null;
  if (device) return <DevicePage key={device.kind} {...device} />;
  return (
    <PickContext.Provider value={shared}>
    <LitPart />
    <div className="page pc-page">
      <div className="page-head pc-head has-tabs">
        <div><PcTitle /></div>
        {/* The tabs come before Customize for the keyboard, as they're read; the CSS puts Customize at the tab row's right end. */}
        <nav className="lg-views pc-views" aria-label={`My ${machineWord(pc.kind)}`}>
          {pcViews.map(([r, label]) => <a key={r} href={`#${r}`} aria-current={view === r ? "page" : undefined}>{label}</a>)}
        </nav>
        {/* Customize opens its panel from under its own button, over the parts list, not out in the 3D view. */}
        {view === "pc" && (
          <div className="pc-customize">
            <button ref={customizeBtn} className="btn ghost sm" type="button" onClick={() => setCustomize(!customize)} aria-expanded={customize}>Customize</button>
            {customize && <Customize onDone={closeCustomize} onParts={() => { setCustomize(false); setPartsOpen(true); }} />}
          </div>
        )}
        {partsOpen && <PartsEditor onClose={() => { setPartsOpen(false); customizeBtn.current?.focus(); }} />}
      </div>
      {(view === "pc" || paused) && <p className="pc-line">{view === "pc" ? sub : `${paused}.`}</p>}
      {view === "upgrades" ? <UpgradesTab ups={ups} /> : view === "manuals" ? <ManualsTab /> : view === "safety" ? <SafetyTab /> : view === "devices" ? <DevicesTab /> : view === "sleep" ? <SleepWakeTab /> : view === "apps" ? <AppsTab /> : view === "test" ? <TestTab /> : (
      <div className="pc-view" ref={viewRef}>
        <section className={`stage-card${ui.exploded ? " is-exploded" : ""}`} aria-label="3D view" ref={stageRef}>
          <StageSlot id="pc-stage" />
          <StageMarks issues={issues} heat={false} onOpen={openIssue} onDone={markDone} />
          <StageTools el={stageRef} onReset={() => getStage().scene.resetView()}>
            <button className="btn ghost sm" type="button" aria-pressed={ui.exploded} onClick={() => set({ exploded: !ui.exploded })}><ExplodeIcon />Exploded view</button>
          </StageTools>
        </section>
        <div className="pc-side"><PartsList /></div>
      </div>
      )}
    </div>
    </PickContext.Provider>
  );
}

/** Lights the part a pin picked, inside the page's pick. */
function LitPart() {
  useLitPart();
  return null;
}

const [STAGE_MIN, STAGE_MAX] = [420, 900];

/**
 * Sizes the 3D view to the space left in the window, so the page fits without scrolling.
 * Worked out here, not by stretching it in CSS, so a long side column scrolls the page without making the 3D view taller.
 */
function useFitStage(view: RefObject<HTMLDivElement | null>, page: string) {
  useLayoutEffect(() => {
    const el = view.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      if (!isBeside(el)) { el.style.removeProperty("--fit-h"); return; }
      const main = el.closest("main");
      const shell = main?.parentElement?.parentElement;
      const padBelow = (e: Element | null | undefined) => (e ? parseFloat(getComputedStyle(e).paddingBottom) || 0 : 0);
      const below = padBelow(main) + padBelow(shell);
      const top = el.getBoundingClientRect().top + window.scrollY;
      const h = Math.round(Math.min(STAGE_MAX, Math.max(STAGE_MIN, (window.innerHeight - top) / pageZoom() - below)));
      el.style.setProperty("--fit-h", `${h}px`);
    };
    fit();
    // The title above can change height (a long name wraps) and the page its width (the sidebar folds, Ask opens beside
    // it), so watch the title and the view as well as the window.
    const ro = new ResizeObserver(fit);
    el.parentElement?.querySelectorAll(".page-head, .pc-line").forEach((above) => ro.observe(above));
    ro.observe(el);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, [view, page]);
}

/** The PC's name as the page's title, with a pencil beside it that turns the title into a field to rename it in place.
 *  Enter or leaving the field saves; Escape puts the name back. */
function PcTitle() {
  const { pc, client, toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(pc.name);
  const pencil = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const start = () => { setName(pc.name); cancelled.current = false; setEditing(true); };
  const finish = () => {
    setEditing(false);
    const n = name.trim();
    if (!cancelled.current && n && n !== pc.name) client.rename(pc.id, { name: n }).catch(() => toast("Couldn't save that. Try again."));
    requestAnimationFrame(() => pencil.current?.focus());
  };
  return (
    <div className="pc-title">
      {editing ? (
        <h1><input className="pc-title-input" aria-label={`Name of this ${machineWord(pc.kind)}`} autoFocus value={name} maxLength={24}
          onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onBlur={finish}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            // Escape puts the name back and closes the field, and nothing else on the page.
            if (e.key === "Escape") { e.preventDefault(); cancelled.current = true; (e.target as HTMLInputElement).blur(); }
          }} /></h1>
      ) : (
        <>
          <h1>{pc.name}</h1>
          <button ref={pencil} type="button" className="btn ghost sm pc-rename" aria-label={`Rename ${pc.name}`} title="Rename" onClick={start}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.6l2.8 2.8M2.5 13.5l.7-3.2 7.9-7.9a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2l-7.9 7.9z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
          </button>
        </>
      )}
    </div>
  );
}

/** Each accent by the name people call it, for a screen reader. */
const accentName: Record<string, string> = {
  "#ea5a72": "Pink", "#e8692e": "Orange", "#3c7bf0": "Blue", "#2e9e6b": "Green", "#c2477a": "Berry", "#8a63d2": "Purple", "#c9a227": "Gold", "#5b6573": "Slate",
};

function Customize({ onDone, onParts }: { onDone: () => void; onParts: () => void }) {
  const { pc, client, toast } = useApp();
  const [name, setName] = useState(pc.name);
  // The name last sent, so leaving the field and then pressing Done saves it once.
  const sent = useRef(pc.name);
  const update = (patch: { name?: string; accent?: string }) => client.rename(pc.id, patch).catch(() => { if (patch.name) sent.current = pc.name; toast("Couldn't save that. Try again."); });
  const saveName = () => { const n = name.trim(); if (n && n !== pc.name && n !== sent.current) { sent.current = n; void update({ name: n }); } };
  // The cooler the 3D view draws: Rig's guess until the person says air or liquid. A model picked elsewhere counts as its kind.
  const pick = pc.picks?.cooler;
  const coolerKind = !pick ? "guess" : pick === "air" || pick === "liquid" ? pick : coolers[pick]?.kind === "aio" ? "liquid" : coolers[pick] ? "air" : "guess";
  const pickCooler = (cooler?: "air" | "liquid") => client.rename(pc.id, { picks: { ...pc.picks, cooler } }).catch(() => toast("Couldn't save that. Try again."));
  return (
    <div className="card customize" role="dialog" aria-label="Customize">
      <div className="field"><label className="label" htmlFor="pc-name">Name</label><input className="input" id="pc-name" autoFocus value={name} maxLength={24} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></div>
      <div className="field">
        <span className="label">Accent color</span>
        <div className="swatches">
          {pcAccents.map((a) => <button key={a} type="button" className="swatch" style={{ background: a }} aria-label={accentName[a.toLowerCase()] ?? `Accent ${a}`} aria-pressed={a.toLowerCase() === pc.accent.toLowerCase()} onClick={() => update({ accent: a })} />)}
        </div>
      </div>
      <p className="faint customize-note">The accent marks this {machineWord(pc.kind)} in your list of PCs.</p>
      <div className="field customize-parts">
        <span className="label">Parts</span>
        <button className="btn ghost sm" type="button" onClick={() => { saveName(); onParts(); }}>Fix names or add parts…</button>
      </div>
      {pc.kind !== "laptop" && (
        <div className="field">
          <span className="label" id="pc-cooler">Cooler</span>
          <div className="seg" role="group" aria-labelledby="pc-cooler">
            {([["guess", "Rig's guess"], ["air", "Air"], ["liquid", "Liquid"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={coolerKind === k} onClick={() => pickCooler(k === "guess" ? undefined : k)}>{label}</button>
            ))}
          </div>
        </div>
      )}
      <div className="customize-foot"><button className="btn primary sm" type="button" onClick={() => { saveName(); onDone(); }}>Done</button></div>
    </div>
  );
}

/** One line that says what the parts list means: what needs a look, or that nothing does. `open`: the titles of what Home lists as needing a look, so this page never says all is well while Home doesn't. `wasHot`: once readings stopped, the part that was hot at the last one. */
export function partsSummary(parts: Part[], name: string, online: boolean, unit: TempUnit = "c", open: string[] = [], wasHot?: Part) {
  if (!parts.length) return `Rig hasn't read ${name}'s parts yet. They show up here once the Rig app on ${name} sends its first reading.`;
  if (open.length === 1) return `${open[0]}.`;
  if (open.length > 1) return `${open.length} things need a look. ${open[0]}.`;
  if (wasHot) return `${wasHot.type} was at ${formatTemp(wasHot.temp!, unit)} at the last reading, ${limitWords(wasHot.temp, wasHot.limit, unit, wasHot.limitGuess)}.`;
  // Still hot with its finding marked done: the rows below say so, so this line does too.
  const hot = parts.find((p) => p.warn && p.temp != null);
  if (hot) return hot.limit ? `${hot.type} is at ${formatTemp(hot.temp!, unit)}, ${limitWords(hot.temp, hot.limit, unit, hot.limitGuess)}.` : `${hot.type} is running warm at ${formatTemp(hot.temp!, unit)}.`;
  if (parts.some((p) => p.temp != null)) return online ? "Nothing is running hot right now." : "Nothing was running hot at the last reading.";
  return "Pick one for its specs, manual and drivers.";
}

/** One part in the list: what it is in its own color, its temperature as a figure with how busy it is or how fast its
 *  fan turns beneath, and a light on it in the 3D view while pointed at. */
function PartRow({ id, part, lit, issue }: { id: string; part: Part; lit: boolean; issue?: string }) {
  const temp = useTemp();
  const also = part.load !== undefined ? `${Math.round(part.load)}% busy` : part.fan !== undefined ? `${Math.round(part.fan).toLocaleString("en-US")} rpm` : null;
  const { pc } = useApp();
  // Storage is the drive Windows runs from; with more drives the row says so, so they aren't missed.
  const more = id === "ssd" ? (pc.drives ?? []).filter((d) => d.model !== "Other drives").length - 1 : 0;
  return (
    <li>
      <button type="button" data-part={id} className={lit ? "is-lit" : undefined} onClick={() => getStage().scene.select(id)}
        onPointerEnter={() => hoverPart(id)} onPointerLeave={() => hoverPart(null)} onFocus={() => hoverPart(id)} onBlur={() => hoverPart(null)}>
        <span className="part-txt">
          <span className="pt">{part.type}</span>
          {/* A long model name gives way, never the count of the other drives. */}
          {!isPlaceholderName(part.name) && <span className="pn"><span className="pn-name">{part.name}</span>{more > 0 && <span className="pn-more"> and {more} more</span>}</span>}
          {/* Something Home lists as needing a look on this part: said on its row, in words, not only as a dot in 3D. */}
          {issue && <span className="chip warn part-look">Needs a look<span className="sr-only">: {issue}</span></span>}
        </span>
        {part.temp !== undefined ? (
          <span className="part-fig">
            <span className={`num part-temp${part.warn ? " look" : ""}`}>{temp(part.temp)}{part.warn && <Warm />}</span>
            {also && <span className="part-also num">{also}</span>}
          </span>
        ) : part.asleep ? <span className="part-temp faint">Asleep</span> : also && <span className="part-fig"><span className="part-also num">{also}</span></span>}
      </button>
    </li>
  );
}

/** Every part, one row each: what it is, its model under it and how warm it runs. Pointing at a row lights the part in 3D. */
function PartsList() {
  const { ui, pc } = useApp();
  const lit = useStageHover();
  const { open } = useHomeIssues();
  const openIssue = useOpenIssue();
  const inUnit = useTempText();
  // Leaving the page or opening a part takes the light off whatever row was pointed at.
  useEffect(() => () => hoverPart(null), [ui.selected]);
  const list = Object.entries(pc.parts ?? {});
  const issueOf = (k: string): Issue | undefined => open.find((i) => i.part === k);
  const lead = open[0];
  return (
    <section className="parts" aria-labelledby="parts-h">
      <h2 id="parts-h" className="parts-h">Parts</h2>
      {/* On a phone the 3D view's pin and card are hidden, so the first thing that needs a look, and its next step, sit here. */}
      {lead && (
        <p className="parts-lead">
          <span>{inUnit(lead.title)}</span>
          <button type="button" className="btn sm" onClick={() => openIssue(lead)}>{issueAction(lead)}</button>
        </p>
      )}
      {list.length > 0 && (
        <ul className="part-list" aria-label="Parts">
          {list.map(([k, v]) => { const i = issueOf(k); return <PartRow key={k} id={k} part={v} lit={lit === k} issue={i && inUnit(i.title)} />; })}
        </ul>
      )}
      <MoreParts />
    </section>
  );
}

/** Graphics built into the processor aren't in the 3D PC, so a line under the parts opens their page. */
function MoreParts() {
  const { set } = useActions();
  const parts = useAppSelector((c) => c.pc.parts, Object.is), units = useAppSelector((c) => c.pc.units, Object.is);
  const more = Object.entries(morePages({ parts, units }));
  if (!more.length) return null;
  return <p className="parts-also">{more.map(([id, p]) => <button key={id} type="button" className="f-link" data-part={id} onClick={() => set({ selected: id, tab: "live" })}>{p.type}</button>)}</p>;
}

