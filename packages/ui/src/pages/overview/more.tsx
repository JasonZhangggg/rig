// Home widgets for the rest of Rig: the live chart, drive health, Changes, Windows events, games, upgrades, drivers,
// logs and manuals. Each is a list of hairline rows under a heading, opening its page when a row is pressed.
import { useMemo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { eventKinds, graphicsWord, eventTitle, gameLibrary, insightContext, isActive, noteWords, playWeek, recoveryRows, safetyRows, safetySummary, type DriveMap, type Game, type HistoryPoint, type PCEvent, type RecordingInfo, type Severity, spaceText } from "@rig/core";
import { useActions, useApp, useData, useMachineWord, useTemp } from "../../state";
import { useEventsRead } from "../Logs";
import { ReadFailed, readValue, useHistory, useHistoryRead, useRead, type Read } from "../../reads";
import { useManuals } from "../../manuals/useManuals";
import { ago, hours } from "../games/words";
import { serious } from "../logs/summary";
import { safetyHead } from "../safety/SafetyTab";
import { stateWord, whenRan } from "../logs/words";
import { shortType } from "../shared";
import { partOf, useUpgrades } from "../upgrades/PCUpgrades";
import type { OptValue } from "./layout";
import { EmptyNote, useFit, useLeads } from "./parts";
import { Go, type WidgetProps } from "./widgets";
import { useScrub, useTip, type TipContent } from "../../components/Tip";
import { dateText } from "../../dateText";
import { askAbout } from "../../askAbout";

const on = (opts: Record<string, OptValue>, key: string) => opts[key] !== false;
const fixed = (props: WidgetProps) => props.box.cols > 1;

// ----- Shared pieces -----

/** `roomy`: the figure shows only in a tall tile, where it fills room a short list would leave empty. */
function Head({ title, sub, figure, word, look, roomy }: { title: string; sub?: ReactNode; figure?: ReactNode; word?: string; look?: boolean; roomy?: boolean }) {
  return (
    <div className="pl-head">
      <div><h2>{title}</h2>{sub && <span className="f-faint">{sub}</span>}</div>
      {figure != null && <div className={`pl-figure${look ? " look" : ""}${roomy ? " roomy" : ""}`}><b>{figure}</b><span>{word}</span></div>}
    </div>
  );
}

export interface Line {
  key: string;
  title: ReactNode;
  meta?: ReactNode;
  /** A further line of detail, shown only where the tile has room to spare. */
  more?: ReactNode;
  /** A short figure or word on the right. */
  value?: ReactNode;
  sev?: Severity;
  /** A share from 0 to 1, drawn as a thin bar under the row. */
  meter?: number;
  tip?: TipContent;
  onClick: () => void;
}

/** Rows with a hairline between them. The tile shows as many as fit and a link to the rest. */
function RowList({ lines, fit, watch, more, onMore }: { lines: Line[]; fit: boolean; watch: string; more: (rest: number) => string; onMore: () => void }) {
  const [list, fits] = useFit<HTMLUListElement>(lines.length, { on: fit, reserve: 36, min: 0, watch });
  const rest = lines.length - fits;
  const t = useTip();
  return (
    <ul className="f-rows" ref={list}>
      {lines.slice(0, fits).map((l) => (
        <li key={l.key}>
          <button type="button" data-sev={l.sev} onClick={l.onClick}>
            <span className="f-rows-main">
              <b>{l.sev && l.sev !== "ok" && <i className="f-dot" aria-hidden="true" />}<span>{l.title}</span></b>
              {l.meta && <small>{l.meta}</small>}
              {l.more && <small className="f-rows-more">{l.more}</small>}
              {l.meter != null && <i className="f-rows-meter" aria-hidden="true" {...(l.tip ? t.on(l.tip) : {})}><i style={{ width: `${Math.max(2, Math.min(100, l.meter * 100))}%` }} /></i>}
            </span>
            {l.value != null && <em>{l.value}</em>}
          </button>
        </li>
      ))}
      {rest > 0 && (
        <li data-more="" className="f-more">
          <button type="button" className="f-link" onClick={onMore}>{more(rest)}<Go /></button>
        </li>
      )}
      {t.node}
    </ul>
  );
}

const isOld = (read: Read<unknown>) => read.state === "read" && !!read.failed;
/** Under a widget's title when it couldn't be read again: what it shows is from before, and when that was. */
const Old = ({ read, what }: { read: Read<unknown>; what: string }) => (isOld(read) ? <ReadFailed read={read} what={what} /> : null);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ----- Last hour -----

type Point = HistoryPoint;
type Series = { key: "cpu" | "gpu"; label: string; pick: (p: Point) => number | null | undefined };

/** `gpu`: the graphics part's name, "Graphics" on a laptop. */
const seriesOf = (gpu: string): Record<string, Series[]> => ({
  temps: [{ key: "cpu", label: "Processor", pick: (p) => p.cpu }, { key: "gpu", label: gpu, pick: (p) => p.gpu }],
  load: [{ key: "cpu", label: "Processor", pick: (p) => p.cpuLoad }, { key: "gpu", label: gpu, pick: (p) => p.gpuLoad }],
});

/** A path through the points, scaled to a 100 by 40 box. */
function pathOf(points: Point[], pick: Series["pick"], from: number, span: number, lo: number, hi: number) {
  let d = "";
  let pen = false;
  for (const p of points) {
    const v = pick(p);
    if (v == null) { pen = false; continue; }
    const x = ((p.t - from) / span) * 100, y = 40 - ((v - lo) / (hi - lo || 1)) * 40;
    d += `${pen ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
    pen = true;
  }
  return d;
}

/** With the key off, each line is named at its right end: the higher line's name over it, the lower's under it. */
function EndNames({ series, at, y }: { series: Series[]; at: Point; y: (v: number) => number }) {
  const ends = series.flatMap((s) => { const v = s.pick(at); return v == null ? [] : [{ s, v }]; });
  const top = Math.max(...ends.map((e) => e.v));
  return (
    <>
      {ends.map(({ s, v }) => (
        <span key={s.key} className={`f-trend-end${v === top ? " over" : ""}`} style={{ top: `${y(v)}%` }}>{s.label}</span>
      ))}
    </>
  );
}

export function TrendWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc } = useApp();
  const { live } = useData("live");
  const past = useHistory("24h");
  const temp = useTemp();
  const lead = useLeads();
  // Whether the last press was a mouse's, so its click opens Logs and a finger's tap doesn't.
  const mouse = useRef(true);
  const minutes = Number(opts.span) || 60;
  const load = style === "load";
  const series = seriesOf(graphicsWord(pc.kind))[load ? "load" : "temps"].filter((s) => on(opts, s.key));
  const last = live[live.length - 1];
  const to = last?.t ?? Date.now(), from = to - minutes * 60_000;
  // The recorded history fills the stretch before Rig opened, so the chart isn't empty for its first hour.
  const firstLive = live[0]?.t ?? Infinity;
  const shown: Point[] = [...(past ?? []).filter((p) => p.t >= from && p.t < firstLive), ...live.filter((p) => p.t >= from)];
  const values = shown.flatMap((p) => series.map((s) => s.pick(p)).filter((v): v is number => v != null));
  const lo = load ? 0 : Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10);
  const hi = load ? 100 : Math.ceil((Math.max(...values) + 5) / 10) * 10;
  const now = last ?? shown[shown.length - 1];
  const fmt = (v: number | null | undefined) => (v == null ? "No reading" : load ? `${Math.round(v)}%` : temp(v, { mark: "degree" }));
  const sub = `${load ? "Load" : "Temperatures"}, last ${minutes === 60 ? "hour" : `${minutes} minutes`}`;
  const enough = shown.length > 1 && values.length > 1 && series.length > 0;
  const xOf = (t: number) => ((t - from) / (to - from || 1)) * 100;
  const yOf = (v: number) => 40 - ((v - lo) / (hi - lo || 1)) * 40;
  const color: Record<string, string> = { cpu: "var(--p-cpu)", gpu: "var(--p-gpu)" };
  const scrub = useScrub({
    n: shown.length, w: 100, h: 40, x: (i) => xOf(shown[i].t),
    y: (i) => { const v = series.map((s) => s.pick(shown[i])).filter((v): v is number => v != null); return v.length ? yOf(Math.max(...v)) : null; },
    tip: (i) => ({
      title: dateText(new Date(shown[i].t), { hour: "numeric", minute: "2-digit" }),
      rows: series.map((s) => ({ name: s.label, value: fmt(s.pick(shown[i])), color: color[s.key] })),
    }),
  });
  const at = scrub.i == null ? null : shown[scrub.i];
  // Enter, or a mouse's click, opens Logs on the last hour, on the lead line's part. A finger's tap only reads a moment.
  const part = series.find((s) => s.key === "gpu")?.key ?? series[0]?.key ?? "gpu";
  const svgProps = {
    ...scrub.svgProps,
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => { mouse.current = e.pointerType === "mouse"; scrub.svgProps.onPointerDown(e); },
    onKeyDown: (e: KeyboardEvent<SVGSVGElement>) => { if (e.key === "Enter") { e.preventDefault(); lead.hour(part); } else scrub.svgProps.onKeyDown(e); },
    onClick: () => { if (mouse.current) lead.hour(part); },
    "data-pick": "",
  };
  return (
    <section className="f-trend" data-style={style}>
      <Head title="Last hour" sub={sub} />
      {enough ? (
        <>
          <div className="f-trend-chart">
            <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={series.map((s) => `${s.label} ${fmt(s.pick(now))}`).join(", ")} {...svgProps}>
              {/* Three gridlines at most: the top and foot, whose readings sit beside them, and halfway. */}
              {[0, 20, 40].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} className="grid" />)}
              {series.map((s) => <path key={s.key} d={pathOf(shown, s.pick, from, to - from, lo, hi)} className={`ln ${s.key}`} />)}
              {at && <line x1={xOf(at.t)} x2={xOf(at.t)} y1="0" y2="40" className="scrub-line" />}
            </svg>
            {at && series.map((s) => {
              const v = s.pick(at);
              return v == null ? null : <i key={s.key} className={`f-trend-dot ${s.key}`} style={{ left: `calc(44px + (100% - 44px) * ${xOf(at.t) / 100})`, top: `${(yOf(v) / 40) * 100}%` }} aria-hidden="true" />;
            })}
            {scrub.node}
            <span className="f-trend-hi" aria-hidden="true">{fmt(hi)}</span>
            <span className="f-trend-lo" aria-hidden="true">{fmt(lo)}</span>
          </div>
          {!on(opts, "legend") && series.length > 1 && now && <EndNames series={series} at={now} y={(v) => (yOf(v) / 40) * 100} />}
          {on(opts, "legend") && (
            <ul className="f-trend-key">
              {series.map((s) => <li key={s.key} className={s.key}><i aria-hidden="true" /><span>{s.label}</span><b>{fmt(s.pick(now))}</b></li>)}
            </ul>
          )}
        </>
      ) : (
        <EmptyNote ghost={false}>{!series.length ? "Both lines are switched off. Turn one back on in this widget's options." : pc.online ? "The chart fills in over the next few minutes while Rig is open." : `${pc.name} is offline. The chart picks up when it's back.`}</EmptyNote>
      )}
      <a className="f-link" href="#logs">See every reading<Go /></a>
    </section>
  );
}

