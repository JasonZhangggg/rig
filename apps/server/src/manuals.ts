// Manuals on the server: checking what the app sends, downloading a maker's
// PDF safely, and checking the address Claude finds for the official manual.
//
// A found address is trusted only when it's https, on the maker's own domain
// (the table in packages/core/src/makers.ts) and starts with %PDF. The address is never one that came
// in a request: it comes from Claude through these checks, or from the
// database, and is checked again before every download.

import { findManualAddress, type Streamer } from "@rig/ai";
import {
  MANUAL_MAX_BYTES, MANUAL_MAX_PAGES, MANUAL_PAGE_CHARS, addressProblem, makerId, manualKinds,
  type DiagramKind, type ManualDiagram, type ManualKind, type ManualPage, type ManualTarget,
} from "@rig/core";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

// ----- Downloading a maker's PDF -----

const MAX_REDIRECTS = 4;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF

export type PdfOpen =
  | { ok: true; url: string; host: string; bytes?: number; head: Uint8Array; rest: ReadableStreamDefaultReader<Uint8Array> }
  /** stale: the address is gone or no longer a PDF on the maker's site, so it's worth looking again. */
  | { ok: false; reason: string; tooBig?: boolean; stale?: boolean };

/**
 * Opens a manual's PDF on the maker's site: checks the address (and each
 * redirect) against the maker, refuses one bigger than MANUAL_MAX_BYTES by
 * its content-length, and reads the first bytes to make sure it's a PDF.
 * The caller reads the rest from `rest`, or cancels it.
 */
export async function openPdf(fetchFn: Fetch, maker: string, address: string, signal?: AbortSignal): Promise<PdfOpen> {
  let url = address;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = addressProblem(maker, url);
    if (problem) return { ok: false, reason: problem, stale: true };
    let res: Response;
    try {
      res = await fetchFn(url, { redirect: "manual", headers: { accept: "application/pdf" }, signal });
    } catch {
      return { ok: false, reason: `${new URL(url).hostname} didn't answer.` };
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      url = new URL(location, url).href;
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      return { ok: false, reason: `${new URL(url).hostname} answered with error ${res.status}.`, stale: res.status === 404 || res.status === 410 };
    }
    const length = Number(res.headers.get("content-length"));
    const bytes = Number.isFinite(length) && length > 0 ? length : undefined;
    if (bytes && bytes > MANUAL_MAX_BYTES) { await res.body.cancel(); return { ok: false, reason: "The file is bigger than Rig downloads.", tooBig: true }; }

    const rest = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let have = 0;
    while (have < PDF_MAGIC.length) {
      const { value, done } = await rest.read();
      if (done) break;
      chunks.push(value);
      have += value.length;
    }
    const head = concat(chunks, have);
    if (!PDF_MAGIC.every((b, i) => head[i] === b)) { await rest.cancel(); return { ok: false, reason: "That address isn't a PDF file.", stale: true }; }
    return { ok: true, url, host: new URL(url).hostname.toLowerCase(), bytes, head, rest };
  }
  return { ok: false, reason: "The address redirected too many times." };
}

function concat(chunks: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** The rest of an opened PDF as a stream, which stops with an error past MANUAL_MAX_BYTES. */
export function pdfStream(open: Extract<PdfOpen, { ok: true }>): ReadableStream<Uint8Array> {
  let sent = 0;
  let first = true;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = first ? { value: open.head, done: false } : await open.rest.read();
      first = false;
      if (done) { controller.close(); return; }
      sent += value.length;
      if (sent > MANUAL_MAX_BYTES) {
        await open.rest.cancel();
        controller.error(new Error("The manual is bigger than Rig downloads."));
        return;
      }
      controller.enqueue(value);
    },
    async cancel() { await open.rest.cancel(); },
  });
}

// ----- What the app sends -----

const kinds = new Set<string>(manualKinds.map((k) => k.kind));

export const diagramLabels: Record<DiagramKind, string> = {
  "board-layout": "Board layout",
  "front-panel": "Front panel header",
  "fan-headers": "Fan headers",
  "memory-slots": "Memory slot order",
  "m2-slots": "M.2 slots",
  "rear-io": "Back panel ports",
  "power-connectors": "Power connectors",
  "rgb-headers": "RGB headers",
  "usb-headers": "USB headers",
  "dimensions": "Size and measurements",
  "installation": "Installation",
  "specs": "Specifications",
};

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A part to find or add a manual for, cleaned, or what's wrong with it. */
export function checkTarget(input: unknown): ManualTarget | string {
  const t = (input ?? {}) as Record<string, unknown>;
  if (typeof t.part !== "string" || !/^[\w.:-]{1,64}$/.test(t.part)) return "part must be the part's key, like \"motherboard\" or \"extra:case\".";
  if (typeof t.kind !== "string" || !kinds.has(t.kind)) return `kind must be one of: ${[...kinds].join(", ")}.`;
  const maker = clip(t.maker, 60);
  const model = clip(t.model, 120);
  if (!maker || !model) return "Rig needs the maker and the exact model.";
  if (t.source !== "detected" && t.source !== "added") return "source must be detected or added.";
  return { part: t.part, kind: t.kind as ManualKind, maker, model, source: t.source };
}

