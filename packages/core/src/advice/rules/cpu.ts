// The processor: what its maker lets you change, its power limits, and the settings that hold it back.
import { chipsetOf, guideOf, isAmd, menusOf } from "../boards";
import { arrow, closedX3d, cpuName, gen12to14, lastLoadRun, roomLeft, runsHot, zen3 } from "../cpus";
import type { Facts } from "../facts";
import { ORDER, type AdviceChange, type Basis, type NonEmpty, type Opens } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";

const from = sources({
  vmin: { url: "https://www.intel.com/content/www/us/en/support/articles/000102331/processors.html", what: "Microcode 0x12F or later, Intel Default Settings, two years more warranty for eligible ones", read: "2026-12-24" },
  unlocked: { url: "https://www.intel.com/content/www/us/en/support/articles/000097808/processors/intel-core-processors.html", what: "Overclocking needs a K or X processor, a Z or X board and enough cooling", read: "2026-12-24" },
  uvp: { url: "https://www.intel.com/content/www/us/en/support/articles/000094219/processors.html", what: "Undervolt Protection is on as made. Only some K and X processors on Z and X boards can turn it off, and Intel advises against it", read: "2026-12-24" },
  gen14: { url: "https://cdrdv2-public.intel.com/787258/Intel%20Core%20Desktop%20Processors%2014th%20gen%20Quick%20Reference%20Guide.pdf", what: "Base and maximum turbo power: 125 and 253 W for the 14900K and 14700K, 125 and 181 W for the 14600K", read: "2026-12-24" },
  msiDefaults: { url: "https://www.msi.com/blog/improving-stability-of-13th-14th-gen-intel-core-processors-with-intel-default-settings", what: "The cooler type asked at the first start, later CPU Cooler Tuning. The others may reduce stability", read: "2026-12-24" },
  curve: { url: "https://www.tomshardware.com/pc-components/cpus/how-to-use-precision-boost-overdrive-and-curve-optimizer-to-improve-ryzen-cpu-performance", what: "Start at negative 10 on all cores, go lower gradually, back up on a crash, test long. A small margin faster", read: "2026-12-24" },
  curveFaq: { url: "https://www.amd.com/content/dam/amd/en/documents/products/software-tools/faq-curve-optimizer.pdf", what: "For desktop Ryzen 5000. Values are a starting point and can be unstable", read: "2026-12-24" },
  master: { url: "https://docs.amd.com/r/en-US/68886-ryzen-master-user-guide/CPU", what: "PBO runs the processor past its default limits, up to the board's", read: "2026-12-24" },
  x3d: { url: "https://www.thefpsreview.com/2023/01/25/amd-clarifies-ryzen-7000x3d-series-overclocking-features", what: "AMD: the 5800X3D is open for memory and fabric only. The 7000X3D adds PBO and Curve Optimizer", read: "2026-12-24" },
  zen4: { url: "https://www.amd.com/en/products/processors/desktops/ryzen/7000-series/amd-ryzen-7-7800x3d.html", what: "7800X3D: PBO and Curve Optimizer", read: "2026-12-24" },
  zen5: { url: "https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-7-9800x3d.html", what: "9800X3D: unlocked, with PBO and Curve Optimizer", read: "2026-12-24" },
  smt: { url: "https://www.techspot.com/review/1882-ryzen-9-smt-on-vs-off/", what: "Ryzen 9 3900X, 36 games: 1% slower on average with SMT on, 1% better lows", read: "2026-12-24" },
  vbs: { url: "https://www.tomshardware.com/news/windows-vbs-harms-performance-rtx-4090", what: "i9-13900K and RTX 4090: VBS off was up to 5% faster, 2% at 4K", read: "2026-12-24" },
});

const read = (say: string): Basis => ({ kind: "read", say });
const maker = (say: string, url: string): Basis => ({ kind: "maker", say, url });
const desktop = (l: Facts) => l.input.pc.kind === "tower";
const LOAD_TEST: Opens = { label: "Test the processor", go: "test" };
const BIOS: Opens = { label: "Open the BIOS page", go: "pc", part: "motherboard", tab: "bios" };
const AUTO: NonEmpty<string> = ["Set it back to Auto in BIOS setup."];
/** For what can keep the PC from starting. */
const WONT_START = ["Black screen? Turn it off and on a few times.", "Still black? Clear the CMOS, as the board's manual shows.", "Clearing resets every BIOS setting, so note yours first."];
/** Rig's own choice of how much room heat needs before more power is worth asking for, °C. */
const ROOM = 15;

