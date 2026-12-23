// The Test tab of My PC, "Test my PC": how fast each drive reads and writes against what a drive like it should, and
// how the processor and graphics card hold up under minutes of full load, each as a picture first: bars against the
// speed a part should reach, a status dot and a headline, then the cause and what to do. Rig's helper does the work
// (packages/core/src/pcTest.ts); nothing on the PC changes, and the person starts and can stop every test.

import { memo, useState } from "react";
import {
  graphicsWord, offHeadline, TEST_MINUTES, mbps, resultLine, resultLook, secondsText, targetWords, testCost, testableDrives, testTitle,
  type DiskSpeeds, type DiskTestResult, type DriveMap, type LoadTarget, type LoadTestResult, type Look, type PartVerdict, type RunningTest, type TestRequest, type TestResult,
} from "@rig/core";
import { useActions, useAppSelector, useTemp, useTempText } from "../../state";
import { Row, Rows } from "../../components/Rows";
import { ago } from "../games/words";
import { PART_CLASS, TestChart } from "./TestChart";
import { useTests } from "./useTests";
import { openDetail } from "../../components/DetailSheet";
import { eventHelpId } from "../../components/FindingDetail";
import { FINDING } from "../shared";

const LOOK_CHIP: Record<Look, string> = { good: "ok", warn: "warn", bad: "bad", info: "info" };
/** Each verdict's and step's class, written out so the stylesheet check finds them. */
const LOOK_CLASS: Record<Look, string> = { good: "is-good", warn: "is-warn", bad: "is-bad", info: "is-info" };
const STEP_CLASS = { done: "is-done", now: "is-now", next: "is-next" } as const;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;

