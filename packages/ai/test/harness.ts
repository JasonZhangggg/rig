// Rig's AI as a client uses it: createRigAi with the person's key (a pretend Claude), over one PC kept in memory.
import {
  buildPC, type AiData, type AiHost, type AiMode, type Change, type ChatEvent, type ChatMessage, type ChatRequest, type HistoryPoint, type Manual, type ManualPage, type PcRead, type PcReadResult,
  type PCEvent, type Recording, type RecordingInfo,
} from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import type { AnthropicClient } from "../src/apiKey";
import { createRigAi, type AiDeps } from "../src/engine";
import { fakeClaude, type FakeRound } from "../src/testing";

export type Said = Pick<ChatMessage, "from" | "text" | "seal">;

export const of = <T extends ChatEvent["type"]>(events: ChatEvent[], type: T) => events.filter((e): e is Extract<ChatEvent, { type: T }> => e.type === type);
export const said = (events: ChatEvent[]) => of(events, "text").map((e) => e.text).join("");
export const ask = (text: string): Said[] => [{ from: "you", text }];
export const lastToolResults = (seen: { messages: unknown[] }) => JSON.stringify(seen.messages.at(-1));

/** The demo tower, as the Rig app on it reads it. */
export async function atlas() {
  const link = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory };
}

/** A read manual and its pages. */
export type ReadManual = { manual: Manual; pages: ManualPage[] };

/**
 * Rig's data for one PC, kept in memory. A recording the AI starts waits for the PC, like one filed from the website.
 * Manual search finds the pages that hold every word asked for.
 */
export function memoryData(pc: Awaited<ReturnType<typeof atlas>>, recordings: Recording[] = [], manuals: ReadManual[] = [], more: { events?: PCEvent[]; changes?: Change[]; history?: HistoryPoint[] } = {}): AiData {
  const recs = [...recordings];
  const mine = (id: string) => id === pc.view.id;
  return {
    machine: async (id) => (mine(id) ? pc : null),
    events: async (id) => (mine(id) ? more.events ?? [] : []),
    changes: async (id) => (mine(id) ? more.changes ?? [] : []),
    recordings: async (id) => (mine(id) ? recs.map(({ samples: _s, events: _e, ...info }) => info) : []),
    recording: async (id, rid) => (mine(id) ? recs.find((r) => r.id === rid) ?? null : null),
    ...(more.history ? { history: async (id: string) => (mine(id) ? more.history! : []) } : {}),
    async record(id, req) {
      const busy = recs.find((r) => r.state === "pending" || r.state === "recording");
      if (busy) return { info: busy, created: false };
      const info: RecordingInfo = { ...req, pcId: id, state: "pending", intervalMs: 1000, sampleCount: 0, eventCount: 0 };
      recs.unshift({ ...info, samples: [], events: [] });
      return { info, created: true };
    },
    manuals: async (id) => (mine(id) ? manuals.map((m) => m.manual) : []),
    async searchManuals(id, query, opts) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return manuals.filter((m) => mine(id) && (!opts?.manualId || m.manual.id === opts.manualId)).flatMap(({ manual, pages }) => pages
        .filter((p) => words.every((w) => p.text.toLowerCase().includes(w)))
        .map((p) => ({ manualId: manual.id, title: manual.title, part: manual.part, page: p.n, snippet: p.text.slice(0, 200) })))
        .slice(0, opts?.limit ?? 10);
    },
    manualPage: async (id, mid, n) => (mine(id) ? manuals.find((m) => m.manual.id === mid)?.pages.find((p) => p.n === n) ?? null : null),
  };
}

export function host(over: Partial<AiHost> & { picked?: AiMode | null; key?: string | null } = {}): AiHost {
  const { picked = "api-key", key = "sk-ant-test-key-WXYZ", ...rest } = over;
  return { where: "desktop", mode: async () => picked, setMode: async () => {}, apiKey: { get: async () => key, set: async () => {} }, ...rest };
}

/** A pretend Anthropic client: Claude answers with `rounds`, and the key check passes unless `models` says otherwise. */
export function anthropic(rounds: FakeRound[], models: () => Promise<unknown> = async () => ({ data: [] })) {
  const fake = fakeClaude(rounds);
  return { ...fake, client: Object.assign(fake.client, { models: { list: models } }) as unknown as AnthropicClient };
}

/** Asks with the person's own key, from the Rig app on the PC (`live`) or from the website (`web`). */
export async function chatSetup(rounds: FakeRound[], o: { reply?: (r: PcRead) => PcReadResult; recordings?: Recording[]; manuals?: ReadManual[]; events?: PCEvent[]; changes?: Change[]; history?: HistoryPoint[]; deps?: Partial<AiDeps> } = {}) {
  const fake = anthropic(rounds);
  const pc = await atlas();
  const data = memoryData(pc, o.recordings, o.manuals, { events: o.events, changes: o.changes, history: o.history });
  const ai = createRigAi(host(), { data: () => data, now: () => new Date(), anthropic: () => fake.client, ...o.deps });
  const machineId = pc.view.id;
  /** Each batch of reads the PC was asked for. */
  const asked: PcRead[][] = [];
  const send = async (req: ChatRequest, reply?: (r: PcRead) => PcReadResult) => {
    const events: ChatEvent[] = [];
    const read = reply && (async (reads: PcRead[]) => { asked.push(reads); return reads.map(reply); });
    await ai.ask(req, (e) => { events.push(e); }, undefined, read);
    return events;
  };
  const answered = (r: PcRead): PcReadResult => ({ id: r.id, ok: true, text: "{}" });
  /** From the Rig app on the PC, which reads right away and can show command steps. `reads: false` is an app too old to read. */
  const live = (messages: Said[], extra: Partial<ChatRequest> & { reply?: (r: PcRead) => PcReadResult } = {}) => {
    const { reply = o.reply ?? answered, ...rest } = extra;
    const req: ChatRequest = { machineId, messages, view: pc.view, facts: pc.facts, reads: true, steps: true, chatId: "c1", ...rest };
    return send(req, req.reads ? reply : undefined);
  };
  /** From the website: the PC's last upload, no reads. */
  const web = (messages: Said[], extra: Partial<ChatRequest> = {}) => send({ machineId, messages, chatId: "c1", ...extra });
  return { ...fake, pc, data, ai, machineId, asked, live, web };
}
