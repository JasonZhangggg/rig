// A real-looking motherboard built from its layout record (core build.ts BoardShape): a printed circuit
// board with its traces, silkscreen names and mounting holes, and every slot, header, heatsink and
// connector drawn as the part it is. Used by the board view and, lighter, inside the tower.
//
// Board frame (see parts3d.ts): X = u / 100 (rear edge to front edge), Y = -v / 100 (top edge down),
// Z up from the board's surface.
import * as THREE from "three";
import type { BoardItem, BoardShape } from "@rig/core";
import { brushed, canvasTex, rng, type Kit, type MatOpts } from "./parts3d";
import { Batch, chamferSlab, cpuLid, cutRect, makeCpu, planarUV } from "./drives3d";

type Pt = [number, number];

/** Shape (sx, sy) pressed out along sz, turned so sx runs along X, sy up Z and the press along -Y. */
const PRESS_Y = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
/** Shape (sx, sy) pressed out along sz, turned so sx runs along Y, sy up Z and the press along X. */
const PRESS_X = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);
const QUARTER = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
const pts = (p: Pt[]) => new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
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
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * c, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelOffset: -c, bevelSegments: 2, curveSegments: 3 });
  return g.translate(0, 0, c);
}
const screwGeo = (r: number) => new THREE.CylinderGeometry(r, r * 1.08, 0.012, 10).rotateX(Math.PI / 2);

/** The part of a convex outline where nx * x + ny * y is at most d. */
function cutOff(poly: Pt[], nx: number, ny: number, d: number): Pt[] {
  const out: Pt[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length], da = nx * a[0] + ny * a[1] - d, db = nx * b[0] + ny * b[1] - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  });
  return out;
}
/** The part of a convex outline between the slanted lines x = from + k * y and x = to + k * y. */
const slice = (poly: Pt[], from: number, to: number, k: number) => cutOff(cutOff(poly, 1, -k, to), -1, k, -from);
const rect = (x0: number, x1: number, y0: number, y1: number, c = 0): Pt[] =>
  c ? [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** A cross-section (across, up) running along X from x0 to x1, its ends slanted by k0 and k1 across it. */
function section(profile: Pt[], x0: number, x1: number, k0: number, k1: number, c = 0.005) {
  const g = alongX(pts(profile), x1 - x0, c).translate((x0 + x1) / 2, 0, 0);
  if (!k0 && !k1) return g;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getX(i) - x0) / (x1 - x0);
    p.setX(i, p.getX(i) + p.getY(i) * (k0 * (1 - t) + k1 * t));
  }
  g.computeVertexNormals();
  return g;
}

/** The slant every heatsink's fins, grooves and plates are cut at, so the board reads as one design. */
const SLANT = 0.55;

/** A finned heatsink block along X: solid at both ends, with slanted fins over a lower core between x = from and x = to. */
function finned(o: { x0: number; x1: number; from: number; to: number; outer: Pt[]; core: Pt[]; pitch?: number; fin?: number }, body: (g: THREE.BufferGeometry) => void, deep: (g: THREE.BufferGeometry) => void) {
  const pitch = o.pitch ?? 0.05, fin = o.fin ?? pitch * 0.6;
  body(section(o.outer, o.x0, o.from, 0, SLANT));
  body(section(o.outer, o.to, o.x1, SLANT, 0));
  deep(section(o.core, o.from - 0.01, o.to + 0.01, SLANT, SLANT, 0));
  const n = Math.max(0, Math.floor((o.to - o.from + fin) / pitch) - 1), gap = (o.to - o.from - n * fin) / (n + 1);
  for (let i = 0; i < n; i++) {
    const x = o.from + gap * (i + 1) + fin * i;
    body(section(o.outer, x, x + fin, SLANT, SLANT, 0.004));
  }
}

/** Bare steel seen from above: a flat face turned to the camera mirrors the room's bright ceiling and draws white, so these
 *  faces take only a little of the room. */
function satin(m: THREE.Material): THREE.Material {
  (m as THREE.MeshStandardMaterial).envMapIntensity = 0.35;
  return m;
}

/** The board's few finishes: black plastic, painted heatsinks in two tones with a lighter grey plate, and bare steel. */
const TONE = { plastic: "#1f2023", sink: "#737881", deep: "#1a1b1e", cover: "#2c2e33", plate: "#858a91", latch: "#54585e", can: "#24262a" };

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

// ---------- what every board has that isn't a slot or a header ----------
type Rect = { u: number; v: number; w: number; h: number };
const inside = (r: Rect, u: number, v: number, pad = 0) => u > r.u - pad && u < r.u + r.w + pad && v > r.v - pad && v < r.v + r.h + pad;
const meets = (a: Rect, b: Rect, pad = 0) => a.u < b.u + b.w + pad && a.u + a.w > b.u - pad && a.v < b.v + b.h + pad && a.v + a.h > b.v - pad;

/** Where the ATX standoffs go for this board: in their usual places, or the nearest spot clear of anything on it. */
export function mountHoles(board: BoardShape): [number, number][] {
  const us = [6.4, board.w > 200 ? 163.8 : board.w - 6, board.w - 6], vs = [10.2, Math.min(165.1, board.h - 10), board.h - 10];
  const out: [number, number][] = [];
  for (const u of new Set(us)) for (const v of new Set(vs)) {
    for (let d = 0; d <= 12; d += 3) {
      const near = Array.from({ length: d ? 8 : 1 }, (_, k): Pt => [u + Math.cos((k * Math.PI) / 4) * d, v + Math.sin((k * Math.PI) / 4) * d]);
      const free = near.find(([a, b]) => a > 5 && b > 5 && a < board.w - 5 && b < board.h - 5 && !board.items.some((it) => inside(it.kind === "dimm" ? { ...it, v: it.v - 7, h: it.h + 14 } : it, a, b, 4.5)));
      if (free) { out.push(free); break; }
    }
  }
  return out;
}

const isBattery = (it: BoardItem) => it.kind === "other" && /batter/i.test(it.label);

/** The parts every board carries that Rig's records don't list, in mm, each kept clear of what is recorded and of the others. */
interface Extras {
  chips: (Rect & { legs: "four" | "two" })[];
  chokes: Rect[]; stages: Rect[];
  /** Solid capacitors: center, radius and height. */
  caps: { u: number; v: number; r: number; h: number }[];
  /** The clock battery's center, and the audio corner with the line that parts it from the rest. */
  battery?: [number, number]; audio?: Rect; codec?: Rect;
  sata?: Rect; slots: Rect[];
  /** Rows of tiny surface-mounted parts: from (u, v), n of them every `step` mm along one way. */
  rows: { u: number; v: number; n: number; step: number; down: boolean }[];
  taken: (r: Rect, pad?: number) => boolean;
}