const vmin: Rule = {
  id: "cpu.vmin",
  advise(l) {
    const fix = l.text("cpu.vminFix"), now = l.text("cpu.microcode");
    if (!fix || !now) return null;
    const basis: NonEmpty<Basis> = [read(`Microcode ${now}.`), maker("Intel: run microcode 0x12F or later.", from.vmin.url)];
    if (!fix.startsWith("Missing")) return { id: "cpu.vmin", part: "cpu", state: "right", order: ORDER.small, title: "Intel's wear fix", is: `In, microcode ${now}`, basis };
    return {
      id: "cpu.vmin", part: "cpu", state: "careful", order: ORDER.safety, title: "Update the BIOS first",
      set: [{ what: "Microcode", now, to: "0x12F or later" }], gain: "Stops wear from high voltage", risk: "low", why: "Too much voltage can wear this processor out for good.",
      steps: ["Get the newest BIOS from the board maker's page.", "Write down your BIOS settings. An update resets them.", "Update, and don't cut the power.", "Then pick Intel Default Settings.", "Already crashing? Ask Intel about its longer warranty."],
      test: ["Rig shows the new microcode after the restart."], undo: ["Don't go back to the old BIOS."], basis, opens: BIOS,
    };
  },
};

/** A board that gives a 13th or 14th Gen processor more than its maximum turbo power for as long as it likes. */
const defaults: Rule = {
  id: "cpu.defaults",
  advise(l) {
    const pl1 = l.number("cpu.pl1"), most = l.number("cpu.maxTurboPower"), tdp = l.number("cpu.tdp"), m = menusOf(l);
    if (!l.text("cpu.vminFix")?.startsWith("In") || !pl1 || !most || !tdp || pl1 <= most * 1.03) return null;
    return {
      id: "cpu.defaults", part: "cpu", state: "try", order: ORDER.big, title: "Use Intel's own limits",
      set: [{ what: "BIOS preset", now: `${pl1 > 1000 ? "No limit" : `${pl1} W all day`}`, to: "Intel Default Settings", ...(m?.maker === "MSI" ? { where: "CPU Cooler Tuning" } : {}) }],
      gain: "Cooler, less wear", risk: "none", why: "Intel asks for its default settings on these models.",
      steps: ["Open BIOS setup and pick Intel Default Settings.", "Turn XMP on again after, if it went off."], test: ["Rig's sheet shows the new power limits.", "Run Rig's processor test for 5 minutes."], undo: ["Pick the board's own preset again."],
      basis: [read(`Long power limit ${pl1} W, Intel's most is ${most} W.`), maker("Intel: keep to the Intel Default Settings.", from.vmin.url), ...(m?.maker === "MSI" ? [maker("MSI: other presets may be less stable.", from.msiDefaults.url)] : [])], opens: LOAD_TEST,
    };
  },
};

