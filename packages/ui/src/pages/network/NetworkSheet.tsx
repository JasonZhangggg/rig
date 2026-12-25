// A network adapter's page: the link now, the ping once it's asked for, and every fact of the adapter.
import { useMemo } from "react";
import { FAIR_SIGNAL, WEAK_SIGNAL, factOf, networkChain, type ChainNode, type NetworkReading, type PingResult, type UnitFacts } from "@rig/core";
import { Amount, Doors, Figures, MiniTable, PartSheet, SheetCard, Stack, useSheet, type SheetProps } from "../../components/sheet";
import { dateText } from "../../dateText";
import { useApp } from "../../state";
import type { DeviceHead, Says } from "../devices/DevicePage";
import { Piece, PlainRows } from "../plainRows";
import { useCheck, type Check } from "./useCheck";

/** "2.5 Gb/s" in megabits. */
const megabits = (t?: string) => { const m = /^([\d.]+) ([GM])b\/s/.exec(t ?? ""); return m ? parseFloat(m[1]) * (m[2] === "G" ? 1000 : 1) : 0; };

export function networkHead(says: Says, unit: UnitFacts): DeviceHead {
  const speed = says("network.speed"), most = says("network.speedMax"), signal = parseFloat(says("network.signal") ?? ""), duplex = says("network.duplex") ?? "";
  if (says("network.state") === "No") return { verdict: "Not connected" };
  if (!speed) return { verdict: null };
  if (unit.kind === "wifi") {
    const weak = signal < WEAK_SIGNAL;
    return {
      verdict: signal > 0 ? `${weak ? "Weak" : signal < FAIR_SIGNAL ? "Fair" : "Strong"} signal, ${signal}%` : null, look: weak, ...(weak ? { next: "Move closer to the router" } : {}),
    };
  }
  const now = megabits(speed), can = megabits(most), half = /half/i.test(duplex);
  // Under a gigabit where more is possible is nearly always the cable or the port. A gigabit of 2.5 is most people's router.
  const held = now < 1000 && can >= 1000;
  return {
    verdict: half ? "Half duplex, one way at a time" : held ? `${speed}, it can do ${most}` : can > now ? `${speed}. A faster router gets ${most}` : can ? "At its fastest" : null,
    look: half || held, ...(half || held ? { next: "Try another cable or port" } : {}),
  };
}

const bad = (n?: ChainNode) => n?.tone === "bad" || n?.tone === "warn";
/** The pings that never came back, of those sent. A place that never answers any doesn't answer pings, which isn't a loss. */
const lostOf = (...all: (PingResult | null)[]) => all.reduce((n, p) => (p?.received ? { gone: n.gone + p.sent - p.received, of: n.of + p.sent } : n), { gone: 0, of: 0 });

/** The link now, then the way past it once the check has asked. */
function Now({ unit, chain, check }: { unit: UnitFacts; chain?: ChainNode[]; check: Check }) {
  const { set } = useApp(), { rows } = useSheet(), says: Says = (id) => rows.get(id)?.text, wifi = unit.kind === "wifi";
  const speed = says("network.speed"), most = says("network.speedMax"), signal = says("network.signal"), band = says("network.band"), channel = says("network.channel"), down = says("network.received"), up = says("network.sent");
  const { look } = networkHead(says, unit), net = chain?.find((n) => n.id === "internet"), lost = check.reading && lostOf(check.reading.gateway, check.reading.internet);
  return (
    <div className="net-now">
      <Figures label="Connection now" figures={[
        !!speed && { name: wifi ? "Wi-Fi link" : "Link", value: <Amount text={speed} />, of: most && `of ${most} at most`, look: look && !wifi, fact: `network.speed${most ? " network.speedMax" : ""}` },
        wifi && !!signal && { name: "Signal", value: signal, of: says("network.strength"), look, fact: "network.signal network.strength" },
        wifi && !!band && { name: "Band", value: <Amount text={band} />, of: channel && `channel ${channel}`, fact: `network.band${channel ? " network.channel" : ""}` },
        !!net && net.value !== "—" && { name: "Ping", value: <Amount text={net.value} />, of: "to the internet", look: bad(net) },
        !!lost?.of && { name: "Lost", value: lost.gone || "None", of: `of ${lost.of} pings`, look: lost.gone > 1 },
        !!down && { name: "Downloaded", value: <Amount text={down} />, fact: "network.received" },
        !!up && { name: "Uploaded", value: <Amount text={up} />, fact: "network.sent" },
      ]} />
      {check.run && <div className="net-do" role="status">
        {check.failed && <span>{check.failed}</span>}
        {chain?.some(bad) && !look && <button type="button" className="btn sm primary" onClick={() => set({ netCheck: true })}>See what to try</button>}
        <button type="button" className="btn sm" disabled={check.checking} onClick={check.run}>{check.checking ? "Checking" : check.reading ? "Check again" : "Check the ping"}</button>
      </div>}
    </div>
  );
}

const WAY: [ChainNode["id"], string][] = [["router", "Router"], ["dns", "Website names (DNS)"], ["internet", "Internet"]];
/** Each place on the way out: how fast it answered, and what the check says of it. */
function WayOut({ chain, reading: r }: { chain: ChainNode[]; reading: NetworkReading }) {
  return (
    <Piece title="The way out" end={<span>{dateText(r.at, { hour: "numeric", minute: "2-digit" })}</span>}>
      <MiniTable label="The way out" cols={[{ name: "" }, { name: "Answers in" }, { name: "" }]} rows={WAY.map(([id, name]) => { const n = chain.find((x) => x.id === id)!; return { key: id, look: bad(n), cells: [name, n.value === "—" ? null : n.value, { text: n.sub, quiet: !bad(n) }] }; })} />
      {r.vpn && <PlainRows label="VPN" rows={[{ id: "net.vpn", label: "VPN", text: r.vpn.name }]} />}
    </Piece>
  );
}

/** What the figures over the rows say already. */
const SAID = ["network.speed", "network.speedMax", "network.received", "network.sent", "network.signal", "network.strength", "network.band", "network.channel"];

export function NetworkSheet(props: SheetProps) {
  const { unit } = props, check = useCheck(unit), r = check.reading, chain = useMemo(() => r && networkChain(r), [r]);
  // With no link there's no figure for how fast it could be, so its row says that.
  const said = factOf(unit, "network.speed") === undefined ? SAID.slice(2) : SAID;
  return (
    <PartSheet {...props} readings={[]}>
      <div className="lp">
        <Now unit={unit} chain={chain} check={check} />
        <div className="drv-facts">
          <Stack>{chain && <WayOut chain={chain} reading={r!} />}<SheetCard title="Link" of={["link"]} drawn={said} />{unit.kind === "wifi" && <SheetCard title="Wi-Fi" of={["wifi"]} drawn={said} />}</Stack>
          <Stack><SheetCard title="Addresses" of={["address"]} /><SheetCard title="Driver" of={["driver"]} /></Stack>
          <Stack><SheetCard title="Adapter" of={["adapter"]} /></Stack>
        </div>
        <Doors groups={["features", "advanced"]} />
      </div>
    </PartSheet>
  );
}
