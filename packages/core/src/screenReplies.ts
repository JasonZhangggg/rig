// The helper's answers to computer use's calls (screen.windows, screen.shot, screen.tree, screen.open,
// screen.classify, screen.act), read at the boundary into the shapes of computer.ts and permissions.ts. Everything
// the helper passes on from a window is the app's text, so each word is held to Rig's plain line again here, and an
// answer that isn't the shape it should be is refused, never half used. Nothing here decides anything: the app's
// gate does, with what these answer.

import { ALWAYS_ASK, type ActingApp, type ActingTarget, type ActionClass, type ActionVia, type AlwaysAsk, type CheckAsk, type Classified } from "./permissions";
import type { ActResult, ElementVerb, ScreenAction, ScreenShot, ScreenTree, ScreenWindow, TreeNode } from "./computer";
import { screenWords } from "./screen";

/** The helper's own number for a window, as the contract writes it. */
const WINDOW = /^[1-9]\d{0,14}$/;
const NONCE = /^[0-9a-f]{32}$/;
const NODE = /^n\d{1,5}$/;
const PLAIN = /^[\x20-\x7e]*$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const VERBS: readonly ElementVerb[] = ["invoke", "toggle", "select", "expand", "collapse", "setValue", "focus"];
const CLASSES: readonly ActionClass[] = ["navigate", "set", "press", "pointer", "type", "key"];
const VIAS: readonly ActionVia[] = ["element", "coordinate", "keys"];
const CHECK_ASKS: readonly CheckAsk[] = ["unnamed", "offList"];
const MAX_PNG = 24 << 20;
const MAX_NODES = 1000;

/** What the app says when the helper's answer isn't the shape it should be. */
export const SCREEN_ODD = "Rig's helper answered with something Rig couldn't read. Update Rig, then ask again.";

const obj = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const plain = (v: unknown, most: number): string | null => (typeof v === "string" && v.length <= most && PLAIN.test(v) ? v : null);
/** A program's path, which may hold any letters a folder can, but nothing that changes how a line reads. */
const path = (v: unknown): string | null => (typeof v === "string" && v.length <= 520 && !/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(v) ? v : null);
const whole = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const time = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);

/** The helper's number for a window from the contract's string, or null when it isn't one. */
export const windowNumber = (window: string): number | null => (WINDOW.test(window) ? Number(window) : null);

/** A refusal in the helper's answer, as one line of Rig's own words. */
const refusalOf = (r: Record<string, unknown>): string | null => (r.refused === undefined ? null : plain(r.refused, 300)?.trim() || null);

export const refusedResult = (words: string): ActResult => ({ done: false, why: "refused", words });

/** One window from the helper. */
export function windowReply(raw: unknown): ScreenWindow | null {
  const r = obj(raw);
  if (!r) return null;
  const window = plain(r.window, 15), title = plain(r.title, 120), image = path(r.image);
  const signer = r.signer === null || r.signer === undefined ? null : plain(r.signer, 120);
  if (!window || !WINDOW.test(window) || title === null || image === null || (r.signer != null && signer === null)) return null;
  const out: ScreenWindow = { window, title, image, signer };
  for (const key of ["known", "refused", "actRefused"] as const) {
    if (r[key] === undefined) continue;
    const words = plain(r[key], key === "known" ? 120 : 300);
    if (!words) return null;
    out[key] = words;
  }
  return out;
}

/** screen.windows: the list, or the helper's refusal as an error. */
export function windowsReply(raw: unknown): ScreenWindow[] {
  const r = obj(raw);
  const refused = r && refusalOf(r);
  if (refused) throw new Error(refused);
  if (!r || !Array.isArray(r.windows) || r.windows.length > 80) throw new Error(SCREEN_ODD);
  const list = r.windows.map(windowReply);
  if (list.some((w) => w === null)) throw new Error(SCREEN_ODD);
  return list as ScreenWindow[];
}

/** screen.open: the window that opened, or why it didn't. */
export function openReply(raw: unknown): ScreenWindow | ActResult {
  const r = obj(raw);
  const refused = r && refusalOf(r);
  if (refused) return refusedResult(refused);
  return windowReply(raw) ?? refusedResult(SCREEN_ODD);
}

