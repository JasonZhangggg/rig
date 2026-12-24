// A sound device's facts: what it plays or records at now, the chip behind it, its jack and its driver.
import type { UnitFacts } from "@rig/core";
import { Doors, PartSheet, SheetCard, Stack, Stacks, type SheetProps } from "../../components/sheet";
import type { DeviceHead, Says } from "../devices/DevicePage";

export function soundHead(says: Says, unit: UnitFacts): DeviceHead {
  const rate = says("audio.rate"), bits = says("audio.bits"), channels = says("audio.channels"), used = says("audio.used");
  // Bluetooth's hands-free link: the sound of a phone call, for as long as an app listens to the headset's microphone.
  const call = !!rate && parseFloat(rate) <= 16;
  return {
    verdict: call ? "Phone call quality while its microphone is on" : used === "Everything" ? "Used for everything" : used ?? null,
    figures: rate ? [{ name: unit.kind === "input" ? "Records at" : "Plays at", value: rate }, ...(bits ? [{ name: "Depth", value: bits }] : []), ...(channels ? [{ name: "Channels", value: channels }] : [])] : [],
  };
}

export function SoundSheet(props: SheetProps) {
  return (
    <PartSheet {...props} readings={[]}>
      <Stacks>
        <Stack><SheetCard title="Sound now" of={["format"]} words={props.unit.kind === "input" ? { "audio.channels": { name: "Channels" } } : undefined} /></Stack>
        <Stack><SheetCard title="Device" of={["device"]} /></Stack>
        <Stack><SheetCard title="Jack" of={["jack"]} /><SheetCard title="Driver" of={["driver"]} /></Stack>
      </Stacks>
      <Doors title="More" />
    </PartSheet>
  );
}
