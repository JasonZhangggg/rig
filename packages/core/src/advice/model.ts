// Tuning advice: what to set on exactly these parts, what it gains, what can go wrong, how to test it and how to go back.
// Rig only advises. Nothing here changes a PC, and a step Rig already does through a card of its own points at that card.
//
// A piece is short on purpose: a title, the values, the gain and the risk are what the page shows. The rest opens on a
// press, one short line each (limits in WORDS, held by test/adviceCheck.ts).
import type { Step } from "../change";
import type { HistoryPoint, HelpLink, PC } from "../model";
import type { TestResult } from "../pcTest";
import type { PCEvent, RecordingSample, SensorRef } from "../recordings";
import type { CardVolts } from "../cardVolts";
import type { SheetPart } from "../sheet/model";
import type { Tool } from "./tools";

export type NonEmpty<T> = [T, ...T[]] | [...T[], T];

/** One value to change. `where`: the menu it's under, by the names its maker uses. */
export interface Setting { what: string; now?: string; to: string; where?: string }

/** What can go wrong, the worst of it. files: a wrong bit can end up in a saved file, so back up and test first. */
export type Risk = "none" | "low" | "files" | "crash" | "heat";
export const RISK_WORDS: Record<Risk, string> = { none: "No risk", low: "Low risk", files: "Can corrupt files", crash: "Can crash", heat: "Runs hotter" };

/**
 * Where a figure comes from. read: a fact on this PC's sheet. math: worked out, with the sum. standard: JEDEC and the
 * like. maker: the part's or the board's maker. test: someone's measurement on other parts, never a promise.
 */
export type Basis = { kind: "read" | "math"; say: string } | { kind: "standard" | "maker" | "test"; say: string; url: string };

/** Something Rig already has for it: a page, a tab, a dialog, or one of its own changes on the usual card. */
export type Opens = HelpLink | { label: string; change: Step };

interface AdviceBase {
  /** "mem.tighter". The same on every PC. With several units of a part, `unit` tells them apart. */
  id: string;
  part: SheetPart;
  /** UnitFacts.id. */
  unit?: string;
  title: string;
  /** Why on this PC, in one line. */
  why?: string;
  basis: NonEmpty<Basis>;
  opens?: Opens;
  /** Where it goes among others of its state, low first. See ORDER. */
  order: number;
}

/** A change worth making. careful: put this right before tuning anything. try: optional. */
export interface AdviceChange extends AdviceBase {
  state: "careful" | "try";
  set: NonEmpty<Setting>;
  gain: string;
  risk: Risk;
  /** In order, after which `test`. */
  steps: string[];
  test: NonEmpty<string>;
  undo: NonEmpty<string>;
  /** The setting itself, to be drawn and moved, with how far it may go. Without one, `set` is all there is to show. */
  tool?: Tool;
}
/** Nothing to change: it's set right, or best left alone. `is`: the value it has, to show beside the title. */
export interface Right extends AdviceBase { state: "right"; is?: string }
/** Can't be done on this PC. `by`: the part or the rule that stops it. `costs`: what that costs, in a few words. */
export interface Blocked extends AdviceBase { state: "blocked"; by: string; costs?: string }
/** Rig has to see something first. `need`: what, as something to do. */
export interface Waiting extends AdviceBase { state: "waiting"; need: string; /** Minutes Rig has seen, of those it needs. */ seen?: { have: number; of: number } }

export type Advice = AdviceChange | Right | Blocked | Waiting;
export type AdviceState = Advice["state"];
export const isChange = (a: Advice): a is AdviceChange => a.state === "careful" || a.state === "try";

/** Low first, inside a state. */
export const ORDER = { safety: 0, big: 10, small: 20, fine: 30, last: 40 } as const;

/** The most words a line may have. The page is a list of values, not text. */
export const WORDS = { title: 4, gain: 5, why: 14, line: 16 } as const;

/** What the rules may look at. Everything but the kind of PC can be missing, and a rule then says nothing or asks for it. */
export interface AdviceInput {
  pc: Pick<PC, "kind"> & Partial<Pick<PC, "units" | "readings" | "otherReadings" | "parts" | "drives" | "displays" | "settings" | "optane" | "battery" | "fans" | "board" | "cooler">>;
  now: number;
  /** Windows' and Rig's own log, for crashes, driver resets and memory test results. */
  events?: readonly PCEvent[];
  /** Ten-minute windows. */
  history?: readonly HistoryPoint[];
  /** The background log's samples, 30 seconds apart. */
  samples?: readonly RecordingSample[];
  /** What each sample's `all` refers to, in order (Recording.sensors). Without it the fans and the card's watts can't be read from them. */
  sensors?: readonly SensorRef[];
  /** What the graphics cards run at under load, by voltage (RigClient.cardVolts). */
  volts?: readonly CardVolts[];
  /** Rig's own load and drive tests, newest first. */
  tests?: readonly TestResult[];
  /** The memory timings in use, as the person typed them from CPU-Z or the BIOS ("16-18-18-36"). */
  ramTimings?: string;
  /** What the person typed for their power supply. */
  psuWatts?: number;
}