function extras(board: BoardShape, tower: boolean): Extras {
  const W = board.w, H = board.h, at = (id: string) => board.items.find((i) => i.id === id);
  const placed: Rect[] = mountHoles(board).map(([u, v]) => ({ u: u - 4.5, v: v - 4.5, w: 9, h: 9 }));
  const taken = (r: Rect, pad = 1.5) => r.u < 1.5 || r.v < 1.5 || r.u + r.w > W - 1.5 || r.v + r.h > H - 1.5
    || board.items.some((it) => meets(r, it, pad)) || placed.some((p) => meets(r, p, pad));
  /** Takes the place asked for, or the nearest free one within `reach` mm. */
  const take = (r: Rect, reach = 0, pad = 1.5): Rect | null => {
    for (let d = 0; d <= reach; d += 3) for (let k = 0; k < (d ? 8 : 1); k++) {
      const a = (k / 8) * Math.PI * 2, q = { ...r, u: r.u + Math.cos(a) * d, v: r.v + Math.sin(a) * d };
      if (!taken(q, pad)) { placed.push(q); return q; }
    }
    return null;
  };
  const out: Extras = { chips: [], chokes: [], stages: [], caps: [], slots: [], rows: [], taken };
  const sock = board.items.find((i) => i.kind === "socket"), pcie = board.items.filter((i) => i.kind === "pcie");
  const dimms = board.items.filter((i) => i.kind === "dimm"), chip = board.items.find((i) => i.kind === "chipset");

  // The processor's power: a row of chokes beside each heatsink with a row of capacitors inside it, or, on a board drawn
  // with no heatsinks, its bare power stages too.
  const phase = (u: number, v: number, down: boolean, n: number) => {
    for (let i = 0; i < n; i++) {
      const o = i * 9.5, c = take(down ? { u, v: v + o, w: 7.6, h: 7.6 } : { u: u + o, v, w: 7.6, h: 7.6 }, 0, 0.5);
      if (c) out.chokes.push(c);
      const r = take(down ? { u: u + 9.2, v: v + o + 0.9, w: 5.8, h: 5.8 } : { u: u + o + 0.9, v: v + 9.2, w: 5.8, h: 5.8 }, 0, 0.5);
      if (r) out.caps.push({ u: r.u + 2.9, v: r.v + 2.9, r: 2.8, h: 7.5 });
    }
  };
  const sinks = board.items.filter((i) => i.kind === "heatsink");
  for (const s of sinks) {
    if (s.h > s.w) phase(s.u + s.w + 1.6, s.v + 5, true, Math.floor((s.h - 6) / 9.5));
    else phase(s.u + (s.w - Math.floor((s.w - 4) / 9.5) * 9.5) / 2 + 1, s.v + s.h + 1.6, false, Math.floor((s.w - 4) / 9.5));
  }
  if (!sinks.length && sock) {
    const u = Math.max(30, sock.u - 30);
    phase(u, sock.v - 6, true, 6);
    for (let i = 0; i < 6; i++) { const q = take({ u: u - 7, v: sock.v - 5.5 + i * 9.5, w: 5, h: 6 }, 0, 0.5); if (q) out.stages.push(q); }
  }

  const low = Math.max(...board.items.filter((i) => i.kind === "pcie" && i.w > 50).map((i) => i.v), H * 0.5);
  if (pcie.length === 1 && tower && (board.form === "atx" || board.form === "eatx")) {
    // A typical ATX board's record lists only the slot the card is in. Every one has a short and a long slot below it, at the
    // ATX spacing; the close-up, where each slot answers for itself, draws only the record's.
    for (const [n, w] of [[3, 25], [4, 89]] as const) {
      const s = take({ u: pcie[0].u, v: pcie[0].v + 20.32 * n, w, h: pcie[0].h }, 0, 2);
      if (s) out.slots.push(s);
    }
  }
  // Sound, in the rear bottom corner of every board: its chip under a small cover, and its capacitors.
  const av = Math.max(low + 20, H * 0.66), ah = H - 14 - av;
  if (ah > 30) {
    out.audio = { u: 2, v: av, w: 34, h: H - av - 2 };
    const c = take({ u: 7, v: av + 8, w: 13, h: 13 }, 9);
    if (c) out.codec = c;
    for (let row = 0; row < 2; row++) for (let i = 0; i < 4; i++) {
      const q = take({ u: 7 + i * 7.6, v: av + ah * 0.52 + row * 8.6, w: 6.4, h: 6.4 }, 0, 0.5);
      if (q) out.caps.push({ u: q.u + 3.2, v: q.v + 3.2, r: 3.1, h: 8.5 });
    }
  }
  if (!board.items.some(isBattery)) {
    const q = take({ u: W * 0.46, v: H * (H > 280 ? 0.87 : 0.86) - 12, w: 24, h: 24 }, 24) ?? take({ u: W * 0.3, v: H * 0.8 - 12, w: 24, h: 24 }, 36);
    if (q) out.battery = [q.u + 12, q.v + 12];
  }
  if (!board.items.some((i) => i.kind === "sata") && tower && H > 200) {
    const q = take({ u: W - 15, v: H * 0.71, w: 13.4, h: 34 }, 0);
    if (q) out.sata = q;
  }
  // The chips every board has somewhere: the sensor and fan controller, the BIOS, the network chip, clock and USB chips.
  const chipAt = (u: number, v: number, w: number, h: number, legs: "four" | "two") => { const q = take({ u, v, w, h }, 24); if (q) out.chips.push({ ...q, legs }); };
  chipAt(W * 0.27, H * 0.86, 13, 13, "four");
  chipAt(W * 0.62, H * 0.88, 5.2, 6.4, "two");
  chipAt(28, H * 0.58, 8, 8, "four");
  chipAt(W * 0.68, H * 0.58, 6, 6, "four");
  if (chip) chipAt(chip.u - 16, chip.v + 4, 7, 7, "four");
  // Capacitors by the slots, the memory and the big power plug.
  const capAt = (u: number, v: number, n: number, down: boolean) => {
    for (let i = 0; i < n; i++) { const q = take({ u: u + (down ? 0 : i * 7.2), v: v + (down ? i * 7.2 : 0), w: 6, h: 6 }, 0, 0.6); if (q) out.caps.push({ u: q.u + 3, v: q.v + 3, r: 2.8, h: 7.5 }); }
  };
  const last = dimms[dimms.length - 1], plug = at("atx24") ?? board.items.find((i) => i.kind === "power" && i.pins?.rows === 12);
  // The memory's own power: two chokes past the last slot
  if (last) for (const k of [0, 1]) { const q = take({ u: last.u + last.w + 11, v: last.v + 52 + k * 9.5, w: 7.6, h: 7.6 }, 0, 0.5); if (q) { out.chokes.push(q); const r = take({ u: q.u - 7, v: q.v + 1, w: 5, h: 5.6 }, 0, 0.3); if (r) out.stages.push(r); } }
  if (last) { capAt(last.u + last.w + 3, last.v + 12, 2, true); capAt(last.u + last.w + 3, last.v + last.h - 22, 3, true); }
  if (plug) capAt(plug.u - 10, plug.v + 6, 2, true);
  for (const s of [...pcie, ...out.slots].filter((p) => p.w > 50)) capAt(s.u + s.w + 11, s.v - 1, 3, false);
  if (chip) { capAt(chip.u + chip.w + 4, chip.v + 4, 3, true); capAt(chip.u, chip.v + chip.h + 4, 3, false); }

  // Rows of tiny parts where a board has them: round the socket, over each long slot, along the memory and by the chips.
  const row = (u: number, v: number, n: number, step: number, down: boolean) => out.rows.push({ u, v, n, step, down });
  if (sock) {
    for (const k of [0, 1]) { row(sock.u + 4, sock.v + sock.h + 7 + k * 2.4, 14, 2.3, false); row(sock.u + sock.w + 7 + k * 2.4, sock.v + 4, 14, 2.3, true); }
    row(sock.u + 4, sock.v - 8, 14, 2.3, false);
  }
  for (const s of [...pcie, ...out.slots]) row(s.u + 16, s.v - 3.4, Math.floor((s.w - 20) / 2), 2, false);
  if (chip) { row(chip.u - 4, chip.v + 6, Math.floor((chip.h - 8) / 2.4), 2.4, true); row(chip.u + 4, chip.v - 4, Math.floor((chip.w - 8) / 2.4), 2.4, false); }
  for (const c of out.chips) { row(c.u, c.v - 3.6, Math.floor(c.w / 2), 2, false); row(c.u + c.w + 2.8, c.v, Math.floor(c.h / 2), 2, true); }
  if (out.audio) for (const k of [0, 1, 2]) row(24 + k * 4, av + 8, 6, 2.2, true);
  return out;
}

// ---------- the printed circuit board ----------
/** How light the solder mask's black is drawn, as a share of white (linear), like LOOK.blackLevel for plain colors. */
const PCB_LIFT = 0.006;

