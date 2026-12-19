// Manuals: finding a part's official manual on its maker's site, and the pages of read manuals that the chat quotes.

import type Anthropic from "@anthropic-ai/sdk";
import { loadSdk, sdkError } from "./sdk";
import { addressProblem, boardManualHint, makerDomains, manualKinds, type ManualTarget } from "@rig/core";
import { MODEL, type Streamer } from "./chat";

/** One page of a read manual that matched a search, best first. */
export interface PageMatch { manualId: string; title: string; model: string; part: string; page: number; text: string; snippet: string }

/** "ROG STRIX B650-A GAMING WIFI manual": short enough for a source chip. */
export function shortTitle(m: { model: string; title: string }): string {
  const base = m.model.length > 34 ? `${m.model.slice(0, 33).trimEnd()}…` : m.model;
  return `${base} manual`;
}

// Words too common to say where on a page the answer is.
const COMMON = new Set("the and for with how what where which when why who does can are you your this that from into out not has have use using set get its it's about there their them then than any all will should would could".split(" "));

/** About `max` characters of a page, placed where most of the question's words are close together. */
export function excerpt(text: string, query: string, max = 1500): string {
  if (text.length <= max) return text;
  const lower = text.toLowerCase();
  const words = [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((w) => w.length > 2 && !COMMON.has(w)))];
  const hits: { at: number; w: number }[] = [];
  words.forEach((w, i) => { for (let at = lower.indexOf(w); at >= 0; at = lower.indexOf(w, at + 1)) hits.push({ at, w: i }); });
  hits.sort((a, b) => a.at - b.at);
  // The window of `max` characters starting at a hit that holds the most different words; the earliest wins a tie.
  let best = 0, bestCount = 0;
  for (let i = 0, j = 0; i < hits.length; i++) {
    while (j < hits.length && hits[j].at - hits[i].at <= max * 0.6) j++;
    const count = new Set(hits.slice(i, j).map((h) => h.w)).size;
    if (count > bestCount) { bestCount = count; best = hits[i].at; }
  }
  const start = Math.max(0, Math.min(best - Math.floor(max / 3), text.length - max));
  return `${start > 0 ? "…" : ""}${text.slice(start, start + max)}${start + max < text.length ? "…" : ""}`;
}

// ----- Finding a manual -----

const MAX_FIND_ROUNDS = 5;

/** The manual Claude found, before Rig checks the address. */
export interface ManualCandidate { url: string; title: string }

/** What makes the right manual, for any way Rig's AI runs. */
export const MANUAL_RULES = `You find manuals for Rig, a PC helper app. Find the official English user manual PDF for the exact model you're given, on the maker's own website.

- Prefer the full user manual over a quick start guide, a spec sheet or a brochure. For a motherboard or a laptop, that's the one with the board layout and the connectors.
- The model has to match exactly, including suffixes like WIFI, II, Plus or the revision. A manual that covers a family of models is fine if this model is listed.
- Give the direct address of the PDF file itself (it usually ends in .pdf), not a download or support page. It has to be https and on the maker's own domain. Don't guess or build addresses; use one you saw.`;

const FINDER = `${MANUAL_RULES}
- Call report_manual exactly once: found true with the address and the manual's title, or found false if you can't find it. If Rig says an address doesn't work, you may try another one.`;

const reportManual: Anthropic.Beta.BetaToolUnion = {
  name: "report_manual",
  description: "Report the manual you found, or that you couldn't find one. Call it exactly once.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      found: { type: "boolean", description: "Whether you found the official manual PDF." },
      url: { type: "string", description: "The direct https address of the PDF on the maker's site." },
      title: { type: "string", description: "The manual's title, like \"ROG STRIX B650-A GAMING WIFI user manual\"." },
    },
    required: ["found"],
  },
};

const manualTools: Anthropic.Beta.BetaToolUnion[] = [
  { type: "web_search_20260209", name: "web_search", max_uses: 5 },
  { type: "web_fetch_20260209", name: "web_fetch", max_uses: 3, max_content_tokens: 10000 },
  reportManual,
];

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The part to find a manual for, as Claude is asked. */
export function manualQuestion(t: ManualTarget): string {
  const label = manualKinds.find((k) => k.kind === t.kind)?.label ?? t.kind;
  const domains = makerDomains(t.maker);
  // The maker's code for the board: its support pages are often built by scripts a fetch can't run, but its manual's file
  // name carries the code (MSI's MS-7B48 manual is E7B48v1.0.pdf, say), so searching for the code finds the PDF itself.
  const code = t.code && t.code.toUpperCase() !== t.model.toUpperCase()
    ? `\nThe maker's code for this model: ${t.code}. Its manuals and their file names use it, so search for it too.`
    : t.code ? `\nThat's the maker's code for the model, not its name on the box. Find which model has it, then its manual.` : "";
  const hint = boardManualHint(t.maker, t.kind);
  return `Part: ${label}\nMaker: ${t.maker}\nModel: ${t.model}${code}\n${domains ? `The maker's site: ${domains.join(" or ")} (subdomains count)` : "Use the maker's own site."}${hint ? `\n${hint}` : ""}`;
}

/**
 * Asks Claude for the maker's official manual. `check` looks at each address Claude reports and says why it can't be
 * used, or null when it can; Claude hears why and may try another. Without one, an address only has to be https on the
 * maker's own site. Null when nothing usable was found. Throws only when the API itself fails, so a miss isn't cached
 * for an outage.
 */
export async function findManualAddress(
  client: Streamer, t: ManualTarget, opts: { signal?: AbortSignal; check?: (c: ManualCandidate) => Promise<string | null> } = {},
): Promise<ManualCandidate | null> {
  await loadSdk();
  const check = opts.check ?? (async (c: ManualCandidate) => addressProblem(t.maker, c.url));
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: manualQuestion(t) }];

  for (let round = 0; round < MAX_FIND_ROUNDS; round++) {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "low" },
      system: FINDER,
      tools: manualTools,
      messages,
      // If the model declines, the API answers with a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    }, { signal: opts.signal });
    for await (const _ of stream) { /* nothing streams to the person; wait for the whole message */ }
    let msg: Anthropic.Beta.BetaMessage;
    try { msg = await stream.finalMessage(); } catch (e) {
      if (sdkError(e, "APIError")) throw e;
      continue; // a tool input that couldn't be parsed, or a dropped connection: ask again
    }

    if (msg.stop_reason === "refusal") return null;
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (msg.stop_reason !== "tool_use" || uses.length === 0) return null;

    messages.push({ role: "assistant", content: msg.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const u of uses) {
      const fail = (content: string) => results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content });
      if (u.name !== "report_manual") { fail(`Unknown tool ${u.name}`); continue; }
      const input = (u.input ?? {}) as Record<string, unknown>;
      if (typeof input.found !== "boolean") { fail("found must be true or false."); continue; }
      if (!input.found) return null;
      if (typeof input.url !== "string" || input.url.length > 2048) { fail("url must be the PDF's address."); continue; }
      const candidate = { url: input.url.trim(), title: clip(input.title, 160) || `${t.maker} ${t.model} user manual` };
      const problem = await check(candidate);
      if (problem) { fail(`Rig can't use that address: ${problem} Find the PDF on ${t.maker}'s own site, or report found false.`); continue; }
      return candidate;
    }
    messages.push({ role: "user", content: results });
  }
  return null;
}
