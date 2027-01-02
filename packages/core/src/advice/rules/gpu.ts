// The graphics card: its power limit, voltage, memory clock, fans and frame cap. One change at a time, tested before the next.
import { mhzDigits } from "../../units";
import { unstable } from "../gate";
import { cardOf, cardWatts, isAmd, isNvidia } from "../log";
import { POWER_STEP, type KeptAt, type PowerTool } from "../tools";
import { ENOUGH, quantile } from "../fanCurve";
import { lowerLimit } from "../watts";
import { ORDER, type Advice, type AdviceChange, type Basis, type NonEmpty } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import type { Facts } from "../facts";
import { LEARN_MS, toLearn, VOLT_DOWN, voltsOf, voltTry } from "../../cardVolts";
import { refreshFix } from "../../actions";
import { isSort } from "../../sheet/readings";
import type { UnitFacts } from "../../sheet/model";

const from = sources({
  limits4090: { url: "https://www.tomshardware.com/news/improving-nvidia-rtx-4090-efficiency-through-power-limiting", what: "RTX 4090 at 80%: 2.3% slower over eight tests", read: "2026-12-24" },
  owner3070: { url: "https://na.finalfantasyxiv.com/lodestone/character/5288385/blog/4654531/", what: "One owner's RTX 3070 in one game's benchmark: score down 0.8, 5.4 and 14.7% at 80, 70 and 50%", read: "2026-12-24" },
  puget: { url: "https://www.pugetsystems.com/labs/hpc/nvidia-gpu-power-limit-vs-performance-2296/", what: "10 to 20% less power for under 5% less speed", read: "2026-12-24" },
  afterburner: { url: "https://www.msi.com/blog/msi-afterburner-overclocking-undervolting-guide", what: "Afterburner's power slider, memory steps, keys and reset", read: "2026-12-24" },
  voltSteps: { url: "https://www.msi.com/blog/rtx-5070-5060ti-overclocking-undervolting-guide-with-msi-afterburner-part-2", what: "25 or 50 mV at a time, and how to move the curve", read: "2026-12-24" },
  amdTuning: { url: "https://www.amd.com/en/resources/support-articles/faqs/DH3-020.html", what: "AMD's Undervolt GPU, Power Limit and Reset", read: "2026-12-24" },
  gddr6x: { url: "https://www.nvidia.com/content/PDF/nvidia-ampere-ga-102-gpu-architecture-whitepaper-v2.pdf", what: "GDDR6X replays errors, so speed levels off", read: "2026-12-24" },
  tested3070: { url: "https://www.tomshardware.com/reviews/nvidia-geforce-rtx-3070-founders-edition-review/2", what: "RTX 3070 with power and memory raised: 3 to 5% faster", read: "2026-12-24" },
  gsyncCap: { url: "https://www.blurbusters.com/gsync/gsync101-input-lag-tests-and-settings/14/", what: "A cap at least 3 under the refresh rate", read: "2026-12-24" },
  reflex: { url: "https://www.nvidia.com/en-us/geforce/guides/gfecnt/202010/system-latency-optimization-guide/", what: "V-Sync with Reflex caps the frame rate by itself", read: "2026-12-24" },
});

/** Driver resets in the last two weeks: a card that already fails isn't tuned further. */
const RESETS_MS = 14 * 864e5;
const resets = (l: Facts) => (l.input.events ?? []).filter((e) => e.kind === "driver" && e.t > l.input.now - RESETS_MS).length;

/** The card, when it may be tuned: a desktop's, on a PC that runs well. A Dell's or an HP's card tunes like any other. */
function tunable(l: Facts): UnitFacts | undefined {
  return l.input.pc.kind === "laptop" || unstable(l) || resets(l) > 0 ? undefined : cardOf(l);
}
type Head = Pick<AdviceChange, "id" | "part" | "unit" | "title" | "order">;
const test: NonEmpty<string> = ["One change at a time. Run Rig's graphics test before and after.", "Then play as usual for a week.", "A crash or odd colors: take the last step back."];
const AFTERBURNER_RESET: NonEmpty<string> = ["Ctrl+D in Afterburner puts everything back."], AMD_RESET: NonEmpty<string> = ["Press the reset arrow in AMD Software's Tuning."];
const resetOf = (card: UnitFacts) => (isAmd(card.name) ? AMD_RESET : AFTERBURNER_RESET);

