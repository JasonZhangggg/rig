// Turns readings and settings into the issues and health score people see.
// Pure functions, so they run the same on the desktop, the server and in tests.

import { HISTORY_WINDOW_MS, STABILITY, type HealthPart, type Issue, type Severity } from "./model";
import { diagnose, driveTrouble, WEAR_CRITICAL, WEAR_LOW, type Finding, type HealthInput } from "./diagnose";
import { windowsDrive, boostsToLimit, cardChip, cpuLimit, cpuTemp, gpuLimit, gpuLimitKnown, gpuTemp, limitText, mobileChip, reached, throttlingHard, hotFrom, tooHotFrom } from "./limits";
import { safetyFindings } from "./safety";
import { backupView } from "./backups";
import { batteryHolds } from "./battery";
import { fullMeans, isRecoveryVolume, spaceText } from "./space";
import { machineWord } from "./machineWord";
import { findSensor, ramSensor, type Inventory, type PCKind } from "./telemetry";
import { suggestedOff } from "./startup";
import { diskKey, driveName } from "./driveName";
import { refreshFix } from "./actions";
import { BOOT_SLOW_DESKTOP_MS, bootLine, bootSummary, durationWords } from "./boot";
import { clearlyHeavy, perHourText, sleepCause, sleepsOf, sleepWhenSaid } from "./sleeps";

export type { Finding, HealthInput } from "./diagnose";
export { cpuLimit, cpuTemp, gpuLimit, gpuTemp } from "./limits";


/** Processor load at or under this, in percent, counts as at rest; at or over BUSY_LOAD as working hard. */
export const REST_LOAD = 30;
export const BUSY_LOAD = 60;
/** A battery holding less than this share of its first charge, in percent, is worth replacing. Upgrades uses the same line. */
export const BATTERY_REPLACE = 70;

/**
 * At its limit as it's built to be: a processor that boosts to its limit (see
 * boostsToLimit), working hard enough for that to be normal. A laptop's from
 * just over rest, since its cooling is sized to reach the limit; a desktop's
 * from BUSY_LOAD.
 */
export function limitByDesign(inv: Inventory, load: number | null | undefined): boolean {
  return cpuLimitByDesign(inv.cpu.name, inv.machine.kind, load);
}

/** limitByDesign from the processor's name and the machine's kind, for screens that have the PC rather than its inventory. */
export function cpuLimitByDesign(cpu: string, kind: PCKind | undefined, load: number | null | undefined): boolean {
  if (load == null || !boostsToLimit(cpu, kind)) return false;
  return kind === "laptop" || mobileChip(cpu) ? load > REST_LOAD : load >= BUSY_LOAD;
}

/**
 * A part is running hot: near its limit (hotFrom), and not a processor working hard that's built to run there. With
 * `cpu`, the processor's name, a `load` that's normal for its limit is as built (cpuLimitByDesign).
 */
export function runsHot(temp: number | null | undefined, limit: number | undefined, o: { guess?: boolean; cpu?: string; kind?: PCKind; load?: number | null } = {}): boolean {
  return temp != null && temp >= hotFrom(limit, o.guess) && !(o.cpu && cpuLimitByDesign(o.cpu, o.kind, o.load));
}

const ghz = (mhz: number) => `${(mhz / 1000).toFixed(1)} GHz`;

/** Memory in use, in percent, at or over this counts as full. */
export const MEM_FULL = 90;
/** History windows in a row memory has to average MEM_FULL in, half an hour, before it's a thing to look at. */
export const MEM_FULL_WINDOWS = 3;

/**
 * Memory full now and through the last half hour of history: the latest MEM_FULL_WINDOWS ten-minute windows each
 * averaged MEM_FULL or more. Null when it isn't, including when use has just fallen, so the finding goes by itself.
 */
