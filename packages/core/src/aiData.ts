// What Rig's AI reads from Rig's own data while it answers. The AI runs on the person's device (ai.ts), so each client
// fills this from what it already has: CloudClient from the account, LocalClient from this PC and the account.

import type { Change, ChatEvent, ChatMessage } from "./client";
import type { ChatRequest } from "./api";
import { AiUnavailable, type ReadNow, type RigAi } from "./ai";
import { cleanAskContext } from "./askContext";
import type { ComputerCaller, ComputerHost } from "./computer";
import type { Manual, ManualHit, ManualPage } from "./manuals";
import type { PC } from "./model";
import type { ComputerHost } from "./computer";
import type { ChatWho } from "./computerGate";
import type { PCEvent, Recording, RecordingInfo, RecordingRequest } from "./recordings";
import type { Inventory, SystemFacts } from "./telemetry";

export interface AiData {
  /** The PC as Rig last read or uploaded it, with its settings and parts. Null when Rig hasn't seen it. */
  machine(id: string): Promise<{ view: PC; facts: SystemFacts | null; inventory: Inventory | null } | null>;
  /** Windows events, newest first. */
  events(id: string): Promise<PCEvent[]>;
  /** Recordings without their data, newest first. */
  recordings(id: string): Promise<RecordingInfo[]>;
  recording(id: string, rid: string): Promise<Recording | null>;
  /** Starts a recording the AI asked for, or gives the one already waiting or running (`created` false). */
  record(id: string, req: RecordingRequest): Promise<{ info: RecordingInfo; created: boolean }>;
  manuals(id: string): Promise<Manual[]>;
  /** The changes Rig made on the PC, newest first. */
  changes?(id: string): Promise<Change[]>;
  searchManuals(id: string, query: string, opts?: { manualId?: string; limit?: number }): Promise<ManualHit[]>;
  manualPage(id: string, mid: string, n: number): Promise<ManualPage | null>;
  /** The PC's app windows, gated for this caller. Missing, or null, where Rig can't drive apps (the website, an old helper). */
  computer?(caller: ComputerCaller): ComputerHost | null;
  /** The PC Rig runs on, for an AI app connected over MCP. Missing where Rig doesn't run on a PC. */
  here?(): Promise<AiHere | null>;
  /**
   * Computer use for one answer: looking and acting in this PC's windows through the app's gate. Call `done` when the
   * answer ends. Missing where Rig can't drive apps.
   */
  computer?(who: ChatWho): ComputerHost & { done(): void };
}

export interface AiHere {
  /** What an ask from Rig's own chat here would send, without its messages. */
  req: ChatRequest;
  read?: ReadNow;
  /** Does on this PC what a tool asked for that only the app here can (a custom log), and gives the event as it ended. */
  settle(e: ChatEvent): Promise<ChatEvent>;
}

/** What an ask sends Rig's AI: the conversation, and from the Rig app on the PC its live view (`live`). */
export function chatRequest(machineId: string, history: ChatMessage[], live?: Omit<ChatRequest, "machineId" | "messages">): ChatRequest {
  const messages = history.map(({ from, text, seal, context }) => {
    const about = from === "you" ? cleanAskContext(context) : [];
    return { from, text, ...(seal ? { seal } : {}), ...(about.length ? { context: about } : {}) };
  });
  const chatId = history.find((m) => m.from === "you")?.id;
  return { machineId, messages, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(chatId ? { chatId } : {}), ...live };
}

/** Shown when Rig's AI hasn't been set up on this device. */
export const noAiText = "Choose how Rig's AI runs in Settings, then try again.";

/** Asks the person's AI. Never throws: when it can't run, the answer is one plain error. */
export async function askAi(ai: RigAi | undefined, req: ChatRequest, onEvent: (e: ChatEvent) => void, signal?: AbortSignal, read?: ReadNow): Promise<void> {
  try {
    if (!ai) throw new AiUnavailable({ mode: null }, noAiText);
    await ai.ask(req, onEvent, signal, read);
  } catch (e) {
    if (signal?.aborted) return;
    onEvent({ type: "error", message: e instanceof AiUnavailable ? e.message : "Something went wrong while answering. Try again, and if it happens again, start a new chat." });
    onEvent({ type: "done" });
  }
}

/** Runs one of the AI's lookups. When it can't run, throws an Error with plain words for the screen. */
export async function lookUp<T>(ai: RigAi | undefined, f: (ai: RigAi) => Promise<T>): Promise<T> {
  if (!ai) throw new Error(noAiText);
  try { return await f(ai); } catch (e) {
    throw e instanceof AiUnavailable ? new Error(e.message) : e;
  }
}
