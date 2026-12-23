// A real-looking motherboard built from its layout record (core build.ts BoardShape): a printed circuit
// board with its traces, silkscreen names and mounting holes, and every slot, header, heatsink and
// connector drawn as the part it is. Used by the board view and, lighter, inside the tower.
//
// Board frame (see parts3d.ts): X = u / 100 (rear edge to front edge), Y = -v / 100 (top edge down),
// Z up from the board's surface.
import * as THREE from "three";
import type { BoardItem, BoardShape } from "@rig/core";
import { brushed, canvasTex, rng, span, type Kit, type MatOpts } from "./parts3d";
import { Batch, chamferSlab, cpuLid, cutRect, makeCpu, planarUV } from "./drives3d";

/** Shape (sx, sy) pressed out along sz, turned so sx runs along X, sy up Z and the press along -Y. */
const PRESS_Y = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
/** Shape (sx, sy) pressed out along sz, turned so sx runs along Y, sy up Z and the press along X. */
const PRESS_X = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);
const pts = (p: [number, number][]) => new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
/** A cross-section (across, up) pressed out along X over `len`, centered on X = 0. */
function alongX(shape: THREE.Shape | THREE.Shape[], len: number, c = 0) {
  const g = c > 0 ? chamferExtrude(shape, len, c) : new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false, curveSegments: 3 });
  g.applyMatrix4(PRESS_X);
  return g.translate(-len / 2, 0, 0);
}
/** A cross-section (across, up) pressed out along Y over `len`, centered on Y = 0. */
function alongY(shape: THREE.Shape | THREE.Shape[], len: number, c = 0) {
  const g = c > 0 ? chamferExtrude(shape, len, c) : new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false, curveSegments: 3 });
  g.applyMatrix4(PRESS_Y);
  return g.translate(0, len / 2, 0);
}
function chamferExtrude(shape: THREE.Shape | THREE.Shape[], depth: number, c: number) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * c, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelOffset: -c, bevelSegments: 1, curveSegments: 3 });
  return g.translate(0, 0, c);
}
const screwGeo = (r: number) => new THREE.CylinderGeometry(r, r * 1.08, 0.012, 10).rotateX(Math.PI / 2);


/**
 * Brushed metal seen from above: a flat face turned to the camera mirrored the room's bright ceiling and drew white,
 * so these faces take only a little of the room and stay rough enough to read as satin.
 */
function satin(m: THREE.Material): THREE.Material {
  (m as THREE.MeshStandardMaterial).envMapIntensity = 0.35;
  return m;
}

export const PITCH = 0.0254; // 2.54 mm between header pins

export interface BoardNode {
  item: BoardItem;
  group: THREE.Group;
  /** Every material the item uses, so the view can light or dim it. */
  mats: THREE.Material[];
  /** The header's bare pins, when the board was built with them. */
  pins: HeaderPins | null;
  /** Where each pin sits, in the item's own frame. */
  pinAt: THREE.Vector3[];
  /** Height of the item's top above the board. */
  top: number;
}

/** The number printed for a pin; kept in @rig/core with the pinouts it numbers. */
export { pinNumber } from "@rig/core";

/** Headers whose pins sit inside a plastic housing (power plugs, the 19-pin USB 3 header) rather than bare. */
export const housed = (it: BoardItem) => it.kind === "power" || it.kind === "sata" || (it.kind === "usb" && !!it.pins && it.pins.cols * it.pins.rows >= 19);

// ---------- the printed circuit board ----------
type Rect = { u: number; v: number; w: number; h: number };
const inside = (r: Rect, u: number, v: number, pad = 0) => u > r.u - pad && u < r.u + r.w + pad && v > r.v - pad && v < r.v + r.h + pad;

/** Where the ATX standoffs go for this board, kept clear of anything on it. */
export function mountHoles(board: BoardShape): [number, number][] {
  const us = [6, board.w * 0.5, board.w - 6], vs = [10, board.h * 0.54, board.h - 10];
  const out: [number, number][] = [];
  for (const u of us) for (const v of vs) {
    let pu = u, pv = v;
    for (let k = 0; k < 12 && board.items.some((it) => inside(it, pu, pv, 4)); k++) { pv += 4; pu += k % 2 ? -3 : 3; }
    if (!board.items.some((it) => inside(it, pu, pv, 4))) out.push([pu, pv]);
  }
  return out;
}

/** How light the solder mask's black is drawn, as a share of white (linear), like LOOK.blackLevel for plain colors. */
const PCB_LIFT = 0.04;

