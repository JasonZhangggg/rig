import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { manualPageFor, type BoardItem, type HeatSpot, type SlotUse, type UsageGroup } from "@rig/core";
import { reducedMotion } from "../../appearance";
import { Close } from "../../components/common";
import { useManuals } from "../../manuals/useManuals";
import { openManual } from "../../manuals/viewerState";
import { useActions, useData, useStillPC, useTemp } from "../../state";
import { askAboutSlot, boardStage, useBoardFocused, useBoardPointed, useBoardShape } from "./boardStage";
import { describe, useBoardHeat, useUsage } from "./BoardView";
import { heatLevel } from "../../heat";
import { useTip, type TipContent } from "../../components/Tip";

const stateName: Record<SlotUse["state"], string> = { used: "in use", free: "free", unknown: "Rig can't see it" };
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** A slot's card: its name, then what's in it, or whether it's free. */
function slotTip(s: SlotUse, bySlot: boolean): TipContent {
  if (!bySlot) return { title: s.label, note: "Rig can't tell which of these is in use" };
  if (s.state === "used" && s.what) return { title: s.label, rows: [{ name: "In use", value: s.what }] };
  return { title: s.label, note: cap(stateName[s.state]) };
}

/** What a header on the board is for, in a word, before the code printed beside it ("Front USB (JUSB3)"). */
const headerWords: [RegExp, string][] = [[/USB/, "Front USB"], [/audio/i, "Audio"], [/RGB/, "Lights"], [/front panel/i, "Power button"], [/speaker/i, "Speaker"]];
const kindWord = (label: string) => headerWords.find(([r]) => r.test(label))?.[1];

/** How near the drawing's positions are, in a person's words, from where Rig got them. */
function whereFrom(from: string) {
  const page = /page (\d+) of the manual/.exec(from)?.[1];
  if (page) return `Positions are read from page ${page} of the manual.`;
  if (/typical/i.test(from)) return "Positions are a typical board's, so yours may differ.";
  return "Positions on the drawing are close, not exact.";
}

/**
 * One kind of slot, port or plug as a row that folds: its name and count with the slots under it always in view, and
 * the sentence about them on opening. Shared by the board's Slots tab and the graphics card's Ports tab.
 */
export function Fold({ id, title, count, open, onToggle, lit, onEnter, onLeave, cells, children }: {
  id: string; title: string; count?: ReactNode; open?: boolean; onToggle?: () => void; lit?: boolean;
  onEnter?: () => void; onLeave?: () => void; cells?: ReactNode; children?: ReactNode;
}) {
  // A group with nothing more to say is a plain heading: no button, no chevron.
  if (!children) {
    return (
      <li id={id} className={`bu-group${lit ? " is-lit" : ""}`} onPointerEnter={onEnter} onPointerLeave={onLeave}>
        <div className="bu-head"><h3 className="bu-h">{title}</h3>{count}</div>
        {cells}
      </li>
    );
  }
  return (
    <li id={id} className={`bu-group${lit ? " is-lit" : ""}${open ? " is-open" : ""}`} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      {/* The heading's button is the group's name; it reaches across the whole head, so a click on the count folds it too. */}
      <div className="bu-head">
        <h3 className="bu-h"><button type="button" className="bu-toggle" aria-expanded={!!open} aria-controls={`${id}-more`} onClick={onToggle}>{title}</button></h3>
        {count}
        <svg className="bu-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>
      {cells}
      <div id={`${id}-more`} className="bu-more" hidden={!open}>{children}</div>
    </li>
  );
}

/** Brings a picked row into view without moving the page more than it must. */
export function revealRow(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }));
}

/**
 * Which slots, ports and headers on the motherboard are in use, group by group, from what Windows reports. The first
 * two groups start open. Pointing at a group or a slot lights it on the board; clicking a slot zooms the board to it;
 * clicking something on the board opens its row and brings it into view.
 */
