// The Devices tab of My PC: what needs a look first, each with the one thing to do, then a small card for each kind of
// device with a line for each one, then the drivers (packages/core/src/devices.ts, printers.ts, drivers.ts). A device
// that works says nothing about it. Pressing a line opens its side sheet, where its settings, tests and changes are:
// ./Screens.tsx, ./Sound.tsx, ./Printers.tsx, ./Drivers.tsx and ./Device.tsx for the rest.
//
// Another page opens one with openDetail("devices", id) (components/DetailSheet.tsx): "screen:<name>",
// "sound:<endpoint id>", "printer:<name>", "device:<id>" or "driver:<device id>", or a card's own list: "screens",
// "speakers", "microphones", "printers", "input", "usb", "drivers" or "old-drivers".

import { copies } from "./parts";
import { memo, useMemo, useRef, useState, type ReactNode } from "react";
import {
  bluetoothAddress, deviceFindings, deviceLine, deviceState, devicesSummary, displayDriverOf, findingAction, findingLabel, fixSteps, isMicrophoneId, modeWords, printerNeedsLook, printerState, soundDriverOf, tidyName, versionWords, worthKnowing,
  type Device, type DeviceDriver, type DeviceFinding, type DevicesReply, type Endpoint, type SoundFlow,
} from "@rig/core";
import { copy } from "../../components/Menu";
import { OpenRow, OpenRows } from "../../components/OpenRows";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { unitSheet } from "../../components/sheet";
import { ReviewButton } from "../../components/ReviewButton";
import { CheckAgain, ReadFailed, readValue, useHoldBack, useRead } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useCrashRead } from "../logs/CrashCause";
import { DeviceBody } from "./Device";
import { useDeviceUnits, type DeviceKind } from "./deviceKinds";
import { headOf } from "./DevicePage";
import { byRank, Cleanup, DriverBody, oldLine, openCardDriver, useDrivers } from "./Drivers";
import { Chevron, KindCard, Lines, useCan, type Line } from "./parts";
import { PrinterBody, printerLine } from "./Printers";
import { ScreenBody, screenState, useScreens } from "./Screens";
import { SoundBody, soundUse } from "./Sound";

/** What a side sheet shows. */
interface Sheet { title: string; line?: ReactNode; ask?: string; /** The address of its own page, with every fact Rig has of it. */ page?: string; body: ReactNode }

/** A kind's devices as lines that open their own pages: every one the helper answered for, connected or not. */
function useUnitLines(kind: DeviceKind): Line[] {
  const units = useDeviceUnits(kind);
  return useMemo(() => units.map(({ unit, to }): Line => {
    const { rows } = unitSheet(unit), says = (id: string) => rows.get(id)?.text;
    const state = kind === "network" ? says("network.speed") ?? "Not connected" : kind === "screen" ? says("display.refresh") : says("audio.used") === "Everything" ? "In use" : undefined;
    return { key: unit.id, name: tidyName(unit.name), state, look: kind === "network" && headOf(kind, unit).look, to };
  }), [units, kind]);
}

