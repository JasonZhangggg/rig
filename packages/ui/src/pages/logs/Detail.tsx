import { useEffect, useMemo, useState } from "react";
import { caughtProblem, graphicsWord, isActive, limitsOf, logTitle, mainDriveSensor, recorded, summarise, type HistoryPoint, type PC, type PCEvent, type Recording, type RecordingInfo, type RecordingSummary, HOT_MARGIN, runsHot, type Limits } from "@rig/core";
import { LineChart } from "../../chart";
import { Icon } from "../../components/common";
import { useActions, useAppSelector, useData, useMachineWord, useStillPC, useTemp, useTempText, useUI } from "../../state";
import { useHistory } from "../../reads";
import { useEvents } from "../Logs";
import { CaughtChart, CaughtChecks, CaughtLead, CaughtTodo } from "./Caught";
import { backTo, CustomLogDetail } from "./CustomLog";
import { Rows } from "../../components/Rows";
import { EventRow, EventSheet } from "./Events";
import { Progress, StateChip } from "./RecordingCard";
import { AllSensors } from "./Lanes";
import { clock, clockSec, dayName, gb, isPhone, shortDay } from "./words";
import { askAbout } from "../../askAbout";
import { Loading } from "../../components/Loading";

/** A recording or a log from Logs. Custom logs have a page of their own, since what they write can be anything. */
export function Detail({ info, onBack }: { info: RecordingInfo; onBack: () => void }) {
  return info.custom ? <CustomLogDetail info={info} onBack={onBack} /> : <RecordingDetail info={info} onBack={onBack} />;
}

/**
 * One recording: what Rig found, the readings with those moments marked, the busiest apps and the Windows events inside it.
 * A recording that caught a driver reset, a crash, a switch-off or a hardware error leads with that and its most likely cause.
 */
