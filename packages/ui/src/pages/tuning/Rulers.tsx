// The Tune page's list: every setting worth a try on its own line from the least to the most, so what's now, what to try
// and how far it goes are one look. A line opens into the setting itself.
import { Loading } from "../../components/Loading";
import { copy, menuOn } from "../../components/Menu";
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { dialOf, dialSays, dialTo, isChange, keyOf, runWords, SHUT_WORDS, type Advice, type Dial, type Setting, type SheetPart, type Tool, type ToolAt } from "@rig/core";
import { spring } from "../../spring";
import { reducedMotion } from "../../appearance";
import { arrows, byKeys } from "./draw";
import { PsuAsk } from "./PsuAsk";
import { TimingsAsk } from "./TimingsAsk";
import { useActions, useAppSelector } from "../../state";
import { Quiet } from "./Quiet";
import { useRuns, type Runs } from "./runs";
import { AdviceStage, RiskMark } from "./Stage";
import { useTuning } from "./useTuning";

const PARTS: [SheetPart, string][] = [["gpu", "Graphics card"], ["fans", "Fans"], ["ram", "Memory"], ["cpu", "Processor"], ["motherboard", "Motherboard"], ["psu", "Power supply"], ["display", "Screen"], ["ssd", "Storage"], ["network", "Network"], ["audio", "Sound"], ["battery", "Battery"], ["windows", "Windows"]];

/** What's worth opening: first what's under way, also when Rig's advice about it is gone because it worked. What was kept is under Kept, further down the page. */
function openable(advice: readonly Advice[], runs: Runs): Advice[] {
  const mine = advice.filter((a) => isChange(a) || a.state === "waiting"), going = runs.runs.filter((r) => !r.kept);
  const first = going.map((r): Advice => mine.find((a) => keyOf(a) === r.key && isChange(a)) ?? r.advice);
  return [...first, ...mine.filter((a) => !runs.of(keyOf(a)))];
}

