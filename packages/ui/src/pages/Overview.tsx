import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fanTrend, insightContext, weekEvenings, weekTemps, type HistoryPoint, type PC } from "@rig/core";
import { reducedMotion } from "../appearance";
import { getStage } from "../components/Stage";
import { ReadFailed, useHistoryRead } from "../reads";
import { useApp, useAppearance, useMachineWord } from "../state";
import { lastOnly } from "../heatWords";
import { FansCard, type FansStyle } from "./overview/FansCard";
import { Grid, type Mode } from "./overview/Grid";
import { COLS, KINDS, SIZE_LABEL, kindTitle, addCell, arrange, cellsFor, defaultWidget, dragFlow, kindOf, orderOf, phoneOrder, presetCells, presetOf, resizeFlow, showsSmall, sizeLabel, stepTarget, syncLayouts, update, type Bp, type Dir, type Kind, type SizeName, type Tone, type Widget } from "./overview/layout";
import { Gallery, type Point } from "./overview/Gallery";
import { DashOptions, ResetConfirm, WidgetOptions, type Place } from "./overview/Options";
import { DayByDay } from "./overview/DayByDay";
import { Popover } from "./overview/Popover";
import { TempsCard, type TempsStyle } from "./overview/TempsCard";
import { dashboardKey, useDashboard, useDashboardOwner } from "./overview/useDashboard";
import { WeekCard, type PlayStyle } from "./overview/WeekCard";
import { ChangesWidget, DriversWidget, DrivesWidget, EventsWidget, GamesWidget, LogsWidget, ManualsWidget, SafetyWidget, TrendWidget, UpgradeWidget } from "./overview/more";
import { AsksWidget, HealthWidget, LiveWidget, ModelWidget, PCWidget, PartsWidget, StorageWidget, TodoWidget, sourceItems, type TileBox } from "./overview/widgets";
import { focusSection } from "./settings/sections";
import { HomeTitle } from "./overview/Readout";
import { UnderWay } from "./tuning/UnderWay";
import { openGuides } from "../components/Guided";
import { PickContext, type HomePick } from "./overview/PCStage";

/** A temperatures tile narrower than this, in pixels, names its rows under the chart rather than beside it. */
const NARROW_TEMPS = 360;

const Pulse = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12h4l2.5-6 5 12 2.5-6h4" /></svg>;
const Bubble = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 18.5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8.5z" /></svg>;
const Sliders = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></svg>;

const GAPS = { tight: 8, normal: 16, roomy: 24 } as const;
/** How long the Undo note stays after a change. */
const UNDO_FOR = 6000;
/** How long the Undo note takes to fade out. */
const NOTE_OUT = 160;

/** Heat and exploded views for the 3D PC. They belong to this page, so leaving it puts the shared scene back. */
function useHeroViews() {
  const [heat, setHeat] = useState(false);
  const [exploded, setExploded] = useState(false);
  useEffect(() => { getStage().scene.setHeat(heat); }, [heat]);
  useEffect(() => { getStage().scene.setExploded(exploded); }, [exploded]);
  useEffect(() => () => { const { scene } = getStage(); scene.setHeat(false); scene.setExploded(false); }, []);
  return useMemo(() => ({ heat, exploded, toggleHeat: () => setHeat((v) => !v), toggleExploded: () => setExploded((v) => !v) }), [heat, exploded]);
}

/** The home charts from the last week of history, in the viewer's local days. Null while history loads. */
function useWeekInsights(pc: PC, points: HistoryPoint[] | null) {
  // The PC object is replaced on every live reading, so the memo keys on the fields the charts read.
  const { kind } = pc;
  const cpu = pc.parts?.cpu?.limit, gpu = pc.parts?.gpu?.limit, cpuName = pc.parts?.cpu?.name, gpuGuess = pc.parts?.gpu?.limitGuess;
  return useMemo(() => {
    if (!points) return null;
    const ctx = insightContext({ kind, parts: { cpu: { limit: cpu, name: cpuName }, gpu: { limit: gpu, limitGuess: gpuGuess } } });
    // The play widget counts the whole day from 6 AM, or only the evenings from 6 PM, as the person picks.
    return { recorded: points.length > 0, temps: weekTemps(points, ctx), evenings: weekEvenings(points, ctx), days: weekEvenings(points, ctx, 6), fans: fanTrend(points, ctx, 28) };
  }, [points, kind, cpu, gpu, cpuName, gpuGuess]);
}

