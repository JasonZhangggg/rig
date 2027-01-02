// The Rig server's HTTP API, shared by the website, the desktop app and the
// server so all three agree on paths and payloads.

import type { Change, ChatEvent, ChatMessage } from "./client";
import type { CardReport } from "./cardReport";
import type { Game, HistoryPoint, PC } from "./model";
import type { BoardLayout, LayoutReading } from "./boardLayout";
import type { Manual, ManualDiagram, ManualPage, ManualTarget } from "./manuals";
import type { PCEvent, RecordingRequest } from "./recordings";
import type { ProbeStatus } from "./probes";
import type { Watch } from "./watches";
import type { PcReadResult } from "./reads";
import { fixSteps } from "./change";
import type { Inventory, SystemFacts } from "./telemetry";
import type { Identity } from "./view";
import type { GameRequirements } from "./canItRun";

/** What the desktop app uploads for its PC every few minutes and after a change. */
/**
 * One upload from the desktop app. The parts marked "left out when unchanged" are sent only when they differ from what
 * the account took last time, so most uploads are the live view and a few new points. The server asks for everything
 * (409, SYNC_SEND_ALL) when it has no copy of the PC to keep them from.
 */
export interface MachineSync {
  at: string;
  view: PC;
  /** Left out when unchanged. */
  inventory?: Inventory;
  /** Left out when unchanged. */
  facts?: SystemFacts;
  /** Hourly points since the last upload (the server keeps 30 days). */
  history: HistoryPoint[];
  /** The newest 200 changes, so the web shows the same log. Left out when unchanged. */
  changes?: Change[];
  /** Left out when unchanged. */
  games?: Game[];
  /** Name, color and dust-clean date, with when they last changed here. */
  identity: Identity;
  identityAt?: string;
  /** Windows events from the last 30 days, newest first. Left out when unchanged, and missing from apps that don't read them yet. */
  events?: PCEvent[];
}

/** The status of a sync that left parts out for a PC the account has no copy of: send them all. */
export const SYNC_SEND_ALL = 409;

/** Reply to a sync: the account's identity for this PC, which wins when it was changed on the web later. */
export interface SyncReply {
  identity: Identity;
  identityAt?: string;
  /** The server keeps the parts' facts (view.units) an upload leaves out. Missing on servers from before it did: they go up every time. */
  keepsUnits?: true;
  /** Recordings asked for on the web that this PC should start, and ones it should stop. */
  recordings?: { start: RecordingRequest[]; stop: string[] };
}

/** GET /api/config: what this server has turned on. */
export interface ServerConfig { google: boolean; chat: boolean }

/** Body of POST /api/chat. The desktop sends its live view; the web sends only the id. */
/** A card's result as the AI gets it. */
export type SentReport = Pick<CardReport, "text" | "last" | "outside">;

export interface ChatRequest {
  machineId: string;
  /**
   * `note`: what an answer of Rig's showed besides its words, and what came of it, in Rig's own words (chatNotes.ts).
   * `report`: on a message Rig sent in the person's place, what came of a card (cardReport.ts).
   */
  messages: (Pick<ChatMessage, "from" | "text" | "seal" | "context" | "attachments" | "at"> & { note?: string; report?: SentReport })[];
  view?: PC;
  facts?: SystemFacts;
  /** The person's time zone, like "Europe/Berlin", so Rig can say when to check back. */
  tz?: string;
  /** The desktop's custom logs, when its background recorder is on. Missing means the chat can't set them up from here. */
  probes?: ProbeStatus[];
  /** What the desktop watches for on the PC. Missing means the chat can't set up a watch from here. */
  watches?: Watch[];
  /** The desktop can run live reads through its helper (the `reads` event). */
  reads?: boolean;
  /** The desktop can show and run command steps on proposals. Apps before them read only `calls`. */
  steps?: boolean;
  /** The desktop can show recipe steps. Apps before them get the command a recipe compiles to. */
  recipes?: boolean;
  /** The desktop can run "Test my PC" tests from a card in the chat. */
  tests?: boolean;
  /** The desktop can show plan cards: several steps in a row, a restart and a check after it. */
  plans?: boolean;
  /** The PC's latest test results, newest first, in Rig's own words (pcTest.ts resultLine). */
  testResults?: { at: number; line: string }[];
  /** Which conversation this is: the id of its first question. The server binds each answer's seal to it. */
  chatId?: string;
  /**
   * The addresses of the download steps on this chat's cards, from the app's own record of the chat: an installer step may
   * start only a file one of them keeps (`fromDownload`).
   */
  downloads?: string[];
  /** Going on with an answer after its reads: the `resume` from the `reads` event, and what each read found. */
  resume?: string;
  results?: PcReadResult[];
}

