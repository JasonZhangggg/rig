import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Issue, IssueFigure, PC, Severity } from "@rig/core";
import { getStage } from "../../components/Stage";
import { useApp, useTemp, useTempText } from "../../state";
import type { LabelPoint } from "../../sceneLabels";
import { issueAction, partIcon, shortType } from "../shared";

// Home's PC as the page's centre: pins on the parts that something in Things to look at is about, a leader line from the
// picked pin to a glass card that says what it is, and a ruler of the parts beside the model. The list, the pins, the
// card and the ruler share one pick, so choosing in any of them shows the same thing in all of them.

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

export const SEVERITY_WORD: Record<Severity, string> = { bad: "Problem", warn: "Needs a look", info: "Worth knowing", ok: "Fine" };
const tone = (s: Severity) => (s === "bad" ? "bad" : s === "warn" ? "look" : s === "info" ? "know" : "good");
const rank: Record<Severity, number> = { bad: 0, warn: 1, info: 2, ok: 3 };

/** The issue picked, or the first one: the card always says something when there's something to say. */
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
export function useFigureText() {
  const temp = useTemp();
  return (value: number, unit: IssueFigure["unit"]) =>
    unit === "°C" ? temp(value, { mark: "degree" }) : unit === "%" ? `${value}%` : value >= 1000 ? `${(value / 1000).toFixed(1)} TB` : `${value} GB`;
}

/** The reading an issue is about, in one line: "76° in Baldur's Gate 3 · usual 71°", "120 GB free on C of 500 GB". */
export function figureLine(f: IssueFigure, fig: (value: number, unit: IssueFigure["unit"]) => string) {
  const head = [fig(f.value, f.unit), f.at].filter(Boolean).join(" ");
  if (!f.than) return head;
  return f.than.label === "of" ? `${head} of ${fig(f.than.value, f.unit)}` : `${head} · ${f.than.label} ${fig(f.than.value, f.unit)}`;
}

const Prev = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5 7 10l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Next = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/**
 * Everything Home draws over the 3D PC: a pin on each part something is about, the leader line to the card, the card,
 * and in the heat view each part's temperature on the part. Pins follow the parts as the model turns: the scene says
 * where each part is every time it draws, and the pins are moved straight away, without drawing the page again.
 */
export function StageMarks({ issues, heat, onOpen }: { issues: Issue[]; heat: boolean; onOpen: (i: Issue) => void }) {
  const { pc } = useApp();
  const temp = useTemp();
  const inUnit = useTempText();
  const fig = useFigureText();
  const { pick, setPick } = usePick();
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const last = useRef<Map<string, LabelPoint>>(new Map());
  const cur = pickedIssue(issues, pick);
  const curPart = cur?.part ?? null;
  const at = useRef(curPart);
  at.current = curPart;
  const pins = pinsOf(issues, pc);
  const temps = heat ? Object.entries(pc.parts ?? {}).filter(([, p]) => p.temp != null) : [];

  // Lays the pins, the temperatures and the leader out from the last points the scene gave.
  const place = () => {
    const el = box.current;
    if (!el) return;
    const pts = last.current;
    const find = (id: string) => pts.get(id) ?? pts.get(ALIAS[id] ?? "");
    const path = line.current, c = card.current, p = at.current ? find(at.current) : undefined;
    // Measured before anything moves, so the page lays out once.
    const shown = !!path && !!c && !!p && !p.off && getComputedStyle(path.parentElement!).display !== "none";
    const r = shown ? c!.getBoundingClientRect() : null, o = shown ? el.getBoundingClientRect() : null;
    for (const n of el.querySelectorAll<HTMLElement>("[data-at]")) {
      const q = find(n.dataset.at!);
      if (!q || q.off) { delete n.dataset.placed; continue; }
      n.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
      n.dataset.placed = "";
    }
    if (!path) return;
    if (!r || !o || !p || !r.width) { path.setAttribute("d", ""); return; }
    // From the card's edge nearest the pin to the pin: straight up from its top when the pin is above it, otherwise
    // level with its title from the side, then across.
    const left = r.left - o.left, right = r.right - o.left, top = r.top - o.top;
    const px = Math.round(p.x), py = Math.round(p.y);
    if (p.x > left + 24 && p.x < right - 24 && p.y < top) { path.setAttribute("d", `M${px} ${Math.round(top)}V${py}`); return; }
    const x = Math.round(p.x < left ? left : right), y = Math.round(top + 30);
    path.setAttribute("d", `M${x} ${y}H${Math.round((x + p.x) / 2)}L${px} ${py}`);
  };
  const placeRef = useRef(place);
  placeRef.current = place;

  useEffect(() => {
    const stop = getStage().scene.watch?.((points) => {
      last.current = new Map(points.map((p) => [p.id, p]));
      placeRef.current();
    });
    return () => { stop?.(); };
  }, []);
  // A new pick, a new card or the heat view: lay out again from where the parts were last drawn.
  useLayoutEffect(() => { place(); });

  const n = issues.length, idx = cur ? issues.indexOf(cur) : -1;
  const step = (by: number) => { const next = issues[(idx + by + n) % n]; setPick(pickOf(next, pick.lit)); };
  return (
    <>
    <div className="f-marks" ref={box}>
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
            onClick={() => setPick(on && pick.lit ? { ...pickOf(top), lit: false } : pickOf(on && cur ? cur : top, true))}
          >
            <i aria-hidden="true">{list.length > 1 ? list.length : null}</i>
          </button>
        );
      })}
    </div>
      {cur && (
        <div className={`f-issue ${tone(cur.severity)}`} ref={card} role="group" aria-label="Picked from Things to look at">
          <p className="f-issue-part">
            <i className={`f-dot ${tone(cur.severity)}`} aria-hidden="true" />
            <span className="sr-only">{SEVERITY_WORD[cur.severity]}: </span>
            {cur.part && pc.parts?.[cur.part] ? shortType(pc.parts[cur.part].type) : SEVERITY_WORD[cur.severity]}
          </p>
          <b className="f-issue-title">{inUnit(cur.title)}</b>
          {cur.figure && <p className="f-issue-fig">{figureLine(cur.figure, fig)}</p>}
          <div className="f-issue-foot">
            <button type="button" className="f-issue-go" onClick={() => onOpen(cur)}>{issueAction(cur)}</button>
            {n > 1 && (
              <div className="f-step" role="group" aria-label="Things to look at">
                <button type="button" aria-label="Previous" onClick={() => step(-1)}><Prev /></button>
                <span aria-live="polite">{idx + 1} / {n}</span>
                <button type="button" aria-label="Next" onClick={() => step(1)}><Next /></button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The parts beside the model, top to bottom, the way a floor ruler stands beside a building: a dot on each part
 * something is about, in its status color. Choosing a part lights it on the model, and shows its issue in the card.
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
            onClick={() => setPick(on ? { ...pick, lit: false } : { issue: w?.id ?? pick.issue, part: id, lit: true })}
          >
            {partIcon[id]}
            {w && <i className={`f-ruler-dot ${tone(w.severity)}`} aria-hidden="true" />}
            {on && <span className="f-ruler-tag" aria-hidden="true">{name}</span>}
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

