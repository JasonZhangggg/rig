// A sound device's page: the way sound takes through it, what it is at each step, and the facts of the picked one.
import { useMemo, type ReactNode } from "react";
import type { UnitFacts } from "@rig/core";
import { Cols, Doors, PartSheet, Places, SheetCard, usePlace, type SheetProps } from "../../components/sheet";
import type { DeviceHead, Says } from "../devices/DevicePage";
import { SoundPath, type StepId } from "./SoundPath";

export function soundHead(says: Says, unit: UnitFacts): DeviceHead {
  const rate = says("audio.rate"), bits = says("audio.bits"), channels = says("audio.channels"), used = says("audio.used");
  // Bluetooth's hands-free link: the sound of a phone call, for as long as an app listens to the headset's microphone.
  const call = !!rate && parseFloat(rate) <= 16;
  return {
    verdict: call ? "Phone call quality while its microphone is on" : used === "Everything" ? "Used for everything" : used ?? null,
    figures: rate ? [{ name: unit.kind === "input" ? "Records at" : "Plays at", value: rate }, ...(bits ? [{ name: "Depth", value: bits }] : []), ...(channels ? [{ name: "Channels", value: channels }] : [])] : [],
  };
}

const TITLES: Record<StepId, string> = { apps: "Your apps", mix: "Windows", effects: "Effects and driver", chip: "Chip", jack: "Jack" };

export function SoundSheet(props: SheetProps) {
  const { unit } = props, input = unit.kind === "input", 
    // Kept while the first read runs, so the way doesn't grow a step.
    jack = typeof unit.facts["audio.jack"] === "string" || !Object.keys(unit.facts).length;
  const steps = useMemo(() => { const out: StepId[] = ["apps", "mix", "effects", "chip", ...(jack ? ["jack" as const] : [])]; return input ? out.reverse() : out; }, [input, jack]);
  // It opens on the chip: what plays, and at what.
  const place = usePlace("sound", useMemo(() => ["chip", ...steps.filter((s) => s !== "chip")], [steps]));
  const bodies: Record<StepId, ReactNode> = {
    apps: <Cols><SheetCard title="Used by" of={["audio.used", "audio.exclusive", "audio.name", "audio.kind"]} /></Cols>,
    mix: <Cols><SheetCard title="Windows" of={["audio.mix", "audio.channels", "audio.latency"]} words={input ? { "audio.channels": { name: "Channels" } } : undefined} /></Cols>,
    effects: <Cols><SheetCard title="Effects" of={["audio.effects"]} /><SheetCard title="Driver" of={["driver"]} /></Cols>,
    chip: <Cols><SheetCard title="Sound now" of={["audio.rate", "audio.bits"]} /><SheetCard title="Device" of={["audio.codec", "audio.adapter", "audio.maker", "audio.ids", "audio.controller"]} /></Cols>,
    jack: <Cols><SheetCard title="Jack" of={["jack"]} /></Cols>,
  };
  return (
    <PartSheet {...props} readings={[]}>
      <div className="lp">
        <SoundPath unit={unit} place={place} steps={steps} />
        <Places label="On the way" place={place} places={steps.map((id) => ({ id, title: TITLES[id], body: bodies[id] }))} />
        <Doors />
      </div>
    </PartSheet>
  );
}
