// The twelve problems "What's wrong?" can check, each a table for the engine in guided.ts: up to two questions, the
// checks Rig can make with what they mean, and what's worth trying when no reading settles it. Every check reuses what
// Rig already works out (findings, slowLoud.ts, stops.ts, networkChain.ts, sleepWake.ts, devices.ts, gameReady.ts) and
// every step leads to a page or a card Rig already has.
//
// Words: a cause says what is so, a step says what to do. Plain, short, no blame, and never "ask" before the end.

import { BOOT_SLOW_DESKTOP_MS } from "./boot";
import { appCount, plural } from "./guideWords";
import { deviceActionCommand, DEVICE_ACTION_WORDS, deviceActions, findingAction } from "./deviceActions";
import { deviceFindings, isTurnedOff, tidyName, type Device, type DeviceFinding, type DeviceKind } from "./devices";
import { GRAPHICS_DLL, moduleOf } from "./diagnose";
import { rollbackTarget, soundDriverOf } from "./drivers";
import { cleanTiles, clearWords } from "./freeSpace";
import { readyRows } from "./gameReady";
import { gameCrashes, gameLibrary } from "./games";
import { issueCauses, type Guide, type GuideAnswers, type GuideCause, type GuideCheck, type GuideChoice, type GuideFacts, type GuideId, type GuideLook, type GuideStep } from "./guided";
import { stepsFor } from "./helpSteps";
import { insightContext } from "./insights";
import { hotFrom } from "./limits";
import { machineWord } from "./machineWord";
import type { DriveMap, HelpLink, Issue, PC } from "./model";
import { networkChain, networkFixes, networkTools, type ChainId, type NetFixOffer } from "./networkChain";
import { isBlueScreen, oneEach, stopDuring } from "./oneEach";
import { printerSteps, printerNeedsLook } from "./printers";
import { limitsOf } from "./recordings";
import { slowOrLoud, SL_STARTUP, type SlowLoudCause } from "./slowLoud";
import { onItsOwn, topNightWaker, wakeDeviceName, WAKE_WORDS, wakeTimersOff, type WakeDevice, type WakeDeviceKind } from "./sleepWake";
import { defaultOf, endpointDevice, SOUND_WORDS } from "./sound";
import { spaceText } from "./space";
import { stopsView } from "./stops";

const DAY = 864e5, HOUR = 36e5, MONTH = 30 * DAY;
const r = Math.round;

// ----- What the tables are made of -----

const link = (label: string, go: HelpLink["go"], more: Partial<HelpLink> = {}): HelpLink => ({ label, go, ...more });
const open = (l: HelpLink & { app?: string }): Pick<GuideStep, "do"> => ({ do: { kind: "open", link: l } });
const step = (title: string, detail: string, more: Partial<GuideStep> = {}): GuideStep => ({ title, detail, ...more });
/** Something worth trying that no reading settles. */
const maybe = (id: string, title: string, why: string | undefined, s: GuideStep): GuideCause => ({ id, about: id, title, ...(why ? { why } : {}), likely: false, step: s });
const cause = (id: string, rank: number, title: string, why: string | undefined, s: GuideStep): GuideCause => ({ id, rank, title, ...(why ? { why } : {}), likely: true, step: s });

const ok = (says: string): GuideLook => ({ tone: "ok", says });
const quiet = (says: string): GuideLook => ({ tone: "quiet", says });
const look = (says: string, causes: GuideCause[]): GuideLook => ({ tone: "look", says, causes });

const wordOf = (f: GuideFacts) => machineWord(f.pc.kind);
const laptop = (f: GuideFacts) => f.pc.kind === "laptop";
const stepPc = (pc: PC) => ({ kind: pc.kind, board: pc.board, parts: pc.parts });
const issueOf = (f: GuideFacts, re: RegExp): Issue | undefined => f.pc.issues?.find((i) => re.test(i.id) && i.severity !== "ok");
/** Anything Rig found about a drive but its heat, which has a check of its own. The ones that only name the drive are about wear. */
const DRIVE_BAD = /^disk-(?!hot-)/, WORN = /^disk-(?!hot-|status-|spots-|spare-|errors)/;
/** An alert that's still going on, as the finding its steps are written for. */
const alertOf = (f: GuideFacts, re: RegExp): Issue | undefined => {
  const a = f.pc.alerts?.find((x) => re.test(x.id));
  return a && { id: `alert-${a.id}`, severity: a.severity, part: a.part, title: a.title, body: a.detail, action: "", go: "chat" };
};
const causesFor = (f: GuideFacts, i: Issue, most?: number, rank?: number) => issueCauses(i, stepsFor(i, stepPc(f.pc)), most, rank);
/** The findings of one kind as a check: each one's first steps, or what's said when there are none. */
const foundOr = (f: GuideFacts, re: RegExp, says: string, otherwise: () => GuideLook, most = 3): GuideLook => {
  const i = issueOf(f, re) ?? alertOf(f, re);
  return i ? look(says, causesFor(f, i, most)) : otherwise();
};

// ----- Steps more than one problem uses -----

const restart = maybe("restart", "It may only need a restart", "Things pile up when Windows and apps run for days.", step("Restart it", `Save your work, then choose Start, Power, Restart. Shutting down isn't the same: Windows keeps part of itself running through it.`));
const repair = (why: string) => maybe("repair", "Windows' own files may be damaged", why, step("Have Windows repair itself", "It checks every system file and puts back the damaged ones. Nothing of yours changes.", open(link("Open Windows repair", "safety", { detail: "repair" }))));
const scan = maybe("scan", "Something unwanted may be running", "Programs that hide in the background use up the processor and the drive.", step("Scan for viruses", "Windows' own scan takes a few minutes, and you can go on working.", open(link("Open virus protection", "safety", { detail: "antivirus" }))));
/** The words Rig's findings use for the same thing, so it reads the same wherever it's met. */
const first = (f: GuideFacts, id: string): GuideStep => { const s = stepsFor({ id }, stepPc(f.pc))[0]; return step(s.title, s.detail, s.open ? open(s.open) : {}); };
const memoryTest = (f: GuideFacts) => maybe("memory-test", "The memory may have a fault", "Faulty memory shows up as crashes and freezes that seem random.", step("Test the memory", `Windows' own test takes about 20 minutes and restarts the ${wordOf(f)}.`, open(link("Open the memory test", "pc", { part: "ram", tab: "test" }))));
const stock = (f: GuideFacts) => maybe("stock", laptop(f) ? "An overclock or undervolt may not be stable" : "An overclock may not be stable", "One that held for months can stop holding as parts age.", first(f, "whea-fatal"));
const loadTest = (why: string) => maybe("load-test", "It may give way under load", why, step("Run a load test", "Rig works the processor and graphics card hard for a few minutes and writes down how it goes. Save your work first.", open(link("Open the tests", "test"))));
const graphicsDriver = (f: GuideFacts, why: string) => maybe("gpu-driver", "The graphics driver may be the cause", why, first(f, "gpu-driver-old"));
const drivers = (why: string) => maybe("drivers", "A driver may be the cause", why, step("Check the drivers", "Rig shows which changed lately and which can go back to the one before.", open(link("See the drivers", "devices", { detail: "drivers" }))));
const dust = (f: GuideFacts, title: string, why: string) => {
  const t = f.pc.cleanedAt ? Date.parse(f.pc.cleanedAt) : NaN, days = Math.floor((f.now - t) / DAY);
  return maybe("dust", title, `${why}${days >= 30 ? ` You last cleaned it ${days} days ago.` : ""}`, laptop(f)
    ? step("Clean the vents", "Turn it off, then blow the dust out of the vents with short bursts of air. Use it on a hard, flat surface.")
    : step("Clean out the dust", "Turn it off and unplug it, then clean the filters and fans with short bursts of air.", open(link("Say when you cleaned it", "pc", { part: "fans" }))));
};

// ----- Checks more than one problem uses -----

/** The app or Windows' own work keeping it busy, as the slow-or-loud check words it, and the one thing to do. */
function slowCauses(f: GuideFacts): SlowLoudCause[] {
  const run = f.running;
  return slowOrLoud({ pc: f.pc, history: f.today ?? [], processes: run?.processes, running: run?.apps, now: f.now, most: 20 }).causes;
}
function slowStep(c: SlowLoudCause, f: GuideFacts): GuideStep {
  const s = c.step;
  if (s.kind === "fix") return step(c.id === "built-in-graphics" ? "Run it on the graphics card" : "Let it run at full speed", "Rig shows what changes first, and you can undo it.", { do: { kind: "review", label: "Review", fix: s.fix } });
  if (s.kind === "issue") { const first = stepsFor(s.issue, stepPc(f.pc))[0]; if (first) return step(first.title, first.detail, first.open ? open(first.open) : {}); }
  if (s.kind === "tip") return step(s.label === "Plug in" ? "Plug it in" : "Close the game and open it again", s.label === "Plug in" ? "On the charger it goes back to full speed." : "It's already set to use the graphics card, from its next start.");
  if (s.kind === "go") return step(s.app ? "End it if it stays like this" : s.part === "fans" ? "Look at the fans" : "Look at the readings", s.app ? "Performance shows what it uses, with End beside it. Save anything open in it first." : "Rig shows each one's speed, and whether it follows the heat.", open({ label: s.app ? "Show the app" : s.label, go: s.route, part: s.part, ...(s.part ? { tab: "sensors" } : {}), app: s.app }));
  if (c.id.startsWith("background-")) return step("Let it finish", "Leave it on for an hour, plugged in, and don't close anything. It ends by itself.");
  if (c.id === "gpu-busy") return step("Ask less of the graphics card", "In the game's own settings, cap the frame rate at your screen's refresh rate, or lower shadows and reflections a step.");
  if (c.id === "cpu-limit" || c.id === "gpu-limit" || c.id === "cpu-hot-rest") return stepOf(dust(f, "", ""));
  if (c.id === "power-saver") return step("Change the power plan", "Open Settings, System, Power, and pick Balanced or Best performance.");
  return step("Close what you don't need", "Performance lists every app with what it uses, the busiest first.", open(link("See what's running", "running")));
}
const stepOf = (c: GuideCause) => c.step;
const fromSlow = (f: GuideFacts, ids: RegExp, bump = 0): GuideCause[] => slowCauses(f).flatMap((c, n) => (ids.test(c.id) ? [cause(c.id, 85 - n + bump, c.title, c.why ?? (c.evidence ? `${c.evidence}.` : undefined), slowStep(c, f))] : []));

