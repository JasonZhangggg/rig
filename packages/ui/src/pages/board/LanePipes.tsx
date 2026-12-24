// Every link on the board as the lanes it has: sixteen lines for a graphics card, one for a SATA drive, and marks running
// along them at the pace of what goes over them now. A part that could do more than its slot has lines that spread at its
// end. A link nobody counts stays still and has no figure.
import { memo, useEffect, useRef, type CSSProperties } from "react";
import { flowText, laneFlow, sumFlows, type Flow, type LaneRow, type LaneSide, type PC } from "@rig/core";
import { LookMark, ShimmerLine } from "../../components/sheet/parts";
import { useLoops, type Loop, type Loops } from "../../motion";
import { useAppSelector, useTemp } from "../../state";
import type { BoardNow } from "./useBoardNow";

/** The marks' own spacing, so a loop has no seam. */
const STEP = 26;
/** Pixels a second: 10 for a trickle to 170 when it's full, by the square root, so a little traffic can be seen at all. */
const paceOf = (share: number) => (share > 0 ? 10 + 160 * Math.sqrt(Math.min(1, share)) : 0);
/** Fuller links have stronger marks, so the traffic shows with nothing moving. In tenths: a reading that flickers redraws nothing. */
const strength = (share: number) => (share > 0 ? Math.round((0.35 + 0.65 * Math.sqrt(Math.min(1, share))) * 10) / 10 : 0);
/** A line every this many pixels: a wide link's stand closer. */
const pitch = (lanes: number) => (lanes > 4 ? 3 : 4);

/** How full a link is, by its busier way, and which way that is. The two ways don't share. */
const shareOf = (f: Flow | undefined, room: number | undefined) => (f && room ? Math.max(f.toCpu, f.toPart) / 1e9 / room : 0);

const round = (share: number) => Math.round(share * 1e4) / 1e4;

const Pipe = memo(function Pipe({ loops, lanes, share, toCpu, down, solid }: { loops: Loops; lanes: number; share: number; /** Marks run back to the processor. */ toCpu: boolean; /** It runs down the page. */ down?: boolean; /** How many lanes it has isn't known. */ solid?: boolean }) {
  const ref = useRef<HTMLElement>(null), run = useRef<Loop | null>(null), pace = paceOf(share), axis = down ? "Y" : "X";
  useEffect(() => {
    const loop = run.current = loops.add(ref.current!, [{ transform: `translate${axis}(0)` }, { transform: `translate${axis}(${STEP}px)` }], 1000, { direction: toCpu ? "reverse" : "normal" });
    return () => { loop.stop(); run.current = null; };
  }, [loops, toCpu, axis]);
  useEffect(() => run.current?.pace(pace / STEP), [pace, toCpu]);
  const p = pitch(lanes);
  return <span className={`bl-pipe${down ? " is-down" : ""}${solid ? " is-solid" : ""}`} style={{ "--across": `${solid ? 9 : lanes * p - (p - 2)}px`, "--pitch": `${p}px` } as CSSProperties}><i ref={ref} style={{ opacity: strength(share) }} /></span>;
});

/** The part's own end, wider than its slot: as many lines, further apart. */
const Mouth = memo(function Mouth({ lanes }: { lanes: number }) {
  const p = pitch(lanes), a = lanes * p - (p - 2), b = Math.max(a * 1.5, a + 8), y = (i: number) => (b - a) / 2 + i * p + 1, z = (i: number) => (i + 0.5) * (b / lanes);
  return <svg className="bl-mouth" viewBox={`0 0 30 ${b}`} height={b}><path d={Array.from({ length: lanes }, (_, i) => `M0 ${y(i)}C12 ${y(i)} 14 ${z(i).toFixed(1)} 30 ${z(i).toFixed(1)}`).join("")} /></svg>;
});

const Row = memo(function Row({ row: r, name, says, share, toCpu, loops, onOpen }: { row: LaneRow; name: string; /** Its traffic in words, or null where nothing counts it. */ says: string | null; share: number; toCpu: boolean; loops: Loops; onOpen: (key: string) => void }) {
  const p = pitch(r.lanes);
  return (
    <button type="button" className="bl-row" data-kind={r.kind} aria-haspopup="dialog" data-lane={r.key} onClick={() => onOpen(r.key)}>
      <span className="bl-wire" aria-hidden="true">
        {r.of && <span className="bl-spare" style={{ height: r.of * p - (p - 2), "--pitch": `${p}px` } as CSSProperties} />}
        {r.kind === "memory" ? <span className="bl-channels">{Array.from({ length: r.lanes }, (_, i) => <Pipe key={i} loops={loops} lanes={3} share={0} toCpu={false} />)}</span>
          : r.kind !== "free" && <Pipe loops={loops} lanes={r.lanes} share={share} toCpu={toCpu} />}
        {r.wider && <Mouth lanes={r.lanes} />}
      </span>
      <span className="bl-dev">
        <b>{name}{r.small && <small> {r.small}</small>}</b>
        {says !== null && <u>{says}</u>}
        {(r.look || r.line) && <i className={r.look ? "is-look" : undefined}>{r.look && <LookMark />}{r.look ?? r.line}</i>}
      </span>
    </button>
  );
});

