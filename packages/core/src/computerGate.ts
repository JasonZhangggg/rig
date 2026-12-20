// The app's gate for computer use: the ComputerHost the desktop gives Rig's AI, and the controls the screens use.
//
// Looking asks once per app per chat. Acting is one pipeline: the helper classifies the step, `decide` judges it with
// the mode and Always allows read from the app's store right then, a card asks when it must, and only then does the
// helper get the nonce. The tables below hold each step's choices; nothing the AI passes reaches the mode or a grant.

import type { ActResult, ComputerCaller, ComputerHost, PermissionAsk, ScreenAction, ScreenHelper, ScreenShot, ScreenWindow } from "./computer";
import type { Verdict } from "./change";
import { decide, grantExpired, grantFrom, PLAN_WORDS, scopeFor, type Classified, type Decision, type Grant, type Mode, type Outcome, type Scope, type Subject } from "./permissions";
import rulesJson from "./rules/commands.json";
import { knownApp } from "./knownApps";
import { screenWords } from "./screen";

/** Mode and Always allows, kept per PC in the app's store under PERMISSIONS_KEY. */
export interface PermissionSettings { mode: Mode; grants: Grant[] }
export const PERMISSIONS_KEY = "permissions";

/** The part of the app's store the gate uses. */
export interface SettingsKV {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}

/**
 * Who a card is for: Rig's own chat, a Claude Code run in it, or an AI app over MCP. `from` is an MCP peer's own name
 * for itself, only when it is a short plain name.
 */
export interface PromptFrom { chatId: string; by: ComputerCaller["by"]; from?: string }

/** A card waiting for the person: may Rig look at an app (and open it first), or may it take one step. */
export type Prompt =
  | (PromptFrom & { id: string; kind: "look"; app: string; opens?: boolean })
  | (PromptFrom & { id: string; kind: "act"; ask: PermissionAsk });

type NewPrompt = Prompt extends infer P ? (P extends Prompt ? Omit<P, "id"> : never) : never;

/** Look cards take allow or deny; step cards once, always or deny. */
export type PromptAnswer = "allow" | "once" | "always" | "deny";
const ANSWERS: readonly string[] = ["allow", "once", "always", "deny"] satisfies PromptAnswer[];

export interface ComputerState {
  mode: Mode;
  grants: Grant[];
  prompts: Prompt[];
  /** The app Rig is driving now, while an answer acts in it. */
  driving: string | null;
}

/** What the screens need: the mode picker, the cards, Settings > Permissions and Stop. */
export interface ComputerControls {
  state(): ComputerState;
  subscribe(fn: () => void): () => void;
  load(): Promise<void>;
  setMode(mode: Mode): Promise<void>;
  revoke(scope: Scope): Promise<void>;
  answer(id: string, answer: PromptAnswer): void;
  stop(): void;
  /** Forgets which apps the person let Rig look at in a chat. */
  forget(chatId: string): void;
  /**
   * Whether a change card's step runs without a press: the mode the person picked, read from the store now, is Auto
   * and `decide` runs this verdict. Only cards from Rig's own chat; Claude Code and AI apps over MCP always ask.
   */
  changeRuns(verdict: Verdict, who: { by?: ComputerCaller["by"]; tainted: boolean }): Promise<boolean>;
}

/** The apps Rig never looks at or touches, grouped with Rig's words for why. */
export const NEVER_APPS: { says: string; images: string[] }[] = (rulesJson as unknown as { screen: { refuse: { says: string; images: string[] }[]; settings: { image: string } } }).screen.refuse
  // Settings is opened only at a listed page, not refused outright, so it isn't one of these.
  .filter((r) => !r.images.includes((rulesJson as unknown as { screen: { settings: { image: string } } }).screen.settings.image));

const WORDS = {
  lookDenied: (app: string) => `You chose not to let Rig look at ${app} in this chat.`,
  denied: "You said no to this step, so Rig left it.",
  stopped: "You pressed Stop, so Rig stopped.",
  gone: "That window has closed.",
  unchecked: "Rig couldn't check this step, so it left it.",
} as const;

