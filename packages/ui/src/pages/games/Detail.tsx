import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { gameCrashes, heatTrend, limitName, type Game, type GameLibrary, type GameNote, type GameSession, type GameStats, type TempSubject } from "@rig/core";
import { LineChart } from "../../chart";
import { Icon } from "../../components/common";
import { Lede, LedeBlock, N, numbered } from "../../components/Lede";
import { HeatLine } from "../../components/HeatLine";
import { useActions, useStillPC, useTempUnit } from "../../state";
import { reducedMotion } from "../../appearance";
import { HeatSooner, heatHeadline, minutes } from "./HeatSooner";
import { headroomWords, sessionCount } from "./Library";
import { Tuning } from "./Tuning";
import { useEvents } from "../Logs";
import { openDetail } from "../../components/DetailSheet";
import { OpenRow, OpenRows } from "../../components/OpenRows";
import { eventHelpId } from "../../components/FindingDetail";
import { FINDING } from "../shared";
import { ago, cap, clock, day, hours, longDay, noteText, partName, temp, timeRange } from "./words";

interface Props {
  game: GameStats;
  library: GameLibrary;
  /** Measured frame rates and settings, when Rig has them for this game. */
  tuning?: Game;
  /** "this week" or "this month". */
  when: string;
  range: ReactNode;
  onBack: () => void;
}

