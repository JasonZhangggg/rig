// Manuals on the server: checking what the app sends, downloading a maker's
// PDF safely, and checking the address the person's AI found for the official manual.
//
// A found address is trusted only when it's https, on the maker's own domain
// (the table in packages/core/src/makers.ts) or the Internet Archive's copy of a
// file there, and starts with %PDF. It's kept
// only after these checks, and checked again before every download.

import {
  MANUAL_MAX_BYTES, MANUAL_MAX_PAGES, MANUAL_PAGE_CHARS, MANUAL_PROBE_BUDGET, addressProblem, asusManualList, asusModelName, downloadRedirect,
  isDownloadAddress, isMsiFileAddress, mainDownloadAddress, makerId, manualAddresses, manualKinds, MSI_LIST_HOST, msiManualFiles, msiManualList, parseSavedIndex, rankMsiFiles, pickSavedManual, probeShare, SAVED_HOST,
  savedCopy, savedIndexQueries, savedIndexWarmQueries, SAVED_INDEX_FRESH_DAYS, SAVED_INDEX_REFRESH_DAYS, type DiagramKind, type ManualDiagram, type ManualKind, type ManualPage, type ManualTarget, type SavedFile,
} from "@rig/core";

import { isZip, pdfInZip } from "./zip";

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
      res = await fetchFn(url, { redirect: "manual", headers: { accept: "application/pdf, application/zip" }, signal });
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
    const host = new URL(url).hostname.toLowerCase();
    if (isZip(head)) return zippedPdf(url, host, chunks, have, rest);
    if (!PDF_MAGIC.every((b, i) => head[i] === b)) { await rest.cancel(); return { ok: false, reason: "That address isn't a PDF file.", stale: true }; }
    return { ok: true, url, host, bytes, head, rest };
  }
  return { ok: false, reason: "The address redirected too many times." };
}

/**
 * A zipped manual (MSI keeps older boards' manuals as E7B48v1.0.zip): Rig reads the whole zip, up to MANUAL_MAX_BYTES,
 * and opens the biggest PDF in it, so the rest of Rig sees the PDF as if the maker had served it.
 */
