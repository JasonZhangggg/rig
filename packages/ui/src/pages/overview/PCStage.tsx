import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Issue, IssueFigure, PC, Severity } from "@rig/core";
import { getStage } from "../../components/Stage";
import { useApp, useTemp, useTempText } from "../../state";
import type { LabelPoint } from "../../sceneLabels";
import { shortType } from "../shared";

// Home's PC as the page's centre: pins on the parts that something in Things to look at is about, and the picked part lit.
// The pins, the list's rows and the Temperatures now rows share one pick, so choosing in any of them shows it in all.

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

/** Names an issue's part may use for an anchor the 3D view calls something else. */
const ALIAS: Record<string, string> = { hdd: "ssd", board: "motherboard", motherboard: "board" };

export const SEVERITY_WORD: Record<Severity, string> = { bad: "Problem", warn: "Needs a look", info: "Worth knowing", ok: "Fine" };
const tone = (s: Severity) => (s === "bad" ? "bad" : s === "warn" ? "look" : s === "info" ? "know" : "good");
const rank: Record<Severity, number> = { bad: 0, warn: 1, info: 2, ok: 3 };

/** The issue picked, or the first one, as the list marks it. A part picked on its own picks no issue. */
export function pickedIssue(issues: Issue[], pick: HomePick) {
  if (!pick.issue && pick.part) return null;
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

/** The figure an issue is about: the part, its reading, and what the reading is read against. A part with no issue gives its temperature now. */
export function noteOf(issue: Issue | null, part: string | null, pc: PC): { part: string; value: number | null; unit: IssueFigure["unit"]; at?: string; than?: IssueFigure["than"] } | null {
  const id = issue?.part ?? part;
  const p = id ? pc.parts?.[id] : undefined;
  if (!p) return null;
  const f = issue?.figure;
  if (f) return { part: shortType(p.type), value: f.value, unit: f.unit, at: f.at, than: f.than };
  return { part: shortType(p.type), value: p.temp ?? null, unit: "°C", at: p.temp != null ? "now" : undefined };
}

/**
 * What's drawn over the 3D PC: a pin on each part something is about, in its status color, and nothing else. Figures and
 * words live in the cards beside the model; the pin for the picked part grows, and the part lights up on the model.
 * Pins follow the parts as the model turns: the scene says where each part is every time it draws, and they're moved
 * straight away, without drawing the page again.
 */
export function StageMarks({ issues }: { issues: Issue[] }) {
  const { pc } = useApp();
  const inUnit = useTempText();
  const { pick, setPick } = usePick();
  const marks = useRef<HTMLDivElement>(null);
  const last = useRef<Map<string, LabelPoint>>(new Map());
  const pins = pinsOf(issues, pc);
  const cur = pick.issue ? issues.find((i) => i.id === pick.issue) ?? null : null;
  const curPart = pick.part ?? cur?.part ?? null;

  const place = () => {
    const el = marks.current;
    if (!el) return;
    const pts = last.current;
    const find = (id: string) => pts.get(id) ?? pts.get(ALIAS[id] ?? "");
    for (const m of el.querySelectorAll<HTMLElement>("[data-at]")) {
      const q = find(m.dataset.at!);
      if (!q || q.off) { delete m.dataset.placed; continue; }
      m.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
      m.dataset.placed = "";
    }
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
  useLayoutEffect(() => { place(); });

  return (
    <div className="f-marks" ref={marks}>
      {pins.map(({ part, list }) => {
        const top = list[0], on = pick.lit && curPart === part;
        const name = shortType(pc.parts![part].type);
        const mine = cur && cur.part === part ? cur : top;
        return (
          <button
            key={part} type="button" className={`f-pin ${tone(top.severity)}`} data-at={part} aria-pressed={on}
            aria-label={`${SEVERITY_WORD[top.severity]} on the ${name.toLowerCase()}: ${inUnit(top.title)}`}
            onClick={() => setPick(on ? { ...pickOf(mine), lit: false } : pickOf(mine, true))}
          >
            <i aria-hidden="true">{list.length > 1 ? list.length : null}</i>
          </button>
        );
      })}
    </div>
  );
}

/**
 * My PC's card for the picked pin, frosted over the stage's lower left: what it is, its figure and what that's read
 * against, and what to do. With nothing picked, the first issue about a part.
 */
export function IssueCard({ issues, onOpen }: { issues: Issue[]; onOpen: (i: Issue) => void }) {
  const { pc } = useApp();
  const inUnit = useTempText();
  const fig = useFigureText();
  const { pick } = usePick();
  const onParts = issues.filter((i) => i.part && pc.parts?.[i.part]);
  const cur = (pick.issue ? onParts.find((i) => i.id === pick.issue) : null) ?? onParts[0];
  if (!cur) return null;
  const n = noteOf(cur, null, pc);
  return (
    <section className={`pc-issue ${tone(cur.severity)}`} aria-label={`${SEVERITY_WORD[cur.severity]}: ${n?.part ?? ""}`}>
      <p className="pc-issue-part"><i aria-hidden="true" />{n?.part}<span>{SEVERITY_WORD[cur.severity]}</span></p>
      <h2>{inUnit(cur.title)}</h2>
      {n?.value != null && cur.figure && (
        <p className="f-todo-fig"><b>{fig(n.value, n.unit)}</b>{n.at && <span>{n.at}</span>}{n.than && <span>{n.than.label} {fig(n.than.value, n.unit)}</span>}</p>
      )}
      <button type="button" className="pc-issue-go" onClick={() => onOpen(cur)}>{cur.action || "Open"}</button>
    </section>
  );
}

/** The worst issue about a part, if any. */
export function worstFor(issues: Issue[], id: string) {
  return issues.filter((i) => i.part === id || ALIAS[i.part ?? ""] === id).sort((a, b) => rank[a.severity] - rank[b.severity])[0];
}

/** Lights the picked part on the model while Home shows it, and lets go on leaving. */
export function useLitPart() {
  const { pick } = usePick();
  const part = pick.lit ? pick.part : null;
  useEffect(() => { getStage().scene.mark?.(part); }, [part]);
  useEffect(() => () => { getStage().scene.mark?.(null); }, []);
}

