// Finds a connector a manual's page names and shows it on the PC's board: one button, which opens a list to type in
// beside the board from above. The row under the pointer or the keys lights its place there, and a press opens it on
// the board's own page.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { findSpots, type BoardShape, type BoardSpot, type SpotGroup } from "@rig/core";
import { useScrollFade } from "../components/scrollFade";
import { Glass } from "../components/sheet/parts";
import { BoardPlan, type Look, type PlanLead } from "../pages/board/BoardPlan";
import { centre, frameOf, isKnown } from "../pages/board/planLayout";
import { Popover } from "../pages/overview/Popover";

const LABEL = "Show on your board";
const NO_LEADS: readonly PlanLead[] = [];
/** How far off a connector a press still means it, in the board's millimetres. Most headers are 3 mm deep. */
const REACH = 8;

/** Anything longer than this, in millimetres, is plain to see in blue without a ring round it. */
const RINGED = 26;

/** The spot nearest a place on the board, if one is within reach. */
export function spotAt(spots: readonly BoardSpot[], [u, v]: [number, number]): BoardSpot | undefined {
  const off = ({ item: i }: BoardSpot) => Math.hypot(Math.max(i.u - u, 0, u - i.u - i.w), Math.max(i.v - v, 0, v - i.v - i.h));
  const near = spots.reduce<BoardSpot | undefined>((a, s) => (!a || off(s) < off(a) ? s : a), undefined);
  return near && off(near) <= REACH ? near : undefined;
}

export function BoardFinder({ groups, board, onPick }: { groups: readonly SpotGroup[]; board: BoardShape; onPick: (id: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button type="button" className="mv-text-btn mv-finder" aria-haspopup="dialog" aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        {LABEL}
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {anchor && <Popover anchor={anchor} label={LABEL} width={540} onClose={() => setAnchor(null)}><Finder groups={groups} board={board} onPick={onPick} /></Popover>}
    </>
  );
}

function Finder({ groups, board, onPick }: { groups: readonly SpotGroup[]; board: BoardShape; onPick: (id: string) => void }) {
  const id = useId(), list = useRef<HTMLDivElement>(null), fade = useScrollFade(list);
  const [q, setQ] = useState(""), [lit, setLit] = useState<string>();
  const found = useMemo(() => findSpots(groups, q), [groups, q]), spots = useMemo(() => found.flatMap((g) => g.spots), [found]);
  const now = spots.find((s) => s.item.id === lit) ?? spots[0];
  // Only the keys and the board scroll the list: under the pointer, a list that moves by itself is hard to read.
  const light = (s: BoardSpot, bring: boolean) => {
    setLit(s.item.id);
    if (bring) document.getElementById(`${id}-${s.item.id}`)?.scrollIntoView?.({ block: "nearest" });
  };
  useEffect(() => { list.current?.scrollTo?.({ top: 0 }); }, [q]);
  const key = (e: KeyboardEvent) => {
    if (!now) return;
    const at = spots.indexOf(now), to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : undefined;
    if (to !== undefined) { e.preventDefault(); light(spots[(to + spots.length) % spots.length], true); }
    else if (e.key === "Enter") { e.preventDefault(); onPick(now.item.id); }
  };
  return (
    <div className="mv-find-board">
      <label className="ps-find is-in-sheet"><Glass />
        <input className="input" type="search" role="combobox" data-autofocus placeholder="Find a connector, like case fan" aria-label="Find a connector" aria-expanded={!!now} aria-controls={id} aria-autocomplete="list" aria-activedescendant={now && `${id}-${now.item.id}`}
          autoComplete="off" spellCheck={false} value={q} onChange={(e) => { setQ(e.target.value); setLit(undefined); }} onKeyDown={key} />
      </label>
      <p className="sr-only" role="status">{spots.length ? `${spots.length} found` : ""}</p>
      {now ? (
        <div ref={fade} id={id} className="mv-spots" role="listbox" aria-label="Connectors on this page">
          {found.map((g) => (
            <div key={g.title} role="group" aria-label={g.title}>
              <p className="sh-menu-label" aria-hidden="true">{g.title}</p>
              {g.spots.map((s) => (
                <button key={s.item.id} id={`${id}-${s.item.id}`} type="button" role="option" aria-selected={s === now} tabIndex={-1} onPointerMove={() => light(s, false)} onClick={() => onPick(s.item.id)}>
                  {s.name ? <><span>{s.name}</span><small>{s.code}</small></> : <span>{s.code}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : <p className="mv-spots muted">Nothing in this list matches “{q.trim()}”.</p>}
      <Plan board={board} spots={spots} now={now} onLight={(s) => light(s, true)} onPick={onPick} />
    </div>
  );
}

/** The board from above with the lit connector in blue. The list beside it says the same for a screen reader. */
function Plan({ board, spots, now, onLight, onPick }: { board: BoardShape; spots: readonly BoardSpot[]; now?: BoardSpot; onLight: (s: BoardSpot) => void; onPick: (id: string) => void }) {
  const frame = frameOf(board), at = now && Math.max(now.item.w, now.item.h) < RINGED && centre(now.item);
  const looks = useMemo(() => new Map<string, Look>(now ? [[now.item.id, "pick"]] : []), [now]);
  const under = (e: PointerEvent | React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return spotAt(spots, [((e.clientX - r.left) / r.width) * frame.w, ((e.clientY - r.top) / r.height) * frame.h - frame.top]);
  };
  return (
    <div className="mv-plan" aria-hidden="true">
      <div className="mv-plan-board" onPointerMove={(e) => { const s = under(e); if (s && s !== now) onLight(s); }} onClick={(e) => { const s = under(e); if (s) onPick(s.item.id); }}>
        <BoardPlan board={board} looks={looks} leads={NO_LEADS} over={null} sata={0} quiet={false} />
        {at && <i style={{ left: `${((at[0] / frame.w) * 100).toFixed(2)}%`, top: `${(((at[1] + frame.top) / frame.h) * 100).toFixed(2)}%` }} />}
      </div>
      {!isKnown(board) && <p className="faint">A typical board's positions. Yours may differ.</p>}
    </div>
  );
}