function pcbTexture(board: BoardShape, ppm: number, x: Extras, tower: boolean) {
  return canvasTex(`pcb-${board.model}-${board.color}-${ppm}-${tower}`, Math.round(board.w * ppm), Math.round(board.h * ppm), (g, W, H) => {
    const P = (mmv: number) => mmv * ppm, r = rng(11);
    // A painted map keeps its own blacks (lookShader lifts only plain colors), so the solder mask is lifted here as
    // every other near-black part is: black PCB reflects a few percent of the light, and with none its slots, edges and
    // silkscreen sank into one black sheet wherever the card shades it.
    g.fillStyle = "#" + new THREE.Color(board.color).multiplyScalar(0.85).addScalar(PCB_LIFT).getHexString();
    g.fillRect(0, 0, W, H);
    const line = (p: Pt[]) => { g.beginPath(); p.forEach(([u, v], i) => (i ? g.lineTo(P(u), P(v)) : g.moveTo(P(u), P(v)))); };
    const at = (kind: BoardItem["kind"]) => board.items.find((i) => i.kind === kind);
    const all: Rect[] = [...board.items, ...x.slots, ...x.chips, ...(x.sata ? [x.sata] : [])];
    const clear = (u: number, v: number, pad = 1.5) => !all.some((it) => inside(it, u, v, pad)) && u > 2 && v > 2 && u < board.w - 2 && v < board.h - 2;

    // A second, slightly lighter ink in wide slanted bands across the lower board, as makers print on a plain board
    g.fillStyle = "rgba(255,255,255,0.045)";
    for (const [a, b] of [[0.1, 0.34], [0.38, 0.41], [0.44, 0.455]]) {
      const k = SLANT * board.h * 0.5;
      line([[board.w * a + k, board.h * 0.5], [board.w * b + k, board.h * 0.5], [board.w * b, board.h], [board.w * a, board.h]]); g.closePath(); g.fill();
    }

    // Copper under the solder mask: bundles of traces between the big parts, each turning at 45 degrees
    g.strokeStyle = "rgba(196,206,214,0.13)"; g.lineWidth = P(0.26); g.lineCap = g.lineJoin = "round";
    const bundle = (u0: number, v0: number, u1: number, v1: number, n: number, gap: number, down: boolean, mid = 0.5) => {
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * gap;
        if (down) { const d = Math.abs(u1 - u0), m = v0 + (v1 - v0 - d) * mid + o * 0.41 * Math.sign(u0 - u1 || 1); line([[u0 + o, v0], [u0 + o, m], [u1 + o, m + d], [u1 + o, v1]]); }
        else { const d = Math.abs(v1 - v0), m = u0 + (u1 - u0 - d) * mid + o * 0.41 * Math.sign(v0 - v1 || 1); line([[u0, v0 + o], [m, v0 + o], [m + d, v1 + o], [u1, v1 + o]]); }
        g.stroke();
      }
    };
    const sock = at("socket"), dimm = at("dimm"), pcie = at("pcie"), chip = at("chipset"), plug = board.items.find((i) => i.kind === "power" && i.pins?.rows === 12);
    if (sock && dimm) for (const k of [0.25, 0.75]) bundle(sock.u + sock.w, sock.v + sock.h * k, dimm.u - 1, dimm.v + dimm.h * (k * 0.9), 26, 0.72, false, 0.3);
    if (sock && pcie) bundle(sock.u + sock.w * 0.5, sock.v + sock.h, pcie.u + pcie.w * 0.55, pcie.v - 1, 34, 0.72, true);
    if (sock && chip) bundle(sock.u + sock.w * 0.9, sock.v + sock.h, chip.u + chip.w * 0.4, chip.v - 1, 10, 0.9, true, 0.35);
    if (chip) {
      const edge = x.sata ?? at("sata");
      if (edge && edge.u > chip.u) bundle(chip.u + chip.w, chip.v + chip.h * 0.6, edge.u - 1, edge.v + edge.h * 0.5, 14, 0.9, false);
      for (const s of x.slots.length ? x.slots : board.items.filter((i) => i.kind === "pcie").slice(1)) if (s.u + s.w < chip.u - 6) bundle(s.u + s.w + 2, s.v + s.h / 2, chip.u, chip.v + chip.h * 0.5, 10, 0.9, false);
      bundle(chip.u + chip.w * 0.35, chip.v + chip.h, chip.u - 18, board.h - 12, 14, 0.9, true);
      bundle(chip.u + chip.w * 0.8, chip.v + chip.h, chip.u + chip.w + 6, board.h - 12, 9, 0.9, true);
    }
    if (plug && dimm) bundle(plug.u - 8, plug.v + plug.h, plug.u - 8, plug.v + plug.h + 40, 7, 1.4, true);
    for (const c of x.chips) { bundle(c.u + c.w / 2, c.v + c.h, c.u + c.w / 2 + 6, c.v + c.h + 24, Math.round(c.w / 1.1), 0.8, true, 0.3); bundle(c.u + c.w, c.v + c.h / 2, c.u + c.w + 26, c.v + c.h / 2 - 7, Math.round(c.h / 1.2), 0.8, false, 0.4); }
    // Short runs elsewhere, each ending in a via
    for (let i = 0; i < 260; i++) {
      let u = r() * board.w, v = r() * board.h;
      if (!clear(u, v, 2)) continue;
      const a = Math.floor(r() * 4) * (Math.PI / 2), l = 5 + r() * 16, j = 2 + r() * 4, s = r() < 0.5 ? 1 : -1, p: Pt[] = [[u, v]];
      for (const [n, t] of [[l, a], [j * Math.SQRT2, a + (s * Math.PI) / 4], [l * 0.6, a]]) { u += Math.cos(t) * n; v += Math.sin(t) * n; p.push([u, v]); }
      if (!clear(u, v, 1)) continue;
      line(p); g.stroke();
      g.fillStyle = "rgba(196,206,214,0.2)"; g.beginPath(); g.arc(P(u), P(v), P(0.45), 0, Math.PI * 2); g.fill();
    }
    // Ground vias stitched round the edge
    g.fillStyle = "rgba(196,206,214,0.16)";
    const via = (u: number, v: number) => { g.beginPath(); g.arc(P(u), P(v), P(0.35), 0, Math.PI * 2); g.fill(); };
    for (let u = 4; u < board.w - 3; u += 5) { via(u, 1.5); via(u, board.h - 1.5); }
    for (let v = 4; v < board.h - 3; v += 5) { via(1.5, v); via(board.w - 1.5, v); }
    // The sound corner stands apart behind a bare line in the copper
    if (x.audio) {
      const a = x.audio;
      g.strokeStyle = "rgba(205,190,150,0.55)"; g.lineWidth = P(0.9);
      line([[a.u - 2, a.v], [a.u + a.w - 9, a.v], [a.u + a.w, a.v + 9], [a.u + a.w, board.h - 13]]); g.stroke();
    }

    // Tiny surface-mounted parts: each a body between two soldered ends, in rows
    const smd = (u: number, v: number, turned: boolean, kind: number) => {
      if (!clear(u, v, 0.9)) return;
      const w = 1.5, h = 0.8, [bw, bh] = turned ? [h, w] : [w, h];
      g.fillStyle = "#73767b"; g.fillRect(P(u - bw / 2), P(v - bh / 2), P(bw), P(bh));
      g.fillStyle = kind ? "#17181a" : "#5c5245";
      g.fillRect(P(u - bw / 2 + (turned ? 0 : 0.35)), P(v - bh / 2 + (turned ? 0.35 : 0)), P(turned ? bw : bw - 0.7), P(turned ? bh - 0.7 : bh));
    };
    for (const q of x.rows) for (let i = 0; i < q.n; i++) smd(q.u + (q.down ? 0 : i * q.step), q.v + (q.down ? i * q.step : 0), !q.down, i % 5 === 4 ? 1 : 0);
    for (let i = 0; i < 46; i++) { const u = r() * board.w, v = r() * board.h, turned = r() < 0.5, kind = r() < 0.6 ? 1 : 0; for (let k = 0; k < 3; k++) smd(u + (turned ? k * 1.8 : 0), v + (turned ? 0 : k * 1.8), turned, kind); }
    // The legs of the chips that stand on the board (makeBoard)
    g.fillStyle = "#8f9296";
    for (const c of x.chips) {
      for (let k = 0.7; k < c.h - 0.4; k += c.legs === "two" ? 1.27 : 0.65) g.fillRect(P(c.u - 0.8), P(c.v + k), P(c.w + 1.6), P(c.legs === "two" ? 0.45 : 0.28));
      if (c.legs === "four") for (let k = 0.7; k < c.w - 0.4; k += 0.65) g.fillRect(P(c.u + k), P(c.v - 0.8), P(0.28), P(c.h + 1.6));
    }

    // Silkscreen: outlines round headers and slots, pin 1 marks, printed names
    const silk = "rgba(214,217,221,0.78)";
    g.strokeStyle = silk; g.fillStyle = silk; g.lineWidth = P(0.25); g.lineJoin = "miter";
    for (const c of x.caps) { g.beginPath(); g.arc(P(c.u), P(c.v), P(c.r + 0.55), 0, Math.PI * 2); g.stroke(); }
    for (const c of [...x.chokes, ...x.stages]) g.strokeRect(P(c.u - 0.4), P(c.v - 0.4), P(c.w + 0.8), P(c.h + 0.8));
    if (x.battery) { g.beginPath(); g.arc(P(x.battery[0]), P(x.battery[1]), P(12), 0, Math.PI * 2); g.stroke(); }
    g.font = `700 ${P(2.1)}px Arial, Helvetica, sans-serif`;
    g.textBaseline = "middle";
    for (const it of board.items) {
      if (["heatsink", "chipset", "io", "m2", "socket"].includes(it.kind) || isBattery(it)) continue;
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
      // Squeezed, as boards do it, where the next header along stands close
      const next = Math.min(board.w, ...board.items.filter((n) => n.u > it.u && Math.abs(n.v - it.v) < 4).map((n) => n.u)) - tu - 1.2;
      g.fillText(it.name, P(tu), P(tv), P(Math.max(5, Math.min(tw, next))));
    }
    for (const it of board.items.filter((i) => i.kind === "dimm")) {
      g.save(); g.translate(P(it.u + it.w / 2), P(it.v + it.h + 4)); g.rotate(-Math.PI / 2);
      g.textAlign = "right"; g.fillText(`DIMM${it.name}`, 0, 0); g.restore();
    }
    // Mounting holes: plated rings round each standoff
    for (const [u, v] of mountHoles(board)) {
      g.fillStyle = "#97958c"; g.beginPath(); g.arc(P(u), P(v), P(3.9), 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0c0c0d"; g.beginPath(); g.arc(P(u), P(v), P(1.8), 0, Math.PI * 2); g.fill();
    }
  });
}

