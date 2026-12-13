// Facts read once from a motherboard's manual: the most memory it takes, the order to fill its memory slots, its M.2
// slots and what each shares, its fan headers' current and whether it has BIOS Flashback. Each fact keeps the page it
// came from, so every screen that leans on one can say "Your manual, page N" and open that page.

import type { DiagramKind, Manual, ManualPage } from "./manuals";
import { MANUAL_PAGE_CHARS } from "./manuals";
import type { RigAi } from "./ai";

/** A fact and the manual page it's on, counted from 1. */
export interface Paged<T> { value: T; page: number }

export interface M2Slot {
  /** As printed, like "M2_1". */
  name: string;
  /** Where its lanes come from, when the manual says. */
  from?: "cpu" | "chipset";
  /** What it shares lanes with, as printed ("PCI_E2", "SATA5"): using it slows or turns those off. */
  shares?: string[];
}

export interface FanHeader { name: string; amps: number }

/** What the reader finds in one manual. */
export interface FactsReading {
  maxMemoryGb?: Paged<number>;
  /** The memory slots in the order the manual fills them, like ["A2", "B2", "A1", "B1"]: one stick in the first, two in the first two. */
  memoryOrder?: Paged<string[]>;
  /** The slots that take a drive, each once. */
  m2Slots?: Paged<M2Slot[]>;
  fanHeaders?: Paged<FanHeader[]>;
  flashback?: Paged<boolean>;
}

/** A reading tied to the manual on this PC, so its pages open there. */
export interface ManualFacts extends FactsReading { manualId: string }

/** The pages a fact read looks at, most useful first. The board layout page names parts but rarely gives these facts. */
export const factKinds: DiagramKind[] = ["specs", "memory-slots", "m2-slots", "fan-headers"];

/** The most text one fact read sends: three pages' worth. */
export const FACT_TEXT_MAX = 3 * MANUAL_PAGE_CHARS;

/** The pages to read, one per kind and most useful first. */
export function factPages(m: Pick<Manual, "diagrams">): number[] {
  const out: number[] = [];
  for (const k of factKinds) for (const d of m.diagrams) if (d.kind === k && !out.includes(d.page)) { out.push(d.page); break; }
  return out;
}

/** The pages' text, in order, cut so all of it stays within FACT_TEXT_MAX. A page that wouldn't fit at all is left out. */
export function factText(pages: ManualPage[]): ManualPage[] {
  const out: ManualPage[] = [];
  let left = FACT_TEXT_MAX;
  for (const p of pages) {
    if (left < 200) break;
    const text = p.text.trim().slice(0, Math.min(MANUAL_PAGE_CHARS, left));
    if (!text) continue;
    out.push({ n: p.n, text });
    left -= text.length;
  }
  return out;
}

const DIMM = /^[A-D][1-4]$/;
/** An M.2 slot for a Wi-Fi or Bluetooth card (Key E), which takes no drive. */
const WIFI_SLOT = /WI-?FI|WLAN|BLUETOOTH|KEY[\s_-]*E\b|\bE[\s_-]*KEY/;
const pageOf = (p: unknown, sent: number[]) => (typeof p === "number" && sent.includes(p) ? p : null);
const name = (s: unknown) => (typeof s === "string" ? s.trim().toUpperCase().slice(0, 24) : "");

/**
 * The reader's answer, kept only where it holds up: each fact as [value, page], on a page it was sent, with values in
 * range. Anything else is dropped, so a fact on screen always opens the page that says it. Null when nothing held up.
 */