async function zippedPdf(url: string, host: string, chunks: Uint8Array[], have: number, rest: ReadableStreamDefaultReader<Uint8Array>): Promise<PdfOpen> {
  try {
    for (;;) {
      const { value, done } = await rest.read();
      if (done) break;
      have += value.length;
      if (have > MANUAL_MAX_BYTES) { await rest.cancel(); return { ok: false, reason: "The file is bigger than Rig downloads.", tooBig: true }; }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: `${host} stopped sending the file.` };
  }
  const pdf = await pdfInZip(concat(chunks, have), MANUAL_MAX_BYTES);
  if (!pdf) return { ok: false, reason: "That zip file has no PDF manual in it.", stale: true };
  const none = new ReadableStream<Uint8Array>({ start: (c) => c.close() }).getReader();
  return { ok: true, url, host, bytes: pdf.length, head: pdf, rest: none };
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
  // The maker's code for the model, like MSI's MS-7B48: MSI names its manuals after it.
  const code = typeof t.code === "string" && /^[A-Za-z0-9.-]{1,40}$/.test(t.code.trim()) ? t.code.trim() : undefined;
  return { part: t.part, kind: t.kind as ManualKind, maker, model, source: t.source, ...(code ? { code } : {}) };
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

// ----- A found manual -----

/** Rig looks again for a manual it couldn't find after this long. */
export const MISS_DAYS = 7;

export interface Found { url: string; title: string; host: string; bytes?: number }

/** Opens an address as the maker's PDF and closes it again: where it ends up after redirects, or why Rig can't use it. */
export async function checkManualAddress(fetchFn: Fetch, maker: string, url: string): Promise<Omit<Found, "title"> | string> {
  // An address on a download host that only redirects to another (download.msi.com) is opened on that one.
  const open = await openPdf(fetchFn, maker, mainDownloadAddress(maker, url), AbortSignal.timeout(20_000));
  if (!open.ok) return open.reason;
  await open.rest.cancel();
  return { url: open.url, host: open.host, bytes: open.bytes };
}

// ----- Manuals on the maker's download hosts -----

// ----- A search's budget of requests -----

/** What a search's fetch throws once its budget is spent; openPdf and the probes take it as no answer. */
export class BudgetSpent extends Error {
  constructor() { super("This search has asked the maker's sites as many times as it may."); }
}

/** A fetch that sends at most `max` requests, and how many it has left. */
export interface Budgeted { fetch: Fetch; left: () => number }

export function budgeted(fetchFn: Fetch, max: number): Budgeted {
  let left = Math.max(0, Math.floor(max));
  return {
    fetch: (input, init) => {
      if (left <= 0) return Promise.reject(new BudgetSpent());
      left--;
      return fetchFn(input, init);
    },
    left: () => left,
  };
}

/** A search's budget from the MANUAL_PROBE_BUDGET setting: a whole number from 5 to 1000, else MANUAL_PROBE_BUDGET. */
export function probeBudget(setting: string | number | undefined): number {
  const n = typeof setting === "number" ? setting : Number(String(setting ?? "").trim() || NaN);
  return Number.isInteger(n) && n >= 5 && n <= 1000 ? n : MANUAL_PROBE_BUDGET;
}

// ----- Manuals on the maker's download hosts -----

const PROBE_AT_ONCE = 4;
const PROBE_TIMEOUT_MS = 4000;
/** The whole search gives up after this long, so a slow host can't hold the lookup up. */
const PROBE_DEADLINE_MS = 20_000;

/**
 * `max` is the most requests the probe sends, everything counted (ASUS's list too); without it, a search's share of
 * MANUAL_PROBE_BUDGET (probeShare in packages/core/src/makerPages.ts).
 */
export interface ProbeOptions { max?: number; atOnce?: number; timeoutMs?: number; deadlineMs?: number; now?: () => number }

const pdfType = (res: Response) => /^application\/(x-)?pdf\b/i.test(res.headers.get("content-type") ?? "");
const zipType = (res: Response) => /^application\/(x-)?zip(-compressed)?\b/i.test(res.headers.get("content-type") ?? "");
/** A host that turns plain requests away: refused, rate-limited, or a bot check in front of it. */
const turnedAway = (res: Response) => res.status === 403 || res.status === 429 || res.headers.has("cf-mitigated") || res.headers.has("x-iinfo");
const drop = async (res: Response | null) => { await res?.body?.cancel().catch(() => {}); };

/**
 * The first of these addresses that's a PDF, asked a few at a time, in order: HEAD first, the first byte where a host
 * won't answer HEAD. Only a straight 200 (or 206 for the first byte) with a PDF type counts, on an address `allowed`
 * takes. A redirect isn't followed, except once to the one address downloadRedirect (packages/core/src/makerPages.ts)
 * gives for it: from download.msi.com to the same file on download-2.msi.com, or from download.gigabyte.com, which
 * redirects a name it hasn't, to the same file on download1.gigabyte.com. Then it's what that address says that counts. A host
 * that answers 403 or a bot check isn't asked again in this search. The address it gives still goes through
 * checkManualAddress.
 */
export async function firstManualThere(
  fetchFn: Fetch, maker: string, urls: readonly string[], opts: ProbeOptions & { allowed?: (url: string) => boolean; zips?: boolean } = {},
): Promise<string | null> {
  const max = opts.max ?? probeShare(MANUAL_PROBE_BUDGET), atOnce = opts.atOnce ?? PROBE_AT_ONCE, timeoutMs = opts.timeoutMs ?? PROBE_TIMEOUT_MS;
  const allowed = opts.allowed ?? ((u: string) => isDownloadAddress(maker, u) || downloadRedirect(maker, u) !== null);
  const now = opts.now ?? Date.now;
  const until = now() + (opts.deadlineMs ?? PROBE_DEADLINE_MS);
  const queue = urls.filter(allowed);
  const away = new Set<string>();
  const hostOf = (url: string) => new URL(url).hostname.toLowerCase();
  let asked = 0;

  const ask = async (url: string, init: RequestInit): Promise<Response | null> => {
    if (asked >= max || away.has(hostOf(url))) return null;
    asked++;
    let res: Response;
    try { res = await fetchFn(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) }); } catch { return null; }
    if (turnedAway(res)) { away.add(hostOf(url)); await drop(res); return null; }
    return res;
  };
  /** The answer for an address, through at most one redirect, to the one address downloadRedirect allows. */
  const answer = async (url: string, init: RequestInit): Promise<{ res: Response; at: string } | null> => {
    const res = await ask(url, init);
    const location = res && res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!res || location === null) return res && { res, at: url };
    await drop(res);
    let next: string;
    try { next = new URL(location, url).href; } catch { return null; }
    const to = downloadRedirect(maker, url);
    if (to === null || next !== to || !isDownloadAddress(maker, next)) return null;
    const moved = await ask(next, init);
    return moved && { res: moved, at: next };
  };
  const whereThere = async (url: string): Promise<string | null> => {
    const accept = opts.zips ? "application/pdf, application/zip" : "application/pdf";
    let got = await answer(url, { method: "HEAD", headers: { accept } });
    let ranged = false;
    if (got && (got.res.status === 405 || got.res.status === 501)) {
      await drop(got.res);
      got = await answer(url, { method: "GET", headers: { accept, range: "bytes=0-0" } });
      ranged = true;
    }
    if (!got) return null;
    const { res, at } = got;
    await drop(res);
    const landed = res.url ? res.url === at || allowed(res.url) : true;
    const typed = pdfType(res) || (opts.zips === true && /\.zip$/i.test(new URL(at).pathname) && zipType(res));
    const ok = (res.status === 200 || (ranged && res.status === 206)) && !res.redirected && landed && typed && allowed(at);
    return ok ? at : null;
  };

  let at = 0;
  while (at < queue.length && asked < max && now() < until) {
    const batch: string[] = [];
    while (batch.length < atOnce && at < queue.length) { const u = queue[at++]; if (!away.has(hostOf(u))) batch.push(u); }
    if (!batch.length) break;
    const there = await Promise.all(batch.map(whereThere));
    const hit = there.find((u) => u !== null);
    if (hit) return hit;
  }
  return null;
}