/** What keeps a part working, and so warm and loud. */
const WORK = /^(background-|cpu-busy|gpu-busy)/;
const APPS = /^(not-responding|background-|gpu-busy|cpu-busy|built-in-graphics)/;
const running = (when?: GuideCheck["when"], only: (a: GuideAnswers) => RegExp = () => APPS): GuideCheck => ({
  id: "running", label: "What's running", needs: ["running", "today"], when,
  look: (f, a) => {
    // An app that's frozen now says why it's slow now, not why it always is.
    const found = fromSlow(f, only(a)).map((c) => (c.id === "not-responding" && a.when === "always" ? { ...c, rank: 64 } : c)).sort((x, y) => y.rank! - x.rank!), load = f.pc.parts?.cpu?.load;
    if (found.length) return look(found[0].title, found);
    return f.running!.processes || f.running!.apps ? ok("Nothing is working it hard") : quiet(load != null ? `Processor ${r(load)}% busy` : "Only the Rig app there can see it");
  },
});
const memory = (when?: GuideCheck["when"]): GuideCheck => ({
  id: "memory", label: "Memory", needs: ["running"], when,
  look: (f) => {
    const load = f.pc.parts?.ram?.load, full = fromSlow(f, /^mem-full$/);
    if (full.length) return look(`${r(load ?? 0)}% full`, full);
    const small = issueOf(f, /^mem-(full|small)$/);
    if (small) return look(small.id === "mem-full" ? "Often full" : "Fills up often", causesFor(f, small, 2, 55));
    return load == null ? quiet("Not reported") : ok(`${r(load)}% full`);
  },
});
/** Whether any part is at or near its limit now, and with `lately` whether one runs hotter than it used to, which makes noise but doesn't slow it down. */
const heat = (when?: GuideCheck["when"], lately = false): GuideCheck => ({
  id: "heat", label: "Temperatures", when,
  look: (f) => {
    const now = (["cpu", "gpu"] as const).flatMap((k) => { const p = f.pc.parts?.[k]; return p?.temp != null ? [`${k === "cpu" ? "processor" : laptop(f) ? "graphics" : "graphics card"} ${r(p.temp)}°C`] : []; });
    const i = issueOf(f, /^(cpu|gpu)-(hot|warm|hotspot|vram)/) ?? alertOf(f, lately ? /^(too-hot|fan-stopped|hotter-than-usual):/ : /^(too-hot|fan-stopped):/);
    const says = now.join(", ").replace(/^./, (c) => c.toUpperCase());
    return i ? look(says || i.title, causesFor(f, i, 2)) : now.length ? ok(says) : quiet("Not reported");
  },
});
const systemDrive = (f: GuideFacts) => f.pc.drives?.find((d) => d.system);
const freeText = (d: DriveMap) => (d.freeGb != null ? `${spaceText(d.freeGb)} free` : "Free space not reported");
/** Little enough room that Windows itself slows down: a tenth of the drive, or 15 GB. */
const tight = (d: DriveMap) => d.freeGb != null && (d.freeGb < 15 || d.freeGb < d.sizeGb * 0.1);
const makeRoom = (d: DriveMap): GuideCause => cause("windows-drive-full", 70, "Windows' drive is almost full", `${freeText(d)} of ${spaceText(d.sizeGb)}. Windows and apps need room there to work in.`, step("Clear what's safe to clear", "Rig lists the files Windows and apps no longer need, and you tick which go.", open(link("Clear leftovers", "pc", { part: "ssd", tab: "drives", detail: "clear" }))));
const drive = (when?: GuideCheck["when"]): GuideCheck => ({
  id: "drive", label: "Windows' drive", needs: ["running", "today"], when,
  look: (f) => {
    const bad = issueOf(f, DRIVE_BAD), d = systemDrive(f), slow = fromSlow(f, /^(windows-on-hdd|disk-busy)$/);
    // Wear is for the backup and the next drive: it doesn't slow this one down, so what does goes first.
    if (bad) return look("One needs a look", [...causesFor(f, bad, 2, WORN.test(bad.id) ? 61 : undefined), ...slow]);
    if (slow.length) return look(slow[0].id === "disk-busy" ? "Busy all the time" : "A hard drive", [...slow, ...(d && tight(d) ? [makeRoom(d)] : [])]);
    if (d && tight(d)) return look(freeText(d), [makeRoom(d)]);
    return d ? ok(freeText(d)) : quiet("Not reported");
  },
});
/** Windows' log of one kind of trouble in the last 30 days: Rig's finding where there is one, else what the log says by itself. */
const logged = (o: { id: string; label: string; finding: RegExp; is: (e: ReturnType<typeof oneEach>[number]) => boolean; says: (n: number) => string; title: (n: number) => string; as: string; rank?: number; /** The finding's own place, where another cause has to come first. */ found?: number; most?: number }, when?: GuideCheck["when"]): GuideCheck => ({
  id: o.id, label: o.label, needs: ["events"], when,
  look: (f) => {
    const n = oneEach(f.events!).filter((e) => o.is(e) && f.now - e.t < MONTH).length, i = issueOf(f, o.finding), most = o.most ?? 3;
    if (i) return look(n ? o.says(n) : WORN.test(i.id) || /^disk-(status|spots|spare)-/.test(i.id) ? "One needs a look" : "Found in Windows' log", causesFor(f, i, most, o.found));
    if (!n) return ok("None in 30 days");
    // Too few for a finding. The person says something is wrong, though, so more than one is followed, and a single one comes later.
    const few = causesFor(f, { id: o.as, severity: "info", title: o.title(n), body: "", action: "", go: "chat" }, n > 1 ? most : 1, n > 1 ? o.rank ?? 60 : 42).map(({ why: _w, ...c }) => ({ ...c, likely: n > 1 }));
    return { tone: n > 1 ? "look" : "quiet", says: o.says(n), causes: few };
  },
});
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const blueScreens = (when?: GuideCheck["when"], found?: number) => logged({ id: "blue", label: "Blue screens", finding: /^crashes$/, is: isBlueScreen, says: (n) => `${n} in 30 days`, title: (n) => `Windows stopped with an error ${times(n)} in 30 days`, as: "crashes", rank: found ?? 84, found, most: 4 }, when);
const hardware = (when?: GuideCheck["when"]) => logged({ id: "hardware", label: "Hardware errors", finding: /^whea-(fatal|corrected)$/, is: (e) => e.kind === "hardware", says: (n) => `${n} in 30 days`, title: (n) => `The hardware reported an error ${times(n)}`, as: "whea-fatal" }, when);
const resets = (when?: GuideCheck["when"]) => logged({ id: "resets", label: "Graphics driver", finding: /^driver-resets$/, is: (e) => e.kind === "driver", says: (n) => `Stopped ${times(n)} in 30 days`, title: (n) => `The graphics driver stopped ${times(n)} in 30 days`, as: "driver-resets" }, when);
const diskErrors = (when?: GuideCheck["when"]) => logged({ id: "disks", label: "Drive errors", finding: DRIVE_BAD, is: (e) => e.kind === "disk", says: (n) => `${n} in 30 days`, title: (n) => `Windows logged a drive error ${times(n)}`, as: "disk-errors", most: 2 }, when);

/** The same thing to try, by stops.ts' names and by the tables'. */
const STOP_ABOUT: Record<string, string> = { load: "load-test", memory: "memory-test", overclock: "stock", limit: "limit", power: "lead", battery: "battery", driver: "drivers", bios: "bios", heat: "dust", sleep: "sleep" };
/** The sudden shutdowns in Windows' log, with stops.ts' own steps, the ones that fit what was picked first. */
const stops = (when: GuideCheck["when"], most: number, lead: (a: GuideAnswers) => string[] = () => []): GuideCheck => ({
  id: "stops", label: "Sudden shutdowns", needs: ["events", "history"], when,
  look: (f, a) => {
    const v = stopsView(f.events!, { kind: f.pc.kind, limits: limitsOf(f.pc), history: f.history!, power: f.pc.parts?.gpu?.powerLimit }, f.now);
    if (!v) return ok("None in 30 days");
    const n = v.stops.length, order = lead(a);
    // Heat that isn't the cause is a thing to know, not a thing to try: the check beside this one says it.
    const steps = v.steps.filter((s) => s.id !== "heat" || s.title === "Cool it down").map((s, i) => ({ s, at: order.includes(s.id) ? order.indexOf(s.id) - 10 : i })).sort((x, y) => x.at - y.at).slice(0, most);
    return look(`${n} in 30 days`, steps.map(({ s }, i) => ({ ...cause(`stops/${s.id}`, (n > 1 ? 88 : 70) - i * 0.1, v.title, v.says[0], step(s.title, s.detail, s.open ? stopDo(s.open, s.title) : {})), about: STOP_ABOUT[s.id] })));
  },
});
/** A step that changes something itself opens its card here. */
const stopDo = (l: HelpLink, title: string): Pick<GuideStep, "do"> => (l.recipe
  ? { do: { kind: "card", label: `${l.label}…`, step: { kind: "recipe", id: l.recipe.id, params: { state: l.recipe.state } }, title: l.label.replace(/^Turn /, "Turned "), own: title } }
  : open(l));

const uptime: GuideCheck = {
  id: "uptime", label: "Last restart", needs: ["started"],
  look: (f) => {
    const days = Math.floor((f.now - f.started!) / DAY), hours = Math.floor((f.now - f.started!) / HOUR);
    if (days >= 7) { const c = restart; return look(`${days} days ago`, [{ ...c, likely: true, rank: 58, title: `It hasn't restarted in ${days} days` }]); }
    return ok(days >= 1 ? (days === 1 ? "Yesterday" : `${days} days ago`) : hours >= 1 ? `${plural(hours, "hour")} ago` : "Just now");
  },
};
/** Whether it restarted lately enough that doing it again is no use. */
const fresh = (f: GuideFacts) => f.started != null && f.now - f.started < 12 * HOUR;

const fans: GuideCheck = {
  id: "fans", label: "Fans",
  look: (f) => {
    const i = alertOf(f, /^fan-stopped:/);
    if (i) return look("One isn't spinning", causesFor(f, i, 2, 95));
    const list = f.pc.fans ?? [], up = list.filter((x) => x.rpm > 0), top = Math.max(0, ...list.map((x) => x.rpm));
    return !list.length ? quiet(`This ${wordOf(f)} doesn't report them`) : up.length ? ok(`${plural(up.length, "fan")} spinning, ${top.toLocaleString("en-US")} rpm at most`) : ok("All resting");
  },
};

// ----- Slow -----

const always = (a: GuideAnswers) => a.when !== "start";
const slow: Guide = {
  id: "slow", say: "It's slow",
  questions: [{ id: "when", ask: "When is it slow?", choices: [
    { id: "always", say: "Most of the time" }, { id: "now", say: "Now and then, or just now" }, { id: "start", say: "While it starts up" },
    { id: "game", say: "In games", to: { guide: "games", answers: { what: "stutter" } } },
  ] }],
  checks: [
    running(always), memory(always), drive(), heat(always),
    {
      id: "power", label: "Power settings", needs: ["running"], when: always,
      look: (f) => {
        const found = fromSlow(f, /^(power-saver|battery-power)$/, 5), plan = f.pc.settings?.powerPlans.find((p) => p.active)?.name;
        return found.length ? look(found[0].id === "power-saver" ? plan! : "Saving battery", found) : plan ? ok(plan) : quiet("Not reported");
      },
    },
    {
      id: "startup", label: "Apps that start with Windows",
      look: (f, a) => {
        const s = f.pc.settings, n = s?.startupOn, slowBoot = (s?.boot?.typicalDesktopMs ?? 0) > BOOT_SLOW_DESKTOP_MS;
        if (n == null) return quiet("Not reported");
        const many = n >= SL_STARTUP || (a.when === "start" && n >= 4);
        return many || (slowBoot && n > 0) ? look(plural(n, "app"), [cause("startup", a.when === "start" ? 90 : 56, `${appCount(n)} with Windows`, "Each one slows the start and goes on running in the background.", step("Turn off the ones you don't need", "They still open when you want them. You can turn any of them back on.", open({ label: "See startup apps", dialog: "startup" })))]) : ok(plural(n, "app"));
      },
    },
    uptime,
  ],
  also: (f, a) => [
    ...(fresh(f) ? [] : [restart]),
    ...(a.when === "start" ? [] : [maybe("open-apps", "Too much may be open at once", "Each app and browser tab takes a share, even when you aren't using it.", step("Close what you don't need", "Performance lists every app with what it uses, the busiest first.", open(link("See what's running", "running"))))]),
    ...(a.when === "start" ? [maybe("fast-startup", "Fast startup may be getting in the way", "It saves part of Windows at each shut down. When that part goes wrong, every start is slow until a real restart.", step("Turn off fast startup for a few days", "Each start is then a full one. Rig can turn it back on.", { do: { kind: "card", label: "Turn off fast startup…", step: { kind: "recipe", id: "fastStartup", params: { state: "off" } }, title: "Turned fast startup off", own: "To do it yourself: open Control Panel, Power Options, Choose what the power buttons do, and untick Turn on fast startup." } }))] : []),
    scan, repair("That can slow down everything built on them."),
  ],
};

