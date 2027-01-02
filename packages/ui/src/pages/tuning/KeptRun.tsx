// A setting that was tried and kept, in its sheet on Tune: what each value was set to, and the way back.
import type { TuneRun } from "@rig/core";
import { useRuns } from "./runs";
import { AdviceStage } from "./Stage";
import { useTuning } from "./useTuning";

export function KeptRun({ run }: { run: TuneRun }) {
  const runs = useRuns(), { events, setPsu } = useTuning();
  return <div className="tu"><AdviceStage bare a={run.advice} runs={runs} events={events} setPsu={setPsu} /></div>;
}
