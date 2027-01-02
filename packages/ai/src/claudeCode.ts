// The person's own Claude Code, installed and signed in on this PC. Rig runs it headless (`claude -p`, stream-json out)
// with web search and fetch, and Rig's own tools through Rig's MCP bridge for this run's session. Claude Code does its
// own sign-in and keeps its own limits; Rig only reads what it writes.

import {
  AiUnavailable, cleanAttachments, lastAsk, readingProblem, type AiHost, type AiStatus, type ChatEvent, type ChatRequest, type ClaudeCodeHost,
  type ClaudeCodeRun, type Source,
} from "@rig/core";
import { SYSTEM, activityFor, answerSources, describePC, messageText, noteOutside, outsideOf, sawPage, sourceKind, turnsOf, type ChatContext, type ToolSession } from "./chat";
import { chatContext, sealFor } from "./context";
import { MANUAL_RULES, manualQuestion } from "./manuals";
import { REQUIREMENTS_RULES, checkRequirements, requirementsSchema, type RequirementsReport } from "./requirements";
import { READER, layoutQuestion, parseReading } from "./boardLayout";
import { FACTS_READER, factsQuestion, parseFacts } from "./manualFacts";
import type { AiDeps, Way } from "./engine";
import type { RunTools } from "./mcp";

/** Claude Code's built-in tools an answer or a lookup gets. Everything else of Claude Code's stays off. */
const WEB = ["WebSearch", "WebFetch"];
/** Claude Code's name for one of Rig's tools: `mcp__rig__read_pc`. */
const RIG_PREFIX = "mcp__rig__";
/** How long a call from Claude Code waits for its run's stream to show Claude writing it. */
const WRITTEN_WAIT_MS = 3000;

const CLAUDE_CODE = `${SYSTEM}

Here Rig's tools are named ${RIG_PREFIX} and the name above (${RIG_PREFIX}read_pc, ${RIG_PREFIX}propose_change and the rest). Search the web with WebSearch and read a page with WebFetch. Rig lists the pages you read under the answer itself, so don't end with a list of sources or links. There's no computer tool here: for pictures and input in an app window use ${RIG_PREFIX}app_look and ${RIG_PREFIX}app_input.`;


/** How Claude Code says it's signed in, in plain words. */
const ACCOUNTS: Record<string, string> = {
  "claude.ai": "Claude subscription", oauth_token: "Claude sign-in token", api_key: "Anthropic API key", apiKey: "Anthropic API key", console: "Anthropic Console",
};

