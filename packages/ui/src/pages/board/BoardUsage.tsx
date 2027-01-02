import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { byUse, laneSpeed, manualPageFor, planKinds, planUpgrade, rearPanel, specLine, sharesOf, type BoardCheck, type BoardItem, type BoardShape, type DriveRow, type HeatSpot, type PlanKind, type RearPortUse, type SlotUse, type UsageGroup } from "@rig/core";
import { reducedMotion } from "../../appearance";
import { Close } from "../../components/common";
import { useManuals } from "../../manuals/useManuals";
import { openManual } from "../../manuals/viewerState";
import { useActions, useApp, useData, useStillPC, useTemp, useAppSelector } from "../../state";
import { askAboutSlot, boardStage, useBoardFocused, useBoardPointed, useBoardShape } from "./boardStage";
import { describe, useBoardChecks, useBoardHeat, useLanes, useUsage } from "./BoardView";
import { heatWords, lastOnly } from "../../heatWords";
import { useTip, type TipContent } from "../../components/Tip";
import { useKept } from "../../nav";

const stateName: Record<SlotUse["state"], string> = { used: "in use", free: "free", unknown: "Rig can't see it" };
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** A slot's card: its name, then what's in it, or whether it's free, then how fast it's wired and what it shares. */
function slotTip(s: SlotUse, bySlot: boolean, board: BoardShape): TipContent {
  const item = board.items.find((i) => i.id === s.id);
  const speed = item && specLine(item);
  const shared = item ? sharesOf(item, board).map((x) => x.says).join(" ") : "";
  const rows = speed ? [{ name: "Speed", value: speed }] : [];
  if (!bySlot) return { title: s.label, rows, note: shared ? `Rig can't tell which of these is in use. ${shared}` : "Rig can't tell which of these is in use" };
  if (s.state === "used" && s.what) return { title: s.label, rows: [{ name: "In use", value: s.what }, ...rows], note: shared || undefined };
  return { title: s.label, rows, note: shared ? `${cap(stateName[s.state])}. ${shared}` : cap(stateName[s.state]) };
}

/** A drive row's card: the slot it's in, how fast that's wired and what it shares. The row itself already names the drive. */
function driveTip(id: string, board: BoardShape): TipContent | null {
  const item = board.items.find((i) => i.id === id);
  if (!item) return null;
  const speed = specLine(item);
  const shared = sharesOf(item, board).map((x) => x.says).join(" ");
  return speed || shared ? { title: item.label, rows: speed ? [{ name: "Speed", value: speed }] : [], note: shared || undefined } : null;
}

/** What a header on the board is for, in a word. */
const headerWords: [RegExp, string][] = [[/USB/, "Front USB"], [/audio/i, "Audio"], [/RGB/, "Lights"], [/front panel/i, "Power button"], [/speaker/i, "Speaker"]];
const kindWord = (label: string) => headerWords.find(([r]) => r.test(label))?.[1];
/** A header's row: what it's for, with the kind of USB ("Front USB 3"), then its printed code. A typical board's headers have no code. */
function HeaderWords({ s }: { s: SlotUse }) {
  const kind = kindWord(s.label) ?? s.label, usb = kind === "Front USB" && /USB([ -])(\d|C)/.exec(s.label);
  return <><span>{kind}{usb && `${usb[1]}${usb[2]}`}</span>{s.name && <small>{s.name}</small>}</>;
}

/** How near the drawing's positions are, in a person's words, from where Rig got them. */
function whereFrom(from: string) {
  const page = /page (\d+) of the manual/.exec(from)?.[1];
  if (page) return `Positions from page ${page} of the manual.`;
  if (/typical/i.test(from)) return "A typical board's positions. Yours may differ.";
  return "Positions are close, not exact.";
}

/**
 * One kind of slot, port or plug as a row that folds: its name and count with the slots under it always in view, and
 * the sentence about them on opening. Shared by the board's Slots tab and the graphics card's Ports tab.
 */