/**
 * The grid cell a widget held at a point would land in: under the pointer, centred on it across. Null over the phone's
 * list, or once the pointer is well away from the grid.
 */
function cellAt(id: string, at: Point) {
  const el = document.querySelector<HTMLElement>(".f-home .dash");
  const n = Number(el?.dataset.cols);
  if (!el || !(n > 1)) return null;
  const r = el.getBoundingClientRect(), z = el.offsetWidth ? r.width / el.offsetWidth : 1;
  const row = parseFloat(el.style.getPropertyValue("--row")) || 80, g = parseFloat(el.style.getPropertyValue("--dgap")) || 24;
  const lx = (at.x - r.left) / z, ly = (at.y - r.top) / z;
  if (lx < -32 || lx > el.offsetWidth + 32 || ly < -120 || ly > el.offsetHeight + 320) return null;
  const kind = kindOf(id);
  const [w] = presetCells(kind, KINDS[kind].size, n);
  const colW = (el.offsetWidth - g * (n - 1)) / n;
  return { x: Math.max(0, Math.min(n - w, Math.round(lx / (colW + g) - w / 2))), y: Math.max(0, Math.floor(ly / (row + g))) };
}

const fine = () => typeof matchMedia !== "function" || matchMedia("(pointer: fine)").matches;

type Panel = { type: "widget"; id: string; at: HTMLElement } | { type: "add" | "dash" | "reset"; at: HTMLElement } | null;

const TONE_SAID: Record<Tone | "default", string> = { light: "Every widget is now light.", dark: "Every widget is now dark.", default: "Every widget is back to its first tone." };

/** What an options change did, in a few words for the Undo note. */
function saidFor(w: Widget, patch: Partial<Widget>, ctx: Parameters<typeof sourceItems>[1], word: string) {
  const meta = { ...KINDS[w.kind], title: kindTitle(w.kind, word) };
  if (patch.style) return `${meta.title} now shows ${meta.styles.find(([s]) => s === patch.style)?.[1] ?? patch.style}.`;
  if (patch.tone) return `${meta.title} is now ${patch.tone}.`;
  if (patch.frame) return `${meta.title} now ${patch.frame === "tile" ? "sits on a tile" : "sits open on the page"}.`;
  const key = patch.opts && Object.keys(patch.opts).find((k) => JSON.stringify(patch.opts![k]) !== JSON.stringify(w.opts[k]));
  const def = key ? meta.options.find((o) => o.key === key) : undefined;
  if (!def || !patch.opts) return `${meta.title} changed.`;
  const v = patch.opts[def.key];
  if (def.type === "toggle") return `${meta.title}: ${def.label.toLowerCase()} ${v ? "on" : "off"}.`;
  if (def.type === "choice") return `${meta.title}: ${def.label.toLowerCase()}, ${def.choices.find(([c]) => c === v)?.[1].toLowerCase() ?? v}.`;
  const before = (w.opts[def.key] as string[]) ?? [], after = (v as string[]) ?? [];
  const id = after.find((x) => !before.includes(x)) ?? before.find((x) => !after.includes(x));
  const name = sourceItems(def.source, ctx).find(([x]) => x === id)?.[1] ?? id;
  return `${meta.title}: ${name} ${after.includes(id ?? "") ? "hidden" : "shown"}.`;
}

/** The widgets drawn from the week's history. */
const ON_WEEK = new Set<string>(["pc", "week", "temps", "fans", "evenings", "games"]);

