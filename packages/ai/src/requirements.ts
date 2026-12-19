// A game's minimum and recommended requirements, read from the game's own store page or its publisher's site. Claude
// looks with web search and fetch and reports the lines with one report_requirements call. A report counts only when
// every line, and every number, is on its page as written (checkRequirements); here, the page has to be one Claude
// fetched in this lookup. Comparing them with a PC is Rig's own code (packages/core/src/canItRun.ts), never the model's.

import type Anthropic from "@anthropic-ai/sdk";
import { loadSdk, sdkError } from "./sdk";
import type { GameRequirements, SpecLevel } from "@rig/core";
import { MODEL, type Streamer } from "./chat";

const MAX_ROUNDS = 5;
const MAX_NAME = 100;

/** How to read a game's requirements, for any way Rig's AI runs. */
export const REQUIREMENTS_RULES = `You find a PC game's system requirements for Rig, a PC helper app. Rig compares them with the person's PC in its own code, so copy them exactly.

- Read the requirements on the game's own store page (Steam, the Epic Games Store, GOG, the Microsoft Store, EA, Ubisoft or Battle.net) or the publisher's or developer's own site. Not on a site that rates PCs or copies requirements from elsewhere. Fetch the page: Rig checks every line against it.
- If a store page only shows an age check or doesn't list the requirements, try the publisher's own page for the game, or the store's news post where the publisher announced them.
- Use the Windows requirements of the game itself (not a demo, an expansion or a bundle), for the newest version on PC.
- Copy each line word for word as the page shows it: os, cpu and gpu are the text after "OS:", "Processor:" and "Graphics:". Leave a line out when the page doesn't give it. Never fill one in or guess.
- memoryGb, vramGb and storageGb are the numbers the page gives, in GB. Where the page gives MB, divide by 1024 (4096 MB is 4). vramGb only when the page asks for video memory separately. ssd only when the page asks for an SSD.`;

const FINDER = `${REQUIREMENTS_RULES}
- Call report_requirements exactly once: found true with the game's name as the page gives it, the page's address and the minimum and recommended lines, or found false if you can't find them. If Rig says something doesn't match the page, fix it and report again.`;

const levelSchema = {
  type: "object",
  properties: {
    os: { type: "string" }, cpu: { type: "string" }, gpu: { type: "string" },
    memoryGb: { type: "number" }, vramGb: { type: "number" }, storageGb: { type: "number" }, ssd: { type: "boolean" },
  },
};

/** A report of a game's requirements, as Claude writes it. */
export const requirementsSchema = {
  type: "object" as const,
  properties: {
    found: { type: "boolean" },
    game: { type: "string", description: "The game's name as the page gives it." },
    url: { type: "string", description: "The https address of the page you fetched the requirements from." },
    minimum: { ...levelSchema, description: "The minimum requirements." },
    recommended: { ...levelSchema, description: "The recommended requirements, when the page lists them." },
  },
  required: ["found"],
};

const reportTool: Anthropic.Beta.BetaToolUnion = {
  name: "report_requirements",
  description: "Report the game's requirements as the page you fetched lists them, or that you couldn't find them. Call it exactly once.",
  eager_input_streaming: true,
  input_schema: requirementsSchema,
};

const finderTools: Anthropic.Beta.BetaToolUnion[] = [
  { type: "web_search_20260209", name: "web_search", max_uses: 4 },
  { type: "web_fetch_20260209", name: "web_fetch", max_uses: 4, max_content_tokens: 20000 },
  reportTool,
];