export function Fold({ id, title, count, open, onToggle, lit, onEnter, onLeave, cells, checks, all, children }: {
  id: string; title: string; count?: ReactNode; open?: boolean; onToggle?: () => void; lit?: boolean;
  onEnter?: () => void; onLeave?: () => void; cells?: ReactNode;
  /** What's worth knowing about these slots, always in view under the cells, folded or not. */
  checks?: ReactNode;
  /** Folded, it's one line: the slots fold away with the sentence. */
  all?: boolean; children?: ReactNode;
}) {
  // A group with nothing more to say is a plain heading: no button, no chevron.
  if (!children) {
    return (
      <li id={id} className={`bu-group${lit ? " is-lit" : ""}`} onPointerEnter={onEnter} onPointerLeave={onLeave}>
        <div className="bu-head"><h3 className="bu-h">{title}</h3>{count}</div>
        {cells}
        {checks}
      </li>
    );
  }
  return (
    <li id={id} className={`bu-group${lit ? " is-lit" : ""}${open ? " is-open" : ""}${all ? " is-line" : ""}`} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      {/* The heading's button is the group's name; it reaches across the whole head, so a click on the count folds it too. */}
      <div className="bu-head">
        <h3 className="bu-h"><button type="button" className="bu-toggle" aria-expanded={!!open} aria-controls={`${id}-more`} onClick={onToggle}>{title}</button></h3>
        {count}
        <svg className="bu-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>
      {!all && cells}
      {checks}
      <div id={`${id}-more`} className="bu-more" hidden={!open}>{all && cells}{children}</div>
    </li>
  );
}

/** Brings a picked row into view without moving the page more than it must. */
export function revealRow(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }));
}

/**
 * Zooms the board to a slot picked in the list. On a phone the board sits above the list, so once the list is scrolled
 * it's out of sight: it comes back into view, under the bar, to show the slot and its pins.
 */
function showOnBoard(id: string) {
  boardStage.focus(id);
  const stage = document.querySelector(".board-stage")?.closest<HTMLElement>(".part-stage");
  if (!stage || typeof matchMedia !== "function" || !matchMedia("(max-width: 760px)").matches) return;
  const top = stage.getBoundingClientRect().top;
  // Scrolled by hand, to just under the bar: Chrome's scrollIntoView left the board's scroll margin out here.
  if (top < 0) window.scrollBy({ top: top - (parseFloat(getComputedStyle(stage).scrollMarginTop) || 0), behavior: reducedMotion() ? "auto" : "smooth" });
}

/**
 * Which slots, ports and headers on the motherboard are in use, group by group, from what Windows reports. The ones
 * people come for (memory and drives) start open, and the rest are a line each until they're pressed. Pointing at a
 * group or a slot lights it on the board; clicking a slot zooms the board to it; clicking something on the board opens
 * its row and brings it into view.
 */
