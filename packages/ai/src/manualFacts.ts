// Reads a motherboard manual's spec and slot pages once per manual, for the facts Upgrades and the part pages
// quote: the most memory it takes, the order to fill its slots, its M.2 slots and what each shares, its fan headers'
// current and BIOS Flashback. Text only, at most three pages of it, and each fact comes back with the page that says
// it; @rig/core keeps only facts on a page that was sent.

import type Anthropic from "@anthropic-ai/sdk";
import { cleanFacts, type FactsReading, type ManualPage } from "@rig/core";
import { loadSdk, sdkError } from "./sdk";
import { MODEL, type Streamer } from "./chat";

export const FACTS_READER = `You read motherboard manual pages for Rig, a PC helper app, and pull out a few facts. Each page's text starts with its page number.

Answer with compact JSON only, no spaces or line breaks. Give each fact as [value, page], where page is the number of the page that says it. Leave out any fact the pages don't state plainly; never guess.
{"maxMemoryGb":[192,3],"memoryOrder":[["A2","B2","A1","B1"],7],"m2Slots":[[["M2_1","cpu",[]],["M2_3","chipset",["PCI_E2"]]],8],"fanHeaders":[[["CPU_FAN1",2],["PUMP_FAN1",3]],10],"flashback":[true,3]}

maxMemoryGb: the most memory the board takes, in GB.
memoryOrder: every memory slot on the board, in the order the manual fills them (one stick goes in the first, two in the first two), named like A2.
m2Slots: every M.2 slot that takes a drive, each once, as [name as printed, "cpu" or "chipset" or "", names of what it shares lanes or bandwidth with, as printed, like "PCI_E2" or "SATA5"]. Leave out a slot for a Wi-Fi or Bluetooth card (Key E).
fanHeaders: every fan or pump header as [name as printed, rated current in amps].
flashback: true if the board can update its BIOS from a USB stick without a processor (BIOS Flashback, Q-Flash Plus, Flashback button).`;

export interface FactsRead {
  reading: FactsReading | null;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

/** What the reader is told: the board, then each page's text after its number. */
export function factsQuestion(pages: ManualPage[], board: { maker: string; model: string }): string {
  return `Board: ${board.maker} ${board.model}\n\n${pages.map((p) => `Page ${p.n}:\n${p.text}`).join("\n\n")}`;
}

/** The first {...} in the answer, kept only where it holds up against the pages sent. */
export function parseFacts(text: string, sent: number[]): FactsReading | null {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return cleanFacts(JSON.parse(text.slice(start, end + 1)), sent); } catch { return null; }
}

/**
 * One read of the pages. Throws only when the API itself fails, so an outage isn't kept as a board with no facts.
 */
export async function readManualFacts(client: Streamer, pages: ManualPage[], board: { maker: string; model: string }, signal?: AbortSignal): Promise<FactsRead> {
  await loadSdk();
  const t0 = Date.now();
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system: FACTS_READER,
    messages: [{ role: "user", content: factsQuestion(pages, board) }],
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  }, { signal });
  for await (const _ of stream) { /* wait for the whole answer */ }
  let msg: Anthropic.Beta.BetaMessage;
  try { msg = await stream.finalMessage(); } catch (e) {
    if (sdkError(e, "APIError")) throw e;
    return { reading: null, inputTokens: 0, outputTokens: 0, ms: Date.now() - t0 };
  }
  const usage = (msg as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
  const cost = { inputTokens: usage?.input_tokens ?? 0, outputTokens: usage?.output_tokens ?? 0, ms: Date.now() - t0 };
  if (msg.stop_reason === "refusal") return { reading: null, ...cost };
  const text = msg.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
  return { reading: parseFacts(text, pages.map((p) => p.n)), ...cost };
}