/** screen.shot: one window's picture, or why there is none. */
export function shotReply(raw: unknown, asked: string): ScreenShot | ActResult {
  const r = obj(raw);
  if (!r) return refusedResult(SCREEN_ODD);
  const refused = refusalOf(r);
  if (refused) return refusedResult(refused);
  const width = whole(r.width, 1, 2576), height = whole(r.height, 1, 2576);
  const scale = typeof r.scale === "number" && Number.isFinite(r.scale) && r.scale > 0 && r.scale <= 1 ? r.scale : null;
  const png = typeof r.png === "string" && r.png.length <= MAX_PNG && r.png.startsWith("iVBORw0KGgo") && BASE64.test(r.png) ? r.png : null;
  if (r.window !== asked || !width || !height || scale === null || !png) return refusedResult(SCREEN_ODD);
  // Anthropic's limit for a picture, as the helper sizes it.
  if (Math.ceil(width / 28) * Math.ceil(height / 28) > 4784) return refusedResult(SCREEN_ODD);
  return { window: asked, png, width, height, scale, clean: false };
}

function nodeReply(raw: unknown, depth: number, seen: Set<string>): TreeNode | null {
  const r = obj(raw);
  if (!r || depth > 64 || seen.size >= MAX_NODES) return null;
  const id = plain(r.id, 8), kind = plain(r.kind, 40), name = plain(r.name, 80);
  if (!id || !NODE.test(id) || seen.has(id) || !kind || name === null || typeof r.enabled !== "boolean" || !Array.isArray(r.verbs)) return null;
  if (!r.verbs.every((v) => VERBS.includes(v as ElementVerb))) return null;
  seen.add(id);
  const node: TreeNode = { id, kind, name, enabled: r.enabled, verbs: r.verbs as ElementVerb[] };
  if (r.automationId !== undefined) { const a = plain(r.automationId, 80); if (a === null) return null; node.automationId = a; }
  if (r.value !== undefined) { const v = plain(r.value, 80); if (v === null) return null; node.value = v; }
  if (r.state !== undefined) { if (r.state !== "on" && r.state !== "off" && r.state !== "mixed") return null; node.state = r.state; }
  if (r.selected !== undefined) { if (typeof r.selected !== "boolean") return null; node.selected = r.selected; }
  if (r.expanded !== undefined) { if (typeof r.expanded !== "boolean") return null; node.expanded = r.expanded; }
  if (r.children !== undefined) {
    if (!Array.isArray(r.children)) return null;
    const kids = r.children.map((c) => nodeReply(c, depth + 1, seen));
    if (kids.some((k) => k === null)) return null;
    if (kids.length) node.children = kids as TreeNode[];
  }
  return node;
}

/** screen.tree: the window's controls, or why there are none. */
export function treeReply(raw: unknown, asked: string): ScreenTree | ActResult {
  const r = obj(raw);
  if (!r) return refusedResult(SCREEN_ODD);
  const refused = refusalOf(r);
  if (refused) return refusedResult(refused);
  const treeId = plain(r.treeId, 32), expiresAt = time(r.expiresAt), more = whole(r.more, 0, 1e7);
  const root = nodeReply(r.root, 0, new Set());
  if (r.window !== asked || !treeId || !NONCE.test(treeId) || !expiresAt || more === null || !root) return refusedResult(SCREEN_ODD);
  return { window: asked, treeId, expiresAt, root, more };
}

/** The action as the helper takes it. A pointer action with keys held isn't one Rig does. */
export function helperAction(a: ScreenAction): Record<string, unknown> | string {
  if (a.via === "element") return { via: "element", treeId: a.treeId, node: a.node, verb: a.verb, ...(a.value !== undefined ? { value: a.value } : {}) };
  if (a.via === "keys") return { member: a.member, text: a.text };
  if (a.modifiers !== undefined && a.modifiers !== "") return "Rig doesn't hold keys down while it clicks. Press the key as its own step.";
  return {
    member: a.member, coordinate: a.coordinate, scale: a.scale,
    ...(a.member === "scroll" ? { scroll_direction: a.scroll?.direction, scroll_amount: a.scroll?.amount ?? 3 } : {}),
  };
}

/** What an action is before the helper has said, for a refusal that comes before it does. */
function guessed(a: ScreenAction): { via: ActionVia; class: ActionClass } {
  if (a.via === "element") return { via: "element", class: a.verb === "invoke" ? "press" : a.verb === "toggle" || a.verb === "select" ? "set" : a.verb === "setValue" ? "type" : "navigate" };
  if (a.via === "keys") return { via: "keys", class: a.member };
  return { via: "coordinate", class: a.member === "scroll" || a.member === "mouse_move" ? "navigate" : "pointer" };
}

const NO_APP: ActingApp = { image: "", signer: null, listed: false, trusted: false };

function appOf(raw: unknown): ActingApp | null {
  const r = obj(raw);
  if (!r) return null;
  const image = path(r.image), signer = r.signer === null || r.signer === undefined ? null : plain(r.signer, 120);
  if (image === null || (r.signer != null && signer === null) || typeof r.listed !== "boolean" || typeof r.trusted !== "boolean") return null;
  const family = r.family === undefined || r.family === "" ? undefined : plain(r.family, 120);
  if (family === null) return null;
  return { image, signer, ...(family ? { family } : {}), listed: r.listed, trusted: r.trusted };
}

