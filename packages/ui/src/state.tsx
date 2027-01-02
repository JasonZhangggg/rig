import { Calm } from "./calm";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AppLink, RecorderLink } from "@rig/core";
import { applyAppearance, defaultAppearance, onSystemTheme, parseAppearance, systemDark, type Appearance } from "./appearance";
import { aiStore, type AiLink } from "./ai/store";
import { goBack, keptTab, replaceHash, startNav } from "./nav";
import { openDetail } from "./components/DetailSheet";
import { applyWord, appliedCount, stale, stepHeadline, undoneLine, waitingOn } from "./components/change";
import { APP_OPENED, planActions, planCanUndo, type PlanAct } from "./planActions";
import { AiUnavailable, alertRules, cardReport, type CardReport, reportLine, stepStand, formatTemp, machineWord, checkStep, helperStep, isExtra, livePoint, liveSpec, RESTART_WORDS, RECOVERY_WORDS, isTempUnit, tempsInText, stepsTitle, type TempFormat, type TempUnit, type Account, type AlertKind, type Change, type AskContext, cleanAskContext, cleanAttachments, type Attachment, type ChatMessage, type ChatStore, type ChatSummary, type ChatWords, CHATS_KEEP, chatTitle, kvChats, type DiffRow, type HistoryPoint, type PC, type StillPC, type Range, type RecordingInfo, type RigClient, type Route, type Step, type StepOutcome, type UndoReply, type OpenRevert, type Proposal, type RestartState, resumeDue } from "@rig/core";

export const routes: Route[] = ["overview", "pc", "chat", "changes", "tune", "windows", "upgrades", "games", "history", "logs", "recorded", "events", "running", "performance", "manuals", "safety", "devices", "sleep", "apps", "test", "web", "signin", "settings"];

/** What the app around the screens can do beyond the client. The desktop app passes these; the website passes none. */
export interface AppHost {
  /** Start Rig when the person signs in to Windows. */
  autostart?: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
  /** The Rig server this app signs in to, shown in Settings. */
  server?: string;
  /** Rig's background recorder, turned on and off in Settings. Windows only. */
  recorder?: Pick<RecorderLink, "status" | "set" | "probes" | "approveAdmin">;
  /** The id of the PC this app runs on, so the background log and the close warning show only for it. */
  thisPC?: () => string;
  /**
   * Closing Rig's window. `onRequest` hears first of each close that quits Rig, each one that hides it behind its icon,
   * and of Quit Rig (`why`), and returns true to keep the window open; `close` quits anyway. `keep` is there where Rig
   * can go on with its window closed.
   */
  closing?: { onRequest(ask: (why: CloseWhy) => boolean): () => void; close(): Promise<void>; keep?: KeepWatch };
  /** Opens the folder with Rig's debug log. */
  openLogs?: () => Promise<void>;
  /** Rig's own updates: checked quietly in the background, installed only when the person picks Update. */
  updates?: UpdatesHost;
  /** Rig's AI, run the way the person picks on this device. Without it the screens use the client alone and never ask. */
  ai?: AiLink;
  /** Tells the person something while Rig's window isn't in front: a Windows notification, and for something that `waits` on them the taskbar button flashes too. */
  tell?: (n: { title: string; body: string; waits?: boolean }) => void;
  /** Takes one key for Rig, wherever the person is, until `off`. Null when Windows won't give it. */
  stopKey?: (pressed: () => void) => Promise<{ keys: string; off(): void } | null>;
  /** Opens the folder a download step kept its file in, by the address it came from: Rig works out the place itself, never from the chat's words. Desktop only. */
  openDownload?: (url: string) => Promise<void>;
  /** The maker's own site in a window inside Rig, for a manual Rig couldn't fetch by itself. */
  makerSite?: MakerSiteHost;
}

/**
 * Opens `href` in Rig's window for a maker's site, in place of any earlier one; only `domains` load there. Each PDF
 * the person opens or downloads from those domains comes to `onPdf` instead. Returns a function that closes it.
 */
export interface MakerSiteHost {
  open(href: string, domains: string[], title: string, onPdf: (url: string) => void): Promise<() => void>;
}

/** Why the window is about to go: a close that quits, a close that hides it behind the icon, or Quit Rig. */
export type CloseWhy = "close" | "hide" | "quit";

/** What closing Rig's window does: go on behind an icon by the clock, or quit. Null until the person has said. */
export type KeepChoice = "watch" | "quit" | null;

/** Rig going on with its window closed: readings and alerts stay on, behind an icon by the clock. */
export interface KeepWatch {
  get(): KeepChoice;
  /** Whether Rig can watch now: it's reading this PC, with admin rights. While it can't, closing the window quits. */
  able(): boolean;
  /** Calls back when the choice changes; returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  set(choice: "watch" | "quit"): Promise<void>;
  /** Hides the window behind the icon now. */
  tuck(): Promise<void>;
  /** Whether quitting has something to ask first, so Quit Rig on the icon shows the window for it. */
  hold(on: boolean): void;
  /** Shows the window, for something that needs the person. */
  show(): void;
  /** Quits Rig, asking first where there's something to ask. */
  quit(): Promise<void>;
}

const noChoice = () => null;
const never = () => () => {};
/** What closing the window does, kept current. Null where the person hasn't said, and where Rig can't go on without it. */
export function useKeepChoice(host: AppHost): KeepChoice {
  const k = host.closing?.keep;
  return useSyncExternalStore(k?.subscribe ?? never, k?.get ?? noChoice);
}

/** Where Rig's own update stands. */
export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current"; checkedAt: number }
  | { kind: "ready"; version: string; checkedAt: number }
  | { kind: "installing"; version: string }
  | { kind: "failed"; step: "check" | "install"; error: string; version?: string };

export interface UpdatesHost {
  get(): UpdateState;
  /** Calls back whenever the state changes; returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  check(): Promise<void>;
  /** Downloads and installs the version that's ready. Rig closes while the installer runs. */
  install(): Promise<void>;
}

const idle: UpdateState = { kind: "idle" };
const noUpdates: UpdatesHost = { get: () => idle, subscribe: () => () => {}, check: async () => {}, install: async () => {} };

/** The update state, kept current. Idle when the app has no updater (the website, the demo). */
export function useUpdates(host: AppHost): UpdateState {
  const u = host.updates ?? noUpdates;
  return useSyncExternalStore(u.subscribe, u.get);
}

/** The review sheet shown before any change is made. */
export interface Review {
  title: string;
  body: string;
  rows: DiffRow[];
  steps: Step[];
  cta: string;
  by: "you" | "rig";
  why?: string;
  /** The chat proposal this review came from, so its card can show the result. */
  proposalId?: string;
  busy?: boolean;
  error?: string;
}

/** A note at the bottom of the window. One with `error` stays until it's dismissed, so a failure isn't missed. */
/**
 * `id` is new for every toast, so one that replaces another comes in as a new card. `ms` is how long it stays while
 * nobody is reading it; an error has none and stays until Dismiss.
 */
export interface ToastState { id: number; msg: string; undo?: string; error?: boolean; ms?: number }

/** Where the person was in Rig when they went to Ask. */
export interface AskFrom { route: Route; sub: string | null; selected: string | null }

/** What's typed and attached in a chat's message box, kept while the person looks at something else. */
export interface Draft { q: string; files: Attachment[] }

/** How a question goes out. */
interface SendOpts {
  /** Messages it takes the place of: a failed question and its answer, or everything after a question asked again. */
  drop?: string[];
  /** Starts a new chat for it. */
  fresh?: boolean;
  about?: AskContext[];
  attached?: Attachment[];
  /** Without opening Ask, for one that waited its turn. */
  quiet?: boolean;
  /** What a change card came to, sent in the person's place. */
  report?: CardReport;
}

/** A question typed while Rig was answering: it goes out once that answer is done, in the chat it was typed in. */
export interface NextQuestion { q: string; about?: AskContext[]; attachments?: Attachment[]; /** `chatKey` of that chat. */ chat: string; /** The person stopped the answer it waited for, so it goes back to the box, never out by itself. */ held?: boolean }

/** The key of the chat on screen: its saved id, its first message's before that, or "new" for one with nothing in it. */
export const chatKey = (d: Pick<Data, "chat" | "chatId">) => d.chatId ?? d.chat[0]?.id ?? "new";

export interface UI {
  route: Route;
  /** What's open on the page, from the address after its slash: a game, a Settings section. */
  sub: string | null;
  pcId: string | null;
  exploded: boolean;
  selected: string | null;
  tab: string;
  /** The kind of part open on My PC's Upgrades tab, or the person's list. */
  shopCat: string | null;
  range: Range;
  review: Review | null;
  toast: ToastState | null;
  palette: boolean;
  /** The "Is it my PC or my internet?" check is open (components/NetCheck.tsx). */
  netCheck: boolean;
  /** Share a report is open (components/ShareReport.tsx). */
  shareReport: boolean;
  /** "Why is it slow or loud?" is open (components/SlowLoud.tsx). */
  slowLoud: boolean;
  /** The app whose row Right now opens, by its key, when a cause in Slow or loud pointed at it. */
  runningApp: string | null;
  /** "Can it run a game?" is open, with the game it was opened for ("" for none yet) (components/CanItRun.tsx). */
  canRun: string | null;
  /** The startup apps dialog is open. */
  startupApps: boolean;
  sideMini: boolean;
  /** Ask is open beside the page (components/AskPanel.tsx): a question asked from a page answers there, not on the Ask page. */
  askPanel: boolean;
  /** The page the person came to the Ask page from. The panel is beside its page, so it needs none. */
  askFrom: AskFrom | null;
  /** The page the message box no longer offers to ask about: its question went out, or the person took it off. */
  askAboutDone: string | null;
  /** The past chat (its `chatKey`) opened to read while questions go to the person's Claude app: Ask shows it rather than "Ask in Claude". */
  reading: string | null;
  /** Counts the questions asked from a page, so the Ask panel moves the keyboard in for each one and for nothing else. */
  asked: number;
  /**
   * Where Performance opens next: a part over a stretch, from "See it over the day" or a mark on a Home chart, or the exact
   * stretch an answer cites, with a marker at `at`. `day` is the local midnight of the day the mark was on. Taken once
   * it opens.
   */
  logsAt: { part: string; span: "1h" | "day" | "week"; day?: number } | { part?: string; span: "stretch"; from: number; to: number; at?: number } | null;
  /** The Windows event Events shows next, scrolled to and opened. Taken once Events opens. */
  eventAt: { t: number; source: string; id: number } | null;
  /** The change Changes opens next. Taken once Changes opens. */
  changeAt: string | null;
  /** The recording open on Performance or Problems. */
  recordingId: string | null;
  /** Temperatures on screen, saved on this device. */
  tempUnit: TempUnit;
}

