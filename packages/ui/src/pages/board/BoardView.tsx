import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { boardChecks, boardHeat, boardUsage, laneMap, pinNumber, specLines, usageWithLanes, type BoardCheck, type BoardItem, type BoardShape, type HeatSpot, type PC, type SlotUse } from "@rig/core";
import type { BoardHover, BoardScene } from "../../boardScene";
import { pinGroups } from "../../boardPins";
import { LATE_MS, sceneIn } from "../../components/sceneIn";
import { statusOf } from "../../appearance";
import { heatLevel } from "../../heat";
import { cpuHotFrom, heatWords, lastOnly } from "../../heatWords";
import { tableOf } from "../../themes";
import { useApp, useAppSelector, useAppearance } from "../../state";
import { boardStage, useBoardShape } from "./boardStage";
import { useManualFacts } from "../../manuals/manualFacts";

/** Where each slot, drive and chip hangs, for the board's pages. Null when nothing says. */
export function useLanes() {
  const board = useBoardShape();
  const units = useAppSelector((c) => c.pc.units, Object.is), drives = useAppSelector((c) => c.pc.drives, Object.is);
  return useMemo(() => laneMap({ units, drives, board }), [units, drives, board]);
}

/** Every slot's usage by item id, with the memory slot order from the board's manual. A fan header is in use while its fan turns; how fast is on Performance. */
export function useUsage(board: BoardShape) {
  const { pc } = useApp();
  const order = useManualFacts()?.memoryOrder;
  const lanes = useLanes();
  const turning = (pc.readings ?? []).flatMap((r) => (r.type === "fan" && r.value != null ? [`${r.id}=${r.value > 0 ? 1 : 0}`] : [])).join("|");
  return useMemo(() => {
    if (!pc.board) return [];
    const rpm: Record<string, number> = Object.fromEntries(turning.split("|").filter(Boolean).map((t) => { const cut = t.lastIndexOf("="); return [t.slice(0, cut), Number(t.slice(cut + 1))]; }));
    const fans = new Set(board.items.flatMap((i) => (i.kind === "fan" ? [i.id] : [])));
    return usageWithLanes(boardUsage(board, pc.board, rpm, order), lanes).map((g) => ({ ...g, slots: g.slots.map((s) => (fans.has(s.id) ? { ...s, what: undefined } : s)) }));
  }, [board, pc.board, turning, order, lanes]);
}

/** Where the board runs warm now, from its own sensors: socket, power delivery, chipset. */
export function useBoardHeat(board: BoardShape) {
  const { pc } = useApp();
  const cpuLimit = pc.parts?.cpu?.limit, cpuHot = cpuHotFrom(pc);
  const last = lastOnly(pc);
  return useMemo(() => {
    const heat = boardHeat(board, pc.readings ?? [], cpuLimit, cpuHot);
    return last ? heat.map((h) => ({ ...h, hot: Infinity })) : heat;
  }, [board, pc.readings, cpuLimit, cpuHot, last]);
}

/** Whether the board's parts run at full speed: memory at its kit's speed and on both channels, the graphics card on all its lanes. */
export function useBoardChecks(board: BoardShape) {
  const { pc } = useApp();
  const cpu = pc.parts?.cpu?.name;
  return useMemo(() => (pc.board ? boardChecks(board, pc.board, cpu) : []), [board, pc.board, cpu]);
}

const stateWords: Record<SlotUse["state"], string> = { used: "In use", free: "Free", unknown: "Windows can't see what's plugged in here" };
/** Why Rig can't say, for the kinds where Windows sees part of the picture. */
const unknownWords: Partial<Record<BoardItem["kind"], string>> = {
  m2: "Windows doesn't say which M.2 slot a drive is in",
  pcie: "Rig can't see cards other than the graphics card",
  fan: "The board doesn't say which header each fan is on",
  power: "Optional. Windows can't tell if it's plugged in",
};

