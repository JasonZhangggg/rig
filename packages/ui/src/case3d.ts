// Real-looking PC cases from their records (core build.ts CaseShape): each known case is drawn with its own
// front, top, side glass, feet and inside, so a Fractal North reads as a North and an O11 as an O11.
//
// Tower frame, 1 unit = 100 mm: x across the case (the glass side at -x, the motherboard tray at +x),
// y up from the floor, z toward the front. Looking through the glass, the front is on the right, as on a real PC.
import * as THREE from "three";
import type { CaseShape } from "@rig/core";
import { brushed, canvasTex, decal, mm, plainFan, rbox, rng, span, type FanLook, type Kit } from "./parts3d";
import { setBack } from "./merge3d";
import { circleRing, facing, press, rectRing, roundPoly, solid, type PressOpts, type Ring, type Way } from "./press3d";

export { makePsu } from "./psu3d";

export interface CaseColors { caseColor: string; glass: string; glassOpacity: number; trim: string; fanFrame: string; /** How much the dust filter behind the front holds back: less where the fans light up, so they shine through. */ filter?: number; /** The light the front fans' lit rings leave on that filter: soft, and behind the mesh. */ shine?: THREE.Color }

export interface CaseParts {
  /** Panels that stay put. */
  shell: THREE.Group;
  /** Top panel, front panel and glass, which move away when the PC is opened up. */
  top: THREE.Group; front: THREE.Group; glass: THREE.Group;
  /** The motherboard's surface (x), its top edge (y) and its rear edge (z). */
  surf: number; yTop: number; zBack: number;
  /** The case floor's upper face (y): the case stands on feet, so well over the table. */
  floor: number;
  /** Power supply shroud top, or 0 in a dual-chamber case. */
  shroud: number;
  /** The power supply's middle (x and y) and its size across the back. */
  psu: { x: number; y: number; w: number; h: number };
  fan: FanLook;
  /** Where cables come through: the tray's grommets beside the board and over it, and the shroud's openings. */
  pass: {
    side: { y: number; z: number; h: number }[]; over: { y: number; z: number };
    foot?: { x: number; y: number; z0: number; z1: number }; card?: { x: number; z: number };
  };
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
 * Fine round holes in rows set off by half a hole, as an alpha map (white is steel), and how wide one tile of it is. At a
 * few pixels a hole its smaller copies blend it into an even satin tone; up close each hole is round and clean.
 */
const HOLE_PITCH = 0.08, ROW = Math.sqrt(3) / 2;
/**
 * Gives a repeating print its own smaller copies, each faded toward the print's mean by `keep` (flat once that runs out).
 * Plainly halved, rows of holes two or three pixels apart stay crisp dots that crawl as the PC turns.
 */
function settle(t: THREE.Texture, mean: number, keep: number[]) {
  const full = t.image as HTMLCanvasElement | undefined;
  if (t.mipmaps?.length || !full?.width) return;
  const grey = Math.round(mean * 255), levels: HTMLCanvasElement[] = [];
  for (let size = full.width, k = 0; size >= 1; size /= 2, k++) {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = size;
    if (!g) return;
    g.imageSmoothingQuality = "high";
    g.drawImage(levels[k - 1] && k > 1 ? levels[k - 1] : full, 0, 0, size, size);
    levels.push(c);
  }
  levels.forEach((c, k) => { const g = c.getContext("2d")!; g.globalAlpha = 1 - (keep[k] ?? 0); g.fillStyle = `rgb(${grey},${grey},${grey})`; g.fillRect(0, 0, c.width, c.height); });
  t.mipmaps = levels as never;
  t.generateMipmaps = false;
}
function fineMesh() {
  const t = canvasTex("case-mesh", 128, 128, (g, w, h) => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#000";
    const p = w / 4;
    for (let row = -1; row <= 4; row++) for (let k = -1; k <= 4; k++) { g.beginPath(); g.ellipse((k + (row % 2 ? 0.75 : 0.25)) * p, (row + 0.5) * p, p * 0.36, (p * 0.36) / ROW, 0, 0, Math.PI * 2); g.fill(); }
  }, { data: true });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  settle(t, 0.58, [1, 0.94, 0.5, 0.08]);
  // Less sharpening along a slant than other prints get: the front is mostly seen at one, where crisp rows crawl as it turns.
  t.anisotropy = 6;
  return { tex: t, w: HOLE_PITCH * 4, h: HOLE_PITCH * 4 * ROW };
}
/** The steel's thickness at each hole: light on its lower lip, shade on its upper one. The same tile as fineMesh. */
function lips() {
  const t = canvasTex("case-mesh-lips", 128, 128, (g, w, h) => {
    g.fillStyle = "#f6f6f6"; g.fillRect(0, 0, w, h);
    const p = w / 4;
    g.lineWidth = p * 0.12;
    for (let row = -1; row <= 4; row++) for (let k = -1; k <= 4; k++) for (const [tone, from, to] of [["#ffffff", 0.1, 0.9], ["#c6c7c9", 1.2, 1.8]] as const) {
      g.strokeStyle = tone; g.beginPath(); g.ellipse((k + (row % 2 ? 0.75 : 0.25)) * p, (row + 0.5) * p, p * 0.4, (p * 0.4) / ROW, 0, from * Math.PI, to * Math.PI); g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 6;
  return t;
}
/** A honeycomb of thin steel, for fan openings. */
const CELL = 0.064;
function honeycomb() {
  const t = canvasTex("case-honeycomb", 256, 256, (g, w, h) => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#000"; g.strokeStyle = "#000"; g.lineJoin = "round"; g.lineWidth = 8;
    const p = w / 2, r = p * 0.455;
    for (let row = -1; row <= 2; row++) for (let k = -1; k <= 2; k++) {
      const cx = (k + (row % 2 ? 1 : 0.5)) * p, cy = (row + 0.5) * p;
      g.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * r, cy + (Math.sin(a) * r) / ROW); }
      g.closePath(); g.fill(); g.stroke();
    }
  }, { data: true });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { tex: t, w: CELL * 2, h: CELL * 2 * ROW };
}

/** A perforated sheet: a flat shape, or one already bent, whose UVs are in scene units. */
function sheet(kit: Kit, geo: THREE.BufferGeometry, color: string, holes = fineMesh(), map?: THREE.Texture) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / holes.w, uv.getY(i) / holes.h);
  const m = new THREE.Mesh(geo, kit.M(color, { map, alphaMap: holes.tex, side: THREE.DoubleSide, rough: 0.6 }));
  // Most light passes through mesh, so it casts no shadow; a solid one darkened the whole inside.
  m.castShadow = false;
  return m;
}