/**
 * MSI's, Gigabyte's and ASRock's main sites turn automatic readers away, so the AI often can't find their boards'
 * manuals. Their download hosts don't, and they name each manual after the model in a way Rig can work out
 * (manualAddresses in packages/core/src/makerPages.ts), so Rig asks for each name in turn and stops at the first that's
 * there (firstManualThere).
 */
export async function probeMakerManual(
  fetchFn: Fetch, t: Pick<ManualTarget, "maker" | "model" | "kind" | "code">, opts: ProbeOptions = {},
): Promise<string | null> {
  if (t.kind !== "motherboard") return null;
  const max = opts.max ?? probeShare(MANUAL_PROBE_BUDGET);
  return firstManualThere(fetchFn, t.maker, manualAddresses(t.maker, t.model, t.code, max), { ...opts, max });
}

// ----- ASUS's own list of a model's manuals -----

const ASUS_SITE = "www.asus.com";  // asusManualList in packages/core/src/makerPages.ts
const ASUS_FILES = "dlcdnets.asus.com";
/** The most of ASUS's list Rig reads: a model's list is a few kilobytes. */
const ASUS_LIST_MAX_BYTES = 1024 * 1024;
const ASUS_LIST_TIMEOUT_MS = 8000;
/** How many of the best files in the list Rig checks, in case the first is gone. */
const ASUS_TRIES = 3;