function RecordingDetail({ info, onBack }: { info: RecordingInfo; onBack: () => void }) {
  const { client, ask, stopRecording } = useActions();
  const { route } = useUI();
  const pc = useStillPC();
  const data = useData("answering");
  const temp = useTemp();
  const inUnit = useTempText();
  const word = useMachineWord();
  const [rec, setRec] = useState<Recording | null | undefined>(undefined);
  // Fetch again as it grows and when it finishes: each of the first few readings, so its chart draws from the second
  // one, then every sixth.
  const version = `${info.id}|${info.state}|${info.sampleCount < 6 ? info.sampleCount : 5 + Math.floor(info.sampleCount / 6)}`;
  useEffect(() => {
    let live = true;
    // A failed refetch keeps what's already on screen; the error shows only if nothing loaded yet.
    client.recording(pc.id, info.id).then((r) => live && setRec(r)).catch(() => live && setRec((r) => r ?? null));
    return () => { live = false; };
  }, [client, pc.id, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const limits = limitsOf(pc);
  const sum = useMemo(() => (rec ? summarise(rec, limits) : null), [rec, limits.cpu, limits.gpu, limits.gpuGuess]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = isActive(info);
  // The game's usual temperatures and the times Windows logged the same thing before, for a recording that caught a problem.
  const history = useHistory("30d");
  const events = useEvents();
  const caught = useMemo(() => (rec && sum && !active && !info.background ? caughtProblem(rec, sum, { limits, history: history ?? undefined, events: events ?? undefined, kind: pc.kind }) : null),
    [rec, sum, active, info.background, history, events, limits.cpu, limits.gpu, limits.gpuGuess, pc.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const temps: HistoryPoint[] = (rec?.samples ?? []).map((s) => ({ t: s.t, cpu: s.cpu ?? null, gpu: s.gpu ?? null, busy: false }));
  const marks = (sum?.moments ?? []).map((m, i) => ({ t: m.t, until: m.until, n: i + 1, strong: m.severity === "bad" }));
  const hasGpu = temps.some((p) => p.gpu != null);
  const series = hasGpu ? [{ key: "cpu" as const, cls: "cpu" }, { key: "gpu" as const, cls: "gpu" }] : [{ key: "cpu" as const, cls: "gpu" }];
  const mainLimit = hasGpu ? limits.gpu : limits.cpu;
  const question = `Look at the recording "${info.reason}" on ${pc.name}. What did it find, and what should I do?`;
  const stat = (k: "cpu" | "gpu") => sum?.stats[k];
  const top = sum?.offenders[0];
  const [stopping, setStopping] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const stop = () => { setStopping(true); void stopRecording(info.id).finally(() => setStopping(false)); };
  const chip = pc.parts?.gpu?.chip;
  const drive = useAppSelector((c) => mainDriveSensor(c.pc));
  const all = useMemo(() => (rec?.sensors?.length ? recorded(rec, chip, pc.kind, drive) : null), [rec, chip, pc.kind, drive]);
  const start = info.startedAt, end = info.finishedAt ?? info.endsAt ?? info.startedAt;
  const kind = info.id.startsWith("bg-a-") ? "Closer look" : info.background ? "Background log" : info.by === "rig" ? "Recording Rig started" : "Recording you started";
  // Under way, the page is named for what it's doing; what it's for goes under, when Rig wrote it.
  const title = caught ? caught.title : info.state === "recording" ? "Recording now" : info.state === "pending" ? "Waiting to start"
    : info.state === "done" || info.state === "cancelled" ? logTitle(info) : info.reason;
  const game = sum?.games[0];
  const meta = `${kind}${game ? ` in ${game}` : ""}${start != null ? `, ${dayName(start)}, ${clock(start)} to ${clock(end!)}` : ""}`;
  const figs: { label: string; v: string; note?: string; look?: boolean; text?: boolean; /** How near its limit it got, to pick the hotter part. */ near?: number }[] = [];
  const temperOf = (f: (typeof figs)[number]) => f.near ?? -Infinity;
  if (sum) {
    for (const k of ["gpu", "cpu"] as const) {
      const st = stat(k);
      if (!st) continue;
      const limit = limits[k];
      figs.push({ label: k === "gpu" ? graphicsWord(pc.kind) : "Processor", v: temp(st.max), note: limit != null ? `limit ${limits[`${k}Guess`] ? "about " : ""}${temp(limit)}` : `at ${clock(st.maxAt)}`, look: runsHot(st.max, limit, { guess: limits[`${k}Guess`] }), near: st.max - (limit ?? 100) });
    }
    // Three figures: the hottest part against its limit, the busiest app and the events. The other part is in the chart.
    if (figs.length > 1) figs.splice(0, figs.length, figs.reduce((a, b) => (temperOf(a) >= temperOf(b) ? a : b)));
    if (top) figs.push({ label: "Busiest app", v: top.name.replace(/\.exe$/i, ""), text: true, note: `${top.cpuAvg}% CPU, ${gb(top.memMaxMb)}` });
    figs.push({ label: "Windows events", v: String(rec?.events.length ?? 0) });
  }
  // A closer look is Rig's own look at something that went wrong: its page says in a sentence whether heat played a part.
  const look = info.id.startsWith("bg-a-");
  const verdict = look && sum ? heatVerdict(sum, limits, pc.kind, temp) : null;
  // It sends words only, not the readings, so the background log still stays on this PC.
  const lookQuestion = start != null ? `"${title}" happened on ${pc.name} on ${shortDay(start)} at ${clock(start)}, and Rig took a closer look.${verdict ? ` ${verdict}` : ""} What does it mean, and should I do anything?` : null;
  // While it records, the readings so far come first: there's nothing found to lead with yet.
  const chart = temps.length > 1 && (
    <section className="card card-pad rec-chart">
      <div className="gm-sess-head">
        <h2>Temperatures</h2>
        <div className="legend">
          {hasGpu && <span><i className="lg-cpu" />Processor</span>}
          <span><i className="lg-gpu" />{hasGpu ? graphicsWord(pc.kind) : "Processor"}</span>
          {mainLimit != null && <span><i className="lg-limit" />Limit</span>}
        </div>
      </div>
      <LineChart points={temps} series={series} limit={mainLimit != null ? { v: mainLimit, label: limits[hasGpu ? "gpuGuess" : "cpuGuess"] ? `Usual limit, about ${temp(mainLimit)}` : `${temp(mainLimit)} limit` } : undefined} h={240} marks={marks} label="Temperatures during the recording" />
    </section>
  );
  // The one moment Rig found is often the thing the page is named for; then the list would only repeat the title.
  const onlyTitle = sum?.moments.length === 1 && sum.moments[0].title === title;

  return (
    <div className="page rc-log">
      <div className="page-head">
        <div>
          <button type="button" className="btn ghost sm gm-back" onClick={onBack}><Icon d="M12 4 6 10l6 6" />{backTo(route)}</button>
          <h1>{inUnit(title)}</h1>
          <p className="rc-when">{meta}</p>
          {active && info.by === "rig" && <p className="rc-why">{info.reason}</p>}
          {verdict && <p className="rc-verdict">{verdict}</p>}
          {info.question && <p className="faint rc-asked">You asked: "{info.question}"</p>}
        </div>
        <div className="gm-actions">
          {/* A closer look that finished says nothing more by saying "Finished". */}
          {!(look && info.state === "done") && <StateChip state={info.state} />}
          {active && <button type="button" className="btn" disabled={stopping} onClick={stop}>{stopping ? "Stopping…" : "Stop recording"}</button>}
          {/* Rig's chat reads recordings on its server, and background logs stay on this PC. */}
          {look && !active && lookQuestion && <button type="button" className="btn primary sm" disabled={data.answering} onClick={() => ask(lookQuestion, { fresh: true, about: [askAbout.recording(info.id, title)] })}>Ask about this</button>}
          {!info.background && !active && <button type="button" className="btn primary sm" disabled={data.answering || info.state === "pending"} onClick={() => ask(question, { fresh: true, about: [askAbout.recording(info.id, title)] })}>Ask about this</button>}
        </div>
      </div>

      {info.state === "recording" && <section className="card card-pad"><Progress r={info} /></section>}
      {info.state === "pending" && <section className="card card-pad"><p className="muted">Waiting for the Rig app on {pc.name} to pick this up. It starts within about five minutes while the {word} is on and signed in.</p></section>}
      {info.error && <div className="callout warn">{info.error}</div>}

      {rec === undefined || (caught && history === null) ? <Loading>Loading the recording…</Loading> : !rec || !sum ? <p className="muted">Rig couldn't load this recording. Go back to Logs and open it again.</p> : caught ? (
        <>
          <CaughtLead caught={caught} />
          <CaughtChart samples={rec.samples} caught={caught} limit={limits[caught.part]} guess={limits[`${caught.part}Guess`]} minutes={sum.minutes} kind={pc.kind} />
          <div className="cg-lower">
            <CaughtChecks caught={caught} />
            <CaughtTodo caught={caught} info={info} />
          </div>
          <MoreAbout rec={rec} sum={sum} active={active} />
        </>
      ) : (
        <>
          {sum.samples > 0 && (
            <dl className="rc-figs" aria-label="Key readings">
              {figs.map((f) => <div key={f.label}><dt>{f.label}</dt><dd className={`num rc-fig${f.look ? " look" : ""}${f.text ? " text" : ""}`}>{f.v}</dd>{f.note && <dd className="faint">{f.note}</dd>}</div>)}
            </dl>
          )}

          {active && chart}

          {!onlyTitle && <section className="rc-found" aria-labelledby="rc-found-h">
            <h2 id="rc-found-h" className="lg-h">What Rig found</h2>
            {sum.moments.length === 0 ? <p className="muted">{active ? "Anything unusual shows here as it happens." : "Nothing stood out: no heat near a limit, nothing flat out or full, and no crash or error."}</p> : (
              <ol className="rec-moments">
                {sum.moments.map((m, i) => (
                  <li key={`${m.t}${m.title}`} className={m.severity}>
                    <span className="rec-n num">{i + 1}</span>
                    <span className="num faint">{clockSec(m.t)}</span>
                    <span className="ev-text"><b>{inUnit(m.title)}</b></span>
                  </li>
                ))}
              </ol>
            )}
          </section>}

          {!active && chart}

          {all && start != null && (
            <section className="lg-all" aria-labelledby="rc-all-h">
              {/* Every sensor is there for a closer read, folded so the page is the finding and its chart. */}
              <h2 id="rc-all-h" className="lg-h">
                <button type="button" className="lg-all-toggle" aria-expanded={allOpen} aria-controls="rc-all-body" onClick={() => setAllOpen(!allOpen)}>
                  <Icon d="M8 4l6 6-6 6" />All sensors <span className="faint num">{all.sensors.length}</span>
                </button>
              </h2>
              <div id="rc-all-body">
                {allOpen && <AllSensors r={all} from={all.points[0]?.t ?? start} to={all.points.at(-1)?.t ?? end!} limits={limits}
                  marks={sum.moments.map((m, i) => ({ t: m.t, look: m.severity === "bad", n: i + 1 }))} compact={isPhone()} />}
              </div>
            </section>
          )}

          <MoreAbout rec={rec} sum={sum} active={active} />
        </>
      )}
    </div>
  );
}

/**
 * Whether heat had a part in what a closer look caught, in one sentence: the hotter part's peak against its limit.
 * Null when no part has a limit to measure against.
 */
export function heatVerdict(sum: RecordingSummary, limits: Limits, kind: PC["kind"], temp: ReturnType<typeof useTemp>): string | null {
  const near = (["gpu", "cpu"] as const).flatMap((k) => {
    const st = sum.stats[k], limit = limits[k];
    return st && limit != null ? [{ k, max: st.max, limit }] : [];
  });
  if (!near.length) return null;
  const p = near.reduce((a, b) => (b.max - b.limit > a.max - a.limit ? b : a));
  const part = p.k === "cpu" ? "processor" : kind === "laptop" ? "graphics chip" : "graphics card";
  const by = (d: number) => temp(Math.abs(d), { delta: true, mark: "degree" });
  const under = Math.round(p.limit - p.max);
  const its = limits[`${p.k}Guess`] ? `the ${temp(p.limit)} where cards like it usually slow down` : `its ${temp(p.limit)} limit`;
  if (under > HOT_MARGIN) return `Heat doesn't look like the cause: the ${part} peaked at ${temp(p.max)}, ${by(under)} under ${its}.`;
  if (under > 0) return `Heat may have played a part: the ${part} got within ${by(under)} of ${its}.`;
  if (under === 0) return `Heat may have played a part: the ${part} reached ${its}.`;
  return `Heat may have played a part: the ${part} went ${by(under)} past ${its}.`;
}

/** An app's file name, free to break before its ".exe" on a narrow screen. */
const appName = (name: string) => { const m = /^(.+)(\.exe)$/i.exec(name); return m ? <>{m[1]}<wbr />{m[2]}</> : name; };

/** The busiest apps and what Windows logged, behind a toggle at the foot of a recording's page. */
function MoreAbout({ rec, sum, active }: { rec: Recording; sum: RecordingSummary; active: boolean }) {
  const [more, setMore] = useState(false);
  const [event, setEvent] = useState<PCEvent | null>(null);
  const pc = useStillPC();
  const gpu = sum.offenders.some((o) => o.gpuMax != null);
  return (
    <section className="lg-all" aria-labelledby="rec-more-h">
      <h2 id="rec-more-h" className="lg-h">
        <button type="button" className="lg-all-toggle" aria-expanded={more} aria-controls="rec-more-body" onClick={() => setMore(!more)}>
          <Icon d="M8 4l6 6-6 6" />Apps and Windows events
        </button>
      </h2>
      <div id="rec-more-body">
        {more ? (
          <div className="card card-pad rec-more">
            {sum.offenders.length > 0 && (
              <section className="rec-apps">
                <h2>Busiest apps</h2>
                {/* Each part named once over its figures, so the table fits a phone and its headings don't run together. */}
                <div className="rec-apps-fit">
                  <table className="kv rec-table rec-apps-table">
                    <thead>
                      <tr><th rowSpan={2} scope="col">App</th><th colSpan={2} scope="colgroup">Processor</th><th scope="col">Memory</th>{gpu && <th scope="col">{graphicsWord(pc.kind)}</th>}</tr>
                      <tr><th scope="col">Typical</th><th scope="col">Highest</th><th scope="col">Most</th>{gpu && <th scope="col">Highest</th>}</tr>
                    </thead>
                    <tbody>
                      {sum.offenders.map((o) => (
                        <tr key={o.name}><td>{appName(o.name)}</td><td className="num">{o.cpuAvg}%</td><td className="num">{o.cpuMax}%</td><td className="num">{gb(o.memMaxMb)}</td>{gpu && <td className="num">{o.gpuMax != null ? `${o.gpuMax}%` : "–"}</td>}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="rec-events">
              <h2>Windows events during the recording</h2>
              {rec.events.length === 0 ? <p className="muted">{active ? "Rig reads the event log when the recording ends." : "Windows logged no errors while Rig recorded."}</p>
                : <Rows timeline>{rec.events.map((e) => <EventRow key={`${e.t}${e.source}${e.id}`} e={e} seconds onOpen={() => setEvent(e)} />)}</Rows>}
              {event && <EventSheet e={event} onClose={() => setEvent(null)} />}
            </section>
          </div>
        ) : <p className="faint">The busiest apps, and what Windows logged.</p>}
      </div>
    </section>
  );
}
