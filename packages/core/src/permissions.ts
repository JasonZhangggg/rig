// Whether a step Rig's AI wants to take runs, asks the person, or is refused. The person picks a mode in the chat box
// and can give an Always allow from a step's card; the app's gate calls `decide` at act time with what Rig's own code
// found (the helper's classification of a screen action, or a change step's verdict from checkStep), never anything
// the model says. Looking never comes here: only acting steps do.
//
// `decide` is one ordered table of rules over a few facts about the subject. The first rule that holds wins.

import type { Tier, Verdict } from "./change";

/** Picked in the chat box and saved per PC. ask: every acting step asks. auto: low-risk steps, green change cards and Always allows run. plan: nothing acts. */
export type Mode = "ask" | "auto" | "plan";

/** What a screen action does, as the helper classifies it. Only navigate and set can ever run without a card. */
export type ActionClass = "navigate" | "set" | "press" | "pointer" | "type" | "key";

/** How the action reaches the app: a UI Automation pattern on one element, a mouse point, or the keyboard. */
export type ActionVia = "element" | "coordinate" | "keys";

/** Reasons that never run unasked and never offer Always allow, in any mode. */
export const ALWAYS_ASK = ["send", "pay", "signIn", "password", "delete", "uninstall", "format", "acceptTerms", "tier3", "bootOrSecurity", "cantUndoAfterOutside", "fileDialog"] as const;
export type AlwaysAsk = (typeof ALWAYS_ASK)[number];

/**
 * The helper's own doubts: it couldn't read a name for the target or find it again, or the action isn't on its short
 * list of safe steps (helper/RigHelper/ScreenAct.cs Judge; rules/act-vectors.json holds the cases both sides check).
 */
export type CheckAsk = "unnamed" | "offList";

/** The program a window belongs to. `trusted`: installed where only admins write, signed by its maker, and not a program that shows documents. */
export interface ActingApp {
  image: string;
  signer: string | null;
  family?: string;
  listed: boolean;
  trusted: boolean;
}

export interface ActingTarget {
  /** UI Automation's name for the control type, like CheckBox. */
  type: string;
  /** The control type in Rig's own plain words, like "check box", for a card to show when the control has no name. */
  kind: string;
  /** The app's own words, at most 80 plain characters. Never part of a reason. */
  name: string;
  automationId: string;
  password: boolean;
  /** Under a Document control: web content or a document's own text. */
  inDocument: boolean;
  /** The helper found exactly one element under the point or in focus. */
  resolved: boolean;
  /** For a switch or a check box: which way it is now, as the helper read it for this step. The nonce is of this too. */
  state?: "on" | "off" | "mixed";
}

/** A screen action as the helper classifies it before acting. The nonce binds the act to exactly this. */
export interface Classified {
  nonce: string;
  expiresAt: string;
  app: ActingApp;
  target: ActingTarget | null;
  via: ActionVia;
  class: ActionClass;
  /** The window is a trusted program's own, and the target isn't in a document or web content. */
  clean: boolean;
  /** Plain words when the helper won't do it at all. */
  refused?: string;
  asks: (AlwaysAsk | CheckAsk)[];
}

/** What `decide` judges: a screen action, or one of the change steps Rig already has, with its verdict from checkStep. */
export type Subject = { kind: "screen"; action: Classified } | { kind: "step"; verdict: Verdict };

/** The classes an Always allow may name. Never press, pointer, type or key. */
export type GrantClass = Extract<ActionClass, "navigate" | "set">;

/** What one Always allow covers. Never broader than one program or one command entry. */
export type Scope =
  /** Element-level actions of these classes in one program, by its path and signer (never the path alone). */
  | { kind: "app"; image: string; signer: string; classes: GrantClass[] }
  /** One entry of commands.json with these exact first arguments, never free text. */
  | { kind: "command"; entry: string; fixedArgs: string[] }
  | { kind: "recipe"; id: string }
  | { kind: "host"; host: string };

/** An Always allow as the app stores it. It lapses after 30 days unused. */
export interface Grant {
  scope: Scope;
  given: string;
  lastUsed: string;
}

/** The person's answer on a card. */
export type Decision = { kind: "once"; nonce: string } | { kind: "always"; scope: Scope; nonce: string } | { kind: "deny" };

export type Outcome =
  /** `grant`: the Always allow that let it run, for the app to mark as used. */
  | { run: true; grant?: Grant }
  | { ask: true; canAlways: boolean; why: string }
  | { refuse: true; why: string };

export interface PermissionContext {
  /** The chat has read text from outside: the web, a manual, a screenshot or a UI tree. */
  tainted: boolean;
  now: Date;
}