export function BoardUsage() {
  const board = useBoardShape();
  const groups = useUsage(board);
  const heat = useBoardHeat(board);
  const checks = useBoardChecks(board);
  const pointed = useBoardPointed();
  const [toggled, setToggled] = useKept<Record<string, boolean>>("board.open", {});
  useEffect(() => boardStage.onPick((sid) => {
    const g = groups.find((x) => x.slots.some((s) => s.id === sid));
    if (!g) return;
    setToggled((t) => ({ ...t, [g.key]: true }));
    revealRow(`bu-${g.key}`);
  }), [groups]);
  // A slot shown from an answer or a manual page has its card in its group, so the group opens.
  const focused = useBoardFocused();
  const focusedIn = groups.find((g) => g.slots.some((s) => s.id === focused))?.key;
  useEffect(() => { if (focusedIn) setToggled((t) => ({ ...t, [focusedIn]: true })); }, [focused, focusedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!groups.length) return <p className="muted">Rig shows what's plugged into the board once the Rig app on this PC sends its parts.</p>;
  return (
    <div className="bu">
      <ul className="bu-groups" aria-label="Slots and headers">
        {heat.length > 0 && <Heat heat={heat} pointed={pointed} />}
        {groups.map((g) => <Group key={g.key} g={g} board={board} checks={checks.filter((c) => c.group === g.key)} pointed={pointed} open={toggled[g.key] ?? startsOpen(g)} onToggle={() => setToggled((t) => ({ ...t, [g.key]: !(t[g.key] ?? startsOpen(g)) }))} />)}
        <RearGroup board={board} pointed={pointed} toggled={toggled.rear} onToggle={(open) => setToggled((t) => ({ ...t, rear: open }))} />
      </ul>
      <UpgradePlan board={board} groups={groups} />
      <p className="bu-legend faint" aria-hidden="true"><i className="is-used" />In use<i className="is-free" />Free<i className="is-unknown" />Rig can't see{checks.some((c) => c.items.length) && <><i className="is-slow" />Below full speed</>}</p>
      <p className="faint bu-from">{whereFrom(board.layoutFrom)}</p>
    </div>
  );
}

/** How fast each slot runs, by the name printed beside it: "x16 4.0 of 5.0", or what a free one can do. */
function useSpeeds() {
  const lanes = useLanes();
  return (name: string) => laneSpeed(lanes?.flatMap((l) => l.lanes).find((l) => l.slot === name));
}

/** Memory, and the drives there are. */
const startsOpen = (g: UsageGroup) => g.key === "memory" || !!g.drives?.length;

function Group({ g, board, checks, pointed, open, onToggle }: { g: UsageGroup; board: BoardShape; checks: BoardCheck[]; pointed: string | null; open: boolean; onToggle: () => void }) {
  const ids = g.slots.map((s) => s.id);
  const t = useTip();
  const focused = useBoardFocused();
  const speedOf = useSpeeds();
  const picked = g.slots.find((s) => s.id === focused);
  const pickedItem = picked && board.items.find((i) => i.id === picked.id);
  const lit = pointed != null && ids.includes(pointed);
  // Expansion slots list the free ones too: how fast each is, is what someone adding a card looks for.
  // Every fan and header on a board is a long list, so those go in the order people look for them, not the drawing's.
  const slots = g.key === "fan" || g.key === "headers" ? byUse(board.items).flatMap((i) => g.slots.find((s) => s.id === i.id) ?? []) : g.slots;
  const items = g.bySlot ? g.slots.filter((s) => (s.state === "used" && s.what && g.key !== "power") || (g.key === "pcie" && speedOf(s.name))) : [];
  const count = g.used !== undefined && g.total !== undefined
    ? <span className="num bu-count">{g.used} of {g.total}{g.key === "fan" ? " spinning" : " in use"}</span>
    : g.used !== undefined ? <span className="num bu-count">{g.used} in use</span>
    : g.slots.every((s) => s.state === "unknown") ? <span className="bu-count faint">Windows can't see these</span> : null;
  // Drives read as one row each, the drive's name, size and slot, with nothing under them that says it again.
  if (g.drives) {
    return (
      <Fold id={`bu-${g.key}`} title={g.title} count={count} open={open} onToggle={onToggle} lit={lit} all
        onEnter={() => boardStage.hover(ids)} onLeave={() => boardStage.hover([])}
        cells={<DriveRows g={g} board={board} pointed={pointed} focused={focused} />}>
        {g.note ? <p className="bu-note">{g.note}</p> : g.drives.length === 0 ? <></> : undefined}
      </Fold>
    );
  }
  return (
    <Fold id={`bu-${g.key}`} title={g.title} count={count} open={open} onToggle={onToggle} lit={lit} all
      onEnter={() => boardStage.hover(ids)} onLeave={() => boardStage.hover([])}
      cells={g.slots.length > 0 && (
        <div className={g.key === "headers" ? "bu-lines" : "bu-cells"}>
          {slots.map((s) => {
            const tip = t.on(slotTip(s, !!g.bySlot, board));
            return (
              <button key={s.id} type="button" className={g.key === "headers" ? `bu-line${pointed === s.id ? " is-lit" : ""}` : `bu-cell is-${g.bySlot ? s.state : "unknown"}${s.state === "used" && checks.some((c) => c.items.includes(s.id)) ? " is-slow" : ""}${pointed === s.id ? " is-lit" : ""}`}
                aria-label={`${s.label}${s.name && s.name !== s.label ? ` (${s.name})` : ""}: ${g.bySlot ? stateName[s.state] : "Rig can't tell which"}${s.what ? `, ${s.what}` : ""}. Show on the board`}
                onPointerEnter={(e) => { boardStage.hover([s.id]); tip.onPointerEnter(e); }} onPointerLeave={(e) => { boardStage.hover(ids); tip.onPointerLeave(e); }}
                onPointerDown={tip.onPointerDown}
                onFocus={(e) => { boardStage.hover([s.id]); tip.onFocus(e); }} onBlur={() => { boardStage.hover([]); tip.onBlur(); }}
                onClick={() => showOnBoard(s.id)}>
                {g.key === "headers" ? <HeaderWords s={s} /> : s.name || s.label}
              </button>
            );
          })}
          {t.node}
          {pickedItem && <SlotCard key={pickedItem.id} item={pickedItem} use={picked} />}
        </div>
      )}
      checks={checks.length > 0 && (
        <ul className="bu-checks">
          {checks.map((c) => (
            <li key={c.key} onPointerEnter={() => boardStage.hover(c.items)} onPointerLeave={() => boardStage.hover(ids)}>
              <b>{c.title}.</b> {c.says}
            </li>
          ))}
        </ul>
      )}>
      {items.length > 0 && <ul className="bu-items">{items.map((s) => <li key={s.id}><b>{s.name}</b><span>{s.what ?? "Free"}</span>{g.key === "pcie" && <span className="num bu-speed">{speedOf(s.name)}</span>}</li>)}</ul>}
      {g.note && <p className="bu-note">{g.note}</p>}
    </Fold>
  );
}

/**
 * The drives in a drive group, one row each: its name, its size, and the slot Rig shows it in, quietly. Pointing at a
 * row lights its slot on the board (a SATA drive lights the ports, since Windows doesn't say which); clicking turns
 * the board to it and opens a box to ask about it under the row. Free M.2 slots follow on one quiet line.
 */
function DriveRows({ g, board, pointed, focused }: { g: UsageGroup; board: BoardShape; pointed: string | null; focused: string | null }) {
  const t = useTip();
  const speedOf = useSpeeds();
  const ids = g.slots.map((s) => s.id);
  const rows = g.drives ?? [];
  const free = g.bySlot ? g.slots.filter((s) => s.state === "free") : [];
  const picked = g.slots.find((s) => s.id === focused);
  const pickedItem = picked && board.items.find((i) => i.id === picked.id);
  const onRow = pickedItem && rows.some((d) => d.id === pickedItem.id);
  const row = (d: DriveRow, i: number) => {
    const lights = d.id ? [d.id] : ids;
    const tip = d.id ? driveTip(d.id, board) : null;
    const on = tip ? t.on(tip) : null;
    const isPicked = !!d.id && d.id === focused;
    const words = <><span className="bu-drive-name">{d.name}</span><span className="bu-drive-size num">{d.size}</span>{d.slot && speedOf(d.slot) && <span className="bu-speed num">{speedOf(d.slot)}</span>}{d.slot && <span className="bu-drive-slot">{d.slot}</span>}</>;
    // With no slot or port on record to light, the row only reads. So does a drive past the board's slots, which isn't on it.
    if (!lights.length || (g.bySlot && !d.id)) return <li key={`drive-${i}`}><div className="bu-drive is-static">{words}</div></li>;
    return (
      <li key={`${d.id ?? "drive"}-${i}`}>
        <button type="button" className={`bu-drive${d.id && pointed === d.id ? " is-lit" : ""}${isPicked ? " is-picked" : ""}`}
          aria-label={`${d.name}, ${d.size}${d.slot ? `, in ${d.slot}` : ""}. Show on the board`}
          aria-expanded={d.id ? isPicked : undefined}
          onPointerEnter={(e) => { boardStage.hover(lights); on?.onPointerEnter(e); }} onPointerLeave={(e) => { boardStage.hover(ids); on?.onPointerLeave(e); }}
          onPointerDown={on?.onPointerDown}
          onFocus={(e) => { boardStage.hover(lights); on?.onFocus(e); }} onBlur={() => { boardStage.hover([]); on?.onBlur(); }}
          onClick={() => { if (isPicked) boardStage.reset(); else showOnBoard(lights[0]); }}>
          {words}
        </button>
        {isPicked && pickedItem && <SlotCard key={pickedItem.id} item={pickedItem} use={picked!} brief />}
      </li>
    );
  };
  return (
    <div className="bu-drives">
      {rows.length > 0 && <ul className="bu-drive-list">{rows.map(row)}</ul>}
      {free.length > 0 && (
        <p className="bu-free">
          <span>{free.length === 1 ? "Free slot" : "Free slots"}</span>
          {free.map((s) => {
            const tip = t.on(slotTip(s, true, board));
            return (
              <button key={s.id} type="button" className={`bu-cell is-free${pointed === s.id ? " is-lit" : ""}`}
                aria-label={`${s.label}${s.name && s.name !== s.label ? ` (${s.name})` : ""}: free. Show on the board`}
                onPointerEnter={(e) => { boardStage.hover([s.id]); tip.onPointerEnter(e); }} onPointerLeave={(e) => { boardStage.hover(ids); tip.onPointerLeave(e); }}
                onPointerDown={tip.onPointerDown}
                onFocus={(e) => { boardStage.hover([s.id]); tip.onFocus(e); }} onBlur={() => { boardStage.hover([]); tip.onBlur(); }}
                onClick={() => showOnBoard(s.id)}>
                {s.name || s.label}
              </button>
            );
          })}
        </p>
      )}
      {t.node}
      {pickedItem && !onRow && <SlotCard key={pickedItem.id} item={pickedItem} use={picked!} />}
    </div>
  );
}

/**
 * The slot or header picked on the board or in the list: what's in it, its manual page, and a box to ask about it.
 * Brief, under a drive's row, it leaves out what the row already says: the slot's name and what's in it.
 */
function SlotCard({ item, use, brief = false }: { item: BoardItem; use: SlotUse; brief?: boolean }) {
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
  const close = <button type="button" className="bu-slot-close" onClick={() => boardStage.reset()} aria-label="Close"><Close size={16} /></button>;
  return (
    <section className={`bu-slot${brief ? " is-brief" : ""}`} aria-label={d.code ? `${d.title} (${d.code})` : d.title}>
      {!brief && (
        <div className="bu-slot-head">
          <b>{d.title}{d.code && <small>{d.code}</small>}</b>
          {close}
        </div>
      )}
      {!brief && d.lines.map((l) => <p key={l} className="bu-note">{l}</p>)}
      {manual && page && <button type="button" className="f-link bu-slot-page" onClick={() => openManual(manual.id, page.page)}>Manual page {page.page}: {page.label}</button>}
      {!brief && manuals && !manual && <button type="button" className="f-link bu-slot-page" onClick={() => set({ tab: "manual" })}>Add the board's manual</button>}
      <form className="bu-ask" onSubmit={send}>
        <label className="bu-ask-box">
          {!brief && <span className="bu-chip">{name}</span>}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={brief ? "Ask about this slot" : "What plugs in here?"} aria-label={`Ask about ${name}`} />
        </label>
        <button type="submit" className="btn sm" disabled={answering}>Ask</button>
        {brief && close}
      </form>
    </section>
  );
}

/**
 * The board's warm spots as one row of cells: the socket, the power delivery and the chipset with their temperatures
 * now. Pointing at a cell lights its heatsink on the board, where a warm one glows. The count stays quiet until one runs near its limit.
 */
function Heat({ heat, pointed }: { heat: HeatSpot[]; pointed: string | null }) {
  const t = useTip();
  const temp = useTemp();
  const ids = heat.flatMap((h) => h.items);
  const words = heat.map(heatWords), last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  const warm = heat.filter((_, i) => words[i].look);
  const count = warm.length
    ? <span className="bu-count is-warm">{warm.map((h) => h.short).join(", ")} near {warm.length > 1 ? "their limits" : "its limit"}</span>
    : <span className="bu-count faint">{last ? "At the last reading" : "Normal"}</span>;
  return (
    <Fold id="bu-heat" title="Heat" count={count} lit={pointed != null && ids.includes(pointed)}
      onEnter={() => boardStage.hover(ids)} onLeave={() => boardStage.hover([])}
      cells={
        <div className="bu-cells">
          {heat.map((h, i) => {
            const tip = t.on({ title: h.label, note: words[i].text });
            const show = h.items.length > 0;
            return (
              <button key={h.key} type="button" className={`bu-cell is-heat${words[i].look ? " is-warm" : ""}${show && h.items.includes(pointed ?? "") ? " is-lit" : ""}`}
                aria-label={`${h.label}: ${temp(h.temp)}, ${words[i].text.toLowerCase()}.${show ? " Show on the board" : ""}`}
                onPointerEnter={(e) => { boardStage.hover(h.items); tip.onPointerEnter(e); }} onPointerLeave={(e) => { boardStage.hover(ids); tip.onPointerLeave(e); }}
                onPointerDown={tip.onPointerDown}
                onFocus={(e) => { boardStage.hover(h.items); tip.onFocus(e); }} onBlur={() => { boardStage.hover([]); tip.onBlur(); }}
                onClick={() => { if (show) showOnBoard(h.items[0]); }}>
                {h.short} <span className="num">{temp(h.temp, { mark: "degree" })}</span>
              </button>
            );
          })}
          {t.node}
        </div>
      } />
  );
}

/**
 * Where a new part would go: a row of the kinds the board has room to show, and on picking one, its outline in the
 * slot on the board with a sentence on why there. Picking it again, or leaving the tab, takes the outline away.
 */
function UpgradePlan({ board, groups }: { board: BoardShape; groups: UsageGroup[] }) {
  const [kind, setKind] = useState<PlanKind | null>(null);
  const plans = planKinds.flatMap((k) => { const plan = planUpgrade(board, groups, k.kind); return plan ? [{ ...k, plan }] : []; });
  const on = plans.find((p) => p.kind === kind)?.plan ?? null;
  const key = on?.items.join("|") ?? "";
  useEffect(() => {
    const ids = key ? key.split("|") : null;
    boardStage.plan(ids);
    // One slot: the board turns to it. Two or more: they glow where they are, so the board stays as it was.
    if (ids?.length === 1) boardStage.focus(ids[0]);
    else boardStage.hover(ids ?? []);
  }, [key]);
  useEffect(() => () => { boardStage.plan(null); }, []);
  if (!plans.length) return null;
  return (
    <section className="bu-plan" aria-labelledby="bu-plan-h">
      <div className="bu-head">
        <h3 id="bu-plan-h" className="bu-h">Where an upgrade goes</h3>
        <div className="seg" role="group" aria-labelledby="bu-plan-h">
          {plans.map((p) => (
            <button key={p.kind} type="button" aria-pressed={kind === p.kind}
              onClick={() => { if (kind === p.kind) boardStage.reset(); setKind(kind === p.kind ? null : p.kind); }}>{p.label}</button>
          ))}
        </div>
      </div>
      <p className="bu-plan-says" aria-live="polite">
        {on ? <><b>{on.title}.</b> {on.says}{on.check && <span className="bu-plan-check"> {on.check}</span>}</> : <span className="faint">Pick a part to see its slot.</span>}
      </p>
    </section>
  );
}

const portTitle = (p: RearPortUse) => (p.count ? `${p.name} ×${p.count}` : p.name);
function portTip(p: RearPortUse): TipContent {
  const rows = p.screens.map((name) => ({ name: "Screen", value: name }));
  return { title: portTitle(p), rows, note: p.note };
}

/**
 * The rear panel: its ports, with any screen on the board's own video out. It starts folded, unless a screen is on the
 * board's video out while a graphics card is in, which it opens to say.
 */
function RearGroup({ board, pointed, toggled, onToggle }: { board: BoardShape; pointed: string | null; toggled?: boolean; onToggle: (open: boolean) => void }) {
  const { pc } = useApp();
  const t = useTip();
  const panel = rearPanel(board, pc.displays, pc.board?.gpu);
  if (!panel || (!panel.ports.length && !panel.check)) return null;
  const open = toggled ?? !!panel.check;
  const ids = [panel.id];
  const count = panel.check
    ? <span className="bu-count is-warm">{panel.screens.length === 1 ? "1 screen on it" : `${panel.screens.length} screens on it`}</span>
    : panel.screens.length ? <span className="bu-count">{panel.screens.length === 1 ? "1 screen" : `${panel.screens.length} screens`}</span> : null;
  return (
    <Fold id="bu-rear" title="Back panel" count={count} open={open} onToggle={() => onToggle(!open)} lit={pointed === panel.id} all
      onEnter={() => boardStage.hover(ids)} onLeave={() => boardStage.hover([])}
      cells={panel.ports.length > 0 && (
        <div className="bu-cells">
          {panel.ports.map((p) => {
            const tip = t.on(portTip(p));
            const used = p.screens.length > 0;
            return (
              <button key={p.name} type="button" className={`bu-cell is-${used ? "used" : p.plug ? "free" : "unknown"}${used && panel.check ? " is-slow" : ""}`}
                aria-label={`${portTitle(p)}${used ? `: ${p.screens.join(", ")}` : ""}. Show on the board`}
                onPointerEnter={tip.onPointerEnter} onPointerLeave={tip.onPointerLeave} onPointerDown={tip.onPointerDown}
                onFocus={(e) => { boardStage.hover(ids); tip.onFocus(e); }} onBlur={() => { boardStage.hover([]); tip.onBlur(); }}
                onClick={() => showOnBoard(panel.id)}>
                {portTitle(p)}
              </button>
            );
          })}
          {t.node}
        </div>
      )}>
      {panel.check && <ul className="bu-checks"><li><b>{panel.check.title}.</b> {panel.check.says}</li></ul>}
      <p className="bu-note">{panel.ports.length ? "Windows doesn't say what's in each USB port. The faster ones suit external drives and docks." : "Rig doesn't have a list of this board's rear ports yet."}</p>
    </Fold>
  );
}
