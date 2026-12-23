// The demo PCs' screens, keyboard and mouse settings and Ready for games values, and the three native ops that change
// them (`display`, `input`, `directx`), read, applied and undone the way the helper would, so the demo shows each
// value change and come back.
//
// Atlas, the tower: an LG 27GP850 as its main screen at 60 of 165 Hz with HDR off, and a Dell P2422H to its right; an
// English (UK) keyboard beside English (US), switched with Left Alt + Shift; Game Bar recording all the time and GPU
// scheduling never set, so it's ready for games on 2 of 7. Pebble, the laptop: one OLED screen at 150%, everything
// set for games.

import { appliedHelperStep, checkStep, runRows, stepsTitle, type ApplyReply, type HelperStep, type PreviewReply, type RunResult, type UndoReply } from "../change";
import type { ApplyMeta, Change } from "../client";
import { displayLine, KEEP_SECONDS, withDisplayChange, type DisplayOp, type ScreenInfo, type ScreensRead, placeProblem } from "../screens";
import { inputLine, removeProblem, withInputChange, type InputOp, type InputRead, type Keyboard } from "../inputSettings";
import { withDirectx, directxValue, type DirectxOp, type GameReadyRead } from "../gameReady";
import { demoSettingsRead } from "./cards";
import type { Inventory } from "../telemetry";

/** What the demo keeps for one PC. `hags` and `history` are how the PC came; a recipe change made in the demo wins over them. */
export interface DemoSgi { layout: ScreenInfo[]; input: InputRead; dx: string | null; hags: number | null; history: number | null }

const modes = (list: [number, number, number[]][]) => list.map(([width, height, rates]) => ({ width, height, rates }));

export function demoSgiFor(inv: Inventory): DemoSgi {
  const laptop = inv.machine.kind === "laptop";
  const pebble = inv.machine.id === "demo-pebble";
  const layout: ScreenInfo[] = inv.displays.map((d, i) => {
    const lg = d.name === "LG 27GP850";
    const internal = d.connection === "internal";
    return {
      name: d.name, x: i === 0 ? 0 : inv.displays.slice(0, i).reduce((x, p) => x + p.width, 0), y: 0, width: d.width, height: d.height, hz: d.refreshHz, primary: d.primary,
      ...(internal ? { internal: true } : {}),
      scale: internal ? 150 : 100, scales: internal ? [100, 125, 150, 175, 200] : lg ? [100, 125, 150] : [100, 125],
      recommended: internal ? 175 : 100,
      hdr: lg || (internal && pebble) ? "off" : null,
      modes: lg ? modes([[2560, 1440, [165, 144, 120, 60]], [1920, 1080, [144, 120, 60]], [1280, 720, [60]]])
        : internal ? modes([[2880, 1800, [120, 60]], [1920, 1200, [120, 60]], [1280, 800, [60]]])
        : modes([[1920, 1080, [60]], [1680, 1050, [60]], [1280, 720, [60]]]),
    };
  });
  const us: Keyboard = { id: "0409:00000409", language: "English (United States)", layout: "US" };
  const uk: Keyboard = { id: "0809:00000809", language: "English (United Kingdom)", layout: "United Kingdom" };
  return {
    layout,
    input: { keyboards: laptop ? [us] : [us, uk], hotkey: laptop ? "ctrlShift" : "altShift", pointerSpeed: laptop ? 12 : 10, precision: laptop, repeatDelay: 1, repeatRate: 31, cursorSize: 1, textSize: 100 },
    dx: pebble ? "SwapEffectUpgradeEnable=1;VRROptimizeEnable=1;" : null,
    hags: pebble ? 2 : null,
    history: laptop ? 0 : 1,
  };
}

/** The screens as the helper would read them: the refresh rate and resolution from the inventory, which the refresh rate fix changes too. */
export function demoScreensRead(inv: Inventory, st: DemoSgi): ScreensRead {
  return {
    screens: st.layout.map((s) => {
      const d = inv.displays.find((x) => x.name === s.name);
      return structuredClone(d ? { ...s, hz: d.refreshHz, width: d.width, height: d.height, primary: s.primary } : s);
    }),
  };
}

/** The Ready for games read on a demo PC: how it came, with the recipe changes made in the demo still made. */
export function demoGameReady(st: DemoSgi, changes: Change[]): GameReadyRead {
  const read = demoSettingsRead(changes);
  const set = (id: string) => { const v = read.get(id)?.[0]; return v != null && /^\d+$/.test(v) ? Number(v) : null; };
  // A recipe change made in the demo wins; Windows' own value for Game Bar's recording is off, which is how most PCs come.
  const madeHags = changes.some((c) => c.status === "applied" && c.applied.some((a) => a.step.kind === "command" && /HwSchMode/.test(a.step.cmd.run)));
  const madeHistory = changes.some((c) => c.status === "applied" && c.applied.some((a) => a.step.kind === "command" && /HistoricalCaptureEnabled/.test(a.step.cmd.run)));
  return { hags: madeHags ? set("hags") : st.hags, dx: st.dx, scheduling: { supported: true, on: st.hags === 2 }, capture: 1, history: madeHistory ? set("backgroundRecording") : st.history, policy: null, build: 26100 };
}

// ----- The three ops -----

type SgiOp = DisplayOp | InputOp | DirectxOp;
export const isSgiOp = (step: HelperStep): step is Extract<HelperStep, { kind: "native" }> & { op: SgiOp } =>
  step.kind === "native" && (step.op.name === "display" || step.op.name === "input" || step.op.name === "directx");

interface PcLike { inv: Inventory; changes: Change[]; sgi: DemoSgi }

