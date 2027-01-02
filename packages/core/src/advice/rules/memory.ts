// Memory: its profile, tighter timings, the next speed up, and what to leave alone.
import { memoryProfile } from "../../biosCard";
import { speedGap } from "../../diagnose";
import { boardMaker, chipsetOf, guideOf, isAmd, menusOf, type Menus } from "../boards";
import { am5, gen12to14, promised, zen2, zen3 } from "../cpus";
import type { Facts } from "../facts";
import { unstable } from "../gate";
import { memorySpeed } from "../../memorySpeed";
import { ORDER, type Advice, type AdviceChange, type Basis, type NonEmpty, type Opens, type Setting } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import { AM5_SYNC, kitOf, memoryTool, triesFor, type Kit } from "../tries";
import type { Tool } from "../tools";
import { gbps, inWords, standardsOf, tick, ticksOf, waitNs, type Timings } from "../timings";
import { oldAm5Bios } from "./bios";

const from = sources({
  intelRam: { url: "https://www.intel.com/content/www/us/en/gaming/resources/overclock-ram.html", what: "XMP on Intel's own PC: 32 to 33 GB/s and 60 ns, then 46 to 48 GB/s and 47 ns. Small steps, a test between each, for a small gain", read: "2026-12-24" },
  memtest86: { url: "https://memtest86.com/tech_execution-time.html", what: "4 passes as it comes, about 2 hours in its example", read: "2026-12-24" },
  rogMemtest: { url: "https://rog.asus.com/articles/memtest-user-guide-for-rog-motherboards/", what: "Only an error free run counts, and a clean one proves only that the test passed", read: "2026-12-24" },
  asusXmp: { url: "https://www.asus.com/us/support/FAQ/1042256", what: "XMP I before XMP Tweaked, which has no guarantee of stability. Don't mix kits", read: "2026-12-24" },
  msi800: { url: "https://download-2.msi.com/archive/mnu_exe/mb/Intel800BIOS_English.pdf", what: "After its retries the board starts with the last memory settings that worked", read: "2026-12-24" },
  mixed: { url: "https://www.intel.com/content/www/us/en/support/articles/000088926.html", what: "Two part numbers on one channel: the speed isn't promised, and the PC may not start", read: "2026-12-24" },
  warranty: { url: "https://www.intel.com/content/www/us/en/products/sku/125903/intel-z370-chipset.html", what: "Past its specifications the warranty may not apply, and data integrity can suffer", read: "2026-12-24" },
  amdWarranty: { url: "https://www.amd.com/en/products/processors/chipsets/am5.html", what: "Overclocked memory voids AMD's warranty, EXPO included, and can lose data", read: "2026-12-24" },
  amdSync: { url: "https://www.tomshardware.com/news/amd-confirms-ddr5-6000-ram-is-the-sweet-spot-for-ryzen-7000-cpus", what: "AMD's Robert Hallock: fabric on Auto, memory and controller 1:1, DDR5-6000 the sweet spot", read: "2026-12-24" },
  ryzen5000: { url: "https://www.tomshardware.com/features/ryzen-5000-ram-guide", what: "Fabric to 1800 MHz on Ryzen 3000 and 2,000 at best on 5000, a heavy latency penalty out of step, Gear Down rounds odd CL up", read: "2026-12-24" },
  gearDown: { url: "https://www.tomshardware.com/news/amd-ryzen-agesa-memory-bios,35012.html", what: "Gear Down is on over DDR4-2667, and 1T can be quicker but is tough to keep", read: "2026-12-24" },
  gears: { url: "https://www.kingston.com/en/blog/pc-performance/what-is-intel-gear-modes", what: "Gear 1 is for DDR4 from 2133 to 3600. DDR5 runs in gear 2 or 4", read: "2026-12-24" },
  samsung: { url: "https://download.semiconductor.samsung.com/resources/data-sheet/DDR4_8Gb_C_die_Unbuffered_DIMM_Rev1.4_Apr.18.pdf", what: "Table 37: refresh times by chip size. Table 6: 1.5 V is the most DDR4 stands", read: "2026-12-24" },
  micron4: { url: "https://e2e.ti.com/cfs-file/__key/communityserver-discussions-components-files/791/40020050_5F00_MT40A256M16LY_2D00_062E-IT_5F00_F.pdf", what: "DDR4: 8,192 refreshes in 64 ms up to 85°C, in 32 ms over it", read: "2026-12-24" },
  micron5: { url: "https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/7969/16gb-ddr5-sdram-dierevd.pdf", what: "DDR5: a refresh every 3.9 µs up to 85°C, every 1.95 µs over it", read: "2026-12-24" },
  z370Pro: { url: "https://manualslib.de/manual/553303/Msi-Z370-A-Pro.html", what: "Z370-A PRO: memory under 1.35 V is suggested to protect the processor. JBAT1 clears the CMOS", read: "2026-12-24" },
  z370Pc: { url: "https://www.bhphotovideo.com/lit_files/380658.pdf", what: "MSI's Z370 PC PRO: short JBAT1 for 5 to 10 seconds to clear the CMOS", read: "2026-12-24" },
  oneStick: { url: "https://www.pcgamer.com/hardware/memory/single-channel-dram-is-bad-news-for-pc-gaming-but-depending-on-what-cpu-you-have-its-not-actually-as-awful-as-you-might-think/", what: "Ryzen 5 5600X, one stick against two in six games: 3 to 16% lower average frame rates", read: "2026-12-24" },
});

