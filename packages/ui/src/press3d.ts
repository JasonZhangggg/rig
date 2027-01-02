// Sheet metal and moulded plastic: flat outlines pressed out to a thickness with truly round edges and smooth normals, so
// a panel's edge carries one soft line of light. three.js's ExtrudeGeometry shades every step of a round edge flat.
import * as THREE from "three";

export type Ring = THREE.Vector2[];

/** A polygon's outline with each corner rounded by r (one radius, or one a corner), anticlockwise or as given. */
export function roundPoly(pts: [number, number][], r: number | number[], seg = 6): Ring {
  const out: Ring = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = new THREE.Vector2(...pts[i]), a = new THREE.Vector2(...pts[(i + n - 1) % n]).sub(p), b = new THREE.Vector2(...pts[(i + 1) % n]).sub(p);
    const la = a.length(), lb = b.length(), rad = typeof r === "number" ? r : r[i];
    a.divideScalar(la); b.divideScalar(lb);
    const half = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) / 2, cut = Math.min(rad / Math.tan(half), la / 2, lb / 2);
    if (cut < 1e-5 || half > 1.55) { out.push(p); continue; }
    const R = cut * Math.tan(half), mid = a.clone().add(b).normalize().multiplyScalar(R / Math.sin(half)).add(p);
    const from = p.clone().addScaledVector(a, cut).sub(mid), to = p.clone().addScaledVector(b, cut).sub(mid);
    const sweep = Math.atan2(from.cross(to), from.dot(to));
    for (let k = 0; k <= seg; k++) out.push(from.clone().rotateAround(new THREE.Vector2(), (sweep * k) / seg).add(mid));
  }
  return out;
}

/** A rectangle from its sides, corners rounded by r (or [bottom left, bottom right, top right, top left]). */
export const rectRing = (x0: number, x1: number, y0: number, y1: number, r: number | number[] = 0, seg = 6) =>
  roundPoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], r, seg);

/** A circle's outline. */
export const circleRing = (x: number, y: number, r: number, seg = 40): Ring =>
  Array.from({ length: seg }, (_, i) => new THREE.Vector2(x + r * Math.cos((i / seg) * Math.PI * 2), y + r * Math.sin((i / seg) * Math.PI * 2)));

interface Wall { p: THREE.Vector2; q: THREE.Vector2; np: THREE.Vector2; nq: THREE.Vector2; mp: THREE.Vector2; mq: THREE.Vector2 }

/** Each side of an outline with the way out at both ends: shared where two sides meet in a smooth bend, split at a corner. */
function walls(ring: Ring): Wall[] {
  const n = ring.length, out = ring.map((p, i) => { const e = ring[(i + 1) % n].clone().sub(p).normalize(); return new THREE.Vector2(e.y, -e.x); });
  const at = ring.map((_, i) => {
    const a = out[(i + n - 1) % n], b = out[i], k = Math.max(0.2, 1 + a.dot(b));
    // Where a round corner runs into a straight side the way out is the straight side's own, or the whole side shades as a bulge.
    const la = ring[i].distanceTo(ring[(i + n - 1) % n]), lb = ring[i].distanceTo(ring[(i + 1) % n]);
    const bend = la > 3 * lb ? a.clone() : lb > 3 * la ? b.clone() : a.clone().add(b).normalize();
    return { miter: a.clone().add(b).divideScalar(k), bend: a.dot(b) > 0.8 ? bend : null };
  });
  return ring.map((p, i) => { const j = (i + 1) % n; return { p, q: ring[j], np: at[i].bend ?? out[i], nq: at[j].bend ?? out[i], mp: at[i].miter, mq: at[j].miter }; });
}

export interface PressOpts {
  /** Radius of the outline's front edge, of the holes' (the outline's when left out), and of the outline's back edge. */
  r?: number; holeR?: number; backR?: number;
  /** Steps in a round edge. */
  seg?: number;
  /** Leave the face at z = 0 off, where nothing sees it. */
  open?: boolean;
}

/**
 * An outline (in X and Y) pressed from z = 0 to `depth`, its front edges rolled over. Holes are cut through, and their
 * edges rolled too. UVs are the outline's own x and y, in scene units. A round corner must be at least as round as the edge
 * rolled along it (r), or the front face turns inside out there.
 */