export function Overview() {
  const { pc, data, go } = useApp();
  const look = useAppearance();
  const word = useMachineWord();
  const views = useHeroViews();
  // What's picked on the 3D PC, shared by its pins, its card, its ruler and the Things to look at list.
  const [pick, setPick] = useState<HomePick>({ issue: null, part: null, lit: false });
  const picked = useMemo(() => ({ pick, setPick }), [pick]);
  const { points, read } = useHistoryRead("7d");
  // The week couldn't be read, which isn't a PC Rig is still learning: the cards that show it say so.
  const unread = read.state === "failed" ? read : undefined;
  const week = useWeekInsights(pc, points);
  const board = useDashboard(dashboardKey(useDashboardOwner(data.account?.id, pc.id, data.pcs.length > 0)));
  const { dash } = board;
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [said, setSaid] = useState("");
  const [mode, setMode] = useState<Mode>("lg");
  const [undoNote, setUndoNote] = useState<{ text: string; n: number } | null>(null);
  /** The pointer or the keyboard is on the note, so it stays until they leave it. */
  const [holding, setHolding] = useState(false);
  /** A widget dragged in from the library, and the cell it would land in. */
  const [incoming, setIncoming] = useState<{ id: string; x: number; y: number } | null>(null);
  /** The widgets just added, which the page shows and lights up for a moment once the library closes. */
  const [fresh, setFresh] = useState<{ ids: string[]; n: number } | null>(null);
  const addedNow = useRef<string[]>([]);
  const shown = useMemo(() => dash.widgets.filter((w) => !w.hidden), [dash.widgets]);
  const hidden = dash.widgets.filter((w) => w.hidden);
  const cells = useMemo(() => ({ lg: cellsFor(dash, "lg"), md: cellsFor(dash, "md") }), [dash]);
  const phone = useMemo(() => phoneOrder(dash), [dash]);
  const titleOf = useCallback((w: Widget) => kindTitle(w.kind, word), [word]);
  const close = useCallback(() => setPanel(null), []);
  const announce = useCallback((text: string) => setSaid(text), []);
  /** Says what changed, and offers to take it back for a few seconds. */
  const changed = useCallback((text: string) => { setSaid(text); setUndoNote((u) => ({ text, n: (u?.n ?? 0) + 1 })); }, []);
  useEffect(() => {
    if (!undoNote || holding) return;
    const t = setTimeout(() => setUndoNote(null), UNDO_FOR);
    return () => clearTimeout(t);
  }, [undoNote, holding]);
  useEffect(() => { if (!undoNote) setHolding(false); }, [undoNote]);
  // The note on screen, which stays a moment after its time is up, or after Undo, to fade out rather than vanish.
  const [note, setNote] = useState(undoNote);
  if (undoNote && undoNote !== note) setNote(undoNote);
  const leaving = !undoNote && !!note;
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setNote(null), reducedMotion() ? 0 : NOTE_OUT);
    return () => clearTimeout(t);
  }, [leaving]);
  const undo = useCallback(() => {
    setUndoNote(null);
    setSaid(board.undo() ? "Undone." : "Nothing to undo.");
  }, [board.undo]);

  const list = mode === "phone";
  const bpNow: Bp = mode === "md" ? "md" : "lg";

  // The questions to ask show once: in their own widget when it is on Home, otherwise under Things to look at.
  const asksShown = shown.some((w) => w.kind === "asks");
  const render = useCallback((w: Widget, box: TileBox) => {
    const props = { style: w.style, opts: w.opts, box, editing };
    const compact = showsSmall(w.kind, box);
    const o = w.opts;
    switch (w.kind as Kind) {
      case "model": return <ModelWidget {...props} views={views} />;
      case "pc": return <PCWidget {...props} points={points} unread={!!unread} />;
      case "health": return <HealthWidget {...props} />;
      case "todo": return <TodoWidget {...props} asks={!asksShown} />;
      case "asks": return <AsksWidget {...props} />;
      case "storage": return <StorageWidget {...props} />;
      case "live": return <LiveWidget {...props} />;
      case "parts": return <PartsWidget {...props} />;
      case "trend": return <TrendWidget {...props} />;
      case "drives": return <DrivesWidget {...props} />;
      case "changes": return <ChangesWidget {...props} />;
      case "events": return <EventsWidget {...props} />;
      case "games": return <GamesWidget {...props} />;
      case "upgrade": return <UpgradeWidget {...props} />;
      case "drivers": return <DriversWidget {...props} />;
      case "logs": return <LogsWidget {...props} />;
      case "manuals": return <ManualsWidget {...props} />;
      case "safety": return <SafetyWidget {...props} />;
      case "week": return (
        <DayByDay unread={unread}
          temps={week?.temps ?? null} week={week?.days ?? null} name={pc.name} kind={pc.kind} days={Number(o.days)} compact={compact}
          games={o.games !== false} figure={o.figure !== false} summary={o.summary !== false}
        />
      );
      case "temps": return (
        <TempsCard unread={unread}
          temps={week?.temps ?? null} name={pc.name} kind={pc.kind} style={w.style as TempsStyle} days={Number(o.days)} compact={compact}
          limits={{ cpu: pc.parts?.cpu?.limit, gpu: pc.parts?.gpu?.limit }} limitGuess={pc.parts?.gpu?.limitGuess}
          show={{ idle: o.idle !== false, typical: o.typical !== false, peak: o.peak !== false }} figure={o.figure !== false} names={o.legend !== false}
          narrow={box.px < NARROW_TEMPS}
        />
      );
      case "fans": return (
        <FansCard unread={unread}
          fans={pc.fans} trend={week?.fans ?? null} style={w.style as FansStyle} days={Number(o.span)} compact={compact}
          live={o.live !== false} last={lastOnly(pc)} top={o.legend !== false} off={Array.isArray(o.off) ? o.off : []} word={word}
        />
      );
      case "evenings": return (
        <WeekCard unread={unread}
          week={(o.hours === "evening" ? week?.evenings : week?.days) ?? null} recorded={week?.recorded ?? false} name={pc.name}
          style={w.style as PlayStyle} days={Number(o.days)} compact={compact}
          background={o.background !== false} total={o.total !== false}
        />
      );
    }
  }, [editing, views, week, points, unread, pc.name, pc.fans, pc.pausedSince, pc.online, asksShown]);

  // While a widget is held over the grid it shows where it would land, and the others make room, before anything is saved.
  const view = useMemo(() => {
    const w = incoming && dash.widgets.find((x) => x.id === incoming.id && x.hidden);
    if (!incoming || !w) return { widgets: shown, cells };
    const n = COLS[bpNow];
    return { widgets: [...shown, { ...w, hidden: false }], cells: { ...cells, [bpNow]: dragFlow(addCell(cells[bpNow], w.id, n), w.id, incoming.x, incoming.y, n) } };
  }, [incoming, dash.widgets, shown, cells, bpNow]);
  const hover = useCallback((id: string, at: Point | null) => {
    const c = at && cellAt(id, at);
    setIncoming((prev) => (!c ? null : prev && prev.id === id && prev.x === c.x && prev.y === c.y ? prev : { id, ...c }));
  }, []);
  const added = (id: string) => { addedNow.current.push(id); setPanel(null); changed(`${kindTitle(kindOf(id), word)} added.`); };
  const addAt = (id: string, at: Point | null) => {
    const c = at && cellAt(id, at);
    setIncoming(null);
    if (!c) return false;
    const n = COLS[bpNow];
    board.change((d) => arrange(syncLayouts({ ...d, widgets: update(d.widgets, id, { hidden: false }) }), bpNow, dragFlow(addCell(cellsFor(d, bpNow), id, n), id, c.x, c.y, n)));
    added(id);
    return true;
  };
  // Adding with the button keeps the library open for the next one, and puts the widget at the end of Home, behind it.
  // Once the library closes, what was added comes into view and lights up.
  useEffect(() => {
    if (panel?.type === "add" || !addedNow.current.length) return;
    setFresh({ ids: addedNow.current, n: Date.now() });
    addedNow.current = [];
  }, [panel?.type]);
  // The widgets just added light up, and the last of them comes into view and takes focus, so the keyboard carries on from it.
  useEffect(() => {
    if (!fresh) return;
    let t2 = 0;
    const t = window.setTimeout(() => {
      const items = fresh.ids.flatMap((id) => document.querySelector<HTMLElement>(`.f-home .dg[data-id="${id}"]`) ?? []);
      const last = items[items.length - 1];
      if (!last) return;
      last.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
      last.querySelector<HTMLElement>(".dw")?.focus({ preventScroll: true });
      for (const item of items) item.dataset.fresh = "";
      t2 = window.setTimeout(() => { for (const item of items) delete item.dataset.fresh; }, 1600);
    }, 80);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [fresh]);
  // Finishing puts focus back without scrolling: on the widget it was finished from (its handle, the one part of it that
  // takes focus outside customizing), or on Customize Home.
  const refocus = useRef<string | null | undefined>(undefined);
  const done = (from?: string) => { refocus.current = from ?? null; setEditing(false); setPanel(null); announce("Done customizing. Your layout is saved."); };
  // On a phone the list opens up for each tile's buttons when customizing starts, so the tile that was pressed, or the first
  // one on screen, is measured first and the page scrolls by however far it moved, keeping it under the finger.
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const edit = (id?: string, held?: string) => {
    if (list) {
      const tiles = [...document.querySelectorAll<HTMLElement>(".dash .dg")];
      const el = tiles.find((t) => t.dataset.id === (held ?? id)) ?? tiles.find((t) => t.getBoundingClientRect().bottom > 0);
      anchor.current = el ? { id: el.dataset.id!, top: el.getBoundingClientRect().top } : null;
    }
    setEditing(true);
    announce(list ? "Customizing Home. Use the up and down buttons on a widget, or the arrow keys, to change the order." : "Customizing Home. Drag a widget or use the arrow keys to move it.");
    if (id) requestAnimationFrame(() => document.querySelector<HTMLElement>(`.dw[data-kind="${id}"]`)?.focus({ preventScroll: true }));
    // The greeting's Customize button goes out of sight under the bar, so focus moves onto the bar.
    else if (document.activeElement?.id === "f-customize") requestAnimationFrame(() => document.querySelector<HTMLElement>(".dash-bar-tools .dbtn")?.focus({ preventScroll: true }));
  };
  useLayoutEffect(() => {
    const a = anchor.current, from = refocus.current;
    anchor.current = null;
    refocus.current = undefined;
    if (editing && a) {
      const el = document.querySelector<HTMLElement>(`.dash .dg[data-id="${a.id}"]`);
      const by = el ? el.getBoundingClientRect().top - a.top : 0;
      if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: "instant" });
    }
    if (!editing && from !== undefined) {
      const tile = from ? document.querySelector<HTMLElement>(`.dash .dg[data-id="${from}"] .dw-grip`) : null;
      (tile ?? document.getElementById("f-customize"))?.focus({ preventScroll: true });
    }
  }, [editing]);
  const hide = (id: string) => {
    const w = shown.find((x) => x.id === id);
    board.hide(id);
    if (panel?.type === "widget") close();
    if (w) changed(`${titleOf(w)} hidden. Add it back from Add widget.`);
  };

  // Escape finishes and Ctrl or Command Z undoes, from anywhere on the page while customizing.
  const keys = useRef({ panel, done, undo });
  keys.current = { panel, done, undo };
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable='true']");
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); keys.current.undo(); }
      else if (e.key === "Escape" && !keys.current.panel) { e.preventDefault(); keys.current.done(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing]);
  const setTones = (tone: Tone | "default") => {
    board.change((d) => ({ ...d, widgets: d.widgets.map((w) => ({ ...w, tone: tone === "default" ? defaultWidget(w.kind).tone : tone })) }));
    changed(TONE_SAID[tone]);
  };

  // A panel stays with what opened it. When that control goes (the empty Home's Add widget button once a widget is back),
  // the panel moves to the same control on the customize bar, or to the tile's own options button, or closes.
  const barAdd = useRef<HTMLButtonElement>(null), barLayout = useRef<HTMLButtonElement>(null), barReset = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!panel || panel.at.isConnected) return;
    const next = panel.type === "widget"
      ? document.querySelector<HTMLElement>(`.dg[data-id="${panel.id}"] .dw-opt`)
      : { add: barAdd, dash: barLayout, reset: barReset }[panel.type].current;
    setPanel(next ? { ...panel, at: next } : null);
  });
  /** The bar's buttons open their panel, and shut it when pressed again. */
  const toggle = (type: "add" | "dash" | "reset", at: HTMLElement) => setPanel((p) => (p?.type === type ? null : { type, at }));
  const current = panel?.type === "widget" ? shown.find((w) => w.id === panel.id) : undefined;

  // On a grid, a widget's options also size and move it, so dragging is never the only way.
  const placeOf = (w: Widget): Place | undefined => {
    if (list) return undefined;
    const bp: Bp = mode === "md" ? "md" : "lg", n = COLS[bp], now = cells[bp];
    const me = now.find((c) => c.i === w.id);
    if (!me) return undefined;
    const title = titleOf(w);
    return {
      size: presetOf(w.kind, me.w, me.h, n) ?? "",
      sizes: (Object.keys(KINDS[w.kind].sizes) as SizeName[]).map((k) => [k, SIZE_LABEL[k]]),
      onSize: (k) => {
        const [pw, ph] = presetCells(w.kind, k as SizeName, n);
        board.setCells(bp, resizeFlow(now, w.id, pw, ph, n));
        changed(`${title} is now ${SIZE_LABEL[k as SizeName]}.`);
      },
      canMove: (dir: Dir) => {
        const to = stepTarget(now, w.id, dir, n);
        const next = to && dragFlow(now, w.id, to.x, to.y, n);
        return !!next && next.some((c) => { const o = now.find((x) => x.i === c.i); return !o || o.x !== c.x || o.y !== c.y || o.w !== c.w || o.h !== c.h; });
      },
      onMove: (dir: Dir) => {
        const to = stepTarget(now, w.id, dir, n);
        const next = to && dragFlow(now, w.id, to.x, to.y, n);
        if (!next) { announce(`${title} can't move further ${dir}.`); return; }
        const order = orderOf(next), got = next.find((c) => c.i === w.id)!;
        board.setCells(bp, next);
        changed(`${title} moved to place ${order.indexOf(w.id) + 1} of ${order.length}.${got.w !== me.w ? ` It's now ${sizeLabel(w.kind, got.w, got.h, n)}.` : ""}`);
      },
    };
  };

  return (
    <PickContext.Provider value={picked}>
    <div className="page f-home" data-density={look.density} data-editing={editing || undefined}>
      {/* While customizing, the bar takes the greeting's place at the top and stays there as the page scrolls. */}
      {editing && (
        <div className="dash-top">
          <div className="dash-bar" role="toolbar" aria-label="Customize Home">
            <p><b>Customizing Home</b><span>{list ? "Use the arrows on a widget to move it up or down." : "Drag to move, pull an edge to resize."}</span></p>
            <div className="dash-bar-tools">
              <button type="button" ref={barAdd} className="dbtn" aria-haspopup="dialog" aria-expanded={panel?.type === "add"} onClick={(e) => toggle("add", e.currentTarget)}>Add widget{hidden.length > 0 && <em>{hidden.length}</em>}</button>
              <button type="button" ref={barLayout} className="dbtn" aria-haspopup="dialog" aria-expanded={panel?.type === "dash"} onClick={(e) => toggle("dash", e.currentTarget)}>Layout</button>
              {/* Undo stays here after the note has gone, for touch, where there's no Ctrl Z. */}
              <button type="button" className="dbtn" disabled={!board.canUndo} onClick={undo}>Undo</button>
              <button type="button" ref={barReset} className="dbtn" aria-haspopup="dialog" aria-expanded={panel?.type === "reset"} onClick={(e) => toggle("reset", e.currentTarget)}>Reset…</button>
            </div>
            <button type="button" className="dbtn primary" onClick={() => done()}>Done</button>
          </div>
        </div>
      )}
      {/* The bar: the greeting and the verdict at the left; at the right, one even row of actions ending in the quick
          check, the one filled button, at the right edge. */}
      <header className="page-head f-head">
        <HomeTitle />
        <div className="f-head-tools" role="group" aria-label="Home">
          <button type="button" className="f-act" onClick={() => go("chat")}><Bubble /><span>Ask</span></button>
          <button type="button" id="f-customize" className="f-act f-custom" aria-label="Customize Home" title="Customize Home" aria-pressed={editing} onClick={() => (editing ? done() : edit())}><Sliders /><span>Customize</span></button>
          <button type="button" className="f-act primary" aria-haspopup="dialog" onClick={openGuides}><Pulse /><span>What's wrong?</span></button>
        </div>
      </header>
      <UnderWay />

      {/* The widgets go on showing the week as it was last read, so it's said once, over all of them. */}
      {read.state === "read" && shown.some((w) => ON_WEEK.has(w.kind)) && <ReadFailed read={read} what="this week's history" />}
      {shown.length ? (
        <Grid
          widgets={view.widgets} cells={view.cells} phone={phone} incoming={incoming?.id} editing={editing} compact={look.density === "compact"} gap={GAPS[dash.spacing]}
          titleOf={titleOf} render={render} announce={announce} onEdit={edit} onDone={done} onMode={setMode}
          onCells={(bp, next, text) => { board.setCells(bp, next); changed(text); }}
          onPhone={(order, text) => { board.setPhone(order); changed(text); }}
          onHide={hide}
          onOptions={(id, at) => setPanel({ type: "widget", id, at })}
        />
      ) : (
        <div className="dash-empty">
          <p>Home is empty. Add a widget to see {pc.name} here again.</p>
          <button type="button" className="dbtn primary" onClick={(e) => { setEditing(true); setPanel({ type: "add", at: e.currentTarget }); }}>Add widget</button>
        </div>
      )}

      <p id="dash-keys" className="sr-only">Arrow keys move this widget. Shift and arrow keys resize it. Delete hides it. Enter or Escape finishes.</p>
      <div className="sr-only" aria-live="polite">{said}</div>

      {/* Floats over the bottom of the window and takes no room, so customizing never moves the page. */}
      <div className="dash-dock">
        <div className="dash-dock-in">
          {note && (
            <div
              className="dash-toast" key={note.n} data-leaving={leaving ? "" : undefined}
              onPointerEnter={() => setHolding(true)} onPointerLeave={() => setHolding(false)}
              onFocus={() => setHolding(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHolding(false); }}
            >
              <span>{note.text}</span>
              <button type="button" onClick={undo}>Undo</button>
            </div>
          )}
        </div>
      </div>

      {current && panel?.type === "widget" && (
        <Popover anchor={panel.at} label={`${titleOf(current)} options`} onClose={close}>
          <WidgetOptions
            w={current}
            place={placeOf(current)}
            onChange={(patch) => {
              const text = saidFor(current, patch, { pc }, word);
              board.setWidget(current.id, patch);
              changed(text);
            }}
          />
        </Popover>
      )}
      {panel?.type === "add" && (
        <Gallery
          hidden={hidden} render={render} canDrag={!list && shown.length > 0 && fine()} from={panel.at}
          onClose={close} onHover={hover} onDrop={addAt}
          onAdd={(id) => { board.add(id); addedNow.current.push(id); changed(`${kindTitle(kindOf(id), word)} added.`); }}
        />
      )}
      {panel?.type === "dash" && (
        <Popover anchor={panel.at} label="Home layout" onClose={close}>
          <DashOptions
            dash={dash} onTone={setTones}
            onSpacing={(spacing) => { board.change((d) => ({ ...d, spacing })); changed(`Spacing is now ${spacing}.`); }}
            onAppearance={() => { close(); setEditing(false); focusSection("appearance"); go("settings"); }}
          />
        </Popover>
      )}
      {panel?.type === "reset" && (
        <Popover anchor={panel.at} label="Reset Home?" onClose={close} width={340}>
          <ResetConfirm onCancel={close} onReset={() => { board.reset(); close(); changed("Home is back to how it started."); }} />
        </Popover>
      )}
    </div>
    </PickContext.Provider>
  );
}
