import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Issue, IssueFigure, PC, Severity } from "@rig/core";
import { getStage } from "../../components/Stage";
import { useApp, useTemp, useTempText } from "../../state";
import type { Box, LabelPoint } from "../../sceneLabels";
import { partIcon, shortType } from "../shared";

// Home's PC as the page's centre: pins on the parts that something in Things to look at is about, a note on the model
// for the picked one (the part and its reading, drawn with a hairline to the pin), and a ruler of the parts beside it. The
// list, the pins, the note and the ruler share one pick, so choosing in any of them shows the same thing in all of them.

/** What's picked on Home: an issue, the part it's about, and whether that part is lit on the model. */
export interface HomePick { issue: string | null; part: string | null; lit: boolean }
const NONE: HomePick = { issue: null, part: null, lit: false };
export const PickContext = createContext<{ pick: HomePick; setPick: (p: HomePick) => void } | null>(null);

/** Home's shared pick; outside Home (a preview in Add widget) a pick of its own. */
export function usePick() {
  const shared = useContext(PickContext);
  const [pick, setPick] = useState<HomePick>(NONE);
  return shared ?? { pick, setPick };
}

/** The parts a ruler lists, in the order a PC is read: processor, graphics card, memory, storage, fans, power. */
const RULER = ["cpu", "gpu", "ram", "ssd", "fans", "psu", "battery"];
/** Names an issue's part may use for an anchor the 3D view calls something else. */
const ALIAS: Record<string, string> = { hdd: "ssd", board: "motherboard", motherboard: "board" };
/** The note keeps at least GAP from its pin and EDGE inside the stage; docked at the foot, FOOT above its bottom. */
const GAP = 44, EDGE = 16, FOOT = 72;

export const SEVERITY_WORD: Record<Severity, string> = { bad: "Problem", warn: "Needs a look", info: "Worth knowing", ok: "Fine" };
const tone = (s: Severity) => (s === "bad" ? "bad" : s === "warn" ? "look" : s === "info" ? "know" : "good");
const rank: Record<Severity, number> = { bad: 0, warn: 1, info: 2, ok: 3 };

/** The issue picked, or the first one, as the list marks it. */
export function pickedIssue(issues: Issue[], pick: HomePick) {
  return issues.find((i) => i.id === pick.issue) ?? issues[0] ?? null;
}

/** The issue as a pick: it and its part, lit when asked. */
export const pickOf = (i: Issue, lit = false): HomePick => ({ issue: i.id, part: i.part ?? null, lit: lit && !!i.part });

/** Each part something is about, with its most serious issue first. */
function pinsOf(issues: Issue[], pc: PC) {
  const by = new Map<string, Issue[]>();
  for (const i of issues) if (i.part && pc.parts?.[i.part]) by.set(i.part, [...(by.get(i.part) ?? []), i]);
  return [...by.entries()].map(([part, list]) => ({ part, list: [...list].sort((a, b) => rank[a.severity] - rank[b.severity]) }));
}

/** A figure in its own unit: temperatures in the viewer's, space in GB or TB. */
function useFigureText() {
  const temp = useTemp();
  return (value: number, unit: IssueFigure["unit"]) =>
    unit === "°C" ? temp(value, { mark: "degree" }) : unit === "%" ? `${value}%` : value >= 1000 ? `${(value / 1000).toFixed(1)} TB` : `${value} GB`;
}

/** What the note on the model says: the part, its figure, and what the figure is read against. A part with no issue says its temperature now. */
export function noteOf(issue: Issue | null, part: string | null, pc: PC): { part: string; value: number | null; unit: IssueFigure["unit"]; at?: string; than?: IssueFigure["than"] } | null {
  const id = issue?.part ?? part;
  const p = id ? pc.parts?.[id] : undefined;
  if (!p) return null;
  const f = issue?.figure;
  if (f) return { part: shortType(p.type), value: f.value, unit: f.unit, at: f.at, than: f.than };
  return { part: shortType(p.type), value: p.temp ?? null, unit: "°C", at: p.temp != null ? "now" : undefined };
}

