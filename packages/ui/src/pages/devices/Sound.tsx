// A speaker's or microphone's side sheet on the Devices tab: a test first (a chime on that speaker, or a meter that moves
// when you talk into that microphone), then what to try when it can't be heard, Make default on Rig's usual green card
// with Undo (packages/core/src/sound.ts), and Restart and Reinstall on a red one. The tests and the cards work only in
// the Rig app on the PC itself. Rig can't read the volume or mute, so it asks what the person heard and says where to look.

import { useEffect, useRef, useState } from "react";
import { endpointDevice, HEARD_LEVEL, SOUND_WORDS, tidyName, type Endpoint, type HelperStep, type Sound, type SoundFlow } from "@rig/core";
import { useActions, useAppSelector } from "../../state";
import { deviceActs } from "./Device";
import { Acts, Lines, Steps, useCan, type Act } from "./parts";

const OWN: Record<SoundFlow, string> = {
  render: "To do it yourself: open Settings, System, Sound, and pick the speaker under Output.",
  capture: "To do it yourself: open Settings, System, Sound, and pick the microphone under Input.",
};

type Test = { state: "idle" } | { state: "busy" } | { state: "listening"; level: number; peak: number }
  /** The chime played, and only the person knows whether it was heard. */
  | { state: "ask" }
  | { state: "done"; text: string; ok: boolean };

/** How long the microphone meter listens before it says what it heard. */
const LISTEN_MS = 6000;

/** What it's used for now, in a line. */
export const soundUse = (flow: SoundFlow, e: Endpoint) => {
  const does = flow === "render" ? "play through it" : "listen to it";
  return e.isDefault ? (e.isCalls ? `Apps and calls ${does}` : `Apps ${does}, but calls don't`) : e.isCalls ? `Calls ${does}, other apps don't` : "Connected, not in use";
};

export function SoundBody({ flow, e, sound, older, start, onOpen, onDriver }: {
  flow: SoundFlow; e: Endpoint; sound: Sound;
  /** Its driver has an older version on this PC to go back to. */
  older: boolean; start?: string | null;
  /** Opens another speaker or microphone in this one's place, and its driver. */
  onOpen: (e: Endpoint) => void; onDriver: () => void;
}) {
  const can = useCan();
  const { client } = useActions();
  const pcId = useAppSelector((s) => s.pc.id, Object.is);
  const [test, setTest] = useState<Test>({ state: "idle" });
  // `stop`: the person pressed Stop. `gone`: the sheet closed, so nothing more is shown.
  const stop = useRef(false), gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; stop.current = true; }; }, []);

  const play = async () => {
    if (!client.soundTest) return;
    setTest({ state: "busy" });
    const r = await client.soundTest(pcId, "render", e.id).catch(() => null);
    if (gone.current) return;
    setTest(r?.kind === "played" ? { state: "ask" } : { state: "done", text: r?.kind === "failed" ? r.message : "Rig couldn't play the test sound just now.", ok: false });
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
        if (!gone.current) setTest({ state: "done", text: r?.kind === "failed" ? r.message : "Rig couldn't listen to it just now.", ok: false });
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
    setTest(peak >= HEARD_LEVEL ? { state: "done", text: "Rig heard you, so it works.", ok: true } : { state: "done", text: "Rig didn't hear anything.", ok: false });
  };

  // The question goes once it's answered, so the keyboard goes back to the test.
  const again = useRef<HTMLButtonElement>(null);
  const answer = (text: string, ok: boolean) => { setTest({ state: "done", text, ok }); again.current?.focus(); };
  const listening = test.state === "listening", quiet = test.state === "done" && !test.ok;
  const others = (flow === "render" ? sound.outputs : sound.inputs).filter((x) => x.id !== e.id);
  const { thing } = SOUND_WORDS[flow];
  const acts: Act[] = !can ? [] : [
    ...(!e.isDefault ? [{
      key: "default", name: "Make it the default", says: flow === "render" ? "Apps and calls play through it." : "Apps and calls listen to it.", button: "Make default…",
      step: { kind: "native", op: { name: "audioDefault", flow, endpoint: e.id } } as HelperStep, title: SOUND_WORDS[flow].done(e.name), why: `You chose ${e.name} on the Devices tab.`, own: OWN[flow],
    }] : []),
    ...deviceActs(["restart", "reinstall"], endpointDevice(e.id), e.name, `You chose this from ${e.name} on the Devices tab.`),
  ];
  return (
    <div className="dv-sheet">
      {can ? (
        <section className="snd-test" aria-label="Test">
          <div className="snd-row">
            {flow === "render"
              ? <button ref={again} type="button" className="btn primary sm" disabled={test.state === "busy"} onClick={() => void play()}>{test.state === "busy" ? "Playing…" : test.state === "idle" ? "Play a test sound" : "Play it again"}</button>
              : <button type="button" className="btn primary sm" aria-pressed={listening} onClick={() => void listen()}>{listening ? "Stop" : test.state === "idle" ? "Test it" : "Test it again"}</button>}
            {test.state === "ask" && (
              <span className="snd-ask" role="group" aria-label="Did you hear it?">
                <span role="status">Did you hear it?</span>
                <button type="button" className="btn sm" onClick={() => answer("Good, it works.", true)}>Yes</button>
                <button type="button" className="btn sm" onClick={() => answer("The chime played, so it's likely the volume, the cable or the speaker itself.", false)}>No</button>
              </span>
            )}
            {listening && (
              <>
                <span className="snd-meter" role="meter" aria-label={`How loud ${e.name} hears you`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={test.level}>
                  {Array.from({ length: 20 }, (_, i) => <i key={i} className={i < Math.round(test.level / 5) ? "on" : i < Math.round(test.peak / 5) ? "peak" : undefined} />)}
                </span>
                <span className="muted" aria-live="polite">Say something…</span>
              </>
            )}
            {test.state === "done" && <span role="status" className="snd-said">{test.text}</span>}
          </div>
          {quiet && (
            <>
              <h3>What to try</h3>
              <Steps label="What to try" steps={flow === "render" ? [
                "Check it's plugged in or connected, switched on, and turned up at its own dial or buttons.",
                "Right-click the speaker by the clock and choose Open volume mixer. See that nothing there is muted or at zero. Rig can't read the volume itself.",
                ...(others.length ? [`Try another ${thing}, to tell whether it's this one:`] : []),
              ] : [
                "Check it isn't muted. Many headsets have a switch or a button for it.",
                "Open Settings, Privacy & security, Microphone, and see that desktop apps may use it.",
                ...(others.length ? [`Try another ${thing}, to tell whether it's this one:`] : []),
              ]} />
              {others.length > 0 && <Lines label={`Other ${thing}s`} lines={others.map((x) => ({ key: x.id, name: tidyName(x.name), onOpen: () => onOpen(x) }))} />}
              <p className="muted">Still nothing? Restart it, then reinstall it{older ? ", or go back to its older driver" : ""}.</p>
            </>
          )}
        </section>
      ) : <p className="muted">Testing it and changing it work from the Rig app on the PC itself.</p>}
      <Acts label={`What you can do with ${e.name}`} acts={acts} start={start} />
      {can && older && <Lines label="Its driver" lines={[{ key: "driver", name: "Its driver", state: "An older version is on this PC", onOpen: onDriver }]} />}
    </div>
  );
}
