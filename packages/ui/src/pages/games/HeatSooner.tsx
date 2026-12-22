import { useRef, type CSSProperties, type PointerEvent } from "react";
import { SQUARE_MIN, type HeatBands, type HeatLevel, type HeatSquare, type HeatTrend, type SessionHeat, type TempSubject } from "@rig/core";
import { Row, Rows } from "../../components/Rows";
import { useMarks, type TipContent } from "../../components/Tip";
import { useActions, useStillPC, useTempUnit } from "../../state";
import { day, gap, partName, temp, timeRange } from "./words";

interface Props {
  game: string;
  trend: HeatTrend;
  subject: TempSubject;
  limit: number;
  /** The session the chart below shows, by its start. */
  shown: number;
  /** `keyed` when picked with Enter or Space rather than the pointer. */
  onPick: (from: number, keyed: boolean) => void;
}

const levels: HeatLevel[] = ["cool", "normal", "warm", "hot"];
/** Each level's square, written out so the stylesheet check finds every class. */
const square: Record<HeatLevel, string> = { cool: "hq hq-cool", normal: "hq hq-normal", warm: "hq hq-warm", hot: "hq hq-hot" };

/** "30 min", "2 h", "2 h 50 min". */
export const minutes = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
/** The same in words, for a sentence: "30 minutes", "2 hours 50 minutes". */
const minutesLong = (m: number) => {
  const h = Math.floor(m / 60), r = m % 60;
  const hh = h ? `${h} ${h === 1 ? "hour" : "hours"}` : "", mm = r ? `${r} minutes` : "";
  return [hh, mm].filter(Boolean).join(" ") || "0 minutes";
};
/** When a session first got hot, as a sentence ends: "30 minutes in", "in its first 10 minutes". */
const inAt = (m: number) => (m === 0 ? `in its first ${SQUARE_MIN} minutes` : `about ${minutesLong(m)} in`);

/** The game's heat in one line, for the head of its page: whether it got hot, and when, or whether that's changing. */
export function heatHeadline(game: string, trend: HeatTrend, subject: TempSubject, hot: string | null, said: (v: number) => string): { text: string; hot: boolean } {
  const part = partName(subject);
  const { story } = trend;
  // "Cool" only for a game that never got warm; one that ran warm says how far it stayed from hot.
  const peak = Math.max(-Infinity, ...trend.sessions.map((s) => s.peak ?? -Infinity));
  // With only a guess for the limit, how hot it got is all there is to say.
  if (hot == null) return { text: peak < trend.bands.warm ? `The ${part} stayed cool` : `The ${part} got to ${said(peak)}`, hot: false };
  if (story.kind === "cool") return { text: peak < trend.bands.warm ? `The ${part} stayed cool` : `The ${part} stayed under ${hot}`, hot: false };
  if (story.kind === "same") return { text: `The ${part} gets hot ${inAt(story.hotAfter)}`, hot: false };
  if (story.kind === "latest") return { text: story.now.hotAfter == null ? `Last time the ${part} stayed under ${hot}` : `Last time the ${part} got hot ${inAt(story.now.hotAfter)}`, hot: false };
  return story.kind === "sooner" ? { text: `${game} gets hot sooner`, hot: true } : { text: `${game} takes longer to get hot`, hot: false };
}

/**
 * Every session of a game as a row of ten-minute squares, oldest at the top, so heat arriving sooner shows as the
 * orange moving left down the rows. Beside them, what changed in a sentence, and what to do only when the readings back it.
 */