const power: Rule = {
  id: "cpu.power", tunes: true,
  advise(l) {
    const pl1 = l.number("cpu.pl1"), tdp = l.number("cpu.tdp"), limit = l.number("cpu.tjmax"), bus = l.number("cpu.busMhz") ?? 100;
    // "47x with 1 core, 43x with 5 to 8": the last is every core busy.
    const all = Number(/(\d+)x[^,]*$/.exec(l.text("cpu.turboRatios") ?? "")?.[1]) * bus;
    if (isAmd(l) || !desktop(l) || !pl1 || !tdp || !limit || !(all > 0) || pl1 > tdp * 1.03 || runsHot(l)) return null;
    const run = lastLoadRun(l), rated = read(`Long power limit ${pl1} W, ${(all / 1000).toFixed(1)} GHz with every core busy.`);
    if (!run) return { id: "cpu.power", part: "cpu", state: "waiting", order: ORDER.small, title: "Room for more power", need: "Run Rig's processor test for 5 minutes", why: "It shows whether the power limit holds it back.", basis: [rated], opens: LOAD_TEST };
    const measured = read(`In Rig's test: ${(run.clock / 1000).toFixed(1)} GHz, ${Math.round(run.watts)} W, ${Math.round(run.temp)}°C.`), slow = run.clock < all * 0.98, atLimit = run.watts >= pl1 * 0.97;
    if (!slow || !atLimit) return { id: "cpu.power", part: "cpu", state: "right", order: ORDER.small, title: "Power limit is fine", is: `${pl1} W, not holding it back`, basis: [measured, rated] };
    if (run.temp > limit - ROOM) return { id: "cpu.power", part: "cpu", state: "blocked", order: ORDER.small, title: "No more power yet", by: `Heat: ${Math.round(run.temp)}°C at ${pl1} W`, basis: [measured, rated] };
    const m = menusOf(l);
    return {
      id: "cpu.power", part: "cpu", state: "try", order: ORDER.small, title: "Raise the power limit",
      set: [{ what: "Long power limit", now: `${pl1} W`, to: `${pl1 + 10} W, then 10 W more`, ...(m?.power ? { where: m.power } : {}) }],
      gain: `+${Math.round((all / run.clock - 1) * 100)}% at most, long work`, risk: "heat", why: `It drops to ${(run.clock / 1000).toFixed(1)} of ${(all / 1000).toFixed(1)} GHz to stay in ${pl1} W.`,
      steps: ["Raise it 10 W at a time.", `Stop when the clock stops rising, or at ${limit - ROOM}°C.`, "Games rarely reach this limit."], test: ["Run Rig's processor test for 5 minutes, before and after."], undo: AUTO,
      basis: [measured, rated, { kind: "math", say: `${(all / 1000).toFixed(1)} / ${(run.clock / 1000).toFixed(1)} GHz.` }, ...guideOf(m)], opens: LOAD_TEST,
    };
  },
};

/** A board that lets it use far more than its maker's figure, on a processor that gets hot. 1.5 times is Rig's choice. */
const cap: Rule = {
  id: "cpu.cap",
  advise(l) {
    const pl1 = l.number("cpu.pl1"), tdp = l.number("cpu.tdp"), most = l.number("cpu.maxTurboPower"), left = roomLeft(l), m = menusOf(l);
    if (!pl1 || !tdp || !desktop(l) || pl1 < tdp * 1.5 || !runsHot(l) || left === undefined || (most && l.text("cpu.vminFix"))) return null;
    const to = most && most < pl1 ? most : tdp;
    return {
      id: "cpu.cap", part: "cpu", state: "try", order: ORDER.small, title: "Cap its power",
      set: [{ what: "Long power limit", now: pl1 > 1000 ? "No limit" : `${pl1} W`, to: `${to} W`, ...(m?.power ? { where: m.power } : {}) }], gain: "Cooler and quieter", risk: "none", why: "Long full loads run slower. Games hardly change.",
      steps: ["Clean the cooler first. Dust is the usual cause.", `Set the long limit to ${to} W.`], test: ["Run Rig's processor test for 5 minutes, before and after."], undo: AUTO,
      basis: [read(`${pl1} W allowed, made for ${tdp} W.`), read(`${left}°C from its limit at its hottest this week.`), ...guideOf(m)], opens: LOAD_TEST,
    };
  },
};

const clock: Rule = {
  id: "cpu.clock", tunes: true,
  advise(l) {
    const state = l.text("cpu.unlocked"), board = chipsetOf(l), name = cpuName(l);
    if (isAmd(l) || !state || !desktop(l)) return null;
    const rule = maker("Intel: it takes a K or X processor and a Z board.", from.unlocked.url), blocked = (by: string, why?: string) => ({ id: "cpu.clock", part: "cpu" as const, state: "blocked" as const, order: ORDER.fine, title: "Can't raise its clock", by, ...(why ? { why } : {}), basis: [read(`${state}.`), rule] satisfies NonEmpty<Basis> });
    if (state === "Multiplier locked") return blocked(`The ${name} is locked`, board?.can?.cpu ? `Only a K model gets more from the ${board.name}.` : undefined);
    if (board?.can && !board.can.cpu) return blocked(`${board.name} allows ${board.can.memory ? "memory only" : "no overclocking"}`);
    const top = Number(/(\d+)x[^,]*$/.exec(l.text("cpu.turboRatios") ?? "")?.[1]);
    // More clock is more heat, so only with a week of readings that shows the room for it.
    if (!board?.can || !(top > 0) || (roomLeft(l) ?? 0) < ROOM) return null;
    return {
      id: "cpu.clock", part: "cpu", state: "try", order: ORDER.last, title: "Raise the all-core clock",
      set: [{ what: "All cores", now: `${top}x`, to: `${top + 1}x, then test` }], gain: `+${(100 / top).toFixed(1)}% a step`, risk: "crash", why: "Every chip differs, so nobody can name its limit.",
      steps: ["Raise all cores one step at a time.", "Leave the voltage on Auto.", "Stop when it crashes or gets close to its heat limit."], test: ["Run Rig's processor test for 10 minutes.", "Then use it as usual for a day."], undo: [AUTO[0], ...WONT_START],
      basis: [read(`${state}, ${top}x with every core busy.`), rule], opens: LOAD_TEST,
    };
  },
};

