// The cables of a built PC: sleeved wires held side by side by combs, from a grommet in the case to the plug they end in.
// In the tower's frame (case3d.ts). Each bundle follows one smooth line, and its wires run beside it at their own places,
// so they stay parallel round every bend as combed cables do.
import * as THREE from "three";
import type { BoardItem, BuildShape } from "@rig/core";
import type { CaseParts } from "./case3d";
import { gpuPlugAt, mm, type Kit } from "./parts3d";
import { press, rectRing, solid } from "./press3d";

/** One end of a cable: where its wires start, the way they leave, and the way they stand side by side. */
export interface CableEnd { at: THREE.Vector3; out: THREE.Vector3; wide: THREE.Vector3 }

export interface Bundle {
  from: CableEnd; to: CableEnd;
  /** Points to pass between the ends; without any the cable makes one free bend, as far out as `reach` at each end. */
  via?: THREE.Vector3[]; reach?: [number, number];
  /** Points that pull the cable toward them without it passing through them: one long soft bend, as a slack cable hangs. */
  pull?: THREE.Vector3[];
  /** How far it rolls over between its ends, radians. */
  roll?: number;
  /** How far its wires drift apart where no comb holds them, as a share of their spacing. */
  loose?: number;
  cols: number; rows: number; pitch: number; r: number;
  /** Where along it combs sit, 0 to 1. */
  combs?: number[];
  /** The plug at the `to` end: across, through and along the way out. */
  plug?: { w: number; h: number; d: number; latch?: boolean };
  steps?: number;
}

const SIDES = 7;
export const SLEEVE = "#2b2c2f";

/** A Bezier curve through the first and last point, pulled toward all those between. */
class Pulled extends THREE.Curve<THREE.Vector3> {
  constructor(private pts: THREE.Vector3[]) { super(); }
  getPoint(t: number, out = new THREE.Vector3()) {
    const p = this.pts.map((q) => q.clone());
    for (let n = p.length - 1; n > 0; n--) for (let i = 0; i < n; i++) p[i].lerp(p[i + 1], t);
    return out.copy(p[0]);
  }
}

/** The wires' places along a bundle: the line it follows, with how far each step leans its width and depth. */
function route(b: Bundle) {
  const [h0, h1] = b.reach ?? [0.15, 0.15], n = b.steps ?? 22;
  const p0 = b.from.at, p3 = b.to.at, p1 = p0.clone().addScaledVector(b.from.out, h0), p2 = p3.clone().addScaledVector(b.to.out, h1);
  const curve: THREE.Curve<THREE.Vector3> = b.pull ? new Pulled([p0, p1, ...b.pull, p2, p3]) : b.via ? new THREE.CatmullRomCurve3([p0, p1, ...b.via, p2, p3], false, "centripetal") : new THREE.CubicBezierCurve3(p0, p1, p2, p3);
  const wide = new THREE.Vector3();
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n, at = curve.getPointAt(u), along = i === 0 ? b.from.out.clone() : i === n ? b.to.out.clone().negate() : curve.getTangentAt(u);
    const k = THREE.MathUtils.smoothstep(u, 0.1, 0.9);
    wide.copy(b.from.wide).multiplyScalar(1 - k).addScaledVector(b.to.wide, k);
    wide.addScaledVector(along, -wide.dot(along)).normalize();
    if (b.roll) wide.applyAxisAngle(along, b.roll * Math.sin(Math.PI * u));
    return { at, along, wide: wide.clone(), deep: along.clone().cross(wide), u };
  });
}

