// The connection check as a chain: each link from this PC to the internet, in the order traffic takes it, turned green,
// amber or red by what the check measured, and the fixes for the first links that fail. Pure: the same reading always
// draws the same chain. The reading comes from the helper's own check (helper/RigHelper/Network.cs, network.ts).

import type { NativeOp } from "./change";
import { DNS_SLOW_MS, FAIR_SIGNAL, INTERNET_SLOW_MS, linkSpeed, LOSS_BAD, lossPct, ROUTER_SLOW_MS, WEAK_SIGNAL, wifiGeneration, type NetworkReading } from "./network";
import { RESOLVERS, type Resolver } from "./netFix";

export type ChainId = "adapter" | "link" | "router" | "dns" | "internet" | "speed";
/** ok green, warn amber, bad red, quiet grey (it doesn't say, which isn't a fault), skip: not checked because a link before it failed. */
export type ChainTone = "ok" | "warn" | "bad" | "quiet" | "skip";

export interface ChainNode {
  id: ChainId;
  /** "Adapter", "Wi-Fi", "Router", "DNS", "Internet", "Link speed". */
  label: string;
  /** The measured value: "72%", "4 ms", "Failed". */
  value: string;
  /** A few words under it: "5 GHz, Wi-Fi 6", "None lost". */
  sub: string;
  tone: ChainTone;
}

/** A Wi-Fi link slower than this many megabits a second is the bottleneck for most internet plans. */
export const WIFI_SLOW_MBPS = 100;

const figure = (n: number) => (n < 0.5 ? "<1 ms" : `${Math.round(n)} ms`);
const lostWords = (sent: number, received: number) => (received === 0 ? "No answer" : sent === received ? "None lost" : `${sent - received} of ${sent} lost`);

/** Who the DNS servers belong to, in a word or two. */
export function dnsOwner(servers?: string[], byHand?: boolean): string | null {
  if (!servers?.length) return null;
  const known = Object.values(RESOLVERS).find((r) => r.servers.includes(servers[0]));
  return known ? known.name : byHand ? "Set by hand" : "Your router";
}

/** The public resolver a connection uses now, by Rig's key, or null. */
export function resolverNow(servers?: string[]): Exclude<Resolver, "auto"> | null {
  const hit = Object.entries(RESOLVERS).find(([, r]) => servers?.length && r.servers.includes(servers[0]));
  return hit ? (hit[0] as Exclude<Resolver, "auto">) : null;
}

/** The six links, adapter first. A link after one that can't carry traffic isn't checked. */
export function networkChain(r: NetworkReading): ChainNode[] {
  const a = r.adapter;
  const skip = (id: ChainId, label: string): ChainNode => ({ id, label, value: "—", sub: "Not checked", tone: "skip" });
  if (!a) {
    return [
      { id: "adapter", label: "Adapter", value: "Not connected", sub: "No Wi-Fi or cable", tone: "bad" },
      skip("link", "Wi-Fi or cable"), skip("router", "Router"), skip("dns", "DNS"), skip("internet", "Internet"), skip("speed", "Link speed"),
    ];
  }
  const wifi = a.kind === "wifi";
  const noAddress = a.address === "self" || a.address === "none";
  const out: ChainNode[] = [];
  out.push({
    id: "adapter", label: "Adapter", value: a.name,
    sub: noAddress ? "No address from the router" : shortName(a.description) ?? (wifi ? "Wi-Fi" : a.kind === "ethernet" ? "Cable" : "Connected"),
    tone: noAddress ? "bad" : "ok",
  });
  if (wifi) {
    const s = r.wifi?.signal;
    out.push(s == null
      ? { id: "link", label: "Wi-Fi", value: "Connected", sub: "Signal not reported", tone: "quiet" }
      : { id: "link", label: "Wi-Fi", value: `${s}%`, sub: [r.wifi?.band, wifiGeneration(r.wifi?.radio, r.wifi?.band)].filter(Boolean).join(", ") || "Signal", tone: s < WEAK_SIGNAL ? "bad" : s < FAIR_SIGNAL ? "warn" : "ok" });
  } else {
    out.push({ id: "link", label: a.kind === "ethernet" ? "Cable" : "Link", value: a.kind === "ethernet" ? "Plugged in" : "Connected", sub: a.kind === "ethernet" ? "Network cable" : "Other connection", tone: "ok" });
  }

  const g = r.gateway, i = r.internet;
  const dnsWorks = r.dns.ms != null;
  const internetSeen = i.sent > 0 && i.received > 0;
  if (!g) {
    out.push({ id: "router", label: "Router", value: "None", sub: "Windows has no way out", tone: "bad" });
  } else if (g.received === 0) {
    const fine = internetSeen || dnsWorks;
    out.push({ id: "router", label: "Router", value: "—", sub: fine ? "Doesn't answer pings" : "No answer", tone: fine ? "quiet" : "bad" });
  } else {
    const lossy = lossPct(g) >= LOSS_BAD;
    const slow = g.avgMs != null && g.avgMs > (wifi ? ROUTER_SLOW_MS.wifi : ROUTER_SLOW_MS.wired);
    out.push({ id: "router", label: "Router", value: g.avgMs != null ? figure(g.avgMs) : "—", sub: lostWords(g.sent, g.received), tone: lossy ? "bad" : slow ? "warn" : "ok" });
  }

  const owner = dnsOwner(a.dnsServers, a.dnsByHand);
  out.push(!dnsWorks
    ? { id: "dns", label: "DNS", value: "Failed", sub: `Couldn't look up ${r.dns.name.replace(/^www\./, "")}`, tone: "bad" }
    : { id: "dns", label: "DNS", value: figure(r.dns.ms!), sub: owner ?? "Website names", tone: r.dns.ms! > DNS_SLOW_MS ? "warn" : "ok" });

  if (i.received === 0) {
    out.push({ id: "internet", label: "Internet", value: "—", sub: dnsWorks ? "Pings blocked" : "No answer", tone: dnsWorks ? "quiet" : "bad" });
  } else {
    const lossy = lossPct(i) >= LOSS_BAD;
    const slow = i.avgMs != null && i.avgMs > INTERNET_SLOW_MS;
    out.push({ id: "internet", label: "Internet", value: i.avgMs != null ? figure(i.avgMs) : "—", sub: lostWords(i.sent, i.received), tone: lossy ? "bad" : slow ? "warn" : "ok" });
  }

  if (a.linkMbps == null) {
    out.push({ id: "speed", label: "Link speed", value: "—", sub: "Not reported", tone: "quiet" });
  } else {
    const slow = a.kind === "ethernet" ? a.linkMbps < 1000 : wifi ? a.linkMbps < WIFI_SLOW_MBPS : false;
    out.push({ id: "speed", label: "Link speed", value: linkSpeed(a.linkMbps), sub: wifi ? "Wi-Fi link" : a.kind === "ethernet" ? "Cable link" : "Adapter link", tone: slow ? "warn" : "ok" });
  }
  return out;
}