// ----- Drive health -----


/** A life left bar's card: what wore it, since the share itself sits beside the bar. */
function driveTip(d: DriveMap): TipContent {
  const rows = [
    ...(d.writtenTb != null ? [{ name: "Written so far", value: `${Math.round(d.writtenTb * 10) / 10} TB` }] : []),
    ...(d.errors ? [{ name: "Errors", value: String(d.errors) }] : []),
  ];
  return { title: d.model, rows: rows.length ? rows : [{ name: "Life left", value: `${d.lifeLeft}%` }] };
}

export function DrivesWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc, set, go } = useApp();
  const temp = useTemp();
  const drives = (pc.drives ?? []).filter((d) => d.media !== "unknown" || d.lifeLeft != null || d.sizeGb > 0).filter((d) => d.model !== "Other drives");
  const open = () => { set({ selected: "ssd", tab: "drives" }); go("pc"); };
  const worst = drives.find((d) => d.health.sev === "bad") ?? drives.find((d) => d.health.sev === "warn");
  const lines: Line[] = drives.map((d) => {
    const bits = [d.health.text];
    if (on(opts, "free") && d.freeGb != null) bits.push(`${spaceText(d.freeGb)} free`);
    return {
      key: d.model + d.volumes.join(),
      title: d.model,
      meta: bits.join(", "),
      more: [d.lifeLeft != null && style !== "meters" ? `${d.lifeLeft}% life left` : null, d.writtenTb != null ? `${Math.round(d.writtenTb * 10) / 10} TB written` : null, d.volumes.length ? d.volumes.join(", ") : null].filter(Boolean).join(", ") || undefined,
      value: style === "meters" && d.lifeLeft != null ? `${d.lifeLeft}% left` : on(opts, "temps") && d.temp != null ? temp(d.temp, { mark: "degree" }) : d.lifeLeft != null ? `${d.lifeLeft}% left` : undefined,
      sev: d.health.sev,
      meter: style === "meters" && d.lifeLeft != null ? d.lifeLeft / 100 : undefined,
      tip: d.lifeLeft != null ? driveTip(d) : undefined,
      onClick: open,
    };
  });
  return (
    <section className="f-list" data-style={style}>
      <Head title="Drive health" sub={drives.length ? (worst ? worst.health.text : "All healthy") : undefined} figure={drives.length || undefined} word={drives.length === 1 ? "Drive" : "Drives"} roomy />
      {lines.length ? (
        <RowList lines={lines} fit={fixed(props)} watch={`${style}${opts.temps}${opts.free}`} more={(n) => `${plural(n, "more drive")}`} onMore={open} />
      ) : (
        <EmptyNote ghost={false}>Rig hasn't read the drives yet. How each one is holding up shows here soon.</EmptyNote>
      )}
    </section>
  );
}

