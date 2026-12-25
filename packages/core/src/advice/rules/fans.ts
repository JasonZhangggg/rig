// Fans: a curve from how this PC really runs, which heat the case fans follow, and the pump. A pump is never slowed, and
// no curve goes under the lowest duty its fan was seen turning at.
import { cardOf, cardWatts, fansIn, isAmd, processorWatts, slowsAt, weekPeak, type FanLine } from "../log";
import { dutyAt, ENOUGH, fanCurveFor, fanUse, LEAST_DUTY, median, quieterBy, rpmAt, type FanUse, type Wish } from "../fanCurve";
import { ORDER, type Advice, type Basis, type NonEmpty, type Setting } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import type { Facts } from "../facts";
import { boostsToLimit, HOT_MARGIN } from "../../limits";
import { curveTool, once } from "../fanTool";

const from = sources({
  least: { url: "https://cdn.noctua.at/preview/media/Noctua_PWM_specifications_white_paper.pdf", what: "Fans under 20% are outside Intel's spec", read: "2026-12-24" },
  flat: { url: "https://noctua.at/en/support/faqs/how-do-i-optimise-my-fan-settings", what: "A flat stretch keeps the sound steady", read: "2026-12-24" },
  noise: { url: "https://electronics-cooling.com/2019/03/managing-cooling-fan-noise-in-product-design", what: "Fan noise goes as 50 log (RPM)", read: "2026-12-24" },
  mix: { url: "https://www.getfancontrol.com/docs", what: "FanControl's Mix curve with Max", read: "2026-12-24" },
  caseFans: { url: "https://rog.asus.com/articles/cooling/balance-your-pcs-cooling-with-fanconnect-ii-and-fan-xpert-4", what: "Case fans often follow the processor alone", read: "2026-12-24" },
  pump: { url: "https://nzxt.com/blogs/news/aio-pump-cpu-fan-or-aio-pump-header", what: "A pump at full speed, and what slow modes do", read: "2026-12-24" },
  msiDc: { url: "https://us.msi.com/faq/4168", what: "A 3-pin plug runs flat out until DC is ticked", read: "2026-12-24" },
  msi: { url: "https://download-2.msi.com/archive/mnu_exe/mb/E7B98v1.2.pdf", what: "MSI's Hardware Monitor and Smart Fan Mode", read: "2026-12-24" },
  asus: { url: "https://dlcdnets.asus.com/pub/ASUS/mb/SocketAM4/PRIME_X570-P/E15829_PRIME_PRO_TUF_GAMING_X570_Series_BIOS_EM_WEB.pdf", what: "ASUS's Q-Fan Configuration", read: "2026-12-24" },
  gigabyte: { url: "https://www.gigabyte.com/FileUpload/Global/WebPage/941/images/intel-400-500-BIOS_e.pdf", what: "Gigabyte's Smart Fan", read: "2026-12-24" },
});

/** The fan page in each maker's BIOS setup, by its own words. */
const MENUS: [RegExp, string, string][] = [
  [/micro-star|\bmsi\b/i, "BIOS setup, Hardware Monitor", from.msi.url], [/asus/i, "BIOS setup, Monitor, Q-Fan Configuration", from.asus.url], [/gigabyte/i, "BIOS setup, Smart Fan (F6)", from.gigabyte.url],
];
const menuOf = (l: Facts) => MENUS.find(([re]) => re.test(l.text("motherboard.maker") ?? ""));
const whereOf = (l: Facts) => menuOf(l)?.[1] ?? "BIOS setup, the fan page";
const menuBasis = (l: Facts): Basis[] => { const m = menuOf(l); return m ? [{ kind: "maker", say: "Where the board's maker puts it.", url: m[2] }] : []; };

/** Under the card's own slow-down point, a few degrees: the fan is flat out before the card gives up speed. */
const CARD_MARGIN = 3;
/** Rig's own choices: cool enough to run quieter, and close enough to the top to want more air. */
const COOL = 15, NEAR = 8;
/** A curve is worth making quieter only with this much duty to take off. */
const ROOM = 10;

/** What this fan could do better, or null when it's fine as it is. */
function wishOf(use: FanUse, limit: number, full: number, samples: FanLine["samples"]): Wish | null {
  if (use.peak <= limit - COOL) return use.held - use.floor >= ROOM ? "quieter" : null;
  // Already flat out when it's hot: a curve has nothing left to give.
  if ((use.peak >= full || use.high > full - NEAR) && (dutyAt(samples, Math.min(use.peak, full)) ?? 0) >= 95) return null;
  return use.high > full - NEAR ? "cooler" : use.peak >= full ? "same" : null;
}

