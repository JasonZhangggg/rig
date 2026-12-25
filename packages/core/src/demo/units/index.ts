// Every part's facts on the demo PCs, as each one's helper would answer them (PartFacts.cs).
import type { UnitFacts } from "../../sheet/model";
import type { DemoPc } from "./fill";
import { audioUnits } from "./audio";
import { batteryUnits } from "./battery";
import { cpuUnits } from "./cpu";
import { displayUnits } from "./display";
import { fansUnits } from "./fans";
import { gpuUnits } from "./gpu";
import { gpuApiFacts } from "./gpuApis";
import { motherboardUnits } from "./motherboard";
import { networkUnits } from "./network";
import { psuUnits } from "./psu";
import { ramUnits } from "./ram";
import { ssdUnits } from "./ssd";
import { windowsUnits } from "./windows";

const kept = new Map<DemoPc, UnitFacts[]>();

export function demoUnits(pc: DemoPc): UnitFacts[] {
  let all = kept.get(pc);
  if (!all) {
    const can = gpuApiFacts(pc);
    all = [
      ...gpuUnits(pc).map((u) => ({ ...u, facts: { ...u.facts, ...can[u.name] } })),
      ...cpuUnits(pc), ...motherboardUnits(pc), ...ramUnits(pc), ...ssdUnits(pc), ...windowsUnits(pc),
      ...displayUnits(pc), ...batteryUnits(pc), ...networkUnits(pc), ...audioUnits(pc), ...psuUnits(pc), ...fansUnits(pc),
    ];
    kept.set(pc, all);
  }
  return all;
}