/** Desktop Ryzens whose own page or guide lists Curve Optimizer. */
const curves = (l: Facts) => l.text("cpu.codeName")?.startsWith("Vermeer") || /^(Raphael|Granite Ridge)/.test(l.text("cpu.codeName") ?? "");
const curveOptimizer: Rule = {
  id: "cpu.curve", tunes: true,
  advise(l) {
    const board = chipsetOf(l), m = menusOf(l), page = zen3(l) ? from.curveFaq : /^Granite/.test(l.text("cpu.codeName") ?? "") ? from.zen5 : from.zen4;
    if (!curves(l) || !desktop(l)) return null;
    const no = (by: string, basis: Basis) => ({ id: "cpu.curve", part: "cpu" as const, state: "blocked" as const, order: ORDER.fine, title: "No undervolting here", by, basis: [basis] satisfies NonEmpty<Basis> });
    if (closedX3d(l)) return no("AMD opened only its memory", maker("AMD: 5800X3D has memory and fabric only.", from.x3d.url));
    if (board?.can && !board.can.cpu) return no(`${board.name} allows ${board.can.memory ? "memory only" : "no overclocking"}`, maker(`AMD's page: no processor overclocking on ${board.name}.`, board.can.url));
    if (!board?.can) return null;
    return {
      id: "cpu.curve", part: "cpu", state: "try", order: ORDER.small, title: "Undervolt with Curve Optimizer",
      set: [{ what: "Curve Optimizer", to: "All cores, negative 10", ...(m?.curve ? { where: m.curve } : {}) }], gain: "Cooler, slightly faster", risk: "crash", why: "Less voltage at every clock leaves more room to boost.",
      steps: ["Passes? Go a little lower and test again.", "Crash or freeze? Go back up a little.", "Don't tune memory at the same time."], test: ["Run Rig's processor test for 10 minutes.", "Play and use it lightly for a day. Light use can crash too."], undo: ["Set it to 0, or Auto, in BIOS setup.", ...WONT_START],
      basis: [{ kind: "test", say: "Tom's Hardware: start at negative 10, a small margin faster.", url: from.curve.url }, maker("AMD lists Curve Optimizer for this design.", page.url), ...guideOf(m)], opens: LOAD_TEST,
    };
  },
};

const pbo: Rule = {
  id: "cpu.pbo", tunes: true,
  advise(l) {
    const left = roomLeft(l), m = menusOf(l);
    if (!curves(l) || closedX3d(l) || !chipsetOf(l)?.can?.cpu || !desktop(l) || left === undefined || left < ROOM) return null;
    return {
      id: "cpu.pbo", part: "cpu", state: "try", order: ORDER.last, title: "Lift the power limits",
      set: [{ what: "Precision Boost Overdrive", to: "Enabled", ...(m?.pbo ? { where: m.pbo } : {}) }], gain: "Longer boost in heavy work", risk: "heat", why: `It has ${left}°C to spare.`,
      steps: ["Do Curve Optimizer first.", "Then turn this on."], test: ["Run Rig's processor test before and after. Compare clock and heat."], undo: AUTO,
      basis: [read(`${left}°C under its limit at its hottest this week.`), maker("AMD: PBO runs it past its default limits.", from.master.url)], opens: LOAD_TEST,
    };
  },
};

