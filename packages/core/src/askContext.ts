// What the person was looking at when they asked, carried into Ask as Rig's own ids and times, never text others wrote.
// `label` is what the chip over the question says. It stays on screen: the model gets only the other fields.

import { LINK_PAGES, type LinkPage } from "./appLink";

interface Chip { label: string }

export type AskContext =
  | Chip & { kind: "part"; part: string; temp?: number }
  | Chip & { kind: "range"; from: number; to: number; part?: string }
  | Chip & { kind: "event"; at: number; source: string; eventId: number }
  | Chip & { kind: "recording"; id: string }
  | Chip & { kind: "change"; id: string }
  | Chip & { kind: "manualPage"; manualId: string; page?: number }
  | Chip & { kind: "game"; id: string }
  /** The upgrade Rig suggests for a part, or one of the shop's parts for it (`item`). */
  | Chip & { kind: "upgrade"; part: string; item?: string }
  | Chip & { kind: "finding"; id: string; part?: string }
  /** The page of Rig's that was open; `sub` is what was open on it, by Rig's own id. */
  | Chip & { kind: "page"; page: LinkPage; sub?: string };

export type AskContextKind = AskContext["kind"];

/** At most this many things ride on one question. */
export const ASK_CONTEXT_MAX = 6;

const ID = /^[A-Za-z0-9_.:#@/-]{1,64}$/;
const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : undefined);

/** Rig's own id made fit to ride as context: a finding's id can hold a drive's model name, spaces and all. */
export function askContextId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_.:#@/-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const time = (v: unknown) => { const n = num(v); return n !== undefined && n > 0 && n < 8.64e15 ? n : undefined; };
const label = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 60) : "");
/** A Windows event source is written by the program that logged it: only letters, digits, dot, dash and underscore, cut short. */
const source = (v: unknown) => (typeof v === "string" ? v.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 32) : "");

/**
 * The context of a question as it may be kept and sent: each item checked field by field, anything malformed dropped,
 * at most `ASK_CONTEXT_MAX`. A saved chat is read back from the device, so this never trusts the shape it's given.
 */
export function cleanAskContext(raw: unknown): AskContext[] {
  if (!Array.isArray(raw)) return [];
  const out: AskContext[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const c = cleanOne(r as Record<string, unknown>);
    if (c) out.push(c);
    if (out.length === ASK_CONTEXT_MAX) break;
  }
  return out;
}

function cleanOne(r: Record<string, unknown>): AskContext | null {
  const l = label(r.label);
  switch (r.kind) {
    case "part": {
      const part = id(r.part), temp = num(r.temp);
      return part ? { kind: "part", label: l, part, ...(temp !== undefined ? { temp: Math.round(temp) } : {}) } : null;
    }
    case "range": {
      const from = time(r.from), to = time(r.to), part = id(r.part);
      return from !== undefined && to !== undefined && from <= to ? { kind: "range", label: l, from, to, ...(part ? { part } : {}) } : null;
    }
    case "event": {
      const at = time(r.at), eventId = num(r.eventId), src = source(r.source);
      return at !== undefined && eventId !== undefined && src ? { kind: "event", label: l, at, source: src, eventId: Math.trunc(eventId) } : null;
    }
    case "manualPage": {
      const manualId = id(r.manualId), page = num(r.page);
      return manualId ? { kind: "manualPage", label: l, manualId, ...(page !== undefined && page >= 1 ? { page: Math.trunc(page) } : {}) } : null;
    }
    case "finding": {
      const fid = id(r.id), part = id(r.part);
      return fid ? { kind: "finding", label: l, id: fid, ...(part ? { part } : {}) } : null;
    }
    case "upgrade": {
      const part = id(r.part), item = id(r.item);
      return part ? { kind: "upgrade", label: l, part, ...(item ? { item } : {}) } : null;
    }
    case "page": {
      const page = LINK_PAGES.find((p) => p === r.page), sub = id(r.sub);
      return page ? { kind: "page", label: l, page, ...(sub ? { sub } : {}) } : null;
    }
    case "recording": case "change": case "game": {
      const oid = id(r.id);
      return oid ? { kind: r.kind, label: l, id: oid } : null;
    }
    default: return null;
  }
}