/** Rig's verb for each step, by how it reaches the app. */
const VERB: Record<string, string> = {
  invoke: "Press", toggle: "Change", select: "Choose", expand: "Open", collapse: "Close", setValue: "Set", focus: "Go to",
  left_click: "Click", double_click: "Double-click", right_click: "Right-click", mouse_move: "Point at", scroll: "Scroll",
  type: "Type in", key: "Press keys in",
};
const article = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a");
const kindWords = (c: Classified) => {
  const k = c.target?.kind.toLowerCase().replace(/[^a-z ]/g, "").trim().slice(0, 30);
  return k ? `${article(k)} ${k}` : null;
};
const member = (a: ScreenAction) => (a.via === "element" ? a.verb : a.member);

/** What Rig is about to do, in Rig's words: the verb, the kind of control, the app. Never a control's own name. */
export function doingWords(action: ScreenAction, c: Classified, app: string): string {
  const m = member(action);
  const what = kindWords(c);
  if (m === "key" || !what) return `${VERB[m] ?? "Use"} ${m === "key" || m === "type" || m === "scroll" ? app : `a spot in ${app}`}`;
  return `${VERB[m] ?? "Use"} ${what} in ${app}`;
}

const textOf = (a: ScreenAction) => (a.via === "keys" ? a.text : a.via === "element" && a.verb === "setValue" ? a.value : undefined);

/** A program's file name for a card's heading, or "this app" when it isn't a short plain name. */
const appName = (image: string) => {
  const file = (image.split(/[\\/]/).pop() ?? "").replace(/\.exe$/i, "");
  return /^[\w .-]{1,40}$/.test(file) ? file : "this app";
};
const peerName = (app: string | undefined) => (app && /^[\w .-]{1,40}$/.test(app.trim()) ? app.trim() : undefined);
// One consent covers an app and its pages: "Settings > Night light" is Settings.
const lookKey = (w: Pick<ScreenWindow, "known" | "image">) => (w.known ? `k:${w.known.split(" > ")[0].trim().toLowerCase()}` : `i:${w.image.toLowerCase()}`);

const sameScope = (a: Scope, b: Scope) => JSON.stringify(a) === JSON.stringify(b);

const isMode = (m: unknown): m is Mode => m === "ask" || m === "auto" || m === "plan";
const isStr = (s: unknown): s is string => typeof s === "string";
function isScope(s: unknown): s is Scope {
  if (!s || typeof s !== "object") return false;
  const o = s as Record<string, unknown>;
  switch (o.kind) {
    case "app": return isStr(o.image) && isStr(o.signer) && Array.isArray(o.classes) && o.classes.length > 0 && o.classes.every((c) => c === "navigate" || c === "set");
    case "command": return isStr(o.entry) && Array.isArray(o.fixedArgs) && o.fixedArgs.every(isStr);
    case "recipe": return isStr(o.id);
    case "host": return isStr(o.host);
    default: return false;
  }
}
const isGrant = (g: unknown): g is Grant => !!g && typeof g === "object" && isScope((g as Grant).scope) && isStr((g as Grant).given) && isStr((g as Grant).lastUsed);

/** The store's record, read as settings: anything Rig can't read is Ask every time, and lapsed grants are left out. */
export function readPermissions(raw: unknown, now: Date): PermissionSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const grants = Array.isArray(o.grants) ? o.grants.filter(isGrant).filter((g) => !grantExpired(g, now)) : [];
  return { mode: isMode(o.mode) ? o.mode : "ask", grants };
}

/** How long an AI app over MCP keeps the person's yes to look at an app, since its conversation can't be seen from here. */
const PEER_LOOK_MS = 30 * 60_000;

/** One answer's work in a chat. Stop ends it; the next answer gets a new one. */
interface Run { who: ComputerCaller; stopped: boolean; drove: boolean; windows: Map<string, ScreenWindow>; lookDenied: Set<string> }

type Ctx = { tainted: boolean; now: Date };

/** The person's press on a step card, or Stop. "keep" saves the Always allow the card offered, then goes. */
const ANSWER: Record<PromptAnswer | "stop", ActResult | "go" | "keep"> = {
  allow: "go",
  once: "go",
  always: "keep",
  deny: { done: false, why: "denied", words: WORDS.denied },
  stop: { done: false, why: "stopped", words: WORDS.stopped },
};

interface Waiting { prompt: Prompt; settle: (a: PromptAnswer | "stop") => void }

