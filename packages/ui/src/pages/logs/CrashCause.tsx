// Which driver caused a blue screen, on the Logs page: each blue screen's row says the driver its crash dump points at
// (packages/core/src/crashCauses.ts), and opening the row shows what that driver is, its maker and version, how often it
// showed up across the dumps, and a link to that driver, where Roll back is. Above the log,
// one line names the driver when several dumps point at the same one. Read only in the Rig app on the PC itself.

import { BY_WORDS, causeFacts, causeLine, chipMakerOf, type CrashCause as Cause, type CrashCausesView } from "@rig/core";
import { readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector } from "../../state";
import { openDetail } from "../../components/DetailSheet";
import { openCardDriver } from "../devices/Drivers";
import { useHere } from "./Recorder";

/** The crash dumps' likely drivers. */
export function useCrashRead(): Read<CrashCausesView> {
  const { client } = useActions();
  const here = useHere();
  return useRead<CrashCausesView>("crashCauses", here && client.crashCauses && ((id) => client.crashCauses!(id)), { onChange: false });
}

/** What the crash dumps say, or null until they're read and where they can't be. */
export const useCrashCauses = (): CrashCausesView | null => readValue(useCrashRead());

/** Opens a cause's driver, where Roll back is: the graphics card's page for its own, else its sheet on the Devices tab. */
function useOpenDriver() {
  const { go, openLink } = useActions();
  const maker = useAppSelector((c) => (c.pc.parts?.gpu ? chipMakerOf(c.pc.parts.gpu) : undefined), Object.is);
  return (c: Pick<Cause, "what" | "devices">) => {
    if (maker && c.what === `${maker}'s graphics driver`) openCardDriver(openLink);
    else { openDetail("devices", `driver:${c.devices[0]}`); go("devices"); }
  };
}

/** The row's short line: "Likely cause: nvlddmkm.sys". */
export const causeMeta = (c: Cause) => `Likely cause: ${c.file}`;

/** Under an opened blue screen row: the driver, what it is, the facts, and the link to Roll back. */
export function CrashCause({ cause, of }: { cause: Cause; of: number }) {
  const openDriver = useOpenDriver();
  const facts = causeFacts(cause, of);
  return (
    <div className={cause.windows ? "cz is-windows" : "cz"} role="group" aria-label="Likely cause">
      <p className="cz-head"><span>Likely cause</span><b>{causeLine(cause)}</b></p>
      {facts.length > 0 && <ul className="cz-facts">{facts.map((f) => <li key={f}>{f}</li>)}</ul>}
      <p className="faint cz-head">From the crash dump Windows kept: {BY_WORDS[cause.by]}.</p>
      {cause.devices.length > 0 && !cause.windows && (
        <div className="cz-acts">
          <button type="button" className="btn sm" onClick={() => openDriver(cause)}>See the driver</button>
          <span className="faint">Roll back is there.</span>
        </div>
      )}
    </div>
  );
}

/** Above the log: one driver that several dumps point at. */
export function CrashSummary({ view }: { view: CrashCausesView }) {
  const openDriver = useOpenDriver();
  const top = view.top;
  if (!top) return view.dumpsOff ? <p className="faint cz-off">Windows keeps no crash dump at a blue screen, so Rig can't tell which driver caused one.</p> : null;
  const all = top.count === top.of;
  return (
    <div className="cz" role="note">
      <p className="cz-head"><span>Blue screens</span><b>{all ? (top.of === 2 ? "Both" : `All ${top.of}`) : `${top.count} of ${top.of}`} crash dumps point at {top.file}, {top.what}</b></p>
      {top.devices.length > 0 && (
        <div className="cz-acts">
          <button type="button" className="btn primary sm" onClick={() => openDriver(top)}>See the driver</button>
          <span className="faint">If it changed lately, Roll back there.</span>
        </div>
      )}
    </div>
  );
}