export function memoryFull({ snap, history, now: at, holding }: HealthInput): { now: number; windows: number[] } | null {
  const now = ramSensor(snap, "load", /^memory$/i)?.value;
  if (now == null || !reached(now, MEM_FULL, holding?.has("mem-full")) || !history?.length) return null;
  const t = at ?? snap?.at ?? Date.now();
  // A window is logged when it ends, so the newest is at most two windows old.
  const recent = history.filter((p) => p.mem != null && p.t <= t && t - p.t <= (MEM_FULL_WINDOWS + 1) * HISTORY_WINDOW_MS).sort((a, b) => a.t - b.t).slice(-MEM_FULL_WINDOWS);
  if (recent.length < MEM_FULL_WINDOWS || recent.some((p) => p.mem! < MEM_FULL)) return null;
  return { now: Math.round(now), windows: recent.map((p) => Math.round(p.mem!)) };
}

/** Memory over this, in percent, in a quarter of the week's windows, with at least MEM_OFTEN_WINDOWS of them (half a day), is often full. */
export const MEM_OFTEN = 85;
export const MEM_OFTEN_WINDOWS = 72;

/** A card past what any card like it should reach, when its own limit isn't known. The finding and the alert say it alike. */
export const hotterThanAny = (temp: number) => `Graphics card is at ${Math.round(temp)}°C, hotter than cards like it should run`;
/** What usually makes a graphics card that hot. */
export const GPU_HEAT_CAUSE = (laptop: boolean) => (laptop ? "Dust in the fans or blocked vents is the usual cause. Keep it on a hard, flat surface." : "Dust on the intake filters is the usual cause.");

