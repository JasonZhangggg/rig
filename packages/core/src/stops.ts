// The times the PC turned off with no blue screen and without shutting down: what Windows wrote down about them, what
// that means, and what to check, in the order worth checking. Home's finding and the Events page both read this, so they
// give the same count and the same steps. The order follows Microsoft's own guide for Kernel-Power 41
// (learn.microsoft.com/troubleshoot/windows-client/performance/event-id-41-restart): with no crash code, power first,
// then any overclock, memory, heat; then the drivers and firmware a stop on the way to sleep points at.

import { hotFrom } from "./limits";
import { machineWord } from "./machineWord";
import { describeChange } from "./changes";
import type { HistoryPoint, IssueStep, PC } from "./model";
import { oneEach, stopDuring, suddenStops, writtenAt } from "./oneEach";
import type { PCEvent } from "./recordings";

const MIN = 60_000, DAY = 864e5;
/** How far back stops are counted, and how recent the last has to be for Home to say something. */
export const STOPS_DAYS = 30;
export const STOPS_RECENT_DAYS = 14;

/** One thing to check: what to do, and what in Rig helps, when there is something. */
export interface StopStep extends IssueStep { id: "power" | "sleep" | "overclock" | "limit" | "load" | "memory" | "heat" | "driver" | "bios" | "battery" }

/** A load test the PC turned off in: which parts were working, how far it got, and the hottest either was. */
export interface CutTest { /** When Windows wrote about the stop. */ at: number; target: "cpu" | "gpu" | "both"; ranFor: number; hottest?: number }

export interface StopsView {
  /** Newest first. */
  stops: PCEvent[];
  title: string;
  /** What was written down, and what that means: a sentence each. */
  says: string[];
  /** In the order to try them. */
  steps: StopStep[];
  /** When Windows wrote about the last one. */
  at: number;
  /** Where it stands since the last one: a line, and whether two quiet weeks say it's fixed. */
  since: { days: number; fixed: boolean; line: string };
}

export interface StopLimits { cpu?: number; gpu?: number; gpuGuess?: boolean }

/** What the PC was doing in the half hour before a moment, from its history. Null when Rig has no readings from then. */
export function beforeStop(history: readonly HistoryPoint[], t: number, from: { cpu: number; gpu: number; unsure: number }) {
  const pts = history.filter((p) => p.t <= t && t - p.t <= 30 * MIN);
  if (!pts.length) return null;
  const hot = pts.find((p) => (p.cpu ?? -Infinity) >= from.cpu || (p.gpu ?? -Infinity) >= from.gpu);
  return {
    hot: hot ? ((hot.gpu ?? -Infinity) >= from.gpu ? "graphics card" as const : "processor" as const) : null,
    // Warm for a card whose own limit Rig doesn't know: neither hot nor normal.
    unsure: !hot && pts.some((p) => (p.gpu ?? -Infinity) >= from.unsure),
    busy: pts.some((p) => p.busy || (p.gpuLoad ?? 0) >= 60),
    game: pts.map((p) => p.game).find((g) => !!g) ?? null,
    top: Math.max(...pts.flatMap((p) => [p.cpu ?? -Infinity, p.gpu ?? -Infinity])),
  };
}

export const hotLines = (l: StopLimits) => ({ cpu: hotFrom(l.cpu), gpu: hotFrom(l.gpu, l.gpuGuess), unsure: l.gpuGuess ? hotFrom(l.gpu) : Infinity });

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const some = (n: number, of: number) => (of === 1 ? "It" : n === of ? (n === 2 ? "Both" : `All ${n}`) : `${n} of the ${of}`);