export class ComputerGate implements ComputerControls {
  private s: ComputerState = { mode: "ask", grants: [], prompts: [], driving: null };
  private listeners = new Set<() => void>();
  private waiting = new Map<string, Waiting>();
  private runs = new Set<Run>();
  /** Apps the person let Rig look at, per chat, each until when. */
  private looks = new Map<string, Map<string, number>>();
  /** Chats that took in a picture or a tree, which count as outside text. */
  private sawOutside = new Set<string>();
  /** The last picture of each window, by chat, for a card's crop: an MCP peer gets a new host for every call. */
  private shots = new Map<string, ScreenShot>();
  /** Look cards up now, by chat and app, so two looks at once share one. */
  private asking = new Map<string, Promise<boolean>>();
  private n = 0;
  private now: () => Date;
  private helper: ScreenHelper;
  private store: SettingsKV;

  constructor(opts: { helper: ScreenHelper; store: SettingsKV; now?: () => Date }) {
    this.helper = opts.helper;
    this.store = opts.store;
    this.now = opts.now ?? (() => new Date());
  }

  // ----- the screens' side -----

  state(): ComputerState { return this.s; }
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private set(patch: Partial<ComputerState>) { this.s = { ...this.s, ...patch }; this.listeners.forEach((f) => f()); }

  async load(): Promise<void> { await this.settings(); }

  async setMode(mode: Mode): Promise<void> {
    const now = await this.settings();
    await this.save({ ...now, mode });
  }

  async revoke(scope: Scope): Promise<void> {
    const now = await this.settings();
    await this.save({ ...now, grants: now.grants.filter((g) => !sameScope(g.scope, scope)) });
  }

  /** Anything but a known answer is a no. */
  answer(id: string, answer: PromptAnswer): void { this.waiting.get(id)?.settle(ANSWERS.includes(answer) ? answer : "deny"); }

  stop(): void {
    for (const r of this.runs) r.stopped = true;
    for (const w of [...this.waiting.values()]) w.settle("stop");
  }

  /** Forgets what the person let Rig look at in a chat, when the chat is cleared. */
  forget(chatId: string): void {
    this.looks.delete(chatId);
    this.sawOutside.delete(chatId);
    for (const k of [...this.shots.keys()]) if (k.startsWith(`${chatId}\n`)) this.shots.delete(k);
  }

  async changeRuns(verdict: Verdict, who: { by?: ComputerCaller["by"]; tainted: boolean }): Promise<boolean> {
    if (who.by !== "chat") return false;
    const { mode, grants } = await this.settings();
    return "run" in decide({ kind: "step", verdict }, mode, grants, { tainted: who.tainted, now: this.now() });
  }

  // ----- the store -----

  /** Mode and live grants as stored now. A lapsed or unreadable grant is dropped from the store too. */
  private async settings(): Promise<PermissionSettings> {
    const raw = await this.store.get<unknown>(PERMISSIONS_KEY);
    const read = readPermissions(raw, this.now());
    const stored = raw && typeof raw === "object" && Array.isArray((raw as { grants?: unknown }).grants) ? (raw as { grants: unknown[] }).grants.length : 0;
    if (stored !== read.grants.length) await this.store.set(PERMISSIONS_KEY, read);
    if (read.mode !== this.s.mode || JSON.stringify(read.grants) !== JSON.stringify(this.s.grants)) this.set(read);
    return read;
  }

  private async save(p: PermissionSettings): Promise<void> {
    await this.store.set(PERMISSIONS_KEY, p);
    this.set({ mode: p.mode, grants: p.grants });
  }

  // ----- cards -----

  private from(run: Run): PromptFrom {
    const from = run.who.by === "mcp" ? peerName(run.who.app) : undefined;
    return { chatId: run.who.chat, by: run.who.by, ...(from ? { from } : {}) };
  }

  private prompt(p: NewPrompt): Promise<PromptAnswer | "stop"> {
    const prompt = { ...p, id: `p${++this.n}` } as Prompt;
    return new Promise((resolve) => {
      const settle = (a: PromptAnswer | "stop") => {
        if (!this.waiting.delete(prompt.id)) return;
        this.set({ prompts: this.s.prompts.filter((x) => x.id !== prompt.id) });
        resolve(a);
      };
      this.waiting.set(prompt.id, { prompt, settle });
      this.set({ prompts: [...this.s.prompts, prompt] });
    });
  }

  // ----- the AI's side -----