function pcbTexture(board: BoardShape, ppm: number) {
  return canvasTex(`pcb-${board.model}-${ppm}`, Math.round(board.w * ppm), Math.round(board.h * ppm), (g, W, H) => {
    const P = (mmv: number) => mmv * ppm;
    const r = rng(11);
    // A painted map keeps its own blacks (lookShader lifts only plain colors), so the solder mask is lifted here as
    // every other near-black part is: black PCB reflects a few percent of the light, and with none its slots, edges and
    // silkscreen sank into one black sheet wherever the card shades it.
    g.fillStyle = "#" + new THREE.Color(board.color).multiplyScalar(1 - PCB_LIFT).addScalar(PCB_LIFT).getHexString();
    g.fillRect(0, 0, W, H);
    // Weave of the board material, barely there
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.018})`; g.fillRect(r() * W, r() * H, P(0.6), P(0.6)); }
    const clear = (u: number, v: number, pad = 1.5) => !board.items.some((it) => inside(it, u, v, pad)) && u > 2 && v > 2 && u < board.w - 2 && v < board.h - 2;

    // Copper traces under the solder mask: bundles between the big parts, short runs elsewhere
    g.strokeStyle = "rgba(255,255,255,0.055)"; g.lineWidth = P(0.25); g.lineCap = "round";
    const at = (id: string) => board.items.find((i) => i.id === id);
    const bundle = (u0: number, v0: number, u1: number, v1: number, n: number, gap: number, vertical: boolean) => {
      for (let k = 0; k < n; k++) {
        const o = (k - n / 2) * gap;
        g.beginPath();
        if (vertical) { g.moveTo(P(u0 + o), P(v0)); g.lineTo(P(u0 + o), P((v0 + v1) / 2 - Math.abs(u1 - u0) / 2)); g.lineTo(P(u1 + o), P((v0 + v1) / 2 + Math.abs(u1 - u0) / 2)); g.lineTo(P(u1 + o), P(v1)); }
        else { g.moveTo(P(u0), P(v0 + o)); g.lineTo(P((u0 + u1) / 2 - Math.abs(v1 - v0) / 2), P(v0 + o)); g.lineTo(P((u0 + u1) / 2 + Math.abs(v1 - v0) / 2), P(v1 + o)); g.lineTo(P(u1), P(v1 + o)); }
        g.stroke();
      }
    };
    const sock = at("socket"), dimm = board.items.find((i) => i.kind === "dimm"), pcie = at("pcie1"), chip = at("chipset");
    if (sock && dimm) bundle(sock.u + sock.w, sock.v + sock.h * 0.5, dimm.u - 1, dimm.v + 40, 36, 0.7, false);
    if (sock && pcie) bundle(sock.u + sock.w * 0.5, sock.v + sock.h, pcie.u + pcie.w * 0.55, pcie.v - 1, 28, 0.7, true);
    if (sock) bundle(sock.u + 4, sock.v + sock.h, sock.u - 20, sock.v + sock.h + 30, 14, 0.7, true);
    if (chip) { bundle(chip.u + chip.w, chip.v + 10, board.w - 14, chip.v + 30, 16, 0.7, false); bundle(chip.u, chip.v + 30, chip.u - 18, chip.v + 50, 14, 0.7, false); }
    for (let i = 0; i < 520; i++) {
      let u = r() * board.w, v = r() * board.h;
      if (!clear(u, v, 2)) continue;
      g.beginPath(); g.moveTo(P(u), P(v));
      const horiz = r() < 0.5;
      const l1 = 4 + r() * 18, j = 1.5 + r() * 4, dir = r() < 0.5 ? -1 : 1, dir2 = r() < 0.5 ? -1 : 1;
      if (horiz) { u += l1 * dir; g.lineTo(P(u), P(v)); u += j * dir; v += j * dir2; } else { v += l1 * dir; g.lineTo(P(u), P(v)); v += j * dir; u += j * dir2; }
      g.lineTo(P(u), P(v));
      if (horiz) u += (3 + r() * 10) * dir; else v += (3 + r() * 10) * dir;
      if (clear(u, v, 1)) { g.lineTo(P(u), P(v)); g.stroke(); g.fillStyle = "rgba(255,255,255,0.08)"; g.beginPath(); g.arc(P(u), P(v), P(0.45), 0, Math.PI * 2); g.fill(); }
    }
    // Small surface-mounted parts in the open areas
    for (let i = 0; i < 900; i++) {
      const u = r() * board.w, v = r() * board.h;
      if (!clear(u, v, 1.2)) continue;
      const big = r() < 0.08, w = big ? 1.6 : 0.9 + r() * 0.6, h = big ? 0.8 : 0.45 + r() * 0.2, rot = r() < 0.5;
      g.fillStyle = r() < 0.7 ? "#3a3530" : "#58534a";
      g.fillRect(P(u), P(v), P(rot ? h : w), P(rot ? w : h));
      g.fillStyle = "rgba(205,205,200,0.6)";
      g.fillRect(P(u), P(v), P(rot ? h : 0.2), P(rot ? 0.2 : h));
      g.fillRect(P(u + (rot ? 0 : w - 0.2)), P(v + (rot ? w - 0.2 : 0)), P(rot ? h : 0.2), P(rot ? 0.2 : h));
    }
    // A few chips with their legs
    for (let i = 0, made = 0; i < 300 && made < 7; i++) {
      const u = r() * board.w, v = r() * board.h, s = 5 + r() * 4;
      if (![[u, v], [u + s, v], [u, v + s], [u + s, v + s]].every(([a, b]) => clear(a, b, 2))) continue;
      made++;
      g.fillStyle = "rgba(205,205,200,0.55)";
      for (let k = 0.8; k < s - 0.5; k += 0.65) { g.fillRect(P(u - 0.6), P(v + k), P(s + 1.2), P(0.25)); g.fillRect(P(u + k), P(v - 0.6), P(0.25), P(s + 1.2)); }
      g.fillStyle = "#151617"; g.fillRect(P(u), P(v), P(s), P(s));
      g.fillStyle = "rgba(255,255,255,0.25)"; g.beginPath(); g.arc(P(u + 1), P(v + 1), P(0.4), 0, Math.PI * 2); g.fill();
    }
    // Printed accent lines in the maker's style
    g.strokeStyle = "rgba(150,155,162,0.22)"; g.lineCap = "butt";
    for (const [a, b, c, d, wdt] of [[board.w * 0.55, board.h, board.w, board.h * 0.78, 5], [board.w * 0.62, board.h, board.w, board.h * 0.83, 1.5], [0, board.h * 0.62, board.w * 0.12, board.h * 0.55, 2]]) {
      g.lineWidth = P(wdt); g.beginPath(); g.moveTo(P(a), P(b)); g.lineTo(P(c), P(d)); g.stroke();
    }

    // Silkscreen: outlines round headers and slots, pin 1 marks, printed names
    const silk = "rgba(222,225,228,0.82)";
    g.strokeStyle = silk; g.fillStyle = silk; g.lineWidth = P(0.28);
    g.font = `700 ${P(2.1)}px Arial, Helvetica, sans-serif`;
    g.textBaseline = "middle";
    for (const it of board.items) {
      if (["heatsink", "chipset", "io", "m2", "socket"].includes(it.kind)) continue;
      const m = 0.9;
      g.strokeRect(P(it.u - m), P(it.v - m), P(it.w + m * 2), P(it.h + m * 2));
      if (it.pins) {
        g.beginPath(); g.moveTo(P(it.u - m - 1.4), P(it.v - m)); g.lineTo(P(it.u - m - 1.4), P(it.v - m + 1.6)); g.lineTo(P(it.u - m - 0.2), P(it.v - m)); g.closePath(); g.fill();
      }
      if (!it.name || it.kind === "dimm") continue;
      const tw = g.measureText(it.name).width / ppm;
      let tu = it.u, tv = it.v + it.h + 3;
      if (tv > board.h - 2) tv = it.v - 3;
      if (tu + tw > board.w - 1) tu = board.w - 1 - tw;
      if (it.kind === "pcie") { tu = it.u; tv = it.v - 3; }
      g.fillText(it.name, P(tu), P(tv));
    }
    for (const it of board.items.filter((i) => i.kind === "dimm")) {
      g.save(); g.translate(P(it.u + it.w / 2), P(it.v + it.h + 4)); g.rotate(-Math.PI / 2);
      g.textAlign = "right"; g.fillText(`DIMM${it.name}`, 0, 0); g.restore();
    }
    // Mounting holes: plated rings round each standoff
    for (const [u, v] of mountHoles(board)) {
      g.fillStyle = "#b9b4a1"; g.beginPath(); g.arc(P(u), P(v), P(3.6), 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0c0c0d"; g.beginPath(); g.arc(P(u), P(v), P(1.8), 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = P(0.3);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.beginPath(); g.arc(P(u + Math.cos(a) * 2.7), P(v + Math.sin(a) * 2.7), P(0.35), 0, Math.PI * 2); g.stroke(); }
    }
  });
}

// ---------- the parts on it ----------
function holeGrid(cols: number, rows: number, color: string) {
  return canvasTex(`holes-${cols}x${rows}-${color}`, cols * 32, rows * 32, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.fillStyle = "#050505";
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { g.beginPath(); g.roundRect(c * 32 + 7, r * 32 + 7, 18, 18, 3); g.fill(); }
  });
}

/** The slabs' walls take their map's outermost pixels (planarUV): a dark rim there makes each wall a tone darker than
 *  the top it stands under, as a machined block's shadowed sides are. */
const darkWalls = (g: CanvasRenderingContext2D, w: number, h: number) => { g.strokeStyle = "#1a1c1f"; g.lineWidth = 4; g.strokeRect(0, 0, w, h); };

/** An M.2 heatsink's top as one map over its chamfered slab: brushed gunmetal, the slot's name and angled grooves. */
function m2Art(name: string) {
  return canvasTex(`m2-${name}`, 640, 192, (g, w, h) => {
    g.fillStyle = "#5f6369"; g.fillRect(0, 0, w, h);
    const r = rng(5);
    for (let i = 0; i < 500; i++) { const v = 120 + r() * 70; g.fillStyle = `rgba(${v},${v},${v},${r() * 0.12})`; g.fillRect(0, r() * h, w, 1); }
    // Grooves cut at an angle, each with its lit and shaded wall
    for (let k = 0; k < 5; k++) {
      const x = w * 0.36 + k * 30;
      g.fillStyle = "rgba(14,15,17,0.8)"; g.beginPath(); g.moveTo(x, h); g.lineTo(x + 46, 0); g.lineTo(x + 58, 0); g.lineTo(x + 12, h); g.fill();
      g.fillStyle = "rgba(220,224,228,0.35)"; g.beginPath(); g.moveTo(x + 12, h); g.lineTo(x + 58, 0); g.lineTo(x + 61, 0); g.lineTo(x + 15, h); g.fill();
    }
    g.fillStyle = "rgba(230,232,235,0.75)"; g.font = "italic 800 46px Arial, Helvetica, sans-serif"; g.textBaseline = "middle";
    g.fillText(name.replace("_", " "), 64, h / 2);
    darkWalls(g, w, h);
  });
}

/** The words on the chipset heatsink: only the line Rig knows the board's heatsink prints, never another maker's. */
export function chipsetWords(model: string): { name: string; line: string } {
  return /TOMAHAWK/i.test(model) ? { name: "TOMAHAWK", line: "MAG SERIES" } : { name: "", line: "" };
}

/** A heatsink cover's top: brushed gunmetal cut by grooves across it, each with a lit edge. Also its bump map. */
function grooveArt() {
  return canvasTex("vrm-grooves", 512, 64, (g, w, h) => {
    g.fillStyle = "#8a8a8a"; g.fillRect(0, 0, w, h);
    const r = rng(15);
    for (let i = 0; i < 300; i++) { const v = 120 + r() * 50; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(r() * w, 0, 1, h); }
    for (let x = 30; x < w - 24; x += 22) { g.fillStyle = "#1e1e1e"; g.fillRect(x, 0, 7, h); g.fillStyle = "#d0d0d0"; g.fillRect(x + 7, 0, 2, h); }
  });
}

/** The chipset heatsink's top: dark brushed metal with the maker's diagonal bands. */
function chipsetArt() {
  return canvasTex("chipset-body", 512, 460, (g, w, h) => {
    g.fillStyle = "#3a3d42"; g.fillRect(0, 0, w, h);
    const r = rng(9);
    for (let i = 0; i < 600; i++) { const v = 110 + r() * 80; g.fillStyle = `rgba(${v},${v},${v},${r() * 0.1})`; g.fillRect(0, r() * h, w, 1); }
    g.fillStyle = "#222428";
    g.beginPath(); g.moveTo(0, h * 0.18); g.lineTo(w, h * 0.5); g.lineTo(w, h * 0.68); g.lineTo(0, h * 0.36); g.fill();
    g.fillStyle = "#9095a0";
    g.beginPath(); g.moveTo(0, h * 0.12); g.lineTo(w, h * 0.44); g.lineTo(w, h * 0.465); g.lineTo(0, h * 0.145); g.fill();
    g.fillStyle = "rgba(200,204,210,0.5)";
    for (let k = 0; k < 6; k++) g.fillRect(w * 0.08 + k * 16, h * 0.86, 8, 8);
    darkWalls(g, w, h);
  });
}

/** The raised plate on the chipset heatsink with the board's name, satin aluminium. */
function nameplateArt(model: string) {
  return canvasTex(`nameplate-${model}`, 512, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#9da2a8"); grad.addColorStop(1, "#7c8187");
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    const r = rng(12);
    for (let i = 0; i < 400; i++) { const v = 150 + r() * 90; g.fillStyle = `rgba(${v},${v},${v},${r() * 0.12})`; g.fillRect(0, r() * h, w, 1); }
    g.fillStyle = "rgba(24,25,28,0.88)"; g.font = "italic 800 70px Arial, Helvetica, sans-serif"; g.textBaseline = "middle"; g.textAlign = "center";
    g.fillText(chipsetWords(model).name, w / 2, h * 0.44);
    g.font = "700 26px Arial, Helvetica, sans-serif"; g.fillStyle = "rgba(24,25,28,0.6)";
    g.fillText(chipsetWords(model).line, w / 2, h * 0.7);
    darkWalls(g, w, h);
  });
}

/** The rear I/O shroud's top plate: satin metal with a dark band and the board's name running along it. */
function ioArt(model: string) {
  return canvasTex(`io-${model}`, 160, 900, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#8d9298"); grad.addColorStop(1, "#6f747a");
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    const r = rng(14);
    for (let i = 0; i < 500; i++) { const v = 150 + r() * 80; g.fillStyle = `rgba(${v},${v},${v},${r() * 0.12})`; g.fillRect(r() * w, 0, 1, h); }
    g.fillStyle = "#26282c";
    g.beginPath(); g.moveTo(0, h * 0.8); g.lineTo(w, h * 0.72); g.lineTo(w, h * 0.78); g.lineTo(0, h * 0.86); g.fill();
    g.save(); g.translate(w * 0.5, h * 0.62); g.rotate(-Math.PI / 2);
    g.fillStyle = "rgba(22,23,26,0.9)"; g.font = "italic 800 74px Arial, Helvetica, sans-serif"; g.textBaseline = "middle"; g.textAlign = "left";
    g.fillText(chipsetWords(model).name, 0, 0);
    g.restore();
  });
}

function sataFace() {
  return canvasTex("sata-face", 256, 256, (g, w, h) => {
    g.fillStyle = "#1a1b1d"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#050505";
    for (const [x, y] of [[20, 24], [20, 140], [136, 24], [136, 140]]) {
      g.fillRect(x, y, 100, 80);
      g.fillStyle = "#1a1b1d"; g.fillRect(x + 14, y + 30, 70, 14); g.fillRect(x + 14, y + 30, 14, 34); g.fillStyle = "#050505";
    }
  });
}

/**
 * A header's bare pins, drawn as one instanced mesh so a board's pins cost a draw call per header rather than one
 * per pin (twice, with the shadow pass). Pins are addressed by their index in grid order. While a header shows its
 * pin map, its named runs of pins are painted: each run moves into an instanced mesh of its own material.
 */
export class HeaderPins {
  /** Every mesh drawing this header's pins; the first holds the pins in their own gold. */
  readonly meshes: THREE.InstancedMesh[];
  private readonly scale: THREE.Vector3[];
  private readonly lit = new Set<number>();
  private holder: { mesh: THREE.InstancedMesh; pins: number[] }[] = [];

  constructor(private readonly group: THREE.Group, private readonly geo: THREE.BufferGeometry, gold: THREE.Material, readonly at: THREE.Vector3[], readonly present: boolean[]) {
    this.scale = at.map(() => new THREE.Vector3(1, 1, 1));
    const pins = at.map((_, i) => i).filter((i) => present[i]);
    const base = new THREE.InstancedMesh(geo, gold, pins.length);
    base.castShadow = true;
    group.add(base);
    this.meshes = [base];
    this.holder = [{ mesh: base, pins }];
    this.layout();
  }

  /** The pin a raycast hit landed on, if it hit one of these pins. */
  pinOf(hit: THREE.Intersection): number | undefined {
    if (hit.instanceId === undefined) return undefined;
    return this.holder.find((h) => h.mesh === hit.object)?.pins[hit.instanceId];
  }

  worldPos(i: number, out: THREE.Vector3) { return out.copy(this.at[i]).applyMatrix4(this.group.matrixWorld); }

  setScale(i: number, x: number, y: number, z: number) {
    if (!this.present[i]) return;
    this.scale[i].set(x, y, z);
    this.layout();
  }
  isLit(i: number) { return this.lit.has(i); }
  setLit(i: number, on: boolean) { if (on) this.lit.add(i); else this.lit.delete(i); }

  /** Draws each run of pins in its own material; pins in no run keep their gold. */
  paint(runs: { pins: number[]; material: THREE.Material }[]) {
    this.unpaint();
    const base = this.holder[0];
    const taken = new Set<number>();
    for (const run of runs) {
      const pins = run.pins.filter((i) => this.present[i] && !taken.has(i));
      if (!pins.length) continue;
      pins.forEach((i) => taken.add(i));
      const mesh = new THREE.InstancedMesh(this.geo, run.material, pins.length);
      mesh.castShadow = base.mesh.castShadow;
      mesh.receiveShadow = base.mesh.receiveShadow;
      Object.assign(mesh.userData, base.mesh.userData);
      this.group.add(mesh);
      this.meshes.push(mesh);
      this.holder.push({ mesh, pins });
    }
    base.pins = base.pins.filter((i) => !taken.has(i));
    this.layout();
  }

  unpaint() {
    if (this.holder.length === 1) return;
    for (const h of this.holder.slice(1)) { h.mesh.removeFromParent(); h.mesh.dispose(); }
    this.meshes.length = 1;
    this.holder = [{ mesh: this.meshes[0], pins: this.at.map((_, i) => i).filter((i) => this.present[i]) }];
    this.layout();
  }

  private layout() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const { mesh, pins } of this.holder) {
      mesh.count = pins.length;
      pins.forEach((p, k) => mesh.setMatrixAt(k, m4.compose(this.at[p], q, this.scale[p])));
      mesh.instanceMatrix.needsUpdate = true;
      // Culling and picking go by the bounds of the instances, which move as pins grow and shrink.
      mesh.boundingBox = null;
      mesh.boundingSphere = null;
    }
  }
}

/**
 * The board and every part on it. `pins` draws each header pin (the board view); without it headers are
 * drawn as their plastic bases only (the tower, where pins are too small to see).
 */
export function makeBoard(kit: Kit, board: BoardShape, o: { pins?: boolean; ppm?: number; /** The processor's name as Windows gives it, for its lid. */ cpu?: string } = {}) {
  const group = new THREE.Group();
  const BW = board.w / 100, BH = board.h / 100;
  const pcbMat = kit.M(board.color, { rough: 0.55, metal: 0.05 });
  const pcb = span(0, BW, -BH, 0, -0.016, 0, pcbMat, 0.003);
  group.add(pcb);
  const art = new THREE.Mesh(new THREE.PlaneGeometry(BW, BH), kit.M("#ffffff", { map: pcbTexture(board, o.ppm ?? 7), rough: 0.62, metal: 0.05, envI: 0.35 }));
  art.position.set(BW / 2, -BH / 2, 0.0006);
  art.receiveShadow = true;
  group.add(art);

  const nodes: BoardNode[] = [];
  for (const it of board.items) {
    const g = new THREE.Group();
    const W = it.w / 100, H = it.h / 100;
    g.position.set((it.u + it.w / 2) / 100, -(it.v + it.h / 2) / 100, 0);
    const mats: THREE.Material[] = [];
    const M = (c: THREE.ColorRepresentation, op?: MatOpts) => { const m = kit.M(c, op); mats.push(m); return m; };
    const node: BoardNode = { item: it, group: g, mats, pins: null, pinAt: [], top: 0.05 };
    const black = () => M("#141517", { rough: 0.6 });
    switch (it.kind) {
      case "io": {
        // The shroud over the rear ports: a chamfered gunmetal body, a satin plate with the board's name on top
        const slant = Math.min(0.12, H * 0.2);
        const shape = pts([[-W / 2, -H / 2], [W / 2, -H / 2 + slant], [W / 2, H / 2], [-W / 2, H / 2]]);
        const cover = new THREE.Mesh(chamferSlab(shape, 0.3, 0.022), M("#2c2e32", { metal: 0.55, rough: 0.45, roughMap: brushed([1, 3]) }));
        cover.castShadow = true;
        g.add(cover);
        const px0 = -W / 2 + 0.03, px1 = W / 2 - 0.022, py0 = -H / 2 + slant * 0.9, py1 = H / 2 - 0.035;
        const plate = chamferSlab(pts([[px0, py0], [px1, py0 + slant * 0.75], [px1, py1], [px0, py1]]), 0.024, 0.011);
        plate.translate(0, 0, 0.296);
        const top = new THREE.Mesh(planarUV(plate, px0, px1, py0, py1), M("#ffffff", { map: ioArt(board.model), metal: 0.85, rough: 0.5, envI: 0.35 }));
        top.castShadow = true;
        g.add(top);
        // Rear ports sticking out past the board's edge
        const ports: [number, number, string][] = [[0.1, 0.2, "#d7d9dc"], [0.38, 0.14, "#2f6fd6"], [0.58, 0.14, "#d63a3a"], [0.78, 0.16, "#b9bcc0"], [1.0, 0.14, "#2f6fd6"], [1.24, 0.24, "#e2c35a"]];
        const pm = new Map<string, THREE.Material>(), pb = new Batch();
        for (const [y, h, c] of ports) {
          if (!pm.has(c)) pm.set(c, M(c, { metal: c === "#e2c35a" ? 0.9 : 0.3, rough: 0.45 }));
          pb.box(-W / 2 - 0.08, -W / 2 + 0.02, H / 2 - y - h, H / 2 - y, 0.02, 0.18, pm.get(c)!);
        }
        pb.build(g);
        node.top = 0.32;
        break;
      }
      case "heatsink": {
        // A power stage heatsink: a fin comb over a chamfered base, a faceted cover along the board's edge, a trim strip
        // and two screws. Built lying along X with its cover toward +Y, then turned for the one beside the ports.
        const along = W >= H, L = along ? W : H, T = along ? H : W;
        const body = M("#2e3136", { metal: 0.75, rough: 0.42, roughMap: brushed([2, 1]) });
        const grooves = grooveArt();
        const cap = M("#b9bec6", { metal: 0.8, rough: 0.45, map: grooves, bump: grooves, bumpScale: 2 });
        const trim = satin(M("#9a9fa6", { metal: 0.9, rough: 0.55 }));
        const b = new Batch(), turn = along ? null : new THREE.Matrix4().makeRotationZ(Math.PI / 2);
        const put = (geo: THREE.BufferGeometry, mat: THREE.Material) => b.add(turn ? geo.applyMatrix4(turn) : geo, mat);
        put(chamferSlab(cutRect(L, T), 0.05, 0.008), body);
        const yc = -T * 0.08, z1 = 0.215, pitch = 0.03, ft = 0.013, ch = 0.0045;
        const n = Math.floor((L - 0.03) / pitch), x0 = -((n - 1) * pitch + ft) / 2;
        const comb: [number, number][] = [[-L / 2 + 0.01, 0.045]];
        for (let k = 0; k < n; k++) {
          const xa = x0 + k * pitch, xb = xa + ft;
          comb.push([xa, 0.05], [xa, z1 - ch], [xa + ch, z1], [xb - ch, z1], [xb, z1 - ch], [xb, 0.05]);
        }
        comb.push([L / 2 - 0.01, 0.045]);
        const fy0 = -T / 2 + 0.006, fy1 = yc - 0.004;
        put(alongY(pts(comb), fy1 - fy0).translate(0, (fy0 + fy1) / 2, 0), body);
        put(planarUV(alongX(pts([[yc, 0.045], [T / 2, 0.045], [T / 2, 0.19], [T / 2 - 0.025, 0.245], [yc + 0.035, 0.245], [yc, 0.222]]), L - 0.004, 0.006), -L / 2, L / 2, yc, T / 2), cap);
        const sy = (yc + 0.035 + T / 2 - 0.025) / 2;
        put(chamferSlab(cutRect(L - 0.13, 0.022, 0, 0, sy), 0.007, 0.0025).translate(0, 0, 0.242), trim);
        for (const sx of [-1, 1]) put(screwGeo(0.013).translate(sx * (L / 2 - 0.035), sy, 0.249), trim);
        b.build(g);
        node.top = 0.25;
        break;
      }
      case "socket": {
        // The socket with a processor in it: black body, the processor, the steel load plate with its window, four
        // screws, the hinge tabs and the bent load lever along one side.
        const steel = satin(M("#a2a6ac", { metal: 0.85, rough: 0.8, roughMap: brushed([1, 1]) }));
        const plastic = M("#1b1c1f", { rough: 0.65 });
        // A processor is 40 mm square; a socket drawn larger (read from a manual, with its retention area) keeps it so.
        const size = Math.min(0.4, Math.min(W, H) - 0.03), SW = Math.min(W, size + 0.1), SH = Math.min(H, size + 0.1);
        const b = new Batch();
        b.add(chamferSlab(cutRect(SW, SH, 0.01), 0.014, 0.003), plastic);
        const cpu = makeCpu({ ...kit, M }, size, cpuLid(o.cpu));
        cpu.position.z = 0.012;
        g.add(cpu);
        const win = size * 0.84 + 0.012;
        const plate = cutRect(SW - 0.004, SH - 0.004, 0.014);
        plate.holes.push(cutRect(win, win, 0.012));
        b.add(chamferSlab(plate, 0.012, 0.003).translate(0, 0, 0.03), steel);
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.add(screwGeo(0.012).translate(sx * (SW / 2 - 0.022), sy * (SH / 2 - 0.022), 0.047), steel);
        for (const sx of [-1, 1]) b.box(sx * SW * 0.29 - 0.03, sx * SW * 0.29 + 0.03, SH / 2 - 0.01, SH / 2 + 0.022, 0, 0.04, steel);
        const rod = (len: number, x: number, y: number, alongX: boolean) =>
          b.at(new THREE.CylinderGeometry(0.008, 0.008, len, 8), steel, x, y, 0.028, 0, 0, alongX ? Math.PI / 2 : 0);
        rod(SH + 0.05, -SW / 2 - 0.03, 0, false);
        rod(0.05, -SW / 2 - 0.006, SH / 2 + 0.025, true);
        rod(0.06, -SW / 2 - 0.06, -SH / 2 - 0.025, true);
        b.at(new THREE.SphereGeometry(0.012, 8, 6), steel, -SW / 2 - 0.09, -SH / 2 - 0.025, 0.028);
        for (const sy of [-1, 1]) b.box(-SW / 2 - 0.045, -SW / 2 - 0.015, sy * (SH / 2 - 0.02) - 0.02, sy * (SH / 2 - 0.02) + 0.02, 0, 0.034, steel);
        b.build(g);
        node.top = 0.06;
        break;
      }
      case "dimm": {
        // A memory slot: a channel with its groove, the key, a fixed end and the latch that holds the stick
        const body = black(), latch = M("#2a2c2f", { rough: 0.5 });
        const wx = W / 2, gw = 0.009, top = 0.075, c = 0.006;
        const b = new Batch();
        b.add(alongY(pts([[-wx, 0], [wx, 0], [wx, top - c], [wx - c, top], [gw, top], [gw, 0.025], [-gw, 0.025], [-gw, top], [-wx + c, top], [-wx, top - c]]), H - 0.04), body);
        const ky = -H / 2 + H * 0.45;
        b.box(-gw, gw, ky - 0.008, ky + 0.008, 0.02, 0.062, body);
        b.add(chamferSlab(cutRect(W + 0.006, 0.04, 0, 0, -H / 2), 0.085, 0.004), body);
        const y0 = H / 2 - 0.02;
        b.add(alongX(pts([[y0, 0], [y0 + 0.08, 0], [y0 + 0.08, 0.065], [y0 + 0.06, 0.1], [y0 + 0.012, 0.1], [y0, 0.09]]), W + 0.012, 0.003), latch);
        b.build(g);
        node.top = 0.1;
        break;
      }
      case "pcie": {
        // An expansion slot: a channel with its groove and key; the graphics card slot wears steel armor and a latch
        const long = W > 0.5;
        const body = black();
        const hw = H / 2, gw = 0.008, top = 0.11, c = 0.006;
        const b = new Batch();
        b.add(alongX(pts([[-hw, 0], [hw, 0], [hw, top - c], [hw - c, top], [gw, top], [gw, 0.03], [-gw, 0.03], [-gw, top], [-hw + c, top], [-hw, top - c]]), W), body);
        const kx = -W / 2 + 0.115;
        b.box(kx - 0.009, kx + 0.009, -gw, gw, 0.025, 0.1, body);
        if (it.id === "pcie1" && long) {
          const steel = satin(M("#a4a8ae", { metal: 0.9, rough: 0.6, roughMap: brushed([4, 1]) }));
          const o = hw + 0.007, i = hw - 0.0005, lip = gw + 0.003;
          const left: [number, number][] = [[-o, 0.004], [-i, 0.004], [-i, top], [-lip, top], [-lip, top + 0.006], [-o + 0.003, top + 0.006], [-o, top + 0.003]];
          const right = left.map(([x, y]) => [-x, y] as [number, number]).reverse();
          b.add(alongX([pts(left), pts(right)], W + 0.02, 0.002), steel);
          b.add(chamferSlab(cutRect(0.02, 2 * o, 0, -W / 2 - 0.01, 0), top + 0.006, 0.003), steel);
        }
        if (long) {
          const x0 = W / 2 - 0.01;
          b.add(alongY(pts([[x0, 0], [x0 + 0.08, 0], [x0 + 0.08, 0.09], [x0 + 0.055, 0.135], [x0 + 0.015, 0.135], [x0, 0.12]]), H + 0.02, 0.003), M("#2a2c2f", { rough: 0.5 }));
        }
        b.build(g);
        node.top = 0.135;
        break;
      }
      case "m2": {
        // An M.2 heatsink: a chamfered slab with cut corners, its top painted with the slot's name and grooves, a
        // raised satin plate with an angled end, and its two screws. Drawn along X, turned when the slot stands up.
        const along = W >= H, L = along ? W : H, T = along ? H : W;
        const turn = along ? null : new THREE.Matrix4().makeRotationZ(Math.PI / 2);
        const k = Math.min(0.03, T * 0.15);
        const slabGeo = planarUV(chamferSlab(cutRect(L, T, k), 0.05, Math.min(0.008, T * 0.2)), -L / 2, L / 2, -T / 2, T / 2);
        const slab = new THREE.Mesh(turn ? slabGeo.applyMatrix4(turn) : slabGeo, M("#ffffff", { map: m2Art(it.name), metal: 0.8, rough: 0.5, envI: 0.35 }));
        slab.castShadow = true;
        g.add(slab);
        const steel = satin(M("#6c7177", { metal: 0.85, rough: 0.7, roughMap: brushed([3, 1]) }));
        const b = new Batch(), put = (geo: THREE.BufferGeometry) => b.add(turn ? geo.applyMatrix4(turn) : geo, steel);
        const xa = L * 0.12, hy = T / 2 - 0.022;
        if (L > 0.4 && T > 0.12) put(chamferSlab(pts([[xa, -hy], [L / 2 - 0.028, -hy], [L / 2 - 0.028, hy], [xa + 0.07, hy]]), 0.013, 0.005).translate(0, 0, 0.047));
        put(screwGeo(0.016).translate(-L / 2 + 0.035, 0, 0.052));
        put(screwGeo(0.016).translate(L / 2 - 0.06, 0, L > 0.4 && T > 0.12 ? 0.064 : 0.052));
        b.build(g);
        node.top = 0.066;
        break;
      }
      case "chipset": {
        // The chipset heatsink: a chamfered slab with two corners cut, dark with the maker's bands, and a raised
        // satin nameplate
        const k = Math.min(0.06, W * 0.2, H * 0.2);
        const body = chamferSlab(pts([[-W / 2, -H / 2 + k], [-W / 2 + k, -H / 2], [W / 2, -H / 2], [W / 2, H / 2 - k], [W / 2 - k, H / 2], [-W / 2, H / 2]]), 0.085, 0.014);
        const slab = new THREE.Mesh(planarUV(body, -W / 2, W / 2, -H / 2, H / 2), M("#ffffff", { map: chipsetArt(), metal: 0.8, rough: 0.45, envI: 0.35 }));
        slab.castShadow = true;
        g.add(slab);
        const pw = W * 0.62, ph = H * 0.34, pcx = -W * 0.1, pcy = H * 0.2;
        const plate = chamferSlab(cutRect(pw, ph, 0.025, pcx, pcy), 0.019, 0.007).translate(0, 0, 0.08);
        const name = new THREE.Mesh(planarUV(plate, pcx - pw / 2, pcx + pw / 2, pcy - ph / 2, pcy + ph / 2), M("#ffffff", { map: nameplateArt(board.model), metal: 0.85, rough: 0.55, envI: 0.35 }));
        name.castShadow = true;
        g.add(name);
        node.top = 0.1;
        break;
      }
      case "sata": {
        g.add(span(-W / 2, W / 2, -H / 2, H / 2, 0, 0.14, M("#1a1b1d", { rough: 0.6 }), 0.005));
        const face = new THREE.Mesh(new THREE.PlaneGeometry(H - 0.01, 0.13), M("#ffffff", { map: sataFace(), rough: 0.6 }));
        face.rotation.set(Math.PI / 2, Math.PI / 2, 0);
        face.position.set(W / 2 + 0.001, 0, 0.07);
        g.add(face);
        node.top = 0.14;
        break;
      }
      default: {
        const p = it.pins;
        if (housed(it) && p) {
          // A plastic housing with a socket for each pin
          const color = it.kind === "usb" ? "#2c5aa8" : "#16171a";
          const housing = M(color, { rough: 0.55 });
          const hh = it.kind === "power" ? 0.12 : 0.09;
          g.add(span(-W / 2, W / 2, -H / 2, H / 2, 0, hh, housing, 0.005));
          const across = p.cols <= p.rows; // the 24-pin stands on end
          const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.012, H - 0.012), M("#ffffff", { map: holeGrid(across ? p.cols : p.cols, across ? p.rows : p.rows, color), rough: 0.6 }));
          face.position.z = hh + 0.0008;
          g.add(face);
          if (it.kind === "power") g.add(span(W / 2, W / 2 + 0.018, -0.04, 0.04, 0.03, hh - 0.01, housing, 0.003));
          node.top = hh;
        } else if (it.id === "jusb-c") {
          g.add(span(-W / 2, W / 2, -H / 2, H / 2, 0, 0.1, M("#16171a", { rough: 0.55 }), 0.006));
          g.add(span(-0.012, 0.012, -H / 2 + 0.01, H / 2 - 0.01, 0.098, 0.102, M("#050505", { rough: 0.9 }), 0));
          node.top = 0.1;
        } else if (p) {
          // Bare header pins on a black base; fan headers have a wall on one side
          const cols = p.cols, rows = p.rows;
          const bw = cols * PITCH + 0.004, bh = rows * PITCH + 0.004;
          // Inside a fan header's white shell the base stops short of its sides.
          const inset = it.kind === "fan" ? 0.002 : 0;
          g.add(span(-bw / 2 + inset, bw / 2 - inset, -bh / 2 + inset, bh / 2 - inset, 0, 0.025, black(), 0.003));
          if (it.kind === "fan") {
            const wall = M("#f1f1ee", { rough: 0.55 });
            if (rows === 1) { g.add(span(-bw / 2, bw / 2, bh / 2, bh / 2 + 0.008, 0, 0.075, wall, 0.002)); g.add(span(-bw / 2, bw / 2, -bh / 2 - 0.004, bh / 2, 0, 0.026, wall, 0.002)); }
            else { g.add(span(bw / 2, bw / 2 + 0.008, -bh / 2, bh / 2, 0, 0.075, wall, 0.002)); g.add(span(-bw / 2 - 0.004, bw / 2, -bh / 2, bh / 2, 0, 0.026, wall, 0.002)); }
          }
          const missing = p.missing ?? [];
          const gold = M("#d6b35e", { metal: 1, rough: 0.28 });
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            node.pinAt.push(new THREE.Vector3((c - (cols - 1) / 2) * PITCH, ((rows - 1) / 2 - r) * PITCH, 0.056));
          }
          if (o.pins) node.pins = new HeaderPins(g, new THREE.BoxGeometry(0.0064, 0.0064, 0.062), gold, node.pinAt, node.pinAt.map((_, i) => !missing.includes(i)));
          node.top = o.pins ? 0.088 : 0.03;
        } else {
          g.add(span(-W / 2, W / 2, -H / 2, H / 2, 0, 0.04, black(), 0.003));
        }
      }
    }
    g.traverse((m) => { if (m instanceof THREE.Mesh) m.userData.id = it.id; });
    group.add(g);
    nodes.push(node);
  }

  // Parts that aren't slots or headers: power stage chokes and capacitors by the socket, audio capacitors,
  // the clock battery. They make it read as a real board but can't be picked.
  const deco = new THREE.Group();
  const at = (id: string) => board.items.find((i) => i.id === id);
  const chokes: THREE.Vector3[] = [], caps: THREE.Vector3[] = [];
  const top = at("vrm-top"), left = at("vrm-left");
  if (top) for (let u = top.u + 5; u < top.u + top.w - 4; u += 9) { chokes.push(new THREE.Vector3(u / 100, -(top.v + top.h + 5) / 100, 0.028)); caps.push(new THREE.Vector3(u / 100, -(top.v + top.h + 12) / 100, 0.035)); }
  if (left) for (let v = left.v + 6; v < left.v + left.h - 4; v += 9) { chokes.push(new THREE.Vector3((left.u + left.w + 5) / 100, -v / 100, 0.028)); caps.push(new THREE.Vector3((left.u + left.w + 12) / 100, -v / 100, 0.035)); }
  const occupied = (p: THREE.Vector3) => board.items.some((it) => inside(it, p.x * 100, -p.y * 100, 3));
  const put = (pts: THREE.Vector3[], geo: THREE.BufferGeometry, mat: THREE.Material, rx = 0) => {
    const ok = pts.filter((p) => !occupied(p));
    if (!ok.length) return;
    const im = new THREE.InstancedMesh(geo, mat, ok.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0));
    ok.forEach((p, i) => im.setMatrixAt(i, m4.compose(p, q, new THREE.Vector3(1, 1, 1))));
    im.castShadow = true;
    deco.add(im);
  };
  // Chokes: square ferrite blocks with chamfered edges, the light catching their tops.
  put(chokes, chamferSlab(cutRect(0.075, 0.075, 0.008), 0.056, 0.006).translate(0, 0, -0.028), kit.M("#43464b", { metal: 0.5, rough: 0.55 }));
  // Solid capacitors: a dark sleeve under a brushed aluminium top, as on a real board.
  const capTop = satin(kit.M("#6f7378", { metal: 0.7, rough: 1, roughMap: brushed([1, 1]) }));
  put(caps, new THREE.CylinderGeometry(0.026, 0.026, 0.07, 12), kit.M("#1c1d20", { metal: 0.25, rough: 0.55 }), Math.PI / 2);
  put(caps.map((p) => p.clone().setZ(p.z + 0.0355)), new THREE.CylinderGeometry(0.0235, 0.0235, 0.002, 12), capTop, Math.PI / 2);
  const audio: THREE.Vector3[] = [];
  for (const [u, v] of [[12, 262], [22, 262], [32, 262], [12, 276], [22, 276], [32, 276]]) if (v < board.h - 10) audio.push(new THREE.Vector3(u / 100, -v / 100, 0.045));
  // Audio capacitors: a muted gold sleeve, not a coin's shine, under the same aluminium top.
  put(audio, new THREE.CylinderGeometry(0.032, 0.032, 0.09, 18), kit.M("#7d6638", { metal: 0.35, rough: 0.55 }), Math.PI / 2);
  put(audio.map((p) => p.clone().setZ(p.z + 0.0455)), new THREE.CylinderGeometry(0.029, 0.029, 0.002, 18), capTop, Math.PI / 2);
  const bat = new THREE.Vector3(1.2, -2.68, 0.016);
  if (board.h > 280 && !occupied(bat)) {
    // The clock battery sits in a black holder, its face brushed steel rather than a white disc.
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.02, 40), kit.M("#17181a", { rough: 0.7 }));
    holder.rotation.x = Math.PI / 2; holder.position.copy(bat).setZ(0.01);
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 40), satin(kit.M("#7a7e83", { metal: 0.75, rough: 1, roughMap: brushed([1, 1]) })));
    coin.rotation.x = Math.PI / 2; coin.position.copy(bat).setZ(0.022);
    holder.castShadow = coin.castShadow = true;
    deco.add(holder, coin);
  }
  group.add(deco);
  return { group, nodes, pcb };
}