/** An ASUS manual's address, plain https under /pub/ on its file host, without the query ASUS adds; or null. */
export function asusFile(address: string): string | null {
  let u: URL;
  try { u = new URL(address.startsWith("//") ? `https:${address}` : address); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.hostname.toLowerCase() !== ASUS_FILES || u.port || u.username || u.password) return null;
  if (!u.pathname.startsWith("/pub/") || !/\.pdf$/i.test(u.pathname) || /\.\.|\\|%2f|%5c|%2e/i.test(u.pathname)) return null;
  return `https://${ASUS_FILES}${u.pathname}`;
}

/** A manual file in ASUS's list, with the words around it: its title, kind and language as the list gives them. */
export interface AsusFile { url: string; about: string }

/**
 * Every ASUS manual file in ASUS's list, in the order it gives them. The list's shape isn't fixed, so this doesn't
 * depend on it: any string anywhere in the JSON that's a PDF on ASUS's file host counts, and the words of the objects
 * around it (its own, its parent's and grandparent's) say what it is. When the text isn't JSON, any such address in it
 * counts, with the text just before it.
 */
export function asusManualFiles(text: string): AsusFile[] {
  const out = new Map<string, string>();
  const add = (raw: string, about: string) => { const url = asusFile(raw); if (url && !out.has(url)) out.set(url, about.replace(/\s+/g, " ").trim()); };
  const wordsOf = (o: Record<string, unknown>) => Object.values(o).filter((v) => typeof v === "string" && !/^(https?:)?\/\//i.test(v)).join(" ");
  let json: unknown;
  try { json = JSON.parse(text); } catch { json = undefined; }
  if (json !== undefined) {
    const walk = (v: unknown, around: string[], depth: number) => {
      if (depth > 12) return;
      if (typeof v === "string") {
        // A whole value that's one address may have spaces in its path ("Socket AM5/PRIME X670-P/..."), as ASUS's
        // newer boards' folders do; within longer text an address ends at a space.
        if (WHOLE_FILE.test(v.trim())) { add(v.trim(), around.join(" ")); return; }
        for (const m of v.matchAll(FILE_IN_TEXT)) add(m[0], around.join(" "));
        return;
      }
      if (Array.isArray(v)) { for (const x of v) walk(x, around, depth + 1); return; }
      if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        const here = [wordsOf(o), ...around].slice(0, 3);
        for (const x of Object.values(o)) walk(x, here, depth + 1);
      }
    };
    walk(json, [], 0);
  } else {
    const plain = text.replace(/\\u002f/gi, "/").replace(/\\\//g, "/");
    for (const m of plain.matchAll(FILE_IN_TEXT)) add(m[0], plain.slice(Math.max(0, (m.index ?? 0) - 300), m.index));
  }
  return [...out].map(([url, about]) => ({ url, about }));
}
const FILE_IN_TEXT = /(?:https?:)?\/\/dlcdnets\.asus\.com\/[^\s"'<>\\]+?\.pdf\b/gi;
const WHOLE_FILE = /^(?:https?:)?\/\/dlcdnets\.asus\.com\/[^"'<>\\]+\.pdf(?:[?#][^"'<>\\]*)?$/i;

const OTHER_LANGUAGE = /\b(chinese|simplified|traditional|japanese|korean|french|german|spanish|italian|russian|polish|portuguese|turkish|czech|dutch|arabic|thai|vietnamese|indonesian|hungarian|ukrainian|swedish)\b|[぀-ヿ一-鿿가-힯]/i;
const LANGUAGE_CODE = /_(cn|sc|tc|tw|jp|ja|kr|ko|fr|de|es|it|ru|pl|pt|tr|cz|nl|ar|th|vn|id|hu|ua)(_|\.pdf$)/i;

/**
 * How likely a file in ASUS's list is the English user's manual, higher first. A name like E20425_..._UM_WEB.pdf,
 * E and the document number then _UM_ (or _EM_, as ASUS's newer boards have it), is ASUS's own name for it and beats
 * everything else. Otherwise a user's manual or user guide, or a file ending _UM or _UM_WEB, counts for most; English,
 * or no other language, next; the board's own name in the file next. A quick start guide, a BIOS manual, a
 * declaration, or a guide ASUS shares across boards (a RAID or configuration guide, its shared 13MANUAL folder)
 * counts against it.
 */
export function asusFileScore(f: AsusFile, model = ""): number {
  const name = decodeURIComponent(f.url.slice(f.url.lastIndexOf("/") + 1));
  const words = `${f.about} ${name.replace(/[_-]/g, " ")}`;
  const english = /\benglish\b/i.test(f.about);
  const manual = /_[UE]M(_[A-Z0-9]+)*\.pdf$/i;
  const shared = /raid|configuration\s*guide|\/13MANUAL\//i.test(`${words} ${f.url}`);
  const lettered = /^[A-Z]\d{3,6}_/i.test(name) && manual.test(name) && !shared;
  // The letter before the document number is the edition: E is English; T, C, J, K, F and the like are other
  // languages. Some newer boards' English manuals carry G instead (G20186_PRIME_X670-P_UM_WEB.pdf), so G counts for
  // less than E but isn't ruled out; the list's own "(English)" beats the letter either way.
  let score = lettered && (/^E/i.test(name) || english) ? 10 : 0;
  if (/user'?s?\s*(manual|guide)|\bum\b/i.test(words) || manual.test(name)) score += 4;
  if (/_[UE]M(_V\d+)?_WEB\.pdf$/i.test(name)) score += 1;
  if (english) score += 2;
  if (/^E\d{3,6}_/i.test(name)) score += 2;
  const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const foreign = !english && (OTHER_LANGUAGE.test(f.about) || LANGUAGE_CODE.test(name) || /^[A-DFH-Z]\d{3,6}_/i.test(name));
  if (model && !foreign && squash(name).includes(squash(asusModelName(model)))) score += 3;
  if (foreign) score -= 6;
  if (!english && /^G\d{3,6}_/i.test(name)) score -= 1;
  if (/quick\s*(start|installation)|\bq[si]g\b|bios\s*(manual|guide)|declaration|compliance|release\s*note|ce\s*doc/i.test(words)) score -= 3;
  if (shared) score -= 12;
  return score;
}

/**
 * ASUS names its manuals after a document number, so Rig can't work the name out, but ASUS's support page reads a
 * public list of a model's manuals that answers plain requests. Rig reads that list once (no redirect off ASUS's own
 * site), picks the files most likely the English user's manual (asusFileScore) and checks them like the other makers'
 * (firstManualThere). If ASUS turns the request away, Rig stops there and leaves the lookup to the AI.
 */
export async function probeAsusManual(
  fetchFn: Fetch, t: Pick<ManualTarget, "maker" | "model" | "kind">, opts: ProbeOptions & { listTimeoutMs?: number } = {},
): Promise<string | null> {
  if (t.kind !== "motherboard" || makerId(t.maker) !== "asus" || !asusModelName(t.model)) return null;
  const budget = budgeted(fetchFn, opts.max ?? probeShare(MANUAL_PROBE_BUDGET));
  const text = await readAsusList(budget.fetch, asusManualList(t.model), opts.listTimeoutMs ?? ASUS_LIST_TIMEOUT_MS);
  if (text === null || asusListEmpty(text)) return null;
  const ranked = asusManualFiles(text).map((f, i) => ({ f, i, score: asusFileScore(f, t.model) }))
    .filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, ASUS_TRIES);
  if (!ranked.length) return null;
  return firstManualThere(fetchFn, t.maker, ranked.map((r) => r.f.url), { atOnce: 1, ...opts, max: budget.left(), allowed: (u) => asusFile(u) === u });
}

/**
 * Whether ASUS's list says it has nothing for the model: {"Status":"FAIL","Message":"找不到資料表","Result":null} for a
 * model it doesn't know, or an empty Result. That's no manual, not a fault.
 */
export function asusListEmpty(text: string): boolean {
  let json: unknown;
  try { json = JSON.parse(text); } catch { return false; }
  if (!json || typeof json !== "object" || Array.isArray(json)) return false;
  const o = json as Record<string, unknown>;
  if (/^fail/i.test(String(o.Status ?? o.status ?? ""))) return true;
  const key = ["Result", "result"].find((k) => Object.hasOwn(o, k));
  if (key === undefined) return false;
  const result = o[key];
  return result === null || result === "" || (Array.isArray(result) ? !result.length : typeof result === "object" && !Object.keys(result).length);
}

// ----- MSI's own list of a board's manuals -----

const MSI_LIST_TIMEOUT_MS = 8000;
const MSI_LIST_MAX_BYTES = 1024 * 1024;
/** How many of the best files in MSI's list Rig checks, in case the first is gone. */
const MSI_TRIES = 2;
/** Requests MSI's list may use in a search: the list, then each file and one redirect. */
export const MSI_LIST_SHARE = 1 + MSI_TRIES * 2;

/**
 * MSI's main site turns automatic readers away, but MSI's China site answers the list of a board's manuals its support
 * page reads (msiManualList in packages/core/src/msiList.ts), current and older boards alike. Rig reads that list once
 * (no redirect off that host), picks the English manual (rankMsiFiles) and checks it on MSI's download host like a
 * name it worked out (firstManualThere). Older boards' manuals are zips, which openPdf opens. If the list turns the
 * request away or doesn't have the board, Rig goes on to the names it can work out.
 */
export async function probeMsiList(
  fetchFn: Fetch, t: Pick<ManualTarget, "maker" | "model" | "kind">, opts: ProbeOptions & { listTimeoutMs?: number } = {},
): Promise<string | null> {
  if (t.kind !== "motherboard" || makerId(t.maker) !== "msi") return null;
  const list = msiManualList(t.model);
  if (!list) return null;
  const budget = budgeted(fetchFn, opts.max ?? probeShare(MANUAL_PROBE_BUDGET));
  const text = await readText(budget.fetch, list, { host: MSI_LIST_HOST, accept: "application/json", timeoutMs: opts.listTimeoutMs ?? MSI_LIST_TIMEOUT_MS, maxBytes: MSI_LIST_MAX_BYTES });
  if (text === null) return null;
  const files = rankMsiFiles(msiManualFiles(text)).slice(0, MSI_TRIES);
  if (!files.length || budget.left() <= 0) return null;
  return firstManualThere(fetchFn, t.maker, files.map((f) => f.url), { atOnce: 1, ...opts, max: budget.left(), allowed: isMsiFileAddress, zips: true });
}

/** The User-Agent Rig's server sends: who's asking and where to read about it. The Internet Archive refuses requests without one. */
export const RIG_AGENT = "Rig/1.0 (+https://rigpc.app)";

/** A fetch that names Rig in every request's User-Agent, unless the request names itself. */
export function withAgent(fetchFn: Fetch): Fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has("user-agent")) headers.set("user-agent", RIG_AGENT);
    return fetchFn(input, { ...init, headers });
  };
}