// ---------- the parts on it ----------
/** The words on the chipset heatsink: only the line Rig knows the board's heatsink prints, never another maker's. */
export function chipsetWords(model: string): { name: string; line: string } {
  return /TOMAHAWK/i.test(model) ? { name: "TOMAHAWK", line: "MAG SERIES" } : { name: "", line: "" };
}

/** Print on a painted plate: its own flat color, then the words, `turned` to run up it. */
function plateArt(key: string, w: number, h: number, color: string, words: { text: string; x: number; y: number; size: number; color: string; align?: CanvasTextAlign }[], turned = false) {
  return canvasTex(`plate-${key}`, w, h, (g) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.textBaseline = "middle";
    for (const t of words) {
      g.save(); g.translate(t.x * w, t.y * h); if (turned) g.rotate(-Math.PI / 2);
      g.fillStyle = t.color; g.textAlign = t.align ?? "center"; g.font = `italic 800 ${t.size}px Arial, Helvetica, sans-serif`;
      g.fillText(t.text, 0, 0); g.restore();
    }
  });
}

/** The clock battery's face: the coin cell every board takes. */
const batteryFace = () => canvasTex("battery-face", 256, 256, (g, w, h) => {
  g.fillStyle = "#9a9da1"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "#7c7f84"; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h / 2, w * 0.4, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#4b4e53"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "700 50px Arial, Helvetica, sans-serif"; g.fillText("+", w / 2, h * 0.27);
  g.font = "700 34px Arial, Helvetica, sans-serif"; g.fillText("CR2032", w / 2, h * 0.5); g.font = "700 26px Arial, Helvetica, sans-serif"; g.fillText("3V", w / 2, h * 0.68);
});

/** A block of right-angle SATA ports opening toward +X, two high, filling x0..x1 and y0..y1. */
function sataPorts(b: Batch, x0: number, x1: number, y0: number, y1: number, shell: THREE.Material, dark: THREE.Material) {
  const n = Math.max(1, Math.round((y1 - y0) / 0.17)), step = (y1 - y0) / n, zs = [0.012, 0.075], ph = 0.054;
  const face = pts([[y0, 0], [y1, 0], [y1, 0.135], [y0, 0.135]]);
  for (let i = 0; i < n; i++) for (const z of zs) {
    const a = y0 + step * i + step * 0.08, c = y0 + step * (i + 1) - step * 0.08;
    face.holes.push(new THREE.Path([[a, z], [a, z + ph], [c, z + ph], [c, z]].map(([p, q]) => new THREE.Vector2(p, q))));
    // The plug's L-shaped tongue
    b.box(x0 + 0.02, x1 - 0.012, a + 0.02, c - 0.02, z + ph * 0.5, z + ph * 0.5 + 0.009, shell);
    b.box(x0 + 0.02, x1 - 0.012, a + 0.02, a + 0.029, z + ph * 0.24, z + ph * 0.5, shell);
  }
  b.add(alongX(face, x1 - x0 - 0.02, 0.003).translate((x0 + x1) / 2 + 0.01, 0, 0), shell);
  b.box(x0, x0 + 0.022, y0 + 0.002, y1 - 0.002, 0, 0.13, dark);
}

/** An expansion slot along X, W long and H wide: a channel with its groove and key. Steel wraps the graphics card's slot, and
 *  a long one has the latch that holds the card. */