/** What the pointer is over, in a line or two: the item, what's in it, whether it runs too warm, what's slowing it, how it's wired, and the pin when it's on one. */
export function describe(item: BoardItem, use: SlotUse | undefined, pc: Pick<PC, "parts"> & Partial<Pick<PC, "online" | "pausedSince">>, pin?: number, heat: HeatSpot[] = [], checks: BoardCheck[] = [], board?: BoardShape) {
  const lines: string[] = [];
  const warm = heat.find((h) => h.items.includes(item.id));
  if (item.kind === "socket" && pc.parts?.cpu) lines.push(pc.parts.cpu.name);
  else if (use) lines.push(use.what ? use.what : use.state === "unknown" ? unknownWords[item.kind] ?? stateWords.unknown : stateWords[use.state]);
  const words = warm && !lastOnly(pc) ? heatWords(warm) : undefined;
  if (words?.look) lines.push(words.text);
  // Only a slot in use carries a check's title: a free slot a check points at ("a second stick in B2") stays plainly free.
  const check = use?.state === "used" ? checks.find((c) => c.items.includes(item.id)) : undefined;
  if (check) lines.push(check.title);
  let pinLine: string | undefined;
  if (pin !== undefined && item.pins) {
    const n = pinNumber(item, pin);
    const named = pinGroups(item).find((g) => g.pins.some((q) => q.index === pin));
    const q = named?.pins.find((x) => x.index === pin);
    pinLine = named ? `Pin ${n}: ${named.name}${q?.sign ? ` ${q.sign}` : ""}` : `Pin ${n}`;
  }
  // How fast the slot is wired and what it shares, quieter than what's in it.
  const spec = board ? specLines(item, board) : [];
  return { title: item.label, code: item.name && item.name !== item.label ? item.name : "", lines, spec, pin: pinLine };
}

/**
 * The motherboard close up, in place of the 3D PC while the board is open: drag to turn it, right-drag to move it
 * around, scroll to zoom, as in the 3D PC. Pointing at a slot or header says what it is and what's in it; clicking
 * one zooms in, with a pin map for headers whose pins have names. With intro, it opens zooming in from further out.
 */