export function findings(input: HealthInput): Finding[] {
  const { inv, snap, facts } = input;
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "id"> & { id?: string }) => out.push({ id: f.id ?? `${f.category}-${out.length}`, ...f } as Finding);
  const word = machineWord(inv.machine.kind);

  // Permission for sensors
  if (snap && !snap.elevated) {
    add({ id: "needs-admin", category: "Temperatures", weight: 0, severity: "info", part: "cpu", title: "Rig can't read every temperature yet", body: "Windows only shares processor and board temperatures with apps that have admin permission. Restart Rig and choose Yes when Windows asks.", action: "How this works", go: "chat", ask: "Why does Rig need admin permission to read temperatures?" });
  } else if (snap?.driver && !snap.driver.installed) {
    add({ id: "needs-driver", category: "Temperatures", weight: 0, severity: "info", part: "cpu", title: "Rig can't read processor temperatures yet", body: `They come through PawnIO, a small signed driver that installs with Rig, and it isn't on this ${word}. Run Rig's installer again and choose Yes when Windows asks.`, action: "How this works", go: "chat", ask: "What is PawnIO and why does Rig need it for processor temperatures?" });
  }

  // Processor temperature, read against how hard it's working: at its limit under load is how laptops and some desktop chips are built; at its limit at rest is a cooling fault.
  const laptop = inv.machine.kind === "laptop";
  const ct = cpuTemp(snap);
  if (ct?.value != null) {
    const lim = cpuLimit(inv.cpu.name, snap);
    const t = Math.round(ct.value);
    const load = findSensor(snap, "cpu", "load", /total/i)?.value;
    const l = load == null ? null : Math.round(load);
    const seen = [`${ct.name} ${t}°C, limit ${lim}°C`, ...(l != null ? [`Processor load ${l}%`] : [])];
    // Judged by the busiest it has just been: heat takes some seconds to leave after the load does.
    const lately = l == null ? null : Math.max(l, Math.round(input.loadLately ?? 0));
    const byDesign = limitByDesign(inv, lately);
    // Laptops: dust in the fan and vents blocked by a bed or a lap. Desktops: the cooler itself.
    const airCheck = laptop ? "Keep the vents clear and use it on a hard, flat surface." : "Check that the cooler's fan spins and the vents aren't blocked.";
    const hot = input.holding?.has("cpu-hot"), warm = hot || input.holding?.has("cpu-warm");
    if (reached(ct.value, lim, hot)) {
      // A processor with nothing left to do slows down by itself, which isn't the heat's doing.
      const slow = l != null && l <= REST_LOAD ? null : throttlingHard(snap);
      if (lately != null && lately <= REST_LOAD) add({ id: "cpu-hot", category: "Temperatures", weight: 40, severity: "bad", part: "cpu", confidence: "likely", evidence: seen, title: `Processor is at its ${lim}°C limit while barely working`,
        body: laptop
          ? `It's at ${t}°C with only ${l}% load. That points at the cooling: dust in the fan, vents blocked by a soft surface, or a fan that stopped. Check that the fan spins and the vents are clear.`
          : `It's at ${t}°C with only ${l}% load. That points at the cooler: a fan or pump that stopped, a cooler that came loose, or dried-out paste. Check that the cooler's fan spins.`,
        action: "Ask what to do", go: "chat", ask: `My processor is at ${t}°C while doing almost nothing. What should I do?` });
      else if (byDesign && slow) add({ id: "cpu-hot", category: "Temperatures", weight: 20, severity: "warn", part: "cpu", confidence: "sure", evidence: [...seen, `Fastest core ${ghz(slow.now)}, up to ${ghz(slow.top)} earlier`],
        title: "Processor is slowing down to stay cool",
        body: `It's at its ${lim}°C limit and has dropped to ${ghz(slow.now)}, from ${ghz(slow.top)}. This is called throttling: it slows itself down to stay safe, so apps and games run slower. ${laptop ? "Keep the vents clear and use it on a hard, flat surface. If it started lately, dust in the fan is the usual cause." : airCheck}`,
        action: "Ask what to do", go: "chat", ask: `My processor drops to ${ghz(slow.now)} when it reaches ${t}°C. What should I do?` });
      // A laptop at its limit under load, still at speed, is working as built: nothing to look at.
      else if (byDesign && !laptop) add({ id: "cpu-hot", category: "Temperatures", weight: 10, severity: "warn", part: "cpu", confidence: "sure", evidence: seen, title: `Processor reached its ${lim}°C limit under heavy load`, body: "This processor is built to run up to its limit when working flat out, and gives up a little speed to stay there. That's safe. A stronger cooler would keep more of the speed.", action: "Ask about it", go: "chat", ask: `My processor hits ${t}°C under heavy load. Is that normal for it?` });
      else if (!byDesign) add({ id: "cpu-hot", category: "Temperatures", weight: 40, severity: "bad", part: "cpu", confidence: "sure", evidence: seen, title: `Processor is at its ${lim}°C limit`, body: `It's at ${t}°C and will slow itself down to cool off, which is called throttling. ${airCheck}`, action: "Ask what to do", go: "chat", ask: `My processor is at ${t}°C. What should I do?` });
    } else if (reached(ct.value, hotFrom(lim), warm) && !byDesign) {
      add({ id: "cpu-warm", category: "Temperatures", weight: 15, severity: "warn", part: "cpu", confidence: "sure", evidence: seen,
        title: `Processor is near its limit at ${t}°C`, figure: { value: t, unit: "°C", at: "now", than: { label: "limit", value: lim } },
        body: lately != null && lately <= REST_LOAD ? `That's ${Math.round(lim - ct.value)}° under its ${lim}°C limit with only ${l}% load, which is warm for a processor at rest. ${laptop ? "Check that the vents are clear and the fan spins." : "Check the cooler and the vents."}` : `That's ${Math.round(lim - ct.value)}° under its ${lim}°C limit. Fine for short bursts, but worth a look if it stays there.`,
        action: "Ask about it", go: "chat", ask: `My processor runs at ${t}°C. Is that okay?`,
        fix: laptop && facts && facts.maxProcessorState.ac === 100 ? [{ kind: "power.maxProcessorState", ac: 99, dc: 99 }] : undefined });
    }
  }
  const gpu = inv.gpus.find((g) => !g.integrated);
  const gt = gpuTemp(snap, cardChip(inv));
  if (gpu && gt?.value != null) {
    const lim = gpuLimit(gpu.vendor, gpu.name, inv.machine.kind), guess = !gpuLimitKnown(gpu.vendor, gpu.name, inv.machine.kind);
    const evidence = [`${gt.name} ${Math.round(gt.value)}°C, limit ${lim}°C`];
    const hot = input.holding?.has("gpu-hot"), warm = hot || input.holding?.has("gpu-warm");
    // A figure Rig guessed for the card says nothing about this one until it's past what any card like it should reach.
    if (guess) {
      if (reached(gt.value, tooHotFrom(lim, true), hot)) add({ id: "gpu-hot", category: "Temperatures", weight: 35, severity: "bad", confidence: "sure", evidence: [`${gt.name} ${Math.round(gt.value)}°C, cards like it usually slow down near ${lim}°C`], title: hotterThanAny(gt.value), figure: { value: Math.round(gt.value), unit: "°C", at: "now", than: { label: "usual limit", value: lim } }, body: `It's at ${Math.round(gt.value)}°C. Cards like it usually slow themselves down near ${lim}°C to stay safe. ${GPU_HEAT_CAUSE(laptop)} If that doesn't help, stop heavy games until it's fixed.`, action: "Ask what to do", part: "gpu", go: "chat", ask: `My graphics card is at ${Math.round(gt.value)}°C. What should I do?` });
    } else if (reached(gt.value, lim, hot)) add({ id: "gpu-hot", category: "Temperatures", weight: 35, severity: "bad", confidence: "sure", evidence, title: `Graphics card is at ${limitText(lim, "gpu")}`, figure: { value: Math.round(gt.value), unit: "°C", at: "now", than: { label: "limit", value: lim } }, body: `It's at ${Math.round(gt.value)}°C and will lower its speed to cool off, which is called throttling. ${GPU_HEAT_CAUSE(laptop)}`, action: "Ask what to do", part: "gpu", go: "chat", ask: `My graphics card is at ${Math.round(gt.value)}°C. What should I do?` });
    else if (reached(gt.value, hotFrom(lim), warm)) add({ id: "gpu-warm", category: "Temperatures", weight: 12, severity: "warn", confidence: "sure", evidence, title: `Graphics card is near its limit at ${Math.round(gt.value)}°C`, figure: { value: Math.round(gt.value), unit: "°C", at: "now", than: { label: "limit", value: lim } }, body: `${Math.round(lim - gt.value)}° under its limit. If it's warmer than it used to be at the same settings, dust is the usual cause.`, action: "Ask about it", part: "gpu", go: "chat", ask: `My graphics card runs at ${Math.round(gt.value)}°C while gaming. Is that okay?` });
  }

  // Storage: each opens Storage at the way to make room there.
  for (const v of inv.volumes) {
    if (isRecoveryVolume(v)) continue;
    // What Rig clears is on Windows' own drive, so another one that's full opens at what fills it.
    const see = v.letter.toUpperCase() === "C:" ? { action: "See what to clear" } : { action: "See what fills it", detail: `big:${v.letter.charAt(0).toUpperCase()}` };
    // Unrounded, so 9.6% free is "nearly full" here as in the alert.
    const free = v.sizeGb > 0 ? (v.freeGb / v.sizeGb) * 100 : 100;
    if (free < 10) add({ id: `vol-${v.letter}`, category: "Storage", weight: 25, severity: "warn", title: `Drive ${v.letter} is nearly full`, figure: { value: Math.round(v.freeGb), unit: "GB", at: `free on ${v.letter}`, than: { label: "of", value: Math.round(v.sizeGb) } }, body: `${spaceText(v.freeGb)} free of ${spaceText(v.sizeGb)}. ${fullMeans(v.letter)}`, ...see, part: "ssd", go: "pc", tab: "drives", ask: `Drive ${v.letter} only has ${spaceText(v.freeGb)} free. What can I safely remove?` });
    else if (free < 15) add({ id: `vol-${v.letter}`, category: "Storage", weight: 8, severity: "info", title: `Drive ${v.letter} is getting full`, figure: { value: Math.round(v.freeGb), unit: "GB", at: `free on ${v.letter}`, than: { label: "of", value: Math.round(v.sizeGb) } }, body: `${spaceText(v.freeGb)} free of ${spaceText(v.sizeGb)}.`, ...see, part: "ssd", go: "pc", tab: "drives", ask: `How can I free up space on drive ${v.letter}?` });
  }
  // Life left as the drive reports it. 80% left still means years of use, so only the last fifth counts.
  for (const d of inv.disks) {
    if (d.healthPercent != null && d.healthPercent < WEAR_LOW) add({ id: `disk-${diskKey(inv.disks, d)}`, category: "Storage", weight: d.healthPercent < WEAR_CRITICAL ? 35 : 25, severity: d.healthPercent < WEAR_CRITICAL ? "bad" : "warn", confidence: "sure", evidence: [`Life left ${d.healthPercent}%${d.writtenTb != null ? `, ${d.writtenTb} TB written` : ""}`], title: `${driveName(d)} is wearing out`, figure: { value: d.healthPercent, unit: "%", at: "life left" }, body: `It reports ${d.healthPercent}% of its life left. Keep a backup of anything important and plan a replacement.`, action: "See upgrades", part: "ssd", go: "upgrades" });
  }

  // Memory that stays full. Use rises and falls in seconds, so one reading isn't worth a look, and it goes once use falls.
  const full = memoryFull(input);
  if (full) add({
    id: "mem-full", category: "Startup and speed", weight: 15, severity: "warn", confidence: "sure",
    evidence: [`${full.windows.map((m) => `${m}%`).join(", ")} in use over the last ${full.windows.length} ten-minute windows`, `${full.now}% now`],
    title: "Memory has been nearly full for half an hour", figure: { value: full.now, unit: "%", at: "in use now" },
    body: "When memory runs out, Windows moves things to the drive and apps slow down. Closing apps or browser tabs you aren't using frees it.",
    action: "Ask what's using it", part: "ram", go: "chat", ask: "My memory has been almost full for a while. What's using it?",
  });

  // Windows on a drive with a moving arm: the one thing that slows a whole PC most, and nothing else on this list says so.
  const sys = windowsDrive(inv);
  if (sys?.media === "hdd" && !sys.external) {
    const used = inv.volumes.filter((v) => v.disk === sys.number).reduce((n, v) => n + v.sizeGb - v.freeGb, 0);
    const ssd = inv.disks.find((d) => d !== sys && !d.external && (d.media === "nvme" || d.media === "ssd") && d.sizeGb >= Math.max(200, used));
    add({
      id: "windows-on-hdd", category: "Startup and speed", weight: 12, severity: "info", part: "ssd", confidence: "sure", title: "Windows runs from a hard drive",
      body: `Moving it to an SSD makes the biggest difference you can feel: starting up, opening apps and updates all wait on this drive.${ssd ? ` There's an SSD inside already, ${driveName(ssd)}, with room for it.` : ""}`,
      evidence: [`C: is on ${driveName(sys)}, a hard drive`], action: "See what to do", go: "upgrades",
    });
  }

  // Little memory that fills up day after day. One busy evening isn't it.
  if (!full && inv.memory.totalMb > 0 && inv.memory.totalMb <= 8.5 * 1024) {
    const t = input.now ?? snap?.at ?? Date.now(), week = (input.history ?? []).filter((p) => p.mem != null && p.t <= t && t - p.t < 7 * 864e5);
    const high = week.filter((p) => p.mem! >= MEM_OFTEN);
    if (week.length >= MEM_OFTEN_WINDOWS && high.length >= week.length / 4) add({
      id: "mem-small", category: "Startup and speed", weight: 6, severity: "info", part: "ram", confidence: "sure", title: `${Math.round(inv.memory.totalMb / 1024)} GB of memory is often full`,
      body: "Windows then moves things to the drive, and everything slows down. 16 GB is enough for most people.", evidence: [`Over ${MEM_OFTEN}% in use for ${Math.round((high.length / week.length) * 100)}% of the last week`], action: "See what to do", go: "upgrades",
    });
  }

  // Startup apps
  // Eight or more, or a few Rig knows open fine when started by hand.
  // Or Windows' own records show most starts are slow to reach the desktop.
  const on = facts?.startupApps.filter((a) => a.enabled) ?? [];
  const canGo = suggestedOff(on).length;
  const boot = bootSummary(facts?.boots);
  const slowStart = boot?.typicalDesktopMs != null && boot.typicalDesktopMs >= BOOT_SLOW_DESKTOP_MS;
  if (on.length >= 8 || canGo >= 3 || slowStart) add({
    id: "startup", category: "Startup and speed", weight: 10, severity: "info",
    title: slowStart ? bootLine(boot!) : `${on.length} apps start with Windows`,
    ...(boot ? { evidence: [`${bootLine(boot)}, from the last ${boot.count === 1 ? "start" : `${boot.count} starts`} Windows timed`, `${on.length} apps start with Windows`] } : {}),
    body: canGo ? `Each app that starts with Windows slows startup a little and keeps running in the background. Rig suggests turning off ${canGo} of them.` : "Each app that starts with Windows slows startup a little and keeps running in the background.",
    action: "See startup apps", go: "chat", open: "startup", ask: slowStart ? `Windows takes about ${durationWords(boot!.typicalDesktopMs!)} to start. What can I turn off to make it faster?` : "Which of my startup apps can I safely turn off?",
  });

  // Screens below their best refresh rate
  for (const d of inv.displays) {
    const fix = refreshFix(d);
    if (fix) add({ id: `hz-${d.name}`, category: "Startup and speed", weight: 6, severity: "info", title: `${d.name} runs at ${d.refreshHz} Hz but can do ${d.maxRefreshHz} Hz`, body: "Games and scrolling look smoother at the higher rate. Nothing else changes.", action: "Review", go: "overview", fix: [fix] });
  }

  // Battery wear
  const b = inv.battery;
  const wear = batteryHolds(b);
  if (b && wear != null) {
    // The replacement is on the battery's own Upgrade tab: the Upgrades page lists parts to buy, and a laptop's are only storage.
    if (wear < BATTERY_REPLACE) add({ id: "battery", category: "Battery", weight: 30, severity: "warn", confidence: "sure", evidence: [`Holds ${b.fullWh} Wh of its original ${b.designWh} Wh${b.cycles ? ` after ${b.cycles} charge cycles` : ""}`], title: `Battery holds ${wear}% of its original charge`, figure: { value: wear, unit: "%", at: "of its first charge" }, body: "Most people replace it around this point. Rig can find the right part for your model.", action: "See replacement", part: "battery", go: "pc", tab: "upgrade" });
  }

  // A sleep that used a lot of the battery, only when it clearly did: Battery life lists every sleep.
  if (laptop) {
    const now = input.now ?? snap?.at ?? Date.now();
    const heavy = clearlyHeavy(sleepsOf(inv.machine.kind, input.sleep, input.history ?? [], now), now);
    if (heavy) {
      const cause = sleepCause(heavy, word);
      add({
        id: "sleep-drain", category: "Battery", weight: 10, severity: "warn", part: "battery", confidence: "sure",
        evidence: [`Asleep ${heavy.hours} h on battery, ${heavy.fromPct}% to ${heavy.toPct}%`, ...(heavy.woke ? [`Woke ${heavy.woke} times on its own`] : [])],
        title: `Used ${heavy.used}% of the battery asleep ${sleepWhenSaid(heavy, now)}`,
        body: `That's ${perHourText(heavy.perHour)}, where under 1% is usual asleep.${cause ? ` ${cause.what}` : ""}`,
        action: "See battery life", go: "pc", tab: "life", ask: cause?.ask,
      });
    }
  }

  // Windows version
  if (/windows 10/i.test(inv.machine.os.name)) add({ id: "win10", category: "Drivers and updates", weight: 25, severity: "warn", title: "Windows 10 no longer gets security updates", body: `Support ended in October 2025. Rig can check whether this ${word} can move to Windows 11.`, action: "Ask about Windows 11", go: "chat", ask: `Can this ${word} run Windows 11?` });

  // Updates, virus protection and the firewall, only for real problems in what the helper read.
  for (const f of safetyFindings(facts?.security, input.now ?? snap?.at ?? Date.now(), inv.machine.kind)) add(f);

  // No second copy of the person's files at all. Said once here, as Safety says it in red, and never as something wrong with the PC.
  if (backupView(facts?.security, input.now ?? snap?.at ?? Date.now()).verdict === "not") add({
    id: "no-backup", category: "Drivers and updates", weight: 0, severity: "info", part: "windows", confidence: "sure", title: "Your files aren't backed up",
    body: `If the drive failed or the ${word} was stolen, they'd be gone. Another backup app may still be keeping a copy.`, action: "See what to do", go: "safety",
  });

  diagnose(input, (f) => add(f));
  return out;
}

