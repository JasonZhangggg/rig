// Sound on the Devices tab: the speakers (Output) and microphones (Input) Windows has, the default of each marked, and
// for each one a test (a chime on that speaker, or a meter that moves when you talk into that microphone) and Make
// default, on Rig's usual green card with Undo (packages/core/src/sound.ts). The ⋯ menu restarts or reinstalls the
// device, on a red card. The tests and the cards work only in the Rig app on the PC itself; elsewhere the tiles only show.

import { useEffect, useRef, useState } from "react";
import { DEVICE_ACTION_WORDS, defaultOf, deviceActionCommand, endpointDevice, HEARD_LEVEL, SOUND_WORDS, type DeviceAction, type Endpoint, type HelperStep, type Sound, type SoundFlow } from "@rig/core";
import { InlineStep } from "../../components/InlineStep";
import { MoreMenu } from "../../components/MoreMenu";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";

const SPEAKER = "M3 8v4h3l4 3V5L6 8H3zM13 7.5a3.5 3.5 0 0 1 0 5M15 5a7 7 0 0 1 0 10";
const MIC = "M10 3a2 2 0 0 0-2 2v5a2 2 0 0 0 4 0V5a2 2 0 0 0-2-2zM6 10a4 4 0 0 0 8 0M10 14v3";

type Open = { key: string; step: HelperStep; title: string; why: string; own: string; rigBuilt?: string };

const OWN: Record<SoundFlow, string> = {
  render: "To do it yourself: open Settings, System, Sound, and pick the speaker under Output.",
  capture: "To do it yourself: open Settings, System, Sound, and pick the microphone under Input.",
};
const OWN_ACTION: Record<DeviceAction, string> = {
  restart: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Disable device, then Enable device.",
  reinstall: "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Uninstall device, then Action and Scan for hardware changes.",
};

export function SoundSection({ sound }: { sound: Sound }) {
  const here = useHere();
  const { client } = useActions();
  const can = here && !!client.previewStep && !!client.applyStep;
  const [open, setOpen] = useState<Open | null>(null);
  const out = defaultOf(sound.outputs), inp = defaultOf(sound.inputs);
  const line = [out ? `Apps play through ${out.name}` : "No speaker is the default", inp ? `listen to ${inp.name}` : sound.inputs.length ? "no microphone is the default" : "no microphone is connected"].join(" and ");

  const show = (next: Open) => setOpen(open?.key === next.key ? null : next);
  const makeDefault = (flow: SoundFlow, e: Endpoint) => show({
    key: `default:${e.id}`, step: { kind: "native", op: { name: "audioDefault", flow, endpoint: e.id } },
    title: SOUND_WORDS[flow].done(e.name), why: `You chose ${e.name} on the Devices tab.`, own: OWN[flow],
  });
  const act = (a: DeviceAction, e: Endpoint) => {
    const cmd = deviceActionCommand(a, endpointDevice(e.id), e.name);
    if (typeof cmd === "string") return;
    show({ key: `${a}:${e.id}`, step: { kind: "command", cmd }, title: DEVICE_ACTION_WORDS[a].done(e.name), why: `You chose this from ${e.name} on the Devices tab.`, own: OWN_ACTION[a], rigBuilt: DEVICE_ACTION_WORDS[a].title(e.name) });
  };

  return (
    <section className="snd" aria-labelledby="snd-h">
      <div className="snd-top">
        <h2 id="snd-h" className="mt-h">Sound</h2>
        <p className="faint snd-line">{line}.</p>
      </div>
      <div className="snd-cols">
        {(["render", "capture"] as const).map((flow) => {
          const list = flow === "render" ? sound.outputs : sound.inputs;
          return (
            <div key={flow} className="snd-col" role="group" aria-labelledby={`snd-${flow}`}>
              <p id={`snd-${flow}`} className="devices-kind">{SOUND_WORDS[flow].things}</p>
              {list.length === 0
                ? <p className="faint snd-none">{flow === "render" ? "No speakers or headphones are connected." : "No microphone is connected."}</p>
                : <ul className="snd-list">{list.map((e) => <Tile key={e.id} flow={flow} e={e} can={can} open={open?.key.endsWith(e.id) ? open.key : null} onDefault={() => makeDefault(flow, e)} onAct={(a) => act(a, e)} />)}</ul>}
            </div>
          );
        })}
      </div>
      {open && <OpenCard id="snd-card" className="snd-card"><InlineStep key={open.key} step={open.step} title={open.title} why={open.why} own={open.own} rigBuilt={open.rigBuilt} onClose={() => setOpen(null)} /></OpenCard>}
    </section>
  );
}

type Test = { state: "idle" } | { state: "busy" } | { state: "listening"; level: number; peak: number } | { state: "done"; text: string; tone: "ok" | "look" };

