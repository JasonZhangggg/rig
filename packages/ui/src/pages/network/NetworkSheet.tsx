// A network adapter's facts: the link it has against the one it could have, the Wi-Fi it's on, the chip and its driver.
import { Doors, LineEnds, PartSheet, ScaleLine, SheetCard, Stack, Stacks, useFact, type SheetProps } from "../../components/sheet";
import { WEAK_SIGNAL, type UnitFacts } from "@rig/core";
import { N } from "../../components/Lede";
import type { DeviceHead, Says } from "../devices/DevicePage";

/** "2.5 Gb/s" in megabits. */
export const megabits = (t?: string) => { const m = /^([\d.]+) ([GM])b\/s/.exec(t ?? ""); return m ? parseFloat(m[1]) * (m[2] === "G" ? 1000 : 1) : 0; };

export function networkHead(says: Says, unit: UnitFacts): DeviceHead {
  const speed = says("network.speed"), most = says("network.speedMax"), signal = parseFloat(says("network.signal") ?? ""), duplex = says("network.duplex") ?? "";
  if (says("network.state") === "No") return { verdict: "Not connected", say: null };
  if (!speed) return { verdict: null, say: null };
  const radio = says("network.radio")?.replace(/ \(.*\)$/, ""), band = says("network.band"), channel = says("network.channel");
  if (unit.kind === "wifi") {
    const weak = signal < WEAK_SIGNAL;
    return {
      verdict: weak ? `The signal is weak, ${signal}%` : null, look: weak, ...(weak ? { next: "Move closer to the router, or clear what's between them." } : {}),
      say: <>Linked at <N>{speed}</N>{radio && <> over {radio}</>}{band && <> on <N>{band}</N></>}{channel && <>, channel {channel}</>}{signal > 0 && <>, with a <N tone={weak && "look"}>{`${signal}%`}</N> signal</>}.</>,
    };
  }
  const now = megabits(speed), can = megabits(most), half = /half/i.test(duplex);
  // Under a gigabit where more is possible is nearly always the cable or the port. A gigabit of 2.5 is most people's router.
  const held = now < 1000 && can >= 1000;
  return {
    verdict: half ? "Sending one way at a time (half duplex)" : held ? `Linked at ${speed}, it can do ${most}` : can > now ? `Linked at ${speed}. It can do ${most} with a router and cable that can too` : can ? "Linked at its fastest" : null,
    look: half || held, ...(half || held ? { next: "Try another cable or router port. A worn cable, an old one or a loose plug does this most often." } : {}),
    say: <>Connected at <N tone={held && "look"}>{speed}</N> over a cable{/full/i.test(duplex) ? ", both ways at once" : ""}.</>,
  };
}

/** A wired link now on the way to the fastest the adapter has. */
function LinkLine() {
  const now = useFact("network.speed").text, most = useFact("network.speedMax").text;
  if (!now || !most) return null;
  const at = megabits(now), can = megabits(most);
  return (
    <>
      <ScaleLine fill={at} max={can} look={at < 1000 && can >= 1000} text={`Linked at ${now} of ${most}`} />
      <LineEnds><span data-fact="network.speed"><b>{now}</b> now</span><span data-fact="network.speedMax"><b>{most}</b> at most</span></LineEnds>
    </>
  );
}

function SignalLine() {
  const { text, num } = useFact("network.signal");
  const strength = useFact("network.strength").text;
  if (num === undefined) return null;
  return (
    <>
      <ScaleLine fill={num} max={100} look={num < WEAK_SIGNAL} text={`Signal ${text}${strength ? `, ${strength}` : ""}`} />
      <LineEnds><span data-fact="network.signal"><b>{text}</b> signal</span>{strength && <span data-fact="network.strength">{strength}</span>}</LineEnds>
    </>
  );
}

export function NetworkSheet(props: SheetProps) {
  const wifi = props.unit.kind === "wifi", has = (id: string) => typeof props.unit.facts[id] !== "object" && props.unit.facts[id] !== undefined;
  const line = has("network.speed") && has("network.speedMax"), signal = has("network.signal");
  const adapter = <SheetCard title="Adapter" of={["adapter"]} />;
  const driver = <SheetCard title="Driver" of={["driver"]} />;
  return (
    <PartSheet {...props} readings={[]}>
      <Stacks>
        <Stack><SheetCard title="Link" of={["link"]} drawn={line ? ["network.speed", "network.speedMax"] : []}><LinkLine /></SheetCard>{wifi && driver}</Stack>
        <Stack>{wifi ? <SheetCard title="Wi-Fi" of={["wifi"]} drawn={signal ? ["network.signal", ...(has("network.strength") ? ["network.strength"] : [])] : []}><SignalLine /></SheetCard> : adapter}</Stack>
        <Stack>{wifi ? adapter : driver}</Stack>
      </Stacks>
      <Doors title="Everything its driver says" />
    </PartSheet>
  );
}
