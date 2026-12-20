// A test Rig proposed in Ask ("Test my PC"). Nothing runs until the person presses Start; while it runs the card
// follows it with a Stop button, and when it's done it shows what the test found, as on My PC's Test tab.
import { useState } from "react";
import { testTitle, type TestRequest, type TestResult } from "@rig/core";
import { useActions, useAppSelector, useData } from "../../state";
import { DiskSteps, LoadResult, LoadRunning, SpeedBars, TestGlance, partsOf } from "../test/TestTab";
import { useTests } from "../test/useTests";

const same = (a: TestRequest, b: TestRequest) => a.kind === b.kind && (a.kind === "disk" ? b.kind === "disk" && a.drive === b.drive : b.kind === "load" && a.target === b.target && a.minutes === b.minutes);
const sameResult = (r: TestResult, req: TestRequest) => (req.kind === "disk" ? r.kind === "disk" && r.drive === req.drive : r.kind === "load" && r.target === req.target);

export function TestCard({ req }: { req: TestRequest }) {
  const { go } = useActions();
  const { view, start, stop, error } = useTests();
  const { answering } = useData("answering");
  const pc = useAppSelector((c) => ({ name: c.pc.name, drives: c.pc.drives, cpu: c.pc.parts?.cpu, gpu: c.pc.parts?.gpu }));
  // When this card's Start was pressed: the result it shows is the first one from then on.
  const [pressed, setPressed] = useState<number | null>(null);
  const [declined, setDeclined] = useState(false);
  const title = testTitle(req, pc);
  const here = typeof view === "object" && view !== null;
  const running = here && view.running && same(view.running.req, req) ? view.running : undefined;
  const other = here && view.running && !running;
  const result = here && pressed != null ? view.results.find((r) => r.at >= pressed - 5000 && sameResult(r, req)) : undefined;
  return (
    <section className="proposal test-card" aria-label={title}>
      <div className="proposal-head"><h3>{result ? `${title}: done` : title}</h3></div>
      {!result && !running && <TestGlance req={req} />}
      {running && (running.req.kind === "disk"
        ? <DiskSteps run={running} />
        : <LoadRunning run={running} compact parts={partsOf(running.req.target, pc)} limits={{ cpu: pc.cpu?.limit, gpu: pc.gpu?.limit }} onStop={stop} />)}
      {result?.kind === "disk" && <div className="pt-drive"><p className="pt-part-name"><span className={`chip ${result.verdict.look === "good" ? "ok" : "warn"}`}>{result.verdict.headline}</span></p><SpeedBars r={result} /></div>}
      {result?.kind === "load" && <LoadResult r={result} compact />}
      {error && pressed != null && !running && !result && <p className="pt-error" role="alert">{error}</p>}
      <div className="proposal-foot">
        {!here ? <span className="faint">Tests run in the Rig app on {pc.name}. Open Rig there and use My PC, Test.</span>
          : result ? <button type="button" className="btn sm" onClick={() => go("test")}>Open Test my PC</button>
            : running ? (running.req.kind === "disk" ? <button type="button" className="btn sm" disabled={running.stopping} onClick={stop}>{running.stopping ? "Stopping…" : "Stop"}</button> : null)
              : declined ? <span className="faint">Not run. You can start it any time from My PC, Test.</span>
                : <>
                  <button type="button" className="btn ghost sm" onClick={() => setDeclined(true)}>Not now</button>
                  <button type="button" className="btn primary sm" disabled={!!other || answering} onClick={() => { setPressed(Date.now()); void start(req); }}>Start</button>
                  {other && <span className="faint">Another test is running.</span>}
                </>}
      </div>
    </section>
  );
}