/** A flat outline facing +z with UVs in scene units. */
const flat = (ring: Ring, holes: Ring[] = []) => { const s = new THREE.Shape(ring); s.holes = holes.map((h) => new THREE.Path(h)); return new THREE.ShapeGeometry(s); };

/** A sheet facing +z folded along upright lines: its outline's corners as [x, z] from left to right, y0 to y1. */
function folded(line: [number, number][], y0: number, y1: number) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  let run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [xa, za] = line[i], [xb, zb] = line[i + 1], len = Math.hypot(xb - xa, zb - za), n = [(za - zb) / len, 0, (xb - xa) / len];
    for (const [k, y] of [[0, y0], [1, y0], [1, y1], [0, y0], [1, y1], [0, y1]]) {
      pos.push(k ? xb : xa, y, k ? zb : za); nor.push(...n); uv.push(run + k * len, y);
    }
    run += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** A lit fan's ring as a dust filter shows it: a soft band of light, brightest at the ring and gone a little way off it. */
const ringShine = () => canvasTex("ring-shine", 128, 128, (g, w) => {
  const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  for (const [t, v] of [[0, 20], [0.4, 34], [0.6, 84], [0.7, 190], [0.745, 255], [0.79, 180], [0.88, 48], [1, 0]]) grad.addColorStop(t, `rgb(${v},${v},${v})`);
  g.fillStyle = grad; g.fillRect(0, 0, w, w);
});
/**
 * A mesh front facing +z, its dust filter behind it as real ones have: what's right behind it, the fans, shows faintly
 * and the rest of the inside doesn't. The filter is painted before the mesh (scene.ts facePanels keeps their order).
 */
