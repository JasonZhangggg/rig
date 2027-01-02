import { useId, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { graphicsWord, hotFrom, insightContext, type PC, weekStory, type StoryMark, type WeekStory as Story } from "@rig/core";
import { ChartNote } from "../../chart";
import { useScrub } from "../../components/Tip";
import { Row, Rows } from "../../components/Rows";
import { Facts } from "../../components/Lede";
import { ReadFailed, readValue, useHistoryRead } from "../../reads";
import { useActions, useData, useStillPC, useTemp, useTempText } from "../../state";
import { useEventsRead } from "../Logs";
import { useWidth } from "./Lanes";
import { clock, dayName } from "./words";
import { dateText } from "../../dateText";

type Temp = ReturnType<typeof useTemp>;

const MIN = 60_000, DAY = 864e5, WINDOW = 10 * MIN;
// To a tenth, as Home and Games give the same hours.
const hours = (h: number) => `${Math.round(h * 10) / 10} h`;
const played = (min: number) => (min < 60 ? `${min} min` : hours(min / 60));
const flagText = (m: StoryMark, temp: Temp) => m.label.replace("{temp}", m.temp == null ? "" : temp(m.temp, { mark: "degree" }));

/** A link to a log says what it opens: a closer look Rig took by itself, or a recording. */
const lookWord = (id: string) => (id.startsWith("bg-a-") ? "Closer look" : "Recording");

/**
 * The week on one screen: a sentence on what stood out, a quiet list of figures against the week before, the week's chart
 * and what happened. `openDay` is the way to a day's sensors, given the day's start, or null where that day has no log.
 */
export function WeekStory({ openDay }: { openDay?: (day: number) => (() => void) | null }) {
  const pc = useStillPC();
  const read = useHistoryRead("30d");
  const eventRead = useEventsRead();
  const history = read.points, events = readValue(eventRead);
  const { changes, recordings } = useData("changes", "recordings");
  const temp = useTemp();
  const text = useTempText();
  const { go, openRecording, set } = useActions();
  const cpu = pc.parts?.cpu?.limit, gpu = pc.parts?.gpu?.limit, cpuName = pc.parts?.cpu?.name, cpuGuess = pc.parts?.cpu?.limitGuess, gpuGuess = pc.parts?.gpu?.limitGuess;
  const story = useMemo(() => history && events
    ? weekStory({ points: history, events, changes, recordings }, insightContext({ kind: pc.kind, parts: { cpu: { limit: cpu, limitGuess: cpuGuess, name: cpuName }, gpu: { limit: gpu, limitGuess: gpuGuess } } }, Date.now()))
    : null, [history, events, changes, recordings, pc.kind, cpu, gpu, cpuName, cpuGuess, gpuGuess]);

  // A read that failed isn't a quiet week: it says so and offers to try again.
  const bad = [read.read, eventRead].filter((r) => r.state === "failed");
  if (bad.length) return <ReadFailed read={{ ...bad[0], checking: bad.some((r) => r.checking), again: () => bad.forEach((r) => r.again()) }} what="the week" chart />;
  if (!story) return <ChartNote busy>Loading the week…</ChartNote>;
  const { figures: f, headline } = story;
  const deg = (v: number | null) => temp(v, { mark: "degree" });
  // Against the week before only when there was one; and by the readings there are, when they start partway through.
  const before = f.resting.before != null || f.played.before != null || f.hottest.before != null;
  const sinceWords = story.since == null ? null : `${dayName(story.since).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())} at ${clock(story.since)}`;
  return (
    <section className="ws" aria-labelledby="ws-h">
      <ReadFailed read={[read.read, eventRead].find((r) => r.state === "read" && r.failed) ?? read.read} what="the week" />
      <div className="ws-top">
        <div className="ws-say">
          <h2 id="ws-h" className="ws-headline">{headline.lead}{headline.rest && <> <span className="ws-rest">{text(headline.rest)}</span></>}</h2>
          {sinceWords && <p className="faint ws-since">Readings start {sinceWords}, when Rig began keeping them.</p>}
        </div>
        {story.points.length > 0 && (
          <Facts className="ws-facts" label={sinceWords ? `Since ${sinceWords}` : before ? "This week against the week before" : "This week"} facts={[
            { key: "rest", label: "Resting", value: deg(f.resting.now), note: f.resting.before == null ? null : `${deg(f.resting.before)} before` },
            { key: "played", label: "Played", value: f.played.now == null ? "–" : hours(f.played.now), note: f.played.before == null ? null : `${hours(f.played.before)} last week` },
            { key: "hot", label: "Hottest", value: deg(f.hottest.now), note: f.hottest.before == null ? null : `${deg(f.hottest.before)} last week`, tone: f.hottest.look && "look" },
          ]} />
        )}
      </div>
      {story.points.length > 0 ? <WeekChart story={story} temp={temp} kind={pc.kind} openDay={openDay} /> : <ChartNote>{`Nothing logged on ${pc.name} in the last 7 days.`}</ChartNote>}
      {story.marks.length > 0 && (
        <Rows label="What happened this week">
          {[...story.marks].reverse().map((m) => (
            <Row
              key={`${m.kind}${m.t}`} name={m.title} at={new Date(m.t).toISOString()}
              time={<>{dateText(new Date(m.t), { weekday: "short", month: "short", day: "numeric" })}<span>{clock(m.t)}</span></>}
              title={<span className={m.look ? "ws-look" : undefined}>{text(m.title)}</span>}
              meta={text(m.detail)}
              action={<>
                {m.changeId && <button type="button" className="btn sm" onClick={() => go("changes")}>See the change</button>}
                {/* Each link names what it opens, and says which moment it's for to a screen reader. A moment with a
                    closer look links to that, which already holds its events; otherwise Problems has it. */}
                {m.recordingId && <button type="button" className="btn sm" aria-label={`${lookWord(m.recordingId)}: ${text(m.title)}`} onClick={() => openRecording(m.recordingId!)}>{lookWord(m.recordingId)}</button>}
                {m.logged && !m.recordingId && <button type="button" className="btn sm" aria-label={`In Problems: ${text(m.title)}`} onClick={() => { set({ eventAt: m.event ?? null }); go("events"); }}>In Problems</button>}
                {m.kind === "hot" && !m.logged && <button type="button" className="btn sm" aria-label={`In Games: ${text(m.title)}`} onClick={() => go("games")}>In Games</button>}
              </>}
            />
          ))}
        </Rows>
      )}
    </section>
  );
}

/** A flag's label, placed in a row over the chart that its words and stem don't cross. */
interface Flag { m: StoryMark; x: number; v: number | null; row: number; a: number; b: number; end: boolean; text: string }

function placeFlags(marks: StoryMark[], x: (t: number) => number, value: (t: number) => number | null, temp: Temp, left: number, right: number, rows: number): Flag[] {
  const placed: Flag[] = [];
  const out: Flag[] = [];
  for (const m of marks) {
    const px = x(m.t), text = flagText(m, temp), w = text.length * 6.7 + 6;
    const end = px + 5 + w > right && px - 5 - w >= left;
    const a = end ? px - 5 - w : px + 5, b = end ? px - 5 : px + 5 + w;
    let row = -1;
    for (let r = 0; r < rows && row < 0; r++) {
      const clash = placed.some((p) => (p.row === r && p.a < b + 8 && a < p.b + 8) || (p.row < r && px >= p.a - 4 && px <= p.b + 4) || (p.row > r && p.x >= a - 4 && p.x <= b + 4));
      if (!clash) row = r;
    }
    const f = { m, x: px, v: value(m.t), row, a, b, end, text };
    if (row >= 0) placed.push(f);
    out.push(f);
  }
  return out;
}

function WeekChart({ story, temp, kind, openDay }: { story: Story; temp: Temp; kind: PC["kind"]; openDay?: (day: number) => (() => void) | null }) {
  const [ref, w] = useWidth<HTMLDivElement>(900);
  const narrow = w < 560;
  // With only a guess for the limit there's no "close to it" to mark, so the line sits at the guess and says what it is.
  const lineAt = story.limitGuess ? story.limit : story.hotLine;
  const rowH = 18;
  const pad = { l: 34, r: 6 };
  const t0 = story.days[0], t1 = story.days[6] + DAY;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const valueAt = (t: number) => story.points.find((p) => p.t <= t && t < p.t + WINDOW)?.v ?? null;
  const flags = placeFlags(story.marks, x, valueAt, temp, pad.l, w - pad.r, 3);
  // Only as many rows of labels as the flags need.
  const rows = Math.max(1, ...flags.map((f) => f.row + 1));
  const top = rows * rowH + 10, ph = narrow ? 170 : 260, h = top + ph + 26;

  const vals = [...story.points.map((p) => p.v), ...story.resting].filter((v): v is number => v != null);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 4) / 10) * 10);
  const hi = Math.ceil((Math.max(...vals, lineAt) + 4) / 10) * 10;
  const y = (v: number) => top + ph - ((v - lo) / (hi - lo)) * ph;
  const base = top + ph;

  // The temperature as one line, a point every few pixels holding the hottest reading under it, so a short spike still
  // shows. It breaks where nothing was logged. Time spent in a game is a quiet band behind it with a mark along the foot.
  const { line, play } = useMemo(() => {
    const per = Math.max(1, Math.round(3 / Math.max(0.01, x(t0 + WINDOW) - x(t0))));
    let d = "", gap = true;
    const sorted = [...story.points].sort((a, b) => a.t - b.t);
    for (let i = 0; i < sorted.length; i += per) {
      const run = sorted.slice(i, i + per);
      const vs = run.map((p) => p.v).filter((v): v is number => v != null);
      const broken = i > 0 && run[0].t - sorted[i - 1].t > WINDOW * 1.5;
      if (!vs.length) { gap = true; continue; }
      const px = x((run[0].t + run[run.length - 1].t + WINDOW) / 2), py = y(Math.max(lo, Math.max(...vs)));
      d += `${gap || broken ? "M" : "L"}${px.toFixed(1)} ${py.toFixed(1)}`;
      gap = false;
    }
    const spans: [number, number][] = [];
    for (const p of sorted) {
      if (!p.game) continue;
      const last = spans[spans.length - 1];
      if (last && p.t - last[1] <= WINDOW) last[1] = p.t + WINDOW;
      else spans.push([p.t, p.t + WINDOW]);
    }
    return { line: d, play: spans.map(([a, b]) => ({ a: x(a), b: Math.max(x(b), x(a) + 1.5) })) };
  }, [story, w, lo, hi]); // eslint-disable-line react-hooks/exhaustive-deps
  const clip = useId();

  // The resting temperature, one step a day.
  let rest = "";
  let prev: number | null = null;
  story.resting.forEach((r, i) => {
    if (r == null) { prev = null; return; }
    const a = x(story.days[i]), b = x(Math.min(story.days[i] + DAY, story.to));
    rest += prev == null ? `M${a.toFixed(1)} ${y(r).toFixed(1)}` : `V${y(r).toFixed(1)}`;
    rest += `H${b.toFixed(1)}`;
    prev = r;
  });
  const firstRest = story.resting.findIndex((r) => r != null);
  const lastRest = story.resting.length - 1 - [...story.resting].reverse().findIndex((r) => r != null);
  const restLabels = firstRest < 0 ? [] : [firstRest, ...(!narrow && lastRest > firstRest && story.resting[lastRest] !== story.resting[firstRest] ? [lastRest] : [])];

  // Three gridlines at most, at round steps far enough apart, and none on top of the line close to the limit.
  const gridAt = (step: number) => {
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) if (Math.abs(v - lineAt) >= 6) out.push(v);
    return out;
  };
  const grid = [20, 25, 40, 50, 100].map(gridAt).find((g) => g.length <= 3) ?? [];
  // The words on the line close to the limit sit at its right end, or as far right as the temperature line (its rise and
  // fall a few pixels either side of a hot reading) and no flag runs through them. Where the whole words fit nowhere, as
  // on a phone, the short ones go where they fit.
  const { limitWords, limitAt } = (() => {
    const ly = y(lineAt), right = w - pad.r - 4;
    const blocks = (l: number, r: number) =>
      story.points.some((p) => p.v != null && y(p.v) < ly - 2 && x(p.t + WINDOW) >= l - 8 && x(p.t) <= r + 8) || flags.some((f) => f.x >= l && f.x <= r);
    for (const words of story.limitGuess ? ["Usual limit for cards like it", "Usual limit"] : ["Close to its limit", "Near limit"]) {
      const lw = words.length * 6.5;
      for (let e = right; e - lw >= pad.l; e -= 4) if (!blocks(e - lw - 4, e + 2)) return { limitWords: words, limitAt: e };
    }
    return { limitWords: story.limitGuess ? "Usual limit" : "Close to its limit", limitAt: right };
  })();
  // On a phone a day is its first two letters, as "Sa" and "Su", where one letter left two S and two T side by side.
  const dayLabel = (d: number, i: number) => {
    if (i === 6) return "Today";
    const day = new Date(d), name = dateText(day, { weekday: "short" });
    return narrow ? name.slice(0, 2) : `${name} ${day.getDate()}`;
  };
  const hotDeg = temp(lineAt, { mark: "degree" });

  const perDay = useMemo(() => story.days.map((d) => {
    let top: number | null = null, gameWindows = 0;
    for (const p of story.points) {
      if (p.t < d || p.t >= d + DAY) continue;
      if (p.v != null && (top == null || p.v > top)) top = p.v;
      if (p.game) gameWindows++;
    }
    return { top, games: gameWindows * (WINDOW / MIN) };
  }), [story]);
  const scrub = useScrub({
    // The card sits above the day's column, so it never covers the day it reads or the resting line's words; it says
    // what that day's flags say, so covering them loses nothing.
    n: 7, w, h, x: (i) => (x(story.days[i]) + x(story.days[i] + DAY)) / 2, column: { width: (w - pad.l - pad.r) / 7, top: top - 4, height: ph + 4 },
    tip: (i) => {
      const { top, games } = perDay[i];
      const title = i === 6 ? "Today" : dateText(new Date(story.days[i]), { weekday: "short", month: "short", day: "numeric" });
      // What the flags over that day say, so the keys reach them too.
      const happened = story.marks.filter((m) => m.t >= story.days[i] && m.t < story.days[i] + DAY).map((m) => flagText(m, temp));
      if (top == null) return { title, note: happened.length ? happened.join(". ") : "Nothing logged" };
      const under = Math.round(story.limit - top);
      return {
        title,
        rows: [
          { name: "Hottest", value: temp(top, { mark: "degree" }) },
          ...(story.resting[i] != null ? [{ name: "Resting", value: temp(story.resting[i], { mark: "degree" }) }] : []),
          ...(games > 0 ? [{ name: "Played", value: played(games) }] : []),
        ],
        note: [
          top < hotFrom(story.limit, story.limitGuess) ? null : under > 0 ? `${temp(under, { delta: true, mark: "degree" })} under its limit` : under === 0 ? "At its limit" : `${temp(-under, { delta: true, mark: "degree" })} over its limit`,
          ...happened,
        ].filter(Boolean).join(". ") || undefined,
      };
    },
  });
  const on = scrub.i;
  // A day opens its sensors on Enter or a click. A finger's first tap on a day only shows its card; a second one goes.
  const pick = on != null && openDay ? openDay(story.days[on]) : null;
  const tapped = useRef<{ was: number | null; mouse: boolean }>({ was: null, mouse: true });
  const picking = {
    "data-pick": pick ? "" : undefined,
    onKeyDown: (e: KeyboardEvent<SVGSVGElement>) => { if (e.key === "Enter" && pick) { e.preventDefault(); pick(); } else scrub.svgProps.onKeyDown(e); },
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => { tapped.current = { was: on, mouse: e.pointerType === "mouse" }; scrub.svgProps.onPointerDown(e); },
    onClick: () => { if (pick && (tapped.current.mouse || tapped.current.was === on)) pick(); },
  };

  return (
    <div className="ws-chart">
      {/* The line close to the limit and the resting line are named on the chart, so the key has the temperature line and the games. */}
      <ul className="ws-key" aria-label="Key">
        <li><i className="ws-sw ws-sw-line" />Temperature</li>
        <li><i className="ws-sw ws-sw-play" />Games</li>
      </ul>
      <div ref={ref} className="ws-plot">
        <svg width={w} height={h} role="img" aria-label={`${story.subject === "gpu" ? graphicsWord(kind) : "Processor"} temperature, last 7 days`} {...scrub.svgProps} {...picking}>
          {on != null && <rect x={x(story.days[on])} y={top - 4} width={x(story.days[on] + DAY) - x(story.days[on])} height={base - top + 4} className="ws-day-on" />}
          {grid.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={pad.l - 6} y={y(v) + 4} className="chart-tick" textAnchor="end">{temp(v, { mark: "degree" })}</text>
            </g>
          ))}
          {/* The resting line sits under the temperature, which runs along it on a quiet day. */}
          <path d={rest} className="ws-rest-line" />
          <defs>
            {/* The plot draws itself in from the left once, and the part of the line past the line close to the limit is the heat orange. */}
            <clipPath id={`${clip}-in`}><rect className="ws-reveal" x={pad.l} y={0} width={w - pad.l - pad.r} height={h} /></clipPath>
            <clipPath id={`${clip}-hot`}><rect x={0} y={0} width={w} height={y(lineAt)} /></clipPath>
          </defs>
          <g clipPath={`url(#${clip}-in)`}>
            {play.map((p, i) => <rect key={i} x={p.a} y={top} width={p.b - p.a} height={ph} className="ws-play" />)}
            {play.map((p, i) => <rect key={i} x={p.a} y={base - 4} width={p.b - p.a} height={4} rx={1.5} className="ws-play-foot" />)}
            <path d={line} className="ws-line" />
            {!story.limitGuess && <path d={line} className="ws-line ws-line-hot" clipPath={`url(#${clip}-hot)`} />}
          </g>
          <line x1={pad.l} x2={w - pad.r} y1={y(lineAt)} y2={y(lineAt)} className="chart-limit" />
          <text x={pad.l - 6} y={y(lineAt) + 4} className="chart-tick ws-hottick" textAnchor="end">{hotDeg}</text>
          <text x={limitAt} y={y(lineAt) - 6} className="chart-tick chart-limit-label" textAnchor="end">{limitWords}</text>
          {restLabels.map((i) => (
            <text key={i} x={x(story.days[i]) + 4} y={y(story.resting[i]!) - 7} className="ws-rest-label">Resting at {temp(story.resting[i], { mark: "degree" })}</text>
          ))}
          {flags.map((f) => {
            const end = f.v == null ? base : y(f.v);
            const from = f.row < 0 ? end - 14 : (rows - 1 - f.row) * rowH + 2;
            return (
              <g key={`${f.m.kind}${f.m.t}`} className={`ws-flag${f.m.look ? " look" : ""}`}>
                <line x1={f.x} x2={f.x} y1={from} y2={end - 3} />
                <circle cx={f.x} cy={end} r={3.5} />
                {f.row >= 0 && <text x={f.end ? f.b : f.a} y={from + 11} textAnchor={f.end ? "end" : "start"}>{f.text}</text>}
              </g>
            );
          })}
          {story.days.map((d, i) => (
            <text key={d} x={(x(d) + x(d + DAY)) / 2} y={h - 6} className={`chart-tick ws-dayname${i === 6 ? " today" : ""}${i === on ? " on" : ""}`} textAnchor="middle">{dayLabel(d, i)}</text>
          ))}
        </svg>
        {scrub.node}
      </div>
    </div>
  );
}
