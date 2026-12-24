// What Rig works out for screens and batteries: how much of each color space a screen can show, how sharp it is, whether
// its cable has room for what it's sent, and how worn a battery is.

import type { Derive } from "../derive";
import { isTable, type NoValue, type UnitFacts } from "../model";

const num = (u: UnitFacts, id: string) => (typeof u.facts[id] === "number" ? (u.facts[id] as number) : undefined);
const text = (u: UnitFacts, id: string) => (typeof u.facts[id] === "string" ? (u.facts[id] as string) : undefined);
const none = (say: string): NoValue => ({ why: "unsupported", say });
/** Every number in a text: "2560 × 1440" is 2560 and 1440. */
const numbers = (s: string | undefined) => (s?.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
const one = (n: number) => Math.round(n * 10) / 10;

// ----- Color -----

type Point = readonly [number, number];
/** Red, green and blue on the CIE 1931 map: sRGB (IEC 61966-2-1), Display P3 (SMPTE EG 432-1), Adobe RGB (1998), and BT.2020 (ITU-R). */
const spaces = {
  srgb: [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]],
  p3: [[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]],
  adobe: [[0.64, 0.33], [0.21, 0.71], [0.15, 0.06]],
  bt2020: [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]],
} as const satisfies Record<string, readonly Point[]>;