function targetOf(raw: unknown): ActingTarget | null | undefined {
  if (raw === null || raw === undefined) return null;
  const r = obj(raw);
  if (!r) return undefined;
  const type = plain(r.type, 40), kind = plain(r.kind, 40), name = plain(r.name, 80), automationId = plain(r.automationId ?? "", 80);
  if (!type || !kind || name === null || automationId === null || typeof r.password !== "boolean" || typeof r.inDocument !== "boolean" || typeof r.resolved !== "boolean") return undefined;
  const state = r.state === "on" || r.state === "off" || r.state === "mixed" ? r.state : undefined;
  return { type, kind, name, automationId, password: r.password, inDocument: r.inDocument, resolved: r.resolved, ...(state ? { state } : {}) };
}

/** A refusal as a classification, so the gate can say why without anything to act on. */
export function refusedClassified(words: string, action: ScreenAction): Classified {
  return { nonce: "", expiresAt: new Date(0).toISOString(), app: NO_APP, target: null, ...guessed(action), clean: false, refused: words, asks: [] };
}

/** screen.classify: what the helper found the action would land on, and its nonce; or why it won't. */
export function classifiedReply(raw: unknown, action: ScreenAction): Classified {
  const r = obj(raw);
  if (!r) return refusedClassified(SCREEN_ODD, action);
  const refused = refusalOf(r);
  const app = r.app === undefined ? NO_APP : appOf(r.app);
  const target = targetOf(r.target);
  const via = VIAS.includes(r.via as ActionVia) ? (r.via as ActionVia) : null;
  const cls = CLASSES.includes(r.class as ActionClass) ? (r.class as ActionClass) : null;
  if (refused) {
    return { ...refusedClassified(refused, action), ...(app ? { app } : {}), ...(target ? { target } : {}), ...(via ? { via } : {}), ...(cls ? { class: cls } : {}) };
  }
  const asks = Array.isArray(r.asks) && r.asks.every((a) => (ALWAYS_ASK as readonly string[]).includes(a as string) || CHECK_ASKS.includes(a as CheckAsk)) ? (r.asks as (AlwaysAsk | CheckAsk)[]) : null;
  const nonce = plain(r.nonce, 32), expiresAt = time(r.expiresAt);
  if (!nonce || !NONCE.test(nonce) || !expiresAt || !app || target === undefined || !via || !cls || typeof r.clean !== "boolean" || !asks) return refusedClassified(SCREEN_ODD, action);
  return { nonce, expiresAt, app, target, via, class: cls, clean: r.clean, asks };
}

/** The helper's words for an act that stopped because the window or the control isn't what the person was asked about. */
const CHANGED = ["act-other-app", "act-window-moved", "act-renamed", "act-moved", "act-changed", "act-front", "act-covered", "act-focus-out", "act-gone", "act-hidden"].map(screenWords);

/** screen.act: how the one action ended. */
export function actReply(raw: unknown): ActResult {
  const r = obj(raw);
  const says = r ? plain(r.says ?? "", 300) ?? "" : "";
  const note = r ? plain(r.note ?? "", 200) ?? "" : "";
  switch (r?.outcome) {
    case "acted": {
      const front = r.front === "same" || r.front === "app" ? r.front : "other";
      const where = front === "same" ? "" : front === "app" ? " The app opened another window of its own." : " Another window is in front now.";
      return { done: true, words: `Done.${where}${note ? ` ${note}` : ""}`, front, ...(note.startsWith(screenWords("act-mouse-moved")) ? { mouse: true as const } : {}) };
    }
    case "partly": {
      const typed = whole(r.typed, 0, 1e6) ?? 0, of = whole(r.of, 0, 1e6) ?? 0;
      return { done: false, why: "changed", words: `Rig typed ${typed} of ${of} characters, then stopped: the keyboard left the box, a key was held, or you pressed Stop. Check the app.` };
    }
    case "stopped": return { done: false, why: "stopped", words: says || "You pressed Stop, so Rig stopped." };
    case "expired": return { done: false, why: "expired", words: says || screenWords("act-nonce") };
    // A worker that ended without an answer may have acted before it did.
    case "unsure": return { done: false, why: "changed", words: says || "Rig isn't sure what happened, so check the app." };
    case "refused": return { done: false, why: CHANGED.includes(says) ? "changed" : "refused", words: says || SCREEN_ODD };
    default: return refusedResult(SCREEN_ODD);
  }
}
