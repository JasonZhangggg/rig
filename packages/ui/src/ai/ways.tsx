// The three ways Rig's AI can run, in the words the picker, Settings and Ask use for them.

import type { AiHost, AiMode, AiStatus } from "@rig/core";

export interface Way {
  title: string;
  /** One plain line on where you ask. */
  line: string;
  /** The primary button that picks it. */
  use: string;
  /** Said in Settings while it's the way in use. */
  runs: string;
}

export const WAYS: Record<AiMode, Way> = {
  mcp: {
    title: "In your Claude app",
    line: "Ask in Claude Desktop or Claude Code, and approve changes here in Rig.",
    use: "Use my Claude app",
    runs: "Runs in your Claude app",
  },
  "claude-code": {
    title: "With Claude Code",
    line: "Ask here in Rig. Rig uses the Claude Code installed on this PC.",
    use: "Use Claude Code",
    runs: "Runs with Claude Code",
  },
  "api-key": {
    title: "With an API key",
    line: "Ask here in Rig, with your own Anthropic API key.",
    use: "Use my API key",
    runs: "Runs with your API key",
  },
};

/** Where you ask and what a way needs, as its row's grey line in the picker. */
export const COST: Record<AiMode, string> = {
  mcp: "Ask in the Claude app you already use. Needs a Claude plan.",
  "claude-code": "Ask here in Rig. Needs Claude Code on this PC and a Claude plan.",
  "api-key": "Ask here in Rig. Anthropic bills you for what you use.",
};
/** For someone with none of the three yet. */
export const CLAUDE_SIGN_UP = "https://claude.ai";
/** The way Rig suggests, first in the picker and what Continue picks when nothing is picked yet. */
export const RECOMMENDED: AiMode = "mcp";
/** The grey line of a way the website can't run. */
export const APP_ONLY = "Only in the Rig app on your Windows PC";

/** Which way answers, for the line on Ask. */
export const ANSWERING: Record<AiMode, string> = {
  mcp: "Answering in your Claude app",
  "claude-code": "Answering with Claude Code",
  "api-key": "Answering with your API key",
};

/** An AI app's own MCP name, as people know it. */
export const appName = (app?: string) => (!app ? "an AI app" : app === "claude-ai" ? "Claude Desktop" : app === "claude-code" ? "Claude Code" : app);

/** A list of names in words: "A", "A and B", "A, B and C". */
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export type Tone = "ok" | "warn" | "plain";

/**
 * Where a way stands, in two or three words beside its name. Null when there's nothing to say yet: a way nobody has
 * set up reads as just its name.
 */
export function statusNote(s: AiStatus | undefined): { text: string; tone: Tone } | null {
  if (!s || s.state === "unsupported") return null;
  switch (s.mode) {
    case "api-key":
      return s.state === "ready" ? { text: "Key works", tone: "ok" } : s.state === "bad-key" ? { text: "Key not accepted", tone: "warn" } : s.state === "unreachable" ? { text: "Couldn't check key", tone: "warn" } : null;
    case "claude-code":
      return s.state === "ready" ? { text: "Signed in", tone: "ok" } : s.state === "signed-out" ? { text: "Needs sign-in", tone: "plain" } : s.state === "missing" ? { text: "Not installed", tone: "plain" } : { text: "Not working", tone: "warn" };
    case "mcp":
      return s.state === "connected" ? { text: "Connected", tone: "ok" } : null;
  }
}

/** Where a way stands, as a sentence that says what to do next. */
export function statusLine(s: AiStatus): string {
  if (s.state === "unsupported") return "This runs from the Rig app on your Windows PC.";
  switch (s.mode) {
    case "api-key":
      return s.state === "ready" ? `Your key ending in ${s.end} works.`
        : s.state === "no-key" ? "Add your Anthropic API key, and Rig can answer."
        : s.state === "bad-key" ? "Anthropic didn't accept your API key. Check it, or add a new one."
        : "Rig couldn't reach Anthropic to check your key. Check your internet connection, then try again.";
    case "claude-code":
      return s.state === "ready" ? "Claude Code is ready."
        : s.state === "signed-out" ? "Claude Code is signed out. Sign in, and Rig can answer."
        : s.state === "missing" ? "Claude Code isn't installed on this PC yet."
        : `Claude Code didn't answer. ${s.message}`;
    case "mcp":
      return s.state === "connected" ? `Connected to ${and(s.apps.map(appName))}.` : "Waiting for your Claude app to connect.";
  }
}

/** Where the key is kept, in the words of the device Rig runs on. */
export function keyHome(where: AiHost["where"]): string {
  if (where === "desktop") return "Your key stays on this PC, in Windows Credential Manager, and goes only to Anthropic.";
  if (where === "web") return "Your key stays in this browser and goes only to Anthropic.";
  return "This is the demo, so the key stays in this browser and goes nowhere.";
}