/** What's worth an alert among the findings that aren't about heat: a failing drive, and virus protection or a firewall that's off. */
export const troubleNow = (input: HealthInput): Finding[] => [...driveTrouble(input), ...safetyFindings(input.facts?.security, input.now ?? input.snap?.at ?? Date.now(), input.inv.machine.kind)];

const categoriesFor = (laptop: boolean, stability: boolean) => [
  ...(laptop ? ["Temperatures", "Battery", "Storage", "Startup and speed", "Drivers and updates"] : ["Temperatures", "Storage", "Startup and speed", "Drivers and updates"]),
  ...(stability ? [STABILITY] : []),
];

const okNote: Record<string, string> = {
  Temperatures: "Within normal range",
  Storage: "Plenty of free space",
  "Startup and speed": "Nothing slowing it down",
  "Drivers and updates": "Nothing waiting",
  Battery: "Holding its charge well",
  [STABILITY]: "No crashes lately",
};

/** Score each category from its findings, then the overall score. `stability` adds the crashes category, for when Rig has read the PC's Windows events. */
export function score(laptop: boolean, fs: Finding[], stability = fs.some((f) => f.category === STABILITY)): { health: number; breakdown: HealthPart[] } {
  const breakdown = categoriesFor(laptop, stability).map((label) => {
    const mine = fs.filter((f) => f.category === label && f.weight > 0);
    const value = Math.max(5, 100 - mine.reduce((n, f) => n + f.weight, 0));
    const worst = mine.sort((a, b) => b.weight - a.weight)[0];
    const sev: Severity = !worst ? "ok" : worst.severity;
    return { label, value, note: worst ? worst.title : okNote[label], sev };
  });
  const health = Math.round(breakdown.reduce((n, b) => n + b.value, 0) / breakdown.length);
  return { health, breakdown };
}

export function summaryLine(health: number, fs: readonly Pick<Issue, "severity">[]): string {
  const look = fs.filter((f) => f.severity === "warn" || f.severity === "bad").length;
  if (look === 0) return health >= 90 ? "Running well. Nothing needs a look." : "Running fine.";
  // A problem, like a PC that keeps turning off, is never "running well", however the rest of it scores.
  const bad = fs.some((f) => f.severity === "bad");
  return `${bad ? "" : health >= 75 ? "Running well. " : "Could be better. "}${look === 1 ? "One thing needs a look." : `${look} things need a look.`}`;
}