  /** The ComputerHost for one answer in a chat, or one MCP call. `done` when it ends, so Stop leaves the chat box. */
  host(who: ComputerCaller): ComputerHost {
    const run: Run = { who, stopped: false, drove: false, windows: new Map(), lookDenied: new Set() };
    this.runs.add(run);
    return {
      mode: () => this.s.mode,
      windows: () => this.windows(run),
      open: (app) => this.open(run, app),
      shot: (w) => this.look(run, w, async () => {
        const r = await this.helper.shot(w);
        if (!("done" in r)) this.shots.set(`${who.chat}\n${w}`, r);
        return r;
      }),
      tree: (w, opts) => this.look(run, w, () => this.helper.tree(w, opts)),
      act: (w, action) => this.act(run, w, action),
      done: () => {
        this.runs.delete(run);
        if (this.s.driving !== null && ![...this.runs].some((r) => r.drove)) this.set({ driving: null });
      },
    };
  }

  private async windows(run: Run): Promise<ScreenWindow[]> {
    const list = await this.helper.windows();
    for (const w of list) run.windows.set(w.window, w);
    return list;
  }

  private async windowOf(run: Run, window: string): Promise<ScreenWindow | null> {
    return run.windows.get(window) ?? (await this.windows(run)).find((w) => w.window === window) ?? null;
  }

  /**
   * Whether the person lets Rig look at this app in this chat: asked once, the answer kept for the chat (for an AI app
   * over MCP, for half an hour). Opening is asked every time for Claude Code and MCP peers, whose words Rig can't see.
   */
  private allowedToLook(run: Run, key: string, app: string, opens?: boolean): Promise<boolean> {
    const chat = run.who.chat;
    const fresh = !!opens && run.who.by !== "chat";
    const until = this.looks.get(chat)?.get(key);
    if (!fresh && until !== undefined && until > this.now().getTime()) return Promise.resolve(true);
    if (run.lookDenied.has(key)) return Promise.resolve(false);
    const id = `${chat}\n${key}`;
    const going = fresh ? undefined : this.asking.get(id);
    if (going) return going;
    const asked = this.prompt({ ...this.from(run), kind: "look", app, ...(opens ? { opens } : {}) }).then((a) => {
      if (this.asking.get(id) === asked) this.asking.delete(id);
      if (a !== "allow") { run.lookDenied.add(key); return false; }
      if (!this.looks.has(chat)) this.looks.set(chat, new Map());
      this.looks.get(chat)!.set(key, run.who.by === "mcp" ? this.now().getTime() + PEER_LOOK_MS : Infinity);
      return true;
    });
    if (!fresh) this.asking.set(id, asked);
    return asked;
  }

  private async look<T extends object>(run: Run, window: string, get: () => Promise<T | ActResult>): Promise<T | ActResult> {
    if (run.stopped) return { done: false, why: "stopped", words: WORDS.stopped };
    const w = await this.windowOf(run, window);
    if (!w) return { done: false, why: "refused", words: WORDS.gone };
    if (w.refused) return { done: false, why: "refused", words: w.refused };
    const name = w.known ?? appName(w.image);
    run.drove = true;
    this.set({ driving: name });
    if (!(await this.allowedToLook(run, lookKey(w), name))) return { done: false, why: run.stopped ? "stopped" : "denied", words: run.stopped ? WORDS.stopped : WORDS.lookDenied(name) };
    const r = await get();
    if ("done" in r) return r;
    this.sawOutside.add(run.who.chat);
    return r;
  }

  private async open(run: Run, app: string): Promise<ScreenWindow | ActResult> {
    if (run.stopped) return { done: false, why: "stopped", words: WORDS.stopped };
    const { mode } = await this.settings();
    // Opening changes the screen, so Plan only leaves it to the person; the gate's words for Plan only say so.
    if (mode === "plan") return { done: false, why: "plan", words: PLAN_WORDS };
    // The card names the app in Rig's own words, never the AI's.
    const known = knownApp(app);
    if (!known) return { done: false, why: "refused", words: screenWords("open-unknown") };
    const name = known.page ? `${known.app.name} > ${known.page.name}` : known.app.name;
    if (!(await this.allowedToLook(run, lookKey({ known: name, image: "" }), name, true))) return { done: false, why: run.stopped ? "stopped" : "denied", words: run.stopped ? WORDS.stopped : WORDS.lookDenied(name) };
    const r = await this.helper.open(name);
    if ("done" in r) return r;
    if (r.refused) return { done: false, why: "refused", words: r.refused };
    run.windows.set(r.window, r);
    return r;
  }

