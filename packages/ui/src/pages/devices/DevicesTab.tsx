// The Devices tab of My PC: what Rig found about the PC's devices first, each with what to do and Ask, then every
// device by kind, as the helper reads them when the tab opens (packages/core/src/devices.ts). A finding that Rig's fix
// catalog covers (the refresh rate) has its button, which opens the usual review sheet; the rest give steps only.
// Screens (./Screens.tsx) and Drivers (./Drivers.tsx) sit between the two: the screens drawn where Windows has them with
// their resolution, refresh rate, scale, HDR and place, and each device's driver with its older versions.

import { memo, useEffect, useRef, useState } from "react";
import { deviceFindings, deviceGroups, deviceLine, devicesSummary, fixSteps, isTurnedOff, type Device, type DeviceFinding, type DevicesRead, type DevicesReply } from "@rig/core";
import { Row, Rows, type Mark } from "../../components/Rows";
import { useActions, useAppSelector, useData, useMachineWord } from "../../state";
import { Icon } from "../../components/common";
import { askPath } from "../chat/starters";
import { DriversSection } from "./Drivers";
import { ScreensSection } from "./Screens";

type Shown =
  | { kind: "reading" }
  | { kind: "done"; read: DevicesRead }
  | { kind: "unsupported"; reason: Extract<DevicesReply, { kind: "unsupported" }>["reason"] }
  | { kind: "failed"; message: string };

function markOf(d: Device, flagged: Set<string>): { mark: Mark; markLabel: string } {
  if (flagged.has(d.id)) return { mark: "look", markLabel: "Needs a look:" };
  return isTurnedOff(d) ? { mark: "hollow", markLabel: "Turned off:" } : { mark: "dot", markLabel: "Fine:" };
}

export const DevicesTab = memo(function DevicesTab() {
  const { client, ask, review } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const word = useMachineWord();
  // A change made here, or anywhere, can change what a device reads, like a screen's refresh rate.
  const { changes } = useData("changes");
  const [shown, setShown] = useState<Shown>({ kind: "reading" });
  const runs = useRef(0);

  const read = () => {
    const n = ++runs.current;
    const devices = client.devices;
    const reply: Promise<DevicesReply> = devices ? devices.call(client, pc.id) : Promise.resolve({ kind: "unsupported", reason: "elsewhere" });
    reply.then(
      (r) => { if (n === runs.current) setShown(r.kind === "done" ? { kind: "done", read: r.read } : { kind: "unsupported", reason: r.reason }); },
      (e) => { if (n === runs.current) setShown({ kind: "failed", message: e instanceof Error ? e.message : "Try again in a moment." }); },
    );
  };
  useEffect(() => { read(); return () => { runs.current++; }; }, [pc.id, changes]); // eslint-disable-line react-hooks/exhaustive-deps

  const askAbout = (q: string) => ask(q, { fresh: true });

  if (shown.kind !== "done") {
    const head = shown.kind === "reading" ? { h: "Reading devices…", p: `Rig is asking Windows what's plugged into ${pc.name}.` }
      : shown.kind === "unsupported" ? (shown.reason === "update"
        ? { h: `Update Rig on ${pc.name} to see its devices`, p: "This version of Rig's helper can't read devices yet. Settings, Updates has the newest version." }
        : { h: `See devices in the Rig app on ${pc.name}`, p: `Rig reads them from Windows on the ${word} itself.` })
      : { h: "Rig couldn't read the devices", p: shown.message };
    return (
      <div className="mt devices" aria-busy={shown.kind === "reading"}>
        <section aria-labelledby="devices-h">
          <h2 id="devices-h" className="mt-h">{head.h}</h2>
          <p className="muted">{head.p}</p>
          {shown.kind === "failed" && <button type="button" className="btn sm" onClick={() => { setShown({ kind: "reading" }); read(); }}>Try again</button>}
        </section>
      </div>
    );
  }

  const devices = shown.read.devices;
  const found = deviceFindings(devices);
  const flagged = new Set(found.map((f) => f.device));
  const fix = (f: DeviceFinding) => void review(fixSteps(f.fix!), { by: "you", why: f.title });
  return (
    <div className="mt devices">
      <section aria-labelledby="devices-h">
        <h2 id="devices-h" className={`mt-h devices-verdict${found.length ? " is-look" : " is-fine"}`}>{devicesSummary(found)}</h2>
        {found.length > 0 && (
          <Rows label="Needs a look">
            {found.map((f) => (
              <Row key={f.id} name={f.title} title={f.title} mark="look" markLabel="Needs a look:" meta={f.next} details={<p>{f.steps}</p>}
                action={<>
                  {f.fix && <button type="button" className="btn primary sm" onClick={() => fix(f)}>{f.fixLabel}</button>}
                  <button type="button" className="btn ghost sm" aria-label={`Ask Rig about ${f.title}`} onClick={() => askAbout(f.ask)}>Ask</button>
                </>} />
            ))}
          </Rows>
        )}
      </section>
      <ScreensSection />
      <DriversSection />
      {deviceGroups(devices).map((g) => (
        <section key={g.kind} aria-labelledby={`devices-${g.kind}`} className="devices-group">
          <h3 id={`devices-${g.kind}`} className="devices-kind">{g.label}</h3>
          <Rows label={g.label}>
            {g.devices.map((d) => (
              <Row key={d.id} name={d.name} title={d.name} meta={deviceLine(d)} {...markOf(d, flagged)} />
            ))}
          </Rows>
        </section>
      ))}
      <div className="devices-foot">
        <button type="button" className="btn sm" onClick={() => askAbout(`Look at the devices plugged into ${pc.name}. Is anything not working as well as it could?`)}><Icon d={askPath} />Ask Rig about these</button>
        <p className="faint">Rig reads these from Windows when you open this tab. It changes a device only after you review the change.</p>
      </div>
    </div>
  );
});