interface Plan { fan: FanLine; points: ReturnType<typeof fanCurveFor>; wish: Wish; use: FanUse; full: number }
const setOf = ({ fan, points }: Plan, where: string): NonEmpty<Setting> => {
  const [first, ...more] = points.map((p, i): Setting => {
    const now = dutyAt(fan.samples, p.temp);
    return { what: `${i ? "" : "Up to "}${p.temp}°C`, ...(now != null && Math.abs(now - p.duty) > 2 ? { now: `${now}%` } : {}), to: `${p.duty}%`, where };
  });
  return [first, ...more];
};
function gainOf({ fan, wish, points, use }: Plan): string {
  if (wish === "cooler") return "Cooler in games";
  if (wish === "same") return "Cooler at its hottest";
  const now = rpmAt(fan.samples, use.held), then = rpmAt(fan.samples, points[points.length - 2]?.duty ?? use.held), db = now && then ? Math.round(quieterBy(now, then)) : 0;
  return db >= 1 ? `About ${db} dB quieter` : "Quieter in games";
}

function curvePiece(l: Facts, plan: Plan, id: string, title: string, fans: readonly FanLine[], names?: string): Advice {
  const { fan, use, full } = plan, where = !fan.card ? whereOf(l) : isAmd(cardOf(l)!.name) ? "AMD Software, Tuning, Fan Tuning" : "MSI Afterburner, Custom Fan Profile", part = fan.heat === "gpu" ? "card" : "processor";
  return {
    id, part: fan.card ? "gpu" : "fans", ...(fan.card ? { unit: cardOf(l)!.id } : {}), title, order: plan.wish === "quieter" ? ORDER.small : ORDER.safety, state: "try",
    set: setOf(plan, where), gain: gainOf(plan), risk: plan.wish === "quieter" ? "heat" : "low",
    why: `${names ? `${names}. ` : ""}Games run ${use.low} to ${use.high}°C, the week's hottest ${use.peak}°C.`,
    steps: [`Open ${where}.`, "Set the points above.", ...(fan.card && fan.samples.some((s) => s.rpm === 0) ? ["Keep its setting that stops the fans at rest."] : []), "If it asks, let it slow down only after 3° less."],
    test: ["Play for an hour.", `The ${part} should stay under ${full}°C.`],
    undo: [fan.card ? isAmd(cardOf(l)!.name) ? "Press the reset arrow in AMD Software's Tuning." : "Turn the custom fan profile off." : "Pick the board's own fan preset."],
    basis: [
      { kind: "read", say: `Your log: ${use.held}% in games, turning from ${use.floor}%.` }, { kind: "math", say: `100% by ${full}°C, just under where the ${part} slows down.` },
      { kind: "maker", say: "Noctua: a flatter stretch keeps the sound steady.", url: from.flat.url }, ...(use.floor === LEAST_DUTY ? [{ kind: "maker" as const, say: "Noctua: under 20% isn't officially supported.", url: from.least.url }] : []),
      ...(gainOf(plan).includes("dB") ? [{ kind: "standard" as const, say: "Noise goes as 50 log (RPM).", url: from.noise.url }] : []),
      ...(fan.card ? [] : menuBasis(l)),
    ],
    tool: curveTool({ fans, use, full, wish: plan.wish, slows: slowsAt(l, fan.heat)!, cool: COOL, where }),
  };
}

