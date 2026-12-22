// The Devices tab of My PC: what Rig found about the PC's devices first, each with what to do and Ask, then every
// device by kind, as the helper reads them when the tab opens (packages/core/src/devices.ts). A finding that Rig's fix
// catalog covers (the refresh rate) has its button, which opens the usual review sheet; the rest give steps only.
// Screens (./Screens.tsx) come first after the list: the screens drawn where Windows has them with their resolution,
// refresh rate, scale, HDR and place. Sound (./Sound.tsx) and Printers (./Printers.tsx) come next, each with its own
// tests and cards, then Drivers (./Drivers.tsx): each device's driver, its older versions, Roll back and Remove old
// versions. A device's row offers Restart and Reinstall in its ⋯ menu, and a paired Bluetooth device Forget, each on
// Rig's usual card in place; a problem that a restart or a fresh setup usually clears gets that as its finding's main button.

import { memo, useEffect, useRef, useState } from "react";
import { bluetoothAddress, DEVICE_ACTION_WORDS, deviceActionCommand, deviceActions, deviceFindings, deviceGroups, deviceLine, devicesSummary, findingAction, findingLabel, fixSteps, FORGET_WORDS, isTurnedOff, problemWhy, worthKnowing, type Device, type DeviceAction, type DeviceFinding, type DevicesRead, type DevicesReply, type HelperStep } from "@rig/core";
import { InlineStep } from "../../components/InlineStep";
import { MoreMenu } from "../../components/MoreMenu";
import { useHere } from "../logs/Recorder";
import { SoundSection } from "./Sound";
import { PrintersSection } from "./Printers";
import { Row, Rows, type Mark } from "../../components/Rows";
import { useActions, useAppSelector, useData, useMachineWord } from "../../state";
import { Icon } from "../../components/common";
import { askPath } from "../chat/starters";
import { DriversSection } from "./Drivers";
import { ScreensSection } from "./Screens";

/** A step open in place: under the findings, or under the group of the device it's for. */
type Open = { where: string; key: string; step: HelperStep; title: string; why: string; own: string; rigBuilt?: string };

const OWN: Record<DeviceAction | "forget", string> = {
  restart: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Disable device, then Enable device.",
  reinstall: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Uninstall device, then Action and Scan for hardware changes.",
  forget: "To do it yourself: open Settings, Bluetooth & devices, Devices, open the ⋯ menu beside the device and choose Remove device.",
};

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
  const [open, setOpen] = useState<Open | null>(null);
  const here = useHere();
  const can = here && !!client.previewStep && !!client.applyStep;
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
  const look = found.filter((f) => !worthKnowing(f)), know = found.filter(worthKnowing);
  const flagged = new Set(look.map((f) => f.device));
  const fix = (f: DeviceFinding) => void review(fixSteps(f.fix!), { by: "you", why: f.title });
  const act = (where: string, a: DeviceAction, d: Device) => {
    const cmd = deviceActionCommand(a, d.id, d.name);
    if (typeof cmd !== "string") setOpen({ where, key: `${a}:${d.id}`, step: { kind: "command", cmd }, title: DEVICE_ACTION_WORDS[a].done(d.name), why: problemWhy(d), own: OWN[a], rigBuilt: DEVICE_ACTION_WORDS[a].title(d.name) });
  };
  const forget = (where: string, d: Device, address: string) =>
    setOpen({ where, key: `forget:${d.id}`, step: { kind: "native", op: { name: "bluetoothForget", address } }, title: FORGET_WORDS.title(d.name).replace(/^Forget/, "Forgot"), why: `You chose to forget ${d.name} on the Devices tab.`, own: OWN.forget });
  const card = (where: string) => open?.where === where && (
    <div className="devices-card"><InlineStep key={open.key} step={open.step} title={open.title} why={open.why} own={open.own} rigBuilt={open.rigBuilt} onClose={() => setOpen(null)} /></div>
  );
  const rowAction = (g: string, d: Device) => {
    if (!can) return undefined;
    const acts = deviceActions(d), address = d.kind === "bluetooth" ? bluetoothAddress(d.id) : null;
    if (!acts.length && !address) return undefined;
    return (
      <>
        {address && <button type="button" className="btn ghost sm" aria-expanded={open?.key === `forget:${d.id}`} onClick={() => forget(g, d, address)}>Forget…</button>}
        {acts.length > 0 && <MoreMenu label={`More for ${d.name}`} items={acts.map((a) => ({ label: `${DEVICE_ACTION_WORDS[a].label}…`, run: () => act(g, a, d), danger: a === "reinstall" }))} />}
      </>
    );
  };
  return (
    <div className="mt devices">
      <section aria-labelledby="devices-h">
        <h2 id="devices-h" className={`mt-h devices-verdict${look.length ? " is-look" : " is-fine"}`}>{devicesSummary(found)}</h2>
        {([["Needs a look", look, "look"], ["Worth knowing", know, "hollow"]] as const).map(([label, list, mark]) => list.length > 0 && (
          <Rows key={label} label={label}>
            {list.map((f) => (
              <Row key={f.id} name={f.title} title={f.title} mark={mark} markLabel={`${label}:`} meta={f.next} details={<p>{f.steps}</p>}
                action={<>
                  {f.fix && <button type="button" className="btn primary sm" onClick={() => fix(f)}>{f.fixLabel}</button>}
                  {can && f.what === "problem" && (() => {
                    const d = devices.find((x) => x.id === f.device), a = findingAction(d);
                    return a && d && <button type="button" className="btn primary sm" aria-expanded={open?.key === `${a}:${d.id}`} onClick={() => act("found", a, d)}>{findingLabel(a)}…</button>;
                  })()}
                  <button type="button" className="btn ghost sm" aria-label={`Ask Rig about ${f.title}`} onClick={() => askAbout(f.ask)}>Ask</button>
                </>} />
            ))}
          </Rows>
        ))}
        {card("found")}
      </section>
      <ScreensSection />
      {shown.read.sound && <SoundSection sound={shown.read.sound} />}
      {shown.read.printers && <PrintersSection read={shown.read.printers} />}
      <DriversSection />
      {/* Speakers and microphones show under Sound, so their plain list only shows for a helper too old to read them. */}
      {deviceGroups(devices).filter((g) => g.kind !== "audio" || !shown.read.sound).map((g) => (
        <section key={g.kind} aria-labelledby={`devices-${g.kind}`} className="devices-group">
          <h3 id={`devices-${g.kind}`} className="devices-kind">{g.label}</h3>
          <Rows label={g.label}>
            {g.devices.map((d) => (
              <Row key={d.id} name={d.name} title={d.name} meta={deviceLine(d)} {...markOf(d, flagged)} action={rowAction(g.kind, d)} />
            ))}
          </Rows>
          {card(g.kind)}
        </section>
      ))}
      <div className="devices-foot">
        <button type="button" className="btn sm" onClick={() => askAbout(`Look at the devices plugged into ${pc.name}. Is anything not working as well as it could?`)}><Icon d={askPath} />Ask Rig about these</button>
        <p className="faint">Rig reads these from Windows when you open this tab. It changes a device only after you review the change.</p>
      </div>
    </div>
  );
});