/** "kind|maker|model", the same for every way of writing the same maker and model. */
export function sourceKey(t: Pick<ManualTarget, "kind" | "maker" | "model">): string {
  return `${t.kind}|${makerId(t.maker)}|${t.model.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

/** The pages and diagrams of a PUT pages body, cut to size, or what's wrong with them. */
export function checkPages(input: unknown): { pages: ManualPage[]; diagrams: ManualDiagram[]; pageCount: number } | string {
  const b = (input ?? {}) as Record<string, unknown>;
  if (!Array.isArray(b.pages)) return "pages must be a list of { n, text }.";
  if (b.diagrams !== undefined && !Array.isArray(b.diagrams)) return "diagrams must be a list.";
  const byPage = new Map<number, string>();
  let pageCount = 0;
  for (const p of b.pages as unknown[]) {
    const { n, text } = (p ?? {}) as Record<string, unknown>;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 100_000 || typeof text !== "string") return "Each page needs a page number (n, from 1) and its text.";
    pageCount = Math.max(pageCount, n);
    if (n > MANUAL_MAX_PAGES) continue;
    // Postgres text can't hold a NUL; PDFs' text sometimes has them.
    const clean = text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").trim().slice(0, MANUAL_PAGE_CHARS);
    if (clean) byPage.set(n, clean);
  }
  const pages = [...byPage].sort((a, b) => a[0] - b[0]).map(([n, text]) => ({ n, text }));
  const diagrams: ManualDiagram[] = [];
  const seen = new Set<string>();
  for (const d of ((b.diagrams ?? []) as unknown[]).slice(0, 300)) {
    const { page, kind, label } = (d ?? {}) as Record<string, unknown>;
    if (typeof kind !== "string" || !(kind in diagramLabels)) return `Each diagram's kind must be one of: ${Object.keys(diagramLabels).join(", ")}.`;
    if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > pageCount) return `Each diagram needs a page number from 1 to ${pageCount}.`;
    const key = `${page}|${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    diagrams.push({ page, kind: kind as DiagramKind, label: clip(label, 80) || diagramLabels[kind as DiagramKind] });
  }
  diagrams.sort((a, b) => a.page - b.page);
  return { pages, diagrams, pageCount };
}

/** Cuts a ts_headline snippet to about 200 characters at a word, keeping « and » paired. */
export function trimSnippet(s: string, max = 220): string {
  const out = s.replace(/\s+/g, " ").trim();
  if (out.length <= max) return out;
  const space = out.lastIndexOf(" ", max);
  const cut = out.slice(0, space > max / 2 ? space : max);
  const open = cut.lastIndexOf("«") > cut.lastIndexOf("»");
  return `${cut}${open ? "»" : ""}…`;
}

// ----- The finder -----

/** Rig looks again for a manual it couldn't find after this long. */
export const MISS_DAYS = 7;

export interface Found { url: string; title: string; host: string; bytes?: number }

/** Opens an address as the maker's PDF and closes it again: where it ends up after redirects, or why Rig can't use it. */
export async function checkManualAddress(fetchFn: Fetch, maker: string, url: string): Promise<Omit<Found, "title"> | string> {
  const open = await openPdf(fetchFn, maker, url, AbortSignal.timeout(20_000));
  if (!open.ok) return open.reason;
  await open.rest.cancel();
  return { url: open.url, host: open.host, bytes: open.bytes };
}

/** Asks Claude for the maker's manual, and keeps the address only when it opens as the maker's PDF. */
export async function findManual(client: Streamer, fetchFn: Fetch, t: ManualTarget, signal?: AbortSignal): Promise<Found | null> {
  let opened = null as Omit<Found, "title"> | null;
  const found = await findManualAddress(client, t, {
    signal,
    check: async (c) => {
      const r = await checkManualAddress(fetchFn, t.maker, c.url);
      if (typeof r === "string") return r;
      opened = r;
      return null;
    },
  });
  return found && opened ? { ...opened, title: found.title } : null;
}
