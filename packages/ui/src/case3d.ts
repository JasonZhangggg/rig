// Real-looking PC cases from their records (core build.ts CaseShape): each known case is drawn with its own
// front, top, side glass, feet and inside, so a Fractal North reads as a North and an O11 as an O11.
//
// Tower frame, 1 unit = 100 mm: x across the case (the glass side at -x, the motherboard tray at +x),
// y up from the floor, z toward the front. Looking through the glass, the front is on the right, as on a real PC.
import * as THREE from "three";
import type { CaseShape } from "@rig/core";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { brushed, canvasTex, decal, makeFan, mm, perforated, plainFan, rbox, rng, roundRect, span, type FanLook, type Kit } from "./parts3d";
import { Batch, chamferSlab, cutRect } from "./drives3d";
import { setBack } from "./merge3d";

export interface CaseColors { caseColor: string; glass: string; glassOpacity: number; trim: string; fanFrame: string }

export interface CaseParts {
  /** Panels that stay put. */
  shell: THREE.Group;
  /** Top panel, front panel and glass, which move away when the PC is opened up. */
  top: THREE.Group; front: THREE.Group; glass: THREE.Group;
  /** The motherboard's surface (x), its top edge (y) and its rear edge (z). */
  surf: number; yTop: number; zBack: number;
  /** Power supply shroud top, or 0 in a dual-chamber case. */
  shroud: number;
  /** The power supply's middle (x and y) and its size across the back. */
  psu: { x: number; y: number; w: number; h: number };
  fan: FanLook;
}

function walnut() {
  return canvasTex("walnut", 128, 1024, (g, w, h) => {
    const r = rng(21);
    g.fillStyle = "#5a3820"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = r() * w, wd = 1 + r() * 5, light = r() < 0.4;
      g.strokeStyle = light ? `rgba(160,110,70,${0.15 + r() * 0.25})` : `rgba(30,16,8,${0.15 + r() * 0.3})`;
      g.lineWidth = wd;
      g.beginPath(); g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 64) g.lineTo(x + Math.sin(y / (90 + r() * 60) + i) * (2 + r() * 5), y);
      g.stroke();
    }
    for (let i = 0; i < 6; i++) { const y = r() * h; g.fillStyle = "rgba(40,22,10,0.25)"; g.beginPath(); g.ellipse(r() * w, y, 6 + r() * 8, 18 + r() * 30, 0, 0, Math.PI * 2); g.fill(); }
  });
}

/**
 * A box as span() draws it, but square along its bottom. The camera never goes under the floor, and all it saw of a rounded
 * bottom edge was a dark line thinner than a pixel, which showed as a row of dots round the case's foot.
 */
function standing(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material, r: number) {
  const m = span(x0, x1, y0, y1, z0, z1, mat, r), p = m.geometry.attributes.position, n = m.geometry.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [n.getX(i), n.getY(i), n.getZ(i)], flat = Math.hypot(x, z);
    if (y > -0.01 || flat < 0.01) continue;
    p.setXYZ(i, p.getX(i) + r * (x / flat - x), -(y1 - y0) / 2, p.getZ(i) + r * (z / flat - z));
    n.setXYZ(i, x / flat, 0, z / flat);
  }
  return m;
}

/** A perforated sheet facing +z (front panels, top vents). */
function sheet(kit: Kit, w: number, h: number, color: string, holes: { key: string; per: number; size?: number; hex?: boolean }, shape: THREE.BufferGeometry = new THREE.PlaneGeometry(w, h)) {
  const alpha = perforated(holes.key, [Math.max(1, Math.round(w * holes.per)), Math.max(1, Math.round(h * holes.per))], holes.size ?? 0.32, holes.hex ?? true);
  const m = new THREE.Mesh(shape, kit.M(color, { alphaMap: alpha, side: THREE.DoubleSide, rough: 0.6 }));
  // Most light passes through mesh, so it casts no shadow; a solid one darkened the whole inside.
  m.castShadow = false;
  return m;
}

/**
 * A mesh front facing +z, its dust filter behind it as real ones have: what's right behind it, the fans, shows faintly
 * and the rest of the inside doesn't. The filter is painted before the mesh (scene.ts facePanels keeps their order).
 */
function meshFront(kit: Kit, w: number, h: number, color: string, holes: Parameters<typeof sheet>[4]) {
  const g = new THREE.Group();
  // The case's own colour, much darker, so its holes read darker than the steel round them in any theme.
  const filter = new THREE.Mesh(new THREE.PlaneGeometry(w, h), kit.M(new THREE.Color(color).multiplyScalar(0.3), { op: 0.8, side: THREE.DoubleSide, rough: 1, envI: 0.3 }));
  filter.position.z = -0.012;
  // Little light gets in through mesh and filter: without this the gaps round the front fans drew stripes on the board.
  filter.castShadow = true;
  const mesh = sheet(kit, w, h, color, holes);
  mesh.renderOrder = 1;
  g.add(filter, mesh);
  return g;
}

/**
 * Glass that keeps its reflections, framed by `border` (the printed black edge on many side panels, on the inside of the
 * pane). Its cut edges show as a thin green-grey line, as tempered glass does, so the pane has a thickness.
 */
function glassPanel(kit: Kit, h: number, d: number, color: string, op: number, border = 0, borderColor = "#101113") {
  const g = new THREE.Group();
  const T = 0.012;
  // The pane stops where its cut edges start, so neither lies over the other.
  const cut = 0.003;
  const pane = new THREE.Mesh(new THREE.BoxGeometry(T, h - 2 * cut, d - 2 * cut), kit.M(color, { op, glass: true }));
  g.add(pane);
  const edge = kit.M("#8fa39b", { op: 0.55, rough: 0.2 });
  for (const sy of [-1, 1]) g.add(span(-T / 2, T / 2, sy * (h / 2 - cut), sy * h / 2, -d / 2, d / 2, edge, 0));
  for (const sz of [-1, 1]) g.add(span(-T / 2, T / 2, -h / 2 + cut, h / 2 - cut, sz * (d / 2 - cut), sz * d / 2, edge, 0));
  if (border > 0) {
    // Printed on the inner face, inset a hair from the cut edge.
    const b = kit.M(borderColor, { rough: 0.35 });
    const x0 = T / 2 - 0.0005, x1 = T / 2 + 0.0015, e = 0.004;
    g.add(span(x0, x1, h / 2 - border, h / 2 - e, -d / 2 + e, d / 2 - e, b, 0));
    g.add(span(x0, x1, -h / 2 + e, -h / 2 + border, -d / 2 + e, d / 2 - e, b, 0));
    g.add(span(x0, x1, -h / 2 + border, h / 2 - border, -d / 2 + e, -d / 2 + border, b, 0));
    g.add(span(x0, x1, -h / 2 + border, h / 2 - border, d / 2 - border, d / 2 - e, b, 0));
  }
  return g;
}

