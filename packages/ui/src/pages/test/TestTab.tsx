// The Test tab of My PC, "Test my PC": how fast each drive reads and writes against what a drive like it should, and
// how the processor and graphics card hold up under minutes of full load. The page is a line for each, with its verdict;
// pressing one opens its sheet, with the bars or the readings, the cause and what to do. Rig's helper does the work
// (packages/core/src/pcTest.ts); nothing on the PC changes, and the person starts and can stop every test.

import { memo, useState } from "react";
import {
  graphicsWord, offHeadline, TEST_MINUTES, mbps, resultLine, resultLook, secondsText, testCost, testableDrives, testTitle,
  type DiskSpeeds, type DiskTestResult, type DriveMap, type LoadTarget, type LoadTestResult, type Look, type PartVerdict, type PC, type RunningTest, type TestRequest, type TestResult, type TestView,
} from "@rig/core";
import { useActions, useAppSelector, useTemp, useTempText } from "../../state";
import { Row, Rows } from "../../components/Rows";
import { ago } from "../games/words";
import { PART_CLASS, TestChart } from "./TestChart";
import { useTests } from "./useTests";
import { DetailSheet, openDetail, useDetail } from "../../components/DetailSheet";
import { OpenRow, OpenRows, RowCard } from "../../components/OpenRows";
import { eventHelpId } from "../../components/FindingDetail";
import { FINDING, openFreeSpace } from "../shared";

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

  return <Tests view={view} error={error} start={start} stop={stop} pc={pc} />;
});

type TestsPc = { name: string; kind: PC["kind"]; drives?: DriveMap[]; cpu?: { limit?: number }; gpu?: { limit?: number } };