export function LanePipes({ now, open, onOpen }: { now: BoardNow; /** It's the view on show: a closed one stands still. */ open: boolean; onOpen: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null), loops = useLoops(box);
  // A closed view keeps the reading it closed on, so live values cost nothing there.
  const kept = useRef<PC | null>(null), pc = kept.current = useAppSelector((c) => (open ? c.pc : kept.current ?? c.pc), Object.is);
  // Which way a link's marks run stays until the other way is clearly the busier, so a copy doesn't make them flicker.
  const way = useRef(new Map<string, boolean>());
  const live = open && pc.online !== false && !pc.pausedSince;
  const { lanes, short } = now;
  if (!lanes || !now.map) return <div ref={box} className="bl is-coming">{["memory", "card", "drive", "usb"].map((k) => <p key={k}><ShimmerLine id={k} /></p>)}</div>;
  const flows = new Map(lanes.rows.map((r) => [r.key, laneFlow(r, pc)]));
  const toCpu = (key: string, f: Flow | undefined) => {
    const was = way.current.get(key) ?? true, is = !f ? was : was ? f.toPart <= f.toCpu * 1.5 : f.toCpu > f.toPart * 1.5;
    way.current.set(key, is);
    return is;
  };
  const rows = (side: LaneSide) => lanes.rows.filter((r) => r.side === side);
  const draw = (r: LaneRow) => { const f = flows.get(r.key); return <Row key={r.key} row={r} name={short(r)} loops={loops} onOpen={onOpen} says={f ? flowText(f) : null} share={live && f && f.toCpu + f.toPart >= 0.5e6 ? round(shareOf(f, r.room)) : 0} toCpu={toCpu(r.key, f)} />; };
  const cpu = rows("cpu"), chipset = rows("chipset"), unknown = rows("unknown"), all = sumFlows(chipset.map((r) => flows.get(r.key)));
  const room = lanes.link?.room, full = room ? shareOf(all, room) : Math.max(0, ...chipset.map((r) => shareOf(flows.get(r.key), r.room)));
  return (
    <div ref={box} className={`bl${live || !open ? "" : " is-still"}`}>
      <div className="bl-side"><Chip kind="cpu" now={now} pc={pc} onOpen={onOpen} /><div className="bl-rows">{cpu.map(draw)}</div></div>
      {chipset.length > 0 && (
        <>
          <div className="bl-trunk">
            <span aria-hidden="true"><Pipe loops={loops} down solid={!lanes.link} lanes={Number(/x(\d+)/.exec(lanes.link?.text ?? "")?.[1] ?? 1)} share={live ? round(full) : 0} toCpu={toCpu("trunk", all)} /></span>
            <p>{all && <b>{flowText(all)}{room && all.toCpu + all.toPart >= 0.5e6 ? `, ${Math.max(1, Math.round(full * 100))}% full` : ""}</b>}<span>{lanes.link ? `${lanes.link.text}, ${room!.toFixed(1)} GB/s for everything below` : "Everything below shares it"}</span></p>
          </div>
          <div className="bl-side"><Chip kind="chipset" now={now} pc={pc} onOpen={onOpen} /><div className="bl-rows">{chipset.map(draw)}</div></div>
        </>
      )}
      {unknown.length > 0 && <div className="bl-side is-unknown"><p>Rig can't place these</p><div className="bl-rows">{unknown.map(draw)}</div></div>}
    </div>
  );
}

function Chip({ kind, now, pc, onOpen }: { kind: "cpu" | "chipset"; now: BoardNow; pc: PC; onOpen: (key: string) => void }) {
  const { name, lines, temp } = useChip(kind, now, pc);
  return <button type="button" className="bl-chip" aria-haspopup="dialog" onClick={() => onOpen(kind)}><b>{name}</b>{lines.map((l) => <span key={l}>{l}</span>)}{temp && <em>{temp}</em>}</button>;
}

/** The processor or the chipset in the drawing: its model and its heat now. */
export function useChip(kind: "cpu" | "chipset", now: BoardNow, pc: PC): { name: string; lines: string[]; temp?: string } {
  const temp = useTemp(), { facts } = now, cpu = pc.parts?.cpu;
  if (kind === "cpu") return { name: "Processor", lines: [now.cpu, facts.socket && `${facts.socket} socket`].filter((l): l is string => !!l), ...(cpu?.temp !== undefined ? { temp: temp(cpu.temp) } : {}) };
  const own = pc.readings?.find((r) => (r.part === "motherboard" || r.part === "board") && r.type === "temperature" && /^(PCH|Chipset|Southbridge)/i.test(r.name))?.value;
  return { name: "Chipset", lines: [facts.chipset?.replace(/ \(rev.*$/, "")].filter((l): l is string => !!l), ...(own != null ? { temp: temp(own) } : {}) };
}
