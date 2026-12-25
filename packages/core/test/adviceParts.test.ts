// Tuning advice for the graphics card and the rest, as a person sees it on eight PCs. Readings from the log are invented.
import { describe, expect, it } from "vitest";
import { adviceFor, checkStep, fanCurveFor, fanUse, isChange, lowerLimit, powerNeed, supplyAsked, type Advice, type AdviceInput, type CardVolts, type FanSample, type HistoryPoint, type PCEvent, type UnitFacts } from "../src";
import { displayUnits } from "../src/demo/units/display";
import { batteryUnits } from "../src/demo/units/battery";
import { fansUnits } from "../src/demo/units/fans";
import { networkUnits } from "../src/demo/units/network";
import { ssdUnits } from "../src/demo/units/ssd";
import { adviceLine, adviceProblems } from "./adviceCheck";
import { NOW, week, type Play } from "./fixtures/adviceLog";
import { i713700k, i79700, r5600x } from "./fixtures/units/cpu";
import { gamingScreen, tv } from "./fixtures/units/display";
import { rtx3070, rtx4060Laptop, rx6700xt, uhd630 } from "./fixtures/units/gpu";
import { b550, z370 } from "./fixtures/units/motherboard";
import { jasonFans, jasonNetwork, jasonPsu, jasonSound } from "./fixtures/units/other";
import { jasonDrives } from "./fixtures/units/ssd";
import { windows11 } from "./fixtures/units/windows";

const with_ = (u: UnitFacts, facts: UnitFacts["facts"], more: Partial<UnitFacts> = {}): UnitFacts => ({ ...u, ...more, facts: { ...u.facts, ...facts } });
const PARTS = new Set(["gpu", "fans", "psu", "display", "ssd", "network", "audio", "battery"]);
/** What the page lists for these parts, each piece as its one line. */
function shown(units: UnitFacts[], more: Partial<Omit<AdviceInput, "pc">> & { pc?: Partial<AdviceInput["pc"]> } = {}): { advice: Advice[]; lines: string[] } {
  const { pc, ...rest } = more, advice = adviceFor({ now: NOW, ...rest, pc: { kind: "tower", units, ...pc } }).filter((a) => PARTS.has(a.part));
  expect(advice.flatMap(adviceProblems)).toEqual([]);
  return { advice, lines: advice.map(adviceLine) };
}
const find = (a: Advice[], id: string) => { const x = a.find((y) => y.id === id); if (!x || !isChange(x)) throw new Error(`${id} isn't a change here`); return x; };
const line = (from: [number, number], to: [number, number]) => (t: number) => Math.round(Math.max(from[1], Math.min(to[1], from[1] + ((t - from[0]) * (to[1] - from[1])) / (to[0] - from[0]))));

const hot: Play = {
  card: "NVIDIA GeForce RTX 3070", cpu: "Intel Core i7-9700", gpu: { rest: [36, 41], game: [62, 70], peak: 82 }, cpuHeat: { rest: [32, 40], game: [60, 70], peak: 76 }, watts: { card: [185, 218], cpu: [55, 65] },
  cardDuty: line([45, 30], [83, 70]),
  fans: [1, 2, 3, 4].map((n) => ({ name: `Fan #${n}`, duty: ({ cpu }) => line([40, 30], [80, 70])(cpu), rpm: (d) => d * 16 })),
};
/** The owner's card at work: 975 mV most of the time. */
const volts: CardVolts[] = [{ card: "NVIDIA GeForce RTX 3070", ms: 30 * 60_000, readings: 180, held: { "Power limit": 25 * 60_000 }, steps: [{ mv: 950, ms: 6 * 60_000, mhz: 1858, top: 1860 }, { mv: 975, ms: 18 * 60_000, mhz: 1906, top: 1920 }, { mv: 1000, ms: 6 * 60_000, mhz: 1935, top: 1935 }] }];
const drive = (temp: number): HistoryPoint[] => Array.from({ length: 12 }, (_, i) => ({ t: NOW - i * 600_000, cpu: 50, gpu: 60, busy: true, drive: temp - (i % 4) }));
const owner = [rtx3070, uhd630, i79700, z370, jasonFans, jasonPsu, gamingScreen, ...jasonDrives, jasonNetwork, jasonSound, windows11];