export function press(outline: Ring, holes: Ring[], depth: number, o: PressOpts = {}): THREE.BufferGeometry {
  const seg = o.seg ?? 3, pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(x, y); };
  const ccw = (r: Ring) => (THREE.ShapeUtils.area(r) < 0 ? [...r].reverse() : r), cw = (r: Ring) => (THREE.ShapeUtils.area(r) > 0 ? [...r].reverse() : r);
  const rings = [ccw(outline), ...holes.map(cw)];
  const front: Ring[] = [], back: Ring[] = [];
  rings.forEach((ring, i) => {
    const rf = Math.min(i ? o.holeR ?? o.r ?? 0 : o.r ?? 0, depth), rb = Math.min(i ? 0 : o.backR ?? 0, depth - rf), w = walls(ring);
    // Rows up the edge: how far in, how high, and how much the way out leans to the front.
    const rows: [inset: number, z: number, lean: number][] = [];
    if (rb > 0) for (let k = 0; k <= seg; k++) { const a = (1 - k / seg) * Math.PI / 2; rows.push([rb * (1 - Math.cos(a)), rb * (1 - Math.sin(a)), -a]); }
    else rows.push([0, 0, 0]);
    if (rf > 0) for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI / 2; rows.push([rf * (1 - Math.cos(a)), depth - rf * (1 - Math.sin(a)), a]); }
    else rows.push([0, depth, 0]);
    for (const s of w) for (let k = 0; k + 1 < rows.length; k++) {
      const [ia, za, la] = rows[k], [ib, zb, lb] = rows[k + 1];
      if (Math.abs(za - zb) + Math.abs(ia - ib) < 1e-6) continue;
      const c = (end: "p" | "q", inset: number, z: number, lean: number) => {
        const m = end === "p" ? s.mp : s.mq, v = s[end], n = end === "p" ? s.np : s.nq;
        vert(v.x - m.x * inset, v.y - m.y * inset, z, n.x * Math.cos(lean), n.y * Math.cos(lean), Math.sin(lean));
      };
      c("p", ia, za, la); c("q", ia, za, la); c("q", ib, zb, lb);
      c("p", ia, za, la); c("q", ib, zb, lb); c("p", ib, zb, lb);
    }
    front.push(w.map((s) => new THREE.Vector2(s.p.x - s.mp.x * rf, s.p.y - s.mp.y * rf)));
    back.push(w.map((s) => new THREE.Vector2(s.p.x - s.mp.x * rb, s.p.y - s.mp.y * rb)));
  });
  const cap = (set: Ring[], z: number, up: 1 | -1) => {
    const all = set.flat();
    for (const t of THREE.ShapeUtils.triangulateShape(set[0], set.slice(1))) {
      const [a, b, c] = t.map((k) => all[k]), flip = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0;
      for (const p of (up > 0) !== flip ? [a, b, c] : [a, c, b]) vert(p.x, p.y, z, 0, 0, up);
    }
  };
  cap(front, depth, 1);
  if (!o.open) cap(back, 0, -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export type Way = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
// What an outline's own x and y run along once it faces that way: "-x" is drawn in the tower's z and y, "+y" in x and -z.
const TURN: Record<Way, [number[], number[], number[]]> = {
  "+x": [[0, 0, -1], [0, 1, 0], [1, 0, 0]], "-x": [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
  "+y": [[1, 0, 0], [0, 0, -1], [0, 1, 0]], "-y": [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  "+z": [[1, 0, 0], [0, 1, 0], [0, 0, 1]], "-z": [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
};
const turnM = new THREE.Matrix4();
/** Turns something made facing +z to face `way`, its z = 0 then at `at` along that axis. */
export function facing<T extends THREE.BufferGeometry>(g: T, way: Way, at = 0): T {
  const [x, y, z] = TURN[way], s = way[0] === "-" ? -at : at;
  turnM.set(x[0], y[0], z[0], z[0] * s, x[1], y[1], z[1], z[1] * s, x[2], y[2], z[2], z[2] * s, 0, 0, 0, 1);
  return g.applyMatrix4(turnM);
}

/** A mesh that casts and takes shadows. */
export function solid(g: THREE.BufferGeometry, m: THREE.Material) {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