export const TestTab = memo(function TestTab() {
  const { view, error, start, stop } = useTests();
  const pc = useAppSelector((c) => ({ name: c.pc.name, kind: c.pc.kind, drives: c.pc.drives, cpu: c.pc.parts?.cpu, gpu: c.pc.parts?.gpu }));

  if (view === null || typeof view === "string") {
    const head = view === null ? { h: "Reading tests…", p: "" }
      : view === "update" ? { h: `Update Rig on ${pc.name} to test it`, p: "This version of Rig's helper can't run tests yet. Settings, Updates has the newest version." }
        : { h: `Test ${pc.name} from the Rig app on it`, p: "Tests run on the PC itself: a drive speed test, and the processor and graphics card under load." };
    return (
      <div className="mt pt" aria-busy={view === null}>
        <section aria-labelledby="pt-h">
          <h2 id="pt-h" className="mt-h">{head.h}</h2>
          {head.p && <p className="muted">{head.p}</p>}
        </section>
      </div>
    );
  }

  const drives = testableDrives({ drives: pc.drives });
  const lastDisk = (letter: string) => view.results.find((r): r is DiskTestResult => r.kind === "disk" && r.drive === letter);
  const lastLoad = view.results.find((r): r is LoadTestResult => r.kind === "load");
  const latest: TestResult[] = [...drives.map((d) => lastDisk(d.letter)).filter((r): r is DiskTestResult => !!r), ...(lastLoad ? [lastLoad] : [])];
  const shownIds = new Set(latest.map((r) => r.id));
  const older = view.results.filter((r) => !shownIds.has(r.id));
  const looks = latest.flatMap((r) => (r.kind === "load" && r.stopped === "off" ? ["bad" as const] : r.kind === "disk" ? [r.verdict.look] : r.parts.map((p) => p.look)));
  const toLook = looks.filter((l) => l === "warn" || l === "bad").length;
  const summary = !latest.length ? "Not tested yet" : toLook ? `${toLook} ${toLook === 1 ? "thing" : "things"} to look at` : "Everything ran as it should";
  const busy = !!view.running;

  return (
    <div className="mt pt">
      <section aria-labelledby="pt-h" className="pt-intro">
        <h2 id="pt-h" className={`mt-h pt-verdict${!latest.length ? "" : toLook ? " is-look" : " is-fine"}`}>{summary}</h2>
        <p className="muted">Each test measures a part and sets it against what a part like it should do. Nothing on the PC changes; tests only work it hard for a short while.</p>
        {error && <p className="pt-error" role="alert">{error}</p>}
      </section>

      <section aria-labelledby="pt-drives-h">
        <h3 id="pt-drives-h" className="pt-h">Drive speed</h3>
        {drives.length ? (
          <ul className="pt-drives" aria-label="Drives to test">
            {drives.map(({ drive, letter }) => (
              <DriveCard key={letter} drive={drive} letter={letter} result={lastDisk(letter)} running={view.running?.req.kind === "disk" && view.running.req.drive === letter ? view.running : undefined}
                busy={busy} onStart={() => void start({ kind: "disk", drive: letter })} onStop={stop} />
            ))}
          </ul>
        ) : <p className="muted">Rig hasn't found a drive with a letter to test.</p>}
      </section>

      <section aria-labelledby="pt-load-h">
        <h3 id="pt-load-h" className="pt-h">Under load</h3>
        {view.running?.req.kind === "load"
          ? <LoadRunning run={view.running} parts={partsOf(view.running.req.target, pc)} limits={{ cpu: pc.cpu?.limit, gpu: pc.gpu?.limit }} onStop={stop} />
          : <LoadSetup hasGpu={!!pc.gpu} busy={busy} onStart={(req) => void start(req)} />}
        {lastLoad && view.running?.req.kind !== "load" && <LoadResult r={lastLoad} />}
      </section>

      {older.length > 0 && (
        <section aria-labelledby="pt-older-h">
          <h3 id="pt-older-h" className="pt-h">Earlier tests</h3>
          <Rows label="Earlier tests">
            {older.slice(0, 8).map((r) => <OlderRow key={r.id} r={r} drives={pc.drives} />)}
          </Rows>
        </section>
      )}
    </div>
  );
});

export function partsOf(target: LoadTarget, pc: { cpu?: unknown; gpu?: unknown }): ("cpu" | "gpu")[] {
  return [...(target !== "gpu" && pc.cpu ? ["cpu" as const] : []), ...(target !== "cpu" && pc.gpu ? ["gpu" as const] : [])];
}

function OlderRow({ r, drives }: { r: TestResult; drives?: DriveMap[] }) {
  const { kind } = useCard();
  const inUnit = useTempText();
  const look = resultLook(r);
  const title = r.kind === "disk" ? testTitle({ kind: "disk", drive: r.drive }, { drives }) : testTitle({ kind: "load", target: r.target, minutes: r.minutes }, { drives, kind });
  return <Row name={title} title={title} mark={look === "warn" || look === "bad" ? "look" : "dot"} markLabel={look === "good" ? "Fine:" : "Needs a look:"} meta={`${ago(r.at)}. ${inUnit(resultLine(r))}`} />;
}

// ----- Drives -----

const STEPS: { phase: string; label: string; key: keyof DiskSpeeds }[] = [
  { phase: "write", label: "Write", key: "seqWrite" },
  { phase: "read", label: "Read", key: "seqRead" },
  { phase: "random-read", label: "Small reads", key: "rndRead" },
  { phase: "random-write", label: "Small writes", key: "rndWrite" },
];

function DriveCard({ drive, letter, result, running, busy, onStart, onStop }: { drive: DriveMap; letter: string; result?: DiskTestResult; running?: RunningTest; busy: boolean; onStart: () => void; onStop: () => void }) {
  const { ask } = useActions();
  const inUnit = useTempText();
  const v = result?.verdict;
  const link = drive.link ? `PCIe ${drive.link.gen ? `${drive.link.gen}.0 ` : ""}x${drive.link.lanes}${drive.link.lanes < drive.link.maxLanes ? ` of x${drive.link.maxLanes}` : ""}` : null;
  const kind = drive.external ? "USB drive" : drive.media === "nvme" ? "NVMe SSD" : drive.media === "ssd" ? "SATA SSD" : drive.media === "hdd" ? "Hard drive" : "Drive";
  const name = result?.short ?? drive.model;
  return (
    <li className={`pt-drive${v ? ` ${LOOK_CLASS[v.look]}` : ""}`} aria-labelledby={`pt-d-${letter}`}>
      <div className="pt-drive-head">
        <div>
          <h4 id={`pt-d-${letter}`}>{name}</h4>
          <p className="pt-cap">{[`${letter}:`, kind, link].filter(Boolean).join(" · ")}</p>
        </div>
        {v && !running && <span className={`chip ${LOOK_CHIP[v.look]}`}>{v.headline}</span>}
      </div>
      {running ? <DiskSteps run={running} />
        : result ? <SpeedBars r={result} />
          : <p className="pt-none faint">Not tested yet.</p>}
      {!running && v && v.causes.length > 0 && (
        <ol className="pt-causes" aria-label={`Why ${name} is slow`}>
          {v.causes.map((c) => <li key={c.id}><b>{inUnit(c.text)}</b> {c.next}</li>)}
        </ol>
      )}
      <div className="pt-acts">
        {running
          ? <button type="button" className="btn sm" disabled={running.stopping} onClick={onStop}>{running.stopping ? "Stopping…" : "Stop"}</button>
          : <button type="button" className={`btn sm${result ? "" : " primary"}`} disabled={busy} onClick={onStart} aria-label={`${result ? "Test again" : "Test speed"}: ${letter}: ${name}`}>{result ? "Test again" : "Test speed"}</button>}
        {!running && v?.look === "warn" && <button type="button" className="btn ghost sm" onClick={() => ask(`Rig's speed test says ${name} (${letter}:) reads at ${mbps(result!.speeds.seqRead)}: ${v.headline.toLowerCase()}. What should I do?`, { fresh: true })}>Ask about it</button>}
        {result && !running && <span className="faint pt-when">Tested {ago(result.at)}</span>}
      </div>
    </li>
  );
}

/** The drive's speeds as bars against the speed a drive like it should reach, and the most its slot carries when that's less. */
export function SpeedBars({ r }: { r: DiskTestResult }) {
  const e = r.expect;
  if (!e.read) {
    return <p className="pt-small">Reads at <b className="num">{mbps(r.speeds.seqRead)}</b>, writes at <b className="num">{mbps(r.speeds.seqWrite)}</b>. Rig doesn't know what kind of drive it is, so it can't say how fast it should be.</p>;
  }
  const top = Math.max(e.read, r.speeds.seqRead, r.speeds.seqWrite) * 1.08;
  const pct = (v: number) => `${Math.min(100, (v / top) * 100).toFixed(1)}%`;
  const bar = (label: string, v: number, should: number) => (
    <div className="pt-speed">
      <span className="pt-speed-label">{label}</span>
      <div className="pt-gauge" role="img" aria-label={`${label}: ${mbps(v)}. A drive like it: about ${Math.round(should).toLocaleString("en-US")} MB/s${e.cap ? `; this slot carries about ${e.cap.read.toLocaleString("en-US")}` : ""}.`}>
        <i className={`pt-fill ${LOOK_CLASS[r.verdict.look]}`} style={{ width: pct(v) }} />
        {e.cap && <i className="pt-capmark" style={{ left: pct(e.cap.read * (should / e.read)) }} />}
        <i className="pt-should" style={{ left: pct(should) }} />
      </div>
      <span className="pt-speed-val num">{mbps(v)}</span>
    </div>
  );
  return (
    <div className="pt-bars">
      {bar("Read", r.speeds.seqRead, e.read)}
      {bar("Write", r.speeds.seqWrite, e.write)}
      <p className="pt-legend">
        <span><i className="pt-key-should" />{e.kind}: about {e.read.toLocaleString("en-US")} MB/s</span>
        {e.cap && <span><i className="pt-key-cap" />This slot ({e.cap.text}): about {e.cap.read.toLocaleString("en-US")}</span>}
      </p>
      <p className="pt-small">Small files, 4 KB at a time: <b className="num">{mbps(r.speeds.rndRead)}</b> read, <b className="num">{mbps(r.speeds.rndWrite)}</b> write</p>
    </div>
  );
}

export function DiskSteps({ run }: { run: RunningTest }) {
  const at = STEPS.findIndex((s) => s.phase === run.phase);
  return (
    <div className="pt-run">
      <div className="bar pt-progress" role="progressbar" aria-label="Drive test progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(run.progress * 100)}><i style={{ width: `${run.progress * 100}%` }} /></div>
      <ol className="pt-steps">
        {STEPS.map((s, i) => {
          const v = run.disk?.[s.key];
          const state: keyof typeof STEP_CLASS = v != null ? "done" : i === at ? "now" : "next";
          return <li key={s.phase} className={STEP_CLASS[state]} aria-current={state === "now" ? "step" : undefined}><span>{s.label}</span><b className="num">{v != null ? mbps(v) : state === "now" ? "Measuring…" : "–"}</b></li>;
        })}
      </ol>
    </div>
  );
}

// ----- Load -----

/** What the graphics are called here, and the kind of PC the words are for. */
function useCard() {
  const kind = useAppSelector((c) => c.pc.kind);
  return { kind, card: graphicsWord(kind) };
}

function LoadSetup({ hasGpu, busy, onStart }: { hasGpu: boolean; busy: boolean; onStart: (req: TestRequest) => void }) {
  const { kind, card } = useCard();
  const [target, setTarget] = useState<LoadTarget>(hasGpu ? "both" : "cpu");
  const [minutes, setMinutes] = useState(3);
  const req: TestRequest = { kind: "load", target, minutes };
  const cost = testCost(req, kind);
  const targets: [LoadTarget, string][] = hasGpu ? [["cpu", "Processor"], ["gpu", card], ["both", "Both"]] : [["cpu", "Processor"]];
  return (
    <div className="pt-setup">
      <div className="pt-pick">
        <div className="pt-pick-row"><span className="pt-pick-label" id="pt-what">What</span>
          <div className="seg" role="group" aria-labelledby="pt-what">{targets.map(([t, l]) => <button key={t} type="button" aria-pressed={target === t} onClick={() => setTarget(t)}>{l}</button>)}</div>
        </div>
        <div className="pt-pick-row"><span className="pt-pick-label" id="pt-long">How long</span>
          <div className="seg" role="group" aria-labelledby="pt-long">{TEST_MINUTES.map((m) => <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} min</button>)}</div>
        </div>
      </div>
      <TestGlance req={req} />
      <div className="pt-acts">
        <button type="button" className="btn primary sm" disabled={busy} onClick={() => onStart(req)}>Start load test</button>
        {busy && <span className="faint">Another test is running.</span>}
        <span className="faint pt-when">{cost.stop}</span>
      </div>
    </div>
  );
}

