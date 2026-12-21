// The connection check as a chain of links, and the fixes for the ones that fail: each fix is one of Rig's own cards
// (the netFix native op or the reset recipe) or steps, with an honest tier.

import { describe, expect, it } from "vitest";
import { canonicalNative, checkStep, dnsState, addressState, nativeRows, networkChain, networkFixes, networkTools, stepHash, stepsTitle, type NetworkReading, type Step } from "../src";

const base = (over: Partial<NetworkReading> = {}, adapter: Partial<NonNullable<NetworkReading["adapter"]>> = {}): NetworkReading => ({
  at: Date.parse("2026-12-20T12:00:00Z"),
  adapter: { kind: "wifi", name: "Wi-Fi", description: "Intel(R) Wi-Fi 6 AX201 160MHz", linkMbps: 866, address: "ok", dhcp: true, dnsServers: ["192.168.1.1"], dnsByHand: false, ...adapter },
  wifi: { signal: 82, band: "5 GHz", channel: 44, radio: "802.11ax" },
  gateway: { target: "192.168.1.1", sent: 5, received: 5, avgMs: 3 },
  internet: { target: "1.1.1.1", sent: 5, received: 5, avgMs: 14 },
  dns: { name: "www.microsoft.com", ms: 22 },
  vpn: null,
  ...over,
});
const tones = (r: NetworkReading) => Object.fromEntries(networkChain(r).map((n) => [n.id, n.tone]));
const fix = (op: Record<string, unknown>) => ({ kind: "native", op: { name: "netFix", ...op } }) as Step;

describe("the chain", () => {
  it("goes adapter, Wi-Fi, router, DNS, internet, link speed, each green with its value on a good connection", () => {
    const chain = networkChain(base());
    expect(chain.map((n) => n.id)).toEqual(["adapter", "link", "router", "dns", "internet", "speed"]);
    expect(chain.map((n) => [n.label, n.value, n.tone])).toEqual([
      ["Adapter", "Wi-Fi", "ok"], ["Wi-Fi", "82%", "ok"], ["Router", "3 ms", "ok"], ["DNS", "22 ms", "ok"], ["Internet", "14 ms", "ok"], ["Link speed", "866 Mbps", "ok"],
    ]);
    expect(chain[0].sub).toBe("Intel Wi-Fi 6 AX201");
    expect(chain[1].sub).toBe("5 GHz, Wi-Fi 6");
    expect(chain[3].sub).toBe("Your router");
    expect(networkFixes(base())).toEqual([]);
  });

  it("turns amber and red by what it measured", () => {
    expect(tones(base({ wifi: { signal: 50 } }))).toMatchObject({ link: "warn" });
    expect(tones(base({ wifi: { signal: 30 } }))).toMatchObject({ link: "bad" });
    expect(tones(base({ gateway: { target: "r", sent: 5, received: 3, avgMs: 4 } }))).toMatchObject({ router: "bad" });
    expect(tones(base({ gateway: { target: "r", sent: 5, received: 5, avgMs: 90 } }))).toMatchObject({ router: "warn" });
    expect(tones(base({ dns: { name: "www.microsoft.com", ms: 450 } }))).toMatchObject({ dns: "warn" });
    expect(tones(base({ dns: { name: "www.microsoft.com", ms: null } }))).toMatchObject({ dns: "bad" });
    expect(tones(base({}, { kind: "ethernet", name: "Ethernet", linkMbps: 100 }))).toMatchObject({ link: "ok", speed: "warn" });
  });

  it("reads a router that doesn't answer pings as grey, not a fault, while the internet works", () => {
    const r = base({ gateway: { target: "192.168.1.1", sent: 5, received: 0, avgMs: null } });
    expect(networkChain(r).find((n) => n.id === "router")).toMatchObject({ tone: "quiet", sub: "Doesn't answer pings" });
    expect(networkFixes(r)).toEqual([]);
  });

  it("checks nothing past a PC that isn't connected", () => {
    const r = base({ adapter: null, wifi: undefined, gateway: null });
    expect(tones(r)).toEqual({ adapter: "bad", link: "skip", router: "skip", dns: "skip", internet: "skip", speed: "skip" });
    expect(networkFixes(r).map((f) => f.id)).toEqual(["connect"]);
  });

  it("offers a new address first when the router gave none", () => {
    const r = base({ gateway: { target: "192.168.1.1", sent: 5, received: 0, avgMs: null }, internet: { target: "1.1.1.1", sent: 5, received: 0, avgMs: null }, dns: { name: "www.microsoft.com", ms: null } }, { address: "self" });
    expect(networkChain(r)[0]).toMatchObject({ tone: "bad", sub: "No address from the router" });
    const fixes = networkFixes(r);
    expect(fixes.map((f) => f.id)).toEqual(["renew", "restartAdapter", "router", "flushDns"]);
    expect(fixes[0]).toMatchObject({ kind: "op", op: { name: "netFix", action: "renew", adapter: "Wi-Fi" } });
  });

  it("offers clearing lookups and a public DNS when DNS fails, and back to the router's when a public one is set", () => {
    const failing = base({ dns: { name: "www.microsoft.com", ms: null } });
    expect(networkFixes(failing).map((f) => f.id)).toEqual(["flushDns", "dns-cloudflare"]);
    const onCloudflare = base({ dns: { name: "www.microsoft.com", ms: null } }, { dnsServers: ["1.1.1.1", "1.0.0.1"], dnsByHand: true });
    expect(networkChain(onCloudflare).find((n) => n.id === "dns")?.sub).toMatch(/look up microsoft.com/);
    expect(networkFixes(onCloudflare).map((f) => f.id)).toEqual(["flushDns", "dnsAuto", "dns-google"]);
  });

  it("offers the router's restart and, past it, the full network reset", () => {
    const r = base({ internet: { target: "1.1.1.1", sent: 5, received: 2, avgMs: 40 } });
    expect(networkFixes(r).map((f) => [f.id, f.kind])).toEqual([["router", "steps"], ["resetNetwork", "recipe"]]);
  });

  it("lists every tool under More fixes, with the reset last", () => {
    expect(networkTools(base()).map((f) => f.id)).toEqual(["flushDns", "renew", "dns-cloudflare", "restartAdapter", "resetNetwork"]);
  });
});

