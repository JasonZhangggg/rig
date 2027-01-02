// Links to places inside Rig: a stretch of readings, a recording, a Windows event, a change or a part's tab, which Rig
// makes from its own ids and times, and Rig's own pages and dialogs, from the fixed lists below. An answer may name a
// page or a dialog itself (`rig:page/devices`): anything off the lists is no link. Manual pages have their own link,
// `manualLink`.

import type { Route } from "./model";

/** The pages an answer can link to. Never the sign-in page, or Ask itself. */
export const LINK_PAGES = ["overview", "pc", "changes", "tune", "windows", "upgrades", "games", "logs", "recorded", "events", "running", "performance", "manuals", "safety", "devices", "sleep", "apps", "test", "settings"] as const satisfies readonly Route[];
export type LinkPage = (typeof LINK_PAGES)[number];

/** The dialogs an answer can open: the connection check, startup apps, Share a report, Can it run, and Why is it slow or loud. Each only looks or shows; none changes anything by opening. */
export const LINK_OPENS = ["netCheck", "startupApps", "shareReport", "canRun", "slowLoud"] as const;
export type LinkOpen = (typeof LINK_OPENS)[number];

export type AppLink =
  /** Logs over a stretch, on one part's charts when `part` is set, with a marker at `at`. Times in ms. */
  | { kind: "logs"; from: number; to: number; part?: string; at?: number }
  | { kind: "recording"; id: string }
  /** One Windows event, as Windows names it: its time in ms, its source and its event id. */
  | { kind: "event"; t: number; source: string; id: number }
  | { kind: "change"; id: string }
  | { kind: "part"; part: string; tab?: string }
  /** One of Rig's pages; `sub` is what's open on it: a section of Settings, or one of the page's details. */
  | { kind: "page"; page: LinkPage; sub?: string }
  | { kind: "open"; what: LinkOpen };

const KEY = /^[a-z0-9-]{1,32}$/i;
const MAX_ID = 200;
const isTime = (n: number) => Number.isSafeInteger(n) && n > 0;
const isId = (s: string) => s.length > 0 && s.length <= MAX_ID;

const query = (fields: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(fields).flatMap(([k, v]) => (v == null ? [] : [[k, String(v)]]))).toString();

export function appLink(l: AppLink): string {
  switch (l.kind) {
    case "logs": return `rig:logs#${query({ part: l.part, from: l.from, to: l.to, at: l.at })}`;
    case "recording": return `rig:recording/${encodeURIComponent(l.id)}`;
    case "event": return `rig:event#${query({ t: l.t, source: l.source, id: l.id })}`;
    case "change": return `rig:change/${encodeURIComponent(l.id)}`;
    case "part": return `rig:part/${encodeURIComponent(l.part)}${l.tab ? `#${query({ tab: l.tab })}` : ""}`;
    case "page": return `rig:page/${l.page}${l.sub ? `#${query({ sub: l.sub })}` : ""}`;
    case "open": return `rig:open/${l.what}`;
  }
}

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return null; } };
const num = (v: string | null) => (v != null && /^\d+$/.test(v) ? Number(v) : NaN);