export function BoardView({ intro = false }: { intro?: boolean }) {
  const board = useBoardShape();
  const { pc } = useApp();
  const cpu = pc.parts?.cpu?.detected?.name ?? pc.parts?.cpu?.name;
  const usage = useUsage(board);
  const heat = useBoardHeat(board);
  const checks = useBoardChecks(board);
  const host = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const [tip, setTip] = useState<{ id: string; pin?: number } | null>(null);
  const [no3d, setNo3d] = useState(false);
  // The glow on a picked or pointed-at slot is the app's own highlight, so it follows Settings, Appearance.
  const look = useAppearance();
  const accent = useMemo(() => statusOf(look).good.solid, [look]);
  const hot = useMemo(() => statusOf(look).hot.solid, [look]);
  const tones = useMemo(() => tableOf(look), [look]);
  const table = `${tones.top} ${tones.edge}`;
  const sceneRef = useRef<BoardScene | null>(null);
  // Only the first board drawn zooms in; one drawn again for a new look just appears.
  const introRef = useRef(intro);
  // Slots Rig can place get a mark on the board: filled when in use, an outline when free.
  // A slot in use that runs below full speed is marked in heat's orange, so it stands out without a word on the board.
  const marks = useMemo(() => {
    const m: Record<string, "used" | "free" | "slow"> = {};
    const slow = new Set(checks.flatMap((c) => c.items));
    for (const g of usage) if (g.bySlot) for (const s of g.slots) if (s.state !== "unknown") m[s.id] = s.state === "used" && slow.has(s.id) ? "slow" : s.state;
    return m;
  }, [usage, checks]);
  const marksRef = useRef(marks);
  marksRef.current = marks;
  useEffect(() => { sceneRef.current?.setUsage(marks); }, [marks]);
  // Heatsinks warm on the board as they near their limit; cool ones look as they are.
  const warmth = useMemo(() => heat.map((h) => ({ items: h.items, level: heatLevel(h.temp, h.limit) })), [heat]);
  const warmthRef = useRef(warmth);
  warmthRef.current = warmth;
  useEffect(() => { sceneRef.current?.setHeat(warmth); }, [warmth]);
  useEffect(() => boardStage.opened(), []);

  useEffect(() => {
    const place = (h: BoardHover) => {
      at.current = { x: h.x, y: h.y };
      placeTip();
    };
    let s: BoardScene | null = null, gone = false;
    const asked = performance.now();
    // The board's code comes on its own, after the page: the page's words don't wait for it.
    void import("../../boardScene").then(({ createBoardScene }) => {
      const el = host.current;
      if (gone || !el) return;
      let made: BoardScene;
      try {
        made = createBoardScene(el, board, {
          accent,
          hot,
          table: { top: table.split(" ")[0], edge: table.split(" ")[1] },
          intro: introRef.current,
          landmarks: false,
          cpu,
          onHover: (h) => {
            boardStage.pointed(h?.id ?? null);
            if (!h) { setTip(null); return; }
            place(h);
            setTip((t) => (t && t.id === h.id && t.pin === h.pin ? t : { id: h.id, pin: h.pin }));
          },
        });
      } catch {
        setNo3d(true); // no WebGL: the Slots tab still reads fine
        return;
      }
      introRef.current = false;
      made.setUsage(marksRef.current);
      made.setHeat(warmthRef.current);
      s = sceneRef.current = made;
      boardStage.attach(made);
      if (performance.now() - asked > LATE_MS) sceneIn(el);
    }, () => { if (!gone) setNo3d(true); });
    return () => {
      gone = true;
      if (!s) return;
      sceneRef.current = null; boardStage.attach(null); boardStage.pointed(null); s.dispose();
    };
  }, [board, accent, hot, table, cpu]);

  // Beside the pointer, flipped to its left where it would run under the pin map or off the view.
  function placeTip() {
    const el = tipRef.current, box = host.current;
    if (!el || !box) return;
    const card = box.querySelector<HTMLElement>(".pinout:not([hidden])");
    const right = card && card.offsetTop < at.current.y + el.offsetHeight + 16 ? card.offsetLeft - 8 : box.clientWidth - 8;
    const x = at.current.x + 14 + el.offsetWidth > right ? at.current.x - 14 - el.offsetWidth : at.current.x + 14;
    const y = Math.min(at.current.y + 16, box.clientHeight - el.offsetHeight - 8);
    el.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(y)}px)`;
  }
  // The tip takes its place when it first shows, before the next pointer move.
  useLayoutEffect(placeTip, [tip]);

  const item = tip ? board.items.find((i) => i.id === tip.id) : undefined;
  const use = item ? usage.flatMap((g) => g.slots).find((s) => s.id === item.id) : undefined;
  const d = item ? describe(item, use, pc, tip?.pin, heat, checks, board) : null;
  return (
    <div className="board-stage" ref={host} aria-label={`${board.model}, close up`} role="img">
      {d && (
        <div className={`board-tip${use ? ` is-${use.state}` : ""}${use?.state === "used" && checks.some((c) => c.items.includes(use.id)) ? " is-slow" : ""}`} ref={tipRef} aria-hidden="true">
          <b>{d.title}{d.code && <small>{d.code}</small>}</b>
          {d.lines.map((l) => <span key={l}>{l}</span>)}
          {d.spec.map((l) => <span key={l} className="board-tip-spec">{l}</span>)}
          {d.pin && <span className="board-tip-pin">{d.pin}</span>}
        </div>
      )}
      <div className="board-top">
        {no3d ? <p className="board-hint">This screen can't draw the board in 3D.</p> : <>
          <p className="board-hint">Drag to turn, right-drag to move, Ctrl + scroll to zoom</p>
        </>}
      </div>
    </div>
  );
}