// The case's small dark pieces share a few finishes, so they join into few shapes (merge3d).
const RUBBER = "#141416", HOLE = "#040405", PORT_STEEL = "#9a9ca0";
/** The grey a dark case's inside is drawn toward. */
const INNER_LIFT = new THREE.Color("#7c7e83");

/**
 * A rubber grommet over a cable hole in a panel facing the glass or up (`n`), centred on (x, y, z), w x h across: a rounded
 * lip standing 2 mm proud all round, and well inside it the split rubber flaps over the dark behind the panel, so it reads
 * as an opening and not as a flat dark tile. Each layer is a clear step in from the one over it.
 */
function grommet(kit: Kit, n: "-x" | "y", x: number, y: number, z: number, w: number, h: number) {
  const g = new THREE.Group();
  const rubber = kit.M("#2b2c2f", { rough: 0.8 });
  const hole = kit.M(HOLE, { rough: 1 });
  const lip = 0.026, short = Math.min(w, h), long = Math.max(w, h), ring = roundRect(w, h, short * 0.3);
  ring.holes.push(new THREE.Path(roundRect(w - 2 * lip, h - 2 * lip, short * 0.3 - lip * 0.7).getPoints(5)));
  // Drawn facing +z, then turned to face -x.
  const face = (o: THREE.BufferGeometry, m: THREE.Material) => { const p = new THREE.Mesh(o.rotateY(-Math.PI / 2), m); p.receiveShadow = true; g.add(p); };
  face(chamferSlab(ring, 0.026, 0.008).translate(0, 0, -0.006), rubber);
  face(new THREE.PlaneGeometry(w - lip, h - lip).translate(0, 0, 0.0045), hole);
  // Two rows of flaps meeting along the middle, a gap between each and the next.
  const across = short / 2 - lip - 0.006, n1 = Math.max(2, Math.round(long / 0.085)), step = (long - 2 * lip) / n1;
  const shapes: THREE.Shape[] = [];
  for (let i = 0; i < n1; i++) for (const s of [-1, 1]) {
    const a0 = -long / 2 + lip + i * step + 0.003, a1 = a0 + step - 0.006, b0 = s * 0.004, b1 = s * across;
    shapes.push(new THREE.Shape((w > h ? [[a0, b0], [a1, b0], [a1, b1], [a0, b1]] : [[b0, a0], [b1, a0], [b1, a1], [b0, a1]]).map(([p, q]) => new THREE.Vector2(p, q))));
  }
  face(new THREE.ShapeGeometry(shapes).translate(0, 0, 0.0085), kit.M("#1a1b1d", { rough: 0.85, side: THREE.DoubleSide }));
  if (n === "y") g.rotation.z = -Math.PI / 2;
  g.position.set(x, y, z);
  return g;
}

/** The front I/O on top of the case, along x from x0 at depth z: power button, two USB-A, USB-C and a headset jack. */
function topIo(kit: Kit, x0: number, y: number, z: number, look: string, light: boolean) {
  const io = new THREE.Group();
  const dark = kit.M(HOLE, { rough: 1 });
  const steel = kit.M(PORT_STEEL, { metal: true, rough: 0.4 });
  const plate = kit.M(light ? "#dcdcd8" : RUBBER, { rough: 0.55 });
  // A slightly sunken strip the ports sit in.
  io.add(rbox(0.82, 0.006, 0.12, plate, x0 + 0.38, y - 0.002, z, 0.003));
  // Power button: a ring and a domed cap
  const btnMat = kit.M(look === "north" ? "#b39058" : light ? "#f4f4f2" : "#26272a", { metal: look === "north", rough: 0.4 });
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.012, 24), dark);
  ring.position.set(x0, y + 0.003, z);
  io.add(ring);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.06, 0.016, 24), btnMat);
  cap.position.set(x0, y + 0.008, z);
  io.add(cap);
  // Two USB-A: a black slot with its tongue
  const tongue = light ? btnMat : kit.M("#2b5bd7", { rough: 0.5 });
  for (const px of [x0 + 0.19, x0 + 0.33]) {
    io.add(span(px - 0.06, px + 0.06, y - 0.004, y + 0.002, z - 0.023, z + 0.023, steel, 0.002));
    io.add(span(px - 0.054, px + 0.054, y - 0.003, y + 0.0028, z - 0.018, z + 0.018, dark, 0));
    io.add(span(px - 0.048, px + 0.048, y - 0.002, y + 0.0032, z - 0.002, z + 0.009, tongue, 0));
  }
  // USB-C: a rounded slot
  io.add(rbox(0.09, 0.006, 0.03, steel, x0 + 0.48, y - 0.001, z, 0.012));
  io.add(rbox(0.078, 0.0065, 0.019, dark, x0 + 0.48, y - 0.001, z, 0.008));
  // Headset jack
  const jack = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.007, 16), steel);
  jack.position.set(x0 + 0.62, y, z);
  io.add(jack);
  const jh = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), dark);
  jh.rotation.x = -Math.PI / 2; jh.position.set(x0 + 0.62, y + 0.0037, z);
  io.add(jh);
  // Too small to cast a shadow worth drawing; all alike, so pieces of one finish join into one shape.
  io.traverse((o) => { o.castShadow = false; });
  return io;
}

/** The Fractal North's front, from Fractal's photos: 10 walnut bars, each as wide as the gap beside it,
 *  in a black frame 17 mm wide at the sides, 15 mm at the top and 22 mm up from the floor at the bottom. */
export function northSlats(W: number, H: number) {
  const side = 0.17, n = 10, bar = (W - 2 * side) / (2 * n - 1);
  return { side, bar, y0: 0.22, y1: H - 0.15, xs: Array.from({ length: n }, (_, i) => -W / 2 + side + bar / 2 + i * 2 * bar) };
}