/** `part`: the one a link asked for, brought into view once the list is here, then `onShown`. */
export function Rulers({ open, onOpen: setOpen, part: asked, onShown }: { open: string | null; onOpen: (key: string | null) => void; part?: string | null; onShown?: () => void }) {
  const { tuning, reading, events, setPsu } = useTuning(), runs = useRuns(), chips = useAppSelector((c) => c.pc.units, Object.is)?.filter((u) => u.part === "gpu") ?? [];
  useEffect(() => {
    if (!asked || reading) return;
    // Nothing to try there: what was kept of it, or what needs nothing.
    const kept = runs.runs.some((r) => r.kept && r.advice.part === asked), at = document.getElementById(`tu-${asked}`) ?? document.querySelector<HTMLElement>(`.tu-line[data-part="${asked}"] button`) ?? (kept ? document.getElementById("tn-kept-h") : null) ?? document.querySelector<HTMLElement>(".tu-quiet button");
    if (at) { at.scrollIntoView?.({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" }); at.focus({ preventScroll: true }); }
    onShown?.();
  }, [asked, reading]); // eslint-disable-line react-hooks/exhaustive-deps
  // Room for the first lines, so what's under the list isn't pushed down as they come.
  if (reading) return <Loading rows={6}>Looking through your log…</Loading>;
  const list = openable(tuning.advice, runs), going = list.filter((a) => !!runs.of(keyOf(a)));
  const first = list.filter((a) => a.state === "careful" && !going.includes(a)), rest = list.filter((a) => a.state !== "careful" && !going.includes(a));
  const why = tuning.shut && SHUT_WORDS[tuning.shut];
  if (!tuning.advice.length && !list.length) return why ? <p className="tu-shut">{why}</p> : null;
  const line = (a: Advice) => <Line key={keyOf(a)} a={a} open={open === keyOf(a)} onOpen={() => setOpen(open === keyOf(a) ? null : keyOf(a))} runs={runs} events={events} setPsu={setPsu} />;
  return (
    <div className="tu tu-all">
      {why && <p className="tu-shut">{why}</p>}
      {list.some((a) => isChange(a) && a.tool && dialOf(a.tool)) && <div className="tu-key" aria-hidden="true"><span><i />Current</span><span><i className="is-try" />Worth a try</span></div>}
      {going.length > 0 && <section className="tu-rows"><h2>Under way</h2>{going.map(line)}</section>}
      {first.length > 0 && <section className="tu-rows"><h2>Put right first</h2>{first.map(line)}</section>}
      {PARTS.map(([part, name]) => {
        const mine = rest.filter((a) => a.part === part), of = (u: string) => mine.filter((a) => (a.unit ?? chips[0]?.id) === u);
        // A PC with something to try on two graphics chips has a list for each, by its name.
        const each = part === "gpu" ? chips.map((c): [string, Advice[]] => [c.name, of(c.id)]).filter(([, l]) => l.length > 0) : [];
        return (each.length > 1 ? each : mine.length ? [[name, mine] as const] : []).map(([title, l], i) => <section key={title} className="tu-rows"><h2 id={i ? undefined : `tu-${part}`} tabIndex={i ? undefined : -1}>{title}</h2>{l.map(line)}</section>);
      })}
      <Quiet advice={tuning.advice} />
    </div>
  );
}

function Line({ a, open, onOpen, runs, events, setPsu }: { a: Advice; open: boolean; onOpen: () => void } & Pick<Parameters<typeof AdviceStage>[0], "runs" | "events" | "setPsu">) {
  const pc = useAppSelector((c) => c.pc), { ask } = useActions(), id = useId(), run = runs.of(keyOf(a)), change = isChange(a) ? a : undefined, tool = change?.tool, dial = useMemo(() => dialOf(tool), [tool]);
  // Where a person moved it, while it's still a place on the scale: the log can come in and change what the scale holds.
  const [moved, setV] = useState<number>(), [from, setFrom] = useState<ToolAt>(), v = moved !== undefined && dial?.stops.includes(moved) ? moved : dial?.start ?? 0;
  if (a.state === "waiting" && a.id === "mem.timings") return <div className="tu-line is-ask"><TimingsAsk pc={pc} need={a.need} /></div>;
  if (a.state === "waiting" && a.id === "psu.room") return <div className="tu-line is-ask"><PsuAsk onWatts={setPsu} /></div>;
  // Under way: it stands on the run's own values, which the setting under it moves.
  const typed = run, says = tool && dial ? dialSays(tool, v) : null, press = () => { if (!open && !run && tool && dial) setFrom(dialTo(tool, v)); onOpen(); };
  return (
    <div className={`tu-line row-whole${open ? " is-open" : ""}`} data-part={a.part} {...menuOn(a.title, () => [
      { label: open ? "Close" : "Open", run: press }, { label: "Ask about it", run: () => ask(`Should I change this on ${pc.name}: ${a.title}? What would it do, and what could go wrong?`, { fresh: true }) },
      "line", { label: "Copy", run: () => copy([a.title, says ? says.join(", ") : change?.set.map((x) => `${x.what}: ${x.now ? `${x.now} to ` : ""}${x.to}`).join("\n")].filter(Boolean).join("\n")) },
    ])}>
      <button type="button" className="tu-name row-opener" aria-expanded={open} aria-controls={id} onClick={press}>
        <b>{a.title}</b>
        <span>{change ? arrows(change.gain) : a.state === "waiting" ? a.need : ""}</span>
        {change && change.risk !== "none" && change.risk !== "low" && <RiskMark risk={change.risk} />}
      </button>
      {tool && dial && !typed ? <Ruler label={a.title} tool={tool} dial={dial} v={v} onV={setV} onDone={(x) => setFrom(dialTo(tool, x))} />
        : change ? <Words set={typed ? run.typed.filter((t) => t.on).map(({ what, to }) => ({ what, to })) : change.set.slice(0, 2)} /> : <div className="tu-dash" aria-hidden="true" />}
      {says && !typed ? <p className={`tu-out${v === dial!.now ? "" : " is-try"}`}><b>{says[0]}</b><span>{says[1]}</span></p>
        : <p className="tu-out"><b>{run ? runWords(run) : a.state === "waiting" ? "Not yet" : ""}</b><span>{a.state === "waiting" && a.seen ? `${a.seen.have} of ${a.seen.of} min` : ""}</span></p>}
      <div id={id} className="tu-under" hidden={!open}>{open && <AdviceStage bare a={a} runs={runs} events={events} setPsu={setPsu} from={from} />}</div>
    </div>
  );
}
/** A setting with nothing between its two ends: said, not drawn. */
const Words = ({ set }: { set: readonly Pick<Setting, "what" | "now" | "to">[] }) => <p className="tu-words">{set.map((s, i) => <span key={s.what}>{i > 0 && ", "}{s.now ? <>{s.now}<i aria-hidden="true">→</i><span className="sr-only"> to </span></> : `${s.what} `}<b>{s.to}</b></span>)}</p>;

const near = (d: Dial, v: number) => d.stops.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
function Ruler({ label, tool, dial: d, v, onV, onDone }: { label: string; tool: Tool; dial: Dial; v: number; onV: (v: number) => void; onDone: (v: number) => void }) {
  const box = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null), fill = useRef<HTMLDivElement>(null), held = useRef<{ id: number; dx: number } | null>(null);
  const share = (x: number) => (x - d.from) / (d.to - d.from), at = useRef<ReturnType<typeof spring>>();
  useEffect(() => {
    const now = share(d.now);
    const s = (at.current = spring(share(v), (p) => {
      if (knob.current) knob.current.style.transform = `translateX(${(p * 100).toFixed(3)}%)`;
      if (fill.current) fill.current.style.transform = `translateX(${(Math.min(now, p) * 100).toFixed(3)}%) scaleX(${Math.abs(p - now).toFixed(4)})`;
    }, 0.28));
    s.jump(share(v));
    return () => s.stop();
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = (e: PointerEvent) => { const r = box.current!.getBoundingClientRect(); return r.width ? (e.clientX - r.left) / r.width : 0; };
  const end = (e: PointerEvent) => { if (held.current?.id !== e.pointerId) return; held.current = null; at.current?.to(share(v)); onDone(v); };
  const step = (by: number) => { const all = [...new Set(d.stops)].sort((a, b) => (a - b) * Math.sign(d.to - d.from)), i = all.indexOf(near(d, v)), next = all[Math.max(0, Math.min(all.length - 1, i + by))]; onV(next); at.current?.jump(share(next)); onDone(next); };
  const [figure, words] = dialSays(tool, v);
  return (
    <div ref={box} className={`tu-ruler${d.open ? " is-open-ended" : ""}`}>
      <div className="tu-track" /><div ref={fill} className="tu-fill" />
      {d.stops.length <= 8 && [...new Set(d.stops)].map((s) => <i key={s} className="tu-stop" style={{ left: `${share(s) * 100}%` }} />)}
      <i className="tu-was" style={{ left: `${share(d.now) * 100}%` }} />
      <span className="tu-end">{d.ends[0]}</span><span className="tu-end is-last">{d.ends[1]}</span>
      <div ref={knob} className="tu-knob-at">
        <div className="tu-handle" role="slider" tabIndex={0} aria-label={label} aria-valuemin={Math.min(d.from, d.to)} aria-valuemax={Math.max(d.from, d.to)} aria-valuenow={v} aria-valuetext={`${figure}, ${words}`}
          onPointerDown={(e) => { if (held.current || e.button) return; held.current = { id: e.pointerId, dx: place(e) - (at.current?.x ?? 0) }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
          onPointerMove={(e) => { if (held.current?.id !== e.pointerId) return; const p = Math.max(0, Math.min(1, place(e) - held.current.dx)), n = near(d, d.from + p * (d.to - d.from)); at.current?.jump(p); if (n !== v) onV(n); }}
          onPointerUp={end} onPointerCancel={end}
          onKeyDown={(e) => byKeys(e, { step: (dx, dy) => step(Math.max(-4, Math.min(4, dx || dy))), home: () => { onV(d.start); at.current?.jump(share(d.start)); onDone(d.start); } })} />
      </div>
    </div>
  );
}