const ns = (n: number) => `${n.toFixed(1)} ns`;
const volts = (v: number) => `${v.toFixed(2)} V`;
const read = (say: string): Basis => ({ kind: "read", say });
const math = (say: string): Basis => ({ kind: "math", say });
const maker = (say: string, url: string): Basis => ({ kind: "maker", say, url });
const pct = (a: number, b: number) => Math.round((b / a - 1) * 100);
const desktop = (l: Facts) => l.input.pc.kind === "tower";
/** The kit as made, in a line. */
const listed = (p: Timings) => read(`The stick lists ${p.name}: ${p.mts} at ${inWords(p)}${p.volts ? `, ${volts(p.volts)}` : ""}.`);

// ----- What every memory change shares -----

const TEST_CARD: Opens = { label: "Test memory", change: { kind: "native", op: { name: "memoryTest", when: "nextRestart" } } };
const TESTS: NonEmpty<string> = ["Run Windows' memory test from Rig, 15 to 30 minutes.", "Then MemTest86 from a USB stick: 4 passes, about 2 hours.", "One error is a fail. Go back a step."];
const TEST_BASIS: Basis = maker("MemTest86: 4 passes took 2 hours in its example.", from.memtest86.url);

/** The way back, with what this board's own manual says about clearing the CMOS. */
function back(l: Facts, first: string): NonEmpty<string> {
  const jumper = /Z370-A PRO/i.test(l.text("motherboard.model") ?? "");
  return [
    first, "Black screen? Turn it off and on a few times.",
    jumper ? "Still black? Unplug it and short JBAT1 for 5 to 10 seconds." : "Still black? Clear the CMOS, as the board's manual shows.",
    l.input.pc.optane?.mode === "raid" ? "Clearing resets every BIOS setting. Note the SATA mode, or Windows won't start." : "Clearing resets every BIOS setting, so note yours first.",
  ];
}
const jumperBasis = (l: Facts): Basis[] => (/Z370-A PRO/i.test(l.text("motherboard.model") ?? "") ? [maker("MSI's Z370 manual: short JBAT1 for 5 to 10 seconds.", from.z370Pc.url)] : []);
const retrain = (m: Menus | null) => (m?.quick ? [`Turn ${m.quick} off while you test.`] : []);

// ----- Put right first -----