// ----- Hot -----

const partHeat = (part: "cpu" | "gpu"): GuideCheck => ({
  id: part, label: part === "cpu" ? "Processor" : "Graphics card",
  look: (f) => {
    const p = f.pc.parts?.[part];
    if (!p) return null;
    const i = issueOf(f, new RegExp(`^${part}-(hot|warm|hotspot|vram)`)) ?? alertOf(f, new RegExp(`^(too-hot|hotter-than-usual):${part}$`));
    const says = p.temp == null ? "" : `${r(p.temp)}°C${p.limit ? `, ${p.limitGuess ? "limit about" : "limit"} ${p.limit}°C` : ""}`;
    return i ? look(says || i.title, causesFor(f, i, 3)) : says ? ok(says) : quiet("Not reported");
  },
});
const hot: Guide = {
  id: "hot", say: "It gets hot",
  questions: [{ id: "when", ask: "When does it get hot?", choices: [{ id: "load", say: "In games or heavy work" }, { id: "rest", say: "Even when I'm not doing much" }, { id: "unsure", say: "I'm not sure" }] }],
  checks: [
    partHeat("cpu"), partHeat("gpu"), fans,
    { id: "drives", label: "Drives", look: (f) => {
      const t = f.pc.drives?.filter((d) => d.temp != null) ?? [];
      return foundOr(f, /^disk-hot/, "One is hot", () => (t.length ? ok(`${r(Math.max(...t.map((d) => d.temp!)))}°C at most`) : null), 2);
    } },
    running((a) => a.when !== "load", () => WORK),
    {
      id: "month", label: "Hottest in 30 days", needs: ["history"],
      look: (f) => {
        const lim = limitsOf(f.pc), of = (k: "cpu" | "gpu") => Math.max(-Infinity, ...f.history!.map((p) => p[k] ?? -Infinity)), c = of("cpu"), g = of("gpu");
        if (!Number.isFinite(c) && !Number.isFinite(g)) return quiet("No readings yet");
        const says = [Number.isFinite(c) && `processor ${r(c)}°C`, Number.isFinite(g) && `graphics ${r(g)}°C`].filter(Boolean).join(", ").replace(/^./, (x) => x.toUpperCase());
        const near = c >= hotFrom(lim.cpu, lim.cpuGuess) ? "processor" : g >= hotFrom(lim.gpu, lim.gpuGuess) ? "graphics" : null;
        return near ? look(says, [{ ...dust(f, `The ${near === "graphics" ? (laptop(f) ? "graphics" : "graphics card") : near} came close to its limit this month`, "It isn't that hot now. Dust is the most common reason."), likely: true, rank: 60 }]) : ok(says);
      },
    },
  ],
  also: (f, a) => {
    const near = issueOf(f, /^(cpu|gpu)-(hot|warm)/) ?? alertOf(f, /^too-hot:/), calm = near ? undefined : "Nothing Rig can read is near its limit now, so this is about running cooler.";
    const paste = laptop(f) ? maybe("service", "Its cooler may need a service", "Behind the vents, dust packs onto the cooler where air can't reach it.", step("Have it opened and cleaned", "A repair shop can clear the fan and put in fresh paste. It's a quick job for them."))
      : maybe("paste", "The processor's cooler may not sit tight", "Dried-out paste or a loose cooler lets heat build up fast, even at rest.", step("Check the cooler", "With the PC off, feel that it doesn't move. If it does, tighten it evenly. If it's years old, fresh paste costs a few dollars."));
    return [
      ...(a.when === "rest" && !laptop(f) ? [paste] : []),
      maybe("air", "It may not get enough air", calm, laptop(f) ? step("Put it on something hard and flat", "A bed or a lap blocks the vents underneath. A stand that lifts the back helps too.") : step("Give it room to breathe", "Leave a hand's width behind it and at the sides, keep it off thick carpet, and out of a closed cabinet.")),
      dust(f, "Dust may be holding the heat in", "It builds up on filters and fans until less air gets through."),
      ...(a.when === "rest" && !laptop(f) ? [] : [paste]),
      ...(laptop(f) ? [] : [maybe("more-air", "Another fan may help", "Most cases have room for one more at the front.", step("Give it more air", "A case fan blowing in at the front usually takes off a few degrees.", open(link("See what fits", "upgrades"))))]),
    ];
  },
  back: () => ({ alert: "too-hot" }),
};

// ----- Loud -----

const airy = (a: GuideAnswers) => a.what === "air" || a.what === "unsure";
const hdd = (f: GuideFacts) => f.pc.drives?.find((d) => d.media === "hdd" && !d.external);
const listen = maybe("hdd", "The hard drive may be wearing out", "A hard drive that starts to click or grind can stop working soon, whatever it says about itself.", { ...step("Listen to the hard drive", "See if the sound comes when files open or copy.", open(link("See your backup", "safety", { detail: "backup" }))), ask: "Does it come from the drive?", then: "Then copy what matters off it today, and plan on a new drive. It can stop working without another warning." });
const WORST = ["bad", "warn", "info", "ok"];
/** What a hard drive says about itself, in the words its own page uses. An SSD has nothing in it that makes a sound. */
const hardDrives: GuideCheck = {
  id: "drives", label: "Hard drives", when: (a) => a.what !== "whine",
  look: (f, a) => {
    const all = (f.pc.drives ?? []).filter((d) => !d.external), list = all.filter((d) => d.media === "hdd");
    if (!all.length || (!list.length && all.some((d) => d.media === "unknown"))) return quiet("Not reported");
    if (!list.length) return ok("None inside, so it isn't one");
    const d = [...list].sort((x, y) => WORST.indexOf(x.health.sev) - WORST.indexOf(y.health.sev))[0], { sev, text } = d.health, model = d.detectedModel ?? d.model;
    const own = f.pc.issues?.find((i) => DRIVE_BAD.test(i.id) && i.severity !== "ok" && (i.id.endsWith(`-${model}`) || i.id.endsWith(`-${model}#${d.disk}`)));
    if (own || sev === "bad" || sev === "warn") return look(sev === "ok" || sev === "info" ? "Needs a look" : text, causesFor(f, own ?? { id: `disk-status-${model}`, severity: sev, title: "The hard drive needs a look", body: `${text}.`, action: "", go: "pc" }, 2, 92));
    const logged = issueOf(f, /^disk-errors$/);
    if (logged) return look("Errors in Windows' log", causesFor(f, logged, 2, 92));
    if (sev === "info") return quiet("Not reported");
    // Moved spots don't make a finding by themselves, but with a sound like this they count.
    return text === "Healthy" ? ok(text) : a.what === "click" ? look(text, [{ ...listen, likely: true, rank: 75 }]) : quiet(text);
  },
};
const loud: Guide = {
  id: "loud", say: "It's loud",
  questions: [{ id: "what", ask: "What does it sound like?", choices: [{ id: "air", say: "Rushing air" }, { id: "click", say: "Clicking, rattling or grinding" }, { id: "whine", say: "A high whine or buzz" }, { id: "unsure", say: "I'm not sure" }] }],
  checks: [
    running((a) => a.what !== "click", (a) => (a.what === "whine" ? /^gpu-busy$/ : WORK)),
    heat(airy, true),
    {
      id: "speed", label: "Fan speed", needs: ["today", "running"], when: (a) => a.what !== "whine",
      look: (f, a) => {
        const list = f.pc.fans ?? [], top = [...list].sort((x, y) => y.rpm - x.rpm)[0];
        if (!top) return quiet(`This ${wordOf(f)} doesn't report it`);
        const says = `${top.label}, ${top.rpm.toLocaleString("en-US")} rpm`;
        const c = airy(a) ? fromSlow(f, /^(fans-fast|fan-fixed-speed|earlier)$/) : [];
        if (!c.length) return ok(says);
        return look(says, c.map((x) => (x.id === "earlier" ? { ...x, rank: 52, step: step("See if it's quiet now", "Fans slow down a minute or two after the work ends. The readings show when it was busy.", open(link("See the readings", "logs"))) }
          : { ...x, step: laptop(f) ? x.step : step("Turn the fans down in the BIOS", "Look for the fan curve and pick its quiet or standard setting. Rig can restart into the BIOS and show the page in your manual.", open(link("See your BIOS", "pc", { part: "motherboard", tab: "bios" }))) })));
      },
    },
    hardDrives,
  ],
  also: (f, a) => [
    ...(a.what === "click" ? [
      ...(laptop(f) ? [] : [maybe("cable", "Something may be touching a fan", "A loose cable against the blades ticks or rattles, and it's the most common cause.", step("Look for a cable in a fan", "Turn it off, unplug it and open the side. Tuck away anything near a fan, and turn each fan with a finger to feel for a rub."))]),
      ...(hdd(f) ? [listen] : []),
      maybe("bearing", "A fan's bearing may be worn", "It grinds or rattles, often only at some speeds.", laptop(f) ? { ...step("Listen to the fan", "See if the sound follows its speed, up when it works hard and down when it rests."), ask: "Does it follow the fan?", then: "Then the fan is worn. A repair shop can swap it." } : { ask: "Does one feel rough or grind?", then: "Then that fan is worn. Any case fan of the same size does.", ...step("Find which fan it is", "Turn it off and unplug it, then open the side and spin each fan by hand. A worn one feels rough, grinds or stops short.", open(link("See what fits", "upgrades"))) }),
    ] : []),
    ...(a.what === "whine" ? [
      maybe("coil", "It's likely coil whine", "Parts that carry a lot of power can sing at high frame rates. It's harmless.", step("Cap the frame rate", "Set the game's limit to your screen's refresh rate, menus included. The whine gets lower or goes away.")),
      maybe("usb", "It may come through the speakers", "Speakers pick up noise from the PC over a cable.", { ...step("Turn the speakers off for a moment", "Listen for whether the whine goes with them."), ask: "Did it go away?", then: "Then it comes through the speakers. Move their cable away from the PC's, or plug them in somewhere else." }),
      graphicsDriver(f, "A driver that keeps the card awake at rest makes it hum."),
    ] : []),
    ...(airy(a) || a.what === "click" ? [dust(f, "Dust may be making the fans work harder", "Less air gets through, so they turn faster for the same cooling.")] : []),
    ...(airy(a) ? [maybe("quiet", "It may be set for speed, not quiet", undefined, step("Make it quieter in Tune", "Tune shows what each change does for speed and noise, and keeps a way back.", open(link("Open Tune", "tune"))))] : []),
  ],
};