export function BoardUsage() {
  const board = useBoardShape();
  const groups = useUsage(board);
  const heat = useBoardHeat(board);
  const pointed = useBoardPointed();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  useEffect(() => boardStage.onPick((sid) => {
    const g = groups.find((x) => x.slots.some((s) => s.id === sid));
    if (!g) return;
    setToggled((t) => ({ ...t, [g.key]: true }));
    revealRow(`bu-${g.key}`);
  }), [groups]);
  if (!groups.length) return <p className="muted">Rig shows what's plugged into the board once the Rig app on this PC sends its parts.</p>;
  return (
    <div className="bu">
      <ul className="bu-groups" aria-label="Slots and headers">
        {heat.length > 0 && <Heat heat={heat} pointed={pointed} />}
        {groups.map((g, i) => <Group key={g.key} g={g} items={board.items} pointed={pointed} open={toggled[g.key] ?? i < 2} onToggle={() => setToggled((t) => ({ ...t, [g.key]: !(t[g.key] ?? i < 2) }))} />)}
      </ul>
      <p className="bu-legend faint" aria-hidden="true"><i className="is-used" />In use<i className="is-free" />Free<i className="is-unknown" />Rig can't see</p>
      <p className="faint bu-from">Windows doesn't always say which slot a part is in. {whereFrom(board.layoutFrom)}</p>
    </div>
  );
}

function Group({ g, items: all, pointed, open, onToggle }: { g: UsageGroup; items: readonly BoardItem[]; pointed: string | null; open: boolean; onToggle: () => void }) {
  const ids = g.slots.map((s) => s.id);
  const t = useTip();
  const focused = useBoardFocused();
  const picked = g.slots.find((s) => s.id === focused);
  const pickedItem = picked && all.find((i) => i.id === picked.id);
  const lit = pointed != null && ids.includes(pointed);
  const items = g.bySlot ? g.slots.filter((s) => s.state === "used" && s.what && g.key !== "power") : [];
  const count = g.used !== undefined && g.total !== undefined
    ? <span className="num bu-count">{g.used} of {g.total}{g.key === "fan" ? " spinning" : " in use"}</span>
    : g.used !== undefined ? <span className="num bu-count">{g.used} in use</span>
    : g.slots.every((s) => s.state === "unknown") ? <span className="bu-count faint">Windows can't see these</span> : null;
  return (
    <Fold id={`bu-${g.key}`} title={g.title} count={count} open={open} onToggle={onToggle} lit={lit}
      onEnter={() => boardStage.hover(ids)} onLeave={() => boardStage.hover([])}
      cells={g.slots.length > 0 && (
        <div className="bu-cells">
          {g.slots.map((s) => {
            const tip = t.on(slotTip(s, !!g.bySlot));
            return (
              <button key={s.id} type="button" className={`bu-cell is-${g.bySlot ? s.state : "unknown"}${pointed === s.id ? " is-lit" : ""}`}
                aria-label={`${s.label}${s.name && s.name !== s.label ? ` (${s.name})` : ""}: ${g.bySlot ? stateName[s.state] : "Rig can't tell which"}${s.what ? `, ${s.what}` : ""}. Show on the board`}
                onPointerEnter={(e) => { boardStage.hover([s.id]); tip.onPointerEnter(e); }} onPointerLeave={(e) => { boardStage.hover(ids); tip.onPointerLeave(e); }}
                onPointerDown={tip.onPointerDown}
                onFocus={(e) => { boardStage.hover([s.id]); tip.onFocus(e); }} onBlur={() => { boardStage.hover([]); tip.onBlur(); }}
                onClick={() => boardStage.focus(s.id)}>
                {g.key === "headers" && kindWord(s.label) ? <>{kindWord(s.label)} ({s.name})</> : s.name || s.label}
              </button>
            );
          })}
          {t.node}
          {pickedItem && <SlotCard key={pickedItem.id} item={pickedItem} use={picked} />}
        </div>
      )}>
      {items.length > 0 && <ul className="bu-items">{items.map((s) => <li key={s.id}><b>{s.name}</b><span>{s.what}</span></li>)}</ul>}
      {g.drives?.length ? <ul className="bu-items is-plain">{g.drives.map((d, i) => <li key={i}><span>{d}</span></li>)}</ul> : null}
      <p className="bu-note">{g.note}</p>
    </Fold>
  );
}

