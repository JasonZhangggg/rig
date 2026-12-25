// A network adapter's page: the way out, from this PC over its link and the router to the internet, and the facts of the
// place that's picked.
import { Cols, Doors, PartSheet, Places, SheetCard, usePlace, type SheetProps } from "../../components/sheet";
import { FAIR_SIGNAL, WEAK_SIGNAL, type UnitFacts } from "@rig/core";
import type { DeviceHead, Says } from "../devices/DevicePage";
import { Outside, WayOut } from "./WayOut";
import { useCheck } from "./useCheck";

/** "2.5 Gb/s" in megabits. */
export const megabits = (t?: string) => { const m = /^([\d.]+) ([GM])b\/s/.exec(t ?? ""); return m ? parseFloat(m[1]) * (m[2] === "G" ? 1000 : 1) : 0; };

export function networkHead(says: Says, unit: UnitFacts): DeviceHead {
  const speed = says("network.speed"), most = says("network.speedMax"), signal = parseFloat(says("network.signal") ?? ""), duplex = says("network.duplex") ?? "";
  if (says("network.state") === "No") return { verdict: "Not connected", figures: [] };
  if (!speed) return { verdict: null, figures: [] };
  const radio = says("network.radio")?.replace(/ \(.*\)$/, ""), band = says("network.band"), channel = says("network.channel");
  if (unit.kind === "wifi") {
    const weak = signal < WEAK_SIGNAL;
    return {
      verdict: signal > 0 ? `${weak ? "Weak" : signal < FAIR_SIGNAL ? "Fair" : "Strong"} signal, ${signal}%` : null, look: weak, ...(weak ? { next: "Move closer to the router" } : {}),
      figures: [{ name: "Link", value: speed }, ...(signal > 0 ? [{ name: "Signal", value: `${signal}%`, look: weak }] : []), ...(radio ? [{ name: "Wi-Fi", value: radio }] : []), ...(band ? [{ name: "Band", value: band, ...(channel ? { of: `channel ${channel}` } : {}) }] : [])],
    };
  }
  const now = megabits(speed), can = megabits(most), half = /half/i.test(duplex);
  // Under a gigabit where more is possible is nearly always the cable or the port. A gigabit of 2.5 is most people's router.
  const held = now < 1000 && can >= 1000;
  return {
    verdict: half ? "Half duplex, one way at a time" : held ? `${speed}, it can do ${most}` : can > now ? `${speed}. A faster router gets ${most}` : can ? "At its fastest" : null,
    look: half || held, ...(half || held ? { next: "Try another cable or port" } : {}),
    figures: [{ name: "Link", value: speed, look: held }, ...(duplex ? [{ name: "Duplex", value: half ? "Half" : "Full", look: half }] : [])],
  };
}

/** It opens on the link. */
const PLACES = ["link", "pc", "router", "internet"];

export function NetworkSheet(props: SheetProps) {
  const { unit } = props, wifi = unit.kind === "wifi", place = usePlace("network", PLACES), check = useCheck(unit);
  return (
    <PartSheet {...props} readings={[]}>
      <div className="lp">
        <WayOut unit={unit} place={place} check={check} />
        <Places label="On the way out" place={place} places={[
          { id: "pc", title: "This PC", body: <Cols><SheetCard title="Adapter" of={["adapter"]} /><SheetCard title="Driver" of={["driver"]} /></Cols> },
          { id: "link", title: wifi ? "Wi-Fi" : "Cable", body: <Cols><SheetCard title="Link" of={["link"]} />{wifi && <SheetCard title="Wi-Fi" of={["wifi"]} />}</Cols> },
          { id: "router", title: "Router", body: <Cols><SheetCard title="Addresses" of={["address"]} /></Cols> },
          { id: "internet", title: "Internet", body: <Cols><Outside check={check} /></Cols> },
        ]} />
        <Doors groups={["features", "advanced"]} />
      </div>
    </PartSheet>
  );
}