/** "Intel(R) Wi-Fi 6 AX201 160MHz" as "Intel Wi-Fi 6 AX201": the maker's marks and trailing widths left out. */
function shortName(d?: string): string | undefined {
  if (!d) return undefined;
  const s = d.replace(/\((R|TM)\)/gi, "").replace(/\s+\d+\s?MHz$/i, "").replace(/\s+(Family Controller|Controller|Network Connection|Network Adapter|Adapter)$/i, "").replace(/ Ethernet (Controller|Connection|Network Adapter) (?=\S)/i, " ").replace(/\s+/g, " ").trim();
  return s.length > 28 ? `${s.slice(0, 27).trimEnd()}…` : s;
}

// ----- Fixes -----

/** A fix for a failing link: one of Rig's own cards (a native op or the reset recipe), or steps the person does. */
export type NetFixOffer =
  | { id: string; node: ChainId; title: string; why: string; kind: "op"; op: NativeOp }
  | { id: string; node: ChainId; title: string; why: string; kind: "recipe"; recipe: "resetNetwork" }
  | { id: string; node: ChainId; title: string; why: string; kind: "steps"; steps: string[] };

export const ROUTER_STEPS = [
  "Unplug your router from power, and your modem too if it's a separate box.",
  "Wait 30 seconds. Plug the modem in first and wait until its lights settle.",
  "Plug the router in and give it two minutes to start.",
  "Check again here. If every device in the house has trouble, call your internet provider.",
];

/**
 * The fixes for the links that fail, most likely first, at most four. A link that only reads quiet (a router that
 * doesn't answer pings) gets none. `word` is PC or laptop.
 */
