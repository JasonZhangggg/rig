// Which driver caused a blue screen, on Problems: each blue screen's row says the driver its crash dump points at
// (packages/core/src/crashCauses.ts), and opening the row shows what that driver is, its maker and version, how often it
// showed up across the dumps, and a link to that driver, where Roll back is. Above the log,
// one line names the driver when several dumps point at the same one. Read only in the Rig app on the PC itself.

import { BY_WORDS, causeFacts, causeLine, chipMakerOf, type CrashCause as Cause, type CrashCausesView } from "@rig/core";
import { readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector } from "../../state";
import { openDetail } from "../../components/DetailSheet";
import { OpenRow } from "../../components/OpenRows";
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
export function useOpenDriver() {
  const { go, openLink } = useActions();
  const maker = useAppSelector((c) => (c.pc.parts?.gpu ? chipMakerOf(c.pc.parts.gpu) : undefined), Object.is);
  return (c: Pick<Cause, "what" | "devices">) => {
    if (maker && c.what === `${maker}'s graphics driver`) openCardDriver(openLink);
    else { openDetail("devices", `driver:${c.devices[0]}`); go("devices"); }
  };
}

/** The row's short line: "Likely cause: NVIDIA's graphics driver". Its file is in the sheet. */
export const causeMeta = (c: Cause) => `Likely cause: ${c.what}`;

/** In a blue screen's sheet: the driver, what it is, the facts, and the link to Roll back. */
export function CrashCause({ cause, of }: { cause: Cause; of: number }) {
  const openDriver = useOpenDriver();
  const facts = causeFacts(cause, of);
  return (
    <div className="cz" role="group" aria-label="Likely cause">
      <p><span className="faint">Likely cause</span><b>{causeLine(cause)}</b></p>
      {facts.map((f) => <p key={f}>{f}</p>)}
      <p className="faint">From the crash dump Windows kept: {BY_WORDS[cause.by]}.</p>
      {cause.devices.length > 0 && !cause.windows && (
        <button type="button" className="f-link" onClick={() => openDriver(cause)}>See the driver, and roll it back</button>
      )}
    </div>
  );
}

/** "Both blue screens point at NVIDIA's graphics driver". */
export const crashWords = (top: NonNullable<CrashCausesView["top"]>) => `${top.count < top.of ? `${top.count} of ${top.of}` : top.of === 2 ? "Both" : `All ${top.of}`} blue screens point at ${top.what}`;

/** On the card over the log: one driver that several dumps point at. */
export function CrashRow({ top, main }: { top: NonNullable<CrashCausesView["top"]>; /** The page's filled button. */ main: boolean }) {
  const openDriver = useOpenDriver();
  return (
    <OpenRow look title={crashWords(top)}
      line={top.devices.length > 0 ? "If it changed lately, going back to the one before is a quick way to check." : `The crash dumps name ${top.file}.`}
      action={top.devices.length > 0 && <button type="button" className={main ? "btn primary sm" : "btn sm"} onClick={() => openDriver(top)}>See the driver</button>} />
  );
}