function meshFront(kit: Kit, geo: THREE.BufferGeometry, color: string, behind?: THREE.BufferGeometry, op = 0.8) {
  const g = new THREE.Group();
  // The case's own colour, much darker, so its holes read darker than the steel round them in any theme.
  const shade = behind ? new THREE.MeshBasicMaterial({ color: "#060607", transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })
    : kit.M(new THREE.Color(color).multiplyScalar(0.05), { op, side: THREE.DoubleSide, rough: 1, envI: 0.3 });
  const filter = new THREE.Mesh(behind ?? geo.clone(), shade);
  filter.position.z = -0.012;
  // Little light gets in through mesh and filter: without this the gaps round the front fans drew stripes on the board.
  filter.castShadow = true;
  const mesh = sheet(kit, geo, color, fineMesh(), lips());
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
  const edge = kit.M("#d3e0da", { op: 0.8, rough: 0.2 });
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
const RUBBER = "#1d1e20", HOLE = "#040405", PORT_STEEL = "#9a9ca0";
/** The grey a dark case's inside is drawn toward. */
const INNER_LIFT = new THREE.Color("#7c7e83");

/**
 * A rubber grommet in a cable hole of a panel facing the glass or up (`n`), centred on (x, y, z), w x h across: a round
 * lip standing proud of the steel, and well inside it the split rubber flaps over the dark behind the panel.
 */
function grommet(kit: Kit, n: "-x" | "+y", x: number, y: number, z: number, w: number, h: number) {
  const g = new THREE.Group();
  const lip = 0.024, short = Math.min(w, h), long = Math.max(w, h), r = short * 0.32;
  const ring = press(rectRing(-w / 2, w / 2, -h / 2, h / 2, r), [rectRing(-w / 2 + lip, w / 2 - lip, -h / 2 + lip, h / 2 - lip, r - lip * 0.6)], 0.034, { r: 0.012, seg: 3, open: true });
  const put = (geo: THREE.BufferGeometry, m: THREE.Material) => g.add(solid(facing(geo, n), m));
  put(ring.translate(0, 0, -0.018), kit.M(RUBBER, { rough: 0.8 }));
  put(flat(rectRing(-w / 2 + 0.01, w / 2 - 0.01, -h / 2 + 0.01, h / 2 - 0.01, r * 0.8)).toNonIndexed().translate(0, 0, -0.016), kit.M(HOLE, { rough: 1 }));
  // Two rows of flaps meeting along the middle, each sagging in from the lip, a gap between each and the next.
  const across = short / 2 - lip + 0.004, n1 = Math.max(2, Math.round(long / 0.085)), step = (long - 2 * lip) / n1;
  const pos: number[] = [];
  for (let i = 0; i < n1; i++) for (const s of [-1, 1]) {
    const a0 = -long / 2 + lip + i * step + 0.002, a1 = a0 + step - 0.004, q = (a: number, b: number, d: number) => (w > h ? [a, b * s, d] : [b * s, a, d]);
    const [p0, p1, p2, p3] = [q(a0, 0.004, -0.012), q(a1, 0.004, -0.012), q(a1, across, 0.002), q(a0, across, 0.002)];
    pos.push(...((s > 0) === (w > h) ? [...p0, ...p1, ...p2, ...p0, ...p2, ...p3] : [...p0, ...p2, ...p1, ...p0, ...p3, ...p2]));
  }
  const flaps = new THREE.BufferGeometry();
  flaps.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  flaps.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  flaps.computeVertexNormals();
  put(flaps, kit.M("#191a1c", { rough: 0.85, side: THREE.DoubleSide }));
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

/** What the case is made to take: how many slots the card's bracket fills and how far down from the board's top edge it ends, the rear ports' top and height down the board, the board's width, how far down its 24-pin plug's middle is, and where along the case (z) the card's power plug is and how far out from the board it faces. */
export interface AtTheBack { slots?: number; bracketTo?: number; io?: { v: number; h: number }; boardW?: number; atx?: number; card?: { z: number; out: number } }

/** How far the case stands off the table: open dark space under it, as on any real case's feet. */
const STAND: Record<string, number> = { generic: 0.17, north: 0.15, "h5-flow": 0.16, "o11-evo": 0.14 };
/** The gap round each outer panel, and how thick the sheet is. */
const GAP = 0.024, t = 0.02;

export function makeCase(kit: Kit, c: CaseShape, col: CaseColors, at: AtTheBack = {}): CaseParts {
  const W = mm(c.w), H = mm(c.h), D = mm(c.d);
  const look = c.look ?? "generic", plain = look === "generic";
  const dual = c.layout === "dual-chamber";
  const base = STAND[look] ?? STAND.generic;
  const bodyColor = plain ? col.caseColor : c.color;
  const lightness = new THREE.Color(bodyColor).getHSL({ h: 0, s: 0, l: 0 }).l, light = lightness > 0.5;
  // Painted steel and the O11's anodised aluminium shade as paint, not as bare metal.
  const body = kit.M(bodyColor, { rough: light ? 0.3 : 0.16, roughMap: look === "o11-evo" ? brushed([2, 2]) : undefined });
  // Inside, a dark case's steel is drawn a step lighter than outside: lit only through the glass, a black tray swallowed
  // the light and the black card, cooler and fans sank into it. The darker the case, the more: a black one most, a graphite
  // one (the night theme's) a little, a white one not at all.
  const innerColor = "#" + new THREE.Color(bodyColor).lerp(INNER_LIFT, 0.45 * THREE.MathUtils.clamp((0.28 - lightness) / 0.16, 0, 1)).getHexString();
  const inner = kit.M(innerColor, { rough: 0.58 });
  const black = kit.M(RUBBER, { rough: 0.8 }), dark = kit.M(HOLE, { rough: 1 });
  const shell = new THREE.Group(), top = new THREE.Group(), front = new THREE.Group(), glass = new THREE.Group();
  const surf = dual ? W / 2 - 0.95 : W / 2 - 0.24;
  const yTop = H - (dual ? 0.72 : 0.26);
  const zBack = -D / 2 + 0.12;
  const tray = surf + 0.07;
  const floor = base + t;
  const shroud = dual ? 0 : base + 0.89;

  /** Adds an outline pressed `depth` thick that faces `way`, its back at `from` along that axis. */
  const panel = (into: THREE.Group, way: Way, from: number, ring: Ring, holes: Ring[], depth: number, mat: THREE.Material, o: PressOpts = {}) => {
    const m = solid(facing(press(ring, holes, depth, o), way, from), mat);
    into.add(m);
    return m;
  };
  // Outlines facing up are drawn in x and -z, and ones facing back in -x and y: these take the tower's own axes.
  const upRect = (x0: number, x1: number, z0: number, z1: number, r = 0, seg = 6) => rectRing(x0, x1, -z1, -z0, r, seg);
  const backward = (ring: Ring) => ring.map((p) => new THREE.Vector2(-p.x, p.y));

  // ---------- the steel box ----------
  const sideZ1 = plain || look === "h5-flow" ? D / 2 - 0.04 - GAP : D / 2;
  const capY = plain ? H - 0.12 : H - t;
  // The panel over the tray's far side, its edges rolled over as bent steel is: wide enough to catch a line of light.
  panel(shell, "+x", W / 2 - t, rectRing(-sideZ1, D / 2, base, capY - (plain ? GAP : 0), 0.015), [], t, body, { r: 0.012, seg: 3 });
  // The floor and back are a lighter paint than the panels that close round them, so they stop a hair inside those
  // panels' outer faces: two colours in one plane flicker as the view turns.
  const lap = 0.004;
  shell.add(span(-W / 2 + lap, W / 2 - lap, base + lap, floor, -D / 2 + t - 0.002, D / 2 - 0.045, inner, 0.004));
  if (plain) {
    // Dark steel behind the gaps between the panels, so they read as shadow and not as slits of light.
    shell.add(span(W / 2 - t - 0.006, W / 2 - t - 0.001, capY - 0.06, capY + 0.03, -D / 2 + 0.03, D / 2 - 0.05, dark, 0));
    shell.add(span(W / 2 - t - 0.008, W / 2 - t - 0.001, floor, capY, D / 2 - 0.08, D / 2 - 0.041, dark, 0));
    glass.add(span(-W / 2 + 0.04, -W / 2 + 0.046, capY - 0.06, capY + 0.03, -D / 2 + 0.03, D / 2 - 0.05, dark, 0));
  }

  // The power supply's place: under the shroud, by the window in it, or behind the board tray in a dual-chamber case.
  const psu = dual ? { x: (surf + 0.09 + W / 2 - 0.02) / 2, y: floor + 0.45, w: 0.78, h: 0.86 }
    : { x: plain ? -W / 2 + 0.09 + 0.75 : W / 2 - 0.85, y: floor + 0.01 + 0.41, w: 1.5, h: 0.82 };

  // ---------- the back ----------
  // The openings a real one has: what's behind each shows through it, a clear step in from the steel.
  const slotY = (i: number) => yTop - 1.58 - i * 0.2032, slotX0 = surf - 1.22, slotX1 = surf - 0.08;
  const lastSlot = [1, 2, 3, 4, 5, 6].filter((i) => slotY(i) - 0.17 >= (dual ? base + 0.1 : shroud + 0.02)).pop() ?? 0;
  {
    const wall = rectRing(-W / 2 + lap, W / 2 - lap, base + lap, H - t - 0.002, 0.02), holes: Ring[] = [];
    const hole = (x0: number, x1: number, ya: number, yb: number) => holes.push(rectRing(x0, x1, ya, yb, 0.012, 3));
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
    const z0 = -D / 2 + t - 0.002;
    shell.add(span(surf - 0.31, surf - 0.298, io0 - 0.01, io1 + 0.01, z0, zBack, black, 0));
    for (const y of [io0 - 0.003, io1 + 0.003]) shell.add(span(surf - 0.3, surf, y - 0.006, y + 0.006, z0, zBack, black, 0));
    hole(psu.x - psu.w / 2 + 0.05, psu.x + psu.w / 2 - 0.05, psu.y - psu.h / 2 + 0.05, psu.y + psu.h / 2 - 0.05);
    if (c.fans.rear) {
      // The rear fan's opening, stamped as a honeycomb
      const size = mm(c.fans.size), r = size * 0.475, x = rearFanX(surf, W, size), y = yTop - size / 2 - 0.08;
      holes.push(circleRing(x, y, r, 48));
      const grille = sheet(kit, flat(circleRing(0, 0, r + 0.004, 48)), bodyColor, honeycomb());
      grille.position.set(x, y, -D / 2 + 0.007);
      // Behind its holes, the dark of what's there. With no fan on it (a radiator took the room) the page showed through and
      // the opening was a blank white disc.
      // One sheet for each side it's seen from, on the far side of the steel and painted before it (scene.ts facePanels).
      grille.renderOrder = 1;
      const film = new THREE.MeshBasicMaterial({ color: "#0b0c0d", transparent: true, opacity: 0.94, depthWrite: false });
      for (const [z, turn, layer] of [[0.002, 0, 2], [0.013, Math.PI, 0]]) {
        const d = new THREE.Mesh(new THREE.CircleGeometry(r + 0.02, 40), film);
        d.position.set(x, y, -D / 2 + z);
        d.rotation.y = turn;
        d.renderOrder = layer;
        shell.add(d);
      }
      shell.add(grille);
      // Its four screws, through the steel into the fan's corners
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) screw(shell, "-z", x + sx * size * 0.4375, y + sy * size * 0.4375, -D / 2 + lap, 0.032, black);
    }
    panel(shell, "-z", -D / 2 + t, backward(wall), holes.map(backward), t - lap, body, { r: 0.006, holeR: 0.005, seg: 2 });
  }
  // Expansion slot covers, behind their openings and lapping over the steel round them, as real ones lie: fitted inside the
  // openings they left a hair of page all round. (the card's own bracket stands in its slots' places)
  for (let i = at.slots ?? 0; i <= lastSlot; i++) {
    const y0 = slotY(i) - 0.17, y1 = slotY(i) + 0.013, vents: Ring[] = [], n = 13, x0 = slotX0 + 0.1, step = (slotX1 - 0.07 - x0) / n;
    for (let k = 0; k < n; k++) vents.push(rectRing(x0 + k * step, x0 + k * step + step * 0.62, y0 + 0.045, y1 - 0.045, 0.02, 3));
    const z = -D / 2 + t - 0.0005;
    panel(shell, "+z", z + 0.001, rectRing(slotX0 - 0.006, slotX1 + 0.006, y0, y1, 0.012, 2), vents, 0.005, inner, { r: 0.003, holeR: 0.0015, seg: 1 });
    // The dark behind its vents, in place of the page
    shell.add(span(slotX0 + 0.06, slotX1 - 0.03, y0 + 0.03, y1 - 0.03, z, z + 0.0006, dark, 0));
  }
  // The flange their tabs, and the card's bracket, are screwed to
  const flangeX = surf - 1.42;
  if (flangeX > -W / 2 + 0.12) {
    panel(shell, "+z", -D / 2 + t - 0.001, rectRing(flangeX, flangeX + 0.1, slotY(lastSlot) - 0.2, slotY(0) + 0.06, 0.02, 3), [], 0.03, inner, { r: 0.008, seg: 2 });
    for (let i = 0; i <= lastSlot; i++) screw(shell, "+z", flangeX + 0.05, slotY(i) - 0.08, -D / 2 + t + 0.029, 0.03, black);
  }

  // ---------- the motherboard tray ----------
  const zSide = zBack + Math.max(2.44, at.boardW ?? 2.44) + 0.24, rows: number[] = [];
  const atx = (at.atx ?? 1.22) - (dual ? 0.08 : 0), gh = dual ? 0.74 : 0.56, low = dual ? base + 0.2 : shroud + 0.1;
  for (let k = -1; k < 3; k++) { const y = yTop - atx - k * (gh + 0.21); if (y + gh / 2 < yTop + 0.02 && y - gh / 2 > low) rows.push(y); }
  const over = { y: yTop + 0.12, z: zBack + 0.4 };
  const cover = look === "h5-flow", trayHoles: Ring[] = [];
  const pressed: { ring: Ring; holes: Ring[] }[] = [];
  trayHoles.push(rectRing(over.z - 0.2, over.z + 0.2, over.y - 0.048, over.y + 0.048, 0.03, 3));
  if (!cover) for (const y of rows) trayHoles.push(rectRing(zSide - 0.085, zSide + 0.085, y - gh / 2 + 0.005, y + gh / 2 - 0.005, 0.05, 3));
  const wide = D / 2 - 0.34 - zSide;
  if (plain && wide > 1) {
    // Beside the grommets the sheet is pressed into two broad raised fields, with cut-outs through them to the far side.
    const z0 = zSide + 0.47, z1 = D / 2 - 0.36, y0 = shroud + 0.2, y1 = yTop - 0.4, mid = (y0 + y1) / 2, zc = z1 - 0.2;
    for (const [a, b] of [[y0, mid - 0.05], [mid + 0.05, y1]]) {
      const cuts: [number, number, number, number][] = [[zc - 0.07, zc + 0.07, a + 0.16, b - 0.16], [z0 + 0.13, zc - 0.2, b - 0.3, b - 0.16], [z0 + 0.13, zc - 0.2, a + 0.16, a + 0.3]];
      pressed.push({ ring: rectRing(z0, z1, a, b, 0.07), holes: cuts.map(([p, q, u, v]) => rectRing(p, q, u, v, 0.03, 4)) });
      trayHoles.push(...cuts.map(([p, q, u, v]) => rectRing(p - 0.008, q + 0.008, u - 0.008, v + 0.008, 0.038, 3)));
    }
  }
  // What shows in its openings is the unlit room behind the tray, where the cables run
  const unlit = kit.M(new THREE.Color(innerColor).multiplyScalar(0.22), { rough: 1, envI: 0.3 });
  if (!dual) shell.add(span(tray + 0.1, tray + 0.104, shroud, H - 0.04, -D / 2 + 0.05, D / 2 - 0.07, unlit, 0));
  panel(shell, "-x", tray + t, rectRing(-D / 2 + t + 0.004, D / 2 - 0.06, floor - 0.008, H - t - 0.004, 0), trayHoles, t, inner, { r: 0, holeR: 0.006, seg: 2 });
  for (const f of pressed) {
    panel(shell, "-x", tray + 0.001, f.ring, f.holes, 0.017, inner, { r: 0.014, holeR: 0.006, seg: 3, open: true });
    // Where a drive's sled is screwed on
    const box = new THREE.Box2().setFromPoints(f.ring);
    for (const z of [box.min.x + 0.2, box.min.x + 0.5]) screw(shell, "-x", 0, (box.min.y + box.max.y) / 2, tray - 0.0155, 0.024, inner, z);
  }
  if (cover) {
    // The H5's wide cable cover beside the board, with the NZXT mark at its foot
    const z0 = zBack + 2.57, z1 = zBack + 3.1;
    panel(shell, "-x", tray, rectRing(z0, z1, shroud, H - 0.42, [0, 0, 0.04, 0.04]), [], 0.18, body, { r: 0.02, seg: 4, open: true });
    const mark = decal(kit, "NZXT", 0.07, { color: "#c4c5c7", weight: 800, spacing: 0.2 });
    mark.rotation.y = -Math.PI / 2;
    // By how far off it is among the see-through pieces, as the glass in front of it is
    mark.renderOrder = 0;
    mark.position.set(tray - 0.182, shroud + 0.15, (z0 + z1) / 2);
    shell.add(mark);
  } else {
    for (const y of rows) shell.add(grommet(kit, "-x", tray, y, zSide, 0.18, gh));
    // Lanced loops between them, for tying cables down
    for (const y of rows.slice(1).map((y, i) => (y + rows[i]) / 2)) for (const z of [zSide - 0.03, zSide + 0.24]) tieLoop(shell, tray, y, z, inner);
    if (!dual) {
      // A bar beside them, which the cables are laced behind
      const z0 = zSide + 0.17, y0 = rows[rows.length - 1] - gh / 2, y1 = rows[0] + gh / 2;
      panel(shell, "-x", tray - 0.05, rectRing(z0, z0 + 0.13, y0, y1, 0.045), [], 0.03, body, { r: 0.012, backR: 0.008, seg: 3 });
      for (const y of [y0 + 0.14, (y0 + y1) / 2, y1 - 0.14]) shell.add(span(tray - 0.054, tray + 0.001, y - 0.04, y + 0.04, z0 + 0.035, z0 + 0.095, inner, 0));
    }
  }
  // The cutout above the board for the processor's power cable
  shell.add(grommet(kit, "-x", tray, over.y, over.z, 0.42, 0.11));

  // ---------- the power supply's shroud ----------
  const pass: CaseParts["pass"] = { side: rows.map((y) => ({ y, z: zSide, h: gh })), over };
  if (!dual) {
    const mat = look === "h5-flow" ? body : inner;
    // Bent from one sheet, as a real one is: a top and a side toward the glass with a round edge between them, open to the
    // back, where the power supply shows through its opening, and closed at the front.
    const x0 = -W / 2 + (plain ? 0.05 : 0.03), x1 = W / 2 - t, z0 = -D / 2 + t, z1 = D / 2 - 0.085, r = 0.05;
    const topHoles: Ring[] = [], sideHoles: Ring[] = [];
    // A long slot at the board's foot for the front panel's leads, and one in front of the card for its power cable
    const foot = { x: surf - 0.13, y: shroud, z0: zBack + 0.25, z1: zBack + 2.35 };
    pass.foot = foot;
    topHoles.push(upRect(foot.x - 0.045, foot.x + 0.045, foot.z0, foot.z1, 0.04));
    const cardX = at.card ? Math.max(x0 + 0.17, surf - at.card.out - 0.1) : 0;
    if (at.card) {
      pass.card = { x: cardX, z: at.card.z };
      shell.add(grommet(kit, "+y", cardX, shroud - 0.002, at.card.z, 0.17, 0.5));
      topHoles.push(upRect(cardX - 0.08, cardX + 0.08, at.card.z - 0.245, at.card.z + 0.245, 0.05));
    }
    // Vents over the front of it, under the front fans: a fine mesh set into the sheet
    const vent = { x0: -W / 2 + 0.3, x1: surf - 0.35, z0: D / 2 - 1.2, z1: D / 2 - 0.35 };
    const clear = !at.card || at.card.z + 0.35 < vent.z0;
    if (!clear) vent.x0 = cardX + 0.2;
    if (look !== "north") {
      const ring = upRect(vent.x0, vent.x1, vent.z0, vent.z1, 0.06);
      topHoles.push(ring);
      const mesh = sheet(kit, facing(flat(ring), "+y", shroud - 0.0135), bodyColor);
      shell.add(mesh, span(vent.x0 - 0.02, vent.x1 + 0.02, shroud - t - 0.006, shroud - t - 0.001, vent.z0 - 0.02, vent.z1 + 0.02, kit.M("#1a1b1c", { rough: 0.9 }), 0));
    }
    if (plain) {
      // The window the power supply's label shows through, and a row of slanted vents beside it
      sideHoles.push(rectRing(-D / 2 + 0.26, -D / 2 + 1.52, floor + 0.14, shroud - 0.13, 0.07));
      const n = 11, y0 = floor + 0.2, y1 = shroud - 0.2, lean = 0.2;
      for (let i = 0; i < n; i++) { const z = D / 2 - 2.2 + i * 0.13; sideHoles.push(roundPoly([[z, y0], [z + 0.045, y0], [z + 0.045 + lean, y1], [z + lean, y1]], 0.02, 3)); }
    }
    if (plain) shell.add(span(x0 + 0.05, x0 + 0.056, floor + 0.1, shroud - 0.09, D / 2 - 2.3, D / 2 - 0.3, unlit, 0));
    shell.add(span(foot.x - 0.08, foot.x + 0.08, shroud - 0.066, shroud - 0.06, foot.z0 - 0.03, foot.z1 + 0.03, unlit, 0));
    panel(shell, "+y", shroud - t, upRect(x0 + r, x1, z0 + 0.002, z1 - 0.002), topHoles, t, mat, { r: 0, holeR: 0.008, seg: 2 });
    panel(shell, "-x", x0 + t, rectRing(z0 + 0.002, z1 - 0.002, floor - 0.005, shroud - r), sideHoles, t, mat, { r: 0, holeR: 0.008, seg: 2 });
    // It runs on over both sheets it joins, a hair proud of them: where they only met, or lay at the same height, the seam broke
    // into a dotted line.
    const bend: Ring = [], over = 0.03, lift = 0.0008, arc = (k: number, by: number) => { const a = Math.PI / 2 + (k / 10) * (Math.PI / 2); return new THREE.Vector2(x0 + r + by * Math.cos(a), shroud - r + by * Math.sin(a)); };
    bend.push(new THREE.Vector2(x0 + r + over, shroud + lift));
    for (let k = 0; k <= 10; k++) bend.push(arc(k, r + lift));
    bend.push(new THREE.Vector2(x0 - lift, shroud - r - over), new THREE.Vector2(x0 + t, shroud - r - over));
    for (let k = 10; k >= 0; k--) bend.push(arc(k, r - t));
    bend.push(new THREE.Vector2(x0 + r + over, shroud - t));
    panel(shell, "+z", z0 + 0.002, bend, [], z1 - z0 - 0.004, mat);
    shell.add(span(x0 + 0.022, x1 - 0.004, floor, shroud - t - 0.001, z1 - t, z1 - 0.001, mat, 0));
    if (look === "h5-flow") {
      // The shroud's glass side is perforated along its length
      const ring = rectRing(-D / 2 + 0.3, D / 2 - 0.3, floor + 0.07, shroud - 0.1, 0.03);
      shell.add(sheet(kit, facing(flat(ring), "-x", x0 - 0.0085), bodyColor));
      panel(shell, "-x", x0 + 0.001, ring, [], 0.0055, kit.M("#3c3d40", { rough: 0.9 }), { open: true });
    }
    if (look === "north") {
      const slit = kit.M("#0c0c0d", { rough: 0.9 });
      for (let i = 0; i < 5; i++) shell.add(span(x0 - 0.005, x0 + 0.002, base + 0.2 + i * 0.12, base + 0.25 + i * 0.12, D / 2 - 1.0, D / 2 - 0.2, slit, 0));
    }
  } else {
    pass.foot = { x: surf - 0.12, y: floor + 0.02, z0: zBack + 0.2, z1: zBack + 2.35 };
    // Bottom intake grill in the main chamber
    shell.add(sheet(kit, facing(flat(upRect(-W / 2 + 0.05, W / 2 - 0.95, -D / 2 + 0.1, D / 2 - 0.1, 0.04)), "+y", base + 0.025), bodyColor));
  }

  // ---------- feet ----------
  if (look === "o11-evo") {
    // Four block feet, and the I/O module under the front corner, as in Lian Li's photos
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      const z1 = fz * (D / 2 - 0.1) - (fx > 0 && fz > 0 ? 0.3 : 0), z0 = z1 - fz * 0.9;
      shell.add(span(fx * (W / 2 - 0.1), fx * (W / 2 - 0.5), 0, base, z0, z1, black, 0.02));
    }
    shell.add(span(W / 2 - 0.95, W / 2 - 0.1, base - 0.06, base, D / 2 - 0.3, D / 2 - 0.02, body, 0.01));
    for (const [x0, x1] of [[-0.85, -0.78], [-0.72, -0.62], [-0.57, -0.47], [-0.4, -0.36]]) shell.add(span(W / 2 + x0, W / 2 + x1, base - 0.04, base - 0.02, D / 2 - 0.021, D / 2 - 0.017, dark, 0));
  } else if (look === "north") {
    for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const foot = new THREE.CylinderGeometry(0.13, 0.12, base, 28).translate(fx * (W / 2 - 0.25), base / 2, fz * (D / 2 - 0.35));
      shell.add(solid(foot, black));
    }
  } else {
    // Two moulded feet right across the case, leaning in toward the floor, and the recessed black belly between them
    for (const s of [-1, 1]) {
      const a = s * (D / 2 - 0.16), b = s * (D / 2 - 1.06);
      const side = roundPoly([[-(a - s * 0.05), 0], [-(b + s * 0.16), 0], [-b, base - 0.03], [-b, base + 0.002], [-a, base + 0.002], [-a, 0.05]], [0.02, 0.06, 0.02, 0, 0, 0.03], 3);
      panel(shell, "+x", -W / 2 + 0.07, side, [], W - 0.14, black, { r: 0.018, backR: 0.018, seg: 2 });
    }
    shell.add(span(-W / 2 + 0.12, W / 2 - 0.12, base - 0.035, base + 0.002, -D / 2 + 0.1, D / 2 - 0.1, black, 0.006));
  }

  // ---------- the top ----------
  const capZ1 = plain ? sideZ1 : D / 2;
  if (plain) {
    // One sheet bent down over both sides, its bends as round as the front's corners
    const R = 0.075, y = capY;
    const rail = (s: 1 | -1) => {
      const ring: Ring = [new THREE.Vector2(s * W / 2, y)];
      const arc = (rad: number, k: number) => { const a = (k / 7) * Math.PI / 2; return new THREE.Vector2(s * (W / 2 - R + rad * Math.cos(a)), H - R + rad * Math.sin(a)); };
      for (let k = 0; k <= 7; k++) ring.push(arc(R, k));
      for (let k = 7; k >= 0; k--) ring.push(arc(R - t, k));
      ring.push(new THREE.Vector2(s * (W / 2 - t), y));
      panel(top, "+z", -D / 2, ring, [], capZ1 + D / 2, body, { r: 0.004, backR: 0.004, seg: 1 });
    };
    rail(1); rail(-1);
    const vent = upRect(-W / 2 + 0.2, W / 2 - 0.2, -D / 2 + 0.25, D / 2 - 0.62, 0.09);
    panel(top, "+y", H - t, upRect(-W / 2 + R, W / 2 - R, -D / 2, capZ1), [vent], t, body, { r: 0, holeR: 0.011, seg: 3 });
    top.add(sheet(kit, facing(flat(vent), "+y", H - 0.0135), bodyColor));
    panel(top, "+y", H - 0.019, upRect(-W / 2 + 0.19, W / 2 - 0.19, -D / 2 + 0.24, D / 2 - 0.61, 0.09), [], 0.001, kit.M("#1a1b1c", { rough: 1 }));
  } else {
    panel(top, "+y", H - t, upRect(-W / 2, W / 2, -D / 2, capZ1, 0.02), [], t, body, { r: 0.0115, seg: 4 });
    const len = look === "o11-evo" ? D - 0.5 : D * 0.62, zc = look === "o11-evo" ? 0 : -D / 2 + 0.2 + len / 2;
    const vent = upRect(-(W - 0.3) / 2, (W - 0.3) / 2, zc - len / 2, zc + len / 2, 0.03);
    top.add(sheet(kit, facing(flat(vent), "+y", H + 0.003), bodyColor));
    panel(top, "+y", H - 0.004, vent, [], 0.005, kit.M("#1a1b1c", { rough: 1 }), { open: true });
    // A shallow frame round the vent, so it reads as set into the panel
    panel(top, "+y", H - 0.001, upRect(-(W - 0.3) / 2 - 0.024, (W - 0.3) / 2 + 0.024, zc - len / 2 - 0.024, zc + len / 2 + 0.024, 0.05), [vent], 0.008, body, { r: 0.004, seg: 2, open: true });
  }
  // Front I/O on the top front edge: power button and ports
  if (look !== "o11-evo") top.add(topIo(kit, -W / 2 + (plain ? 0.36 : 0.3), H + 0.001, D / 2 - (plain ? 0.3 : 0.2), look, light));
  else top.add(span(W / 2 - 0.153, W / 2 - 0.01, H - 0.4, H - 0.05, D / 2 - 0.06, D / 2 + 0.003, kit.M("#202124", { rough: 0.35 }), 0.01));

  // ---------- the front ----------
  const zf = D / 2 - 0.04;
  if (look === "north") {
    // Walnut slats over a black mesh, in a black steel frame
    const { side, bar, y0, y1, xs } = northSlats(W, H);
    const back = meshFront(kit, flat(rectRing(-W / 2 + side - 0.01, W / 2 - side + 0.01, y0 - 0.01, y1 + 0.01)), "#111113");
    back.position.z = D / 2 - 0.02;
    front.add(back);
    panel(front, "+z", zf, rectRing(-W / 2, W / 2, base, H, 0.025), [rectRing(-W / 2 + side, W / 2 - side, y0, y1, 0.008, 2)], 0.04, body, { r: 0.012, holeR: 0.005, seg: 3 });
    const wood = kit.M("#ffffff", { map: walnut(), rough: 0.55 });
    for (const x of xs) front.add(rbox(bar, y1 - y0, 0.05, wood, x, (y0 + y1) / 2, D / 2 - 0.005, 0.014));
  } else if (look === "o11-evo") {
    // Glass front, with a brushed pillar in the corner by the board
    const pane = new THREE.Mesh(new THREE.BoxGeometry(W - 0.16, H - 0.1 - base - 0.07, 0.012), kit.M(col.glass, { op: col.glassOpacity, glass: true }));
    pane.position.set(-0.07, (base + 0.07 + H - 0.1) / 2, D / 2 - 0.006);
    front.add(pane);
    panel(front, "+z", D / 2 - 0.05, rectRing(-W / 2, W / 2 - 0.15, base, base + 0.07, 0.01), [], 0.05, body, { r: 0.01 });
    panel(front, "+z", D / 2 - 0.05, rectRing(W / 2 - 0.15, W / 2, base, H, 0.015), [], 0.05, body, { r: 0.012 });
    // The light strip down the pillar's inner edge
    front.add(span(W / 2 - 0.165, W / 2 - 0.145, base + 0.09, H - 0.1, D / 2 - 0.02, D / 2 + 0.002, kit.M(kit.accent, { emissive: kit.accent, ei: 1.3 }), 0.004));
    const name = decal(kit, "LIAN LI", 0.05, { color: "#bfc2c6", weight: 700, spacing: 0.3 });
    name.position.set(-0.07, base + 0.035, D / 2 + 0.001);
    front.add(name);
  } else if (look === "h5-flow") {
    // A thin frame round a flat mesh, over a plain foot with the maker's mark
    const open = rectRing(-W / 2 + 0.06, W / 2 - 0.06, base + 0.14, H - 0.07, 0.03);
    panel(front, "+z", zf, rectRing(-W / 2, W / 2, base, H, 0.05), [open], 0.055, body, { r: 0.03, holeR: 0.008, seg: 5 });
    const mesh = meshFront(kit, flat(open), bodyColor);
    mesh.position.z = D / 2 + 0.003;
    front.add(mesh);
    const name = decal(kit, "NZXT", 0.06, { color: "#9a9b9d", weight: 800, spacing: 0.2 });
    name.position.set(0, base + 0.07, D / 2 + 0.0155);
    front.add(name);
  } else {
    // A moulded frame with round corners, and set into it a mesh folded along an upright blade nearer the glass side: its two
    // faces take the light apart, so the front has a shape from any side.
    const x0 = -W / 2 + 0.13, x1 = W / 2 - 0.13, y0 = base + 0.3, y1 = H - 0.15, ridge = -W / 2 + 0.68, z0 = D / 2 + 0.002, z1 = D / 2 + 0.05;
    panel(front, "+z", zf, rectRing(-W / 2, W / 2, base, H, [0.05, 0.05, 0.085, 0.085], 8), [rectRing(x0, x1, y0, y1, 0.06, 6)], 0.105, body, { r: 0.05, holeR: 0.016, seg: 6 });
    // Its back edge beside the door is dark: seen from behind through the seam it was a bright dotted line.
    front.add(span(-W / 2 + 0.0005, -W / 2 + 0.07, base + 0.012, H - 0.06, zf - 0.003, zf + 0.008, kit.M(light ? "#5a5c5f" : HOLE, { rough: 1 }), 0));
    const mesh = folded([[x0 - 0.004, z0], [ridge, z1], [x1 + 0.004, z0]], y0 - 0.004, y1 + 0.004), sheetAt = rectRing(x0, x1, y0, y1, 0.02);
    front.add(meshFront(kit, mesh, bodyColor, c.fans.front ? flat(sheetAt).translate(0, 0, D / 2 - 0.002) : undefined, col.filter));
    if (c.fans.front) {
      // The steel the fans screw to, each in its round opening, right behind the mesh: the fans show through it as darker rounds
      // and the white inside of the case not at all. Grey toward the mesh and the case's own color toward the inside. Gone once the
      // PC comes apart (scene.ts), when there are no fans behind it.
      const cf = mm(c.fans.size), y = (i: number) => H - 0.32 - cf / 2 - i * (cf + 0.06), open = [...Array(c.fans.front).keys()].map(y).filter((m) => m - cf / 2 > y0).map((m) => circleRing(-0.04, m, cf * 0.49));
      const plate = flat(sheetAt, open);
      if (col.shine) for (const ring of open) {
        const at = new THREE.Box2().setFromPoints(ring).getCenter(new THREE.Vector2());
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(cf * 1.3, cf * 1.3), new THREE.MeshBasicMaterial({ map: ringShine(), color: col.shine, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        glow.position.set(at.x, at.y, D / 2 - 0.002);
        glow.renderOrder = 0.5;
        glow.userData.assembled = true;
        glow.raycast = () => {};
        front.add(glow);
      }
      for (const [side, z, m] of [[THREE.FrontSide, D / 2 - 0.004, kit.M("#1b1c1e", { rough: 1, envI: 0.3 })], [THREE.BackSide, D / 2 - 0.031, kit.M(bodyColor, { rough: 0.7, side: THREE.BackSide })]] as const) {
        m.side = side;
        const sheet = new THREE.Mesh(plate, m);
        sheet.position.z = z;
        sheet.userData.assembled = true;
        front.add(sheet);
      }
    }
    panel(front, "+z", z1 - 0.008, rectRing(ridge - 0.035, ridge + 0.035, y0 - 0.006, y1 + 0.006), [], 0.023, body, { r: 0.014, seg: 4 });
  }

  // ---------- the glass side ----------
  if (look === "o11-evo") {
    const pane = glassPanel(kit, H - 0.1 - base - 0.07, D - 0.06, col.glass, col.glassOpacity);
    pane.position.set(-W / 2 + 0.006, (base + 0.07 + H - 0.1) / 2, -0.03);
    glass.add(pane);
    panel(glass, "-x", -W / 2 + 0.05, rectRing(-D / 2, D / 2 - 0.051, base, base + 0.07, 0.01), [], 0.05, body, { r: 0.01 });
    panel(glass, "-x", -W / 2 + 0.05, rectRing(-D / 2, D / 2, H - 0.1, H - t - 0.001, 0.01), [], 0.05, body, { r: 0.01 });
  } else if (!plain) {
    // The North's glass covers the back 77% with solid steel in front; the H5's the whole side, a narrow black print round its
    // edge hiding the steel behind.
    const north = look === "north", z1 = north ? northGlassSplit(D) : D / 2 - 0.06, z0 = -D / 2 + 0.06;
    const pane = glassPanel(kit, H - 0.04 - base - 0.05, z1 - z0, north ? "#3a3d42" : col.glass, north ? 0.13 : col.glassOpacity, north ? 0.08 : 0.035, north ? bodyColor : undefined);
    pane.position.set(-W / 2 + 0.006, (base + 0.05 + H - 0.04) / 2, (z0 + z1) / 2);
    glass.add(pane);
    if (north) panel(glass, "-x", -W / 2 + 0.012, rectRing(z1, D / 2 - 0.041, base, H - t - 0.001, 0.008), [], 0.012, body, { r: 0.006, open: true });
    const end = north ? z1 : sideZ1;
    for (const [a, b, u, v] of [[-D / 2, end, base, base + 0.05], [-D / 2, end, H - 0.04, H - t - 0.001], [-D / 2, -D / 2 + 0.05, base + 0.05, H - 0.04]]) panel(glass, "-x", -W / 2 + t, rectRing(a, b, u, v, 0.006), [], t, body, { r: 0.006, seg: 2 });
  } else {
    // A steel door with a window in it, the glass set in behind on a dark gasket
    const y1 = capY - GAP, win = { z0: -D / 2 + 0.17, z1: sideZ1 - 0.14, y0: base + 0.17, y1: y1 - 0.09 }, T = 0.026, r = 0.1;
    const hole = (by: number) => rectRing(win.z0 + by, win.z1 - by, win.y0 + by, win.y1 - by, r - by, 8);
    panel(glass, "-x", -W / 2 + T, rectRing(-D / 2, sideZ1, base, y1, 0.015), [hole(0)], T, body, { r: 0.012, holeR: 0.009, seg: 4 });
    panel(glass, "-x", -W / 2 + T - 0.0005, hole(-0.004), [hole(0.02)], 0.006, kit.M(light ? "#35373a" : "#17181a", { rough: 0.6 }), { open: true });
    // Its ground edge, a fine bright line inside the gasket.
    panel(glass, "-x", -W / 2 + T + 0.006, hole(0.017), [hole(0.031)], 0.004, kit.M("#9db5ad", { gloss: 0.2 }), { open: true });
    const pane = solid(facing(press(hole(-0.03), [], 0.01, { r: 0.002, seg: 1 }), "-x", -W / 2 + T + 0.0105), kit.M(col.glass, { op: col.glassOpacity, glass: true }));
    glass.add(pane);
    // What shows in the seams round it is dark, whatever is lit behind: or they break up into dots as the PC turns.
    const seam = kit.M(light ? "#5a5c5f" : HOLE, { rough: 1 });
    glass.add(span(-W / 2 + 0.022, -W / 2 + 0.03, base, capY + 0.02, sideZ1 - 0.02, sideZ1 + GAP + 0.02, seam, 0), span(-W / 2 + 0.022, -W / 2 + 0.03, y1 - 0.02, y1 + GAP + 0.02, -D / 2 + 0.014, sideZ1, seam, 0));
    // Two thumb screws hold it at the back
    for (const y of [base + 0.3, y1 - 0.3]) screw(glass, "-z", -W / 2 + 0.05, y, -D / 2 + 0.006, 0.05, body, 0, 0.035);
  }

  const fan: FanLook = look === "h5-flow" ? { ...plainFan("#ebebe9", "#f2f2f0"), blades: 7 }
    : look === "north" ? plainFan("#17181a", "#1d1e20")
    : look === "o11-evo" ? { ...plainFan("#141517"), rgb: kit.accent }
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
  const shadeH = H - 0.01 - base - 0.005, shadeY = base + 0.005 + shadeH / 2;
  shade(0.004, shadeH, D - 0.012, -W / 2 + 0.024, shadeY, 0);
  if (look === "o11-evo") shade(W - 0.012, shadeH, 0.004, 0, shadeY, D / 2 - 0.02);
  for (const g of [shell, top, front, glass]) g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.shade) return;
    // Pieces of one finish join into one shape only when they're made alike (merge3d).
    if (o.geometry.index && !(o.material as THREE.Material).transparent) o.geometry = o.geometry.toNonIndexed();
    // What stands inside the outer panels is set back behind them (merge3d setBack).
    if (g === shell && o.material !== body) setBack(o.material as THREE.Material);
  });
  return { shell, top, front, glass, surf, yTop, zBack, floor, shroud, psu, fan, pass };
}