export const paths = {
  me: "/me",
  exportData: "/me/export",
  machines: "/machines",
  machine: (id: string) => `/machines/${encodeURIComponent(id)}`,
  history: (id: string, range: string) => `/machines/${encodeURIComponent(id)}/history?range=${range}`,
  changes: (id: string) => `/machines/${encodeURIComponent(id)}/changes`,
  games: (id: string) => `/machines/${encodeURIComponent(id)}/games`,
  upgrades: (id: string) => `/machines/${encodeURIComponent(id)}/upgrades`,
  shop: (id: string) => `/machines/${encodeURIComponent(id)}/shop`,
  sync: (id: string) => `/machines/${encodeURIComponent(id)}/sync`,
  events: (id: string) => `/machines/${encodeURIComponent(id)}/events`,
  recordings: (id: string) => `/machines/${encodeURIComponent(id)}/recordings`,
  recording: (id: string, rid: string) => `/machines/${encodeURIComponent(id)}/recordings/${encodeURIComponent(rid)}`,
  recordingStop: (id: string, rid: string) => `/machines/${encodeURIComponent(id)}/recordings/${encodeURIComponent(rid)}/stop`,
  manuals: (id: string) => `/machines/${encodeURIComponent(id)}/manuals`,
  manualFind: (id: string) => `/machines/${encodeURIComponent(id)}/manuals/find`,
  manualSearch: (id: string, q: string, manualId?: string, limit?: number) => `/machines/${encodeURIComponent(id)}/manuals/search?q=${encodeURIComponent(q)}${manualId ? `&manual=${encodeURIComponent(manualId)}` : ""}${limit ? `&limit=${limit}` : ""}`,
  manual: (id: string, mid: string) => `/machines/${encodeURIComponent(id)}/manuals/${encodeURIComponent(mid)}`,
  manualPdf: (id: string, mid: string) => `/machines/${encodeURIComponent(id)}/manuals/${encodeURIComponent(mid)}/pdf`,
  manualPages: (id: string, mid: string) => `/machines/${encodeURIComponent(id)}/manuals/${encodeURIComponent(mid)}/pages`,
  manualPage: (id: string, mid: string, n: number) => `/machines/${encodeURIComponent(id)}/manuals/${encodeURIComponent(mid)}/pages/${n}`,
  boardLayout: (id: string, maker: string, model: string) => `/machines/${encodeURIComponent(id)}/board-layout?maker=${encodeURIComponent(maker)}&model=${encodeURIComponent(model)}`,
  manualLayout: (id: string, mid: string) => `/machines/${encodeURIComponent(id)}/manuals/${encodeURIComponent(mid)}/layout`,
  gameRequirements: "/games/requirements",
  chat: "/chat",
  config: "/config",
  // Better Auth
  signInEmail: "/auth/sign-in/email",
  signUpEmail: "/auth/sign-up/email",
  signInSocial: "/auth/sign-in/social",
  signOut: "/auth/sign-out",
  deviceCode: "/auth/device/code",
  deviceToken: "/auth/device/token",
  deviceCheck: (code: string) => `/auth/device?user_code=${encodeURIComponent(code)}`,
  deviceApprove: "/auth/device/approve",
  deviceDeny: "/auth/device/deny",
} as const;

/**
 * Rig's server never calls Claude. The person's own AI looks things up on their device (see ai.ts), and the server checks
 * what it found before keeping it, because what it keeps is shared between accounts.
 *
 * A game's requirements (needs an account; shared between accounts):
 * - POST   gameRequirements           body GameRequirementsRequest -> GameRequirementsReply. Without `found`: what's kept
 *                                     for the game, or `lookup` when the device should look. With `found`: the server reads
 *                                     the page itself, keeps only lines that are on it, and answers what it kept.
 *
 * Manuals on the server (all need an account, and the PC must be on it):
 * - GET    manuals(id)                -> Manual[]
 * - POST   manualFind(id)             body FindManualRequest -> FindManualReply. Without `found`: a manual already known for
 *                                     the part, or `lookup`. With `found`: the server checks the address is the maker's own
 *                                     and really a PDF, then adds it (null and `problem` when it isn't). With `given`, the
 *                                     address is one the person pasted, kept for this PC only.
 * - POST   manuals(id)                body AddManualRequest -> Manual (a file the person added; no PDF is sent)
 * - GET    manualPdf(id, mid)         -> the PDF bytes, fetched from the maker's address on the manual (404 for an added file)
 * - PUT    manualPages(id, mid)       body SaveManualPagesRequest -> Manual
 * - GET    manualPage(id, mid, n)     -> ManualPage (404 when not read)
 * - GET    manualSearch(id, q, mid?)  -> ManualHit[]
 * - DELETE manual(id, mid)            -> 204
 * - GET    boardLayout(id, maker, model) -> BoardLayoutReply (the board model's shared layout, read once for everyone)
 * - POST   manualLayout(id, mid)      body SaveLayoutRequest -> BoardLayoutReply. Without `reading`: claims the read
 *                                     ("reading" when another PC has it, "done" when it's read, otherwise `read` true, meaning
 *                                     this device reads it now). With `reading`: the server checks its shape and keeps it.
 *
 * - POST   chat                       Old apps only: answers with one error event saying to update Rig.
 */