/** What a test does before it starts, in the shape of a change card's glance: what it does, how risky, what it costs. */
export function TestGlance({ req }: { req: TestRequest }) {
  const { kind } = useCard();
  const cost = testCost(req, kind);
  return (
    <dl className="cc-glance pt-glance">
      <div><dt>What it does</dt><dd>{req.kind === "disk" ? "Measures how fast the drive reads and writes." : `Works the ${targetWords(req.target, kind)} flat out and watches temperature, clock and fans.`}</dd></div>
      <div><dt>How risky</dt><dd><span className="chip ok">Low</span> {cost.changes}</dd></div>
      <div><dt>What it uses</dt><dd>{cost.uses}</dd></div>
    </dl>
  );
}

export function LoadRunning({ run, parts, limits, onStop, compact }: { run: RunningTest; parts: ("cpu" | "gpu")[]; limits: { cpu?: number; gpu?: number }; onStop: () => void; compact?: boolean }) {
  const temp = useTemp();
  const { card } = useCard();
  const total = run.total ?? 60;
  const last = run.samples[run.samples.length - 1];
  const tiles: { part: "cpu" | "gpu"; name: string; t?: number | null; clock?: number | null; limit?: number }[] = parts.map((p) => ({
    part: p, name: p === "cpu" ? "Processor" : card, t: p === "cpu" ? last?.cpuTemp : last?.gpuTemp, clock: p === "cpu" ? last?.cpuClock : last?.gpuClock, limit: limits[p],
  }));
  return (
    <div className="pt-live" aria-live="off">
      <div className="pt-live-head">
        <span className="state-word rec rec-live">Running</span>
        <span className="num pt-left">{mmss(total - run.s)} left</span>
        <button type="button" className="btn sm" disabled={run.stopping} onClick={onStop}>{run.stopping ? "Stopping…" : "Stop test"}</button>
      </div>
      <div className="bar pt-progress" role="progressbar" aria-label="Load test progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((run.s / total) * 100)}><i style={{ width: `${Math.min(100, (run.s / total) * 100)}%` }} /></div>
      <div className="pt-tiles">
        {tiles.map((t) => (
          <div key={t.part} className={`pt-tile ${PART_CLASS[t.part]}`}>
            <span className="pt-tile-name">{t.name}</span>
            <b className={`num pt-tile-fig${t.t != null && t.limit && t.t >= t.limit - 2 ? " is-hot" : ""}`}>{t.t != null ? temp(t.t) : "–"}</b>
            <span className="pt-tile-sub num">{t.clock != null ? clockOf(t.part, t.clock) : ""}{t.limit ? ` · limit ${temp(t.limit)}` : ""}</span>
          </div>
        ))}
      </div>
      {!compact && run.samples.length > 1 && <TestChart samples={run.samples} total={total} parts={parts} limits={limits} label={`Readings so far, ${secondsText(run.s)} into the test.`} />}
      <p className="faint pt-small">Rig stops the test by itself if a part gets hotter than it's made for.{run.gpu ? ` Graphics load on ${run.gpu}.` : ""}</p>
    </div>
  );
}

