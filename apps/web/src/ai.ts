// How Rig's AI runs on the website. Only the person's own API key works here: Claude Code and MCP need the Rig app on
// their Windows PC. The pick and the key stay in this browser and the key goes nowhere but Anthropic.

import { createRigAi } from "@rig/ai";
import { isAiMode, type AiData, type AiHost } from "@rig/core";

const MODE = "rig.ai.mode";
const KEY = "rig.ai.key";

function kept(name: string): string | null {
  try { return localStorage.getItem(name); } catch { return null; }
}
function keep(name: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(name); else localStorage.setItem(name, value); } catch { /* a browser that keeps nothing asks again next time */ }
}

export const webAiHost: AiHost = {
  where: "web",
  mode: async () => {
    const v = kept(MODE);
    return isAiMode(v) && v === "api-key" ? v : null;
  },
  setMode: async (mode) => keep(MODE, mode),
  apiKey: { get: async () => kept(KEY), set: async (key) => keep(KEY, key) },
};

export const webAi = (data: () => AiData) => ({ host: webAiHost, ai: createRigAi(webAiHost, { data, now: () => new Date() }) });