  private async act(run: Run, window: string, action: ScreenAction): Promise<ActResult> {
    if (run.stopped) return { done: false, why: "stopped", words: WORDS.stopped };
    const w = await this.windowOf(run, window);
    // Rig only looks at this window (File Explorer, a browser, a terminal): no card can let it act there.
    if (w?.actRefused) return { done: false, why: "refused", words: w.actRefused };
    const c = await this.helper.classify(window, action);
    // A refusal comes without a nonce: nothing can act on it.
    if (c.refused || !c.nonce) return { done: false, why: "refused", words: c.refused ?? WORDS.unchecked };
    const app = w?.known ?? appName(c.app.image);
    run.drove = true;
    this.set({ driving: app });

    // Read now, not when the answer started: the person may have changed the mode or revoked a grant since.
    const stored = await this.settings();
    const peer = run.who.by !== "chat";
    const mode: Mode = peer && stored.mode !== "plan" ? "ask" : stored.mode;
    const grants = peer ? [] : stored.grants;
    const ctx = { tainted: this.sawOutside.has(run.who.chat) || !!run.who.tainted?.(), now: this.now() };
    const subject: Subject = { kind: "screen", action: c };
    const outcome = decide(subject, mode, grants, ctx);

    const step = await this.judge(run, outcome, subject, { mode, grants, ctx, app, action, c, window });
    if (step !== "go") return step;
    if (run.stopped) return { done: false, why: "stopped", words: WORDS.stopped };
    return this.helper.act(c.nonce);
  }

  /** The gate's table: what each outcome of `decide` leads to. "go" sends the nonce to the helper. */
  private async judge(run: Run, o: Outcome, subject: Subject, x: { mode: Mode; grants: Grant[]; ctx: Ctx; app: string; action: ScreenAction; c: Classified; window: string }): Promise<ActResult | "go"> {
    if ("refuse" in o) {
      // Plan only refuses everything; a step that's refused in any mode says so as a refusal.
      const plan = x.mode === "plan" && !("refuse" in decide(subject, "ask", x.grants, x.ctx));
      return { done: false, why: plan ? "plan" : "refused", words: o.why };
    }
    if ("run" in o) {
      if (o.grant) await this.used(o.grant);
      return "go";
    }
    const shot = this.shots.get(`${run.who.chat}\n${x.window}`);
    const ask: PermissionAsk = {
      classified: x.c, app: x.app, doing: doingWords(x.action, x.c, x.app), why: o.why, canAlways: o.canAlways,
      ...(textOf(x.action) !== undefined ? { text: textOf(x.action) } : {}),
      ...(shot && x.action.via === "pointer" ? { crop: { png: shot.png, width: shot.width, height: shot.height, at: atIn(shot, x.action) } } : {}),
    };
    const next = ANSWER[await this.prompt({ ...this.from(run), kind: "act", ask })] ?? ANSWER.deny;
    if (next !== "keep") return next;
    await this.keep(subject, x.mode, x.grants, x.ctx, x.c.nonce);
    return "go";
  }

  /** Marks the grant that let a step run as used now, so it doesn't lapse while the person relies on it. */
  private async used(g: Grant): Promise<void> {
    const now = await this.settings();
    const at = this.now().toISOString();
    await this.save({ ...now, grants: now.grants.map((x) => (sameScope(x.scope, g.scope) ? { ...x, lastUsed: at } : x)) });
  }

  /** Saves an Always allow only when the card offered it, with exactly the scope it offered. */
  private async keep(subject: Subject, mode: Mode, grants: Grant[], ctx: Ctx, nonce: string): Promise<void> {
    const scope = scopeFor(subject);
    if (!scope) return;
    const decision: Decision = { kind: "always", scope, nonce };
    const grant = grantFrom(subject, decision, mode, grants, ctx);
    if (!grant) return;
    const now = await this.settings();
    await this.save({ ...now, grants: [...now.grants.filter((g) => !sameScope(g.scope, grant.scope)), grant] });
  }
}

/** A pointer step's spot, in the last picture's pixels. */
function atIn(shot: ScreenShot, a: Extract<ScreenAction, { via: "pointer" }>): [number, number] {
  const k = a.scale > 0 ? shot.scale / a.scale : 1;
  return [Math.round(a.coordinate[0] * k), Math.round(a.coordinate[1] * k)];
}
