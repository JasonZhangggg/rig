// The person's own Anthropic API key: Rig calls Claude straight from this device with it. The key comes from the host
// (Windows Credential Manager in the app, this browser on the website) and goes nowhere but Anthropic.

import { loadSdk, sdkError } from "./sdk";
import { AiUnavailable, type AiHost, type AiStatus } from "@rig/core";
import { answer, errorMessage, type Streamer } from "./chat";
import { chatContext } from "./context";
import { findManualAddress } from "./manuals";
import { findRequirements } from "./requirements";
import { readBoardLayout } from "./boardLayout";
import { readManualFacts } from "./manualFacts";
import type { AiDeps, Way } from "./engine";

/** What Rig needs of Anthropic's client: Claude's answers, and the models list to check a key with. */
export interface AnthropicClient extends Streamer {
  models: { list(params?: { limit?: number }): PromiseLike<unknown> };
}

/** Anthropic's own address, set here so no setting around the app can send the key anywhere else. */
const ANTHROPIC = "https://api.anthropic.com";

export const browserClient = async (apiKey: string): Promise<AnthropicClient> => new (await loadSdk())({ apiKey, baseURL: ANTHROPIC, dangerouslyAllowBrowser: true });

/** A key that checked out stays good this long before Rig asks Anthropic again. */
const GOOD_FOR_MS = 5 * 60_000;

const noKey = () => new AiUnavailable({ mode: "api-key", state: "no-key" }, "Add your Anthropic API key in Settings so Rig can answer.");

export function apiKeyWay(host: AiHost, deps: AiDeps): Way {
  const connect = deps.anthropic ?? browserClient;
  let checked: { key: string; at: number } | null = null;

  const client = async () => {
    const key = (await host.apiKey.get())?.trim();
    if (!key) throw noKey();
    return await connect(key);
  };
  /** The finders throw on Anthropic's errors; the person sees them in plain words. */
  const plain = async <T>(f: () => Promise<T>): Promise<T> => {
    try { return await f(); } catch (e) {
      if (e instanceof AiUnavailable || !sdkError(e, "APIError") || sdkError(e, "APIUserAbortError")) throw e;
      throw new Error(errorMessage(e));
    }
  };

  return {
    async status(): Promise<AiStatus> {
      const key = (await host.apiKey.get())?.trim();
      if (!key) return { mode: "api-key", state: "no-key" };
      const end = key.slice(-4);
      if (checked?.key === key && deps.now().getTime() - checked.at < GOOD_FOR_MS) return { mode: "api-key", state: "ready", end };
      try {
        await (await connect(key)).models.list({ limit: 1 });
      } catch (e) {
        checked = null;
        if (sdkError(e, "AuthenticationError") || sdkError(e, "PermissionDeniedError")) return { mode: "api-key", state: "bad-key", end, message: errorMessage(e) };
        if (sdkError(e, "APIError") && e.status !== undefined) return { mode: "api-key", state: "unreachable", end, message: errorMessage(e) };
        return { mode: "api-key", state: "unreachable", end, message: "Rig couldn't reach Anthropic to check your key. Check your internet connection. Your key is kept." };
      }
      checked = { key, at: deps.now().getTime() };
      return { mode: "api-key", state: "ready", end };
    },

    async ask(req, onEvent, signal, read) {
      const claude = await client();
      const made = await chatContext(req, deps.data(), deps.now(), read);
      if (typeof made === "string") { onEvent({ type: "error", message: made }); onEvent({ type: "done" }); return; }
      await answer(claude, made.ctx, made.turn, onEvent, signal);
    },

    async findManual(target, signal) {
      const claude = await client();
      return plain(() => findManualAddress(claude, target, { signal }));
    },

    async findRequirements(game, signal) {
      const claude = await client();
      const found = await plain(() => findRequirements(claude, game, deps.now(), signal));
      return found && { requirements: found.requirements, url: found.url };
    },

    async readBoardLayout(page, board, signal) {
      const claude = await client();
      return (await plain(() => readBoardLayout(claude, page, board, signal))).reading;
    },

    async readManualFacts(pages, board, signal) {
      const claude = await client();
      return (await plain(() => readManualFacts(claude, pages, board, signal))).reading;
    },
  };
}