describe("the netFix op", () => {
  it("keeps only the action, the connection's name and a resolver from Rig's list", () => {
    expect(canonicalNative({ name: "netFix", action: "flushDns", adapter: "Wi-Fi", script: "x" })).toEqual({ name: "netFix", action: "flushDns" });
    expect(canonicalNative({ name: "netFix", action: "dns", adapter: " Ethernet 2 ", dns: "google", servers: ["6.6.6.6"] })).toEqual({ name: "netFix", action: "dns", adapter: "Ethernet 2", dns: "google" });
    expect(canonicalNative({ name: "netFix", action: "renew", adapter: "WLAN" })).toEqual({ name: "netFix", action: "renew", adapter: "WLAN" });
    expect(canonicalNative({ name: "netFix", action: "release", adapter: "Wi-Fi" })).toMatch(/^action must be/);
    for (const adapter of ["", "Wi-Fi'; Remove-Item", "a\"b", "x".repeat(65), null]) expect(canonicalNative({ name: "netFix", action: "renew", adapter })).toMatch(/^adapter must be/);
    expect(canonicalNative({ name: "netFix", action: "dns", adapter: "Wi-Fi", dns: "6.6.6.6" })).toBe("dns must be cloudflare, google, quad9 or auto.");
  });

  it("is honest about risk: clearing lookups keeps nothing changed, the rest are amber, and all ask Windows' permission", () => {
    expect(checkStep(fix({ action: "flushDns" }))).toMatchObject({ status: "allowed", tier: 1, admin: true });
    for (const action of ["renew", "restartAdapter"]) {
      const v = checkStep(fix({ action, adapter: "Wi-Fi" }));
      expect(v).toMatchObject({ status: "allowed", tier: 2, admin: true });
      expect(v.status === "allowed" && v.reasons.join(" ")).toMatch(/^Nothing to undo/);
    }
    const dns = checkStep(fix({ action: "dns", adapter: "Wi-Fi", dns: "cloudflare" }));
    expect(dns).toMatchObject({ status: "allowed", tier: 2 });
    expect(dns.status === "allowed" && dns.reasons.join(" ")).toMatch(/puts exactly those back on undo/);
  });

  it("shows the value now beside the value after, and titles the changes log", () => {
    expect(nativeRows({ name: "netFix", action: "dns", adapter: "Wi-Fi", dns: "cloudflare" }, "Wi-Fi: DNS 192.168.1.1 (from the router)"))
      .toEqual([["DNS servers", "192.168.1.1 (your router)", "1.1.1.1, 1.0.0.1 (Cloudflare)"]]);
    expect(nativeRows({ name: "netFix", action: "dns", adapter: "Wi-Fi", dns: "auto" }, "Wi-Fi: DNS 8.8.8.8, 8.8.4.4 (set by hand)", "Wi-Fi: DNS 192.168.1.1 (from the router)"))
      .toEqual([["DNS servers", "8.8.8.8, 8.8.4.4 (Google)", "192.168.1.1 (your router)"]]);
    expect(nativeRows({ name: "netFix", action: "renew", adapter: "Wi-Fi" }, "Wi-Fi: self-assigned address 169.254.3.9", "Wi-Fi: address 192.168.1.23"))
      .toEqual([["Address", "None from the router (169.254.3.9)", "192.168.1.23"]]);
    expect(stepsTitle([fix({ action: "dns", adapter: "Wi-Fi", dns: "cloudflare" })])).toBe("Switched Wi-Fi to Cloudflare DNS");
    expect(stepsTitle([fix({ action: "flushDns" })])).toBe("Cleared saved website lookups");
    expect(addressState("Ethernet: no address")).toEqual({ state: "none" });
    expect(dnsState("Wi-Fi: DNS none (from the router)")).toEqual({ servers: [], byHand: false });
  });

  it("approves exactly the connection and the servers the card showed", async () => {
    expect(await stepHash(fix({ action: "dns", adapter: "Wi-Fi", dns: "cloudflare" }))).not.toBe(await stepHash(fix({ action: "dns", adapter: "Wi-Fi", dns: "google" })));
    expect(await stepHash(fix({ action: "renew", adapter: "Wi-Fi" }))).not.toBe(await stepHash(fix({ action: "renew", adapter: "Ethernet" })));
  });
});