/**
 * Everything drawn over the 3D PC: a pin on each part something is about, and for the picked one a note written on the
 * scene the way a drawing is annotated, a hairline from the pin to the part's name and its figure. The note says only
 * what the list beside it doesn't: the reading, and what it's read against. The words and what to do stay in the list.
 * Where there's no list (My PC) `onOpen` adds the issue's action under the note, as a quiet link, and `dock="foot"`
 * keeps the note in the stage's lower left, clear of the labels the scene draws itself.
 * Pins and the note follow the parts as the model turns: the scene says where each part is every time it draws, and
 * they're moved straight away, without drawing the page again.
 */
export function StageMarks({ issues, heat, onOpen, dock = "pin" }: { issues: Issue[]; heat: boolean; onOpen?: (i: Issue) => void; dock?: "pin" | "foot" }) {
  const { pc } = useApp();
  const temp = useTemp();
  const inUnit = useTempText();
  const fig = useFigureText();
  const { pick, setPick } = usePick();
  const marks = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const last = useRef<Map<string, LabelPoint>>(new Map());
  const box = useRef<Box | null>(null);
  const pins = pinsOf(issues, pc);
  // The note is on the picked issue's part, or on a part picked on the ruler that nothing is about; with nothing picked,
  // on the first part something is about.
  const lone = pick.lit && pick.part && !pick.issue ? pick.part : null;
  const cur = lone ? null : pick.issue ? issues.find((i) => i.id === pick.issue) ?? null : issues.find((i) => i.part && pc.parts?.[i.part]) ?? null;
  const said = noteOf(cur, lone, pc);
  const curPart = said ? cur?.part ?? lone : null;
  const at = useRef(curPart);
  at.current = curPart;
  const temps = heat ? Object.entries(pc.parts ?? {}).filter(([, p]) => p.temp != null) : [];

  // Lays the pins, the temperatures and the note out from the last points the scene gave.
  const place = () => {
    const el = marks.current;
    if (!el) return;
    const pts = last.current;
    const find = (id: string) => pts.get(id) ?? pts.get(ALIAS[id] ?? "");
    const path = line.current, n = note.current, p = at.current ? find(at.current) : undefined;
    // Measured before anything moves, so the page lays out once.
    const shown = !!path && !!n && !!p && !p.off && getComputedStyle(path.parentElement!).display !== "none";
    const w = el.clientWidth, h = el.clientHeight;
    const nw = shown ? n!.offsetWidth : 0, nh = shown ? n!.offsetHeight : 0;
    // The line runs between the figure and what it's read against: the top of the caption, or under the whole note.
    const cap = shown ? n!.querySelector<HTMLElement>(".f-note-cap, .f-note-go") : null;
    const rise = shown ? (cap ? cap.offsetTop : nh) : 0;
    for (const m of el.querySelectorAll<HTMLElement>("[data-at]")) {
      const q = find(m.dataset.at!);
      if (!q || q.off) { delete m.dataset.placed; continue; }
      m.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
      m.dataset.placed = "";
    }
    if (!path || !n) return;
    if (!shown || !p) { path.setAttribute("d", ""); delete n.dataset.placed; return; }
    const px = Math.round(p.x), py = Math.round(p.y);
    if (dock === "foot") {
      // Docked in the stage's lower left, under labels the scene draws itself: the line runs along under the figure,
      // then straight up to the pin.
      const x = EDGE, y = Math.round(h - (nh - rise) - FOOT);
      n.style.transform = `translate(${x}px, ${y - rise}px)`;
      n.dataset.side = "left";
      n.removeAttribute("data-over");
      n.dataset.placed = "";
      path.setAttribute("d", py < y - 12 ? `M${x} ${y}H${px}V${py + 9}` : `M${x} ${y}H${px - 9}`);
      return;
    }
    // The note stands on its line: the name and figure above it, what it's read against below. It goes on the side of
    // the pin with room for it, just clear of the model where there's ground for it; where there isn't, it lies over the
    // model's edge and takes a faint wash of the ground under its words, so they keep their contrast.
    const b = box.current;
    const left = p.x - nw - GAP >= EDGE;
    const x = left
      ? Math.max(EDGE, Math.min(p.x - GAP, b ? b.x0 - 16 : p.x - GAP) - nw)
      : Math.min(w - nw - EDGE, Math.max(p.x + GAP, b ? b.x1 + 16 : p.x + GAP));
    const over = !!b && (left ? x + nw > b.x0 - 4 : x < b.x1 + 4);
    const y = Math.round(Math.min(Math.max(p.y, rise + 8), h - (nh - rise) - 8));
    n.style.transform = `translate(${Math.round(x)}px, ${y - rise}px)`;
    n.dataset.side = left ? "left" : "right";
    n.toggleAttribute("data-over", over);
    n.dataset.placed = "";
    const from = Math.round(left ? x : x + nw), to = left ? px - 9 : px + 9;
    path.setAttribute("d", y === py ? `M${from} ${y}H${to}` : `M${from} ${y}H${Math.round(left ? px - 9 - Math.abs(py - y) : px + 9 + Math.abs(py - y))}L${to} ${py}`);
  };
  const placeRef = useRef(place);
  placeRef.current = place;

  useEffect(() => {
    const stop = getStage().scene.watch?.((points, b) => {
      last.current = new Map(points.map((p) => [p.id, p]));
      box.current = b;
      placeRef.current();
    });
    return () => { stop?.(); };
  }, []);
  // A new pick or the heat view: lay out again from where the parts were last drawn.
  useLayoutEffect(() => { place(); });

  return (
    <div className="f-marks" ref={marks}>
      <svg className="f-leader" aria-hidden="true"><path ref={line} /></svg>
      {temps.map(([id, p]) => (
        <span key={`t-${id}`} className={`f-heat${p.warn ? " hot" : ""}`} data-at={id} aria-hidden="true">
          <span><small>{shortType(p.type)}</small>{temp(p.temp, { mark: "degree" })}</span>
        </span>
      ))}
      {pins.map(({ part, list }) => {
        const top = list[0], on = curPart === part;
        const name = shortType(pc.parts![part].type);
        return (
          <button
            key={part} type="button" className={`f-pin ${tone(top.severity)}`} data-at={part} aria-pressed={on}
            aria-label={`${SEVERITY_WORD[top.severity]} on the ${name.toLowerCase()}: ${inUnit(top.title)}`}
            onClick={() => setPick(on && pick.lit ? { ...pickOf(cur ?? top), lit: false } : pickOf(on && cur ? cur : top, true))}
          >
            <i aria-hidden="true">{list.length > 1 ? list.length : null}</i>
          </button>
        );
      })}
      {said && (
        <div className={`f-note${cur ? ` ${tone(cur.severity)}` : ""}`} ref={note} role="note" aria-label={`${said.part} on the model`}>
          <span className="f-note-part">{said.part}</span>
          {said.value != null && <b className="f-note-fig">{fig(said.value, said.unit)}</b>}
          {(said.at || said.than) && (
            <span className="f-note-cap">
              {said.at && <span>{said.at}</span>}
              {said.than && <span>{said.than.label} {fig(said.than.value, said.unit)}</span>}
            </span>
          )}
          {onOpen && cur && <button type="button" className="f-note-go" onClick={() => onOpen(cur)}>{cur.action || "Open"}</button>}
        </div>
      )}
    </div>
  );
}