/** Text as it compares with a page: lower case, without trademark marks, one space between words. */
const flat = (s: string) => s.toLowerCase().replace(/\((tm|r)\)|[®™*_`]/g, " ").replace(/\s+/g, " ").trim();

const sourceLabel = (host: string): string => {
  const h = host.replace(/^www\./, "");
  if (h === "store.steampowered.com") return "Steam store page";
  if (h.endsWith("epicgames.com")) return "Epic Games Store page";
  if (h === "gog.com" || h.endsWith(".gog.com")) return "GOG store page";
  if (h.endsWith("xbox.com") || h === "apps.microsoft.com") return "Microsoft Store page";
  return h;
};

/** Whether the page gives `gb`, as GB or as the same amount in MB (older games write "4096 MB RAM" or "512 MB VRAM"). */
function onPage(page: string, gb: number): boolean {
  const num = (n: number) => String(n).replace(/\.0+$/, "").replace(".", "\\.");
  const mb = [gb * 1024, gb * 1000].filter(Number.isInteger).map((n) => `${n}|${n.toLocaleString("en-US")}`);
  return new RegExp(`(^|[^0-9.])${num(gb)} ?gb`).test(page) || (mb.length > 0 && new RegExp(`(^|[^0-9.,])(${mb.join("|")}) ?mb`).test(page));
}

/** Checks one level against the page's text. A string says what doesn't match. */
function checkLevel(raw: unknown, name: string, page: string | null): SpecLevel | string | undefined {
  if (raw == null) return undefined;
  if (typeof raw !== "object") return `${name} must be an object.`;
  const r = raw as Record<string, unknown>;
  const out: SpecLevel = {};
  for (const k of ["os", "cpu", "gpu"] as const) {
    const v = r[k];
    if (v == null || v === "") continue;
    if (typeof v !== "string" || v.length > 300) return `${name}.${k} must be the page's line, as text.`;
    if (page !== null && !page.includes(flat(v))) return `${name}.${k} ("${v.slice(0, 80)}") isn't on the page as written. Copy the line word for word, or leave it out.`;
    out[k] = v.trim();
  }
  for (const k of ["memoryGb", "vramGb", "storageGb"] as const) {
    const v = r[k];
    if (v == null) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 2000) return `${name}.${k} must be a number of GB.`;
    if (page !== null && !onPage(page, v)) return `${name}.${k} (${v} GB) isn't on the page. Give the number the page gives, or leave it out.`;
    out[k] = v;
  }
  if (r.ssd === true) {
    if (page !== null && !/\bssd\b|solid.state/.test(page)) return `${name}.ssd: the page doesn't ask for an SSD.`;
    out.ssd = true;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A report_requirements call's lines and name, as Claude wrote them. */
export interface RequirementsReport { game?: unknown; minimum?: unknown; recommended?: unknown }

/**
 * Keeps a report only when every line and number is on the page it says it came from, as written. `page` is the page's
 * text, or null when this device couldn't read it whole (Claude Code reads pages for itself): then only the shape is
 * checked here, and Rig's server checks the lines against the page. `url` is its address and `game` the name the
 * person typed, used when the report's own is missing. A string says what doesn't match, in words for the model.
 */
export function checkRequirements(report: RequirementsReport, url: string, page: string | null, game: string, now: Date): GameRequirements | string {
  const text = page === null ? null : flat(page);
  const minimum = checkLevel(report.minimum, "minimum", text);
  if (typeof minimum === "string") return minimum;
  const recommended = checkLevel(report.recommended, "recommended", text);
  if (typeof recommended === "string") return recommended;
  if (!minimum && !recommended) return "Give the minimum or the recommended lines from the page, or report found false.";
  const name = typeof report.game === "string" && report.game.trim() && report.game.length <= MAX_NAME ? report.game.trim() : game;
  return { game: name, ...(minimum ? { minimum } : {}), ...(recommended ? { recommended } : {}), source: { url, label: sourceLabel(new URL(url).hostname) }, readAt: now.toISOString() };
}

/**
 * Asks Claude for the game's requirements and keeps them only when they're on a page it fetched. Gives the page they
 * were read from and every page Claude read. Null when nothing valid was found. Throws only when the API itself fails,
 * so a miss isn't cached for an outage.
 */
export async function findRequirements(client: Streamer, game: string, now: Date, signal?: AbortSignal): Promise<{ requirements: GameRequirements; url: string; read: string[] } | null> {
  await loadSdk();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: `Game: ${game}` }];
  // Every page fetched in this lookup, by address, as text to check lines against.
  const pages = new Map<string, string>();

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "low" },
      system: FINDER,
      tools: finderTools,
      messages,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    }, { signal });
    for await (const _ of stream) { /* nothing streams to the person; wait for the whole message */ }
    let msg: Anthropic.Beta.BetaMessage;
    try { msg = await stream.finalMessage(); } catch (e) {
      if (sdkError(e, "APIError")) throw e;
      continue;
    }

    for (const b of msg.content) {
      if (b.type === "web_fetch_tool_result" && b.content.type === "web_fetch_result") {
        const doc = b.content.content as { source?: { type?: string; data?: string } };
        if (doc.source?.type === "text" && typeof doc.source.data === "string") pages.set(b.content.url, doc.source.data);
      }
    }

    if (msg.stop_reason === "refusal") return null;
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (msg.stop_reason !== "tool_use" || uses.length === 0) return null;

    messages.push({ role: "assistant", content: msg.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const u of uses) {
      const fail = (content: string) => results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content });
      if (u.name !== "report_requirements") { fail(`Unknown tool ${u.name}`); continue; }
      const input = (u.input ?? {}) as Record<string, unknown>;
      if (typeof input.found !== "boolean") { fail("found must be true or false."); continue; }
      if (!input.found) return null;
      const url = typeof input.url === "string" ? input.url.trim() : "";
      const page = pages.get(url);
      if (!/^https:\/\//.test(url) || page === undefined) { fail("url must be the address of a page you fetched with web_fetch in this lookup. Fetch the page, then report again."); continue; }
      const requirements = checkRequirements(input, url, page, game, now);
      if (typeof requirements === "string") { fail(requirements); continue; }
      return { requirements, url, read: [...pages.keys()] };
    }
    messages.push({ role: "user", content: results });
  }
  return null;
}