// ----- Changes -----

export function ChangesWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { go } = useApp();
  const { changes, changesRead, unseenChanges } = useData("changes", "changesRead", "unseenChanges");
  const list = on(opts, "undone") ? changes : changes.filter((c) => c.status === "applied");
  const week = changes.filter((c) => Date.now() - Date.parse(c.at) < 7 * 864e5).length;
  const open = () => go("changes");
  const lines: Line[] = list.map((c) => ({
    key: c.id,
    title: c.title,
    meta: [ago(Date.parse(c.at)), on(opts, "who") ? (c.by === "you" ? "by you" : "by Rig") : null].filter(Boolean).join(" "),
    more: c.why || undefined,
    value: c.status === "applied" ? "On" : "Undone",
    onClick: open,
  }));
  const sub = unseenChanges ? `${plural(unseenChanges, "new change")} since you last looked` : changes.length ? "Each one says whether it can be undone" : undefined;
  return (
    <section className="f-list" data-style={style}>
      <Head title="Changes" sub={sub} figure={style !== "count" && changes.length ? week : undefined} word="This week" />
      {style === "count" && changes.length > 0 && (
        <div className="f-bignum"><b>{week}</b><span>{week === 1 ? "change this week" : "changes this week"}</span></div>
      )}
      {lines.length ? (
        <RowList lines={style === "count" ? lines.slice(0, 1) : lines} fit={fixed(props)} watch={`${style}${opts.undone}${opts.who}`} more={(n) => `${n} more`} onMore={open} />
      ) : (
        <EmptyNote ghost={false}>{changesRead !== "read" && !changes.length ? (changesRead === "failed" ? "Rig couldn't read the changes just now." : "Reading the changes…") : changes.length ? "Every change is undone. Switch on undone changes in this widget's options to see them." : "No changes yet. When Rig changes a setting for you, it shows here, and says whether it can be undone."}</EmptyNote>
      )}
    </section>
  );
}

