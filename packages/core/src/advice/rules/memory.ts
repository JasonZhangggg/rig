// Memory: its profile, tighter timings, the next speed up, and what to leave alone.
import { ORDER, type Advice, type NonEmpty } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import type { Facts } from "../facts";
import { gbps, inWords, profilesOf, standardsOf, waitNs, type Timings } from "../timings";

const from = sources({
  intelRam: { url: "https://www.intel.com/content/www/us/en/gaming/resources/overclock-ram.html", what: "XMP's gain on Intel's own PC, and small steps with a test between", read: "2026-12-24" },
});

const sticksOf = (l: Facts) => l.units("ram").filter((u) => u.kind === "stick");
/** The road from "Dual channel (2 × 64-bit)", in bits. */
const busBits = (l: Facts) => { const m = /(\d+) × (\d+)-bit/.exec(l.text("ram.channels") ?? ""); return m ? Number(m[1]) * Number(m[2]) : undefined; };
const ns = (n: number) => `${n.toFixed(1)} ns`;

/** XMP or EXPO off: the sticks run at a standard speed below the one they were sold for. */
const profileOff: Rule = {
  id: "mem.profile",
  advise(l): Advice | null {
    const best = bestProfile(l), now = l.number("ram.speed"), bits = busBits(l);
    if (!best || !now || l.yes("ram.fast") !== false) return null;
    const plain = standardsOf(sticksOf(l)[0]).find((s) => Math.abs(s.mts - now) < 50);
    return {
      id: "mem.profile", part: "ram", state: "try", order: ORDER.big,
      title: `Turn on ${best.name.replace(/ \d$/, "")}`,
      set: [{ what: "Profile", now: `Off, ${now} MT/s`, to: `${best.name}, ${best.mts} MT/s` }],
      gain: `+${Math.round((best.mts / now - 1) * 100)}% bandwidth`,
      risk: "files",
      why: plain ? `First wait ${ns(waitNs(plain))} -> ${ns(waitNs(best))}.` : undefined,
      steps: ["Back up your files.", "Restart into BIOS setup.", `Pick ${best.name}. Leave the rest on Auto.`, "Save and restart."],
      test: MEMORY_TEST, undo: MEMORY_UNDO,
      basis: [
        { kind: "read", say: `The stick lists ${best.name}: ${best.mts}, ${inWords(best)}, ${best.volts} V.` },
        ...(bits ? [{ kind: "math" as const, say: `${gbps(now, bits).toFixed(1)} -> ${gbps(best.mts, bits).toFixed(1)} GB/s at most.` }] : []),
        { kind: "maker", say: "Intel measured 32 -> 46 GB/s in its own example.", url: from.intelRam.url },
      ],
    };
  },
};

const bestProfile = (l: Facts): Timings | undefined => sticksOf(l).slice(0, 1).flatMap(profilesOf).sort((a, b) => b.mts - a.mts)[0];

const MEMORY_TEST: NonEmpty<string> = ["Run Windows' memory test from Rig.", "Then MemTest86 from a USB stick, all 4 passes.", "One error is a fail."];
const MEMORY_UNDO: NonEmpty<string> = ["Set it back to Auto in BIOS setup.", "Won't start? Clear the CMOS, as your board's manual shows."];

export const memoryRules: RuleBook = { sources: from, rules: [profileOff] };