/** How long the microphone meter listens before it says what it heard. */
const LISTEN_MS = 6000;

function Tile({ flow, e, can, open, onDefault, onAct }: { flow: SoundFlow; e: Endpoint; can: boolean; open: string | null; onDefault: () => void; onAct: (a: DeviceAction) => void }) {
  const { client } = useActions();
  const pcId = useAppSelector((s) => s.pc.id, Object.is);
  const [test, setTest] = useState<Test>({ state: "idle" });
  // `stop`: the person pressed Stop. `gone`: the tile left the page, so nothing more is shown.
  const stop = useRef(false), gone = useRef(false);
  useEffect(() => () => { gone.current = true; stop.current = true; }, []);

  const play = async () => {
    if (!client.soundTest) return;
    setTest({ state: "busy" });
    const r = await client.soundTest(pcId, "render", e.id).catch(() => null);
    if (gone.current) return;
    setTest(r?.kind === "played" ? { state: "done", text: "Played a chime. Didn't hear it? Check the volume, and that it's plugged in and switched on.", tone: "ok" }
      : { state: "done", text: r?.kind === "failed" ? r.message : "Rig couldn't play the test sound just now.", tone: "look" });
  };

  const listen = async () => {
    if (!client.soundTest) return;
    if (test.state === "listening") { stop.current = true; return; }
    stop.current = false;
    let peak = 0;
    const until = Date.now() + LISTEN_MS;
    setTest({ state: "listening", level: 0, peak: 0 });
    while (Date.now() < until && !stop.current) {
      const r = await client.soundTest(pcId, "capture", e.id).catch(() => null);
      if (r?.kind !== "heard") {
        if (!gone.current) setTest({ state: "done", text: r?.kind === "failed" ? r.message : "Rig couldn't listen to it just now.", tone: "look" });
        return;
      }
      // The half second it heard, played back on the meter at the pace it was heard.
      for (const level of r.levels) {
        if (stop.current) break;
        peak = Math.max(peak, level);
        setTest({ state: "listening", level, peak });
        await new Promise((ok) => setTimeout(ok, 50));
      }
    }
    if (gone.current) return;
    stop.current = false;
    setTest(peak >= HEARD_LEVEL
      ? { state: "done", text: "Rig heard you, so it works.", tone: "ok" }
      : { state: "done", text: "Rig didn't hear anything. Check it isn't muted (many headsets have a switch), then try again closer to it.", tone: "look" });
  };

  const actions: DeviceAction[] = ["restart", "reinstall"];
  const listening = test.state === "listening";
  const fromMenu = actions.find((a) => open === `${a}:${e.id}`);
  return (
    <li className={`snd-tile${e.isDefault ? " is-default" : ""}`}>
      <span className="snd-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d={flow === "render" ? SPEAKER : MIC} /></svg></span>
      <span className="snd-text">
        <b>{e.name}</b>
        <span className="snd-tags">
          {e.isDefault && <span className="chip ok">Default</span>}
          {e.isCalls && !e.isDefault && <span className="chip quiet">Default for calls</span>}
          {e.isDefault && !e.isCalls && <span className="chip quiet">Not used for calls</span>}
        </span>
      </span>
      {can && (
        <span className="snd-acts">
          {flow === "render"
            ? <button type="button" className="btn sm" disabled={test.state === "busy"} onClick={() => void play()}>{test.state === "busy" ? "Playing…" : "Play a test sound"}</button>
            : <button type="button" className="btn sm" aria-pressed={listening} onClick={() => void listen()}>{listening ? "Stop" : "Test it"}</button>}
          {(!e.isDefault || open === `default:${e.id}`) && <OpenButton id="snd-card" open={open === `default:${e.id}`} onToggle={onDefault}>Make default…</OpenButton>}
          {fromMenu ? <OpenButton id="snd-card" focus open onToggle={() => onAct(fromMenu)}>Close</OpenButton> : <MoreMenu label={`More for ${e.name}`} items={actions.map((a) => ({ label: `${DEVICE_ACTION_WORDS[a].label}…`, run: () => onAct(a), danger: a === "reinstall" }))} />}
        </span>
      )}
      {listening && (
        <span className="snd-meter-row">
          <span className="snd-meter" role="meter" aria-label={`How loud ${e.name} hears you`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={test.level}>
            {Array.from({ length: 20 }, (_, i) => <i key={i} className={i < Math.round(test.level / 5) ? "on" : i < Math.round(test.peak / 5) ? "peak" : undefined} />)}
          </span>
          <span className="faint snd-say" aria-live="polite">Say something…</span>
        </span>
      )}
      {test.state === "done" && <span className={`snd-said is-${test.tone}`} role="status">{test.text}</span>}
    </li>
  );
}
