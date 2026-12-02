// The three ways Rig's AI can run, in the words the picker, Settings and Ask use for them.

import type { AiHost, AiMode, AiStatus } from "@rig/core";

export interface Way {
  title: string;
  /** One plain line on what it is. */
  line: string;
  /** The primary button that picks it. */
  use: string;
  /** Where you ask, what it costs, what it needs. */
  facts: [label: string, value: string][];
  /** Drawn in a 24 by 24 box. */
  icon: string;
}

export const WAYS: Record<AiMode, Way> = {
  mcp: {
    title: "In your Claude app",
    line: "Ask in Claude Desktop or Claude Code. Rig adds its tools there, and you approve changes here.",
    use: "Use my Claude app",
    facts: [["Where you ask", "In Claude"], ["What it costs", "Your Claude plan"], ["What it needs", "Claude Desktop or Claude Code"]],
    icon: "M4 6.5A2.5 2.5 0 0 1 6.5 4h4A2.5 2.5 0 0 1 13 6.5v4a2.5 2.5 0 0 1-2.5 2.5h-4A2.5 2.5 0 0 1 4 10.5zM11 13.5A2.5 2.5 0 0 1 13.5 11h4a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5h-4a2.5 2.5 0 0 1-2.5-2.5z",
  },
  "claude-code": {
    title: "With Claude Code",
    line: "Rig runs the Claude Code on this PC, signed in with your Claude account.",
    use: "Use Claude Code",
    facts: [["Where you ask", "In Rig"], ["What it costs", "Your Claude plan"], ["What it needs", "Claude Code, signed in"]],
    icon: "M3.5 5.5A1.5 1.5 0 0 1 5 4h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5zM7.5 9.5l3 2.5-3 2.5M12.5 15h4",
  },
  "api-key": {
    title: "With an API key",
    line: "Rig calls Claude with your own Anthropic API key, straight from this device.",
    use: "Use my API key",
    facts: [["Where you ask", "In Rig"], ["What it costs", "Pay as you go on your Anthropic account"], ["What it needs", "An Anthropic API key"]],
    icon: "M14.5 13.5a5 5 0 1 0-4.6-3L4 16.5V20h3.5v-2h2v-2h2l1.1-1.1a5 5 0 0 0 1.9.6zM16 7.5h.01",
  },
};

/** What runs on the person's AI, for Settings. */
export const AI_USES = ["Answers in Ask", "Finding your parts' manuals", "Checking a game's requirements", "Reading the board drawing in a manual"];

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

export type Tone = "ok" | "warn" | "info";

/** Where a way stands, in two or three words for a badge. */
export function statusChip(s: AiStatus | undefined): { text: string; tone: Tone } {
  if (!s) return { text: "Checking…", tone: "info" };
  if (s.state === "unsupported") return { text: "Rig app only", tone: "info" };
  switch (s.mode) {
    case "api-key":
      return s.state === "ready" ? { text: "Key works", tone: "ok" } : s.state === "no-key" ? { text: "No key yet", tone: "info" } : s.state === "bad-key" ? { text: "Key not accepted", tone: "warn" } : { text: "Couldn't check", tone: "warn" };
    case "claude-code":
      return s.state === "ready" ? { text: "Ready", tone: "ok" } : s.state === "signed-out" ? { text: "Signed out", tone: "warn" } : s.state === "missing" ? { text: "Not installed", tone: "warn" } : { text: "Not working", tone: "warn" };
    case "mcp":
      return s.state === "connected" ? { text: "Connected", tone: "ok" } : { text: "Waiting for Claude", tone: "info" };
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
  if (where === "desktop") return "Your key stays on this PC, in Windows Credential Manager. Rig sends it only to Anthropic, and what you use is billed to your Anthropic account.";
  if (where === "web") return "Your key stays in this browser. Rig sends it only to Anthropic, and what you use is billed to your Anthropic account.";
  return "This is the demo, so the key stays in this browser and goes nowhere. In the Rig app it stays on your PC and goes only to Anthropic.";
}

export function WayIcon({ mode }: { mode: AiMode }) {
  return (
    <svg className="ai-way-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={WAYS[mode].icon} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