export function cleanFacts(raw: unknown, sent: number[]): FactsReading | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const pair = (k: string): [unknown, number] | null => {
    const v = o[k];
    if (!Array.isArray(v) || v.length !== 2) return null;
    const page = pageOf(v[1], sent);
    return page === null ? null : [v[0], page];
  };
  const out: FactsReading = {};

  const mem = pair("maxMemoryGb");
  if (mem && typeof mem[0] === "number" && Number.isInteger(mem[0]) && mem[0] >= 4 && mem[0] <= 4096) out.maxMemoryGb = { value: mem[0], page: mem[1] };

  const order = pair("memoryOrder");
  if (order && Array.isArray(order[0])) {
    const slots = order[0].map((s) => name(s).replace(/^(DIMM|DDR\d?)[\s_-]*/, "")).filter((s) => DIMM.test(s));
    if (slots.length >= 1 && slots.length <= 8 && new Set(slots).size === slots.length) out.memoryOrder = { value: slots, page: order[1] };
  }

  const m2 = pair("m2Slots");
  if (m2 && Array.isArray(m2[0])) {
    const seen = new Set<string>();
    const slots = m2[0].flatMap((s): M2Slot[] => {
      if (!Array.isArray(s)) return [];
      const n = name(s[0]);
      if (!n || WIFI_SLOT.test(n) || seen.has(n)) return [];
      seen.add(n);
      const from = s[1] === "cpu" || s[1] === "chipset" ? s[1] : undefined;
      const shares = Array.isArray(s[2]) ? s[2].map(name).filter(Boolean).slice(0, 6) : [];
      return [{ name: n, ...(from ? { from } : {}), ...(shares.length ? { shares } : {}) }];
    });
    if (slots.length >= 1 && slots.length <= 8) out.m2Slots = { value: slots, page: m2[1] };
  }

  const fans = pair("fanHeaders");
  if (fans && Array.isArray(fans[0])) {
    const headers = fans[0].flatMap((h): FanHeader[] => (Array.isArray(h) && name(h[0]) && typeof h[1] === "number" && h[1] > 0 && h[1] <= 5 ? [{ name: name(h[0]), amps: h[1] }] : []));
    if (headers.length) out.fanHeaders = { value: headers.slice(0, 16), page: fans[1] };
  }

  const fb = pair("flashback");
  if (fb && typeof fb[0] === "boolean") out.flashback = { value: fb[0], page: fb[1] };

  return Object.keys(out).length ? out : null;
}

/** One "From your manual" line on a part's page. */
export interface ManualLine { text: string; page: number }

export const andList = (l: string[], word = "and") => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} ${word} ${l[l.length - 1]}`);

/** What sharing a slot's lanes does, in a sentence. */
export const sharesWords = (s: M2Slot) => `${s.name} shares lanes with ${andList(s.shares ?? [])}, so using it ${s.shares?.some((x) => /^SATA/.test(x)) ? "turns those off" : "slows them"}.`;

/** The "From your manual" lines for a part's page, each with its page. */
export function manualLines(part: "memory" | "storage" | "fans" | "board", f: FactsReading): ManualLine[] {
  const out: ManualLine[] = [];
  const add = (text: string | false | undefined, page: number | undefined) => { if (text && page) out.push({ text, page }); };
  switch (part) {
    case "memory": {
      const o = f.memoryOrder?.value;
      add(o && o.length >= 2 && `Fill ${o[0]} first, then ${o[1]}.`, f.memoryOrder?.page);
      add(f.maxMemoryGb && `Takes up to ${f.maxMemoryGb.value} GB.`, f.maxMemoryGb?.page);
      break;
    }
    case "storage": {
      const s = f.m2Slots?.value;
      if (s) add(`${s.length} M.2 ${s.length === 1 ? "slot" : "slots"}. ${s.filter((x) => x.shares?.length).map(sharesWords).join(" ")}`.trim(), f.m2Slots!.page);
      break;
    }
    case "fans": {
      const h = f.fanHeaders?.value;
      if (h) {
        const byAmps = new Map<number, string[]>();
        for (const x of h) byAmps.set(x.amps, [...(byAmps.get(x.amps) ?? []), x.name]);
        add(`${h.length} fan ${h.length === 1 ? "header" : "headers"}: ${[...byAmps].map(([a, n]) => `${andList(n)} at ${a} A`).join(", ")}.`, f.fanHeaders!.page);
      }
      break;
    }
    case "board":
      add(f.flashback?.value && "Can update its BIOS from a USB stick with no processor fitted (BIOS Flashback).", f.flashback?.page);
      break;
  }
  return out;
}

/**
 * Has the person's AI read a found manual's spec and slot pages for its facts, tied to that manual. Null when the
 * manual has none of those pages or the reader found nothing that holds up.
 */
export async function factsFromManual(ai: Pick<RigAi, "readManualFacts">, m: Manual, page: (n: number) => Promise<ManualPage | null>, signal?: AbortSignal): Promise<ManualFacts | null> {
  const nums = factPages(m);
  if (!nums.length) return null;
  const pages = factText((await Promise.all(nums.map((n) => page(n).catch(() => null)))).filter((p): p is ManualPage => !!p));
  if (!pages.length) return null;
  const r = await ai.readManualFacts(pages, { maker: m.maker, model: m.model }, signal);
  return r && { ...r, manualId: m.id };
}