export function HeatSooner({ game, trend, subject, limit, shown, onPick }: Props) {
  const { bands, sessions } = trend;
  const cols = Math.max(...sessions.map((s) => s.squares.length), 1);
  const hour = 60 / SQUARE_MIN;
  const every = cols > 5 * hour ? 2 * hour : hour;
  const ticks = Array.from({ length: Math.ceil(cols / every) }, (_, i) => i * every);
  const latest = sessions[sessions.length - 1];

  return (
    <div className="gm-heat">
      <Story game={game} trend={trend} subject={subject} />
      <div className="gm-heat-main">
        <div className="gm-heat-head">
          <h2>Every session, oldest at the top</h2>
          <p className="muted">Each square is {SQUARE_MIN} minutes.</p>
        </div>
        <ul className="gm-heat-list" aria-label="Sessions" style={{ "--n": cols } as CSSProperties}>
          {sessions.map((s) => <SessionRow key={s.from} s={s} hot={bands.hot} limit={limit} latest={s === latest} shown={s.from === shown} onPick={(keyed) => onPick(s.from, keyed)} />)}
        </ul>
        <div className="gm-heat-axis" aria-hidden="true" style={{ "--n": cols } as CSSProperties}>
          <span />
          <span className="gm-heat-ticks">
            {ticks.map((i) => <span key={i} style={{ gridColumn: `${i + 1} / span ${Math.min(every, cols - i)}` }}>{i === 0 ? "Start" : minutes(i * SQUARE_MIN)}</span>)}
          </span>
        </div>
        <Legend bands={bands} />
      </div>
    </div>
  );
}

/**
 * One session's row: a button that puts the session on the chart, and its squares. Tab reaches the row; the arrow keys
 * then step through its squares, each with a card of its ten minutes and its hottest, while the others step back.
 */
function SessionRow({ s, hot, limit, latest, shown, onPick }: { s: SessionHeat; hot: number | null; limit: number; latest: boolean; shown: boolean; onPick: (keyed: boolean) => void }) {
  const unit = useTempUnit();
  /** A square's ten minutes: the times, its hottest, how far into the session, and how near the limit when it was hot. */
  const squareTip = (i: number): TipContent => {
    const q: HeatSquare = s.squares[i];
    const title = `${day(s.from)}, ${timeRange(q.at, Math.min(s.to, q.at + SQUARE_MIN * 60_000))}`;
    const into = i === 0 ? `First ${SQUARE_MIN} min` : `${minutes(i * SQUARE_MIN)} in`;
    if (q.peak == null) return { title, note: `${into}, no reading` };
    const under = limit - q.peak;
    const near = q.level !== "hot" ? "" : under > 0 ? `, ${gap(under, unit)} under its limit` : under === 0 ? ", at its limit" : `, ${gap(-under, unit)} over its limit`;
    return { title, rows: [{ name: "Hottest", value: temp(q.peak, unit) }], note: `${into}${near}` };
  };
  const m = useMarks({ n: s.squares.length, tip: squareTip });
  // A finger can't hover, so its first tap on a square only reads it; a tap on the row, or on that square again, shows the session.
  const firstTap = useRef(false);
  const tapped = (e: PointerEvent<HTMLButtonElement>) => {
    const k = [...e.currentTarget.querySelectorAll("[data-mark]")].indexOf(e.target as Element);
    firstTap.current = e.pointerType !== "mouse" && k >= 0 && k !== m.i;
  };
  return (
    <li>
      <button type="button" className="gm-heat-row" aria-pressed={shown} {...m.groupProps} onPointerDown={tapped}
        onClick={(e) => { if (firstTap.current) firstTap.current = false; else onPick(e.detail === 0); }}>
        <span className="gm-heat-when">
          <b>{day(s.from)}</b>
          <span>{hot == null ? minutes(s.minutes) : s.hotAfter == null ? "Never hot" : s.hotAfter === 0 ? `Hot within ${SQUARE_MIN} min` : `Hot after ${minutes(s.hotAfter)}`}</span>
        </span>
        <span className="gm-heat-sq" aria-hidden="true">
          {s.squares.map((q, i) => <i key={q.at} className={q.level ? square[q.level] : "hq hq-none"} {...m.mark(i)} />)}
        </span>
        <span className={`gm-heat-peak num${s.peak != null && hot != null && s.peak >= hot ? " hot" : ""}`}><span className="sr-only">peak </span>{temp(s.peak, unit)}</span>
        <span className="sr-only">, {timeRange(s.from, s.to)}{latest ? ", the latest" : ""}</span>
      </button>
      {m.node}
    </li>
  );
}