export interface GameRequirementsRequest { game: string; found?: { url: string; requirements: GameRequirements } | null }
export interface GameRequirementsReply { requirements: GameRequirements | null; lookup?: true }
/**
 * given: the person pasted `found` themselves. It's checked the same way (the maker's own site, really a PDF) and added for
 * this PC even when another manual is known for the model, but it isn't shared with other accounts.
 */
export interface FindManualRequest { target: ManualTarget; found?: { url: string; title: string } | null; given?: true }
/** problem: why the address in `found` couldn't be used, in words for the person. */
export interface FindManualReply { manual: Manual | null; lookup?: true; problem?: string }
export interface SaveLayoutRequest { page: number; reading?: LayoutReading | null }

export interface AddManualRequest { target: ManualTarget; name: string; bytes: number }
export interface SaveManualPagesRequest { pages: ManualPage[]; diagrams: ManualDiagram[] }

/** Where a board model's layout stands: read (with it), being read by another PC, failed, or never tried. */
export interface BoardLayoutReply {
  status: "done" | "reading" | "failed" | "none";
  layout?: BoardLayout;
  /** This device claimed the read: read the page with the person's AI and send the reading. */
  read?: true;
}
/** The manual's layout page as a picture, rendered by the app, with that page's and the next page's text. */
export interface ReadLayoutRequest { page: number; image: string; mediaType: "image/png" | "image/jpeg"; width: number; height: number; text?: string }

/** Body of DELETE /api/me. The person types this word to confirm. */
export interface DeleteAccountRequest { confirm: typeof DELETE_WORD }
export const DELETE_WORD = "DELETE";

/** The desktop app's client id for the device sign-in flow. */
export const desktopClientId = "rig-desktop";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Reads a server-sent event stream of ChatEvents. */
export async function readChatStream(res: Response, onEvent: (e: ChatEvent) => void): Promise<void> {
  if (!res.ok || !res.body) throw new ApiError(res.status, await errorText(res));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let cut: number;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = frame.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data) continue;
      const e = olderProposal(JSON.parse(data) as ChatEvent);
      onEvent(e);
      if (e.type === "done") return;
    }
  }
}

/** A server from before steps sends a proposal's fixes only as `calls`. */
function olderProposal(e: ChatEvent): ChatEvent {
  if (e.type !== "proposal" || Array.isArray(e.proposal.steps) || !Array.isArray(e.proposal.calls)) return e;
  return { ...e, proposal: { ...e.proposal, steps: fixSteps(e.proposal.calls), tier: e.proposal.tier ?? 1 } };
}

/** Shown when the request never reached the server. */
export const unreachableText = "Rig can't reach its server. Check your internet connection and try again.";
/** Shown when the server failed without saying why. */
export const serverDownText = "Rig's server isn't answering right now. Try again in a minute.";

/** Shown when a web page came back where the server's data should be, so Rig is pointed at the wrong address. */
export const wrongServerText = "Rig got a web page back instead of its server's answer, so this copy of Rig points at the wrong address. Install the latest version of Rig and try again.";

/** Reads a JSON body, or says plainly that the answer wasn't from Rig's server. */
export async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try { return JSON.parse(text) as T; } catch { throw new ApiError(res.status, wrongServerText); }
}

export async function errorText(res: Response): Promise<string> {
  const fallback = res.status >= 500 ? serverDownText : res.statusText || `Error ${res.status}`;
  try {
    const body = await res.json() as { message?: string; error?: string };
    return body.message ?? body.error ?? fallback;
  } catch { return fallback; }
}