function Tests({ view, error, start, stop, pc }: { view: TestView; error?: string | false | null; start: (r: TestRequest) => Promise<void>; stop: () => void; pc: TestsPc }) {
  const actions = useActions(), { ask, openLink } = actions;
  const inUnit = useTempText();
  const { card } = useCard();
  const [open, setOpen] = useDetail("test");
  const issues = useAppSelector((c) => c.pc.issues);
  const drives = testableDrives({ drives: pc.drives });
  const lastDisk = (letter: string) => view.results.find((r): r is DiskTestResult => r.kind === "disk" && r.drive === letter);
  const lastLoad = view.results.find((r): r is LoadTestResult => r.kind === "load");
  const latest: TestResult[] = [...drives.map((d) => lastDisk(d.letter)).filter((r): r is DiskTestResult => !!r), ...(lastLoad ? [lastLoad] : [])];
  const shownIds = new Set(latest.map((r) => r.id));
  const older = view.results.filter((r) => !shownIds.has(r.id)).slice(0, 8);
  const looks = latest.flatMap((r) => (r.kind === "load" && r.stopped === "off" ? ["bad" as const] : r.kind === "disk" ? [r.verdict.look] : r.parts.map((p) => p.look)));
  const toLook = looks.filter((l) => l === "warn" || l === "bad").length;
  const summary = !latest.length ? "Not tested yet" : toLook ? (toLook === 1 ? "One thing needs a look" : `${toLook} things need a look`) : "Everything ran as it should";
  const running = view.running, busy = !!running;
  const partName = (p: "cpu" | "gpu") => (p === "cpu" ? "Processor" : card);
  const whatToDo = () => openDetail(FINDING, (lastLoad?.events[0] && eventHelpId(lastLoad.events[0], issues ?? [])) || "shutdowns");
  const again = (req: TestRequest) => { setOpen(null); void start(req); };

  // ----- What's open -----
  const drive = open?.startsWith("drive:") ? drives.find((d) => d.letter === open.slice(6)) : undefined;
  const result = drive && lastDisk(drive.letter);
  const part = open?.startsWith("load:") ? lastLoad?.parts.find((p) => p.part === open.slice(5)) : undefined;
  return (
    <div className="mt pt">
      <section aria-labelledby="pt-h">
        <h2 id="pt-h" className="mt-h">{summary}</h2>
        {error && <p className="pt-error" role="alert">{error}</p>}
      </section>

      <RowCard id="pt-drives-h" title="Drive speed">
        {drives.length ? (
          <OpenRows label="Drives to test">
            {drives.map(({ drive: d, letter }) => {
              const r = lastDisk(letter), run = running?.req.kind === "disk" && running.req.drive === letter ? running : undefined;
              const name = r?.short ?? d.model, warn = r?.verdict.look === "warn" || r?.verdict.look === "bad";
              return (
                <OpenRow key={letter} title={`${name} (${letter}:)`} look={warn && !run} onOpen={r && !run ? () => setOpen(`drive:${letter}`) : undefined}
                  line={run ? "Testing now." : r ? `${r.verdict.headline}. ${warn && r.verdict.causes[0] ? inUnit(r.verdict.causes[0].text) : `Reads at ${mbps(r.speeds.seqRead)}.`}` : "Not tested yet."}
                  action={run
                    ? <button type="button" className="btn sm" disabled={run.stopping} onClick={stop}>{run.stopping ? "Stopping…" : "Stop"}</button>
                    : <button type="button" className="btn sm" disabled={busy} onClick={() => void start({ kind: "disk", drive: letter })} aria-label={`${r ? "Test again" : "Test speed"}: ${letter}: ${name}`}>{r ? "Test again" : "Test speed"}</button>}
                  card={run && <DiskSteps run={run} />} />
              );
            })}
          </OpenRows>
        ) : <p className="dv-none">Rig hasn't found a drive with a letter to test.</p>}
      </RowCard>

      <RowCard id="pt-load-h" title="Under load" note={lastLoad && running?.req.kind !== "load" && <span className="faint">Tested {ago(lastLoad.at)}</span>}>
        {lastLoad && running?.req.kind !== "load" && (
          <OpenRows label="The last load test">
            {lastLoad.stopped === "off" && (
              <OpenRow bad title={offHeadline(lastLoad)} line={inUnit(offLine(lastLoad, pc.kind))}
                onOpen={lastLoad.samples.length > 1 ? () => setOpen("load:off") : undefined}
                action={<button type="button" className="btn sm" aria-haspopup="dialog" onClick={whatToDo}>See what to do</button>} />
            )}
            {lastLoad.parts.map((p) => (
              <OpenRow key={p.part} title={partName(p.part)} line={`${inUnit(p.headline)}. ${stoppedLine(lastLoad)}`.trim()} look={p.look === "warn"} bad={p.look === "bad"} onOpen={() => setOpen(`load:${p.part}`)} />
            ))}
          </OpenRows>
        )}
        {running?.req.kind === "load"
          ? <LoadRunning run={running} parts={partsOf(running.req.target, pc)} limits={{ cpu: pc.cpu?.limit, gpu: pc.gpu?.limit }} onStop={stop} />
          : <LoadSetup hasGpu={!!pc.gpu} busy={busy} onStart={(req) => void start(req)} />}
      </RowCard>

      {older.length > 0 && (
        <section className="dv-card rows-card"><OpenRows label="Earlier"><OpenRow title="Earlier tests" state={`${older.length}`} onOpen={() => setOpen("older")} /></OpenRows></section>
      )}

      {drive && result && (
        <DetailSheet title={`${result.short} (${drive.letter}:)`} line={<DriveLine drive={drive.drive} r={result} />} onClose={() => setOpen(null)}
          actions={<>
            {result.verdict.look === "warn" && <button type="button" className="btn ghost" onClick={() => { setOpen(null); ask(`Rig's speed test says ${result.short} (${drive.letter}:) reads at ${mbps(result.speeds.seqRead)}: ${result.verdict.headline.toLowerCase()}. What should I do?`, { fresh: true }); }}>Ask Rig about it</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => again({ kind: "disk", drive: drive.letter })}>Test again</button>
          </>}>
          <div className="pt-sheet">
            <p className={`pt-says ${LOOK_CLASS[result.verdict.look]}`}>{result.verdict.headline}.</p>
            <SpeedBars r={result} />
            {result.verdict.causes.length > 0 && (
              <section aria-labelledby="pt-why-h">
                <h3 id="pt-why-h">{result.verdict.look === "warn" ? "Why, and what to do" : "Worth knowing"}</h3>
                <ol className="pt-causes" aria-label={result.verdict.look === "warn" ? `Why ${result.short} is slow` : undefined}>
                  {result.verdict.causes.map((c) => (
                    <li key={c.id}>
                      <b>{inUnit(c.text)}</b> {c.next}
                      {SLOT_CAUSES.has(c.id) && <button type="button" className="f-link" onClick={() => openLink({ kind: "part", part: "motherboard", tab: "live" })}>See your board's slots</button>}
                      {c.id === "full" && <button type="button" className="f-link" onClick={() => openFreeSpace(actions)}>See what to clear</button>}
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        </DetailSheet>
      )}
      {part && lastLoad && (
        <DetailSheet title={partName(part.part)} line={`${part.name}, tested ${ago(lastLoad.at)}`} onClose={() => setOpen(null)}
          actions={<>
            {part.ask && <button type="button" className="btn ghost" onClick={() => { setOpen(null); ask(inUnit(part.ask!), { fresh: true }); }}>Ask Rig about it</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => again({ kind: "load", target: lastLoad.target, minutes: lastLoad.minutes })}>Test again</button>
          </>}>
          <div className="pt-sheet"><PartCard v={part} /><LoadReadings r={lastLoad} /></div>
        </DetailSheet>
      )}
      {open === "load:off" && lastLoad?.stopped === "off" && (
        <DetailSheet title={offHeadline(lastLoad)} line={`Tested ${ago(lastLoad.at)}`} onClose={() => setOpen(null)}
          actions={<button type="button" className="btn" aria-haspopup="dialog" onClick={() => { setOpen(null); whatToDo(); }}>See what to do</button>}>
          <div className="pt-sheet">
            <p className={`pt-says ${LOOK_CLASS.bad}`}>{inUnit(offLine(lastLoad, pc.kind))}</p>
            <LoadReadings r={lastLoad} parts={partsOf(lastLoad.target, pc)} limits={{ cpu: pc.cpu?.limit, gpu: pc.gpu?.limit }} />
          </div>
        </DetailSheet>
      )}
      {open === "older" && older.length > 0 && (
        <DetailSheet title="Earlier tests" onClose={() => setOpen(null)}>
          <Rows label="Earlier tests">{older.map((r) => <OlderRow key={r.id} r={r} drives={pc.drives} />)}</Rows>
        </DetailSheet>
      )}
    </div>
  );
}

/** The causes that come down to which slot a drive is in. */
const SLOT_CAUSES = new Set(["lanes", "gen"]);

/** What a test the PC didn't come through points at. */
const offLine = (r: LoadTestResult, kind: PC["kind"]) => `${r.off?.hottest != null ? `Nothing went over ${r.off.hottest}°C until then. ` : ""}${r.off?.crash ? "The crash says more than the test does." : `That points at power more than heat: ${kind === "laptop" ? "a charger that can't keep up, or a worn battery" : "a power supply that can't keep up, or a loose power cable"}.`}`;

/** How a test that didn't run its whole length ended. */
const stoppedLine = (r: LoadTestResult) => (r.stopped === "you" ? `You stopped it after ${secondsText(r.ranFor)}.` : r.stopped === "heat" ? `Rig stopped it after ${secondsText(r.ranFor)}.` : r.stopped === "error" ? `It stopped after ${secondsText(r.ranFor)}${r.error ? `: ${r.error}` : "."}` : "");

/** What kind of drive it is, how it's connected and when it was tested. */
function DriveLine({ drive, r }: { drive: DriveMap; r: DiskTestResult }) {
  const link = drive.link ? `PCIe ${drive.link.gen ? `${drive.link.gen}.0 ` : ""}x${drive.link.lanes}${drive.link.lanes < drive.link.maxLanes ? ` of x${drive.link.maxLanes}` : ""}` : null;
  const kind = drive.external ? "USB drive" : drive.media === "nvme" ? "NVMe SSD" : drive.media === "ssd" ? "SATA SSD" : drive.media === "hdd" ? "Hard drive" : "Drive";
  return <>{[kind, link, `tested ${ago(r.at)}`].filter(Boolean).join(", ")}</>;
}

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

/** That the PC turns off by itself, as Home's finding says it, or undefined. */
const useOffs = () => useAppSelector((c) => c.pc.issues?.find((i) => i.id.startsWith("shutdowns"))?.title, Object.is);

function LoadSetup({ hasGpu, busy, onStart }: { hasGpu: boolean; busy: boolean; onStart: (req: TestRequest) => void }) {
  const { kind, card } = useCard();
  const [target, setTarget] = useState<LoadTarget>(hasGpu ? "both" : "cpu");
  const [minutes, setMinutes] = useState(3);
  const req: TestRequest = { kind: "load", target, minutes };
  const cost = testCost(req, kind, useOffs());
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
      <p className="pt-uses">{cost.uses}</p>
      <div className="pt-acts">
        <button type="button" className="btn primary sm" disabled={busy} onClick={() => onStart(req)}>Start load test</button>
        <span className="faint pt-when">{busy ? "Another test is running." : `${cost.stop} ${cost.changes}`}</span>
      </div>
    </div>
  );
}

/** What a test does, on its card in the chat, laid out as the other cards there: a sentence or two, then how careful to be. */
export function TestAsk({ req }: { req: TestRequest }) {
  const { kind } = useCard();
  const cost = testCost(req, kind, useOffs());
  return (
    <>
      <p className="cc-does">{req.kind === "disk" ? `Measures how fast the drive reads and writes. ${cost.uses}` : `${cost.uses} Rig watches temperature, clock and fans.`}</p>
      <p className="cc-tags"><span className="chip ok">Low risk</span><span>{cost.changes}</span></p>
    </>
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

/** A finished load test on Ask's card: each part's verdict and figures. The readings and the steps are on the Test tab. */
export function LoadResult({ r }: { r: LoadTestResult }) {
  const { kind } = useCard();
  const inUnit = useTempText();
  return (
    <div className="pt-result">
      <p className="pt-result-when faint">{testTitle({ kind: "load", target: r.target, minutes: r.minutes }, { kind })}, {ago(r.at)}. {stoppedLine(r)}</p>
      {r.stopped === "off" && (
        <section className={`pt-part ${LOOK_CLASS.bad}`} aria-label={offHeadline(r)}>
          <h4 className="pt-part-head">{offHeadline(r)}</h4>
          <p className="pt-part-sub">{inUnit(offLine(r, kind))}</p>
        </section>
      )}
      <div className="pt-parts">{r.parts.map((p) => <PartCard key={p.part} v={p} compact />)}</div>
    </div>
  );
}

/** The whole test's readings, both parts on one time line. A test the PC turned off in has no verdicts, so the parts and their limits come from the PC. */
function LoadReadings({ r, ...off }: { r: LoadTestResult; parts?: ("cpu" | "gpu")[]; limits?: { cpu?: number; gpu?: number } }) {
  const { openRecording } = useActions();
  const { card } = useCard();
  const inUnit = useTempText();
  if (r.samples.length < 2) return null;
  const limits = off.limits ?? Object.fromEntries(r.parts.filter((p) => p.limit).map((p) => [p.part, p.limit])) as { cpu?: number; gpu?: number };
  const marks = r.parts.filter((p) => p.throttle).map((p) => ({ part: p.part, s: p.throttle!.s, label: `${p.part === "cpu" ? "Processor" : card} slowed, ${secondsText(p.throttle!.s)}` }));
  return (
    <section aria-labelledby="pt-read-h">
      <h3 id="pt-read-h">Over the test</h3>
      <TestChart samples={r.samples} total={Math.max(r.ranFor, 10)} parts={off.parts ?? r.parts.map((p) => p.part)} limits={limits} marks={marks} label={inUnit(chartLabel(r, card))} />
      {r.recordingId && <button type="button" className="f-link" onClick={() => openRecording(r.recordingId!)}>See it in Logs</button>}
    </section>
  );
}

function chartLabel(r: LoadTestResult, card: string): string {
  if (r.stopped === "off") return offHeadline(r);
  return r.parts.map((p) => `${p.part === "cpu" ? "Processor" : card}: ${p.headline}.`).join(" ");
}

function PartCard({ v, compact }: { v: PartVerdict; compact?: boolean }) {
  const { card } = useCard();
  const inUnit = useTempText();
  const name = v.part === "cpu" ? "Processor" : card;
  return (
    <section className={`pt-part ${LOOK_CLASS[v.look]}`} aria-label={`${name}: ${inUnit(v.headline)}`}>
      {compact && <p className="pt-part-name"><span className={`chip ${LOOK_CHIP[v.look]}`}>{name}</span> <span className="faint">{v.name}</span></p>}
      <h4 className="pt-part-head">{inUnit(v.headline)}</h4>
      <p className="pt-part-sub">{inUnit(v.sub)}</p>
      {v.facts.length > 0 && (
        <dl className="pt-facts">
          {v.facts.map((f) => <div key={f.label} className={f.look ? LOOK_CLASS[f.look] : undefined}><dt>{f.label}</dt><dd className="num">{inUnit(f.value)}</dd>{f.sub && <dd className="pt-fact-sub">{inUnit(f.sub)}</dd>}</div>)}
        </dl>
      )}
      {!compact && v.next.length > 0 && <><h3 className="pt-do">What to do</h3><ol className="pt-next" aria-label="What to do">{v.next.map((n) => <li key={n}>{n}</li>)}</ol></>}
    </section>
  );
}