/** The stops of the last month and what to do about them, or null when there were none. */
export function stopsView(events: readonly PCEvent[], pc: { kind: PC["kind"]; limits: StopLimits; history?: readonly HistoryPoint[]; /** The graphics card's power limit, when the driver says it. */ power?: NonNullable<PC["parts"]>[string]["powerLimit"] | null; test?: CutTest | null }, now: number): StopsView | null {
  const all = oneEach(events), stops = suddenStops(all, now, STOPS_DAYS), n = stops.length;
  if (!n) return null;
  const word = machineWord(pc.kind), laptop = pc.kind === "laptop";
  const asleep = stops.filter((s) => stopDuring(s) === "sleep").length, held = stops.filter((s) => stopDuring(s) === "button").length;
  const hardware = stops.filter((s) => all.some((e) => e.kind === "hardware" && e.level !== "warning" && e.t >= s.t - 30 * MIN && e.t <= writtenAt(s) + 15 * MIN)).length;
  const seen = stops.map((s) => beforeStop(pc.history ?? [], s.t, hotLines(pc.limits))).filter((s) => !!s);
  const hot = seen.filter((s) => s.hot).length;

  const says = [
    hardware ? `Windows wrote down a hardware error around ${hardware === n ? (n === 1 ? "it" : "each") : `${hardware} of the ${n}`}, so a part or its power is the likely cause.`
      : `Windows wrote no crash code and no hardware error for ${n === 1 ? "it" : n === 2 ? "either" : "any of them"}. It had no time to: the ${word} lost power, or froze until it was switched off. That points at power or a part, not at an app.`,
    asleep ? `${some(asleep, n)} came while it was going to sleep or asleep.` : "",
    held ? `${held === n && n === 1 ? "The power button was" : `For ${held === n ? (n === 2 ? "both" : "all of them") : held}, the power button was`} held in. If that was you, because it had frozen, the freeze is what to look for.`
      : "A power cut, or the power button held in, looks the same to Windows, so it could be that.",
  ].filter(Boolean);

  const over = pc.power?.usual != null && pc.power.watts > pc.power.usual ? { watts: pc.power.watts, usual: pc.power.usual } : null;
  const cut = pc.test && stops.some((s) => Math.abs(writtenAt(s) - pc.test!.at) <= 15 * MIN) ? pc.test : null;
  if (cut) says.unshift(`${n === 1 ? "It" : "One"} came ${lasted(cut.ranFor)} into Rig's ${TESTED[cut.target]} test${cut.hottest != null && !hot ? `, and nothing was hot: ${cut.hottest}°C at most` : ""}. That points at power.`);
  const limit: StopStep | false = !!over && {
    id: "limit", title: "Set the graphics card's power limit back",
    detail: `It's set to ${over.watts} W, over its usual ${over.usual} W, so it asks more of the power supply. Put it back in the app that raised it, most often MSI Afterburner. It's free, and quick to try.`,
    open: { label: "See the graphics card", go: "pc", part: "gpu", tab: "specs" },
  };
  const power: StopStep = laptop
    ? { id: "power", title: "Check the charger", detail: "Use the charger that came with it, pushed in firmly at both ends, in a wall socket rather than a power strip.", }
    : { id: "power", title: "Check the power lead and the power supply", detail: "Push the lead in at both ends and try another wall socket, with no power strip between. Then switch it off at the back, unplug it, and push in the big plug on the motherboard and the ones on the graphics card. If it keeps happening, the power supply is the part to test or swap.", open: { label: "See which cables go where", go: "pc", part: "motherboard", tab: "cables" } };
  const heat: StopStep = {
    id: "heat", title: hot ? "Cool it down" : "Check the heat just before",
    detail: hot ? `Rig saw it near its limit just before ${hot === n ? (n === 1 ? "it" : "each") : `${hot} of the ${n}`}, and a ${word} switches itself off to stay safe. Clean out the dust and check that every fan spins.`
      : seen.length ? `Rig has readings from just before ${seen.length === n ? (n === 1 ? "it" : n === 2 ? "both" : `all ${n}`) : `${seen.length} of the ${n}`}, ${Math.max(...seen.map((s) => s.top))}°C at most, so heat doesn't look like the cause.`
        : `Rig has no readings from just before ${n === 1 ? "it" : "them"}. If the ${word} feels hot or its fans roar, clean out the dust first.`,
    open: { label: "See the readings", go: "logs" },
  };
  const steps: (StopStep | false)[] = [
    hot > 0 && heat,
    limit,
    power,
    laptop && { id: "battery", title: "Check the battery", detail: "A worn battery can cut out with charge left. Run it on the charger for a few days and see if it stops.", open: { label: "See the battery", go: "pc", part: "battery", tab: "life" } },
    asleep > 0 && { id: "sleep", title: "Keep it from sleeping for a few days", detail: `A driver or the BIOS that can't handle sleep turns a ${word} off like this. Turn off fast startup too, so it always starts fresh. If it stays on, update those two.`, open: { label: "Turn off fast startup", recipe: { id: "fastStartup", state: "off" } } },
    { id: "overclock", title: laptop ? "Undo any overclock or undervolt" : over ? "Undo any other overclock" : "Undo any overclock or raised power limit", detail: `Put the graphics card and processor back to their defaults for a week, in the tool that changed them${laptop ? "" : ", like MSI Afterburner"}, or in the BIOS.${laptop ? "" : " A power limit over the default asks more of the power supply."}`, open: { label: "See the graphics card", go: "pc", part: "gpu", tab: "specs" } },
    { id: "load", title: "See if it stays on under load", detail: `${cut ? "Test it again once you've changed something" : "Rig works the processor and graphics card hard for a few minutes"}. Save your work first: a weak ${laptop ? "charger or battery" : "power supply"} can turn it off, and Rig notes it if it does.`, open: { label: "Open the load test", go: "test" } },
    { id: "memory", title: "Test the memory", detail: "Windows' own test takes about 20 minutes and restarts it.", open: { label: "See the memory test", go: "pc", part: "ram", tab: "test" } },
    !hot && heat,
    { id: "driver", title: "Update the drivers", detail: "The graphics and chipset drivers first. If it began right after one changed, go back to the one before.", open: { label: "See the drivers", go: "devices" } },
    { id: "bios", title: "Update the BIOS", detail: `Only from the maker's own page for this ${laptop ? "laptop" : "motherboard"}, and only if the ${word} stays on long enough to finish.`, ...(laptop ? {} : { open: { label: "See your BIOS", go: "pc", part: "motherboard", tab: "bios" } as const }) },
  ];
  return { stops, title: `${pc.kind === "laptop" ? "The laptop" : `The ${word}`} turned off without shutting down ${times(n)}`, says, steps: steps.filter((s) => !!s), at: Math.max(...stops.map(writtenAt)), since: sinceLast(all, stops, pc.power, now) };
}