function Legend({ bands }: { bands: HeatBands }) {
  const unit = useTempUnit();
  const words: Record<HeatLevel, string> = {
    cool: `Under ${temp(bands.normal, unit)}`,
    normal: `${temp(bands.normal, unit)} to ${temp(bands.warm - 1, unit)}`,
    warm: bands.hot == null ? `${temp(bands.warm, unit)} and up` : `${temp(bands.warm, unit)} to ${temp(bands.hot - 1, unit)}`,
    hot: bands.hot == null ? "" : `Hot, ${temp(bands.hot, unit)} and up`,
  };
  return <div className="legend gm-heat-legend">{levels.filter((l) => words[l]).map((l) => <span key={l}><i className={square[l]} />{words[l]}</span>)}</div>;
}

/** What changed, in a sentence, then what to do when the readings back it. */
function Story({ game, trend, subject }: { game: string; trend: HeatTrend; subject: TempSubject }) {
  const unit = useTempUnit();
  const { ask } = useActions();
  const pc = useStillPC();
  const part = partName(subject);
  const hot = temp(trend.bands.hot, unit);
  const { story } = trend;
  /** How a session went, after "On Wed, Nov 25 it…". */
  const went = (s: SessionHeat) => (s.hotAfter == null ? `stayed under ${hot} for all ${minutesLong(s.minutes)}` : `got hot ${inAt(s.hotAfter)}`);
  // The page's head says how it went; only a change across sessions needs more words, with what to do about it.
  if (story.kind === "cool" || story.kind === "same" || story.kind === "latest") return null;

  const { then, now } = story;
  const sooner = story.kind === "sooner";
  const laptop = pc.kind === "laptop";
  const weeks = Math.round((now.from - then.from) / (7 * 864e5));
  const numbers = ["Two", "Three", "Four", "Five", "Six"];
  const earlier = weeks >= 2 && weeks <= 6 ? `${numbers[weeks - 2]} weeks earlier` : `On ${day(then.from)}`;
  /** How long a session took to get hot, after "it": "took about 2 hours 50 minutes", "stayed under 82°C for all 4 hours". */
  const took = (s: SessionHeat) => (s.hotAfter == null ? `stayed under ${hot} for all ${minutesLong(s.minutes)}` : s.hotAfter === 0 ? `got hot ${inAt(0)}` : `took about ${minutesLong(s.hotAfter)}`);
  const headline = sooner
    ? `The ${part} now gets hot ${inAt(now.hotAfter!)}. ${earlier} it ${took(then)}.`
    : `The ${part} now ${now.hotAfter == null ? `stays under ${hot} for a whole session` : `gets hot ${inAt(now.hotAfter)}`}. ${earlier} it got hot ${inAt(then.hotAfter!)}.`;
  const why = trend.sameLoad == null ? null
    : !trend.sameLoad ? `It's working harder than it was (${Math.round(now.load!)}% against ${Math.round(then.load!)}%), which explains some of it.`
    : sooner ? `It works just as hard as before, so it's most likely cooling less well. ${laptop ? "Dust in the vents" : "Dust in the filters"} is the usual reason.`
    : null;
  const advise = sooner && trend.sameLoad === true;
  const question = `${game} gets my ${part} hot sooner than it did. On ${day(then.from)} it ${went(then)}; on ${day(now.from)} it ${went(now)}. How do I clean the ${laptop ? "dust out of the vents" : "dust filters"} on ${pc.name}?`;

  return (
    <div className="gm-heat-story">
      <span className={`label${sooner ? " look" : ""}`}>{sooner ? "Getting worse" : "Getting better"}</span>
      <p className="muted">{headline}{why && ` ${why}`}</p>
      {advise && (
        <Rows label="What to do">
          <Row name="Clean the dust filters" title={laptop ? "Blow the dust out of the vents" : "Clean the dust filters"}
            meta={laptop ? "A few minutes with a can of air" : "About 10 minutes with the PC off"}
            action={<button type="button" className="btn ghost sm" onClick={() => ask(question)}>How</button>} />
        </Rows>
      )}
    </div>
  );
}