/** On the North's glass side the glass covers the back 77% of the depth; the front is solid steel. */
export const NORTH_GLASS_SHARE = 0.77;
export function northGlassSplit(D: number) { return -D / 2 + D * NORTH_GLASS_SHARE; }

/**
 * How far the rear I/O stands off the motherboard, in scene units: the ATX I/O shield opening is 44.45 mm, and the
 * board's port cover fills it. The rear fan sits beside it, as in a real case, never through it.
 */
export const IO_CLEARANCE = 0.48;

/** Where the rear exhaust fan's centre sits across the case: beside the rear I/O, but inside the glass. */
export function rearFanX(surf: number, caseW: number, fan: number) {
  const half = (fan + 0.05) / 2;
  return Math.max(surf - IO_CLEARANCE - half, -caseW / 2 + 0.06 + half);
}

/** What shows at the back: how many slots the graphics card's bracket fills and how far down from the board's top edge it ends, and the rear ports' top and height down the board. */
export interface AtTheBack { slots?: number; bracketTo?: number; io?: { v: number; h: number } }

export function makeCase(kit: Kit, c: CaseShape, col: CaseColors, at: AtTheBack = {}): CaseParts {
  const W = mm(c.w), H = mm(c.h), D = mm(c.d);
  const t = 0.02;
  const look = c.look ?? "generic";
  const dual = c.layout === "dual-chamber";
  const bodyColor = look === "generic" ? col.caseColor : c.color;
  const lightness = new THREE.Color(bodyColor).getHSL({ h: 0, s: 0, l: 0 }).l, light = lightness > 0.5;
  // Painted steel and the O11's anodised aluminium shade as paint, not as bare metal.
  const body = kit.M(bodyColor, { rough: 0.5, roughMap: look === "o11-evo" ? brushed([2, 2]) : undefined });
  // Inside, a dark case's steel is drawn a step lighter than outside: lit only through the glass, a black tray swallowed
  // the light and the black card, cooler and fans sank into it; a grey one lets them stand off the wall, as the white
  // walls of a pale case do, while the panels seen from outside keep the case's own black.
  // The darker the case, the more: a black one most, a graphite one (the night theme's) a little.
  // A pale case goes the other way: less light gets in than falls on the outside, so in a photo a white case's inside is a
  // light grey with every edge in it showing, and only its outer panels are white.
  const innerColor = "#" + new THREE.Color(bodyColor).lerp(INNER_LIFT, 0.45 * THREE.MathUtils.clamp((0.28 - lightness) / 0.16, 0, 1)).multiplyScalar(light ? 0.88 : 1).getHexString();
  const inner = kit.M(innerColor, { rough: 0.58 });
  // Outer panels' edges are rolled, as bent steel is: wide enough to catch a line of light.
  const edgeR = t / 2 - 0.0005;
  const shell = new THREE.Group(), top = new THREE.Group(), front = new THREE.Group(), glass = new THREE.Group();
  const surf = dual ? W / 2 - 0.95 : W / 2 - 0.24;
  const yTop = H - (dual ? 0.72 : 0.26);
  const zBack = -D / 2 + 0.12;

  // Steel: the right side, floor and back. The floor and back are a lighter paint than the panels that close round them,
  // so they stop a hair inside those panels' outer faces: two colours in one plane flicker as the view turns.
  const lap = 0.004;
  shell.add(standing(W / 2 - t, W / 2, 0.05, H - t, -D / 2, D / 2, body, edgeR));
  shell.add(span(-W / 2 + lap, W / 2 - lap, 0.05 + lap, 0.05 + t, -D / 2 + t - 0.002, D / 2 - lap, inner, 0.004));
  // The power supply's place: under the shroud, or behind the board tray in a dual-chamber case.
  const psu = dual ? { x: (surf + 0.09 + W / 2 - 0.02) / 2, y: 0.55, w: 0.78, h: 0.86 } : { x: W / 2 - 0.85, y: 0.5, w: 1.5, h: 0.82 };
  // The back, with the openings a real one has: what's behind each shows through it, a clear step in from the steel.
  const slotY = (i: number) => yTop - 1.58 - i * 0.2032, slotX0 = surf - 1.22, slotX1 = surf - 0.08;
  const lastSlot = [1, 2, 3, 4, 5, 6].filter((i) => slotY(i) >= (dual ? 0.3 : 1.0)).pop() ?? 0;
  {
    const y0 = 0.05 + lap, y1 = H - t, wall = cutRect(W - 2 * lap, y1 - y0, 0, 0, (y0 + y1) / 2);
    // Seen from the front, x runs the same way as the case's.
    const hole = (x0: number, x1: number, ya: number, yb: number) => wall.holes.push(new THREE.Path(roundRect(x1 - x0, yb - ya, 0.012, (x0 + x1) / 2, (ya + yb) / 2).getPoints(3)));
    const io = at.io ?? { v: 0.08, h: 1.5 };
    // One opening a slot, a bar of steel between each and the next, as they're stamped. The card's last one ends behind the
    // foot of its bracket, and the ports' stops at their cover: past either, a bright slit of the page showed through.
    for (let i = 0; i <= lastSlot; i++) {
      const y = slotY(i) - 0.163, foot = i === (at.slots ?? 0) - 1 && at.bracketTo != null ? yTop + at.bracketTo + 0.015 : y;
      hole(slotX0, slotX1, Math.min(Math.max(y, foot), slotY(i) - 0.04), slotY(i) + 0.008);
    }
    const io0 = Math.max(yTop - io.v - io.h, slotY(0) + 0.038), io1 = Math.min(yTop - io.v, H - t - 0.05);
    hole(surf - 0.3, surf - 0.004, io0, io1);
    // Lined in to the board's edge, as the ports' cover fills it on a real one: seen past the cover, the page showed through.
    const lining = kit.M(RUBBER, { rough: 0.85 }), z0 = -D / 2 + t - 0.002;
    shell.add(span(surf - 0.31, surf - 0.298, io0 - 0.01, io1 + 0.01, z0, zBack, lining, 0));
    for (const y of [io0 - 0.003, io1 + 0.003]) shell.add(span(surf - 0.3, surf, y - 0.006, y + 0.006, z0, zBack, lining, 0));
    hole(psu.x - psu.w / 2 + 0.05, psu.x + psu.w / 2 - 0.05, psu.y - psu.h / 2 + 0.05, psu.y + psu.h / 2 - 0.05);
    if (c.fans.rear) {
      // The rear fan's grille: a round opening with punched steel across it
      const size = mm(c.fans.size), r = size * 0.47, x = rearFanX(surf, W, size), y = yTop - size / 2 - 0.08;
      wall.holes.push(new THREE.Path(new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true).getPoints(40)));
      const grille = sheet(kit, 2 * r, 2 * r, bodyColor, { key: "rear-fan", per: 9, size: 0.34 }, new THREE.CircleGeometry(r + 0.004, 40));
      grille.position.set(x, y, -D / 2 + 0.007);
      // Behind its holes, the dark of what's there. With no fan on it (a radiator took the room) the page showed through and
      // the opening was a blank white disc.
      // One sheet for each side it's seen from, on the far side of the steel and painted before it (scene.ts facePanels).
      grille.renderOrder = 1;
      const film = kit.M("#26282b", { op: 0.8, rough: 1, envI: 0.3 });
      for (const [z, turn, layer] of [[0.002, 0, 2], [0.013, Math.PI, 0]]) {
        const dark = new THREE.Mesh(new THREE.CircleGeometry(r + 0.02, 40), film);
        dark.position.set(x, y, -D / 2 + z);
        dark.rotation.y = turn;
        dark.renderOrder = layer;
        shell.add(dark);
      }
      shell.add(grille);
    }
    const back = new THREE.Mesh(chamferSlab(wall, t - lap, 0.004, 6).translate(0, 0, -D / 2 + lap), body);
    back.castShadow = back.receiveShadow = true;
    shell.add(back);
  }
  // Motherboard tray, with rubber grommets for the cables by the board's front edge
  shell.add(span(surf + 0.07, surf + 0.09, 0.05 + t, H - t, -D / 2 + t + 0.004, D / 2 - 0.06, inner, 0.004));
  if (look === "h5-flow") {
    // The H5's wide cable cover beside the board, with the NZXT mark at its foot
    const z0 = zBack + 2.57, z1 = zBack + 3.1;
    shell.add(span(surf - 0.11, surf + 0.07, 0.95, H - 0.42, z0, z1, body, 0.01));
    const mark = decal(kit, "NZXT", 0.07, { color: "#c4c5c7", weight: 800, spacing: 0.2 });
    mark.rotation.y = -Math.PI / 2;
    mark.position.set(surf - 0.112, 1.1, (z0 + z1) / 2);
    shell.add(mark);
  } else {
    for (let i = 0; i < 3; i++) shell.add(grommet(kit, "-x", surf + 0.066, yTop - 0.725 - i * 0.95, zBack + 2.65, 0.18, 0.65));
    // The cutout above the board for the processor's power cable, and the one behind the processor
    shell.add(grommet(kit, "-x", surf + 0.066, yTop + 0.13, zBack + 0.35, 0.42, 0.11));
  }
  // Expansion slot covers, behind their openings and lapping over the steel round them, as real ones lie: fitted inside the
  // openings they left a hair of page all round.
  const slotMat = kit.M(light ? "#ececec" : "#2a2b2e", { rough: 0.45 });
  // (the card's own bracket stands in its slots' places)
  for (let i = at.slots ?? 0; i <= lastSlot; i++) shell.add(span(slotX0 - 0.006, slotX1 + 0.006, slotY(i) - 0.17, slotY(i) + 0.015, -D / 2 + t - 0.0005, -D / 2 + t + 0.0045, slotMat, 0));
  // Power supply shroud
  let shroud = 0;
  if (!dual) {
    shroud = 0.95;
    const shroudMat = look === "h5-flow" ? body : inner;
    // Bent from one sheet, as a real one is: a top and a side toward the glass with a rolled edge between them, open to the
    // back, where the power supply shows through its opening, and closed at the front.
    const x0 = -W / 2 + 0.03, x1 = W / 2 - t, z0 = -D / 2 + t, z1 = D / 2 - 0.085, r = 0.018;
    const bend = new THREE.Shape();
    bend.moveTo(x0, 0.05); bend.lineTo(x0 + t, 0.05); bend.lineTo(x0 + t, shroud - t); bend.lineTo(x1, shroud - t); bend.lineTo(x1, shroud);
    bend.lineTo(x0 + r, shroud); bend.absarc(x0 + r, shroud - r, r, Math.PI / 2, Math.PI, false); bend.closePath();
    const sh = new THREE.Mesh(new THREE.ExtrudeGeometry(bend, { depth: z1 - z0 - 0.004, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, z0 + 0.002), shroudMat);
    sh.castShadow = sh.receiveShadow = true;
    shell.add(sh, span(x0 + 0.004, x1 - 0.004, 0.05, shroud - 0.004, z1 - t, z1 - 0.001, shroudMat, 0));
    // The cutout with a grommet where cables come up to the card and the board's front edge.
    shell.add(grommet(kit, "y", surf - 0.17, shroud + 0.002, D / 2 - 1.15, 0.5, 0.22));
    if (look === "h5-flow" || look === "generic") {
      const vent = sheet(kit, 1.1, 0.5, bodyColor, { key: "shroud", per: 30, size: 0.3 });
      vent.rotation.x = -Math.PI / 2;
      vent.position.set(-0.1, shroud + 0.002, D / 2 - 0.5);
      shell.add(vent);
      shell.add(span(-0.65, 0.45, shroud - 0.001, shroud + 0.001, D / 2 - 0.75, D / 2 - 0.25, kit.M("#111113", { rough: 0.9 }), 0));
    }
    if (look === "h5-flow") {
      // The shroud's glass side is perforated along its length
      const len = D - 0.5, ht = shroud - 0.22, yc = 0.05 + (shroud - 0.05) / 2;
      const holes = sheet(kit, len, ht, bodyColor, { key: "h5-shroud-side", per: 30, size: 0.3 });
      holes.rotation.y = -Math.PI / 2;
      holes.position.set(-W / 2 + 0.026, yc, 0.05);
      shell.add(holes);
      shell.add(span(-W / 2 + 0.0275, -W / 2 + 0.0285, yc - ht / 2, yc + ht / 2, 0.05 - len / 2, 0.05 + len / 2, kit.M("#3c3d40", { rough: 0.9 }), 0));
    }
    if (look === "north") {
      const slit = kit.M("#0c0c0d", { rough: 0.9 });
      for (let i = 0; i < 5; i++) shell.add(span(-W / 2 + 0.003, -W / 2 + 0.03, 0.25 + i * 0.12, 0.3 + i * 0.12, D / 2 - 1.0, D / 2 - 0.2, slit, 0.01));
    }
  } else {
    // Bottom intake grill in the main chamber
    const grill = sheet(kit, W - 1.0, D - 0.2, bodyColor, { key: "o11-bottom", per: 34, size: 0.33 });
    grill.rotation.x = -Math.PI / 2;
    grill.position.set(-0.45, 0.075, 0);
    shell.add(grill);
  }

  // Feet
  if (look === "o11-evo") {
    // Four block feet, and the I/O module under the front corner, as in Lian Li's photos
    const footMat = kit.M("#121214", { rough: 0.4 });
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      const z1 = fz * (D / 2 - 0.1) - (fx > 0 && fz > 0 ? 0.3 : 0), z0 = z1 - fz * 0.9;
      shell.add(span(fx * (W / 2 - 0.1), fx * (W / 2 - 0.5), 0, 0.05, z0, z1, footMat, 0.015));
    }
    shell.add(span(W / 2 - 0.95, W / 2 - 0.1, 0.004, 0.05, D / 2 - 0.3, D / 2 - 0.02, body, 0.008));
    const port = kit.M("#0a0a0b", { rough: 0.8 });
    for (const [x0, x1] of [[-0.85, -0.78], [-0.72, -0.62], [-0.57, -0.47], [-0.4, -0.36]]) shell.add(span(W / 2 + x0, W / 2 + x1, 0.018, 0.036, D / 2 - 0.021, D / 2 - 0.017, port, 0));
  } else if (look === "north") {
    for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.05, 24), kit.M("#141416", { rough: 0.4 }));
      foot.position.set(fx * (W / 2 - 0.25), 0.025, fz * (D / 2 - 0.35));
      shell.add(foot);
    }
  } else {
    // Moulded feet with a rubber pad under each
    const footMat = kit.M(light ? "#dcdcd8" : RUBBER, { rough: 0.55 }), pad = kit.M(RUBBER, { rough: 0.85 });
    for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = fx * (W / 2 - 0.3), z = fz * (D / 2 - 0.42);
      shell.add(span(x - 0.15, x + 0.15, 0.012, 0.05, z - 0.2, z + 0.2, footMat, 0.016));
      shell.add(span(x - 0.13, x + 0.13, 0, 0.014, z - 0.18, z + 0.18, pad, 0.005));
    }
  }

  // Top panel
  top.add(span(-W / 2, W / 2, H - t, H, -D / 2, D / 2, body, edgeR));
  if (look === "o11-evo" || look === "north" || look === "h5-flow") {
    const len = look === "o11-evo" ? D - 0.5 : D * 0.62, z0 = look === "o11-evo" ? 0 : -D / 2 + 0.2 + len / 2;
    const vent = sheet(kit, W - 0.3, len, bodyColor, { key: `top-${look}`, per: look === "o11-evo" ? 34 : 26, size: 0.34 });
    vent.rotation.x = -Math.PI / 2;
    vent.position.set(0, H + 0.003, z0);
    top.add(vent);
    top.add(span(-W / 2 + 0.15, W / 2 - 0.15, H - 0.004, H + 0.001, z0 - len / 2, z0 + len / 2, kit.M("#060607", { rough: 1 }), 0));
    // A shallow frame round the vent, so it reads as set into the panel
    const rail = body;
    const x0 = -(W - 0.3) / 2, x1 = (W - 0.3) / 2, za = z0 - len / 2, zb = z0 + len / 2, r = 0.022;
    top.add(span(x0 - r, x1 + r, H, H + 0.006, za - r, za, rail, 0.003));
    top.add(span(x0 - r, x1 + r, H, H + 0.006, zb, zb + r, rail, 0.003));
    top.add(span(x0 - r, x0, H, H + 0.006, za, zb, rail, 0.003));
    top.add(span(x1, x1 + r, H, H + 0.006, za, zb, rail, 0.003));
  }
  // Front I/O on the top front edge: power button and ports
  if (look !== "o11-evo") {
    top.add(topIo(kit, -W / 2 + 0.3, H + 0.001, D / 2 - 0.2, look, light));
  } else {
    top.add(span(W / 2 - 0.153, W / 2 - 0.01, H - 0.4, H - 0.05, D / 2 - 0.06, D / 2 + 0.003, kit.M("#202124", { rough: 0.35 }), 0.01));
  }

  // Front
  if (look === "north") {
    // Walnut slats over a black mesh, in a black steel frame
    const { side, bar, y0, y1, xs } = northSlats(W, H);
    const back = meshFront(kit, W - 2 * side + 0.02, y1 - y0 + 0.02, "#111113", { key: "north-mesh", per: 40, size: 0.3 });
    back.position.set(0, (y0 + y1) / 2, D / 2 - 0.02);
    front.add(back);
    front.add(standing(-W / 2, W / 2, 0.05, y0, D / 2 - 0.04, D / 2, body, 0.006));
    front.add(span(-W / 2, W / 2, y1, H, D / 2 - 0.04, D / 2, body, 0.006));
    for (const sx of [-1, 1]) front.add(standing(sx * W / 2 - sx * side, sx * W / 2, 0.05, H, D / 2 - 0.04, D / 2, body, 0.01));
    const wood = kit.M("#ffffff", { map: walnut(), rough: 0.55 });
    for (const x of xs) front.add(rbox(bar, y1 - y0, 0.05, wood, x, (y0 + y1) / 2, D / 2 - 0.005, 0.01));
  } else if (look === "o11-evo") {
    // Glass front, with a brushed pillar in the corner by the board
    const pane = new THREE.Mesh(new THREE.BoxGeometry(W - 0.16, H - 0.22, 0.012), kit.M(col.glass, { op: col.glassOpacity, glass: true }));
    pane.position.set(-0.07, H / 2 + 0.01, D / 2 - 0.006);
    front.add(pane);
    front.add(standing(-W / 2, W / 2, 0.05, 0.12, D / 2 - 0.05, D / 2, body, 0.006));
    front.add(standing(W / 2 - 0.15, W / 2, 0.05, H, D / 2 - 0.05, D / 2, body, 0.006));
    // The light strip down the pillar's inner edge
    front.add(span(W / 2 - 0.165, W / 2 - 0.145, 0.14, H - 0.1, D / 2 - 0.02, D / 2 + 0.002, kit.M(kit.accent, { emissive: kit.accent, ei: 1.3 }), 0.004));
    const name = decal(kit, "LIAN LI", 0.05, { color: "#bfc2c6", weight: 700, spacing: 0.3 });
    name.position.set(-0.07, 0.085, D / 2 + 0.001);
    front.add(name);
  } else {
    // Its edges reach into the frame, so no slit opens between them.
    const mesh = meshFront(kit, W - 0.08, H - 0.1, bodyColor, { key: `front-${look}`, per: look === "h5-flow" ? 30 : 16, size: look === "h5-flow" ? 0.28 : 0.32 });
    mesh.position.set(0, H / 2 + 0.01, D / 2 + 0.005);
    front.add(mesh);
    for (const [x0, x1, y0, y1] of [[-W / 2, W / 2, 0.05, 0.1], [-W / 2, W / 2, H - 0.05, H], [-W / 2, -W / 2 + 0.05, 0.05, H], [W / 2 - 0.05, W / 2, 0.05, H]]) front.add(standing(x0, x1, y0, y1, D / 2 - 0.03, D / 2 + 0.01, body, 0.006));
    if (look === "h5-flow") {
      const name = decal(kit, "NZXT", 0.06, { color: "#9a9b9d", weight: 800, spacing: 0.2 });
      name.position.set(0, 0.2, D / 2 + 0.012);
      front.add(name);
    } else {
      // A frosted trim strip, unlit: nothing says a typical case's front has lights, and lit it was the brightest thing here.
      front.add(span(W / 2 - 0.15, W / 2 - 0.1, H * 0.09, H * 0.91, D / 2 + 0.01, D / 2 + 0.03, kit.M(light ? "#c9cbce" : "#6a6d73", { rough: 0.7 }), 0.004));
    }
  }

  // Glass side: each pane sits between its steel rails, never over them.
  if (look === "o11-evo") {
    const pane = glassPanel(kit, H - 0.22, D - 0.06, col.glass, col.glassOpacity);
    pane.position.set(-W / 2 + 0.006, H / 2 + 0.01, -0.03);
    glass.add(pane);
    glass.add(standing(-W / 2, -W / 2 + 0.05, 0.05, 0.12, -D / 2, D / 2, body, 0.006));
    glass.add(span(-W / 2, -W / 2 + 0.05, H - 0.1, H, -D / 2, D / 2, body, 0.006));
  } else if (look === "north") {
    // Glass over the back 77%, solid steel over the front
    const split = northGlassSplit(D), z0 = -D / 2 + 0.06;
    const pane = glassPanel(kit, H - 0.14, split - z0, "#3a3d42", 0.13, 0.08, bodyColor);
    pane.position.set(-W / 2 + 0.006, H / 2 + 0.03, (z0 + split) / 2);
    glass.add(pane);
    glass.add(standing(-W / 2, -W / 2 + 0.012, 0.05, H, split, D / 2 - 0.035, body, 0.004));
    glass.add(standing(-W / 2, -W / 2 + t, 0.05, 0.1, -D / 2, split, body, 0.004));
    glass.add(span(-W / 2, -W / 2 + t, H - 0.04, H, -D / 2, split, body, 0.004));
    glass.add(standing(-W / 2, -W / 2 + t, 0.05, H, -D / 2, -D / 2 + 0.05, body, 0.004));
  } else {
    // A narrow black print round the glass's edge hides the steel frame behind it, as on most glass side panels.
    const pane = glassPanel(kit, H - 0.14, D - 0.12, col.glass, col.glassOpacity, 0.035);
    pane.position.set(-W / 2 + 0.006, H / 2 + 0.03, 0);
    glass.add(pane);
    // The steel edge round the glass
    glass.add(standing(-W / 2, -W / 2 + t, 0.05, 0.1, -D / 2, D / 2, body, 0.004));
    glass.add(span(-W / 2, -W / 2 + t, H - 0.04, H, -D / 2, D / 2, body, 0.004));
    glass.add(standing(-W / 2, -W / 2 + t, 0.05, H, -D / 2, -D / 2 + 0.05, body, 0.004));
  }

  const fan: FanLook = look === "h5-flow" ? { ...plainFan("#ebebe9", "#f2f2f0"), blades: 7 }
    : look === "north" ? plainFan("#17181a", "#1d1e20")
    : look === "o11-evo" ? { ...plainFan("#141517", "#1a1b1d"), rgb: kit.accent }
    : { ...plainFan(col.fanFrame), rgb: kit.accent };
  // The key stops at the glass: inside, a case is lit by what bounces about in it, evenly, and a product photo shows no
  // hard shadow across its walls. Let in, it threw the frame's and the fans' outlines over the board as odd bright shapes.
  // These sheets are never drawn; they only cast.
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const shade = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), unseen);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.userData.shade = true;
    shell.add(m);
  };
  // Into the floor, the top and the corners, so no slit of light gets past their edges.
  shade(0.004, H - 0.06, D - 0.012, -W / 2 + 0.024, H / 2 + 0.02, 0);
  if (look === "o11-evo") shade(W - 0.012, H - 0.06, 0.004, 0, H / 2 + 0.02, D / 2 - 0.02);
  // What stands inside the outer panels is set back behind them (merge3d setBack).
  shell.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== body && !o.userData.shade) setBack(o.material as THREE.Material); });
  return { shell, top, front, glass, surf, yTop, zBack, shroud, psu, fan };
}

