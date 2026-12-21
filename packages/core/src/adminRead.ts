// Look with admin rights: a read Windows answers fully only with admin rights (its row in rules/commands.json says
// admin, like Get-WindowsOptionalFeature, dism /online /get-features or Get-Tpm). Reads run as the person, so Ask
// asks first: a green card in the chat says what the read looks at and that it changes nothing. Pressing Look brings
// Windows' own permission prompt; the helper then runs exactly that read with admin rights and its answer goes back to
// the chat like any read. It is never made without the press, in any mode.
//
// The helper holds the read under a nonce (read.admin.preview), Windows' prompt approves that nonce by the read's
// fingerprint (RigHelper.exe --approve-step, as for an admin change), and read.admin.run runs it once. The same tier 0
// check runs in the app, in the AI and in the helper (CommandCheck.ReadNeedsAdmin).

import { readNeedsAdmin } from "./check";

/** One ask on an answer: the read, what it looks at in Rig's words, and how it went. */
export interface AdminReadAsk {
  id: string;
  script: string;
  /** What each admin command in it reads, from its row, like "lists Windows features". */
  says: string[];
  state: "waiting" | "looking" | "done" | "declined" | "failed";
  error?: string;
}

export const ADMIN_READ_WORDS = {
  title: "Look with admin rights",
  changesNothing: "Changes nothing.",
  notNeeded: "This read doesn't need admin rights. Read it without admin.",
  declined: "The person chose not to look with admin rights, so Rig didn't read it. Answer from what you have, and say what the read would have shown.",
  promptNo: "Windows' permission prompt was answered No, so Rig didn't read it. Answer from what you have.",
  noAnswer: "Nobody pressed Look, so Rig didn't read it. Answer from what you have.",
  noPrompt: "This copy of Rig can't ask Windows for permission. Update Rig, then ask again.",
  oldHelper: "This PC's Rig helper can't look with admin rights yet. Update Rig.",
  ownChatOnly: "Looking with admin rights needs Rig's own Ask in the Rig app, where the person can approve it. Read it without admin, or answer from what you have.",
} as const;

/** How long a card waits for its press before the answer goes on without the read. */
export const ADMIN_READ_WAIT_MS = 10 * 60_000;

/** What a read looks at with admin rights, from the rows of its admin commands. */
export function adminReadSays(script: string): string[] {
  return [...new Set(readNeedsAdmin(script).map((c) => c.says.replace(/^[^:]*:\s*/, "").trim()).filter(Boolean))];
}

/** The card's line: "Reads which Windows features are on" style, from the rows. */
export function adminReadLine(says: string[]): string {
  const list = says.length ? says : ["reads what Windows shows only to administrators"];
  const first = list.join(", and ");
  return `${first[0].toUpperCase()}${first.slice(1)}.`;
}

/** The fingerprint of an admin read, the same as the helper's ReadStep: what Windows' prompt approves. */
export async function adminReadHash(script: string): Promise<string> {
  const bytes = new TextEncoder().encode(`rig-read-1\n${script}`);
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** An ask as it may be kept on a saved answer: anything malformed dropped. */
export function cleanAdminReads(raw: unknown): AdminReadAsk[] {
  if (!Array.isArray(raw)) return [];
  const states = ["waiting", "looking", "done", "declined", "failed"];
  return raw.flatMap((r): AdminReadAsk[] => {
    if (!r || typeof r !== "object") return [];
    const a = r as Record<string, unknown>;
    if (typeof a.id !== "string" || typeof a.script !== "string" || !states.includes(a.state as string)) return [];
    const says = Array.isArray(a.says) ? a.says.filter((x): x is string => typeof x === "string").slice(0, 6).map((x) => x.slice(0, 200)) : [];
    return [{ id: a.id.slice(0, 64), script: a.script.slice(0, 8000), says, state: a.state as AdminReadAsk["state"], ...(typeof a.error === "string" ? { error: a.error.slice(0, 300) } : {}) }];
  }).slice(0, 6);
}
