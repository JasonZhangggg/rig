import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { spaceText, type Issue, type IssueFigure, type PC, type Severity } from "@rig/core";
import { getStage } from "../../components/Stage";
import { useApp, useTemp, useTempText } from "../../state";
import type { LabelPoint } from "../../sceneLabels";
import { issueAction, shortType } from "../shared";
import { Popover } from "./Popover";
import { stayAfterDone } from "./done";

// The PC in 3D on Home and My PC: pins on the parts that something in Things to look at is about and, on My PC, a leader
// line from the picked pin to a glass card that says what it is. The list, the pins and the card share one pick, so
// choosing in any of them shows the same thing in all of them.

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
    unit === "°C" ? temp(value, { mark: "degree" }) : unit === "%" ? `${value}%` : spaceText(value);
}

/** The reading an issue is about, in one line: "76° in Baldur's Gate 3, usually 71°", "120 GB free on C of 500 GB". */
export function figureLine(f: IssueFigure, fig: (value: number, unit: IssueFigure["unit"]) => string) {
  const head = [fig(f.value, f.unit), f.at].filter(Boolean).join(" ");
  if (!f.than) return head;
  return f.than.label === "of" ? `${head} of ${fig(f.than.value, f.unit)}` : `${head}, ${f.than.label === "usual" ? "usually" : f.than.label} ${fig(f.than.value, f.unit)}`;
}

/** The least room between a pin's card and the stage's side. */
const EDGE = 8;

/** Under this width a pin's card is a sheet from the bottom, as Home's other panels are: the 3D view is too small to hold it. */
const SHEET = "(max-width: 559px)";
const onSheet = (changed: () => void) => {
  const m = typeof window === "undefined" ? undefined : window.matchMedia?.(SHEET);
  m?.addEventListener?.("change", changed);
  return () => m?.removeEventListener?.("change", changed);
};
const useSheet = () => useSyncExternalStore(onSheet, () => typeof window !== "undefined" && !!window.matchMedia?.(SHEET).matches, () => false);

const Prev = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5 7 10l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Close = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>;
const Done = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5.5 10.4 3 3 6-6.8" /></svg>;
const Next = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/**
 * Everything drawn over the 3D PC: a pin on each part something is about and, on My PC, the leader line to the card, the card,
 * and in the heat view each part's temperature on the part. Pins follow the parts as the model turns: the scene says
 * where each part is every time it draws, and the pins are moved straight away, without drawing the page again.
 */
