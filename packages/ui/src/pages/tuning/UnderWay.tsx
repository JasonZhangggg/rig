// On Home, a change the person is in the middle of trying, with its way back in: most go through a restart, and Home is
// what Rig opens on after it. Nothing is said here unless they started one.
import { runWords } from "@rig/core";
import { openDetail } from "../../components/DetailSheet";
import { useActions } from "../../state";
import { underWay, useRuns } from "./runs";

export function UnderWay() {
  const { go } = useActions(), [run] = underWay(useRuns().runs);
  if (!run) return null;
  return <p className="tu-home"><b>{run.advice.title}</b><span>{runWords(run)}</span><button type="button" className="btn sm" onClick={() => { openDetail("tuning", run.key); go("tune"); }}>Continue</button></p>;
}