// ----- Windows events -----

const KIND_ORDER = eventKinds.map((k) => k.kind);

export function EventsWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { go } = useApp();
  const read = useEventsRead(), events = readValue(read);
  const days = Number(opts.days) || 7;
  const since = Date.now() - days * 864e5;
  const installs = opts.installs === true;
  const kept = (events ?? []).filter((e) => e.t >= since && (serious(e) || (installs && e.kind === "change")));
  const problems = kept.filter((e) => e.kind !== "change");
  const span = days === 1 ? "the last 24 hours" : `the last ${days} days`;
  const open = () => go("events");
  let lines: Line[];
  if (style === "latest") {
    lines = [...kept].sort((a, b) => b.t - a.t).map((e: PCEvent, i) => ({
      key: `${e.t}-${i}`,
      title: eventTitle(e),
      meta: `${eventKinds.find((k) => k.kind === e.kind)?.one ?? "Windows error"}, ${ago(e.t)}`,
      sev: e.kind === "change" ? undefined : e.level === "critical" || e.kind === "crash" || e.kind === "shutdown" ? "bad" : "warn",
      onClick: open,
    }));
  } else {
    const counts = new Map<string, PCEvent[]>();
    for (const e of kept) counts.set(e.kind, [...(counts.get(e.kind) ?? []), e]);
    lines = [...counts.entries()].sort((a, b) => KIND_ORDER.indexOf(a[0] as PCEvent["kind"]) - KIND_ORDER.indexOf(b[0] as PCEvent["kind"])).map(([kind, list]) => {
      const newest = list.reduce((m, e) => (e.t > m.t ? e : m));
      return {
        key: kind,
        title: eventKinds.find((k) => k.kind === kind)?.label ?? kind,
        meta: `Latest ${ago(newest.t)}`,
        more: eventTitle(newest),
        value: list.length,
        sev: kind === "change" ? undefined : kind === "crash" || kind === "shutdown" || kind === "hardware" ? "bad" : "warn",
        onClick: open,
      };
    });
  }
  return (
    <section className="f-list" data-style={style}>
      <Head title="Windows events" sub={events ? (problems.length ? `In ${span}` : undefined) : read.state === "failed" ? undefined : "Reading the event log"} figure={problems.length || undefined} word={problems.length === 1 ? "Problem" : "Problems"} look={problems.length > 0} />
      <Old read={read} what="the event log" />
      {events && lines.length ? (
        <RowList lines={lines} fit={fixed(props)} watch={`${style}${days}${installs}${isOld(read)}`} more={(n) => `${n} more`} onMore={open} />
      ) : events ? (
        <EmptyNote ghost={false}>No crashes, driver resets or errors in {span}.</EmptyNote>
      ) : <ReadFailed read={read} what="the event log" />}
      {!lines.length && <a className="f-link" href="#events">Open events<Go /></a>}
    </section>
  );
}