const clockOf = (part: "cpu" | "gpu", mhz: number) => (part === "cpu" ? `${(mhz / 1000).toFixed(2)} GHz` : `${Math.round(mhz).toLocaleString("en-US")} MHz`);

/** A finished load test: each part's verdict as a card, then the chart of the whole test. */
export function LoadResult({ r, compact }: { r: LoadTestResult; compact?: boolean }) {
  const { openRecording } = useActions();
  const issues = useAppSelector((c) => c.pc.issues);
  const { kind, card } = useCard();
  const inUnit = useTempText();
  const parts = r.stopped === "off" ? partsOf(r.target, { cpu: true, gpu: r.target !== "cpu" }) : r.parts.map((p) => p.part);
  const limits = Object.fromEntries(r.parts.filter((p) => p.limit).map((p) => [p.part, p.limit])) as { cpu?: number; gpu?: number };
  const marks = r.parts.filter((p) => p.throttle).map((p) => ({ part: p.part, s: p.throttle!.s, label: `${p.part === "cpu" ? "Processor" : card} slowed, ${secondsText(p.throttle!.s)}` }));
  return (
    <div className="pt-result">
      <p className="pt-result-when faint">
        {testTitle({ kind: "load", target: r.target, minutes: r.minutes }, { kind })}, {ago(r.at)}
        {r.stopped === "you" ? `. You stopped it after ${secondsText(r.ranFor)}.` : r.stopped === "heat" ? `. Rig stopped it after ${secondsText(r.ranFor)}.` : r.stopped === "off" ? "." : r.stopped === "error" ? `. It stopped after ${secondsText(r.ranFor)}${r.error ? `: ${r.error}` : "."}` : "."}
        {r.recordingId && !compact && <> <button type="button" className="f-link" onClick={() => openRecording(r.recordingId!)}>See it in Logs</button></>}
      </p>
      {r.stopped === "off" && (
        <section className={`pt-part ${LOOK_CLASS.bad}`} aria-label={offHeadline(r)}>
          <h4 className="pt-part-head">{offHeadline(r)}</h4>
          <p className="pt-part-sub">{inUnit(`${r.off?.hottest != null ? `Nothing went over ${r.off.hottest}°C until then. ` : ""}${r.off?.crash ? "The crash says more than the test does." : `That points at power more than heat: ${kind === "laptop" ? "a charger that can't keep up, or a worn battery" : "a power supply that can't keep up, or a loose power cable"}.`}`)}</p>
          {!compact && <button type="button" className="btn sm pt-do" aria-haspopup="dialog" onClick={() => openDetail(FINDING, (r.events[0] && eventHelpId(r.events[0], issues ?? [])) || "shutdowns")}>See what to do</button>}
        </section>
      )}
      <div className="pt-parts">{r.parts.map((p) => <PartCard key={p.part} v={p} compact={compact} />)}</div>
      {!compact && r.samples.length > 1 && <TestChart samples={r.samples} total={Math.max(r.ranFor, 10)} parts={parts} limits={limits} marks={marks} label={inUnit(chartLabel(r, card))} />}
    </div>
  );
}