function slotPieces(b: Batch, W: number, H: number, body: THREE.Material, latch: THREE.Material, steel?: THREE.Material) {
  const hw = H / 2, gw = 0.008, top = 0.11, c = 0.006;
  b.add(alongX(pts([[-hw, 0], [hw, 0], [hw, top - c], [hw - c, top], [gw, top], [gw, 0.03], [-gw, 0.03], [-gw, top], [-hw + c, top], [-hw, top - c]]), W), body);
  const kx = -W / 2 + 0.115;
  b.box(kx - 0.009, kx + 0.009, -gw, gw, 0.025, 0.1, body);
  for (const s of [-1, 1]) b.box(s * (W / 2 + 0.006) - 0.006, s * (W / 2 + 0.006) + 0.006, -hw + 0.004, hw - 0.004, 0, top - 0.004, body);
  if (steel) {
    const o = hw + 0.009, i = hw + 0.001, lip = gw + 0.004;
    const left: Pt[] = [[-o, 0.004], [-i, 0.004], [-i, top + 0.001], [-lip, top + 0.001], [-lip, top + 0.008], [-o + 0.005, top + 0.008], [-o, top + 0.003]];
    const right = left.map(([x, y]): Pt => [-x, y]).reverse();
    b.add(alongX([pts(left), pts(right)], W + 0.03, 0.003), steel);
    b.add(chamferSlab(pts(rect(-W / 2 - 0.03, -W / 2 - 0.014, -o, o)), top + 0.008, 0.003), steel);
    // The sleeve's feet, soldered down along both sides
    for (let x = -W / 2 + 0.08; x < W / 2 - 0.05; x += 0.16) for (const s of [-1, 1]) b.box(x - 0.016, x + 0.016, s * (o + 0.008) - 0.008, s * (o + 0.008) + 0.008, 0, 0.007, steel);
  }
  if (W > 0.5) {
    const x0 = W / 2 + 0.016;
    b.add(alongY(pts([[x0, 0], [x0 + 0.07, 0], [x0 + 0.078, 0.075], [x0 + 0.06, 0.13], [x0 + 0.012, 0.13], [x0, 0.115]]), H + 0.016, 0.004), latch);
  }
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
  pinOf(hit: { object: THREE.Object3D; instanceId?: number }): number | undefined {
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
  const tower = !o.pins, more = extras(board, tower), printed = chipsetWords(board.model);
  // One slab with rounded corners, its print laid straight down on it.
  const outline = new THREE.Shape(), cr = 0.03;
  outline.moveTo(cr, 0); outline.lineTo(BW - cr, 0); outline.absarc(BW - cr, -cr, cr, Math.PI / 2, 0, true);
  outline.lineTo(BW, -BH + cr); outline.absarc(BW - cr, -BH + cr, cr, 0, -Math.PI / 2, true);
  outline.lineTo(cr, -BH); outline.absarc(cr, -BH + cr, cr, -Math.PI / 2, -Math.PI, true);
  outline.lineTo(0, -cr); outline.absarc(cr, -cr, cr, Math.PI, Math.PI / 2, true);
  const pcb = new THREE.Mesh(planarUV(chamferSlab(outline, 0.017, 0.002, 6).translate(0, 0, -0.017), 0, BW, -BH, 0), kit.M("#ffffff", { map: pcbTexture(board, o.ppm ?? 7, more, tower), rough: 0.85 }));
  pcb.receiveShadow = true;
  group.add(pcb);

  const nodes: BoardNode[] = [];
  for (const it of board.items) {
    const g = new THREE.Group();
    const W = it.w / 100, H = it.h / 100;
    g.position.set((it.u + it.w / 2) / 100, -(it.v + it.h / 2) / 100, 0);
    const mats: THREE.Material[] = [];
    const M = (c: THREE.ColorRepresentation, op?: MatOpts) => { const m = kit.M(c, op); mats.push(m); return m; };
    const node: BoardNode = { item: it, group: g, mats, pins: null, pinAt: [], top: 0.05 };
    const plastic = () => M(TONE.plastic, { rough: 0.55 });
    const steel = () => satin(M("#a2a6ac", { metal: true, rough: 0.6 }));
    // In the PC a pin is a pixel wide: a duller plating keeps a header from sparkling as the model turns.
    const gold = () => (tower ? M("#8f7a45", { rough: 0.6 }) : M("#c9a654", { metal: true, rough: 0.4 }));
    switch (it.kind) {
      case "io": {
        // The cover over the rear ports, built lying along X with the ports toward +Y and turned to stand beside them: a
        // solid upper part under a lighter plate, slanted fins below it, and a long slope facing the processor.
        const b = new Batch(), body = M(TONE.cover, { rough: 0.55 }), deep = M(TONE.deep, { rough: 0.7 });
        const L = H, T = W, y0 = -T / 2, y1 = T / 2, slope = Math.min(0.085, T * 0.4);
        const put = (mat: THREE.Material) => (geo: THREE.BufferGeometry) => { b.add(geo, mat, QUARTER); };
        finned({
          x0: -L / 2, x1: L / 2, from: -L * 0.38, to: -L * 0.02, pitch: 0.058,
          outer: [[y0, 0.004], [y1, 0.004], [y1, 0.29], [y1 - 0.014, 0.304], [y0 + slope, 0.304], [y0, 0.2]],
          core: [[y0 + 0.02, 0.004], [y1 - 0.006, 0.004], [y1 - 0.006, 0.26], [y0 + slope + 0.01, 0.26], [y0 + 0.02, 0.16]],
        }, put(body), put(deep));
        const p0 = y0 + slope + 0.006, p1 = y1 - 0.02, plan = slice(rect(-L / 2, L / 2 - 0.03, p0, p1), L * 0.05, L, SLANT);
        const plate = chamferSlab(pts(plan), 0.016, 0.005).translate(0, 0, 0.301);
        if (printed.name) b.add(planarUV(plate, L * 0.05 - 0.05, L / 2 - 0.03, p0, p1), M("#ffffff", { rough: 0.5, map: plateArt(`io-${board.model}`, 640, 110, TONE.plate, [{ text: printed.name, x: 0.56, y: 0.52, size: 66, color: "#1e2023" }]) }), QUARTER);
        else {
          b.add(plate, M(TONE.plate, { rough: 0.5 }), QUARTER);
          // A plain dark inlay where a maker would print its name: Rig doesn't know this one's
          b.add(chamferSlab(pts(slice(rect(-L / 2, L / 2 - 0.06, p0 + (p1 - p0) * 0.36, p0 + (p1 - p0) * 0.5), L * 0.13, L, SLANT)), 0.006, 0.002).translate(0, 0, 0.3135), body, QUARTER);
        }
        // Rear ports sticking out past the board's edge: steel shells, with the colour only inside each one's mouth, where a
        // real port has it. The ports' dark cover carries on down behind them, as a built-in I/O shield does.
        const ports: [number, number, string][] = [[0.1, 0.2, "#c9ccd0"], [0.38, 0.14, "#2f6fd6"], [0.58, 0.14, "#1b1c1f"], [0.78, 0.16, "#b9bcc0"], [1.0, 0.14, "#2f6fd6"], [1.24, 0.24, "#1b1c1f"]];
        const pm = new Map<string, THREE.Material>(), x = -W / 2, shell = M("#94979c", { metal: true, rough: 0.6 }), mouth = M("#060607", { rough: 0.9 });
        b.box(x - 0.045, x - 0.03, -H / 2, H / 2, 0.005, 0.3, deep);
        ports.forEach(([y, h, c], i) => {
          if (y + h > H) return;
          if (!pm.has(c)) pm.set(c, M(c, { rough: 0.6 }));
          const ya = H / 2 - y - h, yb = H / 2 - y, z1 = i % 2 ? 0.26 : 0.2;
          b.box(x - 0.075, x - 0.02, ya, yb, 0.02, z1, shell);
          b.box(x - 0.079, x - 0.07, ya + 0.014, yb - 0.014, 0.034, z1 - 0.014, mouth);
          b.box(x - 0.083, x - 0.07, ya + 0.03, yb - 0.03, 0.07, 0.1, pm.get(c)!);
        });
        b.build(g);
        node.top = 0.32;
        break;
      }
      case "heatsink": {
        // A power stage heatsink, built lying along X with its tall side toward +Y (the board's edge) and turned for the one
        // beside the ports: a slope of slanted fins facing the processor, held between solid ends under a lighter spine.
        const along = W >= H, L = along ? W : H, T = along ? H : W;
        const body = M(TONE.sink, { metal: true, rough: 0.4, roughMap: brushed([1, 1]) }), deep = M(TONE.deep, { rough: 0.7 }), plate = M(TONE.plate, { rough: 0.5 });
        const b = new Batch(), put = (mat: THREE.Material) => (geo: THREE.BufferGeometry) => { b.add(geo, mat, along ? undefined : QUARTER); };
        const y0 = -T / 2, y1 = T / 2, slope = T * 0.42;
        put(deep)(chamferSlab(cutRect(L, T), 0.03, 0.004));
        finned({
          x0: -L / 2, x1: L / 2, from: -L / 2 + 0.17, to: L / 2 - 0.13, pitch: 0.052,
          outer: [[y0, 0.03], [y1, 0.03], [y1, 0.235], [y1 - 0.014, 0.25], [y0 + slope, 0.25], [y0 + 0.016, 0.15], [y0, 0.13]],
          core: [[y0 + 0.03, 0.028], [y1 - 0.006, 0.028], [y1 - 0.006, 0.21], [y0 + slope + 0.005, 0.21], [y0 + 0.03, 0.11]],
        }, put(body), put(deep));
        const s0 = y1 - T * 0.34, s1 = y1 - 0.016;
        put(plate)(chamferSlab(pts(cutOff(cutOff(rect(-L / 2 + 0.03, L / 2 - 0.03, s0, s1), 1, -1, L / 2 - 0.03 - s1), -1, 1, L / 2 - 0.03 + s0)), 0.02, 0.006).translate(0, 0, 0.247));
        const screw = steel();
        for (const sx of [-1, 1]) put(screw)(screwGeo(0.014).translate(sx * (L / 2 - 0.05), y0 + slope + 0.012, 0.254));
        b.build(g);
        node.top = 0.27;
        break;
      }
      case "socket": {
        // The socket with a processor in it: black body, the processor, the steel load plate with its window, four
        // screws, the hinge tabs and the bent load lever along one side.
        const metal = satin(M("#a2a6ac", { metal: true, rough: 0.8, roughMap: brushed([1, 1]) })), dark = plastic();
        // A processor is 40 mm square; a socket drawn larger (read from a manual, with its retention area) keeps it so.
        const size = Math.min(0.4, Math.min(W, H) - 0.03), SW = Math.min(W, size + 0.1), SH = Math.min(H, size + 0.1);
        const b = new Batch();
        b.add(chamferSlab(cutRect(SW + 0.05, SH + 0.06, 0.02), 0.01, 0.003), dark);
        b.add(chamferSlab(cutRect(SW, SH, 0.01), 0.018, 0.003), dark);
        const cpu = makeCpu({ ...kit, M }, size, cpuLid(o.cpu));
        cpu.position.z = 0.016;
        g.add(cpu);
        const win = size * 0.84 + 0.012;
        const plate = cutRect(SW - 0.004, SH - 0.004, 0.014);
        plate.holes.push(cutRect(win, win, 0.012));
        b.add(chamferSlab(plate, 0.012, 0.003).translate(0, 0, 0.034), metal);
        // The load plate's pressed ribs down both sides, and its pull tab
        for (const sx of [-1, 1]) b.add(chamferSlab(cutRect((SW - win) / 2 - 0.022, win * 0.7, 0.006, sx * (SW + win) * 0.25, 0), 0.007, 0.003).translate(0, 0, 0.0445), metal);
        b.add(chamferSlab(cutRect(0.07, 0.03, 0.008, SW * 0.2, -SH / 2 - 0.006), 0.008, 0.002).translate(0, 0, 0.036), metal);
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.add(screwGeo(0.014).translate(sx * (SW / 2 - 0.022), sy * (SH / 2 - 0.022), 0.051), metal);
        for (const sx of [-1, 1]) b.box(sx * SW * 0.29 - 0.03, sx * SW * 0.29 + 0.03, SH / 2 - 0.01, SH / 2 + 0.022, 0, 0.042, metal);
        // The lever: down the side, hooked under its catch, with the end bent out for a finger
        const yb = -SH / 2 - 0.03, lx = -SW / 2 - 0.03;
        const wire = new THREE.CatmullRomCurve3([[lx + 0.05, SH / 2 + 0.03, 0.03], [lx + 0.008, SH / 2 + 0.03, 0.03], [lx, SH / 2 + 0.02, 0.03], [lx, 0, 0.03], [lx, yb + 0.03, 0.03], [lx - 0.012, yb, 0.034], [lx - 0.05, yb - 0.008, 0.04]].map((p) => new THREE.Vector3(...p as [number, number, number])), false, "centripetal");
        b.add(new THREE.TubeGeometry(wire, 40, 0.0085, 8), metal);
        b.at(new THREE.SphereGeometry(0.013, 10, 8), metal, lx - 0.05, yb - 0.008, 0.04);
        for (const sy of [-1, 1]) b.box(lx - 0.016, lx + 0.012, sy * (SH / 2 - 0.05) - 0.018, sy * (SH / 2 - 0.05) + 0.018, 0, 0.036, metal);
        b.build(g);
        node.top = 0.06;
        break;
      }
      case "dimm": {
        // A memory slot: a channel with its groove, the key, a fixed end and the latch that holds the stick
        const body = plastic(), latch = M(TONE.latch, { rough: 0.5 });
        const wx = W / 2, gw = 0.009, top = 0.075, c = 0.007;
        const b = new Batch();
        b.add(alongY(pts([[-wx, 0], [wx, 0], [wx, top - c], [wx - c, top], [gw, top], [gw, 0.025], [-gw, 0.025], [-gw, top], [-wx + c, top], [-wx, top - c]]), H - 0.04), body);
        const ky = -H / 2 + H * 0.45;
        b.box(-gw, gw, ky - 0.008, ky + 0.008, 0.02, 0.062, body);
        b.add(alongX(pts([[-H / 2 - 0.022, 0], [-H / 2 + 0.03, 0], [-H / 2 + 0.03, 0.08], [-H / 2 + 0.02, 0.095], [-H / 2 - 0.012, 0.095], [-H / 2 - 0.022, 0.08]]), W + 0.006, 0.004), body);
        const y0 = H / 2 - 0.022;
        b.add(alongX(pts([[y0, 0], [y0 + 0.05, 0], [y0 + 0.05, 0.06], [y0 + 0.02, 0.075], [y0, 0.075]]), W + 0.006, 0.004), body);
        b.add(alongX(pts([[y0 + 0.006, 0.05], [y0 + 0.05, 0.05], [y0 + 0.082, 0.09], [y0 + 0.07, 0.112], [y0 + 0.02, 0.1], [y0 + 0.006, 0.085]]), W - 0.006, 0.004), latch);
        b.build(g);
        node.top = 0.1;
        break;
      }
      case "pcie": {
        const b = new Batch(), long = W > 0.5;
        // A manual's drawing often outlines a slot wider than it is.
        slotPieces(b, W, Math.min(H, 0.085), plastic(), M(TONE.latch, { rough: 0.5 }), it.id === board.items.find((i) => i.kind === "pcie")?.id && long ? satin(M("#a4a8ae", { metal: true, rough: 0.6, roughMap: brushed([4, 1]) })) : undefined);
        b.build(g);
        node.top = 0.135;
        break;
      }
      case "m2": {
        // An M.2 heatsink, drawn along X and turned when the slot stands up: a dark base, a painted plate whose middle is cut
        // into slanted ribs, a lighter end, its screw, and the slot's name.
        const along = W >= H, L = along ? W : H, T = along ? H : W, turn = along ? undefined : QUARTER;
        const b = new Batch(), body = M(TONE.sink, { metal: true, rough: 0.4, roughMap: brushed([1, 1]) }), deep = M(TONE.deep, { rough: 0.7 });
        b.add(chamferSlab(pts(rect(-L / 2, L / 2, -T / 2, T / 2, Math.min(0.03, T * 0.15))), 0.036, 0.006), deep, turn);
        const plan = rect(-L / 2 + 0.006, L / 2 - 0.006, -T / 2 + 0.006, T / 2 - 0.006, Math.min(0.028, T * 0.14));
        const put = (p: Pt[], z0: number, z1: number, mat: THREE.Material) => { if (p.length > 2) b.add(chamferSlab(pts(p), z1 - z0, Math.min(0.006, T * 0.1)).translate(0, 0, z0), mat, turn); };
        const a = -L * 0.02, n = 5, w = 0.036, e = a + n * (w + 0.014);
        if (L > 0.4 && T > 0.12) {
          const left = slice(plan, -L, a - 0.014, SLANT);
          const lg = chamferSlab(pts(left), 0.034, 0.006).translate(0, 0, 0.034);
          b.add(planarUV(lg, -L / 2, -L / 2 + T * 2, -T / 2, T / 2), M("#ffffff", { metal: true, rough: 0.4, map: plateArt(`m2-${it.name}`, 512, 256, TONE.sink, [{ text: it.name, x: 0.13, y: 0.52, size: 62, color: "#a9adb3", align: "left" }]) }), turn);
          for (let k = 0; k < n; k++) put(slice(plan, a + k * (w + 0.014), a + k * (w + 0.014) + w, SLANT), 0.034, 0.066, body);
          put(slice(plan, e, L, SLANT), 0.034, 0.068, body);
          put(slice(rect(-L / 2, L / 2 - 0.1, -T / 2 + 0.018, T / 2 - 0.018), e + 0.02, e + 0.055, SLANT), 0.064, 0.074, M(TONE.plate, { rough: 0.5 }));
        } else put(plan, 0.034, 0.066, body);
        const screw = steel();
        b.add(screwGeo(Math.min(0.02, T * 0.2)).translate(L / 2 - Math.min(0.05, L * 0.12), 0, 0.071), screw, turn);
        b.build(g);
        node.top = 0.078;
        break;
      }
      case "chipset": {
        // The chipset heatsink in layers: a dark base with two corners cut, and on it slanted plates with gaps between them,
        // one in the lighter grey.
        const k = Math.min(0.07, W * 0.2, H * 0.2);
        const shape = (i: number): Pt[] => [[-W / 2 + i, -H / 2 + k], [-W / 2 + k, -H / 2 + i], [W / 2 - i, -H / 2 + i], [W / 2 - i, H / 2 - k], [W / 2 - k, H / 2 - i], [-W / 2 + i, H / 2 - i]];
        const b = new Batch(), body = M(TONE.sink, { metal: true, rough: 0.4, roughMap: brushed([1, 1]) }), deep = M(TONE.deep, { rough: 0.7 }), plate = M(TONE.plate, { rough: 0.5 });
        b.add(chamferSlab(pts(shape(0)), 0.05, 0.01), deep);
        const put = (p: Pt[], z0: number, z1: number, mat: THREE.Material) => { if (p.length > 2) b.add(chamferSlab(pts(p), z1 - z0, 0.008).translate(0, 0, z0), mat); };
        const plan = shape(0.012), gap = 0.014, x = (f: number) => W * f;
        const cuts: [number, number, number, THREE.Material][] = [[-1, -0.34, 0.076, body], [-0.34, -0.24, 0.07, body], [-0.24, -0.14, 0.07, body], [-0.14, 0.3, 0.086, body], [0.3, 0.38, 0.078, plate], [0.38, 1, 0.076, body]];
        for (const [f0, f1, z1, mat] of cuts) put(slice(plan, x(f0) + gap / 2, x(f1) - gap / 2, SLANT), 0.046, z1, mat);
        if (printed.name) {
          const pw = W * 0.58, ph = H * 0.3, cx = W * 0.02, cy = H * 0.14;
          b.add(planarUV(chamferSlab(pts(slice(rect(cx - pw, cx + pw, cy - ph / 2, cy + ph / 2), cx - pw / 2 - cy * SLANT, cx + pw / 2 - cy * SLANT, SLANT)), 0.012, 0.004).translate(0, 0, 0.083), cx - pw / 2, cx + pw / 2, cy - ph / 2, cy + ph / 2),
            M("#ffffff", { rough: 0.5, map: plateArt(`chipset-${board.model}`, 512, 240, TONE.plate, [{ text: printed.name, x: 0.5, y: 0.42, size: 68, color: "#1e2023" }, { text: printed.line, x: 0.47, y: 0.72, size: 28, color: "#3a3d42" }]) }));
        }
        b.build(g);
        node.top = 0.096;
        break;
      }
      case "sata": {
        const b = new Batch(), body = plastic(), deep = M(TONE.deep, { rough: 0.7 }), down = W > H && it.v + it.h > board.h * 0.9;
        // Ports on the bottom edge open toward it, the others toward the front edge.
        if (down) { const q = new Batch(), t = new THREE.Group(); sataPorts(q, -H / 2, H / 2, -W / 2, W / 2, body, deep); t.rotation.z = -Math.PI / 2; q.build(t); g.add(t); }
        else sataPorts(b, -W / 2, W / 2, -H / 2, H / 2, body, deep);
        b.build(g);
        node.top = 0.14;
        break;
      }
      default: {
        const p = it.pins, b = new Batch();
        if (isBattery(it)) { batteryPieces(b, M, Math.min(W, H) / 2); b.build(g); node.top = 0.045; break; }
        if (housed(it) && p) {
          // A plastic housing with a socket for each pin of a power plug, or one shell round the USB 3 header's two rows
          const housing = plastic(), deep = M("#0b0b0c", { rough: 0.9 }), hh = it.kind === "power" ? 0.12 : 0.09;
          const shell = cutRect(W, H, 0.004);
          const hole = (x0: number, x1: number, y0: number, y1: number, c: number) => shell.holes.push(new THREE.Path(pts(rect(x0, x1, y0, y1, c)).getPoints().reverse()));
          if (it.kind === "power") {
            const sx = (W - 0.01) / p.cols, sy = (H - 0.01) / p.rows;
            for (let c = 0; c < p.cols; c++) for (let r = 0; r < p.rows; r++) {
              const cx = -W / 2 + 0.005 + sx * (c + 0.5), cy = -H / 2 + 0.005 + sy * (r + 0.5);
              hole(cx - sx * 0.37, cx + sx * 0.37, cy - sy * 0.37, cy + sy * 0.37, (c + r) % 2 ? Math.min(sx, sy) * 0.14 : 0);
            }
            // The ledge the plug's clip hooks over
            if (H >= W) b.box(W / 2 - 0.002, W / 2 + 0.018, -0.045, 0.045, 0.03, hh - 0.012, housing); else b.box(-0.045, 0.045, -H / 2 - 0.016, -H / 2 + 0.002, 0.03, hh - 0.012, housing);
          } else {
            hole(-W / 2 + 0.01, W / 2 - 0.01, -H / 2 + 0.01, H / 2 - 0.01, 0);
            if (H >= W) b.box(-0.006, 0.006, -H / 2 + 0.02, H / 2 - 0.02, 0, hh - 0.02, housing); else b.box(-W / 2 + 0.02, W / 2 - 0.02, -0.006, 0.006, 0, hh - 0.02, housing);
          }
          b.add(chamferSlab(shell, hh, 0.003), housing);
          b.box(-W / 2 + 0.004, W / 2 - 0.004, -H / 2 + 0.004, H / 2 - 0.004, 0.002, 0.02, deep);
          b.build(g);
          node.top = hh;
        } else if (it.id === "jusb-c") {
          b.add(chamferSlab(cutRect(W, H, 0.006), 0.1, 0.004), plastic());
          b.box(-0.012, 0.012, -H / 2 + 0.01, H / 2 - 0.01, 0.098, 0.102, M("#050505", { rough: 0.9 }));
          b.build(g);
          node.top = 0.1;
        } else if (p) {
          // Bare header pins on a black base; fan headers have a wall on one side
          const cols = p.cols, rows = p.rows;
          const bw = cols * PITCH + 0.004, bh = rows * PITCH + 0.004;
          // Inside a fan header's shell the base stops short of its sides.
          const inset = it.kind === "fan" ? 0.002 : 0;
          b.add(chamferSlab(cutRect(bw - inset * 2, bh - inset * 2, 0.003), 0.027, 0.003), plastic());
          if (it.kind === "fan") {
            const wall = M("#8f9296", { rough: 0.55 });
            if (rows === 1) { b.box(-bw / 2, bw / 2, bh / 2, bh / 2 + 0.008, 0, 0.075, wall); b.box(-bw / 2, bw / 2, -bh / 2 - 0.004, bh / 2, 0, 0.025, wall); }
            else { b.box(bw / 2, bw / 2 + 0.008, -bh / 2, bh / 2, 0, 0.075, wall); b.box(-bw / 2 - 0.004, bw / 2, -bh / 2, bh / 2, 0, 0.025, wall); }
          }
          const missing = p.missing ?? [], metal = gold();
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            node.pinAt.push(new THREE.Vector3((c - (cols - 1) / 2) * PITCH, ((rows - 1) / 2 - r) * PITCH, 0.056));
          }
          if (o.pins) node.pins = new HeaderPins(g, new THREE.BoxGeometry(0.0064, 0.0064, 0.062), metal, node.pinAt, node.pinAt.map((_, i) => !missing.includes(i)));
          else node.pinAt.forEach((at, i) => { if (!missing.includes(i)) b.box(at.x - 0.0045, at.x + 0.0045, at.y - 0.0045, at.y + 0.0045, 0.024, 0.07, metal); });
          b.build(g);
          node.top = 0.088;
        } else {
          b.add(chamferSlab(cutRect(W, H, Math.min(0.006, W * 0.15, H * 0.15)), 0.04, 0.003), plastic());
          b.build(g);
        }
      }
    }
    g.traverse((m) => { if (m instanceof THREE.Mesh) m.userData.id = it.id; });
    group.add(g);
    nodes.push(node);
  }

  // Parts that aren't slots or headers. They make it read as a real board but can't be picked.
  const deco = new THREE.Group(), b = new Batch();
  const ferrite = kit.M("#34373c", { rough: 0.6 }), sleeve = kit.M(TONE.can, { rough: 0.5 }), can = satin(kit.M("#8b8f94", { metal: true, rough: 0.7 }));
  const chipMat = kit.M(TONE.plastic, { rough: 0.55 });
  const box = (r: Rect) => [(r.u + r.w / 2) / 100, -(r.v + r.h / 2) / 100, r.w / 100, r.h / 100] as const;
  for (const r of more.chokes) {
    // A choke: a pressed block standing on a slightly smaller foot
    const [x, y, w, h] = box(r);
    b.box(x - w / 2 + 0.006, x + w / 2 - 0.006, y - h / 2 + 0.006, y + h / 2 - 0.006, 0, 0.012, can);
    b.add(chamferSlab(cutRect(w, h, 0.012, x, y), 0.058, 0.007).translate(0, 0, 0.01), ferrite);
  }
  for (const r of more.stages) { const [x, y, w, h] = box(r); b.add(chamferSlab(cutRect(w, h, 0, x, y), 0.012, 0.002), chipMat); }
  for (const c of more.caps) {
    const r = c.r / 100, h = c.h / 100, x = c.u / 100, y = -c.v / 100, seg = 16;
    // A solid capacitor: a sleeve over its foot, rolled in at the top round a bare metal lid
    b.at(new THREE.LatheGeometry([[r, 0.008], [r, h - 0.006], [r - 0.004, h], [r * 0.84, h]].map(([a, z]) => new THREE.Vector2(a, z)), seg), sleeve, x, y, 0, Math.PI / 2);
    b.at(new THREE.CylinderGeometry(r * 0.84, r * 0.84, 0.002, seg), can, x, y, h - 0.002, Math.PI / 2);
    b.box(x - r, x + r, y - r, y + r, 0, 0.008, chipMat);
  }
  for (const c of more.chips) { const [x, y, w, h] = box(c); b.add(chamferSlab(cutRect(w, h, 0.003, x, y), 0.016, 0.003), chipMat); }
  if (more.codec) { const [x, y, w, h] = box(more.codec); b.add(chamferSlab(cutRect(w, h, 0.02, x, y), 0.03, 0.006), kit.M("#3d4147", { rough: 0.5 })); b.add(chamferSlab(cutRect(w * 0.5, 0.012, 0, x, y), 0.004, 0.001).translate(0, 0, 0.029), kit.M(TONE.plate, { rough: 0.5 })); }
  for (const s of more.slots) {
    const [x, y, w, h] = box(s), q = new THREE.Group(), qb = new Batch();
    slotPieces(qb, w, h, chipMat, kit.M(TONE.latch, { rough: 0.5 }));
    q.position.set(x, y, 0); qb.build(q); deco.add(q);
  }
  if (more.sata) { const [x, y, w, h] = box(more.sata); sataPorts(b, x - w / 2, x + w / 2, y - h / 2, y + h / 2, chipMat, kit.M(TONE.deep, { rough: 0.7 })); }
  if (more.battery) {
    const q = new THREE.Group(), qb = new Batch();
    batteryPieces(qb, kit.M, 0.112); q.position.set(more.battery[0] / 100, -more.battery[1] / 100, 0); qb.build(q); deco.add(q);
  }
  // The pipe that joins the two power heatsinks round the corner, where they stand in an L
  const vrm = board.items.filter((i) => i.kind === "heatsink"), flat = vrm.find((i) => i.w > i.h), tall = vrm.find((i) => i.h > i.w);
  if (flat && tall && flat.u > tall.u + tall.w * 0.5 && flat.u - tall.u - tall.w < 20 && tall.v > flat.v + flat.h * 0.5 && tall.v - flat.v - flat.h < 20) {
    const x = (tall.u + tall.w * 0.5) / 100, y = -(flat.v + flat.h * 0.5) / 100, z = 0.13, r = 0.1;
    const path = new THREE.CatmullRomCurve3([[x, -(tall.v + 8) / 100], [x, y - r], [x + r * 0.3, y - r * 0.3], [x + r, y], [(flat.u + 8) / 100, y]].map(([a, c]) => new THREE.Vector3(a, c, z)), false, "centripetal");
    b.add(new THREE.TubeGeometry(path, 24, 0.03, 12), satin(kit.M("#8d9197", { metal: true, rough: 0.5 })));
  }
  // The screws that hold the board to its standoffs, in the PC
  if (tower) for (const [u, v] of mountHoles(board)) {
    const x = u / 100, y = -v / 100;
    b.at(new THREE.LatheGeometry([[0, 0.022], [0.016, 0.021], [0.028, 0.012], [0.03, 0.001]].reverse().map(([a, z]) => new THREE.Vector2(a, z)), 16), can, x, y, 0, Math.PI / 2);
    b.box(x - 0.014, x + 0.014, y - 0.003, y + 0.003, 0.0205, 0.0225, chipMat);
    b.box(x - 0.003, x + 0.003, y - 0.014, y + 0.014, 0.0205, 0.0225, chipMat);
  }
  b.build(deco);
  group.add(deco);
  return { group, nodes, pcb };
}

