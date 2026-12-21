// Which driver caused a blue screen, on the Logs page: each blue screen's row says the driver its crash dump points at
// (packages/core/src/crashCauses.ts), and opening the row shows what that driver is, its maker and version, how often it
// showed up across the dumps, and a link to that device on the Devices tab's Drivers, where Roll back is. Above the log,
// one line names the driver when several dumps point at the same one. Read only in the Rig app on the PC itself.

import { useEffect, useState } from "react";
import { BY_WORDS, causeFacts, causeLine, type CrashCause as Cause, type CrashCausesView } from "@rig/core";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "./Recorder";

/** The crash dumps' likely drivers, read once when the page opens; null until read, or where they can't be read. */
export function useCrashCauses(): CrashCausesView | null {
  const { client } = useActions();
  const here = useHere();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [view, setView] = useState<CrashCausesView | null>(null);
  useEffect(() => {
    let live = true;
    setView(null);
    if (!here || !client.crashCauses) return;
    client.crashCauses(pcId).then((v) => { if (live) setView(v); }, () => {});
    return () => { live = false; };
  }, [client, pcId, here]);
  return view;
}

/** Opens the Devices tab with this device's driver first. */
function useOpenDriver() {
  const { set, go } = useActions();
  return (device: string) => { set({ driverAt: device }); go("devices"); };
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
          <button type="button" className="btn sm" onClick={() => openDriver(cause.devices[0])}>See it on the Drivers tab</button>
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
          <button type="button" className="btn primary sm" onClick={() => openDriver(top.devices[0])}>See it on the Drivers tab</button>
          <span className="faint">If it changed lately, Roll back there.</span>
        </div>
      )}
    </div>
  );
}