export function networkFixes(r: NetworkReading, chain = networkChain(r), word = "PC"): NetFixOffer[] {
  const tone = (id: ChainId) => chain.find((n) => n.id === id)?.tone;
  const a = r.adapter;
  const out: NetFixOffer[] = [];
  const add = (f: NetFixOffer) => { if (!out.some((o) => o.id === f.id)) out.push(f); };
  if (!a) {
    add({ id: "connect", node: "adapter", kind: "steps", title: "Connect to a network", why: `Windows shows no Wi-Fi or cable in use on this ${word}.`, steps: [
      "Open Quick settings (the network icon by the clock) and check Airplane mode is off.",
      "Turn Wi-Fi on and pick your network, or check the cable is pushed in at both ends.",
      "Check again here once Windows says Connected.",
    ] });
    return out;
  }
  const renew: NetFixOffer = { id: "renew", node: "adapter", kind: "op", title: "Get a new address", why: "Asks your router for an address again, which fixes most \"No internet\" signs after a router restart.", op: { name: "netFix", action: "renew", adapter: a.name } };
  const restart: NetFixOffer = { id: "restartAdapter", node: "adapter", kind: "op", title: `Restart the ${a.name} adapter`, why: "Turns the adapter off and on again, like unplugging it. Often clears a stuck connection.", op: { name: "netFix", action: "restartAdapter", adapter: a.name } };
  const router: NetFixOffer = { id: "router", node: "router", kind: "steps", title: "Restart your router", why: "Routers slow down and drop connections after running for weeks. A restart clears it.", steps: ROUTER_STEPS };
  const reset: NetFixOffer = { id: "resetNetwork", node: "internet", kind: "recipe", recipe: "resetNetwork", title: "Reset network settings", why: "The big hammer, when nothing else worked: resets Windows' network settings to how they come. Needs a restart and can't be undone." };

  if (tone("adapter") === "bad") {
    if (a.dhcp !== false) add(renew);
    add(restart);
    add(router);
  }
  if (tone("link") === "bad" || tone("link") === "warn") {
    add({ id: "signal", node: "link", kind: "steps", title: "Get a stronger Wi-Fi signal", why: `The signal is ${r.wifi?.signal}%. Walls, floors and metal between the ${word} and the router weaken it most.`, steps: [
      "Move closer to the router, or move the router somewhere higher and more central.",
      "Clear what's between them: metal shelves, mirrors and fish tanks block Wi-Fi.",
      ...(r.wifi?.band === "2.4 GHz" ? ["Pick your router's 5 GHz network if it has one: it's faster close up."] : []),
      "Check again here.",
    ] });
  }
  if (tone("router") === "bad") {
    if (a.dhcp !== false) add(renew);
    add(router);
    add(restart);
  } else if (tone("router") === "warn") add(router);
  const dns = tone("dns");
  if (dns === "bad" || dns === "warn") {
    add({ id: "flushDns", node: "dns", kind: "op", title: "Clear saved lookups", why: "Clears the website addresses Windows saved. A wrong or old one stops a site loading.", op: { name: "netFix", action: "flushDns" } });
    const now = resolverNow(a.dnsServers);
    if (now) add({ id: "dnsAuto", node: "dns", kind: "op", title: "Use your router's DNS again", why: `This connection uses ${RESOLVERS[now].name}'s DNS now. Going back to the router's is a quick test.`, op: { name: "netFix", action: "dns", adapter: a.name, dns: "auto" } });
    const to = now === "cloudflare" ? "google" : "cloudflare";
    add({ id: `dns-${to}`, node: "dns", kind: "op", title: `Use ${RESOLVERS[to].name} DNS (${RESOLVERS[to].servers[0]})`, why: "A fast public DNS server, in place of the one that's failing or slow. The card shows the servers it uses now; Undo puts them back.", op: { name: "netFix", action: "dns", adapter: a.name, dns: to } });
  }
  if (tone("internet") === "bad" || tone("internet") === "warn") {
    add({ ...router, id: "router", node: "internet", title: "Restart your router and modem", why: "The trouble is past your router. A restart of both clears most of it; if it stays, it's your provider." });
    if (tone("internet") === "bad") add(reset);
  }
  if (a.kind === "ethernet" && tone("speed") === "warn") {
    add({ id: "cable", node: "speed", kind: "steps", title: "Try another cable or port", why: `The cable connects at ${linkSpeed(a.linkMbps!)}. Most cables and ports connect at 1 Gbps.`, steps: [
      "Push the cable in firmly at both ends until it clicks.",
      "Try another port on the router.",
      "Try another cable: one marked Cat 5e, Cat 6 or newer.",
      "Check again here.",
    ] });
  }
  return out.slice(0, 4);
}

/** The fixes Rig offers on any connection, for More fixes: the ones above, whatever the check found. */
export function networkTools(r: NetworkReading): NetFixOffer[] {
  const a = r.adapter;
  if (!a) return [];
  const now = resolverNow(a.dnsServers);
  return [
    { id: "flushDns", node: "dns", kind: "op", title: "Clear saved lookups", why: "Clears the website addresses Windows saved.", op: { name: "netFix", action: "flushDns" } },
    ...(a.dhcp !== false ? [{ id: "renew", node: "adapter" as const, kind: "op" as const, title: "Get a new address", why: "Asks your router for an address again.", op: { name: "netFix" as const, action: "renew" as const, adapter: a.name } }] : []),
    now
      ? { id: "dnsAuto", node: "dns", kind: "op", title: "Use your router's DNS again", why: `It uses ${RESOLVERS[now].name}'s now.`, op: { name: "netFix", action: "dns", adapter: a.name, dns: "auto" } }
      : { id: "dns-cloudflare", node: "dns", kind: "op", title: "Use Cloudflare DNS (1.1.1.1)", why: "A fast public DNS server. Undo puts the ones it uses now back.", op: { name: "netFix", action: "dns", adapter: a.name, dns: "cloudflare" } },
    { id: "restartAdapter", node: "adapter", kind: "op", title: `Restart the ${a.name} adapter`, why: "Off and on again, like unplugging it.", op: { name: "netFix", action: "restartAdapter", adapter: a.name } },
    { id: "resetNetwork", node: "internet", kind: "recipe", recipe: "resetNetwork", title: "Reset network settings", why: "The big hammer: needs a restart and can't be undone." },
  ] satisfies NetFixOffer[];
}