/**
 * The parts beside the model, top to bottom, the way a floor ruler stands beside a building: a dot on each part
 * something is about, in its status color. Choosing a part lights it on the model, and puts the note on it.
 */
export function PartRuler({ issues }: { issues: Issue[] }) {
  const { pc } = useApp();
  const { pick, setPick } = usePick();
  const ids = RULER.filter((id) => pc.parts?.[id]);
  if (ids.length < 2) return null;
  const worst = (id: string) => issues.filter((i) => i.part === id).sort((a, b) => rank[a.severity] - rank[b.severity])[0];
  return (
    <div className="f-ruler" role="group" aria-label="Parts on the model">
      {ids.map((id) => {
        const p = pc.parts![id], w = worst(id), on = pick.lit && pick.part === id;
        const name = shortType(p.type);
        return (
          <button
            key={id} type="button" className={on ? "on" : undefined} aria-pressed={on} title={name}
            aria-label={w ? `${name}, ${SEVERITY_WORD[w.severity].toLowerCase()}` : name}
            onClick={() => setPick(on ? { ...pick, lit: false } : { issue: w?.id ?? null, part: id, lit: true })}
          >
            {partIcon[id]}
            {w && <i className={`f-ruler-dot ${tone(w.severity)}`} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/** Lights the picked part on the model while Home shows it, and lets go on leaving. */
export function useLitPart() {
  const { pick } = usePick();
  const part = pick.lit ? pick.part : null;
  useEffect(() => { getStage().scene.mark?.(part); }, [part]);
  useEffect(() => () => { getStage().scene.mark?.(null); }, []);
}