const memoryErrors: Rule = {
  id: "mem.unstable",
  advise(l) {
    const bad = unstable(l), kit = kitOf(l);
    if (!bad || !kit) return null;
    const seen = bad.failed ? "Test found errors" : `${bad.crashes} memory ${bad.crashes === 1 ? "crash" : "crashes"} this month`;
    const profile = l.yes("ram.fast") === true, by = profile ? undefined : memorySpeed(l.input.pc.units), hand = by?.overclocked ? by : undefined, m = menusOf(l);
    return {
      id: "mem.unstable", part: "ram", state: "careful", order: ORDER.safety,
      title: "Fix memory errors first",
      set: [profile ? { what: kit.word, now: `On, ${seen.toLowerCase()}`, to: "Off", ...(m?.profile ? { where: m.profile } : {}) }
        : hand ? { what: "Memory speed, timings and voltage", now: `${hand.now} MT/s, rated ${hand.rated!.mts}`, to: "Auto, all three", ...(m?.speed ? { where: m.speed } : {}) } : { what: "Memory", now: seen, to: "Test one stick at a time" }],
      gain: "Fewer crashes, safer files", risk: "none",
      why: "Every other memory setting waits until this is clean.",
      steps: [...(profile ? [`Turn ${kit.word} off in BIOS setup.`] : hand ? ["Set all three back to Auto in BIOS setup."] : []), "Run the memory test.", "Still fails? Test one stick at a time.", "The stick that fails alone is the bad one."],
      test: ["A clean memory test, then a week without crashes."], undo: [profile ? `Turn ${kit.word} back on after a clean week.` : hand ? "After a clean week, set a lower speed than before." : "Put the good sticks back."],
      basis: [read(bad.failed ? "Windows' memory test logged errors." : `Windows logged ${seen}.`), maker("ASUS: only an error free run is acceptable.", from.rogMemtest.url)],
      opens: TEST_CARD,
    };
  },
};