// ----- Games -----

/** Frame rates Rig measured, by game name. */
function useFrameRates(want: boolean) {
  const { client } = useActions();
  const list = readValue(useRead<Game[]>("games", want && ((id) => client.games(id)), { onChange: false }));
  return useMemo(() => new Map((list ?? []).filter((g) => g.now).map((g) => [g.name.toLowerCase(), g])), [list]);
}

export function GamesWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc, go } = useApp();
  const temp = useTemp();
  const range = opts.range === "30d" ? "30d" : "7d";
  const { points, read } = useHistoryRead(range);
  const { kind } = pc;
  const cpu = pc.parts?.cpu?.limit, gpu = pc.parts?.gpu?.limit, cpuName = pc.parts?.cpu?.name, gpuGuess = pc.parts?.gpu?.limitGuess;
  const lib = useMemo(() => {
    if (!points) return null;
    const ctx = insightContext({ kind, parts: { cpu: { limit: cpu, name: cpuName }, gpu: { limit: gpu, limitGuess: gpuGuess } } });
    return gameLibrary(range === "7d" ? playWeek(points, ctx) : points, ctx);
  }, [points, range, kind, cpu, gpu, cpuName, gpuGuess]);
  const rates = useFrameRates(on(opts, "fps"));
  const when = range === "7d" ? "this week" : "this month";
  const open = () => go("games");
  const games = lib?.games ?? [];
  const lines: Line[] = games.map((g) => {
    const fps = on(opts, "fps") ? rates.get(g.name.toLowerCase())?.now : undefined;
    const meta = [`${hours(g.hours)}`, `played ${ago(g.lastPlayed)}`, fps ? `${fps.avg} fps` : null].filter(Boolean).join(", ");
    const near = g.notes.some((n) => n.kind === "near-limit");
    return { key: g.name, title: g.name, meta, value: on(opts, "temps") && g.peak != null ? temp(g.peak, { mark: "degree" }) : undefined, sev: near ? "warn" : undefined, onClick: open };
  });
  const top = games[0];
  return (
    <section className="f-list" data-style={style}>
      <Head title="Games" sub={lib ? (games.length ? "Hours and the hottest moment" : undefined) : read.state === "failed" ? undefined : "Reading the history"} figure={games.length ? hours(lib!.hours) : undefined} word={when === "this week" ? "This week" : "This month"} />
      {/* Home says it over the widgets for the week, which this one shares unless it's set to the month. */}
      {range === "30d" && <Old read={read} what="your games" />}
      {style === "top" && top && (
        <div className="f-pick-main"><b>{top.name}</b><span>Most played {when}, {hours(top.hours)}</span></div>
      )}
      {lines.length ? (
        <RowList lines={style === "top" ? lines.slice(1) : lines} fit={fixed(props)} watch={`${style}${range}${opts.temps}${opts.fps}${isOld(read)}`} more={(n) => `${plural(n, "more game")}`} onMore={open} />
      ) : lib ? (
        <EmptyNote ghost={false}>No games {when}. Rig notes each game you play while it's open.</EmptyNote>
      ) : <ReadFailed read={read} what="your games" />}
    </section>
  );
}