/** Whether the card stayed well under its limit this week. No when its driver doesn't say where that is. */
const cardIsCool = (l: Facts) => { const limit = slowsAt(l, "gpu"); return !cardOf(l) || (limit !== undefined && weekPeak(l, "gpu") <= limit - COOL); };
const curves: Rule = {
  id: "fan.curve",
  advise(l) {
    if (l.input.pc.kind === "laptop") return null;
    // A fan that ignores what it's set to has no curve to follow until its header is put right (fan.mode).
    const fans = fansIn(l).filter((f) => !f.pump && !ignores(f)), cpu = l.units("cpu")[0], out: Advice[] = [];
    const plans = fans.flatMap((fan): Plan[] => {
      const limit = slowsAt(l, fan.heat), seen = fanUse(fan.samples), use = "held" in seen ? { ...seen, peak: Math.max(seen.peak, weekPeak(l, fan.heat)) } : seen;
      // A processor built to run up to its limit sits there whatever its fans do.
      if (!limit || !("held" in use) || (fan.heat === "cpu" && cpu && boostsToLimit(cpu.name))) return [];
      const full = limit - (fan.card ? CARD_MARGIN : HOT_MARGIN), wish = wishOf(use, limit, full, fan.samples);
      // A case fan cools the card too, so it isn't slowed while the card runs warm.
      if (wish === "quieter" && !fan.card && !fan.cpu && !cardIsCool(l)) return [];
      return wish ? [{ fan, use, full, wish, points: fanCurveFor(use, full, wish) }] : [];
    });
    const card = fans.find((f) => f.card), board = fans.filter((f) => !f.card);
    for (const p of plans.filter((x) => x.fan.card)) out.push(curvePiece(l, p, "gpu.fan", "Card fan curve", [p.fan]));
    // Fans that come out with the same curve are one piece. The loudest first, and two are enough to read.
    const same = new Map<string, Plan[]>();
    for (const p of plans.filter((x) => !x.fan.card)) { const key = `${p.fan.cpu}${p.fan.heat}${JSON.stringify(p.points)}`; same.set(key, [...(same.get(key) ?? []), p]); }
    const loud = (ps: Plan[]) => ps.reduce((n, p) => Math.max(n, rpmAt(p.fan.samples, p.use.held) ?? 0), 0);
    [...same.values()].sort((a, b) => Number(b[0].fan.cpu) - Number(a[0].fan.cpu) || loud(b) - loud(a)).slice(0, 2).forEach((ps, i) => {
      const names = ps.map((p) => p.fan.name.replace("#", ""));
      out.push(curvePiece(l, ps[0], `fan.curve${i ? `.${i + 1}` : ""}`, ps[0].fan.cpu ? "Processor fan curve" : ps.length > 1 ? "Case fan curve" : `${names[0].split(" ").slice(0, 3).join(" ")} curve`, ps.map((p) => p.fan), ps.length > 1 ? `${ps.length} fans` : undefined));
    });
    const wait = (fan: FanLine | undefined, id: string, title: string): Advice[] => {
      const use = fan && fanUse(fan.samples);
      if (!fan || !use || "held" in use || !slowsAt(l, fan.heat)) return [];
      return [{ id, part: fan.card ? "gpu" : "fans", ...(fan.card ? { unit: cardOf(l)!.id } : {}), title, order: ORDER.small, state: "waiting", need: "play" in use ? `Play for ${use.play} minutes` : `Leave it resting ${use.idle} minutes`, seen: { have: ENOUGH / 2 - ("play" in use ? use.play : use.idle), of: ENOUGH / 2 }, basis: [{ kind: "read", say: "Rig's background log has too little yet." }] }];
    };
    out.push(...wait(card, "gpu.fan", "Card fan curve"), ...wait(board[0], "fan.curve", "Fan curve"));
    // No log yet, and a board that says what its fans are set to: a curve comes once there's one.
    if (!l.input.samples?.length && l.input.pc.readings?.some((r) => r.part === "fans" && r.type === "control")) out.push({ id: "fan.curve", part: "fans", title: "Fan curve", order: ORDER.small, state: "waiting", need: `Play for ${ENOUGH / 2} minutes`, seen: { have: 0, of: ENOUGH / 2 }, basis: [{ kind: "read", say: "Rig's background log has nothing yet." }] });
    const heat = board[0]?.heat, limit = heat && slowsAt(l, heat), peak = heat && weekPeak(l, heat);
    if (limit && peak && peak <= limit - HOT_MARGIN && !out.some((a) => a.part === "fans")) out.push({ id: "fan.curve", part: "fans", title: "Fan curve", order: ORDER.last, state: "right", is: `Hottest stayed ${limit - peak}° under the limit`, basis: [{ kind: "read", say: "From the last week's log." }] });
    return out;
  },
};

/** Card heat at least this many times the processor's: Rig's own line for whose heat a case fan should answer. */
const MOSTLY_CARD = 1.5;
const follow: Rule = {
  id: "fan.follow",
  advise(l): Advice | null {
    // A cool card needs no more air, and its case fans may be asked to run quieter instead.
    if (l.input.pc.kind === "laptop" || cardIsCool(l)) return null;
    const card = cardWatts(l), cpu = processorWatts(l);
    if (card.length < ENOUGH || cpu.length < ENOUGH) return null;
    const cw = Math.round(median(card)), pw = Math.round(median(cpu));
    const fans = fansIn(l).filter((f) => !f.card && !f.cpu && !f.pump && f.onlyProcessor);
    if (!fans.length || cw < pw * MOSTLY_CARD) return null;
    return {
      id: "fan.follow", part: "fans", title: "Case fans follow", order: ORDER.big, state: "try",
      set: [{ what: "Heat they answer", now: "Processor", to: "The hotter of the two", where: "FanControl, Mix curve, Max" }],
      gain: "Cooler card in games", risk: "low", why: `In games the card makes ${cw} W, the processor ${pw} W.`,
      steps: ["Install FanControl. Most BIOS menus can't see the card.", "Make one curve each for processor and card.", "Mix them with Max, for the case fans only."],
      test: ["Play for an hour. Compare the card's heat with last week's."], undo: ["Close FanControl. The board takes over again."],
      basis: [{ kind: "read", say: "Watts and fan duty from your log." }, { kind: "maker", say: "ASUS: case fans often answer the processor alone.", url: from.caseFans.url }, { kind: "maker", say: "FanControl's own guide.", url: from.mix.url }],
      tool: { kind: "follow", cpu: once(fans[0].beside.cpu), gpu: once(fans[0].beside.gpu), watts: { cpu: pw, gpu: cw } },
    };
  },
};