/** Reads a link made by `appLink`. Null for anything else, a manual link included. */
export function parseAppLink(url: string | undefined): AppLink | null {
  const m = url ? /^rig:(logs|recording|event|change|part|page|open)(?:\/([^#]*))?(?:#(.*))?$/.exec(url) : null;
  if (!m) return null;
  const [, kind, path, hash] = m;
  const q = new URLSearchParams(hash ?? "");
  const name = path ? decode(path) : null;
  switch (kind) {
    case "logs": {
      if (path != null) return null;
      const from = num(q.get("from")), to = num(q.get("to")), at = q.has("at") ? num(q.get("at")) : undefined, part = q.get("part") ?? undefined;
      if (!isTime(from) || !isTime(to) || from >= to || (at !== undefined && !isTime(at)) || (part !== undefined && !KEY.test(part))) return null;
      return { kind, from, to, ...(part ? { part } : {}), ...(at !== undefined ? { at } : {}) };
    }
    case "event": {
      const t = num(q.get("t")), id = num(q.get("id")), source = q.get("source") ?? "";
      if (path != null || !isTime(t) || !Number.isSafeInteger(id) || !isId(source)) return null;
      return { kind, t, source, id };
    }
    case "recording": case "change":
      return name != null && isId(name) && hash == null ? { kind, id: name } : null;
    case "part": {
      const tab = q.get("tab") ?? undefined;
      if (name == null || !KEY.test(name) || (tab !== undefined && !KEY.test(tab))) return null;
      return { kind, part: name, ...(tab ? { tab } : {}) };
    }
    case "page": {
      const sub = q.get("sub") ?? undefined, page = LINK_PAGES.find((x) => x === name);
      return page && (sub === undefined || KEY.test(sub)) ? { kind, page, ...(sub ? { sub } : {}) } : null;
    }
    case "open": {
      const what = LINK_OPENS.find((x) => x === name);
      return what && hash == null ? { kind, what } : null;
    }
  }
  return null;
}

/** The names answers use for Rig's own places. Only names that can't mean a page of Windows' or an app's: "Settings" alone isn't one. */
const PLACE_NAMES: [string, AppLink][] = [
  ["Home page", { kind: "page", page: "overview" }],
  ["Performance page", { kind: "page", page: "performance" }],
  ["Problems page", { kind: "page", page: "events" }],
  // What answers written before Performance and Problems call them.
  ["Logs page", { kind: "page", page: "logs" }],
  ["Events page", { kind: "page", page: "events" }],
  ["Events view", { kind: "page", page: "events" }],
  ["Right now view", { kind: "page", page: "running" }],
  ["Changes page", { kind: "page", page: "changes" }],
  ["Tune page", { kind: "page", page: "tune" }],
  ["Windows settings page", { kind: "page", page: "windows" }],
  ["Games page", { kind: "page", page: "games" }],
  ["Ready for games", { kind: "page", page: "games" }],
  ["Upgrades tab", { kind: "page", page: "upgrades" }],
  ["Safety tab", { kind: "page", page: "safety" }],
  ["Devices tab", { kind: "page", page: "devices" }],
  ["Sleep and wake tab", { kind: "page", page: "sleep" }],
  ["Apps and setup tab", { kind: "page", page: "apps" }],
  ["Test my PC", { kind: "page", page: "test" }],
  ["BIOS tab", { kind: "part", part: "motherboard", tab: "bios" }],
  ["storage map", { kind: "part", part: "ssd" }],
  ["AI settings", { kind: "page", page: "settings", sub: "ai" }],
  ["connection check", { kind: "open", what: "netCheck" }],
  ["Share a report", { kind: "open", what: "shareReport" }],
];
const PLACE = new RegExp(`(?<![\\w-])(?:${PLACE_NAMES.map(([n]) => n).join("|")})(?![\\w-])`, "gi");
const PLACE_AT = new Map(PLACE_NAMES.map(([n, l]) => [n.toLowerCase(), l]));

/** Rig's own places named in a line, in order: "the Devices tab" links to Devices. */
export function placeMentions(text: string): { start: number; end: number; text: string; link: AppLink }[] {
  return [...text.matchAll(PLACE)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0], link: PLACE_AT.get(m[0].toLowerCase())! }));
}

/**
 * A stretch on the clock, like "9:40 to 9:55 PM", or "11:50 PM to 12:10 AM" across noon or midnight. Given `now`, a stretch
 * that isn't today says its day, like "9:40 to 9:55 PM yesterday" or "11:50 PM on Dec 9 to 12:10 AM on Dec 10".
 */
export function stretchWords(from: number, to: number, timeZone?: string, now?: number): string {
  const inZone = <T>(f: (zone?: string) => T): T => {
    try { if (timeZone) return f(timeZone); } catch { /* not a zone this runtime knows */ }
    return f();
  };
  const fmt = (t: number) => inZone((zone) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone })).replace(/\s+/g, " ");
  const dayNumber = (t: number) => {
    const [y, m, d] = inZone((zone) => new Date(t).toLocaleDateString("en-CA", { timeZone: zone })).split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 864e5;
  };
  const dayWords = (t: number) => {
    const ago = now == null ? 0 : dayNumber(now) - dayNumber(t);
    if (ago === 0) return "today";
    if (ago === 1) return "yesterday";
    return `on ${inZone((zone) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: zone }))}`;
  };
  const a = fmt(from), b = fmt(to);
  if (now != null && dayNumber(from) !== dayNumber(to)) return `${a} ${dayWords(from)} to ${b} ${dayWords(to)}`;
  const half = (s: string) => / ([AP]M)$/.exec(s)?.[1];
  const clock = half(a) && half(a) === half(b) ? `${a.replace(/ [AP]M$/, "")} to ${b}` : `${a} to ${b}`;
  const day = now == null ? "today" : dayWords(from);
  return day === "today" ? clock : `${clock} ${day}`;
}