/** One game over the range: its temperatures and each session on a chart. */
export function Detail({ game, library, tuning, when, range, onBack }: Props) {
  const { ask, set, go } = useActions();
  const pc = useStillPC();
  const events = useEvents();
  const crashed = useMemo(() => (events ? gameCrashes(events, game.name, Date.now() - (when === "this week" ? 7 : 30) * 864e5) : null), [events, game.name, when]);
  const help = crashed && eventHelpId(crashed.last, pc.issues ?? []);
  const unit = useTempUnit();
  const part = partName(library.subject);
  const { sessions } = game;
  // The session on the chart, by when it started, and the moment its readout holds: the session's peak unless a note
  // pointed at another. Until one is picked it's the latest, whichever range the sessions came from.
  const [picked, setPicked] = useState<{ from?: number; at?: number }>({});
  const shown = sessions.find((s) => s.from === picked.from) ?? sessions[sessions.length - 1];
  const trend = useMemo(() => heatTrend(sessions, library.subject, library.limit, library.limitGuess), [sessions, library.subject, library.limit, library.limitGuess]);
  const chartRef = useRef<HTMLDivElement>(null);
  // Another session picked with the pointer: the chart dips and comes back up, so it reads as changed rather than
  // redrawn in place. Not for one picked with the keys.
  const dip = useRef(false);
  useLayoutEffect(() => {
    if (!dip.current) return;
    dip.current = false;
    if (!reducedMotion()) chartRef.current?.animate?.([{ opacity: 0.6 }, { opacity: 1 }], { duration: 140, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  }, [shown.from]);
  const latest = trend.sessions[trend.sessions.length - 1];
  // Null when the limit is only usual for cards like it: then nothing here is called hot.
  const { hot } = trend.bands;
  const status = heatHeadline(game.name, trend, library.subject, hot == null ? null : temp(hot, unit), (v) => temp(v, unit));
  /** Opens the session holding a moment Rig noted, with the readout on it. */
  const showMoment = (at: number) => {
    const s = sessions.find((x) => at >= x.from && at <= x.to);
    if (!s) return;
    setPicked({ from: s.from, at });
    chartRef.current?.scrollIntoView({ block: "nearest" });
  };
  const question = `How can I make ${game.name} run better and cooler on ${pc.name}? While I play, the ${part} is usually ${temp(game.typical, unit)} and peaks at ${temp(game.peak, unit)}, and ${library.limitGuess ? `cards like it usually slow down near ${temp(library.limit, unit)}` : `its safe limit is ${temp(library.limit, unit)}`}.`;

  return (
    <div className="page pg-focus">
      <div className="page-head">
        <div>
          <button type="button" className="btn ghost sm gm-back" onClick={onBack}><Icon d="M12 4 6 10l6 6" />All games</button>
          <h1>{game.name}</h1>
          {/* One line: how its heat went, Rig's note on it. */}
          <p className={`gm-status${status.hot ? " hot" : ""}`}>{status.text}</p>
        </div>
        <div className="gm-actions">
          {range}
          {/* Filled only when there are no settings to try, whose How to set these is then the next step. Its speech
              mark and the space before it keep it from reading as a third choice beside Week and Month. */}
          <button type="button" className={`btn gm-ask${tuning?.settings.length ? "" : " primary"}`} onClick={() => ask(question)}><Icon d="M4 5h12v8H9l-4 3v-3H4z" />Ask about this game</button>
        </div>
      </div>

      {crashed && (
        <div className="dv-card rows-card gm-crashed">
          <OpenRows label="Crashes">
            <OpenRow look title={`Crashed ${crashed.n === 1 ? "once" : crashed.n === 2 ? "twice" : `${crashed.n} times`} ${when}${crashed.graphics ? `, ${crashed.graphics === crashed.n ? (crashed.n === 1 ? "in the graphics driver" : "each time in the graphics driver") : `${crashed.graphics} in the graphics driver`}` : ""}`} line="See it in Events"
              onOpen={() => { set({ eventAt: { t: crashed.last.t, source: crashed.last.source, id: crashed.last.id } }); go("events"); }}
              action={help && <button type="button" className="btn sm" aria-haspopup="dialog" onClick={() => openDetail(FINDING, help)}>See what to do</button>} />
          </OpenRows>
        </div>
      )}

      {/* The lede: how hot the game ran, in a sentence; when it peaked, how soon it got hot and the limit beside it. */}
      <LedeBlock className="gm-lede" factsLabel="Key figures" facts={[
        { key: "peak", label: "Hottest moment", value: game.peakAt != null ? clock(game.peakAt) : "While you played", note: game.peakAt != null ? day(game.peakAt) : undefined },
        ...(hot == null ? [] : [{ key: "hot", label: "Time to get hot", value: latest?.hotAfter == null ? "Never" : minutes(latest.hotAfter), tone: latest?.hotAfter != null && "know" as const,
          note: latest?.hotAfter == null ? `Last session stayed under ${temp(hot, unit)}.` : `Last session. Hot is ${temp(hot, unit)} and up.` }]),
        library.limitGuess ? { key: "limit", label: "Usual limit", value: `About ${temp(library.limit, unit)}`, note: "For cards like it" } : { key: "limit", label: "Its limit", value: temp(library.limit, unit) },
      ]}>
        <div className="lede-main">
        <Lede>
          {cap(`the ${part}`)} sat at <N>{temp(game.typical, unit)}</N> most of the time and peaked at{" "}
          <N tone={hot != null && game.headroom != null && game.headroom <= 0 ? "look" : hot != null && game.peak != null && game.peak >= hot ? "know" : null}>{temp(game.peak, unit)}</N>
          {game.headroom != null && <>, {numbered(headroomWords(game.headroom, unit, library.limitGuess), { tone: hot != null && game.headroom <= 0 && "look" })}</>}.
        </Lede>
        {/* The game's heat on one line: its hottest moment riding it, what's typical as a tick, the limit past which it's darker. */}
        {game.peak != null && (
          <HeatLine
            now={game.peak} limit={library.limit} limitName={limitName(library.subject, library.limitGuess)} guess={library.limitGuess} look={hot != null && game.headroom != null && game.headroom <= 0}
            lo={Math.floor((Math.min(game.typical ?? 60, game.peak, 70) - 22) / 10) * 10} hi={Math.max(library.limit + 6, game.peak + 3)}
            ticks={game.typical == null ? [] : [game.typical]} nowName="Hottest" tickName="Most of the time"
            text={`Peaked at ${temp(game.peak, unit)}${game.typical != null ? `, ${temp(game.typical, unit)} most of the time` : ""}, on a line up to ${library.limitGuess ? `about ${temp(library.limit, unit)}, where cards like it usually slow down` : `its ${temp(library.limit, unit)} limit`}.`}
          />
        )}
        </div>
      </LedeBlock>

      {/* One card: every session as squares, then the one picked on the chart. */}
      <section className="card card-pad gm-sessions" aria-label="When it got hot">
      <HeatSooner game={game.name} trend={trend} subject={library.subject} limit={library.limit} shown={shown.from}
        onPick={(from, keyed) => { dip.current = !keyed; setPicked({ from }); chartRef.current?.scrollIntoView({ block: "nearest" }); }} />
      <p className="faint gm-played">{hours(game.hours)} over {sessionCount(sessions.length)} {when}, last played {ago(game.lastPlayed)}.</p>

      <div ref={chartRef} className="gm-chart" role="region" aria-label="Sessions chart">
        <div className="gm-sess-head">
          <h2>{longDay(shown.from)}, {timeRange(shown.from, shown.to)}</h2>
          <div className="legend">
            {library.subject === "gpu" && <span><i className="lg-cpu" />Processor</span>}
            <span><i className="lg-gpu" />{cap(part)}</span>
            <span><i className="lg-limit" />Limit</span>
          </div>
        </div>
        <SessionChart s={shown} subject={library.subject} limit={library.limit} guess={library.limitGuess} at={picked.at} />
        {game.notes.length > 0 && (
          <div className="gm-notes">
            <span className="label">What Rig noticed</span>
            <ul>{game.notes.map((n) => <li key={n.kind}><Note n={n} subject={library.subject} onShow={showMoment} /></li>)}</ul>
          </div>
        )}
      </div>
      </section>

      {tuning && <Tuning game={tuning} />}
    </div>
  );
}

/** A note Rig made. One about a moment shows that moment on the chart. */
function Note({ n, subject, onShow }: { n: GameNote; subject: TempSubject; onShow: (at: number) => void }) {
  const unit = useTempUnit();
  const text = noteText(n, subject, unit);
  if (n.kind !== "near-limit") return <>{text}</>;
  return <button type="button" className="gm-note-btn" onClick={() => onShow(n.at)}>{text}</button>;
}

/** The session's readings, with the readout held at its hottest moment (or the moment given). */
function SessionChart({ s, subject, limit, guess, at }: { s: GameSession; subject: GameLibrary["subject"]; limit: number; guess?: boolean; at?: number }) {
  const unit = useTempUnit();
  if (s.points.length < 2) return <p className="muted">One reading in this session: {temp(s.peak, unit)}. Too short to chart.</p>;
  const series = subject === "gpu" ? [{ key: "cpu" as const, cls: "cpu" }, { key: "gpu" as const, cls: "gpu" }] : [{ key: "cpu" as const, cls: "gpu" }];
  const hottest = s.points.reduce((a, p) => ((p[subject] ?? -Infinity) > (a[subject] ?? -Infinity) ? p : a));
  return <LineChart points={s.points} series={series} limit={{ v: limit, label: guess ? `Usual limit, about ${temp(limit, unit)}` : `${temp(limit, unit)} limit` }} h={240} pin={at ?? hottest.t} label={`Temperatures, ${day(s.from)}`} />;
}