/** ASUS's list as text, or null when ASUS turns the request away, it isn't there, or it's too big. */
const readAsusList = (fetchFn: Fetch, address: string, timeoutMs: number) =>
  readText(fetchFn, address, { host: ASUS_SITE, accept: "application/json", timeoutMs, maxBytes: ASUS_LIST_MAX_BYTES });

/** A list as text from one host (redirects only within it), or null when it turns the request away, isn't there or is too big. */
async function readText(fetchFn: Fetch, address: string, o: { host: string; accept: string; timeoutMs: number; maxBytes: number }): Promise<string | null> {
  const { timeoutMs } = o;
  const signal = AbortSignal.timeout(timeoutMs);
  let url = address;
  for (let hop = 0; hop <= 2; hop++) {
    let res: Response;
    try { res = await fetchFn(url, { redirect: "manual", headers: { accept: o.accept }, signal }); } catch { return null; }
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (location !== null) {
      await drop(res);
      let next: URL;
      try { next = new URL(location, url); } catch { return null; }
      if (next.protocol !== "https:" || next.hostname.toLowerCase() !== o.host || next.port) return null;
      url = next.href;
      continue;
    }
    if (turnedAway(res) || !res.ok || !res.body) { await drop(res); return null; }
    const length = Number(res.headers.get("content-length"));
    if (Number.isFinite(length) && length > o.maxBytes) { await drop(res); return null; }
    try {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let have = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        have += value.length;
        if (have > o.maxBytes) { await reader.cancel(); return null; }
        chunks.push(value);
      }
      return new TextDecoder().decode(concat(chunks, have));
    } catch { return null; }
  }
  return null;
}

