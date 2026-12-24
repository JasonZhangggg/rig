// The network adapter: its link, and the few driver settings that lose speed or packets when they're wrong.
import { isVm } from "../gate";
import { ORDER, type Advice } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import type { Facts } from "../facts";
import type { UnitFacts } from "../../sheet/model";

const from = sources({
  jumbo: { url: "https://edc.intel.com/content/www/us/en/design/products/ethernet/adapters-and-devices-user-guide/jumbo-frames/", what: "Jumbo frames only when every device has them", read: "2026-12-24" },
  rss: { url: "https://learn.microsoft.com/en-us/powershell/module/netadapter/enable-netadapterrss?view=windowsserver2025-ps", what: "Without RSS one processor core takes it all", read: "2026-12-24" },
  wifi: { url: "https://www.intel.com/content/www/us/en/support/articles/000058989/wireless/intel-killer-wi-fi-products.html", what: "20 MHz on 2.4 GHz, and channels 1, 6 and 11", read: "2026-12-24" },
});
const WHERE = "Device Manager, the adapter, Advanced";
/** "2.5 Gb/s" and "100 Mb/s", in Mb/s. */
const mbps = (s: string | undefined) => { const m = /^([\d.]+) ([GM])b\/s/.exec(s ?? ""); return m ? Number(m[1]) * (m[2] === "G" ? 1000 : 1) : undefined; };
/** The adapter that's connected, wired first. */
const inUse = (l: Facts, kind: "wired" | "wifi"): UnitFacts | undefined => l.units("network").find((u) => u.kind === kind && l.yes("network.state", u) && mbps(l.text("network.speed", u)));

const link: Rule = {
  id: "net.link",
  advise(l): Advice | null {
    const u = inUse(l, "wired"), now = mbps(l.text("network.speed", u)), max = mbps(l.text("network.speedMax", u));
    if (isVm(l) || !u || !now || !max) return null;
    const words = { now: l.text("network.speed", u)!, max: l.text("network.speedMax", u)! }, base = { id: "net.link", part: "network" as const, unit: u.id, title: "Cable speed" }, basis = [{ kind: "read" as const, say: `The port can do ${words.max}.` }] as const;
    if (now >= max) return { ...base, state: "right", order: ORDER.last, is: `${words.now}, the port's fastest`, basis: [...basis] };
    if (now >= 1000) return { ...base, state: "blocked", order: ORDER.last, by: "The cable or the other end", costs: `${words.now} of ${words.max}`, basis: [...basis] };
    const byHand = !/auto/i.test(l.text("network.setting", u) ?? "auto");
    return {
      ...base, state: "try", order: ORDER.big, set: [byHand ? { what: "Speed & Duplex", now: l.text("network.setting", u)!, to: "Auto Negotiation", where: WHERE } : { what: "Link", now: words.now, to: words.max }], gain: "Faster downloads", risk: "none",
      steps: byHand ? ["Set Speed & Duplex to Auto Negotiation."] : ["Try another cable, Cat 5e or better.", "Then another port on the router."],
      test: ["Look at the link speed again."], undo: [byHand ? "Pick the old speed again." : "Put the old cable back."], opens: { label: "Check the network", dialog: "netCheck" }, basis: [...basis],
    };
  },
};

const jumbo: Rule = {
  id: "net.jumbo",
  advise(l): Advice | null {
    const u = inUse(l, "wired"), now = l.text("network.jumbo", u), size = Number(/\d{4,}/.exec(now ?? "")?.[0] ?? 0);
    if (isVm(l) || !u || !now || size <= 1514) return null;
    return {
      id: "net.jumbo", part: "network", unit: u.id, title: "Jumbo frames off", order: ORDER.big, state: "try", set: [{ what: "Jumbo Packet", now, to: "Disabled", where: WHERE }], gain: "No dropped packets", risk: "none",
      why: "Leave it only if every device on your network uses the same size.", steps: ["Set Jumbo Packet to Disabled. The network drops for a moment."], test: ["Open a few sites and a shared folder."], undo: [`Set it back to ${now}.`],
      basis: [{ kind: "maker", say: "Intel: other devices drop packets that are too big.", url: from.jumbo.url }],
    };
  },
};

const rss: Rule = {
  id: "net.rss",
  advise(l): Advice | null {
    const u = inUse(l, "wired");
    if (isVm(l) || !u || !/^(off|disabled)/i.test(l.text("network.rss", u) ?? "") || (mbps(l.text("network.speed", u)) ?? 0) < 1000) return null;
    return {
      id: "net.rss", part: "network", unit: u.id, title: "Receive side scaling", order: ORDER.big, state: "try", set: [{ what: "Receive Side Scaling", now: "Off", to: "On", where: WHERE }], gain: "Less load when downloading", risk: "none",
      steps: ["Set Receive Side Scaling to Enabled. The network drops for a moment."], test: ["Download something big."], undo: ["Set it back to Disabled."],
      basis: [{ kind: "maker", say: "Microsoft: without it one processor core takes all of it.", url: from.rss.url }],
    };
  },
};

const wifi: Rule = {
  id: "net.wifi",
  advise(l): Advice | null {
    const u = inUse(l, "wifi"), width = /^\d+/.exec(l.text("network.width", u) ?? "")?.[0], channel = Number(l.text("network.channel", u));
    if (isVm(l) || !u || !l.text("network.band", u)?.startsWith("2.4")) return null;
    const wide = Number(width) > 20, between = channel > 0 && channel < 12 && ![1, 6, 11].includes(channel);
    if (!wide && !between) return null;
    return {
      id: "net.wifi", part: "network", unit: u.id, title: "Wi-Fi channel", order: ORDER.small, state: "try",
      set: [...(wide ? [{ what: "Width on 2.4 GHz", now: `${width} MHz`, to: "20 MHz", where: "Your router's page" }] : []), ...(between ? [{ what: "Channel", now: String(channel), to: "1, 6 or 11", where: "Your router's page" }] : [])] as [{ what: string; now: string; to: string; where: string }],
      gain: "Fewer drops", risk: "none", steps: ["Open your router's page.", "Change it for the 2.4 GHz network.", "Pick the emptiest channel."], test: ["Run Rig's network check."], undo: ["Set the router back to Auto."], opens: { label: "Check the network", dialog: "netCheck" },
      basis: [{ kind: "maker", say: "Intel: 20 MHz, and channels 1, 6 or 11.", url: from.wifi.url }],
    };
  },
};

export const networkRules: RuleBook = { sources: from, rules: [link, jumbo, rss, wifi] };