/** Every bundle as one mesh of wires, and one of plugs and combs. */
export function makeCables(kit: Kit, bundles: Bundle[]) {
  const g = new THREE.Group();
  if (!bundles.length) return g;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], hard: THREE.BufferGeometry[] = [];
  const at = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Vector3();
  let seed = 1;
  const wobble = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  /** A moulded piece centred on the cable, w across its wires, h through them and d along it. */
  const block = (p: THREE.Vector3, wide: THREE.Vector3, deep: THREE.Vector3, along: THREE.Vector3, w: number, h: number, d: number, r: number) => {
    at.makeBasis(wide, deep, along.clone()).setPosition(p);
    // deep = along x wide, so width, depth and along turn the right way round
    if (at.determinant() < 0) at.makeBasis(wide.clone().negate(), deep, along.clone()).setPosition(p);
    hard.push(press(rectRing(-w / 2, w / 2, -h / 2, h / 2, r, 3), [], d, { r: Math.min(0.006, d / 3), backR: Math.min(0.006, d / 3), seg: 2 }).translate(0, 0, -d / 2).applyMatrix4(at));
  };
  for (const b of bundles) {
    const line = route(b), combs = b.combs ?? [];
    for (let c = 0; c < b.cols; c++) for (let row = 0; row < b.rows; row++) {
      const a = (c - (b.cols - 1) / 2) * b.pitch, e = (row - (b.rows - 1) / 2) * b.pitch, da = wobble() * b.pitch * 0.14, de = wobble() * b.pitch * 0.4;
      const first = pos.length / 3, loose = b.loose ?? 0, sway = loose ? [wobble(), wobble(), wobble(), wobble()].map((x) => x * b.pitch * loose * 1.5) : [0, 0, 0, 0];
      // No two sleeves take the light quite alike
      const shade = 1.15 + wobble() * 0.8;
      for (const [i, s] of line.entries()) {
        // Free of each other between two combs, held in place at them and at both ends
        const held = Math.min(1, ...[0, 1, ...combs].map((x) => Math.abs(s.u - x) * 6)), slack = held * held;
        const free = loose * slack, t2 = s.u * Math.PI * 2;
        q.copy(s.at).addScaledVector(s.wide, a * (1 + free) + da * slack + (sway[0] + sway[1] * Math.sin(t2)) * slack)
          .addScaledVector(s.deep, e * (1 + free) + de * slack + (sway[2] + sway[3] * Math.sin(t2)) * slack);
        for (let k = 0; k < SIDES; k++) {
          const t = (k / SIDES) * Math.PI * 2;
          v.copy(s.wide).multiplyScalar(Math.cos(t)).addScaledVector(s.deep, Math.sin(t));
          nor.push(v.x, v.y, v.z);
          pos.push(q.x + v.x * b.r, q.y + v.y * b.r, q.z + v.z * b.r);
          // Darker where it faces the wire beside it, or a row of round wires reads as one flat strap
          const x = Math.cos(t), y = Math.sin(t), beside = Math.max(x > 0 ? (c < b.cols - 1 ? x : 0) : c ? -x : 0, y > 0 ? (row < b.rows - 1 ? y : 0) : row ? -y : 0);
          const tone = shade * (1 - 0.75 * beside ** 2 * (1 - 0.5 * Math.min(1, free)));
          col.push(tone, tone, tone);
        }
        if (i) for (let k = 0; k < SIDES; k++) {
          const p = first + (i - 1) * SIDES + k, p1 = first + (i - 1) * SIDES + ((k + 1) % SIDES);
          idx.push(p, p1, p + SIDES, p1, p1 + SIDES, p + SIDES);
        }
      }
    }
    for (const u of combs) { const s = line[Math.round(u * (line.length - 1))]; block(s.at, s.wide, s.deep, s.along, b.cols * b.pitch + 0.02, b.rows * b.pitch + 0.02, 0.022, 0.016); }
    if (b.plug) {
      const { w, h, d } = b.plug, s = line[line.length - 1], out = b.to.out;
      // The plug reaches from its wires back into the socket
      block(s.at.clone().addScaledVector(out, -d / 2), s.wide, s.deep, out, w, h, d, 0.008);
      if (b.plug.latch) block(s.at.clone().addScaledVector(out, -d * 0.45).addScaledVector(s.deep, h / 2 + 0.006), s.wide, s.deep, out, Math.min(0.09, w * 0.4), 0.014, d * 0.8, 0.004);
    }
  }
  const wires = new THREE.BufferGeometry();
  wires.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  wires.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  wires.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  wires.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  wires.setIndex(idx);
  const sleeves = kit.M(SLEEVE, { rough: 0.75 });
  sleeves.vertexColors = true;
  g.add(solid(wires, sleeves));
  const plugs = kit.M("#1d1e20", { rough: 0.6 });
  for (const h of hard) g.add(solid(h, plugs));
  return g;
}

