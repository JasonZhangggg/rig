// A sound device's page: what it plays at now, then every sound device of the PC in one table, and the rest of its facts.
import { factOf, isTable, type UnitFacts } from "@rig/core";
import { Amount, Doors, Figures, MiniTable, PartSheet, RowPick, SheetCard, Stack, useSheet, type SheetProps } from "../../components/sheet";
import { replaceHash } from "../../nav";
import { useApp } from "../../state";
import type { DeviceHead, Says } from "../devices/DevicePage";
import { useDeviceUnits } from "../devices/deviceKinds";

export function soundHead(says: Says): DeviceHead {
  const rate = says("audio.rate"), used = says("audio.used");
  // Bluetooth's hands-free link: the sound of a phone call, for as long as an app listens to the headset's microphone.
  const call = !!rate && parseFloat(rate) <= 16;
  return { verdict: call ? "Phone call quality while its microphone is on" : used === "Everything" ? "Used for everything" : used ?? null };
}

function Now({ input }: { input: boolean }) {
  const { rows } = useSheet(), text = (id: string) => rows.get(id)?.text, rate = text("audio.rate"), formats = rows.get("audio.formats")?.value;
  const most = isTable(formats) ? Math.max(...formats.rows.map((r) => parseFloat(String(r[0])) || 0)) : 0;
  return (
    <Figures label="Sound now" figures={[
      !!rate && { name: input ? "Records at" : "Plays at", value: <Amount text={rate} />, of: most > 0 && `of ${most} kHz at most`, fact: "audio.rate" },
      !!text("audio.bits") && { name: "Depth", value: text("audio.bits"), fact: "audio.bits" },
      !!text("audio.channels") && { name: input ? "Channels" : "Speakers", value: text("audio.channels"), fact: "audio.channels" },
      !!text("audio.used") && { name: "Windows uses it for", value: text("audio.used"), fact: "audio.used" },
    ]} />
  );
}

/** Every device sound goes to or comes from. Pressing one turns the page to it. */
function Devices({ at }: { at: string }) {
  const { set } = useApp(), all = useDeviceUnits("sound"), text = (u: UnitFacts, id: "rate" | "bits" | "channels" | "used") => { const v = factOf(u, `audio.${id}`); return typeof v === "string" ? v : undefined; };
  if (all.length < 2) return null;
  return (
    <SheetCard title="Sound devices" of={[]} always>
      <MiniTable label="Sound devices" stack cols={[{ name: "Device", width: "33%" }, { name: "Way", left: true, width: "8%" }, { name: "Format", left: true }, { name: "Speakers", left: true }, { name: "Used for", left: true, width: "19%" }, { name: "Plugged in", left: true }]}
        rows={all.map(({ unit: u, to }) => { const plugged = factOf(u, "audio.plugged"); return { key: u.id, on: u.id === at, cells: [
          { text: <RowPick on={u.id === at} onClick={() => { replaceHash(to); set({ sub: to.replace("devices/", "") }); }}>{u.name}</RowPick> },
          u.kind === "input" ? "In" : "Out", [text(u, "rate"), text(u, "bits")].filter(Boolean).join(", ") || null, text(u, "channels") ?? null, text(u, "used") ?? null, typeof plugged === "boolean" ? (plugged ? "Yes" : "No") : null,
        ] }; })} />
    </SheetCard>
  );
}

const SAID = ["audio.rate", "audio.bits", "audio.channels", "audio.used"];

export function SoundSheet(props: SheetProps) {
  const { unit } = props, input = unit.kind === "input";
  return (
    <PartSheet {...props} readings={[]}>
      <div className="lp">
        <Now input={input} />
        <Devices at={unit.id} />
        <div className="drv-facts">
          <Stack><SheetCard title="In Windows" of={["format"]} drawn={SAID} /><SheetCard title="Jack" of={["jack"]} /></Stack>
          <Stack><SheetCard title="Device" of={["device"]} drawn={SAID} /></Stack>
          <Stack><SheetCard title="Driver" of={["driver"]} /></Stack>
        </div>
        <Doors />
      </div>
    </PartSheet>
  );
}