/** Speed kept at a lower limit, where someone measured this very chip. Any other card gets no line. */
const KEPT: { card: RegExp; at: KeptAt; url: string }[] = [
  { card: /RTX 3070\b(?! Ti)/i, at: { of: "One owner's RTX 3070", points: [[50, 85], [71, 95], [80, 99], [100, 100]] }, url: from.owner3070.url },
  { card: /RTX 4090\b/i, at: { of: "Tom's Hardware, 8 games", points: [[50, 77], [60, 90], [70, 95], [80, 98], [100, 100]] }, url: from.limits4090.url },
];
/** Games' watts in steps of the slider's own, the first at the least the card allows. */
function seenWatts(watts: readonly number[], min: number, max: number): PowerTool["seen"] {
  const from = Math.floor(min / POWER_STEP) * POWER_STEP, counts = Array.from({ length: Math.floor((max - from) / POWER_STEP) + 1 }, () => 0);
  for (const w of watts) counts[Math.min(counts.length - 1, Math.max(0, Math.floor((w - from) / POWER_STEP)))]++;
  return { from, counts };
}

/** One line for a card that isn't to be tuned here. */
const held: Rule = {
  id: "gpu.held",
  advise(l) {
    const card = cardOf(l);
    if (!card) return null;
    const base = { id: "gpu.held", part: "gpu" as const, unit: card.id, title: "Power and voltage", order: ORDER.big };
    if (l.input.pc.kind === "laptop") return { ...base, state: "blocked", by: "Set by the laptop's maker", basis: [{ kind: "read", say: "This PC is a laptop." }] };
    const n = resets(l);
    return n ? { ...base, state: "blocked", by: `The driver reset ${n === 1 ? "once" : `${n} times`} in two weeks`, costs: "Undo any overclock first", opens: { label: "See what happened", go: "events" }, basis: [{ kind: "read", say: "From Windows' own log." }] } : null;
  },
};

const powerLimit: Rule = {
  id: "gpu.power",
  advise(l): Advice | null {
    const card = tunable(l);
    if (!card) return null;
    const base: Head = { id: "gpu.power", part: "gpu", unit: card.id, title: "Power limit", order: ORDER.big };
    if (isAmd(card.name)) {
      const m = /^([+-]?\d+)% to ([+-]?\d+)%, now ([+-]?\d+)%$/.exec(l.text("gpu.limit.powerRange", card) ?? "");
      if (!m) return null;
      // Some cards go far lower, where games clearly slow down: no further than the 20% that was measured on others.
      const [low, , now] = m.slice(1).map(Number), least = Math.max(low, -20), pct = (n: number) => `${n > 0 ? "+" : ""}${n}%`;
      const basis: NonEmpty<Basis> = [{ kind: "read", say: `This card allows ${m[1]}% to ${m[2]}%.` }, { kind: "maker", say: "AMD's Power Limit slider.", url: from.amdTuning.url }];
      if (now < 0) return { ...base, state: "right", is: `Lowered to ${pct(now)}`, basis };
      return least >= 0 ? null : {
        ...base, state: "try", set: [{ what: "Power limit", now: pct(now), to: pct(least), where: "AMD Software, Tuning, Power Limit" }],
        gain: "Less heat, slightly slower", risk: "none", steps: ["Type Tuning in AMD Software's search.", `Set Power Limit to ${pct(least)}.`], test, undo: AMD_RESET, basis,
        tool: { kind: "power", unit: "%", min: low, max: Number(m[2]), now, usual: 0, start: least, where: "AMD Software, Tuning, Power Limit" },
      };
    }
    const now = l.number("gpu.limit.power", card), usual = l.number("gpu.limit.powerDefault", card), min = l.number("gpu.limit.powerMin", card), max = l.number("gpu.limit.powerMax", card);
    if (!now || !usual || !min || !max) return null;
    if (min >= max) return { ...base, state: "blocked", by: "The card's maker fixed it", basis: [{ kind: "read", say: `This card allows ${now} W only.` }] };
    const range: Basis = { kind: "read", say: `This card allows ${min} to ${max} W and comes at ${usual} W.` };
    if (now < usual - 1) return { ...base, state: "right", is: `Lowered to ${now} W`, basis: [range] };
    const to = lowerLimit({ now, usual, min, max });
    if (to === null) return null;
    const watts = cardWatts(l);
    if (watts.length < ENOUGH) return { ...base, state: "waiting", need: `Play for ${Math.ceil((ENOUGH - watts.length) / 2)} minutes`, seen: { have: Math.floor(watts.length / 2), of: ENOUGH / 2 }, basis: [range] };
    const high = Math.round(quantile(watts, 0.9));
    if (high <= to) return { ...base, state: "right", is: `Games use ${high} W of ${now} W`, basis: [range, { kind: "read", say: "From the last week's log." }] };
    const share = Math.round((to / usual) * 100), kept = KEPT.find((k) => k.card.test(card.name));
    return {
      ...base, state: "try", set: [{ what: "Power limit", now: `${now} W`, to: `${to} W (${share}%)`, where: "MSI Afterburner, Power Limit" }],
      gain: "Quieter, 1 to 5% slower", risk: "none", why: `Games use up to ${high} W. That's ${high - to} W less heat.`,
      steps: [`Set Power Limit to ${share}%.`, "Press Apply."], test, undo: AFTERBURNER_RESET,
      basis: [range, { kind: "test", say: "An RTX 4090 at 80% lost 2.3%.", url: from.limits4090.url }, { kind: "test", say: "Puget Systems: 10 to 20% less power, under 5% slower.", url: from.puget.url }, ...(kept && kept.url !== from.limits4090.url ? [{ kind: "test" as const, say: `${kept.at.of}: 1% slower at 80%, 5% at 70%.`, url: kept.url }] : [])],
      tool: { kind: "power", unit: "W", min, max, now, usual, start: to, seen: seenWatts(watts, min, max), ...(kept ? { kept: kept.at } : {}), where: "MSI Afterburner, Power Limit" },
    };
  },
};

