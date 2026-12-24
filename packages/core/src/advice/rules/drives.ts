// Drives: one in a slower slot than it can use, and one that gets near where it slows itself down.
import { isVm } from "../gate";
import { ORDER, type Advice } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import { laneMap, laneOf, linkRate, linkText, parseLink } from "../../sheet/lanes";
import { weekFrom } from "../../usualRange";
import type { UnitFacts } from "../../sheet/model";

const from = sources({
  firecuda520: { url: "https://www.seagate.com/www-content/support-content/internal-products/ssd/firecuda-520-ssd/_shared/files/100857985-C-FireCuda-520-product-manual.pdf", what: "Slows at 82°C, full speed again at 78°C", read: "2026-12-24" },
  mx500: { url: "https://content.crucial.com/content/dam/crucial/ssd-products/mx500/flyer/crucial-mx500-ssd-productflyer-en.pdf", what: "Made for 0 to 70°C", read: "2026-12-24" },
});

/** Where a maker's own page says a drive slows down, or the most it's made for, °C. */
const LINES: { drive: RegExp; at: number; say: string; url: string }[] = [
  { drive: /ZP\d+GM30002|FireCuda 520/i, at: 82, say: "Seagate: it slows itself down from 82°C.", url: from.firecuda520.url },
  { drive: /MX500/i, at: 70, say: "Crucial: made for up to 70°C.", url: from.mx500.url },
];
const nameOf = (u: UnitFacts) => u.name.replace(/\s*\bSSD\b/i, "");

const slot: Rule = {
  id: "drive.slot",
  advise(l): Advice[] {
    if (isVm(l)) return [];
    const map = laneMap({ units: l.input.pc.units, drives: l.input.pc.drives });
    return l.units("ssd").flatMap((u): Advice[] => {
      const now = parseLink(l.text("ssd.linkNow", u)), can = parseLink(l.text("ssd.linkMax", u)), rate = linkRate(now), top = linkRate(can);
      if (!now || !can || !rate || !top || rate >= top) return [];
      const base = { id: "drive.slot", part: "ssd" as const, unit: u.id }, math = { kind: "math" as const, say: `${linkText(now)} carries ${rate.toFixed(1)} GB/s, ${linkText(can)} ${top.toFixed(1)}.` };
      const own = laneOf(map, u.id)?.lane.slot;
      const best = (map ?? []).flatMap((g) => g.lanes).filter((s) => !s.used && /^M\.?2/i.test(s.slot) && s.slot !== own)
        .map((s) => ({ s, link: parseLink(s.slotCan && `PCIe ${s.slotCan.split(" ")[1]} ${s.slotCan.split(" ")[0]}`) }))
        .filter((x) => (linkRate(x.link) ?? 0) > rate).sort((a, b) => linkRate(b.link)! - linkRate(a.link)!)[0];
      if (!best?.link) return [{ ...base, title: "Drive speed", state: "blocked", order: ORDER.last, by: `Its slot runs at PCIe ${now.gen}.0`, costs: `${rate.toFixed(1)} of ${top.toFixed(1)} GB/s in big copies`, basis: [math] }];
      return [{
        ...base, title: "Move this drive", state: "try", order: ORDER.big, set: [{ what: nameOf(u), now: linkText(now), to: `${best.s.slot}, ${linkText(best.link)}` }], gain: "Faster big copies", risk: "low",
        steps: ["See in the board's manual if that slot turns off a SATA port.", "Turn the PC off and pull the plug.", `Move the drive to ${best.s.slot}.`, "Start the PC as usual."], test: ["Run Rig's drive test."], undo: ["Move it back."], basis: [{ kind: "read", say: `${best.s.slot} is free on this board.` }, math],
      }];
    });
  },
};

/** This close to its line, °C, a drive is worth cooling. */
const CLOSE = 6;
const heat: Rule = {
  id: "drive.heat",
  advise(l): Advice[] {
    if (isVm(l)) return [];
    const { history = [], now } = l.input, week = weekFrom(now);
    // The history follows one drive: the one Windows runs from.
    const u = l.units("ssd").find((x) => x.main), hot = history.filter((p) => p.t >= week && p.drive != null).reduce((n, p) => Math.max(n, p.drive!), 0);
    if (!u || !hot) return [];
    const known = LINES.find((x) => x.drive.test(u.name)), own = l.number("ssd.warnAt", u), line = Math.min(known?.at ?? Infinity, own ?? Infinity);
    if (!Number.isFinite(line)) return [];
    const base = { id: "drive.heat", part: "ssd" as const, unit: u.id }, basis = known && known.at === line ? { kind: "maker" as const, say: known.say, url: known.url } : { kind: "read" as const, say: `The drive itself warns at ${line}°C.` };
    if (hot < line - CLOSE) return [{ ...base, title: "Drive heat", state: "right", order: ORDER.last, is: `Hottest ${Math.round(hot)}°C, its line is ${line}°C`, basis: [basis] }];
    return [{
      ...base, title: "Cool this drive", state: "try", order: ORDER.big, set: [{ what: "Week's hottest", now: `${Math.round(hot)}°C`, to: `Under ${line - CLOSE}°C` }], gain: "Keeps its full speed", risk: "none",
      steps: ["Put the board's own cover on it, or a heatsink.", "Peel the film off the pad first.", "Give it some air from a case fan."], test: ["Copy a big file, then look at its heat."], undo: ["Take the heatsink off."], basis: [basis],
    }];
  },
};

/** TRIM is Drive care's to change. Here it's only said when it's right. */
const trim: Rule = {
  id: "drive.trim",
  advise(l) {
    const all = l.units("ssd").map((u) => l.yes("ssd.trimOn", u)).filter((x) => x !== undefined);
    return isVm(l) || !all.length || all.includes(false) ? null : { id: "drive.trim", part: "ssd", title: "TRIM", state: "right", order: ORDER.last, is: "On", basis: [{ kind: "read", say: "From Windows." }] };
  },
};

export const driveRules: RuleBook = { sources: from, rules: [slot, heat, trim] };