export const DevicesTab = memo(function DevicesTab() {
  const { client, ask, openLink } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name, card: c.pc.parts?.gpu?.detected?.name ?? c.pc.parts?.gpu?.name ?? "" }));
  const word = useMachineWord();
  const read = useRead<DevicesReply>("devices", client.devices && ((id) => client.devices!(id)));
  const screens = useScreens(), drivers = useDrivers(), crashes = useCrashRead();
  const can = useCan();
  const screenPages = useUnitLines("screen"), soundPages = useUnitLines("sound"), network = useUnitLines("network");
  const [open, setOpen] = useDetail("devices");
  // The card a finding's button opens with the sheet, "Restart it…" straight to the restart. Kept only while it's open.
  const [start, setStart] = useState<{ id: string; act: string } | null>(null);
  const show = (id: string, act?: string) => { setStart(act ? { id, act } : null); setOpen(id); };
  // The first time, everything comes at once, so an answer that lands late doesn't push down what's on screen.
  const waiting = useHoldBack(read, screens, drivers.from, crashes);

  const reply = readValue(read), at = reply?.kind === "done" ? reply.read : null;
  const devices = at?.devices ?? [], { sound, printers } = at ?? {};
  const got = drivers.load.state === "read" ? drivers.load : null;
  const layout = readValue(screens)?.screens ?? [];
  const found = deviceFindings(devices, { printers, drivers: got?.read, events: got?.events, crashes: readValue(crashes) });
  const cardDriver = got ? displayDriverOf(got.read, pc.card) : null;

  const again = { checking: [read, screens, drivers.from].some((r) => r.state !== "off" && r.checking), again: () => { read.again(); screens.again(); drivers.again(); } };
  // The graphics card's driver has its story on the card's own page.
  const openDriver = (d: DeviceDriver) => (d.device === cardDriver?.device ? openCardDriver(openLink) : show(`driver:${d.device}`));
  const openDevice = (d: Device) => show(d.kind === "monitor" ? `screen:${d.name}` : `device:${d.id}`);
  const openFinding = (f: DeviceFinding, act?: string) => {
    if (f.what === "printer") return show(f.device ? `printer:${f.device}` : "printers", act);
    const driver = got?.read.devices.find((d) => d.device === f.device);
    const d = devices.find((x) => x.id === f.device);
    if (d) show(d.kind === "monitor" ? `screen:${d.name}` : `device:${d.id}`, act);
    else if (driver) openDriver(driver);
  };

  if (reply?.kind === "unsupported" || read.state === "off") {
    const old = reply?.kind === "unsupported" && reply.reason === "update";
    return (
      <div className="mt devices">
        <section aria-labelledby="devices-h">
          <h2 id="devices-h" className="mt-h">{old ? `Update Rig on ${pc.name} to see its devices` : `See devices in the Rig app on ${pc.name}`}</h2>
          <p className="muted">{old ? "This version of Rig's helper can't read devices yet. Settings, Updates has the newest version." : `Rig reads them from Windows on the ${word} itself.`}</p>
        </section>
        {(screenPages.length > 0 || soundPages.length > 0 || network.length > 0) && (
          <div className="dv-grid">
            {([["screens", "Screens", screenPages], ["sound", "Sound", soundPages], ["network", "Network", network]] as const).filter(([, , l]) => l.length > 0).map(([id, title, l]) => <KindCard key={id} id={id} title={title} lines={l} full={8} onAll={() => {}} />)}
          </div>
        )}
      </div>
    );
  }
  if (waiting || read.state === "reading") return <Waiting name={pc.name} />;

  // ----- The lines of each card -----
  const flagged = new Set(found.filter((f) => !worthKnowing(f)).map((f) => f.device));
  const lineOf = (d: Device): Line => ({ key: d.id, name: tidyName(d.name), state: deviceState(d), look: flagged.has(d.id), id: d.id, onOpen: () => openDevice(d) });
  const kinds = (...ks: Device["kind"][]) => devices.filter((d) => ks.includes(d.kind));
  // The PC's own Bluetooth radio comes after what's connected.
  const usb = kinds("usb", "bluetooth", "other").sort((a, b) => Number(a.kind === "bluetooth" && !bluetoothAddress(a.id)) - Number(b.kind === "bluetooth" && !bluetoothAddress(b.id)));
  const endpoint = (e: Endpoint): Line => ({ key: e.id, name: tidyName(e.name), state: e.isDefault ? "In use" : e.isCalls ? "For calls" : "", onOpen: () => show(`sound:${e.id}`) });
  const mics = sound ? sound.inputs.map(endpoint) : kinds("audio").filter((d) => isMicrophoneId(d.id)).map(lineOf);
  const cameras = kinds("camera").map(lineOf);
  const printerList = [...(printers?.list ?? [])].sort((a, b) => Number(a.builtIn) - Number(b.builtIn) || Number(b.isDefault) - Number(a.isDefault));
  const cards: { id: string; title: string; lines: Line[]; none?: ReactNode }[] = [
    { id: "screens", title: "Screens", none: "Windows doesn't show a screen right now.", lines: layout.length ? layout.map((s) => ({ key: s.name, name: s.name, state: screenState(s), onOpen: () => show(`screen:${s.name}`) })) : kinds("monitor").map(lineOf) },
    { id: "speakers", title: "Speakers and headphones", none: "None connected.", lines: sound ? sound.outputs.map(endpoint) : kinds("audio").filter((d) => !isMicrophoneId(d.id)).map(lineOf) },
    { id: "microphones", title: cameras.length ? "Microphones and cameras" : "Microphones", none: "None connected.", lines: [...mics, ...cameras] },
    ...(network.length ? [{ id: "network", title: "Network", lines: network }] : []),
    ...(printers ? [{ id: "printers", title: "Printers", none: "No printers.", lines: printerList.map((p) => ({ key: p.name, name: p.name, state: printerState(p), look: printerNeedsLook(p), onOpen: () => show(`printer:${p.name}`) })) }] : []),
    { id: "input", title: kinds("controller").length ? "Mouse, keyboard, controller" : "Mouse and keyboard", none: "None connected.", lines: kinds("mouse", "keyboard", "controller").map(lineOf) },
    { id: "usb", title: "USB and Bluetooth", none: "Nothing connected.", lines: usb.map(lineOf) },
  ];
  const driverLines = byRank(got?.read.devices ?? []).map((d): Line => ({ key: d.device, name: tidyName(d.name), state: versionWords(d.current), look: flagged.has(d.device), id: d.device, onOpen: () => openDriver(d) }));
  const old = got ? oldLine(got.read) : null;

  // ----- What's open -----
  const sheetOf = (id: string): Sheet | null => {
    const cut = id.indexOf(":"), kind = cut < 0 ? id : id.slice(0, cut), of = id.slice(cut + 1), first = start?.id === id ? start.act : null;
    if (cut < 0) {
      if (id === "old-drivers") return got && { title: "Older driver versions", line: "Windows keeps these so you can go back.", body: <Cleanup read={got.read} onDone={drivers.again} /> };
      const list = id === "drivers" ? { title: "Drivers", lines: driverLines } : cards.find((c) => c.id === id);
      return list ? { title: list.title, body: <div className="dv-sheet"><Lines label={list.title} lines={list.lines} /></div> } : null;
    }
    if (kind === "screen") {
      const s = layout.find((x) => x.name === of), d = devices.find((x) => x.kind === "monitor" && x.name === of);
      const mine = found.filter((f) => f.device === d?.id), q = `My screen is ${of}${s ? `, ${modeWords(s.width, s.height, s.hz)}` : ""}. Is it set up as well as it could be?`;
      if (s) return { title: of, page: screenPages.find((l) => l.name === tidyName(of))?.to, line: [modeWords(s.width, s.height, s.hz), s.primary && layout.length > 1 ? "your main screen" : s.internal ? "built in" : ""].filter(Boolean).join(", "), ask: q, body: <ScreenBody key={of} s={s} screens={layout} onPick={(n) => show(`screen:${n}`)} onChanged={() => { screens.again(); read.again(); }} /> };
      return d ? { title: of, page: screenPages.find((l) => l.name === tidyName(of))?.to, line: deviceLine(d), ask: q, body: <DeviceBody d={d} found={mine} read={again} /> } : null;
    }
    if (kind === "sound") {
      const flow: SoundFlow = sound?.inputs.some((e) => e.id === of) ? "capture" : "render";
      const e = [...(sound?.outputs ?? []), ...(sound?.inputs ?? [])].find((x) => x.id === of);
      if (!e || !sound) return null;
      const driver = got && soundDriverOf(got.read, e.name);
      return { title: tidyName(e.name), page: soundPages.find((l) => l.key === e.id)?.to, line: soundUse(flow, e), ask: flow === "render" ? `I can't hear sound from ${e.name}. What should I check?` : `My microphone, ${e.name}, isn't picking me up. What should I check?`,
        body: <SoundBody key={of} flow={flow} e={e} sound={sound} older={!!driver?.others.length} start={first} onOpen={(x) => show(`sound:${x.id}`)} onDriver={() => driver && show(`driver:${driver.device}`)} /> };
    }
    if (kind === "printer") {
      const p = printers?.list.find((x) => x.name === of);
      return p && printers ? { title: p.name, line: printerLine(p), ask: found.find((f) => f.id === id)?.ask ?? `Help me with my printer, ${p.name}.`, body: <PrinterBody key={of} p={p} read={printers} start={first} /> } : null;
    }
    if (kind === "driver") {
      const d = got?.read.devices.find((x) => x.device.toUpperCase() === of.toUpperCase());
      return d && got ? { title: tidyName(d.name), line: found.find((f) => f.device === d.device && f.what === "problem")?.next, ask: `Is my ${d.name} driver, ${versionWords(d.current)}, fine to keep?`, body: <DriverBody key={of} d={d} events={got.events} onDone={drivers.again} from={drivers.from} /> } : null;
    }
    const d = devices.find((x) => x.id === of);
    if (!d) return null;
    const mine = found.filter((f) => f.device === d.id);
    return { title: tidyName(d.name), line: deviceLine(d), ask: mine[0]?.ask ?? `Tell me about my ${d.name}. Is it working as well as it could?`, body: <DeviceBody key={of} d={d} found={mine} read={again} start={first} /> };
  };

  const needs = found.filter((f) => !worthKnowing(f)), know = found.filter(worthKnowing);
  // The first finding's button is the page's one filled button.
  const button = (f: DeviceFinding): ReactNode => {
    const cls = f.id === needs[0]?.id ? "btn primary sm" : "btn sm";
    if (f.fix) return <ReviewButton steps={fixSteps(f.fix)} why={f.title} className={cls} label={`Review: ${f.title}`}>Review</ReviewButton>;
    if (f.what === "crashes" || f.what === "oldDriver") return <button type="button" className={cls} aria-haspopup={f.device === cardDriver?.device ? undefined : "dialog"} onClick={() => openFinding(f)}>See the driver</button>;
    if (!can) return null;
    if (f.what === "printer") return printers?.list.find((p) => p.name === f.device)?.stuck ? <button type="button" className={cls} aria-haspopup="dialog" onClick={() => openFinding(f, "clearJobs")}>Clear stuck jobs…</button> : null;
    const a = f.what === "problem" ? findingAction(devices.find((d) => d.id === f.device)) : null;
    return a && <button type="button" className={cls} aria-haspopup="dialog" onClick={() => openFinding(f, a)}>{findingLabel(a)}…</button>;
  };
  const rows = (label: string, list: DeviceFinding[]) => list.length > 0 && (
    <OpenRows label={label}>
      {list.map((f) => <OpenRow key={f.id} title={f.title} line={f.next} onOpen={() => openFinding(f)} action={button(f)} menu={[f.title, () => [
        { label: "What to do", run: () => openFinding(f) }, !!f.ask && { label: "Ask about it", run: () => ask(f.ask!, { fresh: true }) },
        "line", ...(f.device ? copies(tidyName(f.device), f.device) : []), { label: "Copy", run: () => copy(`${f.title}\n${f.next}`) },
      ]]} />)}
    </OpenRows>
  );
  return (
    <div className="mt devices">
      <section aria-labelledby="devices-h">
        <div className="dv-top">
          <h2 id="devices-h" className="mt-h">{at ? devicesSummary(found) : "Rig couldn't read the devices"}</h2>
          {at && <CheckAgain read={again} />}
        </div>
        <ReadFailed read={read} what="the devices" said={!at} />
        {found.length > 0 && (
          <div className="dv-card todo-card">
            {rows("Needs a look", needs)}
            {know.length > 0 && <p className="dv-cap">Worth knowing</p>}
            {rows("Worth knowing", know)}
          </div>
        )}
      </section>
      <div className="dv-grid">
        {cards.filter((c) => at || (c.id === "screens" && screens.state !== "off")).map((c) => (
          <KindCard key={c.id} {...c} none={c.id === "screens" && screens.state === "failed" ? null : c.none} onAll={() => show(c.id)}>
            {c.id === "screens" && <ReadFailed read={screens} what={c.lines.length ? "the screens' settings" : "the screens"} />}
            {c.id === "printers" && !printerList.some((p) => !p.builtIn) && <p className="dv-none">To add one, open Settings, Bluetooth &amp; devices, Printers &amp; scanners, and choose Add device.</p>}
          </KindCard>
        ))}
        {!(drivers.load.state === "unsupported" && drivers.load.reason === "elsewhere") && (
          <KindCard id="drivers" title="Drivers" wide full={8} lines={driverLines} onAll={() => show("drivers")}
            none={drivers.load.state === "reading" ? "Reading which driver each device uses…" : drivers.load.state === "unsupported" ? `Update Rig on ${pc.name} to see its drivers. Settings, Updates has the newest version.` : got ? "Every device uses a driver that comes with Windows, so there are no other versions to go back to." : null}>
            <ReadFailed read={drivers.from} what="the drivers" />
            {old && <button type="button" className="dv-line dv-old" aria-haspopup="dialog" onClick={() => show("old-drivers")}><span className="dv-name">Older versions Windows keeps</span><span className="dv-state">{old}</span><Chevron /></button>}
          </KindCard>
        )}
      </div>
      <div className="dv-foot">
        <button type="button" className="btn ghost sm" onClick={() => ask(`Look at the devices plugged into ${pc.name}. Is anything not working as well as it could?`, { fresh: true })}>Ask about these</button>
      </div>
      {open && <Detail key={open} sheet={sheetOf(open)} onClose={() => setOpen(null)} onAsk={(q) => { setOpen(null); ask(q, { fresh: true }); }} />}
    </div>
  );
});