const GRANT_DAYS = 30;
const DAY = 86_400_000;

const WORDS = {
  plan: "Plan only is on, so Rig only looks and suggests. Switch to Ask every time or Auto to let it act.",
  ask: "Ask every time is on, so Rig checks with you before each step.",
  inputAfterOutside: "Rig has read text from outside in this chat, so it asks before it clicks or types.",
  passwordType: "Rig never types into a password box. Type it yourself.",
} as const;

/** Why Plan only acted on nothing, for a step the gate refuses before `decide`, like opening an app. */
export const PLAN_WORDS = WORDS.plan;

const ALWAYS_WORDS: Record<AlwaysAsk, string> = {
  send: "This sends a message, so Rig asks every time.",
  pay: "This could buy or pay for something, so Rig asks every time.",
  signIn: "This signs in to an account, so Rig asks every time.",
  password: "This is a password box, so Rig asks every time.",
  delete: "This could delete something, so Rig asks every time.",
  uninstall: "This could uninstall an app, so Rig asks every time.",
  format: "This could format a drive, so Rig asks every time.",
  acceptTerms: "This accepts terms for you, so Rig asks every time.",
  tier3: "This can't be undone, so Rig asks every time.",
  bootOrSecurity: "This changes how Windows starts or keeps itself safe, so Rig asks every time.",
  cantUndoAfterOutside: "This can't be undone, and Rig has read text from outside in this chat, so it asks every time.",
  fileDialog: "This is a window for opening or saving files, so Rig asks every time.",
};

/** Why Auto stopped to ask when nothing above applied. */
type Wait = CheckAsk | "unresolved" | "web" | "unknownApp" | "acts" | "unclean" | "green" | "greenAfterOutside" | "amber";
const WAIT_WORDS: Record<Wait, string> = {
  unnamed: "Rig can't read a name for what this would touch, so it asks first.",
  offList: "Rig only acts on its own for a short list of safe steps, and this isn't one.",
  unresolved: "Rig couldn't tell what this would touch, so it asks first.",
  web: "This is web content inside the app, so Rig asks first.",
  unknownApp: "Rig can't confirm who made this app, so it asks first.",
  acts: "Rig asks before it presses, clicks or types in an app.",
  unclean: "This window shows text that isn't the app's own, so Rig asks first.",
  green: "This changes your PC, so Rig asks first.",
  greenAfterOutside: "Rig has read text from outside in this chat, so it asks before it changes your PC.",
  amber: "This is a bigger change, so Rig asks every time.",
};

/** What the rules need to know about one subject. */
interface Facts {
  refused: string | null;
  always: AlwaysAsk | null;
  /** A click, typing or a key press, or a mouse move or scroll off the helper's short list, after outside text. */
  inputAfterOutside: boolean;
  /** Low risk enough to run in Auto with no grant. */
  autoRuns: boolean;
  /** The narrowest Always allow, or null when none may be offered. */
  scope: Scope | null;
  wait: Wait;
}

const isAlways = (a: string): a is AlwaysAsk => (ALWAYS_ASK as readonly string[]).includes(a);
const isGrantClass = (c: ActionClass): c is GrantClass => c === "navigate" || c === "set";

function screenFacts(c: Classified, ctx: PermissionContext): Facts {
  const t = c.target;
  const resolved = t !== null && t.resolved;
  const keyboard = c.class === "type" || c.class === "key";
  const always = c.asks.find(isAlways) ?? (t?.password ? "password" : null);
  const unnamed = c.asks.includes("unnamed");
  const signed = c.app.trusted && c.app.signer !== null;
  const plain = resolved && !t.inDocument && !t.password && !unnamed;
  // An Always allow may stand in for the helper's short list, never for any other doubt.
  const grantable = plain && c.asks.every((a) => a === "offList") && c.via === "element" && isGrantClass(c.class) && signed && c.clean && !c.refused;
  return {
    refused: c.refused ?? (t?.password && keyboard ? WORDS.passwordType : null),
    always,
    // Moving the mouse and scrolling where the helper's short list says it only scrolls press nothing, so a look doesn't stop them.
    inputAfterOutside: c.via !== "element" && !(c.class === "navigate" && c.asks.length === 0) && (!c.clean || ctx.tainted),
    autoRuns: plain && c.asks.length === 0 && isGrantClass(c.class) && c.clean,
    scope: grantable && isGrantClass(c.class) ? { kind: "app", image: c.app.image, signer: c.app.signer!, classes: [c.class] } : null,
    wait: !resolved ? "unresolved" : unnamed ? "unnamed" : t.inDocument ? "web" : !isGrantClass(c.class) ? "acts" : !c.clean ? (c.app.signer === null ? "unknownApp" : "unclean") : "offList",
  };
}