// ----- The Internet Archive's index of a maker's manual folder -----

const SAVED_INDEX_TIMEOUT_MS = 8000;
/** How long a search waits for an index answer Rig has no copy of yet: the Archive can take half a minute. */
const SAVED_INDEX_FIRST_TIMEOUT_MS = 35_000;
/** Requests a search keeps for the Archive's index after the maker's names: two folders, then the maker's host. */
export const SAVED_INDEX_RESERVE = 4;
const SAVED_INDEX_MAX_BYTES = 2 * 1024 * 1024;

/** Rig's own copy of the Archive's index answers, one per index request (the saved_index table). */
export interface SavedIndexCopies {
  get(query: string): Promise<{ files: SavedFile[]; at: Date } | null>;
  put(query: string, files: SavedFile[], at: Date): Promise<void>;
  /** When each kept answer was read, for the hourly job. */
  ages(): Promise<Map<string, Date>>;
}

/** A failure this quick was the Archive turning the request away, not running out of time, so it's worth one more try. */
const SAVED_INDEX_QUICK_FAIL_MS = 10_000;
const SAVED_INDEX_RETRY_PAUSE_MS = 2000;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One index answer as files, or null when the Archive didn't answer (slow, refused or broken). */
async function readSavedIndex(fetchFn: Fetch, maker: string, query: string, timeoutMs: number): Promise<SavedFile[] | null> {
  const text = await readText(fetchFn, query, { host: SAVED_HOST, accept: "text/plain", timeoutMs, maxBytes: SAVED_INDEX_MAX_BYTES }).catch(() => null);
  return text === null ? null : parseSavedIndex(maker, text);
}