/** A power supply: matte black with a fan grille underneath. */
/** Every printed face of the power supply in one painted map (fan grille, side label, top sticker, rear, front), so
 *  its decals cost one draw call. Regions in canvas pixels: [x, y, w, h]. */
const PSU_ATLAS = { W: 1024, H: 768, grille: [0, 0, 512, 512], label: [512, 0, 512, 256], sticker: [512, 256, 512, 256], rear: [0, 512, 512, 256], front: [512, 512, 512, 256] } as const;
type Region = readonly [number, number, number, number];

function psuAtlas() {
  return canvasTex("psu-atlas", PSU_ATLAS.W, PSU_ATLAS.H, (g) => {
    const font = (wt: number, px: number, it = false) => `${it ? "italic " : ""}${wt} ${px}px Arial, Helvetica, sans-serif`;
    const r = rng(27);
    // Fan grille: the fan's dark blades behind a guard of rings and spokes, the hub in the middle
    {
      const [x, y, s] = PSU_ATLAS.grille, cx = x + s / 2, cy = y + s / 2, R = s / 2 - 6;
      g.fillStyle = "#18191b"; g.fillRect(x, y, s, s);
      g.fillStyle = "#060607"; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#16171a";
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.3);
        g.quadraticCurveTo(cx + Math.cos(a + 0.5) * R * 0.75, cy + Math.sin(a + 0.5) * R * 0.75, cx + Math.cos(a + 0.75) * R * 0.95, cy + Math.sin(a + 0.75) * R * 0.95);
        g.lineTo(cx + Math.cos(a + 0.35) * R * 0.95, cy + Math.sin(a + 0.35) * R * 0.95);
        g.quadraticCurveTo(cx + Math.cos(a + 0.12) * R * 0.6, cy + Math.sin(a + 0.12) * R * 0.6, cx + Math.cos(a - 0.2) * R * 0.3, cy + Math.sin(a - 0.2) * R * 0.3);
        g.fill();
      }
      g.lineCap = "round";
      const wire = (w: number) => { g.lineWidth = w + 2; g.strokeStyle = "#0b0b0c"; g.stroke(); g.lineWidth = w; g.strokeStyle = "#45474c"; g.stroke(); };
      for (let k = 1; k <= 6; k++) { g.beginPath(); g.arc(cx, cy, R * (0.3 + k * 0.115), 0, Math.PI * 2); wire(4); }
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + 0.2; g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.3); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); wire(5); }
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); wire(9);
      g.fillStyle = "#2b2d31"; g.beginPath(); g.arc(cx, cy, R * 0.3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#4b4e53"; g.lineWidth = 3; g.stroke();
    }
    // Side label: a gold band, lines of print and a small table on black. No maker or wattage: Windows never says them.
    {
      const [x, y, w, h] = PSU_ATLAS.label;
      g.fillStyle = "#141517"; g.fillRect(x, y, w, h);
      g.strokeStyle = "#2a2b2e"; g.lineWidth = 3; g.strokeRect(x + 4, y + 4, w - 8, h - 8);
      g.fillStyle = "#b8964a"; g.fillRect(x + 26, y + 44, 150, 12);
      g.fillStyle = "rgba(231,229,223,0.6)"; [230, 190, 250, 160].forEach((n, k) => g.fillRect(x + 26, y + 112 + k * 26, n, 8));
      g.strokeStyle = "rgba(231,229,223,0.75)"; g.lineWidth = 2;
      g.strokeRect(x + 360, y + 100, 126, 112);
      for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(x + 360, y + 100 + k * 22.4); g.lineTo(x + 486, y + 100 + k * 22.4); g.stroke(); }
      for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + 360 + k * 31.5, y + 100); g.lineTo(x + 360 + k * 31.5, y + 212); g.stroke(); }
    }
    // Top sticker: silver, with the input ratings and the output table
    {
      const [x, y, w, h] = PSU_ATLAS.sticker;
      g.fillStyle = "#18191b"; g.fillRect(x, y, w, h);
      const s = g.createLinearGradient(x, y, x + w, y + h); s.addColorStop(0, "#c4c6c9"); s.addColorStop(1, "#9c9fa3");
      g.fillStyle = s; g.fillRect(x + 12, y + 12, w - 24, h - 24);
      g.fillStyle = "#2a2c30"; g.textAlign = "left"; g.textBaseline = "middle";
      g.fillRect(x + 30, y + 32, 210, 16);
      g.font = font(600, 14); g.fillText("AC INPUT 100-240V~  10A  50-60Hz", x + 30, y + 72);
      g.strokeStyle = "#2a2c30"; g.lineWidth = 1.5; g.strokeRect(x + 30, y + 92, w - 60, 90);
      for (let k = 1; k < 3; k++) { g.beginPath(); g.moveTo(x + 30, y + 92 + k * 30); g.lineTo(x + w - 30, y + 92 + k * 30); g.stroke(); }
      for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(x + 30 + k * ((w - 60) / 6), y + 92); g.lineTo(x + 30 + k * ((w - 60) / 6), y + 182); g.stroke(); }
      g.font = font(700, 13);
      ["DC", "+3.3V", "+5V", "+12V", "-12V", "+5Vsb"].forEach((t, k) => g.fillText(t, x + 38 + k * ((w - 60) / 6), y + 107));
      for (let k = 0; k < 5; k++) g.fillRect(x + 30 + k * 26, y + 198, 20, 20);
      for (let bx = x + 300; bx < x + w - 40;) { const bw = 1 + Math.floor(r() * 3); g.fillRect(bx, y + 196, bw, 26); bx += bw + 1 + Math.floor(r() * 2); }
    }
    // Rear: the power inlet and switch on the left, a honeycomb vent over the rest
    {
      const [x, y, w, h] = PSU_ATLAS.rear;
      g.fillStyle = "#2a2b2f"; g.fillRect(x, y, w, h);
      const vx = x + w * 0.36;
      g.fillStyle = "#020203";
      const hr = 9, dx = hr * 1.8, dy = hr * 1.56;
      for (let row = 0, yy = y + 16; yy < y + h - 10; row++, yy += dy) for (let xx = vx + (row % 2 ? dx / 2 : 0); xx < x + w - 12; xx += dx) {
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(xx + Math.cos(a) * hr, yy + Math.sin(a) * hr); }
        g.fill();
      }
      g.fillStyle = "#0b0b0c"; g.beginPath(); g.roundRect(x + 30, y + 70, 110, 80, 10); g.fill();
      g.fillStyle = "#26272a"; g.beginPath(); g.roundRect(x + 42, y + 82, 86, 56, 8); g.fill();
      g.fillStyle = "#0b0b0c"; for (const px of [58, 82, 106]) g.fillRect(x + px, y + 100, 6, 20);
      g.fillStyle = "#0b0b0c"; g.fillRect(x + 50, y + 170, 70, 46);
      g.fillStyle = "#2c2e31"; g.fillRect(x + 56, y + 176, 58, 34);
      g.fillStyle = "#c9c9c9"; g.font = font(700, 18); g.textAlign = "center"; g.fillText("I   O", x + 85, y + 194);
    }
    // Front: the modular sockets in two rows, each with its pins and printed name
    {
      const [x, y, w, h] = PSU_ATLAS.front;
      g.fillStyle = "#151618"; g.fillRect(x, y, w, h);
      const sock = (sx: number, sy: number, cols: number, rows: number, name: string) => {
        const cw = 13, sw = cols * cw + 10, sh = rows * cw + 10;
        g.fillStyle = "#050506"; g.fillRect(sx, sy, sw, sh);
        g.fillStyle = "#26282b";
        for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) g.fillRect(sx + 6 + a * cw, sy + 6 + b * cw, 9, 9);
        g.fillStyle = "rgba(225,225,222,0.7)"; g.font = font(700, 11); g.textAlign = "left"; g.fillText(name, sx, sy + sh + 13);
      };
      [0, 1, 2, 3].forEach((k) => sock(x + 24 + k * 74, y + 30, 4, 2, k < 2 ? "CPU" : "PCIe"));
      sock(x + 330, y + 30, 12, 2, "MB 24-PIN");
      [0, 1, 2].forEach((k) => sock(x + 24 + k * 82, y + 140, 5, 1, k < 2 ? "SATA" : "PERIF"));
      sock(x + 300, y + 132, 8, 2, "12V-2x6");
    }
  });
}

