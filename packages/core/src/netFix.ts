// Network fixes: the cards under the connection check's chain, where one of its steps fails.
//
// One native op, `netFix`, made by the helper's own code (helper/RigHelper/NetFix.cs) through Windows' network
// interfaces, never a script:
//   renew           asks the router for a new address (ipconfig /renew). Nothing to undo: the router hands one out again.
//   flushDns        clears Windows' saved website lookups (ipconfig /flushdns). Windows saves them again as you browse.
//   dns             points one connection's DNS at a public resolver, or back at the router's. The card shows the servers
//                   it uses now, and Undo puts exactly those back.
//   restartAdapter  turns one connection's adapter off and on again. The connection drops for a few seconds.
// The op carries only which, the connection's name and, for dns, a resolver from Rig's own list. The big hammer, a full
// reset of Windows' network settings, stays the `resetNetwork` recipe (shorthands/repair.ts).

import type { NativeRule } from "./change";
import type { DiffRow } from "./model";

export type NetFixAction = "renew" | "flushDns" | "dns" | "restartAdapter";
export const NET_FIX_ACTIONS: readonly NetFixAction[] = ["renew", "flushDns", "dns", "restartAdapter"];

/** Public resolvers Rig offers, and `auto`: back to the DNS servers the router hands out. */
export type Resolver = "cloudflare" | "google" | "quad9" | "auto";
export const RESOLVERS: Record<Exclude<Resolver, "auto">, { name: string; servers: [string, string] }> = {
  cloudflare: { name: "Cloudflare", servers: ["1.1.1.1", "1.0.0.1"] },
  google: { name: "Google", servers: ["8.8.8.8", "8.8.4.4"] },
  quad9: { name: "Quad9", servers: ["9.9.9.9", "149.112.112.112"] },
};
const RESOLVER_KEYS = ["cloudflare", "google", "quad9", "auto"] as const;

export interface NetFixOp {
  name: "netFix";
  action: NetFixAction;
  /** Windows' name for the connection, like "Wi-Fi" or "Ethernet 2". Every action but flushDns names one. */
  adapter?: string;
  /** For dns: which servers. */
  dns?: Resolver;
}