// ----- Crashes -----

const winCrash = (a: GuideAnswers) => a.what !== "app";
const appCrashes: GuideCheck = {
  id: "apps", label: "App crashes", needs: ["events"],
  look: (f, a) => {
    const i = issueOf(f, /^app-crash/), list = oneEach(f.events!).filter((e) => e.kind === "crash" && !isBlueScreen(e) && f.now - e.t < MONTH);
    if (i) return look(plural(list.length, "crash", "crashes"), causesFor(f, i, 3, a.what === "app" ? 88 : 50));
    if (!list.length) return ok("None in 30 days");
    const graphics = list.some((e) => GRAPHICS_DLL.test(moduleOf(e.message) ?? ""));
    return a.what === "app" ? look(plural(list.length, "crash", "crashes"), causesFor(f, { id: graphics ? "app-crash-graphics" : "app-crash", severity: "info", title: `Windows logged ${plural(list.length, "app crash", "app crashes")} in 30 days`, body: graphics ? "At least one was in the graphics driver." : "", action: "", go: "chat" }, 3, 70)) : quiet(plural(list.length, "crash", "crashes"));
  },
};
const crashes: Guide = {
  id: "crashes", say: "It crashes or restarts",
  questions: [
    { id: "what", ask: "What do you see?", choices: [{ id: "blue", say: "A blue or black screen with an error" }, { id: "restart", say: "It restarts with no message" }, { id: "app", say: "One app or game closes" }, { id: "unsure", say: "I don't catch it" }] },
    { id: "new", ask: "Did anything change just before it began?", choices: [{ id: "update", say: "A driver or Windows update" }, { id: "app", say: "I installed something" }, { id: "part", say: "I added or moved a part" }, { id: "no", say: "No, or I don't know" }] },
  ],
  checks: [
    blueScreens(winCrash),
    { id: "blamed", label: "What Windows blamed", needs: ["crashes"], when: winCrash, look: (f) => {
      const v = f.crashes!, top = v.top;
      if (top) return look(top.what, [{ ...cause("blamed", 92, `${top.count === top.of ? (top.of === 1 ? "The crash points" : top.of === 2 ? "Both crashes point" : "Every crash points") : `${top.count} of ${top.of} crashes point`} at ${top.what}`, `Windows' crash files name ${top.file}.`, step("Go back to its driver before", "If the crashes stop, the newer one was the cause.", open(/graphics/.test(top.what) && f.pc.parts?.gpu ? link("See the graphics driver", "pc", { part: "gpu", tab: "drivers", detail: "driver" }) : link("See the driver", "devices", { detail: top.devices[0] ? `driver:${top.devices[0]}` : "drivers" })))), about: /graphics/.test(top.what) ? "gpu-driver" : "drivers" }]);
      return v.dumps.length ? quiet("No one driver") : quiet(v.dumpsOff ? "Windows keeps no crash files" : "No crash files");
    } },
    stops(winCrash, 2), hardware(), resets(), diskErrors(), appCrashes,
  ],
  also: (f, a) => [
    ...(a.new === "update" ? [
      { ...maybe("undo-driver", "The new driver may be the cause", "It began right after one went in.", step("Go back to the driver before", "It takes a few minutes. If the crashes stop, leave it like that until a newer one comes out.", open(link("See the drivers", "devices", { detail: "drivers" })))), about: "gpu-driver" },
      maybe("undo-update", "The Windows update may be the cause", undefined, step("Uninstall the last update", "Windows Update offers it again later, often fixed.", open(link("See recent updates", "safety", { detail: "updates" })))),
    ] : []),
    ...(a.new === "app" ? [maybe("undo-app", "What you installed may be the cause", "Some apps add a driver of their own that runs with Windows.", step("Uninstall it for a few days", "If the crashes stop, look for a newer version of it.", open(link("See your apps", "apps"))))] : []),
    ...(a.new === "part" ? [maybe("seat", "The new part may not sit right", undefined, step("Take it out and put it back", `Turn the ${wordOf(f)} off and unplug it first. Push it in until it clicks. If the crashes stay, run without it for a few days.`))] : []),
    memoryTest(f), stock(f), graphicsDriver(f, "It's behind more crashes than any other driver."), repair("That can make Windows and apps crash."), loadTest("A few minutes of hard work shows whether it still falls over, and how warm it got."),
  ],
  back: (a) => ({ watch: a.what === "app" ? "appCrash" : "problems" }),
};

// ----- Turns off -----

const turnsOff: Guide = {
  id: "turns-off", say: "It turns off by itself",
  questions: [
    { id: "doing", ask: "What is it usually doing?", choices: [{ id: "load", say: "A game or heavy work" }, { id: "rest", say: "Nothing much" }, { id: "sleep", say: "Going to sleep, or asleep" }, { id: "any", say: "It varies" }] },
    { id: "room", ask: "Does anything else lose power at the same time?", when: (a) => a.doing !== "sleep", choices: [{ id: "yes", say: "Yes, a lamp or something else" }, { id: "no", say: "No, only this" }, { id: "unsure", say: "I don't know" }] },
  ],
  checks: [
    stops(undefined, 5, (a) => (a.doing === "sleep" ? ["sleep"] : a.doing === "load" ? ["heat", "limit", "power", "load"] : [])),
    { id: "warm", label: "Heat just before", needs: ["events", "history"], look: (f) => {
      const v = stopsView(f.events!, { kind: f.pc.kind, limits: limitsOf(f.pc), history: f.history!, power: null }, f.now), h = v?.steps.find((s) => s.id === "heat");
      if (!v || !h) return null;
      const at = /(\d+)°C at most/.exec(h.detail);
      return h.title === "Cool it down" ? look("Near its limit", []) : at ? ok(`${at[1]}°C at most`) : quiet("No readings from then");
    } },
    { id: "limit", label: "Graphics card's power", look: (f) => {
      const p = f.pc.parts?.gpu?.powerLimit;
      if (!p) return null;
      return p.usual != null && p.watts > p.usual ? look(`${p.watts} W, usually ${p.usual} W`, [cause("limit", 87, "The graphics card is set to draw more than usual", `It's set to ${p.watts} W, over its usual ${p.usual} W, so it asks more of the power supply.`, step("Set the graphics card's power limit back", "Put it back in the app that raised it, most often MSI Afterburner. It's free, and quick to try.", open(link("See the graphics card", "pc", { part: "gpu", tab: "specs" }))))]) : ok(`${p.watts} W, as it came`);
    } },
    // A blue screen restarts it, so it comes after repeated shutdowns that left no code.
    blueScreens(undefined, 80), hardware(),
    // Someone in a room where everything goes dark has the answer already: it goes ahead of what Rig read.
    { id: "room", label: "Power in the room", when: (a) => a.room === "yes", look: () => look("Drops too, you said", [cause("room", 99, "The power in the room drops", "When something else goes off too, it isn't the PC.", step("Try a socket on another circuit", "One in another room is enough to tell. If that ends it, have the wiring looked at, or put a battery backup (UPS) in between."))]) },
  ],
  also: (f, a) => [
    ...(a.doing === "sleep" ? [maybe("sleep", "It may not wake from sleep", "A driver or the BIOS that can't handle sleep looks like a shutdown.", step("Keep it from sleeping for a few days", "Open Settings, System, Power, and set sleep to Never. If it stays on, look at the graphics driver and the BIOS next."))] : []),
    laptop(f) ? maybe("charger", "The charger or battery may cut out", undefined, step("Use its own charger, in a wall socket", "Push it in firmly at both ends, with no power strip between."))
      : maybe("lead", "The power lead may be loose", undefined, step("Check the power lead and the wall socket", "Push the lead in at both ends and try another socket, with no power strip between. A power supply that's many years old or too small is the next to suspect.")),
    dust(f, "It may be switching off to stay safe", "A part that gets too hot turns the whole thing off."),
    loadTest("If it turns off during the test, that points at power, and Rig remembers what it was doing."),
    stock(f), memoryTest(f),
  ],
  back: () => ({ watch: "shutdown" }),
};


// ----- Freezes -----