/** The open sheet. It keeps what it last showed when the PC no longer lists it (a device forgotten, a printer removed), so its card stays to say what it did. */
function Detail({ sheet, onClose, onAsk }: { sheet: Sheet | null; onClose: () => void; onAsk: (q: string) => void }) {
  const last = useRef(sheet);
  if (sheet) last.current = sheet;
  const s = last.current;
  if (!s) return null;
  const actions = (s.page || s.ask) && (
    <>
      {s.page && <a className="btn sm" href={`#${s.page}`}>See all its details</a>}
      {s.ask && <button type="button" className="btn ghost sm" onClick={() => onAsk(s.ask!)}>Ask about it</button>}
    </>
  );
  return <DetailSheet title={s.title} line={s.line} onClose={onClose} actions={actions}>{s.body}</DetailSheet>;
}

/** The page's own shape while Windows answers, so nothing moves when it does. */
function Waiting({ name }: { name: string }) {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => <i key={i} className="dv-line"><i className="ph ph-line" /></i>);
  return (
    <div className="mt devices" aria-busy="true">
      <section aria-labelledby="devices-h">
        <div className="dv-top"><h2 id="devices-h" className="mt-h">Reading devices…</h2></div>
        <p className="sr-only" role="status">Rig is asking Windows what's plugged into {name}.</p>
        <div className="dv-card todo-card loading" aria-hidden="true">{Array.from({ length: 3 }, (_, i) => <i key={i} className="dv-find"><i className="ph ph-line" /></i>)}</div>
      </section>
      <div className="dv-grid loading" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="dv-card">{lines(i < 3 ? 3 : 4)}</div>)}
        <div className="dv-card is-wide">{lines(3)}</div>
      </div>
    </div>
  );
}