/** The slot or header picked on the board or in the list: what's in it, its manual page, and a box to ask about it. */
function SlotCard({ item, use }: { item: BoardItem; use: SlotUse }) {
  const { ask, set } = useActions();
  const { answering } = useData("answering");
  const pc = useStillPC();
  const { manuals } = useManuals();
  const [q, setQ] = useState("");
  const manual = manuals?.find((m) => m.kind === "motherboard");
  const page = manual?.indexed ? manualPageFor(item, manual.diagrams) : undefined;
  const d = describe(item, use, pc);
  const name = item.name || item.label;
  const send = (e: FormEvent) => {
    e.preventDefault();
    askAboutSlot(ask, item, q.trim() || "What plugs in here, and how?");
  };
  return (
    <section className="bu-slot" aria-label={d.code ? `${d.title} (${d.code})` : d.title}>
      <div className="bu-slot-head">
        <b>{d.title}{d.code && <small>{d.code}</small>}</b>
        <button type="button" className="bu-slot-close" onClick={() => boardStage.reset()} aria-label="Close"><Close size={16} /></button>
      </div>
      {d.lines.map((l) => <p key={l} className="bu-note">{l}</p>)}
      {manual && page && <button type="button" className="f-link bu-slot-page" onClick={() => openManual(manual.id, page.page)}>Manual page {page.page}: {page.label}</button>}
      {manuals && !manual && <button type="button" className="f-link bu-slot-page" onClick={() => set({ tab: "manual" })}>Add the board's manual</button>}
      <form className="bu-ask" onSubmit={send}>
        <label className="bu-ask-box">
          <span className="bu-chip">{name}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What plugs in here?" aria-label={`Ask about ${name}`} />
        </label>
        <button type="submit" className="btn sm" disabled={answering}>Ask</button>
      </form>
    </section>
  );
}

/** How near its limit a spot runs, in a few words: calm unless it's worth a look. */
function warmWords(level: number) {
  return level >= 0.75 ? "Near its limit" : level > 0 ? "Warm, within its limit" : "Well within its limit";
}

/**
 * The board's warm spots as one row of cells: the socket, the power delivery and the chipset with their temperatures
 * now. Pointing at a cell lights its heatsink on the board, where a warm one glows. The count stays quiet until one runs warm.
 */
function Heat({ heat, pointed }: { heat: HeatSpot[]; pointed: string | null }) {
  const t = useTip();
  const temp = useTemp();
  const ids = heat.flatMap((h) => h.items);
  const levels = heat.map((h) => heatLevel(h.temp, h.limit));
  const warm = heat.filter((_, i) => levels[i] >= 0.5);
  const count = warm.length
    ? <span className="bu-count is-warm">{warm.map((h) => h.short).join(", ")} running warm</span>
    : <span className="bu-count faint">Normal</span>;
  return (
    <Fold id="bu-heat" title="Heat" count={count} lit={pointed != null && ids.includes(pointed)}
      onEnter={() => boardStage.hover(ids)} onLeave={() => boardStage.hover([])}
      cells={
        <div className="bu-cells">
          {heat.map((h, i) => {
            const tip = t.on({ title: h.label, note: warmWords(levels[i]) });
            const show = h.items.length > 0;
            return (
              <button key={h.key} type="button" className={`bu-cell is-heat${levels[i] >= 0.5 ? " is-warm" : ""}${show && h.items.includes(pointed ?? "") ? " is-lit" : ""}`}
                aria-label={`${h.label}: ${temp(h.temp)}, ${warmWords(levels[i]).toLowerCase()}.${show ? " Show on the board" : ""}`}
                onPointerEnter={(e) => { boardStage.hover(h.items); tip.onPointerEnter(e); }} onPointerLeave={(e) => { boardStage.hover(ids); tip.onPointerLeave(e); }}
                onPointerDown={tip.onPointerDown}
                onFocus={(e) => { boardStage.hover(h.items); tip.onFocus(e); }} onBlur={() => { boardStage.hover([]); tip.onBlur(); }}
                onClick={() => { if (show) boardStage.focus(h.items[0]); }}>
                {h.short} <span className="num">{temp(h.temp, { mark: "degree" })}</span>
              </button>
            );
          })}
          {t.node}
        </div>
      } />
  );
}
