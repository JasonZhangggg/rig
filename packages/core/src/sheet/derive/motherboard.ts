// What the motherboard's PCI ids mean: its chipset and the processor's side of it, from pci.ids (data/boardChips.json).

import chips from "../../data/boardChips.json";
import type { NoValue, UnitFacts } from "../model";
import type { Derive } from "../derive";

const text = (u: UnitFacts, id: string) => { const v = u.facts[id]; return typeof v === "string" ? v : undefined; };
/** "8086:A2C9 rev 00" as the lists' "8086:a2c9". */
const key = (s: string | undefined) => s?.toLowerCase().split(" ")[0] ?? "";
const pick = (list: Record<string, string>, id: string) => (Object.hasOwn(list, id) ? list[id] : undefined);

/** It gave its id, and the list has no name for it. */
const unknown: NoValue = { why: "nofigure", say: "Rig doesn't know this chip's name" };

export const boardDerived: Derive = {
  "motherboard.chipset": (u) => {
    const id = text(u, "motherboard.chipsetId"), found = pick(chips.chipsets, key(id));
    // AMD's chips say only their series, which several chipsets share. The board's own name says which: "B650" in "MAG B650 TOMAHAWK WIFI".
    const named = id?.startsWith("1022:") ? /(?<![A-Z0-9])([ABX][3-8]\d0E?)(?=[MIS]?(?![A-Z0-9]))/.exec((text(u, "motherboard.model") ?? "").toUpperCase())?.[1] : undefined;
    const rev = / rev ([0-9A-F]{2})$/i.exec(id ?? "")?.[1], name = named ? `AMD ${named}` : found;
    return name ? (rev ? `${name} (rev. ${rev})` : name) : id && unknown;
  },
  "motherboard.hostBridge": (u) => {
    const id = text(u, "motherboard.hostBridgeId"), name = pick(chips.hosts, key(id)), rev = / rev ([0-9A-F]{2})$/i.exec(id ?? "")?.[1];
    return name ? (rev ? `${name} (rev. ${rev})` : name) : id && unknown;
  },
};
