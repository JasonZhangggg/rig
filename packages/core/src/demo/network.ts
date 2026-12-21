// The demo's connection check: Pebble, the laptop, sits far from its router on 2.4 GHz Wi-Fi; Atlas, the tower, is on
// a cable and fine. The milliseconds move a little between checks, as real ones do; the signal and losses don't.
//
// With `trouble: "dns"` (the website's ?demo&net=dns) Atlas's website lookups fail through the router's DNS, so the
// chain shows DNS red with its fixes. Once a netFix step switches it to a public resolver, lookups work again, and Undo
// puts the router's back. The fixes' cards are made from the reading (demoNetFixCard), so Now and After match it.

import type { DemoNativeCard } from "./cards";
import type { NetworkReading } from "../network";
import { NET_FIX_WORDS, RESOLVERS, type NetFixOp, type Resolver } from "../netFix";
import type { Inventory } from "../telemetry";

const wobble = (base: number, spread: number) => Math.round((base + (Math.random() - 0.5) * spread) * 10) / 10;

export interface DemoNetState {
  /** Something the demo PC's connection gets wrong until it's fixed. */
  trouble?: "dns";
  /** The public resolver a netFix step switched the connection to, still in place. */
  resolver?: Exclude<Resolver, "auto"> | null;
}

const ROUTER = "192.168.1.1";

export function demoNetwork(inv: Inventory, now: number, state: DemoNetState = {}): NetworkReading {
  const servers = state.resolver ? [...RESOLVERS[state.resolver].servers] : [ROUTER];
  const byHand = !!state.resolver;
  if (inv.machine.kind === "laptop") {
    return {
      at: now,
      adapter: { kind: "wifi", name: "Wi-Fi", description: "Intel(R) Wi-Fi 6E AX211 160MHz", linkMbps: 72, driverDate: "2023-08-14", driverVersion: "22.250.1.2", address: "ok", dhcp: true, dnsServers: servers, dnsByHand: byHand },
      wifi: { signal: 34, band: "2.4 GHz", channel: 6, radio: "802.11ac" },
      gateway: { target: ROUTER, sent: 5, received: 4, avgMs: wobble(46, 8) },
      internet: { target: "1.1.1.1", sent: 5, received: 4, avgMs: wobble(71, 10) },
      dns: { name: "www.microsoft.com", ms: wobble(58, 12) },
      vpn: null,
    };
  }
  const failing = state.trouble === "dns" && !state.resolver;
  return {
    at: now,
    adapter: { kind: "ethernet", name: "Ethernet", description: "Realtek Gaming 2.5GbE Family Controller", linkMbps: 2500, driverDate: "2025-06-03", driverVersion: "10.72.603.2025", address: "ok", dhcp: true, dnsServers: servers, dnsByHand: byHand },
    gateway: { target: ROUTER, sent: 5, received: 5, avgMs: wobble(1.2, 0.4) },
    internet: { target: "1.1.1.1", sent: 5, received: 5, avgMs: wobble(14, 3) },
    dns: { name: "www.microsoft.com", ms: failing ? null : wobble(state.resolver ? 12 : 21, 6) },
    vpn: null,
  };
}

const dnsLine = (name: string, servers: string[], byHand: boolean) => `${name}: DNS ${servers.join(", ") || "none"} (${byHand ? "set by hand" : "from the router"})`;

/** The card for one network fix on the demo PC, read from its connection now, as the helper's Preview would. */
export function demoNetFixCard(op: NetFixOp, r: NetworkReading): DemoNativeCard {
  const name = op.adapter ?? r.adapter?.name ?? "Ethernet";
  const servers = r.adapter?.dnsServers ?? [ROUTER];
  const byHand = !!r.adapter?.dnsByHand;
  const [read, after] = op.action === "flushDns" ? ["Windows' saved lookups", "Windows' saved lookups"]
    : op.action === "renew" ? [`${name}: address 192.168.1.42`, `${name}: address 192.168.1.42`]
    : op.action === "restartAdapter" ? [`${name}: connected`, `${name}: connected`]
    : [dnsLine(name, servers, byHand), op.dns === "auto" ? dnsLine(name, [ROUTER], false) : dnsLine(name, [...RESOLVERS[op.dns!].servers], true)];
  return { key: `netFix:${op.action}:${op.dns ?? ""}:${read}`, ask: "", asks: /(?!)/, says: "", title: NET_FIX_WORDS[op.action].title(op), op, read, values: [], after };
}