const TESTED = { cpu: "processor", gpu: "graphics card", both: "processor and graphics card" } as const;
/** "2 min 10 s" */
export const lasted = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min${Math.round(s % 60) ? ` ${Math.round(s % 60)} s` : ""}`);
const dayOf = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * How long it has stayed on since the last stop, and what changed since then: the graphics card's power limit where Rig
 * saw it move, or a graphics driver. A few quiet days say little about something that comes every day or two, and two
 * weeks say a lot.
 */
function sinceLast(all: readonly PCEvent[], stops: readonly PCEvent[], power: Parameters<typeof stopsView>[1]["power"], now: number): StopsView["since"] {
  const last = stops[0].t, days = Math.floor((now - last) / DAY), fixed = stops.length >= 2 && days >= STOPS_RECENT_DAYS;
  const moved = power?.changed && power.changed.at > last ? `the graphics card's power limit went from ${power.changed.from} W to ${power.watts} W on ${dayOf(power.changed.at)}` : "";
  const driver = all.filter((e) => e.kind === "change" && e.t > last).map(describeChange).find((c) => c?.graphics && c.type === "driver");
  const change = moved || (driver ? `${driver.what} went in on ${dayOf(driver.t)}` : "");
  const quiet = days < 1 ? "less than a day" : days === 1 ? "a day" : `${days} days`;
  return { days, fixed, line: fixed ? `None for ${quiet}${change ? `, since ${change}` : ""}. Looks fixed.`
    : `${days < 1 ? "The last one was less than a day ago" : `None for ${quiet}`}${change ? `. Since then, ${change}` : ""}. Two weeks without one would say it's fixed.` };
}

/** Whether a view's last stop is recent enough, and there are enough of them, for Home to bring it up. One alone is most often a power cut or the button. */
export const stopsMatter = (v: StopsView | null, now: number): v is StopsView => !!v && v.stops.length >= 2 && now - v.stops[0].t < STOPS_RECENT_DAYS * DAY;