/**
 * A board's manual by the Internet Archive's index of the maker's manual folder (savedIndexQueries in
 * packages/core/src/archiveIndex.ts), for MSI and Gigabyte names Rig can't work out from the model. Rig reads its own
 * copy of the index when it has a recent one, so a search doesn't wait on the Archive, which can take half a minute;
 * otherwise it asks the Archive and keeps the answer, and falls back to an older copy when the Archive doesn't answer.
 * It picks the board's file, and asks the maker's host for it first; when the maker's host has it no more, it gives
 * the Archive's copy of the file, which checkManualAddress opens like the maker's own.
 * With `keptOnly`, it reads only Rig's recent copies, asks the Archive nothing, and gives only a file the maker's host
 * still has: a quick first look before the names Rig works out, which cost many more requests.
 */
export async function probeSavedManual(
  fetchFn: Fetch, t: Pick<ManualTarget, "maker" | "model" | "kind" | "code">,
  opts: ProbeOptions & { indexTimeoutMs?: number; copies?: SavedIndexCopies; pause?: (ms: number) => Promise<void>; keptOnly?: boolean } = {},
): Promise<string | null> {
  if (t.kind !== "motherboard") return null;
  const queries = savedIndexQueries(t.maker, t.model, t.code);
  if (!queries.length) return null;
  const now = opts.now ?? Date.now;
  const budget = budgeted(fetchFn, opts.max ?? probeShare(MANUAL_PROBE_BUDGET));
  const files: SavedFile[] = [];
  for (const q of queries) {
    const kept = (await opts.copies?.get(q).catch(() => null)) ?? null;
    if (kept && now() - kept.at.getTime() < SAVED_INDEX_FRESH_DAYS * 864e5) { files.push(...kept.files); continue; }
    if (opts.keptOnly) continue;
    const timeoutMs = opts.indexTimeoutMs ?? (kept ? SAVED_INDEX_TIMEOUT_MS : SAVED_INDEX_FIRST_TIMEOUT_MS);
    const started = now();
    let read = budget.left() > 1 ? await readSavedIndex(budget.fetch, t.maker, q, timeoutMs) : null;
    // The Archive often turns a request away within seconds (503) and answers the next; one more try when that happened.
    if (!read && !kept && budget.left() > 1 && now() - started < SAVED_INDEX_QUICK_FAIL_MS) {
      await (opts.pause ?? pause)(SAVED_INDEX_RETRY_PAUSE_MS);
      read = await readSavedIndex(budget.fetch, t.maker, q, timeoutMs);
    }
    if (read) await opts.copies?.put(q, read, new Date(now())).catch(() => {});
    files.push(...(read ?? kept?.files ?? []));
  }
  const pick = pickSavedManual(t.maker, t.model, t.code, files);
  if (!pick) return null;
  const live = budget.left() > 0 ? await firstManualThere(fetchFn, t.maker, [pick.original], { ...opts, max: Math.min(budget.left(), 2) }) : null;
  return live ?? (opts.keptOnly ? null : savedCopy(pick));
}