// ---------- which cables this PC has ----------
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), OUT = X.clone().negate();
/** How far apart a power plug's pins are, and a slimmer 12 V graphics plug's. */
const PIN = 0.042, PIN_12V = 0.034;
/** Sleeves a touch thicker than their spacing, as they press together: with a hair of daylight between two, each gap was a row of bright dots. */
const WIRE = PIN * 0.56, WIRE_12V = PIN_12V * 0.56;

/** What the scene knows that the build's records don't: where the card stands, and how tall each socket on the board is. */
export interface CableScene { card?: { y: number; z: number; up: number }; tall: (id: string) => number }

/** The cables from the case's grommets to the plugs this board and card really have. */
export function cableRuns(b: Pick<BuildShape, "board" | "gpu">, cs: CaseParts, sc: CableScene): Bundle[] {
  const out: Bundle[] = [], tray = cs.surf + 0.07, { side, over, foot } = cs.pass;
  const spot = (i: BoardItem) => ({ y: cs.yTop - mm(i.v + i.h / 2), z: cs.zBack + mm(i.u + i.w / 2), upright: i.h > i.w });
  const at = (id: string) => b.board.items.find((i) => i.id === id);
  const nearest = (y: number) => [...side].sort((p, q) => Math.abs(p.y - y) - Math.abs(q.y - y))[0];
  const card = b.gpu && sc.card ? { near: cs.surf - sc.card.up, far: cs.surf - sc.card.up - mm(b.gpu.height), top: sc.card.y, low: sc.card.y - mm(b.gpu.thick), end: sc.card.z + mm(b.gpu.length) } : undefined;
  // A header the card lies over: nothing of its plug could be seen, and the plug wouldn't fit under this card
  const under = (p: { y: number; z: number }, half: number) => !!card && p.y - half < card.top + 0.05 && p.y + half > card.low - 0.1 && p.z < card.end + 0.1;

  const main = at("atx24");
  if (main && side.length) {
    const p = spot(main), lowest = card && card.end > side[0].z - 0.3 ? card.top + 0.33 : -Infinity;
    // The nearest grommet whose cable comes out over the card, not behind it
    const g = [...side].sort((a, b) => Math.abs(a.y - p.y) - Math.abs(b.y - p.y)).find((a) => a.y + a.h / 2 - 0.27 >= lowest) ?? nearest(p.y), d = 0.13, x = cs.surf - sc.tall("atx24") - d + 0.004;
    // The card's own cable shares the grommet when there's no shroud for it to come from: this one keeps to the top then.
    const top = g.y + g.h / 2 - 0.27;
    const y = cs.pass.card || !card ? Math.min(top, Math.max(p.y, g.y - g.h / 2 + 0.27, lowest)) : top;
    out.push({
      from: { at: new THREE.Vector3(tray + 0.012, y, g.z), out: OUT, wide: Y }, to: { at: new THREE.Vector3(x, p.y, p.z), out: OUT, wide: p.upright ? Y : Z },
      reach: [0.46, 0.2], cols: 12, rows: 2, pitch: PIN, r: WIRE, combs: [0.62], plug: { w: 12 * PIN + 0.008, h: 2 * PIN + 0.006, d, latch: true },
    });
  }
  const cpu = at("eps");
  if (cpu) {
    const p = spot(cpu), d = 0.12, x = cs.surf - sc.tall("eps") - d + 0.004, upright = p.upright;
    // A socket far from the top edge is fed from the grommet beside the board
    if (cs.yTop - p.y < 0.5) out.push({
      from: { at: new THREE.Vector3(tray + 0.012, over.y, over.z), out: OUT, wide: Z }, to: { at: new THREE.Vector3(x, p.y, p.z), out: OUT, wide: upright ? Y : Z },
      reach: [0.36, 0.12], cols: 4, rows: 2, pitch: PIN, r: WIRE, plug: { w: 4 * PIN + 0.008, h: 2 * PIN + 0.006, d, latch: true },
    });
  }
  if (b.gpu && sc.card && card) {
    const d = 0.12, from = new THREE.Vector3(card.far + 0.02 - d, sc.card.y - 0.082, sc.card.z + gpuPlugAt(b.gpu));
    const end: CableEnd = { at: from, out: OUT, wide: Z }, look = { cols: 6, rows: 2, pitch: PIN_12V, r: WIRE_12V, plug: { w: 6 * PIN_12V + 0.008, h: 2 * PIN_12V + 0.014, d } };
    // Hanging in front of the card into the shroud, or in a case without one over the card's back to the grommet by the board
    if (cs.pass.card) {
      // It bows out as far as the glass leaves room for, and forward, off the heatpipes, and comes down almost taut to its grommet.
      const at = new THREE.Vector3(cs.pass.card.x, cs.shroud - 0.03, cs.pass.card.z - 0.06), high = from.y - at.y;
      const bow = Math.min(0.24, from.x + cs.surf + 0.11), to = (up: number, x: number, z: number) => new THREE.Vector3(from.x - bow * x, at.y + high * up, from.z + z);
      out.push({
        ...look, from: { at, out: Y, wide: Z }, to: end, reach: [high * 0.22, 0.1], pull: [to(0.42, 0.8, 0.54), to(0.9, 2.1, 0.58)],
        roll: 0.45, loose: 0.32, combs: [0.16, 0.86], steps: 44,
      });
    }
    else {
      const g = side.filter((s) => s.y + s.h / 2 > card.top + 0.3).sort((p, q) => p.y - q.y)[0];
      if (g) {
        // A right-angled plug turns it forward along the card's side, clear of a big air cooler hanging over the card
        const y = Math.max(g.y - g.h / 2 + 0.115, card.top + 0.13), x = card.far - 0.045, side = card.top - 0.13, start = from.z + 0.13, over = Math.max(cs.zBack + 2.24, start + 0.3);
        out.push({
          ...look, from: { at: new THREE.Vector3(tray + 0.012, y, g.z), out: OUT, wide: Y }, to: { at: new THREE.Vector3(x, side, start), out: Z, wide: Y },
          reach: [0.3, Math.max(0.06, (over - start) * 0.4)], combs: [0.3, 0.66], steps: 40, plug: { w: 6 * PIN_12V + 0.02, h: 0.1, d: 0.26 },
          via: [new THREE.Vector3((cs.surf + card.far) / 2, card.top + 0.19, (g.z + over) / 2 + 0.05), new THREE.Vector3(card.far - 0.02, card.top + 0.16, over)],
        });
      }
    }
  }
  // The front panel's leads, from the headers along the board's foot down through the slot under it
  if (foot) for (const i of b.board.items) {
    if (!["usb", "front-panel", "audio"].includes(i.kind) || !i.pins || b.board.h - (i.v + i.h) > 14 || i.w < i.h) continue;
    const p = spot(i);
    if (under(p, 0.03)) continue;
    const d = 0.1, panel = i.kind === "front-panel", w = mm(i.w);
    const drop = p.y - foot.y, x = cs.surf - 0.03 - d;
    out.push({
      from: { at: new THREE.Vector3(foot.x, foot.y - 0.04, THREE.MathUtils.clamp(p.z + 0.06, foot.z0 + 0.1, foot.z1 - 0.1)), out: Y, wide: Z },
      to: { at: new THREE.Vector3(x, p.y, p.z), out: OUT, wide: Z }, reach: [drop * 0.5, 0.1 + Math.min(0.08, drop * 0.1)], steps: 14,
      ...(panel ? { cols: Math.max(3, Math.round(w / 0.03)), rows: 1, pitch: 0.024, r: 0.0085 } : { cols: 1, rows: 1, pitch: 0.03, r: 0.019 }), plug: { w: w * 0.92, h: 0.055, d },
    });
  }
  // The front's USB 3 cable, from the nearest grommet, unless the card lies over its header
  const usb = b.board.items.find((i) => i.kind === "usb" && i.pins && i.h > i.w);
  if (usb && side.length) {
    const p = spot(usb), h = mm(usb.h) / 2, d = 0.11, g = nearest(p.y);
    if (!under(p, h)) out.push({
      from: { at: new THREE.Vector3(tray + 0.012, THREE.MathUtils.clamp(p.y, g.y - g.h / 2 + 0.08, g.y + g.h / 2 - 0.08), g.z), out: OUT, wide: Y },
      to: { at: new THREE.Vector3(cs.surf - sc.tall(usb.id) - d + 0.004, p.y, p.z), out: OUT, wide: Y }, reach: [0.36, 0.13], steps: 18,
      cols: 2, rows: 1, pitch: 0.058, r: 0.029, plug: { w: mm(usb.h) * 0.94, h: 0.07, d },
    });
  }
  return out;
}