// ----- Next upgrade -----

const fitWords = { fits: "Fits as it is", check: "Check your model first", no: "Can't be upgraded", later: "Not needed yet" } as const;

export function UpgradeWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc, go, ask } = useApp();
  const { list, read, pick } = useUpgrades();
  const open = () => go("upgrades");
  const ideas = list ?? [];
  if (style === "list" || !pick) {
    const lines: Line[] = ideas.map((u) => ({
      key: u.title,
      title: u.title,
      meta: [fitWords[u.fit], on(opts, "why") ? u.gain : null].filter(Boolean).join(", "),
      value: on(opts, "price") && u.price ? u.price : undefined,
      sev: pick?.idea.title === u.title && pick.pressing ? "warn" : undefined,
      onClick: open,
    }));
    return (
      <section className="f-list" data-style={style}>
        <Head title={style === "list" ? "Upgrades" : "Next upgrade"} sub={list ? (ideas.length ? `${plural(ideas.length, "idea")} for ${pc.name}` : undefined) : read.state === "failed" ? undefined : "Looking at the parts"} />
        <Old read={read} what="upgrade ideas" />
        {lines.length ? (
          <RowList lines={lines} fit={fixed(props)} watch={`${style}${opts.why}${opts.price}${isOld(read)}`} more={(n) => `${n} more`} onMore={open} />
        ) : list ? (
          <EmptyNote ghost={false}>{`Nothing worth upgrading on ${pc.name} right now.`}</EmptyNote>
        ) : <ReadFailed read={read} what="upgrade ideas" />}
        <a className="f-link" href="#upgrades">See upgrades<Go /></a>
      </section>
    );
  }
  const u = pick.idea;
  // A roomy tile lists the other ideas under Rig's pick.
  const rest: Line[] = ideas.filter((i) => i.title !== u.title).map((i) => ({
    key: i.title, title: i.title, meta: on(opts, "why") ? i.gain : fitWords[i.fit], value: on(opts, "price") && i.price ? i.price : undefined, onClick: open,
  }));
  return (
    <section className="f-list f-pick" data-style={style}>
      <Head title="Next upgrade" sub={u.part} />
      <Old read={read} what="upgrade ideas" />
      <div className="f-pick-main">
        <b>{u.title}</b>
        <span>{u.gain}</span>
        {on(opts, "why") && pick.why && <small>{pick.why}</small>}
      </div>
      <dl className="f-pick-facts">
        <div><dt>Fit</dt><dd>{fitWords[u.fit]}</dd></div>
        {on(opts, "price") && u.price && <div><dt>Price</dt><dd>{u.price}</dd></div>}
      </dl>
      {rest.length > 0 && (
        <div className="f-pick-rest">
          <h3>Other ideas</h3>
          <RowList lines={rest} fit={fixed(props)} watch={`${style}${opts.why}${opts.price}${isOld(read)}`} more={(n) => `${n} more`} onMore={open} />
        </div>
      )}
      <div className="f-pick-links">
        <button type="button" className="f-link" onClick={open}>See upgrades<Go /></button>
        {!u.price && <button type="button" className="f-link" onClick={() => { const part = partOf(u, pc); ask(`${u.title}: what exactly should I buy for ${pc.name}, and will it fit?`, part ? { about: [askAbout.upgrade(part, u.title)] } : undefined); }}>Ask what to buy<Go /></button>}
      </div>
    </section>
  );
}