export interface Data {
  account: Account | null;
  pcs: PC[];
  pc: PC | null;
  changes: Change[];
  /** Whether `changes` has been read, so an empty list isn't taken for a PC nothing was changed on. */
  changesRead: "reading" | "read" | "failed";
  /** Goes up each time a change is made or undone on the PC, whether or not the list could be read: what pages read from it is out of date. */
  changed: number;
  chat: ChatMessage[];
  /** The PC the chat on screen is about, which a new PC's first draw can be ahead of. */
  chatFor: string | null;
  /** The saved id of the chat on screen, once it's saved. */
  chatId: string | null;
  /** The PC's past chats, the one used most recently first. */
  chats: ChatSummary[];
  /** Whether `chats` has been read, so the start screen waits rather than show one thing and then another. */
  chatsRead: boolean;
  answering: boolean;
  /** The conversation Rig is still answering in while the person reads another. Saved once it's done. */
  away: { chat: ChatMessage[]; chatId: string | null } | null;
  /** The question that goes out when this answer is done. */
  next: NextQuestion | null;
  /** An answer that finished while the person was elsewhere, until its chat is on screen. */
  answered: { id: string; title: string; /** It broke off, so there's nothing new to read. */ failed?: boolean } | null;
  /** The on-screen PC's recordings, newest first, kept live. */
  recordings: RecordingInfo[];
  /** Changes made on the on-screen PC that you haven't seen: not made in this window, and since you last opened Changes. */
  unseenChanges: number;
  /** The on-screen PC's readings as they came in, oldest first, for the live charts: the last hour, thinned past ten minutes. */
  live: LivePoint[];
  /** Changes Claude proposed from the person's own Claude app (MCP), as they stand here, by proposal id. */
  claude: Record<string, Proposal>;
  /** The restart into firmware setup offered on the board's BIOS tab, kept here so leaving the tab keeps its Cancel. */
  biosRestart: RestartState;
  /** The restart into Windows' recovery options offered on the Safety tab, kept here for the same reason. */
  recoveryRestart: RestartState;
}

/** The key firmwareRestart takes for the BIOS tab's own restart, in place of a chat message's id. */
export const BIOS_TAB = "bios-tab";
/** The key firmwareRestart takes for the Safety tab's restart into recovery options: the restartToRecovery op. */
export const RECOVERY_TAB = "recovery-tab";

/** A live reading of the whole PC: its main readings as a history point, and every sensor's value by id. */
export type LivePoint = HistoryPoint & { vals: Record<string, number> };

/** How far back the live readings reach: an hour, from the moment Rig opened. */
export const LIVE_KEEP_MS = 60 * 60_000;
/** Every reading is kept this long. Past it, one every two seconds is: an hour's chart draws one point every nine. */
const LIVE_ALL_MS = 10 * 60_000, LIVE_APART_MS = 1_900;

/**
 * The live readings with the PC's newest one added. Kept from the moment the PC is on screen, not from when a page that
 * charts them opens, so the charts are full the first time you look. The same list when nothing new came in.
 */
export function withLive(prev: LivePoint[], pc: PC): LivePoint[] {
  if (!pc.online || !pc.parts) return prev;
  const t = pc.seenAt ? Date.parse(pc.seenAt) : Date.now();
  if (!Number.isFinite(t) || prev[prev.length - 1]?.t === t) return prev;
  const vals: Record<string, number> = {};
  // Only the ones the live charts draw: an hour of the rest would be kept for nothing.
  for (const r of pc.readings ?? []) if (r.value != null && !isExtra(r)) vals[r.id] = r.value;
  const from = t - LIVE_KEEP_MS, all = t - LIVE_ALL_MS;
  const keep: LivePoint[] = [];
  // What a clock set back leaves ahead of now goes.
  for (const p of prev) if (p.t >= from && p.t < t && (p.t >= all || !keep.length || p.t - keep[keep.length - 1].t >= LIVE_APART_MS)) keep.push(p);
  keep.push({ ...livePoint(pc, t), vals });
  return keep;
}

/** The kind of PC this device last showed, so "Reading your laptop…" is right before the first read. */
const KIND_KEY = "rig.kind";

const storage = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
  remove(k: string) { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } },
};

/** Past chats in this browser, for the website: the desktop app keeps them in its own store on the PC. */
const browserChats = (): ChatStore => kvChats({
  get: async <T,>(k: string) => { try { return JSON.parse(storage.get(`rig.${k}`) ?? "null") as T | null; } catch { return null; } },
  // Throws when the browser is full, so a chat it couldn't keep isn't listed as kept.
  set: async (k, v) => { if (v == null) storage.remove(`rig.${k}`); else localStorage.setItem(`rig.${k}`, JSON.stringify(v)); },
});

/** The list of changes, read again after something was done. It isn't compared with the last one: a client may hand back the same objects, changed. */
const withChanges = (d: Data, changes: Change[]): Data => ({ ...d, changes, changesRead: "read", changed: d.changed + 1 });

/**
 * What you've seen of one PC's changes, kept on this device: the newest change there was when you last opened Changes,
 * and the changes made in this window since then. You approved those yourself, so they never count as new.
 */
interface SeenChanges { at: string; ids: string[] }
const seenKey = (pcId: string) => `rig.changesSeen.${pcId}`;
const time = (iso: string) => Date.parse(iso) || 0;
const newestAt = (list: Change[]) => list.reduce((at, c) => (time(c.at) > time(at) ? c.at : at), new Date(0).toISOString());
function readSeen(pcId: string): SeenChanges | null {
  try {
    const s = JSON.parse(storage.get(seenKey(pcId)) ?? "null");
    return s && typeof s.at === "string" && Array.isArray(s.ids) ? { at: s.at, ids: s.ids.filter((x: unknown) => typeof x === "string") } : null;
  } catch { return null; }
}
const unseenOf = (list: Change[], s: SeenChanges) => list.filter((c) => time(c.at) > time(s.at) && !s.ids.includes(c.id)).length;

/** The pages where a recording opens in place. */
const logRoutes: Route[] = ["logs", "recorded", "events"];

/**
 * The page in the address, and what's open on it after a slash: a part ("#pc/gpu"), a game ("#games/cyberpunk-2077"),
 * a recording ("#recorded/<id>", "#events/<id>") or a Settings section ("#settings/ai"). Each is a step of its own, so
 * Back goes to the page it was opened from.
 */