const undervolt: Rule = {
  id: "gpu.undervolt",
  advise(l): Advice | null {
    const card = tunable(l);
    if (!card) return null;
    const base: Head = { id: "gpu.undervolt", part: "gpu", unit: card.id, title: "Undervolt", order: ORDER.small };
    if (isAmd(card.name)) return {
      ...base, state: "try", set: [{ what: "Automatic tuning", to: "Undervolt GPU", where: "AMD Software, Tuning" }],
      gain: "Less heat, same clocks", risk: "crash", steps: ["Type Tuning in AMD Software's search.", "Pick Undervolt GPU."], test, undo: AMD_RESET,
      basis: [{ kind: "maker", say: "AMD: it lowers the voltage and keeps the clocks.", url: from.amdTuning.url }],
    };
    if (!isNvidia(card.name)) return null;
    const table = voltsOf(l.input.volts, card.name), at = voltTry(table), mhz = (n: number) => `${mhzDigits(n)} MHz`, mv = (n: number) => `${Math.round(n)} mV`;
    const maker: Basis = { kind: "maker", say: "MSI: go down 25 or 50 mV at a time.", url: from.voltSteps.url };
    if (!at) return { ...base, state: "waiting", need: table ? `Play for ${toLearn(table)} more minutes` : "Play for 20 minutes", seen: { have: Math.floor((table?.ms ?? 0) / 60_000), of: LEARN_MS / 60_000 }, basis: [maker] };
    return {
      ...base, state: "try", set: [{ what: `Clock at ${mv(at.to)}`, ...(at.now ? { now: mhz(at.now) } : {}), to: mhz(at.mhz), where: "MSI Afterburner, Ctrl+F" }],
      gain: "Same speed, less heat", risk: "crash", why: `It runs ${mhz(at.mhz)} at ${mv(at.mv)} now. A start, not a promise.`,
      steps: [`Ctrl+F, then Shift-drag the ${mv(at.to)} dot up to ${mhz(at.mhz)}.`, "Flatten every dot to its right.", "Press Apply.", "Steady for a week? Try 25 mV lower."],
      test: ["Run Rig's graphics test, then your games.", "Not at startup until a week has passed.", "A crash: go back up 25 mV and stop."],
      undo: AFTERBURNER_RESET, basis: [{ kind: "read", say: "What this card ran at under load." }, maker, { kind: "maker", say: "How to flatten the curve and reset it.", url: from.afterburner.url }],
      tool: { kind: "volts", steps: table!.steps.map((x) => ({ mv: x.mv, mhz: Math.round(x.mhz), ms: x.ms })), mhz: at.mhz, mv: at.mv, stops: [at.to, at.to - VOLT_DOWN], where: "MSI Afterburner, Ctrl+F" },
    };
  },
};

