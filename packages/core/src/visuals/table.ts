// "List my drives", "Which drivers are old?": the PC's parts of one kind side by side. No serial numbers, addresses or
// account names go in a table.

import { refreshFix } from "../actions";
import { appLink, type AppLink } from "../appLink";
import { transferRate } from "../diagnose";
import { datedOn } from "../graphicsDriver";
import { machineWord } from "../machineWord";
import { driverRows } from "../manualParts";
import { memoryMaker, partNumberOf } from "../memoryMaker";
import { shortSlot } from "../memoryTable";
import type { DriveMap } from "../model";
import { resolutionWords } from "../screens";
import { keyReadings } from "../sensors";
import { builtInWords, solderedMemory } from "../shop";
import { spaceText } from "../space";
import { none, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { drivesOf, freeOf, lettersOf, sizeOf } from "./drive";
import { readingName } from "./readings";
import type { TableVisual } from "./types";
import { figure, moment, visualText } from "./words";

const MOST = 12;
const DAY = 864e5;
/** Under a tenth free, as the Storage page has it. */
const TIGHT = 0.1;

interface Made { title: string; sub?: string; head: string[]; rows: string[][]; figures: number[]; lead?: number; notes?: (string | false | undefined)[]; open?: AppLink }
const at = (i: number) => (i >= 0 ? { lead: i } : {});

function drives(d: VisualData): Made | string {
  const all = drivesOf(d), sick = (m: DriveMap) => m.health.sev === "bad" || m.health.sev === "warn";
  if (!all.length) return `Rig hasn't read this ${machineWord(d.view.kind)}'s drives yet.`;
  const has = (m: DriveMap) => m.volumes.length > 0 && m.optane !== "module", bad = all.findIndex((m) => m.health.sev === "bad");
  const look = bad >= 0 ? bad : all.findIndex(sick);
  return {
    title: "Drives", head: ["Drive", "Letter", "Free", "Health"], figures: [2],
    rows: all.map((m) => [m.model, lettersOf(m), m.blank ? "Not set up" : has(m) ? `${spaceText(freeOf(m))} of ${spaceText(sizeOf(m))}` : "", m.health.text]),
    ...at(look >= 0 ? look : all.findIndex((m) => has(m) && freeOf(m) / sizeOf(m) < TIGHT)), open: { kind: "part", part: "ssd" },
  };
}

function memory(d: VisualData): Made | string {
  const inv = d.inventory, sticks = inv?.memory.modules ?? [];
  // Sticks all run at one speed, so where the board claims several the slowest is the real one, as My PC says it.
  const real = sticks.filter((m) => m.speedMhz).sort((a, b) => a.speedMhz! - b.speedMhz!)[0];
  const size = (mb: number) => `${Math.round(mb / 1024)} GB`, speed = (m?: (typeof sticks)[number]) => (m?.speedMhz && real ? `${transferRate(real.speedMhz!, real.partNumber)} MT/s` : "");
  const board = d.view.board?.memory ?? [];
  if (!inv && board.length) {
    const total = d.view.board!.memorySlots;
    return {
      title: "Memory", ...(total && total >= board.length ? { sub: `${board.length} of ${total} slots used` } : {}), head: ["Stick", "Made by", "Size", "Speed"], figures: [2, 3],
      rows: board.map((m, i) => [m.slot ? shortSlot(m.slot) : `Stick ${i + 1}`, [m.maker, partNumberOf(m.partNumber)].filter(Boolean).join(" ") || "Not reported", `${m.gb} GB`, m.mts ? `${m.mts} MT/s` : ""]), open: { kind: "part", part: "ram" },
    };
  }
  if (!inv || !sticks.length) return `Windows didn't tell Rig which memory this ${machineWord(d.view.kind)} has.`;
  const open = { kind: "part", part: "ram" } as const, soldered = solderedMemory(inv);
  // Windows can list memory on the board as eight small modules. None of them is a stick.
  if (soldered) { const how = builtInWords(soldered); return { title: "Memory", head: ["Memory", "Size", "Speed"], figures: [1, 2], rows: [[how[0].toUpperCase() + how.slice(1), size(inv.memory.totalMb), speed(sticks.find((m) => m.speedMhz))]], open }; }
  // Some boards call every slot the same, which names none of them.
  const slots = sticks.map((m) => (m.slot ? shortSlot(m.slot) : "")), named = slots.every(Boolean) && new Set(slots).size === slots.length, total = inv.memory.slotsTotal;
  return {
    title: "Memory", ...(total && total >= sticks.length ? { sub: `${sticks.length} of ${total} slots used` } : {}),
    head: [named ? "Slot" : "Stick", "Made by", "Size", "Speed"], figures: [2, 3],
    rows: sticks.map((m, i) => [named ? slots[i] : `Stick ${i + 1}`, [memoryMaker(m), partNumberOf(m.partNumber)].filter(Boolean).join(" ") || "Not reported", size(m.capacityMb), speed(m)]),
    open,
  };
}

function screens(d: VisualData): Made | string {
  const all = d.inventory?.displays ?? d.view.displays ?? [];
  if (!all.length) return "Windows isn't telling Rig about any screens. They may be off or unplugged.";
  const hz = (n: number | undefined) => (n ? `${n} Hz` : "");
  return {
    title: "Screens", head: ["Screen", "Resolution", "Runs at", "Can do"], figures: [2, 3],
    rows: all.map((s) => [s.name, s.width && s.height ? resolutionWords(s.width, s.height) : "", hz(s.refreshHz), hz(s.maxRefreshHz)]),
    ...at(all.findIndex((s) => !!s.refreshHz && !!refreshFix(s))),
  };
}

/** When the figures aren't from now. */
const stale = (d: VisualData) => (d.view.pausedSince || !d.view.online) && (d.view.pausedSince ?? d.view.seenAt) ? `Read ${moment(Date.parse((d.view.pausedSince ?? d.view.seenAt)!), d)}, when readings last came in.` : undefined;

function fans(d: VisualData): Made | string {
  const all = d.view.fans ?? [], rpm = (n: number) => figure(n, "rpm");
  if (!all.length) return `This ${machineWord(d.view.kind)} doesn't tell Rig how fast any fan turns.`;
  return {
    title: "Fans", head: ["Fan", "Now", "Fastest today"], figures: [1, 2],
    rows: all.map((f) => [f.card ? f.label.replace(/^Graphics/, readingName("gpu", d.view.kind === "laptop")) : f.label, f.rpm > 0 ? rpm(f.rpm) : "Stopped", rpm(f.max)]),
    notes: [stale(d)], open: { kind: "part", part: "fans" },
  };
}

function temps(d: VisualData): Made | string {
  const laptop = d.view.kind === "laptop", parts = d.view.parts ?? {}, readings = d.view.readings ?? [];
  const rows: { name: string; now: number; high?: number | null; limit?: number; guess?: boolean; warn?: boolean }[] = [];
  const part = (id: string, name: string) => { const p = parts[id]; if (p?.temp != null) rows.push({ name, now: p.temp, high: p.tempMax, limit: p.limit, guess: p.limitGuess, warn: p.warn }); };
  /** The spots on a part a monitor's user looks at, past the part's own temperature. */
  const spots = (id: string, names: Record<string, string>) => { for (const r of keyReadings(id, readings)) if (r.type === "temperature" && names[r.label]) rows.push({ name: names[r.label], now: r.value, high: r.max }); };
  const card = readingName("gpu", laptop);
  part("cpu", readingName("cpu", laptop));
  part("gpu", card);
  spots("gpu", { "Hot spot": `${card}, hottest spot`, "Video memory": `${card}, memory` });
  part("ram", "Memory");
  const drives = drivesOf(d).filter((m) => m.temp != null);
  if (drives.length) rows.push(...drives.map((m) => ({ name: m.model, now: m.temp!, high: parts.ssd?.name === m.model ? parts.ssd.tempMax : undefined }))); else part("ssd", "Drive");
  const board = parts.motherboard ? "motherboard" : "board";
  part(board, "Motherboard");
  spots(board, { "Power delivery": "Motherboard, power delivery", Chipset: "Motherboard, chipset" });
  if (!rows.length) return `Rig has no temperatures from this ${machineWord(d.view.kind)} right now.`;
  // The one nearest its own limit is the one to look at, not the hottest: a card's hottest spot is always above the rest of it.
  const room = (r: (typeof rows)[number]) => (r.warn ? -Infinity : r.limit == null ? Infinity : r.limit - r.now), c = (v: number | null | undefined) => (v == null ? "" : figure(v, "temp"));
  const near = rows.reduce((a, r, i) => (room(r) < room(rows[a]) ? i : a), 0);
  return {
    title: "Temperatures", head: ["Part", "Now", "Highest today", "Limit"], figures: [1, 2, 3],
    rows: rows.map((r) => [r.name, c(r.now), c(r.high), r.limit == null ? "" : `${r.guess ? "about " : ""}${c(r.limit)}`]),
    ...(rows[near].limit != null || rows[near].warn ? { lead: near } : {}),
    notes: [stale(d), rows.some((r) => r.guess && r.limit != null) && "A limit with “about” is the usual one for parts like it, not this part's own.", parts.gpu?.asleep && `The ${card.toLowerCase()} is switched off to save power, so it has no reading.`],
    open: { kind: "page", page: "logs" },
  };
}

/** "2 months", "3 years": how old a driver is by its maker's date. */
function age(t: number, now: number): string {
  const months = Math.max(0, Math.floor((now - t) / (30.44 * DAY)));
  return months < 1 ? "Under a month" : months < 24 ? `${months} ${months === 1 ? "month" : "months"}` : `${Math.floor(months / 12)} years`;
}

function drivers(d: VisualData): Made | string {
  const rows = driverRows(d.view).filter((r) => r.installed).map((r) => {
    const released = r.basic ? null : datedOn(r.note);
    // A BIOS gives only its month, which not every browser reads as a date.
    const t = released ? Date.parse(released.replace(/^([A-Z][a-z]{2,}) (\d{4})$/, "$1 1, $2")) : NaN;
    return { name: r.what === "BIOS" ? "BIOS" : r.name, version: r.installed!, released: released ?? "", t, basic: !!r.basic };
  }).sort((a, b) => Number(b.basic) - Number(a.basic) || (Number.isFinite(a.t) ? a.t : Infinity) - (Number.isFinite(b.t) ? b.t : Infinity) || 0);
  if (!rows.length) return "Windows didn't give Rig any driver versions.";
  return {
    title: "Drivers", head: ["Driver", "Version", "Released", "Age"], figures: [3],
    rows: rows.map((r) => [r.name, r.version, r.released, Number.isFinite(r.t) ? age(r.t, d.now) : ""]),
    // A BIOS is often years old and fine, so only a graphics driver is called out: the one Windows stands in for, or one over a year old, as Home has it.
    ...at(rows.findIndex((r) => r.basic || (r.name !== "BIOS" && d.now - r.t > 365 * DAY))),
    notes: ["Graphics and BIOS only. The Devices tab has the rest."], open: { kind: "page", page: "devices" },
  };
}

const LISTS = { drives, memory, screens, fans, temps, drivers } as const;

function build(input: VisualInput, d: VisualData): Built {
  const of = input.of;
  if (typeof of !== "string" || !Object.hasOwn(LISTS, of)) return none("Rig has no list like that.", `of must be one of: ${Object.keys(LISTS).join(", ")}.`);
  const made = LISTS[of as keyof typeof LISTS](d);
  if (typeof made === "string") return none(made);
  // The row that matters is never the one that's cut.
  const first = made.lead != null && made.lead >= MOST ? [made.rows[made.lead], ...made.rows.filter((_, i) => i !== made.lead)] : made.rows, lead = first === made.rows ? made.lead : 0;
  const note = [...(made.notes ?? []), first.length > MOST && `${first.length - MOST} more left out.`].filter(Boolean).join(" ");
  const visual: TableVisual = {
    kind: "table", title: made.title, ...(made.sub ? { sub: made.sub } : {}), head: made.head, rows: first.slice(0, MOST), figures: made.figures,
    ...(lead != null ? { lead } : {}), ...(note ? { note } : {}), ...(made.open ? { open: appLink(made.open) } : {}),
  };
  return { visual, says: visualText(visual, d) };
}

export const table: VisualKind = {
  what: "table",
  answers: "List my drives. Show me my memory sticks. What screens do I have and how fast do they run? How fast are my fans? Show all my temperatures right now. Which drivers are old? (A list of what's in the PC now. For temperatures over time use readings, for what fills one drive use drive.)",
  takes: "of: drives, memory, screens, fans, temps or drivers (graphics drivers and the BIOS).",
  build,
};