function routeFromHash(hash = location.hash): Route {
  const h = hash.replace("#", "").split("/")[0] as Route;
  return routes.includes(h) ? h : "overview";
}
/** What's open on the page, after the slash in the address. */
function subFromHash(hash = location.hash): string | null {
  const m = /^#[^/]+\/(.+)$/.exec(hash);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
/** The recording open on one of them, as its address names it. */
const recordingFromHash = (hash = location.hash) => (logRoutes.includes(routeFromHash(hash)) ? subFromHash(hash) : null);
/** The part in the address, as "#pc/gpu" names it. */
const partFromHash = (hash = location.hash) => /^#pc\/(.+)$/.exec(hash)?.[1] ?? null;

/** An answer that took longer than this tells the person it's ready, when Rig isn't in front. */
const TELL_AFTER_MS = 20_000;

const uid = () => Math.random().toString(36).slice(2, 10);

export interface Ctx {
  client: RigClient;
  host: AppHost;
  ui: UI;
  data: Data;
  /** The PC on screen. Pages only render once it has loaded. */
  pc: PC;
  set: (patch: Partial<UI> | ((u: UI) => Partial<UI>)) => void;
  go: (r: Route) => void;
  toast: (msg: string, undo?: string) => void;
  /**
   * Sends a question. Asked from any page but Ask, Ask opens beside the page and answers there. `fresh` starts a new
   * chat for it first, the way a finding does, so it isn't added to an unrelated one.
   * `about` is what the person was looking at, by Rig's own ids: it rides with the question and shows as chips over it.
   */
  /** `attachments`: pictures and files the person attached in the message box, read there once. */
  ask: (q: string, opts?: { fresh?: boolean; about?: AskContext[]; attachments?: Attachment[] }) => void;
  /** Stops the answer Rig is writing. What it wrote so far stays, and the next question can go at once. */
  stopAnswer: () => void;
  /** Stops everything Rig does by itself, for when its window hides: the answer, using an app, and the steps Auto still had to make. A change already started goes on. */
  stopAll: () => void;
  /** Asks an answer's question again, in place of the question and that answer. Does nothing while Rig is answering. */
  retry: (messageId: string) => void;
  /** Sends a question again in other words, in place of it and everything after it. Changes already made stay made. */
  resend: (messageId: string, text: string) => void;
  /** Keeps a question to send once Rig is done answering. */
  askNext: (q: string, opts?: { about?: AskContext[]; attachments?: Attachment[] }) => void;
  /** Takes that question back, for the message box. */
  takeNext: () => void;
  /** What's in each chat's message box, by PC and `chatKey`. */
  drafts: Map<string, Draft>;
  /** Starts a fresh conversation. The one on screen is already saved, or is once Rig is done answering in it. */
  clearChat: () => void;
  /** Opens a past chat to read or go on with. An answer under way goes on in its own chat. */
  openChat: (id: string) => Promise<void>;
  renameChat: (id: string, title: string) => Promise<void>;
  /** Deletes a past chat from this device. Deleting the one on screen starts a fresh one. */
  deleteChat: (id: string) => Promise<void>;
  /** Every past chat with what was said in it, newest first, for search. */
  chatWords: () => Promise<ChatWords[]>;
  /** Opens the review sheet with the current values filled in. Nothing changes until the person confirms. */
  review: (steps: Step[], meta: { title?: string; body?: string; cta?: string; by: "you" | "rig"; why?: string; proposalId?: string }) => Promise<void>;
  confirmReview: () => Promise<void>;
  declineProposal: (proposalId: string) => void;
  /** The one way a card reads, applies or undoes a command step. Rig's own fixes go through `review`. */
  commandStep: (proposalId: string, index: number, act: "read" | "apply" | "undo" | "forceUndo") => Promise<void>;
  /** Leaves out the command step that's next, so the ones after it can run. */
  skipStep: (proposalId: string, index: number) => void;
  /** Undoes every command step the card made, newest first, up to the first that can't be put back. */
  undoCard: (proposalId: string) => Promise<void>;
  /** The person approved a script Rig proposed. Runs as admin only after Windows' own prompt. Never called by the chat. */
  approveScript: (messageId: string) => Promise<void>;
  /** The one way a plan card reads, applies, checks, goes on after the restart or undoes its steps. Each change step still goes the way it would alone. */
  plan: (messageId: string, act: PlanAct) => Promise<void>;
  /** The button under firmware setup steps, on the board's BIOS tab (BIOS_TAB), or the Safety tab's restart into recovery options (RECOVERY_TAB): read, restart in a minute (after Windows' own prompt), or cancel that restart. Takes nothing from the chat. */
  firmwareRestart: (messageId: string, act: "read" | "apply" | "cancel" | "reset") => Promise<void>;
  declineScript: (messageId: string) => void;
  toggleChange: (id: string) => Promise<void>;
  /** The protections that are off for now because of a change here, after asking the helper which are back on. */
  openReverts: () => Promise<OpenRevert[]>;
  /** Reads the PC's changes again, after a step a page applied on its own card. */
  refreshChanges: () => Promise<void>;
  pickPC: (id: string) => void;
  /** Starts recording readings on the PC. Nothing changes there, so there's no review. */
  startRecording: (minutes: number, reason: string) => Promise<void>;
  stopRecording: (id: string) => Promise<void>;
  openRecording: (id: string | null) => void;
  /** Opens the place in Rig an answer's source links to (appLink). Never a web address. */
  openLink: (link: AppLink) => void;
}

/** What the screens can do: everything in Ctx but the PC, its data and the screen state. The same functions for as long as the PC on screen is. */
export type Actions = Omit<Ctx, "ui" | "data" | "pc">;

const AppCtx = createContext<Ctx | null>(null);
const ActionsCtx = createContext<Actions | null>(null);
const UICtx = createContext<UI | null>(null);
const StoreCtx = createContext<Store | null>(null);

/** Everything, kept current. A screen that reads it draws again on every reading (every second): use the hooks below where it needn't. */
export const useApp = () => useContext(AppCtx)!;
/** What the screens can do. Never changes while the same PC is on screen, so it doesn't draw a screen again by itself. */
export const useActions = () => useContext(ActionsCtx)!;
/** The screen state (page, tab, what's open). Changes only when the person does something. */
export const useUI = () => useContext(UICtx)!;

interface Store { get(): Ctx; subscribe(fn: () => void): () => void }

/** True when two values are the same, or objects or arrays with the same entries. */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Part of the app's state, drawn again only when that part changes (compared entry by entry), not on every reading.
 * Pick what the screen shows, like `(c) => c.pc.name` or `(c) => [c.pc.id, c.data.account] as const`.
 */
export function useAppSelector<T>(pick: (c: Ctx) => T, equal: (a: T, b: T) => boolean = shallowEqual): T {
  const store = useContext(StoreCtx)!;
  const last = useRef<{ value: T } | null>(null);
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const read = useCallback(() => {
    const next = pickRef.current(store.get());
    if (last.current && equal(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  }, [store, equal]);
  return useSyncExternalStore(store.subscribe, read, read);
}

/** "laptop" on a laptop, "PC" otherwise: the noun for the machine on screen (core's machineWord). */
export const useMachineWord = () => useAppSelector((c) => machineWord(c.pc.kind));

/** Reads the newest state when called, as in a click, without drawing the screen again on every reading. */
export function useLatest(): () => Ctx {
  const store = useContext(StoreCtx)!;
  return store.get;
}

/** Some of the app's data, like `useData("chat", "answering")`, drawn again only when one of those changes. */
export function useData<K extends keyof Ctx["data"]>(...keys: K[]): Pick<Ctx["data"], K> {
  return useAppSelector((c) => {
    const out = {} as Pick<Ctx["data"], K>;
    for (const k of keys) out[k] = c.data[k];
    return out;
  });
}

export type { StillPC };

const stillCache = new WeakMap<PC, StillPC>();
let lastStill: StillPC | null = null;
export function stillOf(pc: PC): StillPC {
  const hit = stillCache.get(pc);
  if (hit) return hit;
  const { health: _h, seenAt: _s, lastSync: _l, online: _o, stats: _st, breakdown: _b, fans: _f, alerts: _a, readings: _r, otherReadings: _or, drives: _d, battery: _bt, parts, ...rest } = pc;
  const still: StillPC = { ...rest };
  if (parts) {
    still.parts = {};
    for (const [k, { temp: _t, tempMax: _m, load: _lo, clock: _c, fan: _fa, warn: _w, ...part }] of Object.entries(parts)) still.parts[k] = { ...part, specs: part.specs.filter((row) => !liveSpec(row)) };
  }
  const kept = keepUnchanged(lastStill?.id === pc.id ? lastStill : null, still);
  lastStill = kept;
  stillCache.set(pc, kept);
  return kept;
}

/** The on-screen PC for a screen that shows none of its live readings, drawn again only when its name, parts or issues change. */
export function useStillPC(): StillPC {
  return useAppSelector((c) => stillOf(c.pc), Object.is);
}

/**
 * The new reading of a PC with every part that didn't change kept as the same object as before, so a screen that picks an unchanged
 * part (its issues, its storage, a part's name) isn't drawn again. Only plain data, as the PC is.
 */
export function keepUnchanged<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next) || !prev || !next || typeof prev !== "object" || typeof next !== "object") return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const out = next.map((x, i) => keepUnchanged(prev[i], x));
    return (out.length === prev.length && out.every((x, i) => x === prev[i]) ? prev : out) as T;
  }
  if (Array.isArray(prev)) return next;
  // A Map or a Set keeps what's in it out of reach of its keys, so two of them would always look the same.
  if (Object.getPrototypeOf(next) !== Object.prototype) return next;
  const p = prev as Record<string, unknown>, n = next as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let same = Object.keys(p).length === Object.keys(n).length;
  for (const k of Object.keys(n)) {
    out[k] = keepUnchanged(p[k], n[k]);
    if (out[k] !== p[k]) same = false;
  }
  return (same ? prev : out) as T;
}

/** The temperature unit picked on this device, for code outside the screens such as notifications. */
export function storedTempUnit(): TempUnit {
  const u = storage.get("rig.tempUnit");
  return isTempUnit(u) ? u : "c";
}

/** The viewer's temperature unit. Outside the app (as in a test of one card) it's °C. */
export const useTempUnit = (): TempUnit => useContext(UICtx)?.tempUnit ?? "c";

/** Formats a Celsius temperature in the viewer's unit. */
export function useTemp() {
  const unit = useTempUnit();
  return useCallback((celsius: number | null | undefined, opts?: TempFormat) => formatTemp(celsius, unit, opts), [unit]);
}

/** Rewrites the °C figures in a sentence from the PC, like a finding's title, into the viewer's unit. */
export function useTempText() {
  const unit = useTempUnit();
  return useCallback((text: string) => tempsInText(text, unit), [unit]);
}

/** What shows before a PC is on screen: still reading, no PCs, or the list couldn't be read (with a way to try again). */
export type Pending = "loading" | "empty" | "error";

const noHost: AppHost = {};

/** How long the first read may take before Rig says it's stuck. It keeps waiting behind the message, and carries on if the read finishes. */
export const STALL_MS = 45_000;

