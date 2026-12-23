// The Devices tab of My PC: what Rig found about the PC's devices first, each with what to do and Ask, then every
// device by kind, as the helper reads them when the tab opens (packages/core/src/devices.ts). A finding that Rig's fix
// catalog covers (the refresh rate) has its button, which opens the usual review sheet; the rest give steps only.
// Screens (./Screens.tsx) come first after the list: the screens drawn where Windows has them with their resolution,
// refresh rate, scale, HDR and place. Sound (./Sound.tsx) and Printers (./Printers.tsx) come next, each with its own
// tests and cards, then Drivers (./Drivers.tsx): each device's driver, its older versions, Roll back and Remove old
// versions. A device's row offers Restart and Reinstall in its ⋯ menu, and a paired Bluetooth device Forget, each on
// Rig's usual card in place; a problem that a restart or a fresh setup usually clears gets that as its finding's main button.

import { memo, useState } from "react";
import { bluetoothAddress, DEVICE_ACTION_WORDS, deviceActionCommand, deviceActions, deviceFindings, deviceGroups, deviceLine, devicesSummary, devicesToLook, findingAction, findingLabel, fixSteps, FORGET_WORDS, isTurnedOff, problemWhy, worthKnowing, type Device, type DeviceAction, type DevicesReply, type HelperStep, type DeviceFinding } from "@rig/core";
import { InlineStep } from "../../components/InlineStep";
import { OpenButton, OpenCard, useHeld } from "../../components/InPlace";
import { MoreMenu } from "../../components/MoreMenu";
import { ReviewButton } from "../../components/ReviewButton";
import { ReadFailed, readValue, useHoldBack, useRead } from "../../reads";
import { useCrashRead } from "../logs/CrashCause";
import { useHere } from "../logs/Recorder";
import { SoundSection } from "./Sound";
import { PrintersSection } from "./Printers";
import { Row, Rows, type Mark } from "../../components/Rows";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { Icon } from "../../components/common";
import { askPath } from "../chat/starters";
import { DriversSection, useDrivers } from "./Drivers";
import { ScreensSection, useScreens } from "./Screens";
import { Loading } from "../../components/Loading";

/** A step open in place, under its row: `where` is "found" for a finding's row, or the group of the device's. */
type Open = { where: string; row: string; key: string; step: HelperStep; title: string; why: string; own: string; rigBuilt?: string };

const OWN: Record<DeviceAction | "forget", string> = {
  restart: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Disable device, then Enable device.",
  reinstall: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Uninstall device, then Action and Scan for hardware changes.",
  forget: "To do it yourself: open Settings, Bluetooth & devices, Devices, open the ⋯ menu beside the device and choose Remove device.",
};

function markOf(d: Device, flagged: Set<string>): { mark: Mark; markLabel: string } {
  if (flagged.has(d.id)) return { mark: "look", markLabel: "Needs a look:" };
  return isTurnedOff(d) ? { mark: "hollow", markLabel: "Turned off:" } : { mark: "dot", markLabel: "Fine:" };
}