function chartLabel(r: LoadTestResult, card: string): string {
  if (r.stopped === "off") return offHeadline(r);
  return r.parts.map((p) => `${p.part === "cpu" ? "Processor" : card}: ${p.headline}.`).join(" ");
}

function PartCard({ v, compact }: { v: PartVerdict; compact?: boolean }) {
  const { ask } = useActions();
  const { card } = useCard();
  const inUnit = useTempText();
  return (
    <section className={`pt-part ${LOOK_CLASS[v.look]}`} aria-label={`${v.part === "cpu" ? "Processor" : card}: ${inUnit(v.headline)}`}>
      <p className="pt-part-name"><span className={`chip ${LOOK_CHIP[v.look]}`}>{v.part === "cpu" ? "Processor" : card}</span> <span className="faint">{v.name}</span></p>
      <h4 className="pt-part-head">{inUnit(v.headline)}</h4>
      <p className="pt-part-sub">{inUnit(v.sub)}</p>
      {v.facts.length > 0 && (
        <dl className="pt-facts">
          {v.facts.map((f) => <div key={f.label} className={f.look ? LOOK_CLASS[f.look] : undefined}><dt>{f.label}</dt><dd className="num">{inUnit(f.value)}</dd>{f.sub && <dd className="pt-fact-sub">{inUnit(f.sub)}</dd>}</div>)}
        </dl>
      )}
      {!compact && v.next.length > 0 && <ol className="pt-next" aria-label="What to do">{v.next.map((n) => <li key={n}>{n}</li>)}</ol>}
      {!compact && v.ask && <button type="button" className="btn ghost sm pt-ask" onClick={() => ask(inUnit(v.ask!), { fresh: true })}>Ask about it</button>}
    </section>
  );
}