const undervolt: Rule = {
  id: "cpu.undervolt",
  advise(l) {
    if (isAmd(l) || !(gen12to14(l) || arrow(l)) || !desktop(l)) return null;
    const open = l.text("cpu.unlocked") === "Multiplier unlocked" && chipsetOf(l)?.can?.cpu;
    return {
      id: "cpu.undervolt", part: "cpu", state: "blocked", order: ORDER.last, title: "No undervolting in Windows", by: "Intel's Undervolt Protection",
      why: open ? "It can go off here, but Intel advises against it." : "It can't be turned off on this pair.",
      basis: [maker("Intel: on as made, off only on some K processors.", from.uvp.url)],
    };
  },
};

const plain = (a: Pick<AdviceChange, "id" | "title" | "set" | "gain" | "why" | "basis"> & Partial<AdviceChange>): AdviceChange => ({
  part: "cpu", state: "try", order: ORDER.big, risk: "none", steps: ["Turn it on in BIOS setup, then save."], test: ["Rig's sheet says On after the restart."], undo: ["Turn it off again in BIOS setup."], ...a,
});

const boost: Rule = {
  id: "cpu.boost",
  advise(l) {
    const base = l.number("cpu.baseMhz"), top = l.number("cpu.boostMhz"), m = menusOf(l);
    // On Intel "off" can also mean the model has none, which a boost clock over its base rules out.
    if (!l.text("cpu.boostState")?.startsWith("Off") || !base || !top || top <= base) return null;
    return plain({
      id: "cpu.boost", title: "Turn boost on", set: [{ what: isAmd(l) ? "Core Performance Boost" : "Turbo Boost", now: "Off", to: "On", ...(m?.boost ? { where: m.boost } : {}) }], gain: `Up to +${Math.round((top / base - 1) * 100)}% clock`, why: `Off, it never passes ${(base / 1000).toFixed(1)} GHz.`,
      basis: [read(`Boost is off. Made for ${(top / 1000).toFixed(1)} GHz.`), ...guideOf(m)],
    });
  },
};

const shift: Rule = {
  id: "cpu.shift",
  advise(l) {
    const m = menusOf(l);
    // Every 12th to 14th Gen processor has it, so a No is the BIOS's.
    if (!gen12to14(l) || !desktop(l) || !l.text("cpu.speedShift")?.startsWith("No") || !m?.shift) return null;
    return plain({ id: "cpu.shift", order: ORDER.small, title: "Turn Speed Shift on", set: [{ what: "Intel Speed Shift", now: "Off", to: "On", where: m.shift }], gain: "Hardly noticeable", why: "The chip then picks its own clocks, sooner than Windows.", basis: [read("Windows picks the clocks now."), ...guideOf(m)] });
  },
};

const smt: Rule = {
  id: "cpu.smt",
  advise(l) {
    const m = menusOf(l), name = isAmd(l) ? "SMT" : "Hyper-Threading";
    if (!l.text("cpu.smt")?.startsWith("Off")) return null;
    return plain({
      id: "cpu.smt", order: ORDER.small, title: `Turn ${name} on`, set: [{ what: name, now: "Off", to: "On", ...(m?.smt ? { where: m.smt } : {}) }], gain: "Games: 1% either way", why: "Heavy work uses every thread. Leave it off only for one game.",
      basis: [read(`${name} is off.`), { kind: "test", say: "TechSpot, 36 games: 1% lower average, 1% better lows.", url: from.smt.url }],
    });
  },
};

const heat: Rule = {
  id: "cpu.heat",
  advise(l) {
    const left = roomLeft(l);
    if (left === undefined || !desktop(l) || left < ROOM) return null;
    return { id: "cpu.heat", part: "cpu", state: "right", order: ORDER.small, title: "Cooling has room", is: `${left}°C to spare this week`, basis: [read(`Its hottest this week was ${left}°C under its limit.`)] };
  },
};

const memoryIntegrity: Rule = {
  id: "windows.vbs",
  advise: (l) => (l.text("windows.hvci") !== "On" ? null : {
    id: "windows.vbs", part: "windows", state: "right", order: ORDER.last, title: "Keep memory integrity on", is: "On", why: "Costs up to 5% in games, 2% at 4K. Guards against bad drivers.",
    basis: [read("Memory integrity is on."), { kind: "test", say: "Tom's Hardware, 13900K with RTX 4090: up to 5%.", url: from.vbs.url }],
  }),
};

export const cpuRules: RuleBook = { sources: from, rules: [vmin, defaults, boost, smt, shift, curveOptimizer, cap, power, clock, pbo, undervolt, heat, memoryIntegrity] };