export const DevicesTab = memo(function DevicesTab() {
  const { client, ask } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const word = useMachineWord();
  const read = useRead<DevicesReply>("devices", client.devices && ((id) => client.devices!(id)));
  const screens = useScreens();
  const drivers = useDrivers();
  // The crash dumps join the drivers they point at, so they're read with the rest rather than once Drivers shows.
  useCrashRead();
  // The first time, each part waits for the one above it, so nothing on screen is pushed down by a read that lands late.
  const screensIn = !useHoldBack(screens), driversIn = !useHoldBack(screens, drivers.from);
  const [open, setOpen] = useState<Open | null>(null);
  const here = useHere();
  const can = here && !!client.previewStep && !!client.applyStep;
  const reply = readValue(read);
  const devices = reply?.kind === "done" ? reply.read.devices : [];
  const found = deviceFindings(devices);
  const shownFound = useHeld(found, (f) => f.id, open?.where === "found" ? open.row : null);
  const shownDevices = useHeld(devices, (d) => d.id, open && open.where !== "found" ? open.row : null);

  const askAbout = (q: string) => ask(q, { fresh: true });

  if (reply?.kind !== "done") {
    const elsewhere = { h: `See devices in the Rig app on ${pc.name}`, p: `Rig reads them from Windows on the ${word} itself.` };
    const head = reply?.kind === "unsupported" && reply.reason === "update"
      ? { h: `Update Rig on ${pc.name} to see its devices`, p: "This version of Rig's helper can't read devices yet. Settings, Updates has the newest version." }
      : reply || read.state === "off" ? elsewhere
        : read.state === "failed" ? { h: "Rig couldn't read the devices", p: null }
          : { h: "Reading devices…", p: `Rig is asking Windows what's plugged into ${pc.name}.` };
    return (
      <div className="mt devices" aria-busy={read.checking}>
        <section aria-labelledby="devices-h">
          <h2 id="devices-h" className="mt-h">{head.h}</h2>
          {head.p && (read.state === "reading" ? <Loading>{head.p}</Loading> : <p className="muted">{head.p}</p>)}
          <ReadFailed read={read} what="the devices" said />
        </section>
      </div>
    );
  }

  // What could be better but isn't wrong is listed, and never counts as needing a look.
  const foundGroups = [
    { label: "Needs a look", list: shownFound.filter((f) => !worthKnowing(f)), mark: "look" },
    { label: "Worth knowing", list: shownFound.filter(worthKnowing), mark: "hollow" },
  ] as const;
  const flagged = new Set(found.filter((f) => !worthKnowing(f)).map((f) => f.device));
  const toggle = (next: Open) => setOpen(open?.key === next.key && open.where === next.where ? null : next);
  const act = (where: string, a: DeviceAction, d: Device, row = d.id) => {
    const cmd = deviceActionCommand(a, d.id, d.name);
    if (typeof cmd !== "string") toggle({ where, row, key: `${a}:${d.id}`, step: { kind: "command", cmd }, title: DEVICE_ACTION_WORDS[a].done(d.name), why: problemWhy(d), own: OWN[a], rigBuilt: DEVICE_ACTION_WORDS[a].title(d.name) });
  };
  const forget = (where: string, d: Device, address: string) =>
    toggle({ where, row: d.id, key: `forget:${d.id}`, step: { kind: "native", op: { name: "bluetoothForget", address } }, title: FORGET_WORDS.title(d.name).replace(/^Forget/, "Forgot"), why: `You chose to forget ${d.name} on the Devices tab.`, own: OWN.forget });
  // The first finding's button is the section's one filled button.
  const main = (f: DeviceFinding) => (f.id === foundGroups.find((g) => g.list.length)?.list[0].id ? "btn primary sm" : "btn sm");
  const isOpen = (where: string, key: string) => open?.where === where && open.key === key;
  const card = (where: string, row: string) => open?.where === where && open.row === row && (
    <OpenCard id={`devices-card-${where}`} className="devices-card"><InlineStep key={open.key} step={open.step} title={open.title} why={open.why} own={open.own} rigBuilt={open.rigBuilt} onClose={() => setOpen(null)} /></OpenCard>
  );
  const rowAction = (g: string, d: Device) => {
    if (!can) return undefined;
    const acts = deviceActions(d), address = d.kind === "bluetooth" ? bluetoothAddress(d.id) : null;
    if (!acts.length && !address) return undefined;
    const fromMenu = acts.some((a) => isOpen(g, `${a}:${d.id}`));
    return (
      <>
        {address && <OpenButton id={`devices-card-${g}`} className="btn ghost sm" open={isOpen(g, `forget:${d.id}`)} onToggle={() => forget(g, d, address)}>Forget…</OpenButton>}
        {/* What the menu opened closes from where the menu was. */}
        {fromMenu ? <OpenButton id={`devices-card-${g}`} className="btn ghost sm" focus open onToggle={() => setOpen(null)}>Close</OpenButton>
          : acts.length > 0 && <MoreMenu label={`More for ${d.name}`} items={acts.map((a) => ({ label: `${DEVICE_ACTION_WORDS[a].label}…`, run: () => act(g, a, d), danger: a === "reinstall" }))} />}
      </>
    );
  };
  return (
    <div className="mt devices">
      <section aria-labelledby="devices-h">
        <h2 id="devices-h" className={`mt-h devices-verdict${devicesToLook(found, reply.read.printers) ? " is-look" : " is-fine"}`}>{devicesSummary(found, reply.read.printers)}</h2>
        <ReadFailed read={read} what="the devices" />
        {foundGroups.map(({ label, list, mark }) => list.length > 0 && (
          <Rows key={label} label={label}>
            {list.map((f) => {
              const d = f.what === "problem" ? shownDevices.find((x) => x.id === f.device) : undefined, a = findingAction(d);
              const now = found.includes(f);
              return (
                <Row key={f.id} name={f.title} title={f.title} mark={now ? mark : "dot"} markLabel={now ? `${label}:` : "Fine now:"} meta={f.next} tag={now ? null : <span className="chip ok">Fine now</span>} details={<p>{f.steps}</p>}
                  action={<>
                    {f.fix && <ReviewButton steps={fixSteps(f.fix)} why={f.title} className={main(f)} label={`Review: ${f.title}`}>Review</ReviewButton>}
                    {can && (a && d ? <OpenButton id="devices-card-found" className={main(f)} open={isOpen("found", `${a}:${d.id}`)} onToggle={() => act("found", a, d, f.id)}>{findingLabel(a)}…</OpenButton>
                      : open?.where === "found" && open.row === f.id && <OpenButton id="devices-card-found" open onToggle={() => setOpen(null)}>Close</OpenButton>)}
                    <button type="button" className="btn ghost sm" aria-label={`Ask Rig about ${f.title}`} onClick={() => askAbout(f.ask)}>Ask</button>
                  </>}
                  card={card("found", f.id)} />
              );
            })}
          </Rows>
        ))}
      </section>
      <ScreensSection read={screens} />
      {screensIn && reply.read.sound && <SoundSection sound={reply.read.sound} />}
      {screensIn && reply.read.printers && <PrintersSection read={reply.read.printers} />}
      {screensIn && <DriversSection drivers={drivers} />}
      {/* Speakers and microphones show under Sound, so their plain list only shows for a helper too old to read them. */}
      {driversIn && deviceGroups(shownDevices).filter((g) => g.kind !== "audio" || !reply.read.sound).map((g) => (
        <section key={g.kind} aria-labelledby={`devices-${g.kind}`} className="devices-group">
          <h3 id={`devices-${g.kind}`} className="devices-kind">{g.label}</h3>
          <Rows label={g.label}>
            {g.devices.map((d) => (
              <Row key={d.id} name={d.name} title={d.name} meta={deviceLine(d)} {...markOf(d, flagged)} action={rowAction(g.kind, d)} card={card(g.kind, d.id)} />
            ))}
          </Rows>
        </section>
      ))}
      {driversIn && (
        <div className="devices-foot">
          <button type="button" className="btn sm" onClick={() => askAbout(`Look at the devices plugged into ${pc.name}. Is anything not working as well as it could?`)}><Icon d={askPath} />Ask Rig about these</button>
          <p className="faint">Rig reads these from Windows when you open this tab. It changes a device only after you review the change.</p>
        </div>
      )}
    </div>
  );
});