/** Index answers the hourly job reads in one run: a few, one after another, well inside a scheduled Worker's 15 minutes. */
export const SAVED_INDEX_WARM_MAX = 10;
const SAVED_INDEX_WARM_TIMEOUT_MS = 60_000;
/** The gap between the hourly job's requests, and before its one more try at an answer the Archive turned away. */
const SAVED_INDEX_WARM_GAP_MS = 5000;

/**
 * The hourly job: reads again the index answers Rig has no copy of, then the oldest copies past
 * SAVED_INDEX_REFRESH_DAYS, a few per run, a few seconds apart, so searches find a recent copy and don't wait on the
 * Archive. An answer the Archive turns away quickly gets one more try; a copy stays when the Archive doesn't answer. Gives how many answers it kept.
 */
export async function warmSavedIndex(
  fetchFn: Fetch, copies: SavedIndexCopies,
  opts: { now?: () => number; max?: number; timeoutMs?: number; pause?: (ms: number) => Promise<void> } = {},
): Promise<number> {
  const now = opts.now ?? Date.now;
  const wait = opts.pause ?? pause;
  const ages = await copies.ages();
  const due = savedIndexWarmQueries()
    .map((w) => ({ ...w, at: ages.get(w.query)?.getTime() ?? 0 }))
    .filter((w) => now() - w.at >= SAVED_INDEX_REFRESH_DAYS * 864e5)
    .sort((a, b) => a.at - b.at)
    .slice(0, opts.max ?? SAVED_INDEX_WARM_MAX);
  let kept = 0;
  for (const [i, w] of due.entries()) {
    if (i) await wait(SAVED_INDEX_WARM_GAP_MS);
    const timeoutMs = opts.timeoutMs ?? SAVED_INDEX_WARM_TIMEOUT_MS;
    const started = now();
    let read = await readSavedIndex(fetchFn, w.maker, w.query, timeoutMs);
    if (!read && now() - started < SAVED_INDEX_QUICK_FAIL_MS) {
      await wait(SAVED_INDEX_WARM_GAP_MS);
      read = await readSavedIndex(fetchFn, w.maker, w.query, timeoutMs);
    }
    if (!read) continue;
    await copies.put(w.query, read, new Date(now()));
    kept++;
  }
  return kept;
}