/** 85 °C is where DDR4 and DDR5 chips ask for twice the refreshes. */
const HOT_STICK = 85;
const heat: Rule = {
  id: "mem.heat",
  advise(l) {
    const temps = (l.input.pc.readings ?? []).filter((r) => r.part === "ram" && r.type === "temperature" && /^DIMM #\d+$/.test(r.name) && r.value != null).map((r) => r.value!);
    const top = Math.max(0, ...temps), five = l.text("ram.type") === "DDR5";
    if (top < HOT_STICK) return null;
    return {
      id: "mem.heat", part: "ram", state: "careful", order: ORDER.safety + 1,
      title: "Cool the memory",
      set: [{ what: "Hottest stick", now: `${Math.round(top)}°C`, to: `Under ${HOT_STICK}°C` }],
      gain: "Half the refreshes", risk: "none", why: `Over ${HOT_STICK}°C memory has to refresh twice as often.`,
      steps: ["Point a case fan at the sticks.", "Give them air before you tune them."], test: ["Look at the sticks' heat in Sensors while you play."], undo: ["Nothing to undo."],
      basis: [read(`A stick reads ${Math.round(top)}°C.`), maker(five ? "Micron: every 3.9 µs, then 1.95 µs over 85°C." : "Micron: 64 ms, then 32 ms over 85°C.", (five ? from.micron5 : from.micron4).url)],
    };
  },
};

/** The most DDR4 stands. Under it nothing is Rig's to lower: a kit overclocked by hand needs more than its label says, and less voltage at the same speed loses data. */
const DDR4_MOST = 1.5;
const overVolts: Rule = {
  id: "mem.volts",
  advise(l) {
    const kit = kitOf(l), v = l.number("ram.voltage"), most = kit?.best?.volts;
    if (!kit || v === undefined || !desktop(l)) return null;
    const m = menusOf(l), limit: Basis = maker("Samsung: DDR4 stands 1.5 V at the very most.", from.samsung.url);
    if (l.text("ram.type") === "DDR4" && v > DDR4_MOST + 0.03) return {
      id: "mem.volts", part: "ram", state: "careful", order: ORDER.safety + 2,
      title: "Memory voltage past its limit",
      set: [{ what: "Memory speed and voltage", now: volts(v), to: "Auto, both together", ...(m?.speed ? { where: m.speed } : {}) }],
      gain: "Safer for the chips", risk: "low", why: "Never lower the voltage alone. The speed comes down with it.",
      steps: ["Back up your files.", "Set speed, timings and voltage back to Auto."], test: TESTS, undo: ["Load your saved BIOS profile."],
      basis: [read(`The board reports ${volts(v)}.`), limit],
    };
    if (!kit.on || !kit.best || most === undefined || Math.abs(v - most) > 0.03) return null;
    return {
      id: "mem.volts", part: "ram", state: "right", order: ORDER.last,
      title: "Leave voltage alone", is: `${volts(v)}, as ${kit.word} asks`, why: "Unstable? Go down in speed, not up in voltage.",
      basis: [read(`The board reports ${volts(v)}.`), listed(kit.best), ...(kit.best.ddr === 4 ? [limit] : [])],
    };
  },
};

// ----- The profile -----

const profile: Rule = {
  id: "mem.profile", tunes: true,
  advise(l) {
    const kit = kitOf(l), p = kit?.best;
    if (!kit || !p || !kit.mts || !desktop(l)) return null;
    const { mts, bits } = kit, board = chipsetOf(l), spec = promised(l), m = menusOf(l);
    const move = bits ? [math(`${gbps(mts, bits).toFixed(1)} -> ${gbps(p.mts, bits).toFixed(1)} GB/s at most.`)] : [];
    if (kit.on) {
      const slow = standardsOf(kit.sticks[0])[0];
      return {
        id: "mem.profile", part: "ram", state: "right", order: ORDER.big, title: `${kit.word} is on`, is: `${p.mts} MT/s, as sold`,
        basis: [listed(p), ...(slow && bits ? [math(`Off, it would run at ${slow.mts}: ${gbps(slow.mts, bits).toFixed(0)} GB/s, not ${gbps(p.mts, bits).toFixed(0)}.`)] : [])],
      };
    }
    if (mts >= p.mts * 0.98) return null;
    if (board?.can && !board.can.memory && !spec) return null;
    if (board?.can && !board.can.memory && spec && p.mts > spec.mts) return mts < spec.mts * 0.98 ? null : {
      id: "mem.profile", part: "ram", state: "blocked", order: ORDER.big, title: "Board caps memory speed",
      by: `${board.name}: ${spec.mts} MT/s at most`, costs: `${pct(p.mts, spec.mts)}% bandwidth against the kit's ${p.mts}`,
      basis: [listed(p), maker(`${spec.by} lists no memory overclocking for the ${board.name}.`, board.can.url)],
    };
    const off = l.yes("ram.fast") === false, plain = standardsOf(kit.sticks[0]).find((s) => Math.abs(s.mts - mts) < 50);
    const lower = kit.doubled ? [5600, 5200, 4800, 3600, 3200, 2933, 2666].filter((s) => s < p.mts && s > mts && (p.ddr === 5) === (s >= 3600)).slice(0, 3) : [];
    return {
      id: "mem.profile", part: "ram", state: "try", order: ORDER.big, title: off ? `Turn on ${kit.word}` : `Load ${kit.word} again`,
      set: [{ what: "Memory speed", now: `${mts} MT/s`, to: `${p.name}, ${p.mts} MT/s`, ...(m?.profile ? { where: m.profile } : {}) }],
      gain: `+${pct(mts, p.mts)}% bandwidth`, risk: "files",
      why: off ? (plain ? `First wait ${ns(waitNs(plain))} -> ${ns(waitNs(p))}. Most in games the processor holds back.` : "Most in games the processor holds back.") : "Boards drop back after a few failed starts.",
      steps: [
        ...(oldAm5Bios(l) ? ["Update the BIOS first."] : []), "Back up your files.", "Restart into BIOS setup.",
        boardMaker(l) === "ASUS" && kit.word === "XMP" ? "Pick XMP I, not XMP Tweaked." : `Pick ${p.name}. Leave the rest on Auto.`,
        ...(lower.length ? [`Won't start with ${kit.sticks.length} sticks? Try ${lower.join(", then ")}.`] : []),
      ],
      test: TESTS, undo: back(l, `Turn ${kit.word} off in BIOS setup.`),
      basis: [listed(p), ...move, ...(off ? [] : [maker("MSI: it starts with the last settings that worked.", from.msi800.url)]), maker("Intel measured 32 -> 46 GB/s, 60 -> 47 ns.", from.intelRam.url), ...guideOf(m)],
      opens: TEST_CARD, ...withTool(memoryTool(l, "profile")),
    };
  },
};

/** Without the stick's own chip, which takes admin rights: from the speed its part number is sold at. */
const profileByName: Rule = {
  id: "mem.profile", tunes: true,
  advise(l) {
    const kit = kitOf(l), gap = kit && !kit.best ? speedGap(kit.sticks.map((s) => ({ speedMhz: kit.mts, partNumber: l.text("ram.part", s) }))) : null, m = menusOf(l), board = chipsetOf(l)?.can;
    if (!gap || !desktop(l) || (board && !board.memory)) return null;
    const word = memoryProfile(isAmd(l) ? "AMD" : "Intel");
    return {
      id: "mem.profile", part: "ram", state: "try", order: ORDER.big, title: `Turn on ${word}`,
      set: [{ what: "Memory speed", now: `${gap.running} MT/s`, to: `${gap.rated} MT/s`, ...(m?.profile ? { where: m.profile } : {}) }],
      gain: `+${pct(gap.running, gap.rated)}% bandwidth`, risk: "files", why: "Most in games the processor holds back.",
      steps: [...(oldAm5Bios(l) ? ["Update the BIOS first."] : []), "Back up your files.", "Restart into BIOS setup.", `Turn ${word} on. Leave the rest on Auto.`],
      test: TESTS, undo: back(l, `Turn ${word} off in BIOS setup.`),
      basis: [read(`The part number is sold as ${gap.rated} MT/s.`), maker("Intel measured 32 -> 46 GB/s, 60 -> 47 ns.", from.intelRam.url), ...guideOf(m)], opens: TEST_CARD,
    };
  },
};

const pastSpec: Rule = {
  id: "mem.spec",
  advise(l) {
    const kit = kitOf(l), spec = promised(l);
    if (!kit?.mts || !spec || kit.mts <= spec.mts * 1.012 || !desktop(l)) return null;
    const amd = spec.by === "AMD";
    return {
      id: "mem.spec", part: "ram", state: "right", order: ORDER.last, title: "Past the promised speed",
      is: `${kit.mts} MT/s, ${spec.by} promises ${spec.mts}${spec.four ? " with four sticks" : ""}`, why: "Counts as overclocking for the warranty.",
      basis: [spec.url ? maker(`AMD lists ${spec.mts} for four sticks.`, spec.url) : read(`The processor is made for ${l.text("cpu.memory")}.`), maker(amd ? "AMD: memory overclocking voids its warranty." : "Intel: past specification the warranty may not apply.", (amd ? from.amdWarranty : from.warranty).url)],
    };
  },
};

const mixed: Rule = {
  id: "mem.mixed",
  advise: (l) => (l.yes("ram.alike") === false && desktop(l) ? {
    id: "mem.mixed", part: "ram", state: "blocked", order: ORDER.big, title: "Mixed sticks, no tuning", by: "The sticks aren't one kit",
    costs: "All run at the slowest one's speed",
    basis: [read("The sticks' part numbers or sizes differ."), maker("Intel: mixed part numbers may run slower or not start.", from.mixed.url), maker("ASUS: use a kit, don't mix.", from.asusXmp.url)],
  } : null),
};

const channels: Rule = {
  id: "mem.channels",
  advise(l) {
    const kit = kitOf(l), road = l.text("ram.channels");
    if (!kit || !road || !desktop(l)) return null;
    const test: Basis = { kind: "test", say: "PC Gamer, Ryzen 5 5600X: 3 to 16% lower frame rates on one.", url: from.oneStick.url };
    if (!/^Single/.test(road)) return kit.doubled || !/^Dual/.test(road) ? null : { id: "mem.channels", part: "ram", state: "right", order: ORDER.small, title: "Both channels in use", is: "One stick on each", basis: [read(`${road}.`)] };
    if (kit.sticks.length === 1) return { id: "mem.channels", part: "ram", state: "blocked", order: ORDER.small, title: "Half the memory road", by: "Only one stick", costs: "Half the bandwidth", basis: [read(`${road}.`), test] };
    return {
      id: "mem.channels", part: "ram", state: "try", order: ORDER.big - 1, title: "Use both channels",
      set: [{ what: "Sticks", now: "On one channel", to: "One on each channel" }], gain: "Twice the bandwidth", risk: "low",
      steps: ["Turn the PC off and unplug it.", "Move one stick to the other channel. The board's manual shows which slots."], test: ["Rig says Dual channel after the restart."], undo: ["Move the stick back."],
      basis: [read(`${road}.`), test],
    };
  },
};

// ----- Going further -----

const withTool = (tool: Tool | undefined) => (tool ? { tool } : {});
/** What a try changes on the page: the four figures, and the voltage that stays. */
const further = (l: Facts, kit: Kit, id: string, title: string, set: [Setting, ...Setting[]], gain: string, order: number, steps: string[], why: string, sum: Basis[], tool: Tool | undefined): AdviceChange => {
  const m = menusOf(l), p = kit.best!;
  return {
    id, part: "ram", state: "try", order, title, gain, risk: "files", why,
    set: [...set, ...(p.volts ? [{ what: "Voltage", to: `${volts(p.volts)}, no change` }] : [])],
    steps: ["Back up your files.", ...steps, ...retrain(m)],
    test: TESTS, undo: back(l, `Load ${kit.word} again in BIOS setup.`),
    basis: [listed(p), ...sum, maker("Intel: small steps, with a test between.", from.intelRam.url), TEST_BASIS, ...guideOf(m), ...jumperBasis(l)],
    opens: TEST_CARD, ...withTool(tool),
  };
};

/** Tightening starts from the timings in use. Rig can't read those, and the profile's are only what the board was asked for, so the person says what CPU-Z or the BIOS shows. */
const unread: Rule = {
  id: "mem.timings", tunes: true,
  advise(l) {
    const kit = kitOf(l);
    if (!kit?.on || kit.read || !kit.alike || !desktop(l) || !chipsetOf(l)?.can?.memory) return null;
    if (l.input.ramTimings) return {
      id: "mem.timings", part: "ram", state: "waiting", order: ORDER.fine, title: "Tighter timings", need: `Not the profile's ${inWords(kit.best!)}, so no tested start`,
      basis: [read(`The profile lists ${inWords(kit.best!)}.`), maker("Intel: small steps, with a test between.", from.intelRam.url)],
    };
    return {
      id: "mem.timings", part: "ram", state: "waiting", order: ORDER.fine, title: "Tighter timings", need: "Type the timings in use",
      basis: [read("They're kept in the processor's memory controller."), maker("Intel: small steps, with a test between.", from.intelRam.url)],
    };
  },
};

const tighter: Rule = {
  id: "mem.tighter", tunes: true,
  advise(l) {
    const kit = kitOf(l), p = kit?.best, tries = triesFor(l), one = tries.find((t) => t.id === "tighter")?.timings, two = tries.find((t) => t.id === "tightest")?.timings;
    if (!kit || !p || !one) return null;
    const where = menusOf(l)?.timings, first = (t: Timings) => ((t.rp + t.rcd + t.cl) * tick(t.mts)).toFixed(1);
    const rounded = isAmd(l) && p.ddr === 4 && p.cl % 2 === 1 && two && !/^[12]T$/.test(l.text("ram.cr") ?? "");
    return further(l, kit, "mem.tighter", "Tighter timings",
      [{ what: "Timings", now: inWords(p), to: inWords(one), ...(where ? { where } : {}) }, ...(two ? [{ what: "If that passes", to: inWords(two) }] : [])],
      `First data ${first(p)} -> ${first(one)} ns`, ORDER.fine,
      [`Set tRC to ${one.rc}. Leave the rest on Auto.`, "One change, then a test, then the next."], rounded ? `With Gear Down on, CL${p.cl} runs as ${p.cl + 1}.` : "Same speed. Games rarely show it.",
      [math(`(tRP + tRCD + CL) x 2000 / ${p.mts}: ${first(p)} -> ${first(one)} ns.`), ...(rounded ? [{ kind: "test" as const, say: "Tom's Hardware: Gear Down rounds an odd CL up.", url: from.ryzen5000.url }] : [])], memoryTool(l, "tighter"));
  },
};

const faster: Rule = {
  id: "mem.faster", tunes: true,
  advise(l) {
    const kit = kitOf(l), p = kit?.best, t = triesFor(l).find((x) => x.id === "faster")?.timings, m = menusOf(l);
    if (!kit || !p || !t) return null;
    const same = Math.abs(waitNs(t) - waitNs(p)) < 0.15;
    return further(l, kit, "mem.faster", "One speed up",
      [{ what: "Speed", now: `${p.mts}`, to: `${t.mts} MT/s`, ...(m?.speed ? { where: m.speed } : {}) }, { what: "Timings", now: inWords(p), to: inWords(t), ...(m?.timings ? { where: m.timings } : {}) }],
      `+${pct(p.mts, t.mts)}% bandwidth${same ? ", same wait" : ""}`, ORDER.fine + 1,
      [`Set tRC to ${t.rc}${t.rfc ? ` and tRFC to ${t.rfc}` : ""}.`, "Won't start? That's this kit's limit."], "A place to start, not a promise.",
      [math(`${p.name}'s own times, counted in ${t.mts} MT/s ticks.`), ...(isAmd(l) && p.ddr === 4 ? [{ kind: "test" as const, say: "Tom's Hardware: Ryzen's fabric keeps up to about here.", url: from.ryzen5000.url }] : [])], memoryTool(l, "faster"));
  },
};

/** UCLK at half the memory clock, from the sensors on Ryzens whose table the sensor library knows. */
const sync: Rule = {
  id: "mem.sync", tunes: true,
  advise(l) {
    const mts = l.number("ram.speed"), uclk = l.reading("cpu.clock.uncore"), m = menusOf(l);
    if (!mts || !uclk || !isAmd(l) || !desktop(l) || !(am5(l) || zen2(l) || zen3(l))) return null;
    const clock = mts / 2, five = am5(l), saw = read(`Memory ${Math.round(clock)} MHz, its controller ${Math.round(uclk)} MHz.`);
    const page: Basis = five ? { kind: "maker", say: "AMD, through Tom's Hardware: fabric Auto, memory 1:1.", url: from.amdSync.url } : { kind: "test", say: "Tom's Hardware: a heavy latency penalty out of step.", url: from.ryzen5000.url };
    if (Math.abs(uclk / clock - 1) < 0.04) return { id: "mem.sync", part: "ram", state: "right", order: ORDER.small, title: "Controller keeps up", is: `1:1 at ${Math.round(clock)} MHz`, basis: [saw, page] };
    if (Math.abs(uclk / clock - 0.5) > 0.04) return null;
    const top = five ? AM5_SYNC : zen3(l) ? 3800 : 3600, down = mts > top * 1.012 ? (five ? AM5_SYNC : 3600) : undefined;
    return {
      id: "mem.sync", part: "ram", state: "try", order: ORDER.big + 1, title: "Run controller 1:1",
      set: [{ what: "UCLK", now: "Half the memory clock", to: "UCLK=MEMCLK", ...(m?.uclk ? { where: m.uclk } : {}) }, ...(down ? [{ what: "Memory speed", now: `${mts}`, to: `${down} MT/s, timings on Auto` }] : [])],
      gain: "Quicker answers from memory", risk: "files", why: "The controller runs at half the memory's clock.",
      steps: ["Back up your files.", ...(down ? [`Lower the memory to ${down} MT/s first, timings on Auto.`] : []), "Leave the fabric clock (FCLK) on Auto."], test: TESTS, undo: back(l, "Set UCLK back to Auto."), basis: [saw, page, ...guideOf(m)], opens: TEST_CARD,
    };
  },
};

const gear: Rule = {
  id: "mem.gear", tunes: true,
  advise(l) {
    const mts = l.number("ram.speed"), m = menusOf(l);
    if (!gen12to14(l) || l.text("ram.type") !== "DDR4" || !mts || mts > 3600 * 1.012 || !desktop(l)) return null;
    return {
      id: "mem.gear", part: "ram", state: "try", order: ORDER.small, title: "Check for gear 1",
      set: [{ what: "Memory gear", to: "Gear 1 (1:1)", ...(m?.gear ? { where: m.gear } : {}) }], gain: "Quicker answers from memory", risk: "files",
      why: "Rig can't read the gear on this processor.", steps: ["Back up your files.", "Look in BIOS setup. Boards pick one themselves.", "On gear 2? Set gear 1."], test: TESTS, undo: back(l, "Set it back to Auto."),
      basis: [read(`DDR4 at ${mts} MT/s.`), maker("Kingston: gear 1 is for DDR4 up to 3600.", from.gears.url), ...guideOf(m)], opens: TEST_CARD,
    };
  },
};

const commandRate: Rule = {
  id: "mem.cr", tunes: true,
  advise: (l) => (l.text("ram.cr") !== "2T" || kitOf(l)?.doubled !== false || !desktop(l) ? null : {
    id: "mem.cr", part: "ram", state: "try", order: ORDER.last, title: "Try command rate 1T",
    set: [{ what: "Command rate", now: "2T", to: "1T", ...(menusOf(l)?.timings ? { where: menusOf(l)!.timings } : {}) }], gain: "Hardly noticeable", risk: "files", why: "Last of all, after everything else passes.",
    steps: ["Back up your files.", "Set only this, then test."], test: TESTS, undo: back(l, "Set it back to Auto."),
    basis: [read("The board runs 2T."), { kind: "test", say: "Tom's Hardware: 1T is quicker but hard to keep.", url: from.gearDown.url }], opens: TEST_CARD,
  }),
};

// ----- Best left alone -----

/** Refresh times by chip size, in ns: they give Samsung's figures in ticks at every speed. */
export const REFRESH_NS: Record<string, number> = { "4 Gbit": 260, "8 Gbit": 350, "16 Gbit": 550 };
/** DDR4 and DDR5 up to 85°C, in ns. */
const REFRESH_EVERY = { 4: 7812.5, 5: 3900 } as const;

const refresh: Rule = {
  id: "mem.refresh",
  advise(l) {
    const kit = kitOf(l), p = kit?.best;
    if (!kit?.on || !p || !desktop(l)) return null;
    const out: Advice[] = [], size = l.text("ram.die", kit.sticks[0]) ?? "", standard = p.ddr === 4 ? REFRESH_NS[size] : undefined;
    const five = p.ddr === 5, every = REFRESH_EVERY[p.ddr], busy = p.rfc ? (p.rfc * tick(p.mts)) / every : undefined;
    if (kit.read && standard && p.rfc && p.rfc >= ticksOf(standard, p.mts, 4) && p.rfc * tick(p.mts) < standard * 1.03) out.push({
      id: "mem.trfc", part: "ram", state: "right", order: ORDER.last + 1, title: "Leave tRFC alone", is: `${p.rfc}, standard for ${size} chips`,
      basis: [listed(p), maker(`Samsung's table comes to ${standard} ns for ${size} chips.`, from.samsung.url)],
    });
    out.push({
      id: "mem.trefi", part: "ram", state: "right", order: ORDER.last + 2, title: "Leave tREFI on Auto", is: `Standard is ${five ? "3.9" : "7.8"} µs`,
      why: busy ? `Doubling it frees ${(busy * 50).toFixed(0)}% at most and risks your files.` : "Stretching it risks your files.",
      basis: [maker(five ? "Micron: a refresh every 3.9 µs up to 85°C." : "Micron: 8,192 refreshes in 64 ms up to 85°C.", (five ? from.micron5 : from.micron4).url), ...(busy ? [math(`Refreshing takes ${(busy * 100).toFixed(1)}% of its time now.`)] : [])],
    });
    return out;
  },
};

export const memoryRules: RuleBook = { sources: from, rules: [memoryErrors, heat, overVolts, mixed, channels, profile, profileByName, sync, gear, unread, tighter, faster, commandRate, pastSpec, refresh] };