describe("the owner's PC", () => {
  it("shows this list, in this order", () => {
    const { lines } = shown(owner, { ...week(hot), history: drive(61) });
    expect(lines).toMatchInlineSnapshot(`
      [
        "try Card fan curve: Up to 43°C 30%, 64°C 50%, 69°C 55%, 80°C 100% | Cooler at its hottest | low",
        "try Power limit: Power limit 220 W -> 175 W (80%) | Quieter, 1 to 5% slower | none",
        "try Frame cap: V-Sync On, Max frame rate 162 fps | No tearing, little lag | none",
        "try Case fans follow: Heat they answer Processor -> The hotter of the two | Cooler card in games | low",
        "try Memory clock: Each step 50 to 100 MHz more | A few percent at most | crash",
        "waiting Undervolt: Play for 20 minutes",
        "waiting Power supply: Type the watts from its label",
        "blocked Drive speed: Its slot runs at PCIe 3.0",
        "right Hardware scheduling: On",
        "right Fan curve: Hottest stayed 24° under the limit",
        "right Refresh rate: 165 Hz, its fastest",
        "right Drive heat: Hottest 61°C, its line is 82°C",
        "right TRIM: On",
        "right Cable speed: 1 Gb/s, the port's fastest",
      ]
    `);
  });
  it("names the volts to try once it has seen the card work", () => {
    const { advice } = shown(owner, { ...week(hot), volts });
    const a = find(advice, "gpu.undervolt");
    expect(adviceLine(a)).toBe("try Undervolt: Clock at 950 mV 1,860 MHz -> 1,905 MHz | Same speed, less heat | crash");
    expect(a.steps[0]).toBe("Ctrl+F, then Shift-drag the 950 mV dot up to 1,905 MHz.");
  });
  it("tells a 650 W supply is enough and a 450 W one isn't", () => {
    expect(shown(owner, { psuWatts: 650 }).lines).toContain("right Power supply: 650 W, needs about 425 W");
    const small = find(shown(owner, { psuWatts: 450 }).advice, "psu.room");
    expect(adviceLine(small)).toBe("careful Power supply: Supply 450 W -> 650 W or more | No shutdowns under load | none");
    expect(small.steps[0]).toBe("Until then, set the card's power limit to 175 W.");
  });
  it("goes by what the processor was seen drawing when the board sets it no limit", () => {
    const free = owner.map((u) => (u === i79700 ? with_(i79700, { "cpu.pl2": 4095 }) : u));
    expect(shown(free, { psuWatts: 650 }).lines).toContain("right Power supply: 650 W, needs about 360 W");
    expect(shown(free, { ...week({ ...hot, watts: { ...hot.watts, cpu: [80, 140] } }), psuWatts: 650 }).lines).toContain("right Power supply: 650 W, needs about 435 W");
  });
  it("says to cool the drive near where Seagate says it slows down", () => {
    expect(shown(owner, { history: drive(79) }).lines).toContain("try Cool this drive: Week's hottest 79°C -> Under 76°C | Keeps its full speed | none");
  });
  it("tunes nothing on a card whose driver keeps resetting", () => {
    const event = (d: number): PCEvent => ({ t: NOW - d * 864e5, log: "System", source: "Display", id: 4101, level: "warning", message: "", kind: "driver" });
    const { advice, lines } = shown(owner, { ...week(hot), volts, events: [event(1), event(3)] });
    expect(lines).toContain("blocked Power and voltage: The driver reset 2 times in two weeks");
    expect(advice.filter((a) => ["gpu.power", "gpu.undervolt", "gpu.memory"].includes(a.id))).toEqual([]);
  });
  it("never says a GDDR6 card fixes its own memory errors, and says so of GDDR6X", () => {
    const why = (type: string) => find(shown([with_(rtx3070, { "gpu.memory.type": type }), i79700]).advice, "gpu.memory");
    expect(JSON.stringify(why("GDDR6"))).not.toMatch(/sent again|stops rising\."/);
    expect(why("GDDR6X").why).toBe("Too high shows as a score that stops rising.");
  });
});

describe("other PCs", () => {
  it("an AMD desktop gets AMD's own controls", () => {
    const { lines } = shown([rx6700xt, r5600x, b550, with_(tv, { "display.gpu": "AMD Radeon RX 6700 XT" }), windows11], { psuWatts: 750 });
    expect(lines).toMatchInlineSnapshot(`
      [
        "try Power limit: Power limit +10% -> -6% | Less heat, slightly slower | none",
        "try Frame cap: Frame cap 117 fps | No tearing, little lag | none",
        "try Undervolt: Automatic tuning Undervolt GPU | Less heat, same clocks | crash",
        "try Calibrate HDR: HDR color profile Made for this screen | Right brights and darks | none",
        "try Memory clock: Each step +100 MHz -> 50 to 100 MHz more | A few percent at most | crash",
        "right Power supply: 750 W, AMD asks for 650 W",
        "right Refresh rate: 120 Hz, its fastest",
      ]
    `);
  });
  it("an Intel Arc desktop gets only what Rig can read of it", () => {
    const arc = with_({ part: "gpu", id: "arc", name: "Intel(R) Arc(TM) B580 Graphics", main: true, facts: {} }, { "gpu.limit.power": 190, "gpu.limit.powerDefault": 190, "gpu.limit.powerMin": 95, "gpu.limit.powerMax": 228 });
    expect(shown([arc, i713700k, windows11]).lines).toMatchInlineSnapshot(`
      [
        "waiting Power limit: Play for 30 minutes",
        "waiting Power supply: Type the watts from its label",
      ]
    `);
  });
  it("a gaming laptop is told what its maker keeps, in a line, and gets its battery and screen", () => {
    const { lines } = shown([rtx4060Laptop, ...displayUnits("comet"), ...batteryUnits("comet"), ...fansUnits("comet"), ...networkUnits("comet"), ...ssdUnits("comet"), windows11], { pc: { kind: "laptop" }, ...week({ ...hot, card: rtx4060Laptop.name }), volts });
    expect(lines).toMatchInlineSnapshot(`
      [
        "try Frame cap: V-Sync On, Max frame rate 117 fps | No tearing, little lag | none",
        "try Dynamic refresh rate: Refresh rate 120 Hz -> Dynamic (120 Hz) | Longer battery life | none",
        "blocked Power and voltage: Set by the laptop's maker",
        "blocked Fan curve: The laptop runs its own fans",
        "right Refresh rate: 120 Hz, its fastest",
        "right TRIM: On",
      ]
    `);
  });
  it("a PC with no history asks for what it needs in a few words", () => {
    expect(shown(owner).lines.filter((l) => l.startsWith("waiting"))).toEqual(["waiting Power limit: Play for 30 minutes", "waiting Undervolt: Play for 20 minutes", "waiting Power supply: Type the watts from its label"]);
    const little = shown(owner, week({ ...hot, busy: 5 })).lines.filter((l) => l.startsWith("waiting"));
    expect(little).toContain("waiting Card fan curve: Play for 28 minutes");
    expect(little).toContain("waiting Fan curve: Play for 28 minutes");
  });
  it("a pump is only ever sent to full speed, and no curve is made for it", () => {
    const pumped = (duty: (s: { cpu: number }) => number, name = "Pump Fan") => shown(owner, week({ ...hot, cpuHeat: { ...hot.cpuHeat, peak: 96 }, fans: [{ name: "CPU Fan", duty: ({ cpu }) => line([40, 30], [80, 70])(cpu), rpm: (d) => d * 16 }, { name, duty, rpm: (d) => d * 28 }] }));
    const slow = pumped(({ cpu }) => line([40, 40], [80, 80])(cpu));
    expect(adviceLine(find(slow.advice, "fan.pump"))).toMatch(/^try Pump speed: Pump Fan \d+% -> 100% /);
    expect(slow.advice.filter((a) => a.id.startsWith("fan.curve")).map((a) => a.title)).toEqual(["Processor fan curve"]);
    expect(pumped(() => 100).lines).toContain("right Pump speed: Full speed, 2,800 rpm");
    // The person's cooler names the input, though the board calls it a fan.
    const named = shown(owner, { ...week({ ...hot, fans: [{ name: "Fan #2", duty: () => 60, rpm: () => 1700 }] }), pc: { cooler: { liquid: true, pump: "Fan #2" } } });
    expect(named.advice.filter((a) => a.part === "fans").map((a) => a.id)).toEqual(["fan.pump"]);
  });
  it("a 60 Hz office PC hears almost nothing", () => {
    const office = displayUnits("atlas")[1];
    expect(shown([uhd630, i79700, z370, office, jasonDrives[0], jasonNetwork, jasonSound, windows11]).lines).toMatchInlineSnapshot(`
      [
        "right Refresh rate: 60 Hz, its fastest",
        "right TRIM: On",
        "right Cable speed: 1 Gb/s, the port's fastest",
      ]
    `);
  });
  it("a virtual machine, or a PC nothing was read on, gets nothing", () => {
    const vm = with_(windows11, { "windows.vm": "Yes: Hyper-V" });
    expect(shown([...owner.filter((u) => u.part !== "windows"), vm], { ...week(hot), volts }).lines).toEqual([]);
    expect(shown([]).lines).toEqual([]);
    expect(shown([], { pc: { units: undefined } }).lines).toEqual([]);
  });
});

describe("fans", () => {
  const cool: Play = { ...hot, gpu: { rest: [36, 41], game: [55, 60], peak: 64 }, cpuHeat: { rest: [32, 40], game: [52, 58], peak: 61 } };
  it("offers a quieter curve to a cool card with loud fans, with how much quieter", () => {
    const { advice } = shown(owner, week({ ...cool, cardDuty: line([45, 30], [58, 60]) }));
    const a = find(advice, "gpu.fan");
    expect(a.gain).toMatch(/^About \d dB quieter$|^Quieter in games$/);
    expect(a.set.at(-1)!.to).toBe("100%");
  });
  it("leaves fans alone that already suit the PC", () => {
    const { lines, advice } = shown(owner, week({ ...cool, cardDuty: () => 30, fans: [{ name: "Fan #1", duty: () => 30, rpm: () => 600 }] }));
    expect(advice.some((a) => a.id === "gpu.fan")).toBe(false);
    expect(lines).toContain("right Fan curve: Hottest stayed 39° under the limit");
  });
  it("has case fans that watch only the processor answer the card too", () => {
    expect(adviceLine(find(shown(owner, week(hot)).advice, "fan.follow"))).toBe("try Case fans follow: Heat they answer Processor -> The hotter of the two | Cooler card in games | low");
    const both = shown(owner, week({ ...hot, fans: [{ name: "Fan #1", duty: ({ gpu }) => line([40, 30], [80, 70])(gpu), rpm: (d) => d * 16 }] }));
    expect(both.advice.some((a) => a.id === "fan.follow")).toBe(false);
  });
  it("finds a 3-pin fan on a header set to PWM", () => {
    const { advice } = shown(owner, week({ ...hot, fans: [{ name: "Fan #3", duty: ({ cpu }) => line([40, 30], [70, 70])(cpu), rpm: () => 1200 }] }));
    expect(adviceLine(find(advice, "fan.mode"))).toBe("try Fan ignores its setting: Fan 3's header DC | The board can slow it | low");
  });
});

describe("screens, drives and network", () => {
  it("points at Rig's own card for a slow refresh rate", () => {
    const a = find(shown([displayUnits("atlas")[0]]).advice, "screen.refresh");
    expect(adviceLine(a)).toBe("try Refresh rate: Refresh rate 60 Hz -> 165 Hz | Smoother, less lag | none");
    expect(a.opens).toEqual({ label: "Set 165 Hz", change: { kind: "fix", call: { kind: "display.refreshRate", display: "LG 27GP850", hz: 165 } } });
  });
  it("caps the frame rate through Rig's own change, which the shared rules allow", () => {
    const { opens } = find(shown(owner).advice, "gpu.cap");
    if (!opens || !("change" in opens)) throw new Error("no change to open");
    expect(opens.label).toBe("Set 162 fps");
    expect(checkStep(opens.change)).toMatchObject({ status: "allowed", tier: 1 });
  });
  it("turns G-SYNC on where the screen can and it's off, and leaves the frame cap for after", () => {
    const { advice } = shown([rtx3070, with_(gamingScreen, { "display.vrr": "Off" })]);
    expect(find(advice, "screen.vrr").why).toBe("This screen follows games from 60 to 165 Hz.");
    expect(advice.some((a) => a.id === "gpu.cap")).toBe(false);
  });
  it("offers 10-bit color only with HDR on and room in the cable", () => {
    const at = (facts: UnitFacts["facts"]) => shown([with_(gamingScreen, { "display.bits": "8-bit", ...facts })]).advice.some((a) => a.id === "screen.bits");
    expect(at({ "display.hdr": "On" })).toBe(true);
    expect(at({ "display.hdr": "Off" })).toBe(false);
    expect(at({ "display.hdr": "On", "display.link": "HBR2, 4 lanes (21.6 Gb/s)" })).toBe(false);
  });
  it("sends a drive to a free slot that's faster, and says when there's none", () => {
    const slots = (free: string) => with_(z370, { "motherboard.slots": { cols: ["Slot", "Kind", "Wired for", "In use", "What's in it", "Link now", "Link at most", "Slot at most", "Lanes from", "Address"], rows: [["M2_2", "M.2 Socket 3", "x4", "Yes", "Seagate", "x4 PCIe 3.0 (8.0 GT/s)", "x4 PCIe 4.0 (16.0 GT/s)", "x4 PCIe 3.0 (8.0 GT/s)", "Chipset", "2:0:0"], ["M2_1", "M.2 Socket 3", "x4", "No", null, null, null, free, "Processor", null]] } });
    expect(shown([slots("x4 PCIe 4.0 (16.0 GT/s)"), jasonDrives[2]]).lines).toContain("try Move this drive: Seagate FireCuda 520 ZP2000GM30002 x4 3.0 -> M2_1, x4 4.0 | Faster big copies | low");
    expect(shown([slots("x4 PCIe 3.0 (8.0 GT/s)"), jasonDrives[2]]).lines).toContain("blocked Drive speed: Its slot runs at PCIe 3.0");
    // One free slot takes one drive.
    const two = shown([slots("x4 PCIe 4.0 (16.0 GT/s)"), jasonDrives[2], { ...jasonDrives[2], id: "another", main: false }]).lines;
    expect(two.filter((x) => x.includes("-> M2_1"))).toHaveLength(1);
    expect(two).toContain("blocked Drive speed: Its slot runs at PCIe 3.0");
  });
  it("finds a cable that holds the network to 100 Mb/s, and jumbo frames left on", () => {
    expect(shown([with_(jasonNetwork, { "network.speed": "100 Mb/s" })]).lines).toEqual(["try Cable speed: Link 100 Mb/s -> 1 Gb/s | Faster downloads | none"]);
    expect(find(shown([with_(jasonNetwork, { "network.jumbo": "9014 Bytes" })]).advice, "net.jumbo").set[0]).toMatchObject({ now: "9014 Bytes", to: "Disabled" });
    expect(shown([with_(jasonNetwork, { "network.speedMax": "2.5 Gb/s" })]).lines).toEqual(["blocked Cable speed: The cable or the other end"]);
  });
  it("notices a headset in its call mode", () => {
    expect(shown([with_(jasonSound, { "audio.rate": "16 kHz", "audio.channels": "Mono" })]).lines).toEqual(["try Headset call mode: Output 16 kHz, mono -> The headset's stereo output | Full sound quality | none"]);
    expect(shown([jasonSound]).lines).toEqual([]);
  });
});

// ----- Always true -----

/** The same run of made-up numbers each time. */
const random = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe("whatever the readings", () => {
  it("a fan curve never falls as heat rises, never goes under its floor, and is flat out by where the part slows down", () => {
    const r = random(7), between = (a: number, b: number) => a + r() * (b - a);
    for (let n = 0; n < 3000; n++) {
      const rest = between(20, 70), game = between(rest - 10, 105), full = Math.round(between(60, 100)), least = between(0, 100);
      const samples: FanSample[] = Array.from({ length: 160 }, (_, i) => { const busy = i % 2 === 0, temp = (busy ? game : rest) + between(-8, 8), duty = Math.max(least, between(0, 100)); return { temp, duty, rpm: r() < 0.1 ? 0 : duty * 15 + 200, load: busy ? 90 : 5 }; });
      const use = fanUse(samples);
      if (!("held" in use)) throw new Error("enough samples were given");
      const slowest = Math.min(...samples.filter((s) => s.rpm > 0).map((s) => s.duty));
      for (const wish of ["quieter", "same", "cooler"] as const) {
        const points = fanCurveFor(use, full, wish), last = points[points.length - 1];
        points.slice(1).forEach((p, i) => { expect(p.temp).toBeGreaterThan(points[i].temp); expect(p.duty).toBeGreaterThanOrEqual(points[i].duty); });
        expect(Math.min(...points.map((p) => p.duty))).toBeGreaterThanOrEqual(Math.max(20, slowest));
        expect(last.duty).toBe(100);
        expect(last.temp).toBeLessThanOrEqual(full);
      }
    }
  });
  it("a power limit stays inside the card's own range and only ever goes down", () => {
    const r = random(11);
    for (let n = 0; n < 5000; n++) {
      const min = Math.round(r() * 300 + 20), max = min + Math.round(r() * 400), usual = Math.round(min + r() * (max - min)), now = Math.round(min + r() * (max - min)), to = lowerLimit({ now, usual, min, max });
      if (to === null) continue;
      expect(to).toBeGreaterThanOrEqual(min);
      expect(to).toBeLessThanOrEqual(max);
      expect(to).toBeLessThan(Math.min(now, usual));
    }
  });
  it("counts a supply's need as Intel's guide does", () => {
    // By hand: (130 + 75 + 3 x 220) / 1.5 at 100 µs.
    expect(powerNeed(130, 220)).toEqual({ load: 425, peak: 577 });
    expect([supplyAsked("NVIDIA GeForce RTX 3070"), supplyAsked("NVIDIA GeForce RTX 3070 Ti"), supplyAsked("NVIDIA GeForce RTX 4060 Laptop GPU"), supplyAsked("AMD Radeon RX 7900 XT"), supplyAsked("NVIDIA GeForce GTX 1080")]).toEqual([650, 750, undefined, 750, undefined]);
  });
});