const pump: Rule = {
  id: "fan.pump",
  advise(l): Advice | null {
    if (l.input.pc.kind === "laptop") return null;
    const line = fansIn(l).find((f) => f.pump);
    if (!line || line.samples.length < ENOUGH) return null;
    const duty = Math.round(median(line.samples.map((s) => s.duty))), rpm = Math.round(median(line.samples.map((s) => s.rpm)));
    const name = line.name.replace("#", ""), base = { id: "fan.pump", part: "fans" as const, title: "Pump speed", order: ORDER.safety };
    // One that holds its speed at a low duty already runs flat out: its header gives it full power whatever is set.
    const steady = median(line.samples.filter((s) => s.rpm > 0).map((s) => Math.abs(s.rpm - rpm))) < rpm * 0.05;
    if (duty >= 98 || (duty < 50 && steady && rpm >= 2000)) return { ...base, order: ORDER.last, state: "right", is: `Full speed, ${rpm.toLocaleString("en-US")} rpm`, basis: [{ kind: "read", say: "From the last week's log." }] };
    return {
      ...base, state: "try", set: [{ what: name, now: `${duty}%`, to: "100%", where: whereOf(l) }],
      gain: "Steady coolant flow", risk: "none", why: "Let the fans do the changing, if this is your pump.",
      steps: [`Open ${whereOf(l)}.`, `Set ${name} to full speed.`, "Your cooler's manual wins if it says otherwise."],
      test: ["Its speed should hold still under load."], undo: ["Put the header back to its preset."],
      basis: [{ kind: "maker", say: "NZXT: full speed. Low modes can damage its pump over time.", url: from.pump.url }, ...menuBasis(l)],
    };
  },
};

/** Its duty moved this many points while its speed stayed put: the header isn't steering it. */
const MOVED = 20, STAYED = 0.1;
function ignores(f: FanLine): boolean {
  if (f.card || f.pump || f.samples.length < ENOUGH) return false;
  const low = f.samples.reduce((a, b) => (b.duty < a.duty ? b : a)), high = f.samples.reduce((a, b) => (b.duty > a.duty ? b : a)), slow = rpmAt(f.samples, low.duty), fast = rpmAt(f.samples, high.duty);
  return high.duty - low.duty >= MOVED && !!slow && !!fast && Math.abs(fast - slow) < fast * STAYED;
}
const mode: Rule = {
  id: "fan.mode",
  advise(l): Advice | null {
    if (l.input.pc.kind === "laptop") return null;
    const stuck = fansIn(l).find(ignores);
    if (!stuck) return null;
    const name = stuck.name.replace("#", ""), rpm = Math.round(median(stuck.samples.map((s) => s.rpm)));
    return {
      id: "fan.mode", part: "fans", title: "Fan ignores its setting", order: ORDER.big, state: "try",
      set: [{ what: `${name}'s header`, to: "DC", where: whereOf(l) }], gain: "The board can slow it", risk: "low", why: `It stays at ${rpm.toLocaleString("en-US")} rpm whatever the board asks.`,
      steps: ["Look at its plug. Only a 3-pin one needs this.", `Open ${whereOf(l)}.`, `Set ${name} to DC.`],
      test: ["Check the fan still spins.", "No change? It's on a hub or a power cable."], undo: ["Set the header back to PWM."],
      basis: [{ kind: "read", say: "Duty and speed from your log." }, { kind: "maker", say: "MSI: 3-pin plugs run at full speed until DC is ticked.", url: from.msiDc.url }, ...menuBasis(l)],
    };
  },
};

const laptop: Rule = {
  id: "fan.laptop",
  advise: (l) => (l.input.pc.kind === "laptop" && l.units("fans").length ? { id: "fan.laptop", part: "fans", title: "Fan curve", order: ORDER.last, state: "blocked", by: "The laptop runs its own fans", costs: "Its maker's app has the modes", basis: [{ kind: "read", say: "This PC is a laptop." }] } : null),
};

export const fanRules: RuleBook = { sources: from, rules: [curves, follow, pump, mode, laptop] };