const area = (p: readonly Point[]) => Math.abs(p.reduce((sum, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return sum + x * b - a * y; }, 0)) / 2;
/** Which side of the line from a to b a point is on. Red, green, blue go round against the clock, so inside is positive. */
const side = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** The part of one triangle that's inside another (Sutherland and Hodgman). */
function overlap(shape: readonly Point[], inside: readonly Point[]): Point[] {
  let out = [...shape];
  for (let i = 0; i < inside.length; i++) {
    const a = inside[i], b = inside[(i + 1) % inside.length], was = out;
    out = [];
    for (let k = 0; k < was.length; k++) {
      const p = was[k], q = was[(k + 1) % was.length], sp = side(a, b, p), sq = side(a, b, q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) { const t = sp / (sp - sq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    }
  }
  return out;
}

const primaries = (u: UnitFacts): Point[] | undefined => {
  const t = u.facts["display.primaries"];
  if (!isTable(t)) return undefined;
  const at = ["Red", "Green", "Blue"].map((n) => t.rows.find((r) => r[0] === n)).flatMap((r) => (typeof r?.[1] === "number" && typeof r[2] === "number" ? [[r[1], r[2]] as const] : []));
  return at.length === 3 && area(at) > 0.01 ? at : undefined;
};
const covers = (space: keyof typeof spaces) => (u: UnitFacts) => {
  const mine = primaries(u);
  return mine ? Math.round((area(overlap(mine, spaces[space])) / area(spaces[space])) * 100) : none("This screen doesn't say what colors it has");
};

/** The white point as a temperature: McCamy's formula, good to a few kelvin between 3,000 and 12,000. */
function white(u: UnitFacts) {
  const t = u.facts["display.primaries"], w = isTable(t) ? t.rows.find((r) => r[0] === "White") : undefined;
  if (typeof w?.[1] !== "number" || typeof w[2] !== "number" || w[2] === 0.1858) return none("This screen doesn't say");
  const n = (w[1] - 0.332) / (0.1858 - w[2]);
  const k = 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
  return k > 3000 && k < 15000 ? `${(Math.round(k / 50) * 50).toLocaleString("en-US")} K` : none("This screen doesn't say");
}

// ----- Size and shape -----

function ppi(u: UnitFacts) {
  const [w, h] = numbers(text(u, "display.native")), [mmW, mmH] = numbers(text(u, "display.area"));
  return w && h && mmW && mmH ? `${Math.round(Math.hypot(w, h) / (Math.hypot(mmW, mmH) / 25.4))} per inch` : none("Needs the screen's size, which it doesn't say");
}

function aspect(u: UnitFacts) {
  const [w, h] = numbers(text(u, "display.native"));
  if (!w || !h) return undefined;
  const r = w / h;
  // By the names on the box: 2560 by 1080 is sold as 21:9, though it's 64:27.
  const known: [number, string][] = [[16 / 9, "16:9"], [16 / 10, "16:10"], [4 / 3, "4:3"], [5 / 4, "5:4"], [3 / 2, "3:2"], [2.37, "21:9, ultrawide"], [2.4, "21:9, ultrawide"], [3.556, "32:9, super ultrawide"]];
  return known.find(([x]) => Math.abs(x - r) < 0.03)?.[1] ?? `${(Math.round(r * 100) / 100).toString()}:1`;
}

function lfc(u: UnitFacts) {
  const [low, high] = numbers(text(u, "display.adaptive"));
  return low && high ? (high >= low * 2 ? "Yes: it can show each frame twice" : "No: its range is too narrow") : none("Only with variable refresh");
}

// ----- The cable -----

/** Bits a pixel takes on the cable, by format and depth. 4:2:2 shares color between two pixels and 4:2:0 between four. */
function bitsPerPixel(u: UnitFacts) {
  const [bits] = numbers(text(u, "display.bits")), format = text(u, "display.format") ?? "";
  return bits ? bits * (format.includes("4:2:2") ? 2 : format.includes("4:2:0") ? 1.5 : 3) : undefined;
}
const gbs = (n: number) => `${one(n)} Gb/s`;

/** What a link has left for the picture: DisplayPort up to HBR3 and HDMI up to 2.0 send 10 bits for 8, HDMI 2.1's lanes 18 for 16. */
function linkRoom(u: UnitFacts): number | undefined {
  const dp = /\(([\d.]+) Gb\/s\)/.exec(text(u, "display.link") ?? "");
  if (dp) return Number(dp[1]) * 0.8;
  const hdmi = /^([\d.]+) Gb\/s/.exec(text(u, "display.linkMax") ?? "");
  return hdmi ? Number(hdmi[1]) * (text(u, "display.linkMax")!.includes("HDMI 2.1") ? 16 / 18 : 0.8) : undefined;
}
/** What the picture takes now, in Gb/s. */
function linkNeed(u: UnitFacts): number | undefined {
  const clock = num(u, "display.pixelClock"), bits = bitsPerPixel(u);
  return clock && bits ? (clock * bits) / 1000 : undefined;
}
/** And at the fastest rate it lists for the resolution it's made for. */
function linkNeedMost(u: UnitFacts): number | undefined {
  const t = u.facts["display.timings"], native = text(u, "display.native"), bits = bitsPerPixel(u);
  if (!isTable(t) || !native || !bits) return undefined;
  const best = t.rows.filter((r) => r[0] === native && r[2]).map((r) => ({ hz: numbers(String(r[1]))[0], clock: numbers(String(r[2]))[0] })).sort((a, b) => b.hz - a.hz)[0];
  return best ? (best.clock * bits) / 1000 : undefined;
}
const amount = (of: (u: UnitFacts) => number | undefined, say: string) => (u: UnitFacts) => { const n = of(u); return n === undefined ? none(say) : gbs(n); };

// ----- Batteries -----

const wh = (u: UnitFacts, id: string) => numbers(text(u, id))[0];
/** How much of its first charge a full battery holds. A new one often holds a little over its rated size, which is still 100%. */
const holds = (u: UnitFacts) => { const full = wh(u, "battery.full"), design = wh(u, "battery.design"); return full && design ? Math.min(100, one((full / design) * 100)) : undefined; };
const Both = none("Needs what it held new, which this battery doesn't say");

export const otherDerived: Derive = {
  "display.srgb": covers("srgb"),
  "display.p3": covers("p3"),
  "display.adobe": covers("adobe"),
  "display.bt2020": covers("bt2020"),
  "display.white": white,
  "display.ppi": ppi,
  "display.aspect": aspect,
  "display.lfc": lfc,
  "display.carries": amount(linkRoom, "Needs the link's speed, which isn't known here"),
  "display.needs": amount(linkNeed, "Windows doesn't say what goes down the cable"),
  "display.needsMax": amount(linkNeedMost, "The screen doesn't list what its fastest rate takes"),
  "battery.holds": (u) => holds(u) ?? Both,
  "battery.wear": (u) => { const h = holds(u); return h === undefined ? Both : one(100 - h); },
};