// ----- Drivers -----

export function DriversWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc, set, go, ask } = useApp();
  const found = Object.entries(pc.parts ?? {}).filter(([, p]) => p.driver);
  const lines: Line[] = found.map(([id, p]) => {
    const d = p.driver!;
    const newer = d.latest && d.latest !== d.installed;
    return {
      key: id,
      title: d.installed,
      meta: [shortType(p.type), on(opts, "dates") || d.basic ? noteWords(d.note) : null].filter(Boolean).join(", "),
      more: newer ? `${d.latest} is out` : undefined,
      value: newer ? "Newer one out" : undefined,
      sev: newer ? "warn" : undefined,
      onClick: () => { set({ selected: id, tab: "drivers" }); go("pc"); },
    };
  });
  const question = `Are my drivers and BIOS up to date on ${pc.name}? I have ${found.map(([, p]) => p.driver!.installed).join(" and ")}.`;
  return (
    <section className="f-list" data-style={style}>
      <Head title="Drivers" sub={found.length ? "Rig never installs drivers by itself" : undefined} figure={found.length || undefined} word="Installed" roomy />
      {lines.length ? (
        <RowList lines={lines} fit={fixed(props)} watch={`${style}${opts.dates}`} more={(n) => `${n} more`} onMore={() => go("pc")} />
      ) : (
        <EmptyNote ghost={false}>Rig shows the graphics driver and BIOS versions here once it has read them.</EmptyNote>
      )}
      {on(opts, "ask") && found.length > 0 && <button type="button" className="f-link" onClick={() => ask(question)}>Check for updates<Go /></button>}
    </section>
  );
}

// ----- Safe and up to date -----

export function SafetyWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc, go } = useApp();
  const now = Date.now();
  // The four rows, and any recovery row that needs a look, so the count is the Safety tab's.
  const four = safetyRows(pc.security, now, pc.kind);
  const recovery = recoveryRows(pc.security, pc.drives, now, pc.kind);
  // What needs a look comes first, so it's never the row that doesn't fit.
  const look = [...four, ...recovery].filter((r) => r.state === "look");
  const rows = [...look, ...four.filter((r) => r.state !== "look")];
  const summary = safetySummary([...four, ...recovery]);
  const lines: Line[] = rows.map((r) => ({
    key: r.id, title: r.title, meta: r.line,
    sev: r.state === "look" ? "warn" : undefined,
    onClick: () => go("safety"),
  }));
  return (
    <section className="f-list" data-style={style}>
      <Head title="Safe and up to date" sub={on(opts, "age") ? safetyHead(pc.security?.readAt, summary, now) : summary} />
      <RowList lines={lines} fit={fixed(props)} watch={`${style}${opts.age}`} more={(n) => `${n} more`} onMore={() => go("safety")} />
    </section>
  );
}