/** A pan-head screw with its cross, standing `tall` proud of a face: at (x, y) on one facing front or back, `from` along z; on one facing the glass, at (y, z) and `from` along x. */
function screw(into: THREE.Object3D, way: "+z" | "-z" | "-x", x: number, y: number, from: number, r: number, mat: THREE.Material, z = 0, tall = 0.012) {
  const head = press(circleRing(0, 0, r, 14), [], tall, { r: Math.min(r * 0.35, tall * 0.8), seg: 2, open: true });
  const g = facing(head, way, from);
  into.add(solid(way === "-x" ? g.translate(0, y, z) : g.translate(x, y, 0), mat));
}

/** A strip of the tray lanced out into a low bridge, for a cable tie to go round. */
function tieLoop(into: THREE.Object3D, x: number, y: number, z: number, mat: THREE.Material) {
  const line: [number, number][] = [[-0.05, 0], [-0.032, 0.02], [0.032, 0.02], [0.05, 0]];
  const ring = [...line, ...[...line].reverse().map(([a, b]) => [a, b - 0.008] as [number, number])].map(([a, b]) => new THREE.Vector2(a, b));
  // Drawn from the end (its rise over its length), then laid on the tray with its opening upright.
  const g = press(ring, [], 0.03, { r: 0.003, backR: 0.003, seg: 1 });
  g.applyMatrix4(new THREE.Matrix4().set(0, -1, 0, x, 0, 0, 1, y - 0.015, -1, 0, 0, z, 0, 0, 0, 1));
  into.add(solid(g, mat));
}