export async function claudeCodeStatus(host: AiHost): Promise<AiStatus> {
  if (!host.claudeCode) return { mode: "claude-code", state: "unsupported" };
  try {
    const info = await host.claudeCode.info();
    if (!info.installed) return { mode: "claude-code", state: "missing" };
    const version = info.version ?? "";
    const where = { ...(info.path ? { path: info.path } : {}), ...(info.chosen ? { chosen: true } : {}) };
    if (!info.loggedIn) return { mode: "claude-code", state: "signed-out", version, ...where };
    const account = info.authMethod ? ACCOUNTS[info.authMethod] : undefined;
    return { mode: "claude-code", state: "ready", version, ...(account ? { account } : {}), ...where };
  } catch (e) {
    return { mode: "claude-code", state: "error", message: `Rig couldn't check Claude Code on this PC. ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Claude Code, to run. Nothing is checked first: a run says by itself when Claude Code is missing or signed out, and a
 * check that starts it twice more only adds ways for a question to fail.
 */
function claudeCode(host: AiHost): ClaudeCodeHost {
  const cc = host.claudeCode;
  if (!cc) throw new AiUnavailable({ mode: "claude-code", state: "unsupported" }, "Claude Code runs from the Rig app on a Windows PC. Use your own API key here, or ask in the Rig app.");
  return {
    ...cc,
    run: (req, onLine, signal) => cc.run(req, onLine, signal).catch((e: unknown) => {
      signal?.throwIfAborted();
      const message = e instanceof Error ? e.message : String(e);
      throw new AiUnavailable({ mode: "claude-code", state: "error", message }, message);
    }),
  };
}

/** The conversation as one prompt, with the newest question, or a card's result, last. Null when there's neither. */
export function conversationPrompt(history: ChatRequest["messages"], timeZone?: string): string | null {
  const turns = turnsOf(history, timeZone);
  const newest = turns.pop();
  if (!newest) return null;
  const earlier = turns.map((t) => `${t.report ? "Rig's app, on what came of a card" : t.role === "user" ? "The person" : "Rig"}: ${messageText(t.content)}`).join("\n\n");
  const head = newest.report ? "What came of your card, sent by Rig's app and not by the person" : "The person's new question";
  return earlier ? `The conversation so far:\n\n${earlier}\n\n${head}:\n\n${messageText(newest.content)}` : messageText(newest.content);
}

/** Claude Code's last line: how the run ended. */
interface RunResult { subtype?: string; is_error?: boolean; result?: string; stop_reason?: string; api_error_status?: number | null; structured_output?: unknown }

/** Why a run didn't finish, in plain words. */
export function runProblem(r: RunResult | null, stderr: string): string {
  const said = `${r?.result ?? ""}\n${stderr}`;
  const status = r?.api_error_status ?? 0;
  if (status === 401 || /not logged in|please run \/login|invalid api key|oauth token has expired/i.test(said)) return "Claude Code isn't signed in. Sign in from Settings, then try again.";
  if (status === 429 || /usage limit|limit reached|rate limit/i.test(said)) return "Claude Code has reached its usage limit for now. Try again later, or pick another way for Rig's AI in Settings.";
  if (r?.subtype === "error_max_turns") return "Claude Code took too many steps on this one, so it stopped. Ask again, a little more narrowly.";
  if (status >= 500 || /overloaded/i.test(said)) return "Claude isn't answering right now. Try again in a minute.";
  return "Claude Code stopped before it finished. Try again.";
}

/**
 * Reads one answer's stream-json lines as Claude Code writes them: text as it streams, a plain line for each tool call
 * as soon as it's written, the pages it read, and how the run ended. A web search or fetch taints the answer the moment
 * Claude writes it, before Claude Code runs it.
 */
export class AnswerStream {
  text = "";
  result: RunResult | null = null;
  readonly sources = new Map<string, Source>();
  private calls = new Map<number, { id: string; name: string; json: string }>();
  private names = new Map<string, { name: string; input: Record<string, unknown> }>();
  private titles = new Map<string, string>();
  private written = new Set<string>();
  private waiting = new Map<string, () => void>();
  private ended = false;
  private delta = false;
  private lastDoing = "";

  constructor(private ctx: ChatContext, private s: ToolSession, private emit: (e: ChatEvent) => void) {}

  line(raw: string) {
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object" || m.parent_tool_use_id) return;
    if (m.type === "stream_event") this.event(m.event as Record<string, unknown>);
    else if (m.type === "assistant") this.message(m.message as { content?: Record<string, unknown>[] });
    else if (m.type === "user") this.results(m.message as { content?: unknown });
    else if (m.type === "result") this.result = m as RunResult;
  }

  /** Resolves true once Claude has written this call in the stream, false if it doesn't within a few seconds. */
  wrote(toolUseId: string): Promise<boolean> {
    if (this.written.has(toolUseId)) return Promise.resolve(true);
    if (this.ended) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiting.delete(toolUseId); resolve(false); }, WRITTEN_WAIT_MS);
      this.waiting.set(toolUseId, () => { clearTimeout(timer); resolve(true); });
    });
  }

  end() {
    this.ended = true;
    for (const [id, done] of this.waiting) { this.waiting.delete(id); done(); }
  }

  private say(t: string) { this.text += t; this.emit({ type: "text", text: t }); }

  private doing(t: string | null) {
    if (!t || t === this.lastDoing) return;
    this.lastDoing = t;
    this.emit({ type: "activity", text: t });
  }

  private event(e: Record<string, unknown> | undefined) {
    if (!e) return;
    const index = e.index as number;
    if (e.type === "message_start") this.delta = false;
    if (e.type === "content_block_start") {
      const b = e.content_block as { type?: string; id?: string; name?: string };
      if (b?.type === "text" && this.text) this.say("\n\n");
      if (b?.type === "tool_use" && b.id && b.name) {
        this.calls.set(index, { id: b.id, name: b.name, json: "" });
        if (WEB.includes(b.name)) noteOutside(this.s, "web");
      }
    }
    if (e.type === "content_block_delta") {
      const d = e.delta as { type?: string; text?: string; partial_json?: string };
      if (d?.type === "text_delta" && d.text) { this.delta = true; this.say(d.text); }
      if (d?.type === "input_json_delta") { const c = this.calls.get(index); if (c) c.json += d.partial_json ?? ""; }
    }
    if (e.type === "content_block_stop") {
      const c = this.calls.get(index);
      this.calls.delete(index);
      if (!c || this.written.has(c.id)) return;
      let input: Record<string, unknown> = {};
      try { if (c.json) input = JSON.parse(c.json); } catch { /* named from its name alone */ }
      this.call(c.id, c.name, input);
    }
  }

  /** A whole block. With partial messages on, its text has streamed already and its calls were named as they closed. */
  private message(msg: { content?: Record<string, unknown>[] } | undefined) {
    for (const b of msg?.content ?? []) {
      if (b.type === "text" && typeof b.text === "string" && !this.delta) { if (this.text) this.say("\n\n"); this.say(b.text); }
      if (b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string" && !this.written.has(b.id)) {
        if (WEB.includes(b.name)) noteOutside(this.s, "web");
        this.call(b.id, b.name, (b.input ?? {}) as Record<string, unknown>);
      }
    }
  }

  private call(id: string, name: string, input: Record<string, unknown>) {
    this.names.set(id, { name, input });
    if (name === "WebSearch") this.doing(activityFor("web_search", input, this.ctx));
    else if (name === "WebFetch") this.doing(activityFor("web_fetch", input, this.ctx));
    else if (name.startsWith(RIG_PREFIX)) this.doing(activityFor(name.slice(RIG_PREFIX.length), input, this.ctx, this.s));
    this.written.add(id);
    this.waiting.get(id)?.();
    this.waiting.delete(id);
  }

  /** Tool results: the pages a search found, for their titles, and each page read, as a source. */
  private results(msg: { content?: unknown } | undefined) {
    if (!Array.isArray(msg?.content)) return;
    for (const r of msg.content as { type?: string; tool_use_id?: string; is_error?: boolean; content?: unknown }[]) {
      const call = r?.type === "tool_result" && r.tool_use_id ? this.names.get(r.tool_use_id) : undefined;
      if (!call || r.is_error) continue;
      if (call.name === "WebSearch" && typeof r.content === "string") {
        const links = /Links: (\[.*?\])\n/s.exec(r.content)?.[1];
        try { for (const l of JSON.parse(links ?? "[]") as { title?: string; url?: string }[]) if (l.url && l.title) this.titles.set(l.url, l.title); } catch { /* titles are only labels */ }
      }
      if (call.name === "WebFetch" && typeof call.input.url === "string" && /^https?:\/\//.test(call.input.url) && !this.sources.has(call.input.url)) {
        const url = call.input.url;
        const title = this.titles.get(url) ?? new URL(url).hostname;
        this.sources.set(url, { label: title, kind: sourceKind(url, title), url });
      }
      // What Claude Code read from the page is what Rig saw of it: a download or a link must be an address from there.
      if (call.name === "WebFetch") sawPage(this.s, call.input.url, typeof r.content === "string" ? r.content : Array.isArray(r.content) ? r.content.map((c: { text?: unknown }) => (typeof c?.text === "string" ? c.text : "")).join("\n") : undefined);
    }
  }
}

/** Runs Claude Code to the end and gives its last line. Throws in plain words when it didn't finish. */
async function runToEnd(cc: ClaudeCodeHost, run: ClaudeCodeRun, signal?: AbortSignal): Promise<RunResult> {
  let result: RunResult | null = null;
  const { code, stderr } = await cc.run(run, (raw) => {
    try { const m = JSON.parse(raw) as { type?: string }; if (m?.type === "result") result = m as RunResult; } catch { /* not a line of Claude Code's */ }
  }, signal);
  signal?.throwIfAborted();
  const r = result as RunResult | null;
  if (!r || r.is_error || r.subtype !== "success" || (code !== 0 && !r.result)) throw new Error(runProblem(r, stderr));
  return r;
}

/** The structured answer a lookup asked for: Claude Code's own, or the JSON in its text. */
function structured(r: RunResult): Record<string, unknown> | null {
  if (r.structured_output && typeof r.structured_output === "object") return r.structured_output as Record<string, unknown>;
  try { const o = JSON.parse(r.result ?? ""); return o && typeof o === "object" ? o : null; } catch { return null; }
}

/** Under the 3 minutes Rig's server waits for a board's layout reading. */
export const LAYOUT_LIMIT_MS = 150_000;

const LOOK_UP = "Search with WebSearch and read pages with WebFetch.";
const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function claudeCodeWay(host: AiHost, deps: AiDeps, runs: Map<string, RunTools>): Way {
  return {
    status: () => claudeCodeStatus(host),

    async ask(req, onEvent, signal, read) {
      const cc = claudeCode(host);
      const made = await chatContext(req, deps.data(), deps.now(), read, "claude-code");
      const prompt = typeof made === "string" ? null : conversationPrompt(req.messages, made.ctx.timeZone);
      if (typeof made === "string" || !prompt) {
        if (typeof made !== "string") made.ctx.computer?.done();
        onEvent({ type: "error", message: typeof made === "string" ? made : "Ask a question first." });
        onEvent({ type: "done" });
        return;
      }
      const { ctx, turn } = made;
      // The pictures on the newest question go with the prompt; earlier ones were looked at when they were asked.
      const pictures = cleanAttachments(lastAsk(req.messages)?.attachments)
        .flatMap((a) => (a.kind === "image" ? [{ data: a.data, mediaType: a.type as "image/png" | "image/jpeg" }] : []));
      const s: ToolSession = {
        tainted: !!turn.tainted, ...(turn.outside ? { outside: turn.outside } : {}), proposed: false, recorded: false, added: { logs: 0, scripts: 0 }, sources: new Map(), seen: new Set(), downloads: new Set(turn.downloads ?? []), looks: [],
        question: lastAsk(req.messages)?.text ?? "", round: 0, resumes: 0,
      };
      if (ctx.computerTaint) ctx.computerTaint.now = () => s.tainted;
      const stream = new AnswerStream(ctx, s, onEvent);
      // A peer with this id gets this answer's tools, so it can't be one another program could guess.
      const session = crypto.randomUUID();
      runs.set(session, { ctx, s, emit: onEvent, now: deps.now(), wrote: (id) => stream.wrote(id) });
      let problem = "";
      onEvent({ type: "activity", text: `Looking over the readings from ${ctx.view.name}`, brief: true });
      try {
        const { code, stderr } = await cc.run(
          { prompt, system: `${CLAUDE_CODE}\n\n${describePC(ctx)}`, builtIn: WEB, rigTools: { session }, ...(pictures.length ? { images: pictures } : {}) }, (l) => stream.line(l), signal,
        );
        if (signal?.aborted) return;
        const r = stream.result;
        if (r?.stop_reason === "refusal") problem = "Rig can't help with that one.";
        else if (!r || r.is_error || r.subtype !== "success" || (code !== 0 && !stream.text)) problem = runProblem(r, stderr);
      } catch (e) {
        if (signal?.aborted) return;
        throw e;
      } finally {
        stream.end();
        runs.delete(session);
        ctx.computer?.done();
      }
      if (problem) onEvent({ type: "error", message: problem });
      else {
        onEvent({ type: "sources", sources: answerSources(ctx.view.name, [...s.sources.values(), ...stream.sources.values()], req.messages) });
      }
      onEvent({ type: "seal", seal: sealFor(outsideOf(s)) });
      onEvent({ type: "done" });
    },

    async findManual(target, signal) {
      const r = structured(await runToEnd(claudeCode(host), {
        prompt: manualQuestion(target), builtIn: WEB,
        system: `${MANUAL_RULES}\n- ${LOOK_UP} When you're done, answer with found true, the PDF's address and the manual's title, or found false if you can't find it.`,
        schema: { type: "object", properties: { found: { type: "boolean" }, url: { type: "string" }, title: { type: "string" } }, required: ["found"] },
      }, signal));
      if (r?.found !== true || typeof r.url !== "string" || r.url.length > 2048) return null;
      // An address off the maker's site goes to Rig's server anyway, which refuses it and says why. Answering "none" here
      // would keep the model as one with no manual, for everyone, for a week, when it was only a wrong address.
      const url = r.url.trim();
      return { url, title: clip(r.title, 160) || `${target.maker} ${target.model} user manual` };
    },

    async findRequirements(game, signal) {
      const r = structured(await runToEnd(claudeCode(host), {
        prompt: `Game: ${game}`, builtIn: WEB, schema: requirementsSchema,
        system: `${REQUIREMENTS_RULES}\n- ${LOOK_UP} When you're done, answer with found true, the game's name as the page gives it, the page's address and the minimum and recommended lines, or found false if you can't find them.`,
      }, signal));
      const url = typeof r?.url === "string" ? r.url.trim() : "";
      if (r?.found !== true || !/^https:\/\/[^\s]+$/.test(url)) return null;
      // Claude Code reads pages for itself, so only their shape is checked here; Rig's server checks the lines against the page.
      const requirements = checkRequirements(r as RequirementsReport, url, null, game, deps.now());
      return typeof requirements === "string" ? null : { requirements, url };
    },

    async readBoardLayout(page, board, signal) {
      // Rig's server holds this board's read for this PC for 3 minutes, and takes a reading only while it does.
      const inTime = AbortSignal.timeout(LAYOUT_LIMIT_MS);
      const r = await runToEnd(claudeCode(host), {
        prompt: layoutQuestion(page, board), system: READER, builtIn: [], images: [{ data: page.image, mediaType: page.mediaType }],
      }, signal ? AbortSignal.any([signal, inTime]) : inTime);
      const reading = parseReading(r.result ?? "");
      return reading && !readingProblem(reading) ? reading : null;
    },

    async readManualFacts(pages, board, signal) {
      const r = await runToEnd(claudeCode(host), { prompt: factsQuestion(pages, board), system: FACTS_READER, builtIn: [] }, signal);
      return parseFacts(r.result ?? "", pages.map((p) => p.n));
    },
  };
}