/** A connection's name as Windows shows it: printable, short, no quotes or brackets that could reach a query. */
const ADAPTER = /^[\p{L}\p{N} ._()#\-]{1,64}$/u;

/** The words for each action, the same on the card, in the changes log and in Ask. */
export const NET_FIX_WORDS: Record<NetFixAction, { title: (op: NetFixOp) => string; done: (op: NetFixOp) => string; does: (op: NetFixOp) => string; why: string; place: string }> = {
  renew: {
    title: (op) => `Get a new address for ${op.adapter}`,
    done: (op) => `Got a new address for ${op.adapter}`,
    does: (op) => `Asks your router for a new address for ${op.adapter}, like ipconfig /renew. The connection may pause for a second.`,
    why: "Nothing to undo: the router hands out an address again, as it does every day.",
    place: "Address",
  },
  flushDns: {
    title: () => "Clear saved website lookups",
    done: () => "Cleared saved website lookups",
    does: () => "Clears the website addresses Windows saved (its DNS cache), like ipconfig /flushdns. It looks each one up again the next time.",
    why: "Changes nothing that stays: Windows saves the lookups again as you browse.",
    place: "Saved lookups",
  },
  dns: {
    title: (op) => (op.dns === "auto" ? `Use your router's DNS on ${op.adapter}` : `Use ${resolverName(op.dns)} DNS on ${op.adapter}`),
    done: (op) => (op.dns === "auto" ? `Went back to the router's DNS on ${op.adapter}` : `Switched ${op.adapter} to ${resolverName(op.dns)} DNS`),
    does: (op) => op.dns === "auto"
      ? `Has ${op.adapter} look up websites with the DNS servers your router hands out, as Windows does when it's new.`
      : `Has ${op.adapter} look up websites with ${resolverName(op.dns)}'s public DNS servers (${resolverServers(op.dns)}) instead of the ones it uses now.`,
    why: "Rig notes the DNS servers it uses now and puts exactly those back on undo.",
    place: "DNS servers",
  },
  restartAdapter: {
    title: (op) => `Restart the ${op.adapter} adapter`,
    done: (op) => `Restarted the ${op.adapter} adapter`,
    does: (op) => `Turns the ${op.adapter} adapter off and on again, like unplugging it. The connection drops for a few seconds and comes back by itself.`,
    why: "Nothing to undo: the adapter comes back on by itself. The connection drops for a few seconds.",
    place: "Connection",
  },
};

const resolverName = (r?: Resolver) => (r && r !== "auto" ? RESOLVERS[r].name : "your router's");
const resolverServers = (r?: Resolver) => (r && r !== "auto" ? RESOLVERS[r].servers.join(", ") : "");

function canonical(raw: Record<string, unknown>): NetFixOp | string {
  if (typeof raw.action !== "string" || !(NET_FIX_ACTIONS as readonly string[]).includes(raw.action)) return "action must be renew, flushDns, dns or restartAdapter.";
  const action = raw.action as NetFixAction;
  if (action === "flushDns") return { name: "netFix", action };
  const adapter = typeof raw.adapter === "string" ? raw.adapter.trim() : "";
  if (!ADAPTER.test(adapter)) return "adapter must be the connection's name as Windows shows it, like Wi-Fi or Ethernet 2.";
  if (action !== "dns") return { name: "netFix", action, adapter };
  if (typeof raw.dns !== "string" || !(RESOLVER_KEYS as readonly string[]).includes(raw.dns)) return "dns must be cloudflare, google, quad9 or auto.";
  return { name: "netFix", action, adapter, dns: raw.dns as Resolver };
}

// ----- What the helper reads before and after (NetFix.cs Preview), one line each -----

/** "Wi-Fi: address 192.168.1.23", "Wi-Fi: self-assigned address 169.254.3.9", "Wi-Fi: no address": the address's state. */
export function addressState(line: string | undefined): { state: "ok" | "self" | "none" | "unknown"; ip?: string } {
  const m = /: (self-assigned address|address) ([0-9.]+)$/.exec(line ?? "");
  if (m) return { state: m[1] === "address" ? "ok" : "self", ip: m[2] };
  return /: no address$/.test(line ?? "") ? { state: "none" } : { state: "unknown" };
}

/** "Wi-Fi: DNS 192.168.1.1 (from the router)", "Wi-Fi: DNS 1.1.1.1, 1.0.0.1 (set by hand)": the servers, and whose. */
export function dnsState(line: string | undefined): { servers: string[]; byHand: boolean } | null {
  const m = /: DNS (.*) \((from the router|set by hand)\)$/.exec(line ?? "");
  if (!m) return /: DNS none \(/.test(line ?? "") ? { servers: [], byHand: false } : null;
  return { servers: m[1] === "none" ? [] : m[1].split(", ").filter(Boolean), byHand: m[2] === "set by hand" };
}

/** The servers in plain words, naming a resolver Rig knows: "1.1.1.1, 1.0.0.1 (Cloudflare)", "192.168.1.1 (your router)". */
export function dnsWords(d: { servers: string[]; byHand: boolean } | null): string {
  if (!d) return "As it is now";
  if (d.servers.length === 0) return "None";
  const known = Object.values(RESOLVERS).find((r) => r.servers.includes(d.servers[0]));
  return `${d.servers.join(", ")} (${known ? known.name : d.byHand ? "set by hand" : "your router"})`;
}

const addressWords = (line?: string) => {
  const a = addressState(line);
  return a.state === "ok" ? a.ip! : a.state === "self" ? `None from the router (${a.ip})` : a.state === "none" ? "None" : "As it is now";
};

function rows(op: NetFixOp, before?: string, after?: string): DiffRow[] {
  const place = NET_FIX_WORDS[op.action].place;
  switch (op.action) {
    case "renew": return [[place, addressWords(before), after === undefined ? "A new one from the router" : addressWords(after)]];
    case "flushDns": return [[place, "Kept", "Cleared"]];
    case "dns": {
      const to = op.dns === "auto" ? "From your router" : `${resolverServers(op.dns)} (${resolverName(op.dns)})`;
      return [[place, dnsWords(dnsState(before)), after === undefined ? to : dnsWords(dnsState(after))]];
    }
    case "restartAdapter": {
      const now = (line?: string) => (line === undefined ? "As it is now" : /: connected/.test(line) ? "Connected" : "Not connected");
      return [[place, now(before), after === undefined ? "Off, then on again" : now(after)]];
    }
  }
}

export const netFixRule: NativeRule<NetFixOp> = {
  canonical,
  // Clearing saved lookups keeps nothing changed; the rest drop or redirect the connection, and only dns has an undo. The helper's check gives the same.
  tier: (op) => (op.action === "flushDns" ? 1 : 2),
  admin: true,
  reasons: (op) => [NET_FIX_WORDS[op.action].why],
  title: (op) => NET_FIX_WORDS[op.action].done(op),
  rows,
};