// ----- Logs -----

const clock = (t: number) => dateText(t, { hour: "numeric", minute: "2-digit" });

export function LogsWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { openRecording } = useActions();
  const { recordings } = useData("recordings");
  const list = opts.daily === true ? recordings : recordings.filter((r) => !r.background);
  const running = list.find((r) => r.state === "recording");
  const word = useMachineWord();
  const now = Date.now();
  const lines: Line[] = list.map((r: RecordingInfo) => {
    const share = r.state === "recording" && r.startedAt && r.endsAt ? (now - r.startedAt) / (r.endsAt - r.startedAt) : undefined;
    const found = on(opts, "found") && style !== "compact" && r.headline ? r.headline : null;
    return {
      key: r.id,
      title: r.reason,
      meta: found ?? whenRan(r),
      value: isActive(r) || r.state !== "done" ? stateWord[r.state] : undefined,
      sev: r.state === "failed" ? "warn" : undefined,
      meter: share,
      tip: share != null ? { title: "Recording", rows: [{ name: "Started", value: clock(r.startedAt!) }, { name: "Ends", value: clock(r.endsAt!) }] } : undefined,
      onClick: () => openRecording(r.id),
    };
  });
  return (
    <section className="f-list" data-style={style}>
      <Head title="Logs" sub={running ? "Recording now" : list.length ? `On this ${word}` : undefined} figure={list.length || undefined} word={list.length === 1 ? "Log" : "Logs"} roomy />
      {lines.length ? (
        <RowList lines={lines} fit={fixed(props)} watch={`${style}${opts.daily}${opts.found}`} more={(n) => `${n} more`} onMore={() => { location.hash = "logs"; }} />
      ) : (
        <EmptyNote ghost={false}>No logs yet. Ask Rig to watch while you play, and the log shows up here.</EmptyNote>
      )}
      {!lines.length && <a className="f-link" href="#logs">Open Logs<Go /></a>}
    </section>
  );
}

// ----- Manuals -----

export function ManualsWidget(props: WidgetProps) {
  const { style, opts } = props;
  const { pc, set, go } = useApp();
  const { manuals, read } = useManuals();
  const lines: Line[] = (manuals ?? []).map((m) => {
    const part = pc.parts?.[m.part];
    return {
      key: m.id,
      title: `${m.maker} ${m.model}`,
      meta: [part ? shortType(part.type) : null, on(opts, "pages") && m.pageCount ? plural(m.pageCount, "page") : null].filter(Boolean).join(", ") || undefined,
      onClick: () => { if (part) set({ selected: m.part, tab: "manual" }); go(part ? "pc" : "manuals"); },
    };
  });
  return (
    <section className="f-list" data-style={style}>
      <Head title="Manuals" sub={manuals ? (manuals.length ? "Ask Rig about any page" : undefined) : read.state === "failed" ? undefined : "Looking for manuals"} figure={manuals?.length || undefined} word={manuals?.length === 1 ? "Manual" : "Manuals"} roomy />
      <Old read={read} what="the manuals" />
      {lines.length ? (
        <RowList lines={lines} fit={fixed(props)} watch={`${style}${opts.pages}${isOld(read)}`} more={(n) => `${n} more`} onMore={() => go("manuals")} />
      ) : manuals ? (
        <EmptyNote ghost={false}>Rig looks up the manuals for your motherboard and graphics card. They show up here once found.</EmptyNote>
      ) : <ReadFailed read={read} what="the manuals" />}
    </section>
  );
}