function lineOf(p: PcLike, op: SgiOp): string {
  if (op.name === "display") return displayLine(op, demoScreensRead(p.inv, p.sgi).screens);
  if (op.name === "input") return inputLine(op, p.sgi.input);
  const v = directxValue(p.sgi.dx, op.setting);
  return v === null ? "not set" : v ? "on" : "off";
}

/** Why the helper would refuse it here, or null. */
function problemOf(p: PcLike, op: SgiOp): string | null {
  if (op.name === "display") {
    const screens = demoScreensRead(p.inv, p.sgi).screens;
    const s = screens.find((d) => d.name === op.screen);
    if (!s) return `There's no screen called ${op.screen}.`;
    if (op.set === "mode" && !s.modes.some((m) => m.width === op.width && m.height === op.height && m.rates.includes(op.hz))) return `${op.screen} doesn't offer that resolution and refresh rate.`;
    if (op.set === "scale" && !s.scales.includes(op.scale)) return `${op.screen} doesn't offer ${op.scale}%.`;
    if (op.set === "hdr" && !s.hdr) return `${op.screen} can't show HDR.`;
    if (op.set === "main" && s.primary) return `${op.screen} is already the main screen.`;
    if (op.set === "place") return placeProblem(screens, op.screen, op.beside, op.side);
    return null;
  }
  if (op.name === "input" && op.set === "removeKeyboard") return removeProblem(p.sgi.input, op.keyboard);
  return null;
}

/** Whatever Undo needs, by undo id, while the change stands. */
type Kept = { op: SgiOp; read: string; layout?: ScreenInfo[]; input?: InputRead; dx?: string | null; displays?: Inventory["displays"] };

export class DemoSgiOps {
  private waiting = new Map<string, { step: HelperStep; read: string }>();
  private kept = new Map<string, Kept>();
  private used = new Set<string>();
  private n = 0;

  preview(p: PcLike, step: HelperStep, tainted: boolean): PreviewReply {
    const verdict = checkStep(step, { tainted });
    if (verdict.status === "refused") return { outcome: "refused", verdict };
    const op = (step as { op: SgiOp }).op;
    const no = problemOf(p, op);
    if (no) return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: `${no} Nothing changed.`, commands: [], rulesVersion: verdict.rulesVersion } };
    const nonce = `demo-sgi-${++this.n}`;
    const read = lineOf(p, op);
    this.waiting.set(nonce, { step, read });
    return { outcome: "ready", nonce, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), verdict, read, touches: [] };
  }

  owns = (nonce: string) => nonce.startsWith("demo-sgi-");
  ownsUndo = (id: string) => id.startsWith("undo-sgi-");

  apply(id: string, p: PcLike, nonce: string, meta: ApplyMeta): ApplyReply {
    const w = this.waiting.get(nonce);
    if (!w || this.used.has(nonce)) return { outcome: "expired" };
    this.used.add(nonce);
    this.waiting.delete(nonce);
    const op = (w.step as { op: SgiOp }).op;
    // Unique across demo clients too, as the helper's own record ids are: a card keeps what the person chose by this id.
    const undoId = `undo-sgi-${++this.n}-${Math.random().toString(36).slice(2, 8)}`;
    const kept: Kept = { op, read: w.read };
    if (op.name === "display") {
      kept.layout = structuredClone(p.sgi.layout);
      kept.displays = structuredClone(p.inv.displays);
      const next = withDisplayChange(demoScreensRead(p.inv, p.sgi).screens, op);
      p.sgi.layout = next;
      // The inventory holds the resolution and refresh rate, which the rest of the demo reads.
      for (const d of p.inv.displays) {
        const s = next.find((x) => x.name === d.name);
        if (s) { d.width = s.width; d.height = s.height; d.refreshHz = s.hz; d.primary = s.primary; }
      }
    } else if (op.name === "input") {
      kept.input = structuredClone(p.sgi.input);
      p.sgi.input = withInputChange(p.sgi.input, op);
    } else {
      kept.dx = p.sgi.dx;
      p.sgi.dx = withDirectx(p.sgi.dx, op.setting, op.on);
    }
    this.kept.set(undoId, kept);
    const result: RunResult = { before: w.read, after: lineOf(p, op), touches: [], output: "", alsoChanged: [], ...(op.name === "display" ? { keep: { id: undoId, seconds: KEEP_SECONDS, at: Date.now() } } : {}) };
    const undo = { kind: "native" as const, id: undoId, outside: [], fingerprint: `demo-${undoId}` };
    const rows = runRows(result, w.step);
    p.changes.unshift({
      id: Math.random().toString(36).slice(2, 10), machineId: id, at: new Date().toISOString(), title: meta.title ?? stepsTitle([w.step]), by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows,
      tier: 1, applied: [appliedHelperStep(w.step, undo, rows, { before: result.before, after: result.after })], from: meta.from,
    });
    return { outcome: "applied", result, undo };
  }

  undo(p: PcLike, undoId: string): UndoReply {
    const k = this.kept.get(undoId);
    const c = p.changes.find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === undoId));
    if (!k || !c || c.status === "undone") return { outcome: "unknown" };
    if (k.layout) p.sgi.layout = k.layout;
    if (k.displays) p.inv.displays = k.displays;
    if (k.input) p.sgi.input = k.input;
    if ("dx" in k) p.sgi.dx = k.dx ?? null;
    this.kept.delete(undoId);
    c.status = "undone";
    return { outcome: "undone", printed: lineOf(p, k.op), left: [] };
  }

  /** The demo has no helper to put a screen change back by itself, so Keep always finds it standing. */
  keep(undoId: string): "kept" | "unknown" {
    return this.kept.has(undoId) ? "kept" : "unknown";
  }
}