function stepFacts(v: Verdict, ctx: PermissionContext): Facts {
  if (v.status === "refused") return { refused: v.refused, always: null, inputAfterOutside: false, autoRuns: false, scope: null, wait: "green" };
  const tier: Tier = v.tier;
  return {
    refused: null,
    always: tier === 3 ? (ctx.tainted ? "cantUndoAfterOutside" : "tier3") : null,
    inputAfterOutside: false,
    autoRuns: tier <= 1 && !ctx.tainted,
    scope: null,
    wait: tier === 2 ? "amber" : ctx.tainted ? "greenAfterOutside" : "green",
  };
}

const facts = (s: Subject, ctx: PermissionContext): Facts => (s.kind === "screen" ? screenFacts(s.action, ctx) : stepFacts(s.verdict, ctx));

const ask = (why: string, canAlways = false): Outcome => ({ ask: true, canAlways, why });

/** The rules in order; the first that holds decides. `grant` is the live Always allow that covers the subject, if any. */
const RULES: { when: (f: Facts, mode: Mode, grant: Grant | undefined) => boolean; then: (f: Facts, grant: Grant | undefined) => Outcome }[] = [
  // Refused stays refused in every mode.
  { when: (f) => f.refused !== null, then: (f) => ({ refuse: true, why: f.refused! }) },
  { when: (_f, mode) => mode === "plan", then: () => ({ refuse: true, why: WORDS.plan }) },
  { when: (f) => f.always !== null, then: (f) => ask(ALWAYS_WORDS[f.always!]) },
  { when: (f) => f.inputAfterOutside, then: () => ask(WORDS.inputAfterOutside) },
  // Ask every time: an Always allow would never apply here, so the card doesn't offer one.
  { when: (_f, mode) => mode === "ask", then: () => ask(WORDS.ask) },
  { when: (f) => f.autoRuns, then: () => ({ run: true }) },
  { when: (_f, _mode, grant) => grant !== undefined, then: (_f, grant) => ({ run: true, grant: grant! }) },
  { when: () => true, then: (f) => ask(WAIT_WORDS[f.wait], f.scope !== null) },
];

/** Whether this subject runs, asks the person (and whether the card may offer Always allow), or is refused. */
export function decide(subject: Subject, mode: Mode, grants: Grant[], ctx: PermissionContext): Outcome {
  const f = facts(subject, ctx);
  const grant = f.scope ? grants.find((g) => grantCovers(g, f.scope!, ctx.now)) : undefined;
  return RULES.find((r) => r.when(f, mode, grant))!.then(f, grant);
}

/** The narrowest Always allow for this subject, or null when none may be offered. */
export const scopeFor = (subject: Subject): Scope | null => facts(subject, { tainted: false, now: new Date(0) }).scope;

const fold = (s: string) => s.toLowerCase();
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether scope `has` holds everything `wants` names. */
function holds(has: Scope, wants: Scope): boolean {
  switch (has.kind) {
    case "app": return wants.kind === "app" && fold(has.image) === fold(wants.image) && has.signer === wants.signer && wants.classes.every((c) => has.classes.includes(c));
    case "command": return wants.kind === "command" && fold(has.entry) === fold(wants.entry) && sameList(has.fixedArgs, wants.fixedArgs);
    case "recipe": return wants.kind === "recipe" && has.id === wants.id;
    case "host": return wants.kind === "host" && fold(has.host) === fold(wants.host);
  }
}

/** Whether an Always allow has gone 30 days without use. A date Rig can't read counts as lapsed. */
export function grantExpired(grant: Grant, now: Date): boolean {
  const last = Date.parse(grant.lastUsed);
  return Number.isNaN(last) || now.getTime() - last >= GRANT_DAYS * DAY;
}

/** Whether a live grant covers this scope: the same program and signer, command entry and arguments, recipe or host. */
export const grantCovers = (grant: Grant, scope: Scope, now: Date): boolean => !grantExpired(grant, now) && holds(grant.scope, scope);

/** The grant to store for the person's answer, or null: only an Always allow the card offered, with exactly its scope. */
export function grantFrom(subject: Subject, decision: Decision, mode: Mode, grants: Grant[], ctx: PermissionContext): Grant | null {
  if (decision.kind !== "always") return null;
  const d = decide(subject, mode, grants, ctx);
  const scope = scopeFor(subject);
  if (!("ask" in d) || !d.canAlways || !scope || !holds(scope, decision.scope) || !holds(decision.scope, scope)) return null;
  const now = ctx.now.toISOString();
  return { scope, given: now, lastUsed: now };
}