/** The clock battery lying in its holder, `r` the holder's radius: a walled ring with a steel clip over the cell's edge. */
function batteryPieces(b: Batch, M: Kit["M"], r: number) {
  const c = r * 0.89, holder = M(TONE.plastic, { rough: 0.55 }), clip = satin(M("#a2a6ac", { metal: true, rough: 0.6 }));
  b.at(new THREE.LatheGeometry([[0, 0.008], [c + 0.002, 0.008], [c + 0.002, 0.034], [r - 0.003, 0.034], [r, 0.03], [r, 0]].reverse().map(([a, z]) => new THREE.Vector2(a, z)), 36), holder, 0, 0, 0, Math.PI / 2);
  const cell = new THREE.LatheGeometry([[0, 0.04], [c - 0.01, 0.04], [c - 0.003, 0.034], [c - 0.003, 0.01]].reverse().map(([a, z]) => new THREE.Vector2(a, z)), 36).rotateX(Math.PI / 2);
  b.add(planarUV(cell, -c, c, -c, c), satin(M("#ffffff", { metal: true, rough: 0.7, map: batteryFace() })));
  b.add(chamferSlab(cutRect(0.05, 0.05, 0.008, 0, r - 0.012), 0.012, 0.003).translate(0, 0, 0.036), clip);
  b.add(chamferSlab(cutRect(0.07, 0.04, 0.006, 0, -r - 0.004), 0.03, 0.004), holder);
}