export function AppProvider({ client, host = noHost, children, fallback, stallMs = STALL_MS }: { client: RigClient; host?: AppHost; children: ReactNode; fallback: (state: Pending, retry: () => void, reason: string | null, word: "PC" | "laptop") => ReactNode; stallMs?: number }) {
  const [ui, setUI] = useState<UI>(() => (startNav(), {
    route: routeFromHash(), sub: subFromHash(), selected: partFromHash(),
    pcId: storage.get("rig.pc"),
    exploded: false, tab: "live", shopCat: null, range: "7d",
    review: null, toast: null, palette: false, slowLoud: false, runningApp: null, netCheck: false, shareReport: false, canRun: null, startupApps: false, logsAt: null, eventAt: null, changeAt: null, sideMini: storage.get("rig.sideMini") === "1", askPanel: false, askFrom: null, askAboutDone: null, reading: null, asked: 0, recordingId: recordingFromHash(),
    tempUnit: storedTempUnit(),
  }));
  const [data, setData] = useState<Data>({ account: null, pcs: [], pc: null, changes: [], changesRead: "reading", changed: 0, chat: [], chatFor: null, chatId: null, chats: [], chatsRead: false, answering: false, away: null, next: null, answered: null, recordings: [], unseenChanges: 0, live: [], claude: {}, biosRestart: {}, recoveryRestart: {} });
  const [loaded, setLoaded] = useState(false);
  /** Why the first read failed or stalled, or null while it hasn't. */
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const set = useCallback((patch: Partial<UI> | ((u: UI) => Partial<UI>)) => {
    setUI((u) => ({ ...u, ...(typeof patch === "function" ? patch(u) : patch) }));
  }, []);

  // Account and the list of PCs
  useEffect(() => {
    let live = true;
    const stalled = setTimeout(() => {
      if (!live) return;
      const step = client.loadingStep?.();
      setFailed(step ? `It's been stuck ${step} for a while.` : "It's taking longer than it should.");
      setLoaded(true);
    }, stallMs);
    Promise.all([client.account(), client.machines()]).then(([account, pcs]) => {
      if (!live) return;
      setData((d) => ({ ...d, account, pcs }));
      setUI((u) => ({ ...u, pcId: pcs.some((p) => p.id === u.pcId && p.parts) ? u.pcId : pcs.find((p) => p.parts)?.id ?? null }));
      setFailed(null);
      setLoaded(true);
    }).catch((e: unknown) => {
      if (live) { setFailed(e instanceof Error && e.message ? e.message : "Something went wrong."); setLoaded(true); }
    }).finally(() => clearTimeout(stalled));
    return () => { live = false; clearTimeout(stalled); };
  }, [client, attempt, stallMs]);

  /**
   * The chosen PC's first read of its changes and the ids in it. Any other change that turns up later was made in this
   * window. Null until that read; `shown` once the list on screen is that read or newer.
   */
  const firstRead = useRef<{ list: Change[]; known: Set<string>; shown?: true } | null>(null);

  /** Where past chats are kept: the app's own store on the PC, or this browser. */
  const chatStore = useMemo(() => client.chatStore ?? browserChats(), [client]);

  // Live view of the chosen PC, its changes and a fresh chat
  useEffect(() => {
    if (!ui.pcId) return;
    storage.set("rig.pc", ui.pcId);
    const id = ui.pcId;
    firstRead.current = null;
    setData((d) => ({ ...d, pc: d.pcs.find((p) => p.id === id && p.parts) ?? null, changes: [], changesRead: "reading", chat: client.conversation?.(id) ?? [], chatFor: id, chatId: null, chats: [], chatsRead: false, away: null, next: null, answered: null, recordings: [], unseenChanges: 0, live: [], biosRestart: {}, recoveryRestart: {} }));
    setUI((u) => ({ ...u, recordingId: null }));
    const calm = new Calm();
    const stop = client.watch(id, (next) => {
      const said = next.readings && next.seenAt && client.traces?.(next.id) ? { ...next, readings: calm.of(next.readings, Date.parse(next.seenAt)) } : next;
      setData((d) => {
      const pc = keepUnchanged(d.pc?.id === next.id ? d.pc : null, said);
      const live = next.id === id ? withLive(d.live, next) : d.live;
      if (pc === d.pc && live === d.live) return d;
      return { ...d, pc, live, pcs: pc === d.pc ? d.pcs : d.pcs.map((p) => (p.id === pc.id ? pc : p)) };
      });
    });
    const stopRecordings = client.watchRecordings(id, (recordings) => setData((d) => ({ ...d, recordings })));
    let live = true;
    chatStore.list(id).catch(() => []).then((chats) => { if (live) setData((d) => ({ ...d, chats, chatsRead: true })); });
    client.changes(id).then((changes) => { if (!live) return; firstRead.current = { list: changes, known: new Set(changes.map((c) => c.id)) }; setData((d) => ({ ...d, changes, changesRead: "read" })); }).catch(() => { if (live) setData((d) => ({ ...d, changesRead: "failed" })); });
    return () => { live = false; stop(); stopRecordings(); };
  }, [client, chatStore, ui.pcId]);

  // A plan that restarted the PC goes on once Windows has started again: the chat opens at it, and the plan card goes on
  // from where it stopped. Only the newest few chats are looked at, from the store the desktop keeps them in.
  useEffect(() => {
    if (!ui.pcId || !client.bootedAt || !client.caps.applyChanges) return;
    const id = ui.pcId;
    let live = true;
    void (async () => {
      const list = await chatStore.list(id).catch(() => []);
      for (const c of list.slice(0, 5)) {
        const saved = await chatStore.get(id, c.id).catch(() => null);
        const waiting = saved?.messages.find((x) => x.plan?.status === "restarting")?.plan;
        if (!saved || !waiting) continue;
        const booted = await client.bootedAt!(id).catch(() => null);
        if (!live || !resumeDue(waiting, booted, APP_OPENED)) return;
        savedChat.current = saved.messages;
        setData((d) => (d.chatFor !== id || d.answering ? d : { ...d, chat: saved.messages, chatId: saved.id }));
        if (!uiNow.current.askPanel && location.hash !== "#chat") location.hash = "chat";
        // Windows may have started Rig behind its icon, and the plan's next steps are the person's to approve.
        host.closing?.keep?.show();
        return;
      }
    })();
    return () => { live = false; };
  }, [client, chatStore, host, ui.pcId]);

  // The Changes badge counts only what you haven't seen, and opening Changes clears it.
  const onChanges = ui.route === "changes";
  useEffect(() => {
    const id = ui.pcId, read = firstRead.current, list = data.changes;
    if (!id || !read) return;
    if (!read.shown) { if (list !== read.list) return; read.shown = true; }
    const { known } = read;
    // The first time, everything already there is old news.
    let seen = readSeen(id) ?? { at: newestAt(list), ids: [] };
    if (onChanges) seen = { at: newestAt(list), ids: [] };
    else {
      const here = list.filter((c) => !known.has(c.id));
      for (const c of here) known.add(c.id);
      const add = here.filter((c) => time(c.at) > time(seen.at) && !seen.ids.includes(c.id)).map((c) => c.id);
      if (add.length) seen = { ...seen, ids: [...seen.ids, ...add] };
    }
    storage.set(seenKey(id), JSON.stringify(seen));
    const unseen = unseenOf(list, seen);
    setData((d) => (d.unseenChanges === unseen ? d : { ...d, unseenChanges: unseen }));
  }, [data.changes, ui.pcId, onChanges]);
  // The chosen PC can be watched before the list arrives (it's the one opened last), so fill it from the list if its live view hasn't.
  useEffect(() => {
    if (data.pc || !ui.pcId) return;
    const pc = data.pcs.find((p) => p.id === ui.pcId && p.parts);
    if (pc) setData((d) => (d.pc ? d : { ...d, pc }));
  }, [data.pc, data.pcs, ui.pcId]);

  useEffect(() => {
    const on = (e: HashChangeEvent) => {
      const part = partFromHash();
      // A part's address picks it, on the tab that was open there if this is Back to it; going from a part's address to "#pc", as Back does, goes back to the list.
      const route = routeFromHash();
      // The Ask page is the panel's chat at full size, so going there puts the panel away.
      set((u) => ({ route, sub: subFromHash(), recordingId: recordingFromHash(), ...(route === "chat" ? { askPanel: false, ...(u.route === "chat" ? {} : { askFrom: { route: u.route, sub: u.sub ?? u.recordingId, selected: u.selected } }) } : {}), ...(part ? { selected: part, ...(keptTab(part) != null ? { tab: keptTab(part) } : {}) } : location.hash === "#pc" && partFromHash(e.oldURL ? e.oldURL.slice(e.oldURL.indexOf("#")) : "") ? { selected: null } : {}) }));
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, [set]);
  // The part on screen goes in the address: as a step of its own when it's picked on My PC, so Back returns to the parts
  // list, and as part of the one step when a link from another page opened it, so Back returns to that page.
  const wasOnPC = useRef(ui.route === "pc");
  useEffect(() => {
    const came = !wasOnPC.current;
    wasOnPC.current = ui.route === "pc";
    if (ui.route !== "pc") return;
    const want = ui.selected ? `#pc/${ui.selected}` : "#pc";
    if (location.hash === want || !(ui.selected || partFromHash())) return;
    // Closing a part (All parts, Escape) is a step back to the list, like the browser's Back.
    if (!ui.selected) goBack("pc"); else if (came && location.hash === "#pc") replaceHash(want); else location.hash = want;
  }, [ui.route, ui.selected]);
  useEffect(() => { storage.set("rig.sideMini", ui.sideMini ? "1" : "0"); }, [ui.sideMini]);
  useEffect(() => { storage.set("rig.tempUnit", ui.tempUnit); }, [ui.tempUnit]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]") !== null;
      // Ctrl , opens Settings, as it does in most apps.
      const settings = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === ",";
      // Ctrl J opens Ask beside the page, or puts it away.
      const beside = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j";
      if (!settings && !beside && !(((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing))) return;
      // Not over another dialog: Escape would then close the wrong one.
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      if (beside) {
        if (uiNow.current.route === "chat") { document.getElementById("ask-chat")?.focus(); return; }
        if (host.ai && aiStore(host.ai).askBlock()?.kind === "mcp") { location.hash = "chat"; return; }
        set((u) => (u.askPanel ? { askPanel: false } : { askPanel: true, asked: u.asked + 1 }));
      } else if (settings) { if (location.hash !== "#settings") location.hash = "settings"; } else set({ palette: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [set, host.ai]);

  // Actions already under way, by item: a second press while the first is still running does nothing.
  const inFlight = useRef(new Set<string>());
  const once = useCallback(async (key: string, run: () => Promise<void>) => {
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    try { await run(); } finally { inFlight.current.delete(key); }
  }, []);

  const toasts = useRef(0);
  const toast = useCallback((msg: string, undo?: string) => {
    set({ toast: { id: ++toasts.current, msg, undo, ms: undo ? 6000 : 5000 } });
  }, [set]);
  /** Something failed: said until the person dismisses it. */
  const fail = useCallback((msg: string) => {
    set({ toast: { id: ++toasts.current, msg, error: true } });
  }, [set]);

  // Say so when a recording finishes while the person is somewhere else in the app.
  const wasActive = useRef(new Set<string>());
  useEffect(() => {
    for (const r of data.recordings) {
      const active = r.state === "pending" || r.state === "recording";
      if (!active && wasActive.current.has(r.id) && r.state === "done") toast("Rig finished recording. Open Performance or Ask to see what it found.");
      if (active) wasActive.current.add(r.id); else wasActive.current.delete(r.id);
    }
  }, [data.recordings, toast]);

  const chatAbort = useRef<AbortController | null>(null);
  /** When the answer under way started, so a finished or stopped answer keeps how long Rig worked on it. */
  const chatBegan = useRef(0);
  /** Counts the times Rig was told to stop everything, so Auto makes no step that was still to come. */
  const stops = useRef(0);
  /** Sends a question; set with the actions. */
  const sendNow = useRef<((q: string, opts?: SendOpts) => void) | null>(null);
  /** The messages of the chat on screen whose card something was just done on: its result goes to Rig's AI once every step has settled. A chat only opened has none, so an old card is never told of. */
  const toTell = useRef(new Set<string>());
  /** The messages whose card's result went out already, each once, even when the chat is cut back above it. */
  const told = useRef(new Set<string>());
  /** Counts the presses of Stop: what settles after one isn't told. */
  const halts = useRef(0);
  /** What a held question was about, so it still goes with it once it's sent. */
  const heldAbout = useRef<{ q: string; about: AskContext[] } | null>(null);
  // A question held while Rig's AI couldn't answer goes out by itself once a way is set and ready, so it's never left
  // sitting in the box after the person did what Ask asked.
  useEffect(() => {
    const ai = host.ai && aiStore(host.ai);
    if (!ai) return;
    const check = () => {
      const s = ai.get();
      if (s.held == null || ai.askBlock() || dataNow.current.answering) return;
      sendNow.current?.(s.held);
    };
    check();
    return ai.subscribe(check);
  }, [host.ai]);
  useEffect(() => () => chatAbort.current?.abort(), []);
  const pcId = ui.pcId;

  // The chat on screen is saved each time it settles: after an answer, and when a card on it changes. Not while Rig is
  // still answering, and not a chat that was just opened as it was saved.
  const savedChat = useRef<ChatMessage[] | null>(null);
  /** What was saved last, as text: a chat rebuilt with the same words and cards isn't saved again. */
  const savedText = useRef("");
  /** Saving failed once already, so the person has been told. */
  const saveFailed = useRef(false);
  useEffect(() => {
    const { chat, chatFor, answering } = data;
    if (!chatFor || answering || !chat.length || chat === savedChat.current || chat.some((m) => m.pending)) return;
    savedChat.current = chat;
    // A card's change made while another update is drawn can come back as a new list with the same contents on each
    // draw; saving it again would set the list of chats again, draw again, and never settle.
    const text = `${chatFor}|${data.chatId ?? ""}|${JSON.stringify(chat)}`;
    if (text === savedText.current) return;
    savedText.current = text;
    const id = data.chatId ?? chat[0].id;
    keepChat(chatFor, id, chat, (d) => ({ ...d, chatId: id }));
  }, [data.chat, data.chatFor, data.answering]);
  // An answer that finished in a chat the person left is saved there.
  useEffect(() => {
    const { away, chatFor, answering } = data;
    if (!away || !chatFor || answering) return;
    keepChat(chatFor, away.chatId ?? away.chat[0].id, away.chat, (d) => (d.away === away ? { ...d, away: null } : d));
  }, [data.away, data.chatFor, data.answering]);
  /** Saves a conversation and puts it at the top of the list; `then` is what else that changes on screen. */
  const keepChat = (chatFor: string, id: string, chat: ChatMessage[], then: (d: Data) => Data) => {
    const now = new Date().toISOString();
    const known = data.chats.find((c) => c.id === id);
    // A name the person gave it stays, whatever its first question says now.
    const summary: ChatSummary = { id, machineId: chatFor, title: known?.named ? known.title : chatTitle(chat), ...(known?.named ? { named: true as const } : {}), startedAt: known?.startedAt ?? now, updatedAt: now };
    setData((d) => (d.chatFor !== chatFor ? d : then({ ...d, chats: [summary, ...d.chats.filter((c) => c.id !== id)].slice(0, CHATS_KEEP) })));
    // The list then shows what the store really holds: without the oldest past the limit, and without this one if it couldn't be kept.
    const relist = () => chatStore.list(chatFor).then((chats) => setData((d) => (d.chatFor !== chatFor ? d : { ...d, chats }))).catch(() => {});
    chatStore.save({ ...summary, messages: chat }).then(relist, () => {
      void relist();
      if (!saveFailed.current) fail("Rig couldn't keep this chat on this device. Its storage may be full.");
      saveFailed.current = true;
    });
  };

  // An answer that came in while the person was elsewhere counts as seen once its chat is on screen.
  useEffect(() => {
    if (!data.answered || chatKey(data) !== data.answered.id || !(ui.route === "chat" || ui.askPanel)) return;
    setData((d) => (d.answered ? { ...d, answered: null } : d));
  }, [data.answered, data.chat, data.chatId, ui.route, ui.askPanel]);
  // The question typed meanwhile goes out once the answer is done. After one that failed it goes back to the message box
  // (Composer.tsx), since it would only fail too, and after one the person stopped, since Stop means Rig does nothing more.
  // With no question waiting, what a card just came to goes to Rig's AI. Behind a question it needs no turn of its own:
  // every question takes along how the cards stand.
  useEffect(() => {
    const { next, answering, chat } = data;
    const cards = toTell.current;
    for (const id of cards) if (!chat.some((m) => m.id === id)) cards.delete(id);
    if (answering) return;
    const due = [...cards].flatMap((id) => cardReport(chat, id) ?? []);
    const asks = !!next && !next.held && next.chat === chatKey(data) && !chat[chat.length - 1]?.error;
    const going = asks ? due : due.slice(0, 1);
    for (const r of going) { cards.delete(r.messageId); told.current.add(r.messageId); }
    if (asks) {
      setData((d) => (d.next === next ? { ...d, next: null } : d));
      sendNow.current?.(next.q, { about: next.about, attached: next.attachments, quiet: true });
    } else if (going.length) sendNow.current?.(reportLine(going[0].end), { report: going[0], quiet: true });
  }, [data.next, data.answering, data.chat, data.chatId]);

  // The actions read the newest screen state and data through these, so they stay the same functions from one reading to the next.
  const uiNow = useRef(ui);
  uiNow.current = ui;
  const dataNow = useRef(data);
  dataNow.current = data;

  const drafts = useRef(new Map<string, Draft>());

  const actions = useMemo<Actions | null>(() => {
    if (!pcId) return null;
    // Read when an action runs, never when it's made.
    const pcOf = () => dataNow.current.pc!;

    /** The chat on screen, so a card's result still lands in its own chat when the person opens another while it runs. */
    type Home = { pc: string | null; id: string | null };
    const chatOf = (d: Pick<Data, "chat" | "chatId">) => d.chatId ?? d.chat[0]?.id ?? null;
    const homeNow = (): Home => ({ pc: dataNow.current.chatFor, id: chatOf(dataNow.current) });
    const onScreen = (home: Home) => dataNow.current.chatFor === home.pc && chatOf(dataNow.current) === home.id;
    /** Taken as a card's action starts: marks the card to be told of when it ends, unless the person left its chat or pressed Stop meanwhile. */
    const settling = (home: Home) => {
      const began = halts.current;
      return (messageId: string | undefined) => {
        if (messageId && halts.current === began && onScreen(home) && !told.current.has(messageId)) toTell.current.add(messageId);
      };
    };
    const patchChat = (home: Home, f: (m: ChatMessage) => ChatMessage) => {
      const d = dataNow.current;
      if (onScreen(home)) {
        setData((d) => (d.chatFor === home.pc && chatOf(d) === home.id ? { ...d, chat: d.chat.map(f) } : d));
        return;
      }
      if (d.chatFor === home.pc && d.away && chatOf(d.away) === home.id) {
        setData((d) => (d.away && chatOf(d.away) === home.id ? { ...d, away: { ...d.away, chat: d.away.chat.map(f) } } : d));
        return;
      }
      if (!home.pc || !home.id) return;
      const { pc, id } = home;
      void chatStore.get(pc, id).then((c) => c && chatStore.save({ ...c, messages: c.messages.map(f) })).catch(() => {});
    };

    /** A change Claude proposed from the person's own Claude app. It lives apart from any chat, as it stands here. */
    const claudeProposal = (id: string): Proposal | undefined =>
      dataNow.current.claude[id] ?? host.ai?.ai.mcp?.activity().find((a) => a.proposal?.id === id)?.proposal;
    /** A proposal by id: Claude's, or one on a message of the chat on screen. */
    const proposalOf = (id: string): { p: Proposal; messageId?: string } | null => {
      const c = claudeProposal(id);
      if (c) return { p: c };
      const m = [...dataNow.current.chat, ...(dataNow.current.away?.chat ?? [])].find((x) => x.proposal?.id === id);
      return m?.proposal ? { p: m.proposal, messageId: m.id } : null;
    };
    const patchProposal = (proposalId: string, patch: Partial<Proposal> | ((p: Proposal) => Partial<Proposal>), home = homeNow()) => {
      const f = typeof patch === "function" ? patch : () => patch;
      if (claudeProposal(proposalId)) {
        setData((d) => {
          const was = d.claude[proposalId] ?? claudeProposal(proposalId);
          return was ? { ...d, claude: { ...d.claude, [proposalId]: { ...was, ...f(was) } } } : d;
        });
        return;
      }
      patchChat(home, (m) => (m.proposal?.id === proposalId ? { ...m, proposal: { ...m.proposal, ...f(m.proposal) } } : m));
    };

    const patchScript = (messageId: string, patch: Partial<NonNullable<ChatMessage["script"]>>, home = homeNow()) =>
      patchChat(home, (m) => (m.id === messageId && m.script ? { ...m, script: { ...m.script, ...patch } } : m));

    /**
     * A card from Rig's own chat makes its green steps by itself, in order, when the person picked Auto: the gate reads
     * the mode from the store at each step and judges Rig's own verdict, never anything the AI says. It stops at the
     * first step that asks, and when the helper's read finds a different tier than the card's.
     */
    const autoApply = (arrived: Proposal, messageId: string) => once(`auto:${arrived.id}`, async () => {
      const gate = client.computer;
      if (!gate || arrived.by !== "chat" || !client.caps.applyChanges || !client.previewStep || !client.applyStep) return;
      const home = homeNow();
      const now = () => proposalOf(arrived.id)?.p ?? arrived;
      const who = { by: arrived.by, tainted: !!arrived.tainted };
      const began = stops.current;
      const settles = settling(home);
      for (const [index, asked] of arrived.steps.entries()) {
        if (asked.kind === "fix") return;
        const step = helperStep(asked);
        if (typeof step === "string") return;
        const card = checkStep(step, { tainted: who.tainted, looks: arrived.looks });
        if (card.status === "refused" || !(await gate.changeRuns(card, who))) return;
        let made = false;
        await once(`command:${arrived.id}:${index}`, async () => {
          const at = <T,>(list: (T | null | undefined)[] | undefined, v: T | null) => arrived.steps.map((_, i) => (i === index ? v : list?.[i] ?? null));
          const free = () => stops.current === began && now().status !== "declined" && !now().skipped?.includes(index) && !now().outcomes?.[index];
          if (!free()) return;
          try {
            const preview = await client.previewStep!(pcId, step, who.tainted);
            settles(messageId);
            patchProposal(arrived.id, (q) => ({ previews: at(q.previews, preview), outcomes: at(q.outcomes, null) }), home);
            if (preview.outcome !== "ready" || preview.verdict.tier !== card.tier || !(await gate.changeRuns(preview.verdict, who)) || !free()) return;
            const apply = await client.applyStep!(pcId, preview.nonce, { title: stepHeadline(asked, preview.verdict.commands, arrived.looks, machineWord(pcOf().kind)), why: arrived.why, by: "rig", from: { proposalId: arrived.id, messageId } });
            settles(messageId);
            patchProposal(arrived.id, (q) => ({ outcomes: at(q.outcomes, { apply, auto: true }) }), home);
            const changes = await client.changes(pcId);
            setData((d) => withChanges(d, changes));
            made = apply.outcome === "applied";
          } catch (e) {
            fail(`Rig couldn't make this change. ${e instanceof Error ? e.message : ""} Try again, and if it keeps happening, restart Rig.`.replace(/\s+/g, " ").trim());
          }
        });
        if (!made) return;
      }
    });

    /** Sends a question, or with `report` what a card came to. */
    const send = (q: string, { drop = [], fresh = false, about, attached, quiet = false, report }: SendOpts = {}) => {
      const files = cleanAttachments(attached);
      if ((!q.trim() && !files.length) || dataNow.current.answering) return;
      // The card says how it went by itself, so a result Rig's AI can't take now is only left unsent.
      if (report && host.ai && aiStore(host.ai).askBlock()) return;
      const held = heldAbout.current;
      heldAbout.current = null;
      const context = cleanAskContext(about ?? (held?.q === q.trim() ? held.about : undefined));
      const ai = host.ai && aiStore(host.ai);
      // Asked from a page, the answer comes in beside it. Asked of Claude in the person's own Claude app, nothing answers
      // here, so the Ask page says how.
      const onAsk = uiNow.current.route === "chat";
      if (!onAsk && ai?.askBlock()?.kind === "mcp") location.hash = "chat";
      else if (!onAsk && !quiet) set((u) => ({ askPanel: true, asked: u.asked + 1 }));
      // The chat on screen is already saved, so a fresh one leaves it in the list.
      if (fresh && dataNow.current.chat.length) {
        dataNow.current = { ...dataNow.current, chat: [], chatId: null };
        setData((d) => ({ ...d, chat: [], chatId: null }));
      }
      // Rig's AI isn't set up, or runs in the person's Claude app: Ask shows how, with the question kept for them.
      if (ai?.askBlock()) {
        // A question with pictures or files stays in the message box with them, for once Rig's AI is set up.
        if (files.length) return;
        ai.hold(q.trim());
        set({ reading: null });
        if (context.length) heldAbout.current = { q: q.trim(), about: context };
        return;
      }
      ai?.dropHeld();
      const began = (chatBegan.current = Date.now());
      const mine: ChatMessage = { id: uid(), from: "you", text: q.trim(), at: began, ...(context.length ? { context } : {}), ...(files.length ? { attachments: files } : {}), ...(report ? { report } : {}) };
      const reply: ChatMessage = { id: uid(), from: "rig", text: "", at: began, pending: true };
      // An answer that failed or was stopped before its first word said nothing to go on from. One that broke off part way did.
      const history = [...dataNow.current.chat.filter((m) => !((m.error || m.stopped) && !m.text.trim()) && !drop.includes(m.id)), mine];
      setData((d) => ({ ...d, chat: [...d.chat.filter((m) => !drop.includes(m.id)), mine, reply], answering: true }));
      chatAbort.current?.abort();
      const ab = new AbortController();
      chatAbort.current = ab;
      // The person may be reading another chat by now: the answer goes on in its own.
      const inPlace = (list: ChatMessage[], f: (m: ChatMessage) => ChatMessage) => list.map((m) => (m.id === reply.id ? f(m) : m));
      const edit = (f: (m: ChatMessage) => ChatMessage) => !ab.signal.aborted && setData((d) => (d.away?.chat.some((m) => m.id === reply.id)
        ? { ...d, away: { ...d.away, chat: inPlace(d.away.chat, f) } } : { ...d, chat: inPlace(d.chat, f) }));
      // Kept beside the message: the state it's written to may not be read back before the answer ends.
      let failed = false;
      const fail = (words: string) => { failed = true; edit((m) => ({ ...m, error: words })); };
      client.chat(pcId, history, (e) => {
        if (e.type === "text") edit((m) => ({ ...m, text: m.text + e.text }));
        else if (e.type === "activity") edit((m) => {
          const list = m.activity ?? [], step = { text: e.text, at: m.text.length, ...(e.brief ? { brief: true as const } : {}) };
          // How a step went takes the place of the line that said it was going on.
          const was = e.was === undefined ? -1 : list.map((s) => s.text).lastIndexOf(e.was);
          return { ...m, activity: was < 0 ? [...list, step].slice(-30) : list.map((s, i) => (i === was ? { ...s, text: e.text } : s)) };
        });
        else if (e.type === "sources") edit((m) => ({ ...m, sources: [...(m.sources ?? []), ...e.sources] }));
        else if (e.type === "visual") edit((m) => ({ ...m, visuals: [...(m.visuals ?? []), { at: m.text.length, visual: e.visual }] }));
        else if (e.type === "steps") edit((m) => ({ ...m, steps: e.steps, ...(e.firmwareSetup ? { firmwareSetup: true, ...(e.firmwareStep ? { firmwareStep: e.firmwareStep } : {}) } : {}), ...(e.systemRestore ? { systemRestore: true } : {}), ...(e.links?.length ? { links: e.links } : {}), ...(e.shareReport ? { shareReport: true } : {}) }));
        else if (e.type === "proposal") {
          edit((m) => ({ ...m, proposal: e.proposal }));
          // Another try after a card's result came back is the person's to press, in Auto too.
          if (!ab.signal.aborted && !report) void autoApply(e.proposal, reply.id);
        }
        else if (e.type === "plan") edit((m) => ({ ...m, plan: e.plan }));
        else if (e.type === "recording") edit((m) => ({ ...m, recording: e.request }));
        else if (e.type === "test") edit((m) => ({ ...m, test: e.request }));
        else if (e.type === "probe") edit((m) => ({ ...m, probe: e.op === "add" ? { op: "add", id: e.probe.id, label: e.probe.label, error: e.error } : { op: "remove", id: e.id, error: e.error } }));
        else if (e.type === "script") edit((m) => ({ ...m, script: { probe: e.probe, status: "waiting" } }));
        else if (e.type === "watch") edit((m) => ({ ...m, watch: { id: e.watch.id, label: e.watch.label, mode: e.watch.mode, ...(e.error ? { error: e.error } : {}) } }));
        else if (e.type === "adminRead") edit((m) => ({ ...m, adminReads: [...(m.adminReads ?? []).filter((a) => a.id !== e.ask.id), e.ask] }));
        else if (e.type === "seal") edit((m) => ({ ...m, seal: e.seal }));
        else if (e.type === "error") fail(e.message);
      }, ab.signal)
        .catch((err: unknown) => fail(err instanceof AiUnavailable ? aiUnavailable(err) : `Rig couldn't answer just now. ${err instanceof Error ? err.message : ""} Check your internet connection and try again.`.replace(/\s+/g, " ").trim()))
        .finally(() => {
          if (ab.signal.aborted) return;
          const worked = Date.now() - began;
          edit((m) => ({ ...m, pending: false, worked }));
          const at = dataNow.current, u = uiNow.current;
          const mineIn = (d: Pick<Data, "chat"> | null) => !!d?.chat.some((m) => m.id === reply.id);
          const home = mineIn(at) ? at : mineIn(at.away) ? at.away : null;
          const seen = home === at && (u.route === "chat" || u.askPanel);
          setData((d) => ({ ...d, answering: false, ...(home && !seen ? { answered: { id: chatOf(home)!, title: chatTitle(home.chat), ...(failed ? { failed } : {}) } } : {}) }));
          // An answer that took a while says it's done, for a person who went elsewhere meanwhile.
          const said = home?.chat.find((m) => m.id === reply.id);
          if (home && said && worked > TELL_AFTER_MS) host.tell?.({
            title: failed ? "Rig couldn't finish its answer" : report ? "Rig answered about your change" : "Rig answered your question",
            body: failed ? "Open Ask to try again." : said.proposal || said.plan ? "It suggests a change for you to look over." : chatTitle(home.chat),
          });
        });
      if (onAsk && !report) requestAnimationFrame(() => document.querySelector(".chat-composer")?.scrollIntoView({ block: "end" }));
    };

    /** The conversation to go on answering in when the person leaves it for another: this one, or the one left before. */
    const leave = (d: Data): Data["away"] => (d.answering && d.chat.some((m) => m.pending) ? { chat: d.chat, chatId: d.chatId } : d.away);

    /** Rig's AI stopped being ready while it answered: Ask's fix shows again once the way is checked. */
    const aiUnavailable = (err: AiUnavailable) => {
      const ai = host.ai && aiStore(host.ai);
      if (ai && err.status.mode) void ai.check(err.status.mode);
      return `${err.message} Fix it below, then try again.`;
    };

    const ctx: Actions = {
      client, host, set, toast,
      // Settings asked for a section just now (search, a link) is already at its own address.
      // Already on My PC, picking a part is the step (above): going to "#pc" first would be one more.
      go: (r) => { if (r === "pc" && uiNow.current.route === "pc") return; if (!(r === "settings" && location.hash.startsWith("#settings/"))) location.hash = r; },
      pickPC: (id) => set({ pcId: id, selected: null }),

      ask: (q, opts) => {
        const { answering, next } = dataNow.current, u = uiNow.current;
        // A card's own button, pressed while Rig answers in the chat it's in: the question waits its turn, as one typed would.
        if (answering && !opts?.fresh && !next && (u.route === "chat" || u.askPanel)) { ctx.askNext(q, opts); return; }
        send(q, { fresh: opts?.fresh, about: opts?.about, attached: opts?.attachments });
      },

      stopAll: () => { stops.current++; client.computer?.stop(); ctx.stopAnswer(); },

      stopAnswer: () => {
        halts.current++;
        toTell.current.clear();
        if (!dataNow.current.answering) return;
        chatAbort.current?.abort();
        chatAbort.current = null;
        const stopped = (m: ChatMessage): ChatMessage => (m.pending ? { ...m, pending: false, stopped: true, worked: Date.now() - chatBegan.current } : m);
        setData((d) => ({ ...d, answering: false, next: d.next && { ...d.next, held: true }, chat: d.chat.map(stopped), ...(d.away ? { away: { ...d.away, chat: d.away.chat.map(stopped) } } : {}) }));
      },

      retry: (messageId) => {
        const chat = dataNow.current.chat;
        const at = chat.findIndex((m) => m.id === messageId);
        const question = chat.slice(0, at).reverse().find((m) => m.from === "you");
        if (at < 0 || !question) return;
        send(question.text, { drop: [question.id, messageId], about: question.context, attached: question.attachments, report: question.report });
      },

      resend: (messageId, text) => {
        const chat = dataNow.current.chat;
        const at = chat.findIndex((m) => m.id === messageId);
        if (at < 0 || chat[at].from !== "you" || chat[at].report) return;
        send(text, { drop: chat.slice(at).map((m) => m.id), about: chat[at].context, attached: chat[at].attachments });
      },

      askNext: (q, opts) => setData((d) => (d.answering ? { ...d, next: { q: q.trim(), about: opts?.about, attachments: opts?.attachments, chat: chatKey(d) } } : d)),
      takeNext: () => setData((d) => (d.next ? { ...d, next: null } : d)),
      drafts: drafts.current,

      clearChat: () => setData((d) => ({ ...d, chat: [], chatId: null, away: leave(d) })),

      renameChat: async (id, title) => {
        const name = title.replace(/\s+/g, " ").trim();
        if (!name || !chatStore.rename) return;
        try { await chatStore.rename(pcId, id, name); } catch { fail("Couldn't rename that chat. Try again in a moment."); return; }
        setData((d) => ({ ...d, chats: d.chats.map((c) => (c.id === id ? { ...c, title: name, named: true } : c)) }));
      },

      openChat: async (id) => {
        set({ reading: id });
        const show = () => { if (!uiNow.current.askPanel && location.hash !== "#chat") location.hash = "chat"; };
        const { away } = dataNow.current;
        if (away && chatOf(away) === id) {
          setData((d) => (d.away && chatOf(d.away) === id ? { ...d, chat: d.away.chat, chatId: d.away.chatId, away: null } : d));
          show();
          return;
        }
        if (chatOf(dataNow.current) === id) { show(); return; }
        const saved = await chatStore.get(pcId, id).catch(() => null);
        if (uiNow.current.pcId !== pcId) return;
        if (!saved) {
          setData((d) => ({ ...d, chats: d.chats.filter((c) => c.id !== id) }));
          toast("That chat isn't saved on this device any more.");
          return;
        }
        savedChat.current = saved.messages;
        setData((d) => ({ ...d, chat: saved.messages, chatId: saved.id, away: leave(d) }));
        show();
      },

      chatWords: () => chatStore.words(pcId),

      deleteChat: async (id) => {
        const d0 = dataNow.current;
        if (d0.answering && (chatOf(d0) === id || (d0.away && chatOf(d0.away) === id))) return;
        try { await chatStore.remove(pcId, id); } catch {
          fail("Couldn't delete that chat. Try again in a moment.");
          return;
        }
        if (uiNow.current.pcId !== pcId) return;
        setData((d) => ({ ...d, chats: d.chats.filter((c) => c.id !== id), ...(d.chatId === id && !d.answering ? { chat: [], chatId: null } : {}) }));
      },

      review: (steps, meta) => once("review", async () => {
        if (!client.caps.applyChanges) { toast(`Changes can only be made in the Rig app on ${pcOf().name}.`); return; }
        let rows: DiffRow[];
        try { rows = await client.preview(pcId, steps); } catch (e) { fail(`Couldn't read the current settings, so nothing was changed. ${e instanceof Error ? e.message : ""} Try again in a moment.`.replace(/\s+/g, " ").trim()); return; }
        const title = meta.title ?? stepsTitle(steps);
        set({ review: { title, body: meta.body ?? `Nothing changes on ${pcOf().name} until you apply.`, rows, steps, cta: meta.cta ?? applyWord(steps.length), by: meta.by, why: meta.why, proposalId: meta.proposalId } });
      }),

      confirmReview: async () => {
        const r = uiNow.current.review;
        if (!r || r.busy) return;
        set({ review: { ...r, busy: true, error: undefined } });
        const home = homeNow();
        const settles = settling(home);
        try {
          const from = r.proposalId ? { proposalId: r.proposalId, messageId: proposalOf(r.proposalId)?.messageId } : undefined;
          const change = await client.apply(pcId, r.steps, { title: r.title, why: r.why, by: r.by, from });
          setData((d) => ({ ...d, changes: [change, ...d.changes.filter((c) => c.id !== change.id)], changed: d.changed + 1 }));
          settles(from?.messageId);
          if (r.proposalId) patchProposal(r.proposalId, { status: "applied", changeId: change.id }, home);
          // The change is made: every sheet it came through closes, and the toast says so where the person started, with Undo.
          set({ review: null, startupApps: false });
          toast(`Done: ${change.title}.`, change.id);
        } catch (e) {
          set({ review: { ...r, busy: false, error: e instanceof Error ? e.message : "Rig couldn't make this change, so nothing was changed. Try again, and if it keeps happening, restart Rig." } });
        }
      },

      startRecording: async (minutes, reason) => {
        try {
          const info = await client.startRecording(pcId, { minutes, reason });
          setData((d) => ({ ...d, recordings: [info, ...d.recordings.filter((r) => r.id !== info.id)] }));
          toast(info.state === "pending" ? `${pcOf().name} starts recording the next time its Rig app checks in.` : `Recording for ${minutes} minutes. Nothing on ${pcOf().name} changes.`);
        } catch (e) { fail(e instanceof Error && e.message ? e.message : "Rig couldn't start recording. Try again, and if it keeps happening, restart Rig."); }
      },

      stopRecording: (id) => once(`stop:${id}`, async () => {
        try {
          await client.stopRecording(pcId, id);
          if (!client.caps.local) toast(`${pcOf().name} stops recording the next time its Rig app checks in.`);
        } catch (e) { fail(`Rig couldn't stop the recording. ${e instanceof Error ? e.message : ""} Try Stop again in a moment.`.replace(/\s+/g, " ").trim()); }
      }),

      openRecording: (id) => {
        // A log opens over the Logs view it was picked from (Events, Recordings); from anywhere else, over Recordings.
        // It's a step in the address, so Back, the browser's or the log's own, goes to the list where it was.
        const r = uiNow.current.route;
        const view = logRoutes.includes(r) ? r : "recorded";
        if (id == null) { if (uiNow.current.recordingId != null) goBack(view); return; }
        location.hash = `${view}/${encodeURIComponent(id)}`;
      },

      openLink: (link) => {
        const to = (patch: Partial<UI>, r: Route) => { set(patch); ctx.go(r); };
        switch (link.kind) {
          case "logs": return to({ logsAt: { span: "stretch", from: link.from, to: link.to, part: link.part, at: link.at } }, "logs");
          case "event": return to({ eventAt: { t: link.t, source: link.source, id: link.id } }, "events");
          case "change": return to({ changeAt: link.id }, "changes");
          case "part": return to({ selected: link.part, ...(link.tab ? { tab: link.tab } : {}) }, "pc");
          case "recording": return ctx.openRecording(link.id);
          case "page":
            if (link.page === "settings") { location.hash = link.sub ? `settings/${link.sub}` : "settings"; return; }
            if (link.sub) openDetail(link.page, link.sub);
            return to(link.page === "pc" ? { selected: null } : {}, link.page);
          case "open": return set(link.what === "canRun" ? { canRun: "" } : { [link.what]: true });
        }
      },

      commandStep: (proposalId, index, act) => once(`command:${proposalId}:${index}`, async () => {
        const found = proposalOf(proposalId);
        const p = found?.p;
        const preview = p?.previews?.[index];
        const was = p?.outcomes?.[index];
        if (!p) return;
        if (!client.caps.applyChanges || !client.previewStep || !client.applyStep || !client.undoStep) { toast(`Changes can only be made in the Rig app on ${pcOf().name}.`); return; }
        const at = <T,>(list: (T | null | undefined)[] | undefined, v: T | null) => p.steps.map((_, i) => (i === index ? v : list?.[i] ?? null));
        const home = homeNow();
        const patch = (f: (q: Proposal) => Partial<Proposal>) => patchProposal(proposalId, f, home);
        const keep = (o: StepOutcome) => patch((q) => ({ outcomes: at(q.outcomes, o) }));
        const settles = settling(home);
        if ((act === "undo" || act === "forceUndo") && found?.messageId) toTell.current.delete(found.messageId);
        const asked = p.steps[index];
        if (!asked || asked.kind === "fix") return;
        const step = helperStep(asked);
        if (typeof step === "string") return;
        if ((act === "read" || act === "apply") && p.skipped?.includes(index)) return;
        try {
          if (act === "read" && p.status !== "declined" && (!was || was.apply.outcome === "expired" || was.apply.outcome === "refused" || was.apply.outcome === "declined")) {
            const fresh = await client.previewStep(pcId, step, !!p.tainted);
            settles(found?.messageId);
            patch((q) => ({ previews: at(q.previews, fresh), outcomes: at(q.outcomes, null) }));
            return;
          }
          if (act === "apply" && preview?.outcome === "ready" && (!was || was.apply.outcome === "declined") && p.status !== "declined" && !waitingOn(p, index)) {
            if (stale(preview.expiresAt)) { patch((q) => ({ previews: at(q.previews, null) })); return; }
            const apply = await client.applyStep(pcId, preview.nonce, { title: stepHeadline(asked, preview.verdict.commands, p.looks, machineWord(pcOf().kind)), why: p.why, by: "rig", from: { proposalId, messageId: found?.messageId } });
            settles(found?.messageId);
            keep({ apply });
          } else if (act === "undo" && was?.apply.outcome === "applied" && was.undo?.outcome !== "undone") {
            keep({ ...was, undo: await client.undoStep(pcId, was.apply.undo.id) });
          } else if (act === "forceUndo" && was?.apply.outcome === "applied" && was.undo?.outcome === "drifted") {
            keep({ ...was, undo: await client.undoStep(pcId, was.apply.undo.id, true) });
          } else return;
          const changes = await client.changes(pcId);
          setData((d) => withChanges(d, changes));
        } catch (e) {
          const what = act === "read" ? "read the current settings" : act === "apply" ? "make this change" : "undo this";
          fail(`Rig couldn't ${what}. ${e instanceof Error ? e.message : ""} Try again, and if it keeps happening, restart Rig.`.replace(/\s+/g, " ").trim());
        }
      }),

      firmwareRestart: (messageId, act) => once(`restart:${messageId}`, async () => {
        const recovery = messageId === RECOVERY_TAB;
        const tab = messageId === BIOS_TAB || recovery;
        const m = tab ? null : dataNow.current.chat.find((x) => x.id === messageId);
        if (!tab && !m?.firmwareSetup) return;
        const into = recovery ? "recovery options" : "BIOS setup";
        if (!client.caps.applyChanges || !client.previewStep || !client.applyStep || !client.undoStep) { toast(`Rig can restart into ${into} only in the Rig app on ${pcOf().name}.`); return; }
        const was = (recovery ? dataNow.current.recoveryRestart : tab ? dataNow.current.biosRestart : m?.restart) ?? {};
        const home = homeNow();
        const keep = (restart: RestartState) => recovery
          ? setData((d) => ({ ...d, recoveryRestart: restart }))
          : tab
            ? setData((d) => ({ ...d, biosRestart: restart }))
            : patchChat(home, (x) => (x.id === messageId ? { ...x, restart } : x));
        const applied = was.outcome?.apply.outcome === "applied";
        try {
          if (act === "reset" && !applied) keep({});
          // The op is only its name, so nothing the chat read can reach it.
          else if (act === "read" && !applied) keep({ preview: await client.previewStep(pcId, { kind: "native", op: { name: recovery ? "restartToRecovery" : "restartToFirmware" } }, false) });
          else if (act === "apply" && was.preview?.outcome === "ready" && !applied) {
            if (stale(was.preview.expiresAt)) { keep({}); return; }
            const apply = await client.applyStep(pcId, was.preview.nonce, { title: recovery ? RECOVERY_WORDS.title : RESTART_WORDS.title, by: recovery ? "you" : "rig" });
            keep({ ...was, outcome: { apply }, at: new Date().toISOString() });
          } else if (act === "cancel" && was.outcome?.apply.outcome === "applied" && was.outcome.undo?.outcome !== "undone") {
            keep({ ...was, outcome: { ...was.outcome, undo: await client.undoStep(pcId, was.outcome.apply.undo.id) } });
          } else return;
          if (act === "apply" || act === "cancel") { const changes = await client.changes(pcId); setData((d) => withChanges(d, changes)); }
        } catch (e) {
          const what = act === "read" ? `check whether it can restart into ${into}` : act === "apply" ? "set the restart" : "cancel the restart";
          fail(`Rig couldn't ${what}. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim());
        }
      }),

      plan: (messageId, a) => once(`plan:${messageId}:${a.kind}`, async () => {
        const home = homeNow();
        const settles = settling(home);
        const undoes = a.kind === "undo" || a.kind === "undoAll";
        if (undoes) toTell.current.delete(messageId);
        await planActions({
          client, pcId,
          planOf: (id) => (onScreen(home) ? dataNow.current.chat.find((x) => x.id === id)?.plan : undefined),
          patch: (id, f) => {
            if (!undoes) settles(id);
            patchChat(home, (x) => (x.id === id && x.plan ? { ...x, plan: f(x.plan) } : x));
          },
          toast, fail,
          refreshChanges: async () => { const changes = await client.changes(pcId).catch(() => null); if (changes) setData((d) => withChanges(d, changes)); },
          pcName: () => pcOf().name, pcKind: () => pcOf().kind,
        })(messageId, a);
      }),

      declineProposal: (proposalId) => {
        const found = proposalOf(proposalId), home = homeNow();
        const made = found ? appliedCount(found.p) : 0;
        settling(home)(found?.messageId);
        patchProposal(proposalId, { status: "declined" }, home);
        toast(!made ? "Okay, nothing was changed." : `Okay. ${made === 1 ? "The step you applied stays" : `The ${made} steps you applied stay`}; the rest won't run. Undo them in Changes.`);
      },

      skipStep: (proposalId, index) => {
        const found = proposalOf(proposalId), home = homeNow();
        const p = found?.p;
        if (!p?.steps[index] || p.steps[index].kind === "fix" || p.status === "declined" || inFlight.current.has(`command:${proposalId}:${index}`)) return;
        if (stepStand(p, index) !== "open" || waitingOn(p, index)) return;
        settling(home)(found?.messageId);
        patchProposal(proposalId, (q) => ({ skipped: [...(q.skipped ?? []).filter((i) => i !== index), index] }), home);
      },

      undoCard: (proposalId) => once(`undo:${proposalId}`, async () => {
        const found = proposalOf(proposalId);
        if (!found) return;
        if (!client.caps.applyChanges || !client.undoStep) { toast(`Undo works from the Rig app on ${pcOf().name}.`); return; }
        const { p, messageId } = found, home = homeNow();
        if (messageId) toTell.current.delete(messageId);
        const replies: UndoReply[] = [];
        try {
          for (let i = p.steps.length - 1; i >= 0; i--) {
            const o = p.outcomes?.[i];
            if (o?.apply.outcome !== "applied" || o.undo?.outcome === "undone" || !planCanUndo({ kind: "change", step: p.steps[i], tier: p.tier, rows: [] })) continue;
            const undo = await client.undoStep(pcId, o.apply.undo.id);
            patchProposal(proposalId, (q) => ({ outcomes: p.steps.map((_, k) => (k === i ? { ...o, undo } : q.outcomes?.[k] ?? null)) }), home);
            replies.push(undo);
            if (undo.outcome !== "undone") break;
          }
          if (!replies.length) return;
          const changes = await client.changes(pcId);
          setData((d) => withChanges(d, changes));
          const last = replies[replies.length - 1];
          toast(replies.length > 1 && last.outcome !== "undone" ? "Rig stopped undoing at a step it couldn't put back. The steps after it are back as they were." : [...new Set(replies.map(undoneLine))].join(" "));
        } catch (e) {
          fail(`Couldn't undo that. ${e instanceof Error ? e.message : ""} Try again in a moment.`.replace(/\s+/g, " ").trim());
        }
      }),

      approveScript: (messageId) => once(`script:${messageId}`, async () => {
        const m = dataNow.current.chat.find((x) => x.id === messageId);
        const sc = m?.script;
        const rec = host.recorder;
        if (!sc || sc.status !== "waiting") return;
        if (!rec?.probes || !rec.approveAdmin) { toast(`Scripts run in the background recorder, in the Rig app on ${pcOf().name}.`); return; }
        const home = homeNow();
        const s = sc.probe.source;
        try {
          if (s.kind === "script" && s.admin) await rec.approveAdmin(sc.probe);
          else await rec.probes({ op: "approve", probe: sc.probe });
          patchScript(messageId, { status: "approved", error: undefined }, home);
          void client.refreshBackground?.();
          toast("Approved. It runs in the background recorder; turn it off any time in Settings.");
        } catch (e) {
          patchScript(messageId, { error: e instanceof Error ? e.message : "Rig couldn't approve the script." }, home);
        }
      }),
      declineScript: (messageId) => { patchScript(messageId, { status: "declined" }); toast("Okay, the script won't run."); },

      toggleChange: (id) => once(`change:${id}`, async () => {
        const c = dataNow.current.changes.find((x) => x.id === id);
        if (!c) return;
        if (!client.caps.applyChanges) { toast(`Undo works from the Rig app on ${pcOf().name}.`); return; }
        const commands = c.applied.filter((a) => a.undo.kind !== "fix");
        if (commands.length) {
          if (c.status !== "applied" || !client.undoStep) return;
          try {
            const replies: [string, UndoReply][] = [];
            for (const a of [...commands].reverse()) if (a.undo.kind !== "fix") replies.push([a.undo.id, await client.undoStep(pcId, a.undo.id)]);
            const changes = await client.changes(pcId);
            const by = new Map(replies);
            setData((d) => ({
              ...withChanges(d, changes),
              chat: d.chat.map((m) => {
                const q = m.proposal;
                if (!q?.outcomes?.some((o) => o?.apply.outcome === "applied" && by.has(o.apply.undo.id))) return m;
                return { ...m, proposal: { ...q, outcomes: q.outcomes.map((o) => (o?.apply.outcome === "applied" && by.has(o.apply.undo.id) ? { ...o, undo: by.get(o.apply.undo.id) } : o ?? null)) } };
              }),
            }));
            toast(replies.map(([, u]) => undoneLine(u)).join(" "));
          } catch (e) {
            fail(`Couldn't undo that. ${e instanceof Error ? e.message : ""} Try again in a moment.`.replace(/\s+/g, " ").trim());
          }
          return;
        }
        try {
          const next = c.status === "applied" ? await client.undo(pcId, id) : await client.redo(pcId, id);
          setData((d) => ({ ...d, changed: d.changed + 1, changes: d.changes.map((x) => (x.id === id ? next : x)), chat: d.chat.map((m) => (m.proposal?.changeId === id ? { ...m, proposal: { ...m.proposal, status: next.status === "applied" ? "applied" : "waiting" } } : m)) }));
          toast(next.status === "undone" ? `Undid “${c.title}”. Your ${machineWord(pcOf().kind)} is back to how it was before.` : `Redid “${c.title}”. The change is back on.`);
        } catch (e) {
          fail(`Couldn't ${c.status === "applied" ? "undo" : "redo"} that, so nothing was changed. ${e instanceof Error ? e.message : ""} Try again in a moment.`.replace(/\s+/g, " ").trim());
        }
      }),

      refreshChanges: async () => {
        const changes = await client.changes(pcId).catch(() => null);
        setData((d) => (changes ? withChanges(d, changes) : { ...d, changed: d.changed + 1 }));
      },

      openReverts: async () => {
        const before = dataNow.current.changes;
        if (!client.caps.applyChanges || !client.reverts || !before.some((c) => c.status === "applied" && c.applied.some((a) => "revert" in a && a.revert))) return [];
        const open = await client.reverts(pcId).catch(() => []);
        const changes = await client.changes(pcId);
        if (changes.some((c, i) => c.status !== before[i]?.status) || changes.length !== before.length) setData((d) => withChanges(d, changes));
        return open;
      },
    };
    sendNow.current = send;
    return ctx;
  }, [client, chatStore, host, pcId, set, toast, once]);

  const value = useMemo<Ctx | null>(() => (actions && data.pc ? { ...actions, ui, data, pc: data.pc } : null), [actions, ui, data]);
  const store = useRef<Store & { value: Ctx | null; fns: Set<() => void> }>(null!);
  if (!store.current) {
    const st = { value: null as Ctx | null, fns: new Set<() => void>(), get: () => st.value!, subscribe: (fn: () => void) => { st.fns.add(fn); return () => { st.fns.delete(fn); }; } };
    store.current = st;
  }
  store.current.value = value;
  // Tell the screens that picked a part of the state once the new state is in place.
  useLayoutEffect(() => { store.current.fns.forEach((f) => f()); }, [value]);

  // The screens before a PC is read name it too: the one being read, or the kind this device last showed.
  const kind = data.pc?.kind;
  useEffect(() => { if (kind) storage.set(KIND_KEY, kind); }, [kind]);
  const retry = () => { setLoaded(false); setFailed(null); setAttempt((n) => n + 1); };
  if (!value || !actions) {
    const word = machineWord(data.pcs.find((p) => p.id === ui.pcId)?.kind ?? (storage.get(KIND_KEY) as PC["kind"] | null) ?? undefined);
    return <>{fallback(!loaded ? "loading" : failed !== null ? "error" : data.pcs.some((p) => p.parts) ? "loading" : "empty", retry, failed, word)}</>;
  }
  return (
    <StoreCtx.Provider value={store.current}>
      <ActionsCtx.Provider value={actions}>
        <UICtx.Provider value={ui}>
          <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
        </UICtx.Provider>
      </ActionsCtx.Provider>
    </StoreCtx.Provider>
  );
}

// ----- Alert preferences, kept on this device -----

const ALERTS_OFF = "rig.alerts.off";
const alertListeners = new Set<() => void>();
let alertsOffCache: { raw: string | null; kinds: AlertKind[] } = { raw: null, kinds: [] };

/** The alert kinds turned off on this device. Every kind is on until someone turns it off. */
export function alertKindsOff(): AlertKind[] {
  const raw = storage.get(ALERTS_OFF);
  if (raw !== alertsOffCache.raw) {
    let kinds: AlertKind[] = [];
    try {
      const v: unknown = JSON.parse(raw ?? "[]");
      if (Array.isArray(v)) kinds = alertRules.map((r) => r.kind).filter((k) => v.includes(k));
    } catch { /* a damaged value turns everything back on */ }
    alertsOffCache = { raw, kinds };
  }
  return alertsOffCache.kinds;
}

export function setAlertKind(kind: AlertKind, on: boolean) {
  const rest = alertKindsOff().filter((k) => k !== kind);
  storage.set(ALERTS_OFF, JSON.stringify(on ? rest : [...rest, kind]));
  alertListeners.forEach((f) => f());
}

function onAlertPrefs(f: () => void) {
  const fromOtherWindow = (e: StorageEvent) => { if (e.key === ALERTS_OFF || e.key === RECORDING_NOTICE) f(); };
  alertListeners.add(f);
  window.addEventListener("storage", fromOtherWindow);
  return () => { alertListeners.delete(f); window.removeEventListener("storage", fromOtherWindow); };
}

/** The alert kinds turned off on this device, kept current as they change. */
export function useAlertKindsOff(): AlertKind[] {
  return useSyncExternalStore(onAlertPrefs, alertKindsOff, () => []);
}

const RECORDING_NOTICE = "rig.notify.recordingDone";

/** Whether the Rig app on this PC sends a notification when a recording finishes. On until someone turns it off. */
export const recordingNoticeOn = () => storage.get(RECORDING_NOTICE) !== "off";

export function setRecordingNotice(on: boolean) {
  storage.set(RECORDING_NOTICE, on ? "on" : "off");
  alertListeners.forEach((f) => f());
}

export function useRecordingNoticeOn(): boolean {
  return useSyncExternalStore(onAlertPrefs, recordingNoticeOn, () => true);
}

// ----- Appearance, kept on this device -----

const APPEARANCE = "rig.appearance.v1";
const appearanceListeners = new Set<() => void>();
let appearanceCache: { raw: string | null | undefined; value: Appearance } = { raw: undefined, value: defaultAppearance };

/** How Rig looks on this device: theme, colors, chrome, corners, density, text size and motion. */
export function storedAppearance(): Appearance {
  // The system's light or dark is part of the key, so following it repaints when it changes.
  const raw = storage.get(APPEARANCE), key = `${raw}|${systemDark()}`;
  if (key !== appearanceCache.raw) appearanceCache = { raw: key, value: parseAppearance(raw) };
  return appearanceCache.value;
}

/** Puts the saved appearance on the page before anything draws, so a dark window never flashes light. */
export const applyStoredAppearance = () => applyAppearance(storedAppearance());

export function setAppearance(patch: Partial<Appearance>) {
  storage.set(APPEARANCE, JSON.stringify({ ...storedAppearance(), ...patch }));
  appearanceListeners.forEach((f) => f());
}

export const resetAppearance = () => setAppearance(defaultAppearance);

function onAppearance(f: () => void) {
  const fromOtherWindow = (e: StorageEvent) => { if (e.key === APPEARANCE) f(); };
  appearanceListeners.add(f);
  window.addEventListener("storage", fromOtherWindow);
  const offSystem = onSystemTheme(f);
  return () => { appearanceListeners.delete(f); window.removeEventListener("storage", fromOtherWindow); offSystem(); };
}

/** The appearance picked on this device, kept current as it changes here or in another window. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(onAppearance, storedAppearance, () => defaultAppearance);
}
