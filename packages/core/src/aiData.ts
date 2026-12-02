// What Rig's AI reads from Rig's own data while it answers. The AI runs on the person's device (ai.ts), so each client
// fills this from what it already has: CloudClient from the account, LocalClient from this PC and the account.

import type { ChatEvent } from "./client";
import type { ChatRequest } from "./api";
import type { ReadNow } from "./ai";
import type { Manual, ManualHit, ManualPage } from "./manuals";
import type { PC } from "./model";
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
  searchManuals(id: string, query: string, opts?: { manualId?: string; limit?: number }): Promise<ManualHit[]>;
  manualPage(id: string, mid: string, n: number): Promise<ManualPage | null>;
  /** The PC Rig runs on, for an AI app connected over MCP. Missing where Rig doesn't run on a PC. */
  here?(): Promise<AiHere | null>;
}

export interface AiHere {
  /** What an ask from Rig's own chat here would send, without its messages. */
  req: ChatRequest;
  read?: ReadNow;
  /** Does on this PC what a tool asked for that only the app here can (a custom log), and gives the event as it ended. */
  settle(e: ChatEvent): Promise<ChatEvent>;
}
