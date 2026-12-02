// A game's requirements, shared between accounts. The person's own AI finds the page on their device; the server reads
// that page itself and keeps only the lines that are on it as written (checkRequirements in @rig/ai), so what everyone
// shares comes from the page, never from what a device says it says.

import { checkRequirements } from "@rig/ai";
import type { GameRequirements, GameRequirementsReply } from "@rig/core";
import type { AppHono } from "./app";
import type { Fetch } from "./manuals";

/** Found requirements are read again after this long, since games change them. */
export const REQUIREMENTS_DAYS = 30;
/** Rig looks again for a game it couldn't find after this long. */
export const REQUIREMENTS_MISS_DAYS = 7;
const MAX_NAME = 100;
const PAGE_MAX_BYTES = 3 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 4;

/** The name as typed, checked: plain text of a sensible length. */
export function checkGame(raw: unknown): string | { game: string } {
  const game = typeof raw === "object" && raw && typeof (raw as { game?: unknown }).game === "string" ? (raw as { game: string }).game.replace(/\s+/g, " ").trim() : "";
  if (game.length < 2 || game.length > MAX_NAME) return "Type the game's name.";
  if (/[\u0000-\u001f<>]/.test(game)) return "Type the game's name as plain text.";
  return { game };
}

/** The cache key: the name in lower case with only letters and digits, so "Counter-Strike 2" and "counter strike 2" share one. */
export const gameKey = (game: string) => game.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

/** What the device's AI found: an https address and the lines it read there. Null when it's not that shape. */
function checkFound(raw: unknown): { url: string; requirements: Partial<GameRequirements> } | null {
  const f = raw as { url?: unknown; requirements?: unknown } | null;
  if (!f || typeof f !== "object" || typeof f.url !== "string" || f.url.length > 2000) return null;
  if (!f.requirements || typeof f.requirements !== "object") return null;
  try { if (new URL(f.url).protocol !== "https:") return null; } catch { return null; }
  return { url: f.url, requirements: f.requirements as Partial<GameRequirements> };
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", reg: "®", trade: "™", copy: "©" };

/** A web page as plain text, the way its lines read on screen. */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== "#") return entities[e.toLowerCase()] ?? m;
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The page at `address` as text, following redirects only to https, or null when it can't be read. */
async function readPage(fetchFn: Fetch, address: string): Promise<string | null> {
  const signal = AbortSignal.timeout(PAGE_TIMEOUT_MS);
  let url = address;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (new URL(url).protocol !== "https:") return null;
      const res = await fetchFn(url, { redirect: "manual", headers: { accept: "text/html,text/plain" }, signal });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) { await res.body?.cancel(); url = new URL(location, url).href; continue; }
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !res.body || !/^text\/(html|plain)\b/i.test(type)) { await res.body?.cancel(); return null; }
      if (Number(res.headers.get("content-length")) > PAGE_MAX_BYTES) { await res.body.cancel(); return null; }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "", bytes = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > PAGE_MAX_BYTES) { await reader.cancel(); return null; }
        text += decoder.decode(value, { stream: true });
      }
      return pageText(text + decoder.decode());
    }
  } catch { /* didn't answer in time, or not an address */ }
  return null;
}

export function gameRequirementsRoute(app: AppHono, d: { now: () => Date; fetch: Fetch }) {
  app.post("/api/games/requirements", async (c) => {
    const body = await c.req.json().catch(() => null) as { found?: unknown } | null;
    const t = checkGame(body);
    if (typeof t === "string") return c.json({ message: t }, 400);
    const store = c.get("store");
    const key = gameKey(t.game);
    const now = d.now();

    const cached = await store.gameRequirements(key);
    const age = (at: string | Date) => now.getTime() - new Date(at).getTime();
    const kept = cached && "found" in cached && age(cached.found.readAt) < REQUIREMENTS_DAYS * 864e5 ? cached.found : null;
    if (body?.found === undefined) {
      if (kept) return c.json<GameRequirementsReply>({ requirements: kept });
      if (cached && "missedAt" in cached && age(cached.missedAt) < REQUIREMENTS_MISS_DAYS * 864e5) return c.json<GameRequirementsReply>({ requirements: null });
      return c.json<GameRequirementsReply>({ requirements: null, lookup: true });
    }
    // One device not finding it doesn't undo what another found.
    if (body.found === null) {
      if (!kept) await store.saveGameRequirements(key, null, now);
      return c.json<GameRequirementsReply>({ requirements: kept });
    }
    const found = checkFound(body.found);
    if (!found) return c.json({ message: "found must be the page's https address and the requirements read there." }, 400);
    const page = await readPage(d.fetch, found.url);
    const read = page === null ? null : checkRequirements(found.requirements, found.url, page, t.game, now);
    if (!read || typeof read === "string") return c.json<GameRequirementsReply>({ requirements: null });
    await store.saveGameRequirements(key, read, now);
    return c.json<GameRequirementsReply>({ requirements: read });
  });
}