export function StageMarks({ issues, heat, onOpen, onDone, card: withCard = true }: { issues: Issue[]; heat: boolean; onOpen?: (i: Issue) => void; onDone?: (i: Issue) => void; card?: boolean }) {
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
  // Without the big card (Home), a pin opens a small card of its own beside it, so the dot always says what it is.
  const [opened, setOpened] = useState<string | null>(null);
  const [named, setNamed] = useState<string | null>(null);
  const openedPin = withCard ? null : pins.find((p) => p.part === opened) ?? null;
  const sheet = useSheet();
  useEffect(() => {
    // The sheet looks after Escape and a tap outside itself.
    if (!openedPin || sheet) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpened(null);
      box.current?.querySelector<HTMLElement>(`[data-at="${openedPin.part}"] .f-pin`)?.focus();
    };
    const away = (e: PointerEvent) => { if (!(e.target instanceof Element && e.target.closest(".f-pin-at"))) setOpened(null); };
    window.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", away, true);
    return () => { window.removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", away, true); };
  }, [openedPin?.part, sheet]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const pops = new Map([...el.querySelectorAll<HTMLElement>(".f-pin-at > :is(.f-pin-tip, .f-pin-card)")].map((e) => [e.parentElement, { e, w: e.offsetWidth, h: e.offsetHeight }]));
    const W = el.clientWidth, H = el.clientHeight;
    for (const n of el.querySelectorAll<HTMLElement>("[data-at]")) {
      const q = find(n.dataset.at!);
      if (!q || q.off) { delete n.dataset.placed; continue; }
      // To a tenth of a pixel: on whole ones a pin ticks along while the PC under it turns smoothly.
      n.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`;
      n.dataset.placed = "";
      // A pin's label and card open toward the middle of the model, so they stay on it.
      if (n.classList.contains("f-pin-at")) {
        const right = q.x <= W / 2, down = q.y <= H * 0.55;
        n.dataset.x = right ? "right" : "left";
        n.dataset.y = down ? "down" : "up";
        // Where the stage is barely bigger than the card, it slides back in so none of it is cut off or under the parts.
        const pop = pops.get(n);
        if (pop) {
          const left = right ? q.x + 18 : q.x - 18 - pop.w, top = down ? q.y - 14 : q.y + 14 - pop.h;
          const sx = Math.round(Math.max(EDGE, Math.min(left, W - EDGE - pop.w)) - left);
          const sy = Math.round(Math.max(EDGE, Math.min(top, H - EDGE - pop.h)) - top);
          pop.e.style.translate = sx || sy ? `${sx}px ${sy}px` : "";
        }
      }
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
  // What a pin's card says about each thing on its part, beside the pin or, on a phone, in the sheet.
  const pinItems = (list: Issue[]) => list.map((i) => (
    <div key={i.id} className="f-pin-item">
      <p className="f-issue-part"><i className={`f-dot ${tone(i.severity)}`} aria-hidden="true" />{SEVERITY_WORD[i.severity]}</p>
      <b className="f-issue-title">{inUnit(i.title)}</b>
      {i.figure && <p className="f-issue-fig">{figureLine(i.figure, fig)}</p>}
      <div className="f-issue-acts">
        {onOpen && <button type="button" className="f-issue-go" onClick={() => { setOpened(null); onOpen(i); }}>{issueAction(i)}</button>}
        {onDone && <button type="button" className="f-issue-done" onClick={(e) => { stayAfterDone(e.currentTarget); if (list.length === 1) setOpened(null); onDone(i); }}><Done />Mark done</button>}
      </div>
    </div>
  ));
  const sheetAt = openedPin && sheet ? box.current?.querySelector<HTMLElement>(`[data-at="${openedPin.part}"] .f-pin`) : null;
  return (
    <>
    <div className="f-marks" ref={box}>
      {withCard && <svg className="f-leader" aria-hidden="true"><path ref={line} /></svg>}
      {temps.map(([id, p]) => (
        <span key={`t-${id}`} className={`f-heat${p.warn ? " hot" : ""}`} data-at={id} aria-hidden="true">
          <span><small>{shortType(p.type)}</small>{temp(p.temp, { mark: "degree" })}</span>
        </span>
      ))}
      {pins.map(({ part, list }) => {
        const top = list[0], on = curPart === part, open = openedPin?.part === part;
        const name = shortType(pc.parts![part].type);
        const label = list.length > 1 ? `${list.length} things on the ${name.toLowerCase()}` : `${SEVERITY_WORD[top.severity]} on the ${name.toLowerCase()}: ${inUnit(top.title)}`;
        return (
          <span key={part} className="f-pin-at" data-at={part}>
            <button
              type="button" className={`f-pin ${tone(top.severity)}`} aria-pressed={withCard ? on : undefined} aria-expanded={withCard ? undefined : open}
              aria-label={label}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") setNamed(part); }} onPointerLeave={() => setNamed(null)}
              onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setNamed(part); }} onBlur={() => setNamed(null)}
              onClick={() => {
                setPick(on && pick.lit && (withCard || open) ? { ...pickOf(top), lit: false } : pickOf(on && cur ? cur : top, true));
                if (!withCard) setOpened(open ? null : part);
              }}
            >
              <i aria-hidden="true">{list.length > 1 ? list.length : null}</i>
            </button>
            {/* Pointing at the pin names what it's about; pressing it opens the card with what to do. */}
            {!open && named === part && (
              <span className={`f-pin-tip ${tone(top.severity)}`} aria-hidden="true">
                <small><i className={`f-dot ${tone(top.severity)}`} />{SEVERITY_WORD[top.severity]} on the {name.toLowerCase()}</small>
                <b>{list.length > 1 ? `${list.length} things to look at` : inUnit(top.title)}</b>
              </span>
            )}
            {open && !sheet && (
              <div className="f-pin-card" role="group" aria-label={`On the ${name.toLowerCase()}`}>
                <p className="f-issue-part">{name}</p>
                <button type="button" className="f-pin-close" aria-label="Close" onClick={() => { setOpened(null); }}><Close /></button>
                {pinItems(list)}
              </div>
            )}
          </span>
        );
      })}
    </div>
      {openedPin && sheetAt && (
        <Popover anchor={sheetAt} label={shortType(pc.parts![openedPin.part].type)} onClose={() => setOpened(null)}>
          {pinItems(openedPin.list)}
        </Popover>
      )}
      {withCard && cur && (
        <div className={`f-issue ${tone(cur.severity)}`} ref={card} data-stage-clear role="group" aria-label="Picked from Things to look at">
          <p className="f-issue-part">
            <i className={`f-dot ${tone(cur.severity)}`} aria-hidden="true" />
            <span className="sr-only">{SEVERITY_WORD[cur.severity]}: </span>
            {cur.part && pc.parts?.[cur.part] ? shortType(pc.parts[cur.part].type) : SEVERITY_WORD[cur.severity]}
          </p>
          <b className="f-issue-title">{inUnit(cur.title)}</b>
          {cur.figure && <p className="f-issue-fig">{figureLine(cur.figure, fig)}</p>}
          <div className="f-issue-foot">
            <div className="f-issue-acts">
              <button type="button" className="f-issue-go" onClick={() => onOpen?.(cur)}>{issueAction(cur)}</button>
              {onDone && <button type="button" className="f-issue-done" aria-label={`Mark done: ${inUnit(cur.title)}`} onClick={(e) => { stayAfterDone(e.currentTarget); onDone(cur); }}><Done />Done</button>}
            </div>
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

/** Lights the picked part on the model while Home shows it, and lets go on leaving. */
export function useLitPart() {
  const { pick } = usePick();
  const part = pick.lit ? pick.part : null;
  useEffect(() => { getStage().scene.mark?.(part); }, [part]);
  useEffect(() => () => { getStage().scene.mark?.(null); }, []);
}