/** A plane w by h (a disc when round), its UVs moved onto one region of the power supply's painted map. */
function psuDecal(w: number, h: number, reg: Region, round = false) {
  const geo = round ? new THREE.CircleGeometry(w / 2, 48) : new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv;
  const u0 = reg[0] / PSU_ATLAS.W, u1 = (reg[0] + reg[2]) / PSU_ATLAS.W, v0 = 1 - (reg[1] + reg[3]) / PSU_ATLAS.H, v1 = 1 - reg[1] / PSU_ATLAS.H;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return geo;
}

/**
 * A power supply in the tower frame, centered, w across (x), h tall (y), d long (z): a chamfered black housing, the
 * fan's guard and hub on its fan face (the bottom, or the larger side when it stands on edge), the wattage label on both
 * sides, the ratings sticker opposite the fan, the inlet, switch and honeycomb vent at the rear (-z) and the modular
 * sockets at the front. fanUp prints the labels the other way up, for a supply shown lying with its fan up.
 */
export function makePsu(kit: Kit, w: number, h: number, d: number, o: { fanUp?: boolean } = {}) {
  const g = new THREE.Group();
  // Drawn with the fan facing -y; a narrow one standing on edge is turned so its fan faces +x
  const onEdge = h > w;
  const A = onEdge ? h : w, B = onEdge ? w : h;
  const body = new THREE.Group();
  if (onEdge) body.rotation.z = Math.PI / 2;
  g.add(body);
  const shell = new THREE.Mesh(chamferSlab(cutRect(A, B, 0.03), d, 0.022).translate(0, 0, -d / 2), kit.M("#17181a", { rough: 0.62 }));
  shell.castShadow = shell.receiveShadow = true;
  body.add(shell);
  const e = 0.0015, R = Math.min(A, d) * 0.42;
  const flip = o.fanUp ? Math.PI : 0;
  const q = (geo: THREE.BufferGeometry, rx: number, ry: number, x: number, y: number, z: number, rz = flip) =>
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(1, 1, 1)));
  const lw = Math.min(d * 0.78, B * 1.9), lh = lw / 2;
  const decals = [
    q(psuDecal(R * 2, R * 2, PSU_ATLAS.grille, true), Math.PI / 2, 0, 0, -B / 2 - e, 0, 0),
    q(psuDecal(lw, Math.min(lh, B - 0.12), PSU_ATLAS.label), 0, Math.PI / 2, A / 2 + e, 0, 0),
    q(psuDecal(lw, Math.min(lh, B - 0.12), PSU_ATLAS.label), 0, -Math.PI / 2, -A / 2 - e, 0, 0),
    q(psuDecal(Math.min(A - 0.2, d * 0.5) , Math.min(A - 0.2, d * 0.5) / 2, PSU_ATLAS.sticker), -Math.PI / 2, 0, 0, B / 2 + e, -d * 0.1, 0),
    q(psuDecal(A - 0.08, Math.min((A - 0.08) / 2, B - 0.08), PSU_ATLAS.rear), 0, Math.PI, 0, 0, -d / 2 - e),
    q(psuDecal(A - 0.08, Math.min((A - 0.08) / 2, B - 0.08), PSU_ATLAS.front), 0, 0, 0, 0, d / 2 + e),
  ];
  const atlas = psuAtlas();
  const printed = new THREE.Mesh(mergeGeometries(decals, false), kit.M("#ffffff", { map: atlas, bump: atlas, bumpScale: 1.2, rough: 0.6 }));
  decals.forEach((x) => x.dispose());
  printed.receiveShadow = true;
  body.add(printed);
  // The guard's raised rim and the hub, and the rear's inlet and switch, standing proud of their faces
  const b = new Batch(), dark = kit.M("#232427", { rough: 0.5 });
  b.add(new THREE.TorusGeometry(R * 0.985, 0.012, 4, 48).rotateX(Math.PI / 2).translate(0, -B / 2 - 0.004, 0), dark);
  b.add(new THREE.CylinderGeometry(R * 0.28, R * 0.29, 0.012, 24, 1, true).translate(0, -B / 2 - 0.006, 0), dark);
  const rw = A - 0.08, rh = Math.min(rw / 2, B - 0.08), sx = rw / 512, sy = rh / 256;
  // Inlet and switch frames, placed over their painted faces
  const fl = o.fanUp ? -1 : 1, px = (cx: number) => fl * (rw / 2 - cx * sx), py = (cy: number) => fl * (rh / 2 - cy * sy);
  const inlet = cutRect(110 * sx, 80 * sy, 0.006);
  inlet.holes.push(cutRect(88 * sx, 58 * sy, 0.004));
  b.add(chamferSlab(inlet, 0.012, 0.003).rotateY(Math.PI).translate(px(85), py(110), -d / 2 + 0.002), dark);
  b.build(body);
  return g;
}

export { makeFan };