/** NVIDIA says only of GDDR6X that it sends a failed transfer again, so elsewhere too high shows as wrong pixels or a crash. */
const memoryClock: Rule = {
  id: "gpu.memory",
  advise(l): Advice | null {
    const card = tunable(l);
    if (!card || isSort("intel", card.name) || /^on|yes/i.test(l.text("gpu.memory.ecc", card) ?? "")) return null;
    const replays = /GDDR6X/i.test(l.text("gpu.memory.type", card) ?? ""), now = /memory[^,]*?([+-]\d+) MHz/i.exec(l.text("gpu.clock.overclock", card) ?? "")?.[1];
    return {
      id: "gpu.memory", part: "gpu", unit: card.id, title: "Memory clock", order: ORDER.last, state: "try",
      set: [{ what: "Each step", ...(now ? { now: `${now} MHz` } : {}), to: "50 to 100 MHz more", where: isAmd(card.name) ? "AMD Software, Tuning" : "MSI Afterburner, Memory Clock" }],
      gain: "A few percent at most", risk: "crash", why: replays ? "Too high shows as a score that stops rising." : "Too high shows as sparkles, wrong colors or a crash.",
      steps: ["Run a benchmark and note the score.", "Raise the memory one step, run it again.", "Stop when the score stops rising, and go back one."],
      test, undo: resetOf(card),
      basis: [
        { kind: "maker", say: "MSI: 50 to 100 MHz a step, 10 back on glitches.", url: from.afterburner.url },
        ...(replays ? [{ kind: "maker" as const, say: "NVIDIA: failed GDDR6X transfers are sent again, which costs speed.", url: from.gddr6x.url }] : []),
        ...(/RTX 3070\b(?! Ti)/i.test(card.name) ? [{ kind: "test" as const, say: "One RTX 3070 with power raised too: 3 to 5%.", url: from.tested3070.url }] : []),
      ],
    };
  },
};

const frameCap: Rule = {
  id: "gpu.cap",
  advise(l): Advice | null {
    const card = cardOf(l), screen = l.units("display").find((u) => l.yes("display.main", u)) ?? l.units("display")[0];
    const range = /(\d+) to (\d+) Hz/.exec(l.text("display.adaptive", screen) ?? ""), hz = l.number("display.refresh", screen), vrr = l.text("display.vrr", screen);
    if (!card || !screen || !range || !hz || hz < 75 || vrr?.startsWith("Off")) return null;
    // A screen that can go faster gets its rate first: a cap for today's would hold it back.
    if (refreshFix({ name: screen.name, refreshHz: hz, maxRefreshHz: l.number("display.refreshMax", screen) })) return null;
    const top = Math.round(Math.min(hz, Number(range[2]))), cap = top - 3, nvidia = isNvidia(card.name);
    return {
      id: "gpu.cap", part: "gpu", unit: card.id, title: "Frame cap", order: ORDER.big, state: "try",
      set: nvidia ? [{ what: "V-Sync", to: "On", where: "NVIDIA app, Graphics, Vertical Sync" }, { what: "Max frame rate", to: `${cap} fps`, where: "NVIDIA app, Graphics" }] : [{ what: "Frame cap", to: `${cap} fps`, where: "The game's own settings" }],
      gain: "No tearing, little lag", risk: "none", why: `This screen follows games from ${range[1]} to ${range[2]} Hz.`,
      steps: nvidia ? ["Turn V-Sync on in the NVIDIA app, off in the game.", "Turn Reflex on where a game has it. It caps by itself."] : ["Set the cap in the game."],
      test: ["Turn the camera fast. No tear line should show."], undo: ["Put the settings back to the game's own."],
      ...(nvidia ? { opens: { label: `Set ${cap} fps`, change: { kind: "native", op: { name: "gpu", vendor: "nvidia", setting: "maxFrameRate", value: String(cap), does: `Caps every game at ${cap} frames a second.` } } } } : {}),
      basis: [{ kind: "math", say: `${top} - 3 = ${cap}.` }, { kind: "test", say: "Blur Busters: at least 3 under the refresh rate.", url: from.gsyncCap.url }, ...(nvidia ? [{ kind: "maker" as const, say: "NVIDIA: V-Sync with Reflex caps by itself.", url: from.reflex.url }] : [])],
    };
  },
};

const scheduling: Rule = {
  id: "gpu.hags",
  advise(l) {
    const card = cardOf(l);
    return card && l.text("gpu.driver.scheduling", card) === "On" ? { id: "gpu.hags", part: "gpu", unit: card.id, title: "Hardware scheduling", order: ORDER.last, state: "right", is: "On", basis: [{ kind: "read", say: "From Windows' graphics kernel." }] } : null;
  },
};

export const gpuRules: RuleBook = { sources: from, rules: [held, powerLimit, undervolt, frameCap, memoryClock, scheduling] };
