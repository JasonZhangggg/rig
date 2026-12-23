// Computer use: what Rig's AI can ask of the PC's windows, and the one gate every acting step goes through.
// The AI (packages/ai) only calls a ComputerHost. The app (LocalClient on the desktop) implements it: looking goes to
// the helper after the person allowed Rig to look at that app in this chat; acting asks the helper to classify the
// action, runs `decide` (permissions.ts) with the mode and Always allows the app keeps, shows a card when it asks, and
// only then sends the helper the nonce. Nothing here can set the mode or a grant: only the person's own presses can.

import type { Classified, Mode } from "./permissions";

/** A top-level window the person can see. `window` is the helper's handle for it, valid while the window lives. */
export interface ScreenWindow {
  window: string;
  title: string;
  image: string;
  signer: string | null;
  /** Rig's own name for the app when it is one Rig knows (rules/apps.json), like "Settings" or "MSI Center". */
  known?: string;
  /** Why Rig won't look at or touch this window, in plain words. */
  refused?: string;
  /** Why Rig won't act in this window, though it may look at it (File Explorer, a browser, a terminal), in plain words. */
  actRefused?: string;
}

/** One window's picture, scaled to fit the model's limits. Coordinates the model sends back are in this picture's pixels. */
export interface ScreenShot {
  window: string;
  /** Base64 PNG. */
  png: string;
  width: number;
  height: number;
  /** Picture pixels per screen pixel, as screen.classify takes it. */
  scale: number;
  /** The look counts as outside content (another app's text), which every shot and tree does. */
  clean: boolean;
}

/** One control in a window's UI Automation tree, by the helper's id for it in this tree. */
export interface TreeNode {
  id: string;
  /** Rig's plain words for its type, like "check box". */
  kind: string;
  /** The app's own words, at most 80 plain characters. */
  name: string;
  automationId?: string;
  value?: string;
  /** For a toggle: on, off or mixed. */
  state?: "on" | "off" | "mixed";
  selected?: boolean;
  expanded?: boolean;
  enabled: boolean;
  /** The element verbs this control takes. */
  verbs: ElementVerb[];
  children?: TreeNode[];
}

export interface ScreenTree {
  window: string;
  /** Valid until it expires; an element action names it with a node id. */
  treeId: string;
  expiresAt: string;
  root: TreeNode;
  /** Nodes left out to keep it short. */
  more: number;
}

export type ElementVerb = "invoke" | "toggle" | "select" | "expand" | "collapse" | "setValue" | "focus";

/** What the AI wants to do in one window: a UI Automation verb on a tree node, or a computer-toolset member in picture pixels. */
export type ScreenAction =
  | { via: "element"; treeId: string; node: string; verb: ElementVerb; value?: string }
  | { via: "pointer"; member: "left_click" | "double_click" | "right_click" | "mouse_move" | "scroll"; coordinate: [number, number]; scale: number; scroll?: { direction: "up" | "down" | "left" | "right"; amount: number }; modifiers?: string }
  | { via: "keys"; member: "type" | "key"; text: string };

/** How one acting step ended, in words for the AI and the person. */
export type ActResult =
  /** `mouse`: the person moved the mouse while Rig clicked. `change`: which way a switch went. */
  | { done: true; words: string; front: "same" | "app" | "other"; mouse?: true; change?: { from: string; to: string } }
  | { done: false; why: "denied" | "refused" | "changed" | "stopped" | "plan" | "expired"; words: string };

/** What the gate shows on a card and gets back. The UI implements `ask`; the app's gate calls it. */
export interface PermissionAsk {
  classified: Classified;
  /** Rig's name for the app: its name in rules/apps.json, or its program's file name. For "Always allow in <app>". */
  app: string;
  /** Plain words: what Rig is about to do. Built by Rig's code from the classification, never the model's words. */
  doing: string;
  why: string;
  canAlways: boolean;
  /** What Rig would type, the value it would set or the keys it would press: the AI's words, shown labelled as such. */
  text?: string;
  /** Which way a switch goes, in Rig's words: "Off" to "On". */
  change?: { from: string; to: string };
  /** The person moved the mouse while Rig did the step before this one. */
  mouse?: true;
  /** The last picture of the window and the spot in it the step would land on, in picture pixels, for the card to crop. */
  crop?: { png: string; width: number; height: number; at: [number, number] };
}

/**
 * Who is driving, for the app's gate. Only Rig's own chat (the API key way) gets the person's mode and Always allows;
 * Rig's Claude Code runs and AI apps over MCP always ask. `chat` keys what the gate keeps for a conversation (which apps
 * the person let Rig look at), so it holds across answers and across an MCP peer's calls, each of which gets a new host.
 * `tainted`: the conversation has read outside text (the web, a manual) that the gate can't see; it only ever adds asks.
 */
export interface ComputerCaller {
  by: "chat" | "claude-code" | "mcp";
  chat: string;
  tainted?: () => boolean;
  /** An MCP peer's own name for itself, from its hello. The gate shows it on cards only when it is a short plain name. */
  app?: string;
}

export interface ComputerHost {
  /** The current mode, for the AI's words only. The gate reads it again at act time. */
  mode(): Mode;
  windows(): Promise<ScreenWindow[]>;
  /** Opens a known app (rules/apps.json) the way Rig knows how, and answers its window. Counts as acting: it goes through the gate. */
  open(app: string): Promise<ScreenWindow | ActResult>;
  /** Looking: asks the person once per app per chat before the first shot or tree of it. */
  shot(window: string): Promise<ScreenShot | ActResult>;
  tree(window: string, opts?: { depth?: number; find?: string }): Promise<ScreenTree | ActResult>;
  /** Acting: classify, decide, maybe ask, then act. One call per step; the AI never sees a nonce. A window with `actRefused` is refused here without a card. */
  act(window: string, action: ScreenAction): Promise<ActResult>;
  /** The answer (or the MCP call) ended: Stop leaves the chat box once no answer is driving. */
  done(): void;
}

/**
 * The helper's screen verbs, one call each, with its answers already read at the boundary (screenReplies.ts). LocalClient
 * implements it over the helper; the gate is the only caller. A refusal comes back as an ActResult, or for `classify` as
 * a classification with `refused` and no nonce.
 */
export interface ScreenHelper {
  windows(): Promise<ScreenWindow[]>;
  open(app: string): Promise<ScreenWindow | ActResult>;
  shot(window: string): Promise<ScreenShot | ActResult>;
  tree(window: string, opts?: { depth?: number; find?: string }): Promise<ScreenTree | ActResult>;
  classify(window: string, action: ScreenAction): Promise<Classified>;
  /** Does the one step a nonce was issued for. A window, program or control that isn't what was classified answers `changed`. */
  act(nonce: string): Promise<ActResult>;
}