/** Everything stops, not just one app. */
const whole = (a: GuideAnswers) => a.what !== "app";
const freezes: Guide = {
  id: "freezes", say: "It freezes",
  questions: [{ id: "what", ask: "What freezes?", choices: [{ id: "app", say: "One app" }, { id: "moment", say: "Everything, for a few seconds" }, { id: "stuck", say: "Everything, until I switch it off" }] }],
  checks: [
    { id: "hung", label: "Apps not responding", needs: ["running", "today"], when: (a) => a.what !== "stuck", look: (f) => {
      const c = fromSlow(f, /^not-responding$/, 10);
      return c.length ? look(c[0].title.replace(/ isn't responding$/, ""), c) : f.running!.apps ? ok("None right now") : quiet("Only the Rig app there can see it");
    } },
    memory((a) => a.what !== "stuck"), drive(), diskErrors(whole), resets(whole), hardware(whole), stops((a) => a.what === "stuck", 3, () => ["heat", "overclock", "memory"]), heat(whole),
  ],
  also: (f, a) => [
    ...(a.what === "app" ? [
      maybe("wait", "It may be waiting for something", "An app that opens a big file or waits for the internet looks frozen until it's done.", step("Give it a minute, then end it", "Performance shows whether it's still working. End closes it, and anything unsaved in it is lost.", open(link("See what's running", "running")))),
      maybe("app", "The app itself may be broken", undefined, step("Update it, or put it in again", "A newer version often fixes this. If not, uninstall it, restart and install it fresh.", open(link("Check for app updates", "apps")))),
    ] : []),
    ...(whole(a) ? [drivers("One that stops answering holds up everything else.")] : []),
    ...(a.what === "stuck" ? [stock(f), memoryTest(f)] : []),
    ...(fresh(f) ? [] : [restart]),
    repair("That can make Windows stop answering."),
    ...(a.what === "stuck" ? [] : [scan]),
  ],
  back: (a) => (a.what === "stuck" ? { watch: "shutdown" } : a.what === "app" ? { watch: "appCrash" } : null),
};

// ----- Sleep -----

const WAKE_OWN = "To do it yourself: open Device Manager, double-click the device, open Power Management and untick Allow this device to wake the computer.";
const APP_OWN = "To do it yourself: open Start, type cmd, right-click Command Prompt and choose Run as administrator, then type powercfg /requestsoverride PROCESS followed by the app's file name and SYSTEM DISPLAY AWAYMODE.";
const WAKER: Record<WakeDeviceKind, string> = { network: "the network card", wifi: "the Wi-Fi card", keyboard: "the keyboard", mouse: "the mouse", other: "it" };
/** The card that stops one device waking it. */
const stopWaking = (d: WakeDevice): GuideStep => step(`Stop ${WAKER[d.kind]} waking it`, `${d.kind === "mouse" ? "A key or the power button" : "The power button"} still wakes it. You can undo this.`, { do: { kind: "card", label: "Stop it waking…", step: { kind: "native", op: { name: "wake", device: d.name, allow: false } }, title: WAKE_WORDS.deviceDone(d.name, false), own: WAKE_OWN } });
const loose = (s: string) => s.toLowerCase().replace(/\((r|tm|c)\)/g, "").replace(/[^a-z0-9]/g, "");
const sleep: Guide = {
  id: "sleep", say: "It won't sleep, or wakes up",
  questions: [{ id: "what", ask: "What does it do?", choices: [{ id: "stays", say: "It stays awake" }, { id: "wakes", say: "It wakes up by itself" }, { id: "stuck", say: "It won't wake up again" }] }],
  checks: [
    { id: "awake", label: "What keeps it awake", needs: ["sleep"], when: (a) => a.what === "stays", look: (f) => {
      const v = f.sleep!, word = wordOf(f);
      if (v.missing.includes("requests")) return quiet("Windows didn't say");
      if (!v.awake.length) return ok("Nothing right now");
      return look(v.awake.length === 1 ? v.awake[0].name.replace(/\.exe$/i, "") : `${v.awake.length} things`, v.awake.map((w, n) => {
        const name = w.name.replace(/\.exe$/i, ""), title = `${name} ${w.what === "screen" ? "keeps the screen on" : "keeps it awake"}`, why = w.why ? `${w.why.replace(/\.$/, "")}.` : undefined;
        return cause(`awake:${w.name}`, 85 - n, title, why, w.exe
          ? step(`Have Windows ignore ${name}`, `The ${word} then sleeps on time even while ${name} runs. A video or download in it may stop when it does.`, { do: { kind: "card", label: "Stop it keeping it awake…", step: { kind: "native", op: { name: "wake", app: w.exe, allow: false } }, title: WAKE_WORDS.appDone(w.exe, false), own: APP_OWN } })
          : step(`Close what's using ${name}`, w.by === "driver" ? "Something is playing or recording through it. Close the apps that use it, then see if it sleeps." : "Open Sleep and wake to see what it is, then close it.", open(link("See sleep and wake", "sleep"))));
      }));
    } },
    { id: "woke", label: "What woke it at night", needs: ["sleep"], when: (a) => a.what === "wakes", look: (f) => {
      const v = f.sleep!, top = topNightWaker(v), n = v.wakes.filter((w) => w.night && onItsOwn(w)).length;
      if (v.missing.includes("wakes")) return quiet("Windows didn't say");
      if (!top) return ok("Nothing in 7 nights");
      const d = v.devices.find((x) => (x.label ? x.label === top.name : loose(x.name).startsWith(loose(top.name).slice(0, 12)))), often = plural(top.times, "time");
      const why = `${top.times === n ? `It woke it ${often}` : `It's behind ${top.times} of the ${n} wakes`} in the last 7 nights.`;
      if (d) return look(`${wakeDeviceName(d)}, ${often}`, [cause("waker", 90, `${wakeDeviceName(d)} wakes it`, why, stopWaking(d))]);
      if (top.kind === "timer") return look(`${top.name}, ${often}`, [cause("timers", 90, `${top.name} wakes it`, why, timersOff(f))]);
      return look(`${top.name}, ${often}`, [cause("waker", 80, `${top.name} wakes it`, why, step("See what can wake it", "Rig lists every device that may, with a switch for each.", open(link("See sleep and wake", "sleep"))))]);
    } },
    { id: "timers", label: "Wake timers", needs: ["sleep"], when: (a) => a.what === "wakes", look: (f) => {
      const v = f.sleep!, set = v.timerSetting, off = !!set && set.ac === "off" && (!laptop(f) || set.dc === "off");
      if (v.missing.includes("timers")) return quiet("Windows didn't say");
      if (off) return ok("Off");
      // With the setting unread, a timer that's set counts: it may well wake it.
      if (!v.timers.length) return ok(set ? "On, none set" : "None set");
      return look(`${v.timers.length} set`, [cause("timers", 75, v.timers.length === 1 ? `${v.timers[0].name} is set to wake it` : `${v.timers.length} timers are set to wake it`, "Updates and scheduled jobs use them to run at night.", timersOff(f))]);
    } },
    { id: "can", label: "Devices that can wake it", needs: ["sleep"], when: (a) => a.what === "wakes", look: (f) => {
      const v = f.sleep!;
      if (v.missing.includes("devices")) return quiet("Windows didn't say");
      // The one behind most wakes has its own line above.
      const top = topNightWaker(v), rest = v.devices.filter((d) => !top || !(d.label ? d.label === top.name : loose(d.name).startsWith(loose(top.name).slice(0, 12))));
      const pick = rest.find((d) => d.kind === "network" || d.kind === "wifi") ?? rest.find((d) => d.kind === "mouse"), says = v.devices.length ? plural(v.devices.length, "device") : "None";
      if (!pick) return ok(says);
      return { tone: "quiet", says, causes: [{ id: `can:${pick.name}`, title: `${wakeDeviceName(pick)} is allowed to wake it`, why: pick.kind === "mouse" ? "A bumped desk is enough." : "Traffic on the network can wake it at any hour.", likely: false, rank: 45, step: stopWaking(pick) }] };
    } },
    { id: "asleep", label: "Shutdowns while asleep", needs: ["events", "history"], when: (a) => a.what === "stuck", look: (f) => {
      const v = stopsView(f.events!, { kind: f.pc.kind, limits: limitsOf(f.pc), history: f.history!, power: null }, f.now), n = v?.stops.filter((s) => stopDuring(s) === "sleep").length ?? 0;
      return n ? look(`${n} in 30 days`, []) : ok("None in 30 days");
    } },
    resets((a) => a.what === "stuck"),
  ],
  also: (f, a) => [
    ...(a.what === "stays" ? [
      maybe("setting", "It may be set to stay on", undefined, step("Check when it's set to sleep", "Open Settings, System, Power, Screen and sleep. Never means it won't by itself. 15 to 30 minutes suits most people.")),
      maybe("tab", "A video or a call may be open", "A tab that plays or a call that never ended counts as someone being there.", step("Close the browser and chat apps for a night", "If it sleeps, open them again one at a time to find which.", open(link("See what's running", "running")))),
    ] : []),
    ...(a.what === "wakes" ? [maybe("updates", "Windows may wake it to update", undefined, timersOff(f))] : []),
    ...(a.what === "stuck" ? [
      maybe("fast-startup", "Fast startup may be getting in the way", "It mixes up a full shut down and sleep, and some PCs can't come back from it.", step("Turn off fast startup for a few days", "It then starts and wakes from a clean state. Rig can turn it back on.", { do: { kind: "card", label: "Turn off fast startup…", step: { kind: "recipe", id: "fastStartup", params: { state: "off" } }, title: "Turned fast startup off", own: "To do it yourself: open Control Panel, Power Options, Choose what the power buttons do, and untick Turn on fast startup." } })),
      graphicsDriver(f, "A screen that stays black after sleep is most often this."),
      maybe("bios", "The BIOS may be too old for this Windows", undefined, step("Update the BIOS", `Only from the maker's page for this ${laptop(f) ? "laptop" : "motherboard"}, and only on steady power.`, laptop(f) ? {} : open(link("See your BIOS", "pc", { part: "motherboard", tab: "bios" })))),
    ] : []),
    ...(a.what === "stuck" ? [] : [drivers("An old network or USB driver can hold it awake or wake it.")]),
    ...(fresh(f) ? [] : [restart]),
  ],
};
function timersOff(f: GuideFacts): GuideStep {
  return step("Turn wake timers off", `Updates and scheduled jobs then wait until the ${wordOf(f)} is awake. You can undo this.`, { do: { kind: "review", label: "Turn them off…", fix: [wakeTimersOff()] } });
}

// ----- Low on space -----

const letterOf = (d: DriveMap) => /([A-Z]):/.exec(d.volumes.join(" "))?.[1];
const roomy = (f: GuideFacts) => (f.pc.drives ?? []).filter((d) => letterOf(d) && d.freeGb != null && !d.blank);
const picked = (f: GuideFacts, a: GuideAnswers) => { const l = roomy(f); return l.find((d) => letterOf(d) === a.drive) ?? (l.length === 1 ? l[0] : l.find((d) => d.system) ?? l[0]); };
const space: Guide = {
  id: "space", say: "It's low on space",
  questions: [{ id: "drive", ask: "Which drive?", choices: (f) => roomy(f).map((d): GuideChoice => ({ id: letterOf(d)!, say: `${letterOf(d)}:, ${freeText(d)} of ${spaceText(d.sizeGb)}` })) }],
  checks: [
    { id: "free", label: "Free space", look: (f, a) => { const d = picked(f, a); return !d ? quiet("Not reported") : tight(d) ? look(freeText(d), []) : ok(`${freeText(d)} of ${spaceText(d.sizeGb)}`); } },
    { id: "clear", label: "Safe to clear", needs: ["space"], look: (f, a) => {
      const d = picked(f, a);
      if (d && !d.system) return null;
      // The same figure Storage shows beside Clear leftovers: what's ticked there from the start, nothing that can't come back.
      const tiles = cleanTiles(f.space!.sizes, `${(d && letterOf(d)) ?? "C"}:`), gb = clearWords(tiles, new Set(tiles.filter((t) => t.ticked).map((t) => t.id)), null).tickedGb;
      return gb < 1 ? ok("Under 1 GB") : look(`About ${spaceText(gb)}`, [cause("clear", 80, `About ${spaceText(gb)} is safe to clear`, "It's what Windows and apps leave behind and make again when they need it.", step("Clear leftovers", "Tick what goes. Your own files aren't in it.", open(link("Clear leftovers", "pc", { part: "ssd", tab: "drives", detail: "clear" }))))]);
    } },
    { id: "big", label: "What takes the most", look: (f, a) => {
      const d = picked(f, a), top = d?.fills.filter((x) => x.kind === "games" || x.kind === "files" || x.kind === "apps").sort((x, y) => y.gb - x.gb)[0], l = d && letterOf(d);
      if (!d || !top || !l) return quiet(d?.scanning ? "Rig is still measuring" : "Not measured yet");
      const name = top.top?.[0], says = `${top.label}, ${spaceText(top.gb)}`;
      const how = top.kind === "games" ? "Uninstall what you no longer play in its launcher. See that it keeps your saves online first." : top.kind === "apps" ? "Uninstall what you no longer use." : "Look at the biggest first: videos and old downloads take the most.";
      return top.gb < 10 ? ok(says) : look(says, [cause("big", 72, `${top.label} take ${spaceText(top.gb)} of ${l}:`, name ? `The biggest is ${name.name}, ${spaceText(name.gb)}.` : undefined, top.kind === "apps" ? step("Take out apps you don't use", how, open(link("See your apps", "apps"))) : step(top.kind === "games" ? "Take out games you don't play" : "Go through your biggest files", how, open(link("See the biggest", "pc", { part: "ssd", tab: "drives", detail: `big:${l}` }))))]);
    } },
    { id: "other", label: "Room on another drive", look: (f, a) => {
      const d = picked(f, a), to = roomy(f).filter((x) => x !== d && !x.external && (x.freeGb ?? 0) >= 50).sort((x, y) => y.freeGb! - x.freeGb!)[0];
      if (roomy(f).length < 2) return null;
      return to ? look(`${letterOf(to)}:, ${freeText(to)}`, [cause("move", 65, `${letterOf(to)}: has ${freeText(to)}`, "Videos, pictures and downloads work just as well from there.", step(`Move big folders to ${letterOf(to)}:`, "Windows keeps showing them where they were. Rig can put them back.", open(link("Move things", "pc", { part: "ssd", tab: "drives", detail: "move" }))))]) : ok("None with enough");
    } },
  ],
  also: () => [
    maybe("twice", "The same files may be there twice", undefined, step("Look for duplicates", "Rig compares files in your own folders and lists the ones that are the same.", open(link("Look for duplicates", "pc", { part: "ssd", tab: "drives", detail: "big" })))),
    maybe("bigger", "It may just be too small", "Once a drive has filled up twice, a bigger one saves the most time.", step("Add a bigger drive", "Rig shows which kinds fit.", open(link("See what fits", "upgrades")))),
  ],
  back: () => ({ alert: "drive-full" }),
};

// ----- Internet -----

const netDo = (o: NetFixOffer): GuideStep => (o.kind === "steps" ? step(o.title, o.why, { lines: o.steps })
  : step(o.title, o.why, { do: { kind: "card", label: "See what it does…", step: o.kind === "op" ? { kind: "native", op: o.op } : { kind: "recipe", id: o.recipe, params: {} }, title: o.title, own: "To do it yourself: open Settings, Network & internet, and pick your connection." } }));
const NET_BAD: Record<ChainId, string> = { adapter: "This PC has no working connection", link: "The Wi-Fi signal is weak", router: "The router doesn't answer well", dns: "Website names don't get looked up", internet: "The trouble is past your router", speed: "The cable runs slowly" };
const netCheck = (id: ChainId, label: string): GuideCheck => ({
  id, label, needs: ["network"],
  look: (f, a) => {
    const chain = networkChain(f.network!), n = chain.find((x) => x.id === id);
    if (!n) return null;
    const sub = n.tone === "skip" ? "not checked" : /^[A-Z][a-z]+(?:'t)? [a-z]|^No |^Signal$|^Connected$/.test(n.sub) ? n.sub.charAt(0).toLowerCase() + n.sub.slice(1) : n.sub;
    const says = [n.value, sub].filter((x) => x && x !== "—").join(", ");
    if (n.tone === "ok") return ok(says);
    if (n.tone === "quiet" || n.tone === "skip") return quiet(says.replace(/^./, (c) => c.toUpperCase()));
    // Another device that works clears the router and the line; one that doesn't puts them first.
    const shared = id === "router" || id === "internet", rank = (n.tone === "bad" ? 90 : 70) + (shared && a.who === "none" ? 8 : shared && a.who === "works" ? -30 : 0);
    const title = id === "dns" && n.tone === "warn" ? "Website names are slow to look up" : id === "adapter" ? NET_BAD.adapter.replace("PC", wordOf(f)) : NET_BAD[id];
    return look(says, networkFixes(f.network!, chain, wordOf(f)).filter((o) => o.node === id).map((o, k) => cause(`net/${o.id}`, rank - k * 0.1, title, `${n.label}: ${says.charAt(0).toLowerCase() === says.charAt(0) || n.value === "—" ? says : `${says}`}.`, netDo(o))));
  },
});
const internet: Guide = {
  id: "internet", say: "No internet, or it's slow",
  questions: [
    { id: "who", ask: "Does your phone or another device work on the same internet?", choices: [{ id: "works", say: "Yes, only this one has trouble" }, { id: "none", say: "No, nothing works" }, { id: "unsure", say: "I can't check" }] },
    { id: "what", ask: "What happens here?", choices: [{ id: "dead", say: "Nothing loads" }, { id: "slow", say: "It's slow" }, { id: "drops", say: "It drops now and then" }] },
  ],
  checks: [netCheck("adapter", "Connection"), netCheck("link", "Wi-Fi or cable"), netCheck("router", "Router"), netCheck("dns", "Website names (DNS)"), netCheck("internet", "Internet"), netCheck("speed", "Link speed")],
  also: (f, a) => {
    const tools = f.network ? networkTools(f.network) : [], tool = (id: string, title: string, why?: string) => { const t = tools.find((x) => x.id === id); return t ? [maybe(`net/${id}`, title, why, netDo(t))] : []; };
    const router = maybe("net/router", "The router may need a restart", "Routers slow down and drop connections after running for weeks.", step("Restart your router", "It takes about three minutes, and every device loses the internet meanwhile.", { lines: ["Unplug the router, and the modem if it's a separate box.", "Wait 30 seconds. Plug the modem in first and wait for its lights to settle.", "Plug the router in and give it two minutes."] }));
    const provider = maybe("net/provider", "Your provider may have an outage", undefined, step("Check your provider's status page", "Use your phone's mobile data. If other homes are out too, waiting is all there is to do."));
    // Rig got through from here, so what doesn't load is one site or one app.
    const through = f.network?.internet.received && f.network.dns.ms != null;
    return [
      ...(through && a.what === "dead" ? [maybe("net/browser", "The browser or the site may be the trouble", `Rig reaches the internet from this ${wordOf(f)} right now.`, step("Try another browser and another site", "If those work, clear the first browser's cache or turn its extensions off. If only one site stays down, the trouble is likely on its side."))] : []),
      ...(a.who === "none" ? [router, provider] : []),
      ...tool("restartAdapter", "The connection may be stuck", "It clears most trouble that only one device has."),
      maybe("vpn", "A VPN or proxy may be in the way", "When it loses its own server, everything stops with it.", step("Turn off any VPN for a moment", "Then look in Settings, Network & internet, Proxy, and see that no proxy is on that you didn't set.")),
      ...tool("flushDns", "Windows may have an old address saved", "A site that moved doesn't load until it's cleared."),
      ...(a.what !== "dead" ? [drivers("A new or old network driver can make it slow or drop out.")] : []),
      ...(a.who === "none" ? [] : [router]),
      ...tool("resetNetwork", "Its network settings may be damaged").map((c) => ({ ...c, step: { ...c.step, detail: "It puts Windows' network settings back to how they came. It needs a restart and can't be undone, so keep it for last." } })),
    ];
  },
};

// ----- Sound -----

const outputs = (f: GuideFacts) => f.devices?.sound?.outputs ?? [];
const mic = (a: GuideAnswers) => a.what === "mic";
const target = (f: GuideFacts, a: GuideAnswers) => (mic(a) ? defaultOf(f.devices?.sound?.inputs ?? []) ?? f.devices?.sound?.inputs[0] : outputs(f).find((e) => e.id === a.which) ?? defaultOf(outputs(f)) ?? outputs(f)[0]);
const deviceCard = (action: "restart" | "reinstall", id: string, name: string): GuideStep["do"] => {
  const cmd = deviceActionCommand(action, id, name), w = DEVICE_ACTION_WORDS[action];
  return typeof cmd === "string" ? undefined : { kind: "card", label: `${action === "restart" ? "Restart" : "Reinstall"} it…`, step: { kind: "command", cmd }, title: w.done(name), rigBuilt: w.title(name), own: action === "restart" ? "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Disable device, then Enable device." : "To do it yourself: right-click Start, open Device Manager, right-click the device, choose Uninstall device, then Action and Scan for hardware changes." };
};
/** A problem Windows reports for a device, with the card that most often clears it. */
const deviceCause = (f: DeviceFinding, d: Device | undefined, rank: number): GuideCause => {
  const act = findingAction(d), card = act && d && deviceCard(act, d.id, tidyName(d.name));
  return cause(f.id, rank, f.title, f.steps || undefined, card ? step(act === "restart" ? "Restart it" : "Set it up again", f.next, { do: card }) : step(FIND_STEP[f.what] ?? "Fix it at the device", f.next, f.fix ? { do: { kind: "review", label: "Review", fix: f.fix } } : {}));
};
const FIND_STEP: Partial<Record<DeviceFinding["what"], string>> = { battery: "Charge it", slowPort: "Move it to a USB 3 port", refresh: "Set its best refresh rate", problem: "Set it right" };
const sound: Guide = {
  id: "sound", say: "There's no sound",
  questions: [
    { id: "what", ask: "Where is it missing?", choices: [{ id: "all", say: "Everywhere" }, { id: "app", say: "In one app or game" }, { id: "mic", say: "People can't hear me" }] },
    { id: "which", ask: "What should it play through?", when: (a) => !mic(a), needs: ["devices"], choices: (f) => (f.devices === undefined ? "reading" : [...outputs(f).map((e): GuideChoice => ({ id: e.id, say: tidyName(e.name) })), ...(outputs(f).length ? [{ id: "missing", say: "It isn't in this list" }] : [])]) },
  ],
  checks: [
    { id: "goes", label: "Where sound goes", needs: ["devices"], when: (a) => !mic(a), look: (f, a) => {
      const list = outputs(f), now = defaultOf(list), want = list.find((e) => e.id === a.which);
      if (!f.devices!.sound) return quiet("Not reported");
      if (!list.length || a.which === "missing") return look(list.length ? "The one you want isn't there" : "Windows sees no speakers", [cause("missing", 90, "Windows doesn't see your speakers", "What isn't plugged in, paired or switched on isn't in its list.", step("Connect them again", "Push the plug in fully and try another socket. For wireless ones, charge them and switch them off and on.", { lines: [...(laptop(f) ? [] : ["The green socket at the back is the usual one."]), "A screen's speakers need its HDMI or DisplayPort cable, and its own volume up.", "Bluetooth ones: Settings, Bluetooth & devices, and pick them."] }))]);
      if (!now) return look("Nothing picked", []);
      return want && !want.isDefault ? look(tidyName(now.name), [cause("default", 92, `Sound goes to ${tidyName(now.name)}`, `So ${tidyName(want.name)} stays silent.`, step(`Switch to ${tidyName(want.name)}`, "Apps and calls play through it from then on. You can undo this.", { do: { kind: "card", label: "Switch to it…", step: { kind: "native", op: { name: "audioDefault", flow: "render", endpoint: want.id } }, title: SOUND_WORDS.render.done(want.name), own: "To do it yourself: open Settings, System, Sound, and pick the speaker under Output." } }))]) : ok(tidyName(now.name));
    } },
    { id: "mic", label: "Microphone in use", needs: ["devices"], when: mic, look: (f) => {
      const list = f.devices!.sound?.inputs, now = defaultOf(list ?? []);
      if (!list) return quiet("Not reported");
      if (!list.length) return look("Windows sees none", [cause("mic-missing", 90, "Windows sees no microphone", undefined, step("Connect it again", "Push the plug in fully, or try another USB port. A headset with one plug needs a socket that takes both."))]);
      return ok(now ? tidyName(now.name) : "Nothing picked");
    } },
    { id: "problem", label: "Sound devices", needs: ["devices"], look: (f) => {
      const mine = f.devices!.devices.filter((d) => d.kind === "audio"), off = mine.find(isTurnedOff), bad = deviceFindings(mine).filter((x) => x.what === "problem");
      if (bad.length) return look("One has a problem", bad.map((x, n) => deviceCause(x, mine.find((d) => d.id === x.device), 88 - n)));
      if (off) return look("One is turned off", [cause("off", 70, `${tidyName(off.name)} is turned off`, "Someone turned it off in Windows.", step("Turn it on again", "Right-click Start, open Device Manager, right-click it and choose Enable device."))]);
      return ok(mine.length ? "No problems" : "None listed");
    } },
    { id: "driver", label: "Sound driver", needs: ["drivers", "devices"], look: (f, a) => {
      const e = target(f, a), d = e && soundDriverOf(f.drivers!, e.id);
      if (!d) return quiet("Not reported");
      const back = rollbackTarget(d), lately = d.installed != null && f.now - d.installed < 30 * DAY;
      return back && lately ? look("Changed this month", [cause("sound-driver", 60, "Its driver changed this month", "If the sound went around then, the new one is the likely cause.", step("Go back to the driver before", "It takes a minute, and you can go forward again.", open(link("See the driver", "devices", { detail: `driver:${d.device}` }))))]) : ok(back ? "An older one is kept, too" : "In place");
    } },
  ],
  also: (f, a) => {
    const e = target(f, a), name = e && tidyName(e.name), card = e && deviceCard("restart", endpointDevice(e.id), name!), again = e && deviceCard("reinstall", endpointDevice(e.id), name!);
    const hear = e ? open(link(mic(a) ? "Test it" : "Play a test sound", "devices", { detail: `sound:${e.id}` })) : {};
    return [
      ...(mic(a) ? [
        maybe("mic-switch", "The microphone may be muted", "Many headsets have a switch or a button on the cable.", step("Unmute it and test it", "Rig's meter moves when it hears you, so you know at once.", hear)),
        maybe("mic-privacy", "Windows may be keeping apps from it", undefined, step("Let apps use the microphone", "Open Settings, Privacy & security, Microphone, and turn on access, for desktop apps too.")),
        maybe("mic-app", "The app may listen to another one", undefined, step("Pick it in the app", "In the call or chat app's own settings, look for Voice or Audio, and pick the microphone by name.")),
      ] : [
        ...(a.what === "app" ? [
          maybe("mixer", "That app may be muted by itself", "Windows keeps a volume for each app.", step("Check the volume mixer", "Right-click the speaker by the clock and choose Open volume mixer. With the app open, see that it isn't muted or at zero.")),
          maybe("app-out", "The app may play somewhere else", undefined, step("Pick the speakers in the app", "In its own audio settings, set the output to Default, then close it and open it again.")),
        ] : [maybe("volume", "It may be muted or turned down", "Rig can't read the volume, so check it yourself.", step("Turn it up", "Click the speaker by the clock and drag the volume up. Check the speakers' own dial too, and any mute key on the keyboard. Then play Rig's test sound.", hear))]),
      ]),
      ...(card ? [maybe("restart-sound", `${name} may be stuck`, undefined, step("Restart it", "Windows turns it off and on again. It's gone for a few seconds.", { do: card }))] : []),
      ...(again ? [maybe("reinstall-sound", "Its setup in Windows may be damaged", undefined, step("Set it up again", "Windows removes it and finds it again with a fresh driver.", { do: again }))] : []),
      ...(fresh(f) ? [] : [restart]),
    ];
  },
};

// ----- Games -----

const lib = (f: GuideFacts) => (f.history ? gameLibrary(f.history, insightContext(f.pc, f.now)).games : []);
const gameOf = (a: GuideAnswers) => (a.which && a.which !== "other" ? a.which : null);
const is = (...what: string[]) => (a: GuideAnswers) => what.includes(a.what);
const games: Guide = {
  id: "games", say: "A game stutters or won't start",
  questions: [
    { id: "what", ask: "What does it do?", choices: [{ id: "stutter", say: "It stutters or runs slowly" }, { id: "crash", say: "It closes or crashes" }, { id: "start", say: "It won't start" }] },
    { id: "which", ask: "Which game?", needs: ["history"], choices: (f) => { if (f.history === undefined) return "reading"; const l = lib(f).slice(0, 4); return l.length ? [...l.map((g): GuideChoice => ({ id: g.name, say: g.name })), { id: "other", say: "Another one, or all of them" }] : []; } },
  ],
  checks: [
    { id: "crashed", label: "Crashes in Windows' log", needs: ["events"], when: is("crash", "start"), look: (f, a) => {
      const g = gameOf(a), c = g ? gameCrashes(f.events!, g, f.now - MONTH) : null, i = issueOf(f, /^app-crash/);
      if (c) return look(plural(c.n, "crash", "crashes"), causesFor(f, { id: c.graphics ? "app-crash-graphics" : "app-crash", severity: "warn", title: `${g} crashed ${c.n === 1 ? "once" : `${c.n} times`} in 30 days`, body: c.graphics ? `${c.graphics === c.n ? (c.n === 1 ? "It was" : "Each was") : `${c.graphics} ${c.graphics === 1 ? "was" : "were"}`} in the graphics driver.` : "", action: "", go: "chat" }, 3));
      return i ? look("Found some", causesFor(f, i, 2, 60)) : ok(g ? "None from this game" : "No pattern");
    } },
    { id: "secure", label: "Secure Boot and security chip", needs: ["firmware"], when: is("start"), look: (f, a) => {
      const w = f.firmware!, off = [w.secureBoot === "off" || w.secureBoot === "legacy" ? "Secure Boot" : "", w.tpm === "off" || w.tpm === "none" ? "the security chip" : ""].filter(Boolean);
      if (w.secureBoot === "unknown" && w.tpm === "unknown") return quiet("Windows didn't say");
      // A game Rig has seen running here got past this before.
      if (off.length && gameOf(a)) return quiet(`${off.join(" and ").replace(/^./, (c) => c.toUpperCase())} off, but it has run here before`);
      return off.length ? look(`${off.join(" and ").replace(/^./, (c) => c.toUpperCase())} off`, [cause("secure", 85, `${off.join(" and ").replace(/^./, (c) => c.toUpperCase())} ${off.length > 1 ? "are" : "is"} off`, "Battlefield 6, Valorant and some other online games won't start without them.", step("Turn it on in the BIOS", w.secureBoot === "legacy" ? "Windows starts in the older BIOS mode here, which has to change first. Rig shows how." : "Rig can restart into the BIOS and show the page in your manual.", laptop(f) ? {} : open(link("See your BIOS", "pc", { part: "motherboard", tab: "bios" }))))]) : ok("Both on");
    } },
    running(is("stutter"), () => /^(background-|cpu-busy|built-in-graphics)/),
    { id: "heat", label: "Heat while playing", needs: ["history"], when: is("stutter", "crash"), look: (f, a) => {
      const g = gameOf(a), pts = f.history!.filter((p) => (g ? p.game === g : !!p.game)), lim = limitsOf(f.pc);
      const top = (k: "cpu" | "gpu") => Math.max(-Infinity, ...pts.map((p) => p[k] ?? -Infinity)), c = top("cpu"), v = top("gpu");
      if (!Number.isFinite(c) && !Number.isFinite(v)) return quiet("No readings from it yet");
      const says = [Number.isFinite(c) && `processor ${r(c)}°C`, Number.isFinite(v) && `graphics ${r(v)}°C`].filter(Boolean).join(", ").replace(/^./, (x) => x.toUpperCase());
      const near = v >= hotFrom(lim.gpu, lim.gpuGuess) ? (laptop(f) ? "graphics" : "graphics card") : c >= hotFrom(lim.cpu, lim.cpuGuess) ? "processor" : null;
      return near ? look(says, [{ ...dust(f, `The ${near} got close to its limit`, "Near its limit a part slows itself down to stay safe, and you feel that as stutter."), likely: true, rank: 78 }]) : ok(says);
    } },
    { id: "mem", label: "Memory while playing", needs: ["history"], when: is("stutter"), look: (f, a) => {
      const g = gameOf(a), pts = f.history!.filter((p) => (g ? p.game === g : !!p.game) && p.mem != null), top = Math.max(-Infinity, ...pts.map((p) => p.mem!));
      if (!pts.length) return quiet("No readings from it yet");
      return top >= 90 ? look(`${r(top)}% at most`, [cause("mem", 74, `Memory got ${r(top)}% full while playing`, "When it runs out, Windows moves things to the drive, and the game waits.", step("Close other apps while you play", "Browsers take the most. If it still fills up, more memory is the real fix.", open(link("See what's running", "running"))))]) : ok(`${r(top)}% at most`);
    } },
    { id: "ready", label: "Windows' game settings", needs: ["games"], when: is("stutter"), look: (f) => {
      const rows = readyRows({ read: f.games!, gameMode: f.pc.settings?.gameMode, plans: f.pc.settings?.powerPlans, kind: f.pc.kind, displays: (f.pc.displays ?? []).map((d) => ({ name: d.name, refreshHz: d.refreshHz, maxRefreshHz: d.maxRefreshHz })) }).filter((x) => !x.maybe);
      const off = rows.filter((x) => !x.ready && x.step);
      const RANK: Record<string, number> = { powerPlan: 82, gameMode: 76, refresh: 70, captures: 68, windowedGames: 62, hags: 60 };
      return off.length ? look(off.length === 1 ? off[0].name : `${off.length} could be better`, off.map((x) => cause(`ready:${x.id}`, RANK[x.id] ?? 55, `${x.name}: ${x.now.charAt(0).toLowerCase()}${x.now.slice(1)}`, x.why, step(`Set it to ${/ Hz$/.test(x.suggest!) ? x.suggest : x.suggest!.charAt(0).toLowerCase() + x.suggest!.slice(1)}`, `${x.note ? `${x.note} ` : ""}${x.when ? `It takes effect ${x.when}. ` : ""}You can undo it.`,
        { do: x.step!.kind === "fix" ? { kind: "review", label: "Review", fix: [x.step!.call] } : { kind: "card", label: "Change it…", step: x.step as never, title: `Changed ${x.name}`, own: "To do it yourself: open Ready for games on the Games page, which says where Windows keeps it." } })))) : ok("All set for games");
    } },
    resets(is("stutter", "crash")),
    { ...drive(is("stutter")), id: "drive" },
  ],
  also: (f, a) => {
    const verify = maybe("verify", "Some of the game's files may be damaged", undefined, step("Have its launcher check its files", "In Steam: right-click the game, Properties, Installed Files, Verify. Others call it Verify or Repair. Your saves stay."));
    const overlay = maybe("overlay", "An overlay may get in its way", "Discord, Steam and recording apps draw over games, and some games don't take it well.", step("Turn overlays off for one try", "Switch off the overlay in each app's own settings, then start the game."));
    const driver = graphicsDriver(f, "New games are often made for the newest one.");
    return [
      ...(a.what === "start" ? [verify, maybe("admin", "Another copy may still be running", undefined, step("End it, then start it again", "Look for the game or its launcher under Apps in Performance, end it, and start it fresh.", open(link("See what's running", "running")))), driver, overlay] : []),
      ...(a.what === "crash" ? [verify, driver, overlay, stock(f), memoryTest(f)] : []),
      ...(a.what === "stutter" ? [
        maybe("settings", "It may ask more than this " + wordOf(f) + " has", undefined, step("Lower its settings one step", "Textures, shadows and ray tracing cost the most. Then cap the frame rate a little under what it reaches.")),
        driver, overlay, verify,
        maybe("fit", "A stronger part may be what's missing", undefined, step("See what an upgrade would do", "Rig shows what fits and which part holds games back.", open(link("See what fits", "upgrades")))),
      ] : []),
    ];
  },
  back: (a) => (a.what === "crash" ? { watch: "appCrash" } : null),
};

// ----- A device -----

const KIND_OF: Record<string, readonly DeviceKind[]> = { input: ["mouse", "keyboard", "controller"], bluetooth: ["bluetooth"], screen: ["monitor"], camera: ["camera"], usb: ["usb", "other"] };
const printer = (a: GuideAnswers) => a.kind === "printer";
const ofKind = (f: GuideFacts, a: GuideAnswers) => f.devices?.devices.filter((d) => (KIND_OF[a.kind] ?? []).includes(d.kind)) ?? [];
const printersOf = (f: GuideFacts) => f.devices?.printers?.list.filter((p) => !p.builtIn) ?? [];
const theDevice = (f: GuideFacts, a: GuideAnswers) => { const l = ofKind(f, a); return l.find((d) => d.id === a.which) ?? (a.which === "missing" ? undefined : l.length === 1 ? l[0] : undefined); };
const thePrinter = (f: GuideFacts, a: GuideAnswers) => { const l = printersOf(f); return l.find((p) => p.name === a.which) ?? (a.which === "missing" ? undefined : l.length === 1 ? l[0] : undefined); };
const wireless = (d: Device | undefined, a: GuideAnswers) => a.kind === "bluetooth" || !!d && /^bth/i.test(d.id);
const connect = (f: GuideFacts, a: GuideAnswers): GuideStep => (a.kind === "printer" ? step("Add it again", `${thePrinter(f, a) ? "Remove it first." : "See that it's on, and on the same Wi-Fi or its cable in."} Open Settings, Bluetooth & devices, Printers & scanners, and choose Add device.`)
  : a.kind === "bluetooth" ? step("Pair it again", "Charge it and put it in pairing mode, most often by holding its button until a light blinks. Then open Settings, Bluetooth & devices, and choose Add device.")
    : a.kind === "camera" ? step("See that the camera is on", `${laptop(f) ? "Look for a shutter over the lens, or a key with a camera on it." : "Look for a shutter over the lens."} For one on a cable, try another port.`)
    : a.kind === "screen" ? step("Check the screen's cable", `Push it in at both ends${laptop(f) ? "" : ", into the graphics card and not the motherboard,"} and pick the right input with the screen's own buttons.`)
      : step("Try another port and another cable", `Plug it straight into the ${wordOf(f)}, with no hub between. If it doesn't work on another ${laptop(f) ? "computer" : "PC"} either, the device itself is broken.`));
const device: Guide = {
  id: "device", say: "A device doesn't work",
  questions: [
    { id: "kind", ask: "What kind of device?", choices: [{ id: "input", say: "Mouse, keyboard or controller" }, { id: "printer", say: "Printer" }, { id: "bluetooth", say: "Bluetooth" }, { id: "screen", say: "Screen" }, { id: "camera", say: "Camera" }, { id: "usb", say: "USB drive or something else" }, { id: "sound", say: "Speakers, headphones or microphone", to: { guide: "sound" } }] },
    { id: "which", ask: "Which one?", needs: ["devices"], choices: (f, a) => {
      if (f.devices === undefined) return "reading";
      const l = printer(a) ? printersOf(f).map((p): GuideChoice => ({ id: p.name, say: p.name })) : ofKind(f, a).slice(0, 7).map((d): GuideChoice => ({ id: d.id, say: tidyName(d.name) }));
      return l.length ? [...l, { id: "missing", say: "It isn't in this list" }] : [];
    } },
  ],
  checks: [
    { id: "seen", label: "Does Windows see it", needs: ["devices"], look: (f, a) => {
      const d = theDevice(f, a), p = printer(a) ? thePrinter(f, a) : undefined;
      if (d || p) return ok("Yes");
      return look("No", [cause("missing", 90, "Windows doesn't see it", "So the trouble is before Windows: its power, its cable or its connection.", connect(f, a))]);
    } },
    { id: "problem", label: "What Windows says of it", needs: ["devices"], when: (a) => !printer(a), look: (f, a) => {
      const d = theDevice(f, a);
      if (!d) return null;
      if (isTurnedOff(d)) return look("Turned off", [cause("off", 90, `${tidyName(d.name)} is turned off`, "Someone turned it off in Windows.", step("Turn it on again", "Right-click Start, open Device Manager, right-click it and choose Enable device."))]);
      const found = deviceFindings([d]).filter((x) => x.what !== "refresh" || a.kind === "screen");
      return found.length ? look(found[0].what === "problem" ? `Problem code ${d.problem}` : found[0].what === "battery" ? `Battery at ${d.batteryPercent}%` : found[0].what === "slowPort" ? "On a slow USB port" : `${d.refreshHz} of ${d.maxRefreshHz} Hz`, found.map((x, n) => deviceCause(x, d, (x.what === "refresh" ? 40 : 88) - n))) : ok("No problems");
    } },
    { id: "printer", label: "The printer and its queue", needs: ["devices"], when: printer, look: (f, a) => {
      const all = f.devices!.printers, p = thePrinter(f, a);
      if (!all) return quiet("Not reported");
      if (all.spooler === "stopped") return look("The print service is stopped", [cause("spooler", 95, "Windows' print service is stopped", "Nothing prints until it runs.", step("Restart it", "The service starts with Windows. Save your work, then choose Start, Power, Restart."))]);
      if (!p) return null;
      if (!printerNeedsLook(p)) return ok("Ready, nothing stuck");
      const by = printerSteps(p), says = p.stuck ? `${plural(p.stuck, "job")} stuck` : p.state === "offline" ? "Offline" : p.state === "paused" ? "Paused" : "Has a problem";
      return look(says, [
        ...(by ? [cause("printer", 90, `${p.name} is ${p.state === "offline" ? "offline" : p.state === "paused" ? "paused" : "waiting for something"}`, undefined, step(p.state === "offline" ? "Bring it back online" : p.state === "paused" ? "Start its queue again" : "Look at the printer", by.length > 1 ? "Then print something short." : by[0], by.length > 1 ? { lines: by } : {}))] : []),
        ...(p.stuck ? [cause("queue", by ? 85 : 90, `${plural(p.stuck, "job")} ${p.stuck === 1 ? "is" : "are"} stuck in its queue`, "One that's stuck holds up everything after it.", step("Clear the queue", "It cancels every job waiting here. Print them again after.", { do: { kind: "card", label: "Clear stuck jobs…", step: { kind: "native", op: { name: "printerAdmin", printer: p.name, action: "clearJobs" } }, title: `Cleared the queue of ${p.name}`, own: "To do it yourself: open Settings, Bluetooth & devices, Printers & scanners, pick the printer, Open print queue, and cancel each job." } }))] : []),
      ]);
    } },
    { id: "driver", label: "Its driver", needs: ["drivers", "devices"], when: (a) => !printer(a) && a.kind !== "screen", look: (f, a) => {
      const d = theDevice(f, a), v = d && f.drivers!.devices.find((x) => x.device.toUpperCase() === d.id.toUpperCase());
      if (!d) return null;
      if (!v) return ok("Windows' own");
      const back = rollbackTarget(v), lately = v.installed != null && f.now - v.installed < 30 * DAY;
      return back && lately ? look("Changed this month", [cause("driver", 62, "Its driver changed this month", "If it stopped working around then, the new one is the likely cause.", step("Go back to the driver before", "It takes a minute, and you can go forward again.", open(link("See the driver", "devices", { detail: `driver:${v.device}` }))))]) : ok("In place");
    } },
  ],
  also: (f, a) => {
    const d = theDevice(f, a), p = printer(a) ? thePrinter(f, a) : undefined, can = d ? deviceActions(d) : [], name = d && tidyName(d.name);
    const cardOf = (x: "restart" | "reinstall") => (d && can.includes(x) ? deviceCard(x, d.id, name!) : undefined), again = cardOf("restart"), anew = cardOf("reinstall");
    return [
      ...(a.kind === "camera" ? [maybe("privacy", "Windows may be keeping apps from it", "Some laptops also have a shutter or a key that turns it off.", step("Let apps use the camera", "Open Settings, Privacy & security, Camera, and turn on access, for desktop apps too."))] : []),
      ...(p ? [
        ...(p.isDefault ? [] : [maybe("printer-default", "The app may be printing to another one", "Apps pick the default printer first, and this isn't it.", step("Make it the default", "Then print again. You can undo this.", { do: { kind: "card", label: "Make it the default…", step: { kind: "native", op: { name: "printer", printer: p.name, action: "default" } }, title: `Made ${p.name} the default printer`, own: "To do it yourself: open Settings, Bluetooth & devices, Printers & scanners, pick the printer, and choose Set as default." } }))]),
        maybe("printer-off", "The printer may be stuck itself", undefined, step("Turn the printer off and on", "Unplug it for 30 seconds and give it a minute to come back. If the test page prints, look at the app or the file next.", { do: { kind: "card", label: "Print a test page…", step: { kind: "native", op: { name: "printer", printer: p.name, action: "testPage" } }, title: `Printed a test page on ${p.name}`, own: "To do it yourself: open Settings, Bluetooth & devices, Printers & scanners, pick the printer, and choose Print test page." } })),
      ] : []),
      ...(wireless(d, a) ? [maybe("battery", "It may be low on charge, or connected to something else", "A headset or controller stays with the last thing it was used with.", step("Charge it, and turn Bluetooth off on your phone", "Then switch it off and on again."))] : []),
      ...(a.kind === "screen" ? [graphicsDriver(f, "A screen that flickers or goes black is often this.")] : []),
      ...(again ? [maybe("restart-device", "It may be stuck", undefined, step("Restart the device", "Windows turns it off and on again. It's gone for a few seconds.", { do: again }))] : []),
      ...(p ? [maybe("printer-again", "Its setup in Windows may be damaged", undefined, connect(f, a))] : []),
      ...(p || a.which === "missing" ? [] : [maybe("connect", a.kind === "bluetooth" ? "Its pairing may be broken" : "The cable or connection may be the cause", undefined, connect(f, a))]),
      ...(a.which === "missing" || (!d && !p) ? [drivers("Windows can miss a device when the driver for its port is old or gone.")] : []),
      ...(anew ? [maybe("reinstall", "Its setup in Windows may be damaged", undefined, step("Set it up again", "Windows removes it and finds it again with a fresh driver.", { do: anew }))] : []),
      ...(fresh(f) ? [] : [restart]),
    ];
  },
};

// ----- All of them -----

/** Most asked first. */
export const GUIDES: readonly Guide[] = [slow, internet, sound, crashes, turnsOff, freezes, games, hot, loud, space, sleep, device];
export const guideOf = (id: string): Guide | undefined => GUIDES.find((g) => g.id === id);

/** The findings Rig already has that say what's behind a problem, for its line in the list. */
const FOUND: Partial<Record<GuideId, RegExp>> = {
  slow: /^(mem-full|windows-on-hdd)$/, crashes: /^(crashes|whea-fatal|driver-resets)$/, "turns-off": /^shutdowns/, hot: /^(cpu|gpu)-(hot|warm)/, space: /^vol-/, games: /^app-crash/,
};
/** What Rig already found about a problem, that needs a look. */
export const guideFound = (id: GuideId, issues: readonly Issue[] | undefined): Issue | undefined => (FOUND[id] ? issues?.find((i) => FOUND[id]!.test(i.id) && (i.severity === "warn" || i.severity === "bad")) : undefined);
