// Links to places inside Rig, for a chat source to open: a stretch of readings, a recording, a Windows event, a change
// or a part's tab. Rig makes each one from its own ids and times, never from a model's text. Manual pages have their
// own link, `manualLink`.

export type AppLink =
  /** Logs over a stretch, on one part's charts when `part` is set, with a marker at `at`. Times in ms. */
  | { kind: "logs"; from: number; to: number; part?: string; at?: number }
  | { kind: "recording"; id: string }
  /** One Windows event, as Windows names it: its time in ms, its source and its event id. */
  | { kind: "event"; t: number; source: string; id: number }
  | { kind: "change"; id: string }
  | { kind: "part"; part: string; tab?: string };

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
  }
}

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return null; } };
const num = (v: string | null) => (v != null && /^\d+$/.test(v) ? Number(v) : NaN);

/** Reads a link made by `appLink`. Null for anything else, a manual link included. */
export function parseAppLink(url: string | undefined): AppLink | null {
  const m = url ? /^rig:(logs|recording|event|change|part)(?:\/([^#]*))?(?:#(.*))?$/.exec(url) : null;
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
  }
  return null;
}

/** A stretch on the clock, like "9:40 to 9:55 PM", or "11:50 PM to 12:10 AM" across noon or midnight. */
export function stretchWords(from: number, to: number, timeZone?: string): string {
  const opts = { hour: "numeric", minute: "2-digit" } as const;
  const clock = (t: number) => {
    try { if (timeZone) return new Date(t).toLocaleTimeString("en-US", { ...opts, timeZone }); } catch { /* not a zone this runtime knows */ }
    return new Date(t).toLocaleTimeString("en-US", opts);
  };
  const fmt = (t: number) => clock(t).replace(/\s+/g, " ");
  const a = fmt(from), b = fmt(to);
  const half = (s: string) => / ([AP]M)$/.exec(s)?.[1];
  return half(a) && half(a) === half(b) ? `${a.replace(/ [AP]M$/, "")} to ${b}` : `${a} to ${b}`;
}
