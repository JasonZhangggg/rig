// Works out how light bounces about in the 3D PC, once per build, so a part is lit by what really reaches it: the window
// of glass, the light strip under the top panel, and every white wall and dark part around it. Rays go out from a grid
// of points inside the case; what each one meets gives back the light that reaches it, and so on for a few bounces. The
// views read the grid as a texture (volume.ts), so none of this costs anything while the PC turns. Plain numbers in and
// out: it runs in a worker (worker.ts).

/** Triangles of the PC and what each is made of. */
export interface Soup {
  /** Nine numbers a triangle. */
  tri: Float32Array;
  /** Each triangle's material, an index into `mats`. */
  mat: Uint16Array;
  /** Four numbers a material: color (linear) and how much light goes through (0 solid). */
  mats: Float32Array;
}
export interface Sky {
  /** Light from straight up, from the sides and from the floor outside, linear. */
  top: number; side: number; floor: number;
  /** A broad soft light outside: where from (unit), how wide (cosine at its edge), how bright. */
  key: { dir: [number, number, number]; cos: number; glow: number };
}
export interface Grid { min: [number, number, number]; max: [number, number, number]; n: [number, number, number] }
export interface FloorSpec { x0: number; z0: number; w: number; d: number; nx: number; nz: number; y: number; /** The light on the floor is drawn, not the shadow. */ lit?: boolean }
/** A glowing sheet: its middle, its two half sides, and its light from both faces. Rays are sent to it, not left to find it by chance. */
export interface Lamp { at: [number, number, number]; u: [number, number, number]; v: [number, number, number]; glow: [number, number, number] }
export interface BakeJob { soup: Soup; sky: Sky; lamps: Lamp[]; grid: Grid; floor: FloorSpec; rays: number; bounces: number }
/** light: red, green, blue and how much of the room a point sees; lean: which way it comes from (times its brightness). */
export interface Baked { light: Float32Array; lean: Float32Array; floor: Float32Array }

const LEAF = 4, BINS = 12;

/** Boxes within boxes round the triangles, split where a ray is least likely to need both halves. */
export class Bvh {
  readonly box: Float32Array; readonly node: Uint32Array; readonly tri: Float32Array; readonly id: Uint32Array;
  constructor(src: Float32Array) {
    const n = src.length / 9, id = new Uint32Array(n), mid = new Float32Array(n * 3), lo = new Float32Array(n * 3), hi = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) {
      id[t] = t;
      for (let a = 0; a < 3; a++) {
        const p = src[t * 9 + a], q = src[t * 9 + 3 + a], r = src[t * 9 + 6 + a];
        lo[t * 3 + a] = Math.min(p, q, r); hi[t * 3 + a] = Math.max(p, q, r);
        mid[t * 3 + a] = (lo[t * 3 + a] + hi[t * 3 + a]) / 2;
      }
    }
    const box = new Float32Array(Math.max(1, n * 2) * 6), node = new Uint32Array(Math.max(1, n * 2) * 2);
    let used = 0;
    const cnt = new Uint32Array(BINS), bb = new Float32Array(BINS * 6), right = new Float32Array(BINS);
    const area = (b: Float32Array, o: number) => { const x = b[o + 3] - b[o], y = b[o + 4] - b[o + 1], z = b[o + 5] - b[o + 2]; return x < 0 ? 0 : x * y + y * z + z * x; };
    const grow = (b: Float32Array, o: number, l: Float32Array, h: Float32Array, k: number) => { for (let a = 0; a < 3; a++) { if (l[k + a] < b[o + a]) b[o + a] = l[k + a]; if (h[k + a] > b[o + 3 + a]) b[o + 3 + a] = h[k + a]; } };
    const clear = (b: Float32Array, o: number) => { b[o] = b[o + 1] = b[o + 2] = Infinity; b[o + 3] = b[o + 4] = b[o + 5] = -Infinity; };
    const acc = new Float32Array(6);
    const split = (s: number, e: number) => {
      const me = used++, o = me * 6;
      clear(box, o);
      const ml = [Infinity, Infinity, Infinity], mh = [-Infinity, -Infinity, -Infinity];
      for (let i = s; i < e; i++) { const t = id[i] * 3; grow(box, o, lo, hi, t); for (let a = 0; a < 3; a++) { const m = mid[t + a]; if (m < ml[a]) ml[a] = m; if (m > mh[a]) mh[a] = m; } }
      node[me * 2] = s; node[me * 2 + 1] = e - s;
      if (e - s <= LEAF) return;
      let best = Infinity, axis = -1, cut = 0;
      for (let a = 0; a < 3; a++) {
        const w = mh[a] - ml[a];
        if (w < 1e-9) continue;
        cnt.fill(0); for (let b = 0; b < BINS; b++) clear(bb, b * 6);
        const k = BINS / w * 0.99999;
        for (let i = s; i < e; i++) { const t = id[i] * 3, b = ((mid[t + a] - ml[a]) * k) | 0; cnt[b]++; grow(bb, b * 6, lo, hi, t); }
        clear(acc, 0);
        let c = 0;
        for (let b = BINS - 1; b > 0; b--) { c += cnt[b]; for (let j = 0; j < 3; j++) { acc[j] = Math.min(acc[j], bb[b * 6 + j]); acc[3 + j] = Math.max(acc[3 + j], bb[b * 6 + 3 + j]); } right[b] = c * area(acc, 0); }
        clear(acc, 0); c = 0;
        for (let b = 0; b < BINS - 1; b++) { c += cnt[b]; for (let j = 0; j < 3; j++) { acc[j] = Math.min(acc[j], bb[b * 6 + j]); acc[3 + j] = Math.max(acc[3 + j], bb[b * 6 + 3 + j]); } const cost = c * area(acc, 0) + right[b + 1]; if (c && c < e - s && cost < best) { best = cost; axis = a; cut = ml[a] + (b + 1) / k; } }
      }
      let i = s, j = e - 1;
      if (axis >= 0) while (i <= j) { if (mid[id[i] * 3 + axis] < cut) i++; else { const q = id[i]; id[i] = id[j]; id[j--] = q; } }
      if (i === s || i === e || axis < 0) i = (s + e) >> 1;
      split(s, i);
      node[me * 2] = used; node[me * 2 + 1] = 0;
      split(i, e);
    };
    if (n) split(0, n); else clear(box, 0);
    const tri = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const s = id[i] * 9, d = i * 9;
      // A corner and two sides: what the test below needs.
      for (let a = 0; a < 3; a++) { tri[d + a] = src[s + a]; tri[d + 3 + a] = src[s + 3 + a] - src[s + a]; tri[d + 6 + a] = src[s + 6 + a] - src[s + a]; }
    }
    this.box = box.slice(0, used * 6); this.node = node.slice(0, used * 2); this.tri = tri; this.id = id;
  }
  /** What the last trace met: its triangle as given, or -1; how far; and whether from behind. */
  hit = -1; t = 0; back = false;
  private stack = new Uint32Array(96);
  trace(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number) {
    const { box, node, tri, stack } = this, ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let best = far, hit = -1, back = false, top = 0;
    if (!node.length) { this.hit = -1; return; }
    stack[top++] = 0;
    while (top) {
      const n = stack[--top], b = n * 6;
      let t0 = 0, t1 = best, a = (box[b] - ox) * ix, c = (box[b + 3] - ox) * ix;
      if (a > c) { const s = a; a = c; c = s; } if (a > t0) t0 = a; if (c < t1) t1 = c;
      a = (box[b + 1] - oy) * iy; c = (box[b + 4] - oy) * iy;
      if (a > c) { const s = a; a = c; c = s; } if (a > t0) t0 = a; if (c < t1) t1 = c;
      a = (box[b + 2] - oz) * iz; c = (box[b + 5] - oz) * iz;
      if (a > c) { const s = a; a = c; c = s; } if (a > t0) t0 = a; if (c < t1) t1 = c;
      if (t0 > t1) continue;
      const count = node[n * 2 + 1];
      if (!count) { stack[top++] = node[n * 2]; stack[top++] = n + 1; continue; }
      for (let i = node[n * 2], e = i + count; i < e; i++) {
        const k = i * 9, e1x = tri[k + 3], e1y = tri[k + 4], e1z = tri[k + 5], e2x = tri[k + 6], e2y = tri[k + 7], e2z = tri[k + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-14 && det < 1e-14) continue;
        const inv = 1 / det, sx = ox - tri[k], sy = oy - tri[k + 1], sz = oz - tri[k + 2], u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t <= 1e-5 || t >= best) continue;
        best = t; hit = i; back = det < 0;
      }
    }
    this.hit = hit; this.t = best; this.back = back;
  }
}

/** n directions spread evenly over a ball. */
function directions(n: number) {
  const d = new Float32Array(n * 3), g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y); d[i * 3] = Math.cos(i * g) * r; d[i * 3 + 1] = y; d[i * 3 + 2] = Math.sin(i * g) * r; }
  return d;
}
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function skyAt(s: Sky, x: number, y: number, z: number) {
  let v = y > 0 ? s.side + (s.top - s.side) * y : s.side + (s.floor - s.side) * Math.min(1, -y * 2.5);
  const c = x * s.key.dir[0] + y * s.key.dir[1] + z * s.key.dir[2];
  if (c > s.key.cos) { const k = (c - s.key.cos) / (1 - s.key.cos); v += s.key.glow * Math.min(1, k * 3); }
  return v;
}

/** What a diffuse face turned to n gets from a point's light: even light plus the way it leans (a fit that never goes dark side negative). */
function facing(mean: number, lx: number, ly: number, lz: number, nx: number, ny: number, nz: number) {
  const len = Math.hypot(lx, ly, lz), r = Math.min(0.95, len / Math.max(mean, 1e-6));
  if (len < 1e-7) return 1;
  const q = 0.5 * (1 + (lx * nx + ly * ny + lz * nz) / len), p = 1 + 2 * r, a = (1 - r) / (1 + r);
  return a + (1 - a) * (p + 1) * Math.pow(q, p);
}

export function bake(job: BakeJob): Baked {
  const { soup, sky, grid, rays, floor } = job, bvh = new Bvh(soup.tri);
  const [nx, ny, nz] = grid.n, count = nx * ny * nz, step = [0, 1, 2].map((a) => (grid.max[a] - grid.min[a]) / (grid.n[a] - 1));
  const at = (i: number, a: 0 | 1 | 2) => grid.min[a] + step[a] * (a === 0 ? i % nx : a === 1 ? Math.floor(i / nx) % ny : Math.floor(i / (nx * ny)));
  const dirs = directions(rays), rnd = rng(5);
  const { mats, mat } = soup;
  /** Follows a ray through what lets light by; the share of light left comes back. */
  const go = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far = 1e3) => {
    let left = 1;
    for (let k = 0; k < 4; k++) {
      bvh.trace(ox, oy, oz, dx, dy, dz, far);
      if (bvh.hit < 0) return left;
      const pass = mats[mat[bvh.id[bvh.hit]] * 4 + 3];
      // Mesh lets each ray by or stops it, in the share of its holes.
      if (pass <= 0 || rnd() > pass) return left;
      const t = bvh.t + 1e-4; ox += dx * t; oy += dy * t; oz += dz * t;
    }
    bvh.hit = -1;
    return left;
  };
  // What every ray from every point meets: the material, and where, for the bounces.
  const met = new Int32Array(count * rays), hx = new Float32Array(count * rays * 3), hn = new Int8Array(count * rays * 3), dead = new Uint8Array(count), seen = new Float32Array(count);
  const turned = new Float32Array(count * 9);
  for (let i = 0; i < count; i++) {
    const ox = at(i, 0), oy = at(i, 1), oz = at(i, 2);
    // The same spread turned a different way at each point, so what one point misses its neighbour finds.
    const a = rnd() * 6.2832, b = Math.acos(2 * rnd() - 1), c = rnd() * 6.2832, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
    turned.set([ca * cb * cc - sa * sc, -ca * cb * sc - sa * cc, ca * sb, sa * cb * cc + ca * sc, -sa * cb * sc + ca * cc, sa * sb, -sb * cc, sb * sc, cb], i * 9);
    let behind = 0, out = 0;
    for (let r = 0; r < rays; r++) {
      const [dx, dy, dz] = turn(i, r), k = i * rays + r;
      go(ox, oy, oz, dx, dy, dz);
      if (bvh.hit < 0) { met[k] = -1; out++; continue; }
      const h = bvh.hit, t = bvh.t;
      if (bvh.back && mats[mat[bvh.id[h]] * 4 + 3] <= 0) behind++;
      met[k] = bvh.id[h];
      const q = h * 9, T = bvh.tri;
      let gx = T[q + 4] * T[q + 8] - T[q + 5] * T[q + 7], gy = T[q + 5] * T[q + 6] - T[q + 3] * T[q + 8], gz = T[q + 3] * T[q + 7] - T[q + 4] * T[q + 6];
      const s = (gx * dx + gy * dy + gz * dz > 0 ? -1 : 1) / (Math.hypot(gx, gy, gz) || 1);
      gx *= s; gy *= s; gz *= s;
      hx[k * 3] = ox + dx * t + gx * 0.02; hx[k * 3 + 1] = oy + dy * t + gy * 0.02; hx[k * 3 + 2] = oz + dz * t + gz * 0.02;
      hn[k * 3] = gx * 127; hn[k * 3 + 1] = gy * 127; hn[k * 3 + 2] = gz * 127;
    }
    // A point that mostly sees the backs of faces is inside something solid.
    dead[i] = behind > rays * 0.2 ? 1 : 0;
    seen[i] = out / rays;
  }
  function turn(i: number, r: number): [number, number, number] {
    const m = i * 9, x = dirs[r * 3], y = dirs[r * 3 + 1], z = dirs[r * 3 + 2];
    return [turned[m] * x + turned[m + 1] * y + turned[m + 2] * z, turned[m + 3] * x + turned[m + 4] * y + turned[m + 5] * z, turned[m + 6] * x + turned[m + 7] * y + turned[m + 8] * z];
  }

  // What comes straight from the lamps: the same for every bounce.
  const own = new Float32Array(count * 6), PER = 4;
  for (const l of job.lamps) {
    const [ux, uy, uz] = l.u, [vx, vy, vz] = l.v, nxl = uy * vz - uz * vy, nyl = uz * vx - ux * vz, nzl = ux * vy - uy * vx, area = 4 * Math.hypot(nxl, nyl, nzl);
    for (let i = 0; i < count; i++) {
      if (dead[i]) continue;
      const ox = at(i, 0), oy = at(i, 1), oz = at(i, 2);
      for (let k = 0; k < PER; k++) {
        const a = ((k & 1) + rnd()) - 1, b = ((k >> 1) + rnd()) - 1;
        let dx = l.at[0] + ux * a + vx * b - ox, dy = l.at[1] + uy * a + vy * b - oy, dz = l.at[2] + uz * a + vz * b - oz;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        dx /= d; dy /= d; dz /= d;
        const facingIt = Math.abs(dx * nxl + dy * nyl + dz * nzl) * 4 / area;
        go(ox, oy, oz, dx, dy, dz, d - 0.03);
        if (bvh.hit >= 0) continue;
        // Close up it can fill no more than half the view.
        const w = Math.min(0.5, (area * facingIt) / (d * d + area * 0.1 + 0.12) / 12.566) / PER, m = (l.glow[0] + l.glow[1] + l.glow[2]) / 3 * w;
        own[i * 6] += l.glow[0] * w; own[i * 6 + 1] += l.glow[1] * w; own[i * 6 + 2] += l.glow[2] * w;
        own[i * 6 + 3] += dx * m; own[i * 6 + 4] += dy * m; own[i * 6 + 5] += dz * m;
      }
    }
  }

  // A few rays to each lamp leave grain behind, which shows as blotches on a white wall: each point is evened out with its
  // neighbours along each way, those in the open.
  for (const [axis, by] of [[0, 1], [1, nx], [2, nx * ny]] as const) {
    const was = own.slice();
    for (let i = 0; i < count; i++) {
      if (dead[i]) continue;
      const k = axis === 0 ? i % nx : axis === 1 ? Math.floor(i / nx) % ny : Math.floor(i / (nx * ny));
      let w = 2;
      for (let c = 0; c < 6; c++) own[i * 6 + c] = was[i * 6 + c] * 2;
      for (const j of [k > 0 ? i - by : -1, k < grid.n[axis] - 1 ? i + by : -1]) if (j >= 0 && !dead[j]) { w++; for (let c = 0; c < 6; c++) own[i * 6 + c] += was[j * 6 + c]; }
      for (let c = 0; c < 6; c++) own[i * 6 + c] /= w;
    }
  }

  let light = new Float32Array(count * 4), lean = new Float32Array(count * 4);
  const s = new Float32Array(7);
  /** The light at a place, read from the grid as the views read it. */
  const read = (x: number, y: number, z: number) => {
    const f = [(x - grid.min[0]) / step[0], (y - grid.min[1]) / step[1], (z - grid.min[2]) / step[2]];
    s.fill(0);
    const c = f.map((v, a) => Math.max(0, Math.min(grid.n[a] - 1.001, v))), b = c.map(Math.floor), w = c.map((v, a) => v - b[a]);
    for (let j = 0; j < 8; j++) {
      const wx = j & 1 ? w[0] : 1 - w[0], wy = j & 2 ? w[1] : 1 - w[1], wz = j & 4 ? w[2] : 1 - w[2], k = wx * wy * wz;
      if (k <= 0) continue;
      const i = ((b[0] + (j & 1)) + nx * ((b[1] + ((j >> 1) & 1)) + ny * (b[2] + (j >> 2)))) * 4;
      s[0] += light[i] * k; s[1] += light[i + 1] * k; s[2] += light[i + 2] * k; s[3] += lean[i] * k; s[4] += lean[i + 1] * k; s[5] += lean[i + 2] * k;
    }
  };
  for (let round = 0; round <= job.bounces; round++) {
    const nl = new Float32Array(count * 4), nd = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      if (dead[i]) continue;
      let R = 0, G = 0, B = 0, X = 0, Y = 0, Z = 0;
      for (let r = 0; r < rays; r++) {
        const k = i * rays + r, [dx, dy, dz] = turn(i, r);
        let cr: number, cg: number, cb: number;
        if (met[k] < 0) cr = cg = cb = skyAt(sky, dx, dy, dz);
        else {
          const m = mat[met[k]] * 4;
          cr = cg = cb = 0;
          if (round) {
            read(hx[k * 3], hx[k * 3 + 1], hx[k * 3 + 2]);
            const f = facing((s[0] + s[1] + s[2]) / 3, s[3], s[4], s[5], hn[k * 3] / 127, hn[k * 3 + 1] / 127, hn[k * 3 + 2] / 127);
            cr += mats[m] * s[0] * f; cg += mats[m + 1] * s[1] * f; cb += mats[m + 2] * s[2] * f;
          }
        }
        const l = (cr + cg + cb) / 3;
        R += cr; G += cg; B += cb; X += dx * l; Y += dy * l; Z += dz * l;
      }
      const o = i * 6;
      nl[i * 4] = R / rays + own[o]; nl[i * 4 + 1] = G / rays + own[o + 1]; nl[i * 4 + 2] = B / rays + own[o + 2]; nl[i * 4 + 3] = seen[i];
      nd[i * 4] = X / rays + own[o + 3]; nd[i * 4 + 1] = Y / rays + own[o + 4]; nd[i * 4 + 2] = Z / rays + own[o + 5];
    }
    fillDead(nl, nd, dead, nx, ny, nz);
    light = nl; lean = nd;
  }
  light = smooth(light, dead, nx, ny, nz); lean = smooth(lean, dead, nx, ny, nz);

  // The floor under the PC: how much of the light from above, and of the soft key, each spot still gets.
  // The key counts for less here than on the PC, or the shadow is all on one side of it.
  const soft: Sky = { ...sky, key: { ...sky.key, glow: sky.key.glow * 0.35 } };
  const fl = new Float32Array(floor.nx * floor.nz), FR = Math.max(24, rays >> 1);
  for (let j = 0; j < floor.nz; j++) for (let i = 0; i < floor.nx; i++) {
    const x = floor.x0 + ((i + 0.5) / floor.nx) * floor.w, z = floor.z0 + ((j + 0.5) / floor.nz) * floor.d;
    let got = 0, all = 0;
    const turnBy = rnd() * 6.2832, off = rnd();
    for (let r = 0; r < FR; r++) {
      const u = (r + off) / FR, rad = Math.sqrt(u), th = r * 2.39996 + turnBy, dx = Math.cos(th) * rad, dz = Math.sin(th) * rad, dy = Math.sqrt(Math.max(0.0004, 1 - u));
      const w = skyAt(soft, dx, dy, dz);
      all += w;
      go(x, floor.y + 0.002, z, dx, dy, dz);
      if (bvh.hit < 0) got += w;
    }
    fl[j * floor.nx + i] = got / all;
  }
  return { light, lean, floor: blur2(blur2(fl, floor.nx, floor.nz), floor.nx, floor.nz) };
}

/** Points inside something solid take the light of the nearest open points, so none of it goes dark at a face. */
function fillDead(l: Float32Array, d: Float32Array, dead: Uint8Array, nx: number, ny: number, nz: number) {
  let todo = [...dead.keys()].filter((i) => dead[i]);
  const open = dead.map((v) => 1 - v);
  for (let pass = 0; pass < 12 && todo.length; pass++) {
    const next: number[] = [], found: number[] = [];
    for (const i of todo) {
      const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
      let n = 0;
      const a = [0, 0, 0, 0], b = [0, 0, 0];
      for (const [ox, oy, oz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const X = x + ox, Y = y + oy, Z = z + oz;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const j = X + nx * (Y + ny * Z);
        if (!open[j]) continue;
        n++; for (let c = 0; c < 4; c++) a[c] += l[j * 4 + c]; for (let c = 0; c < 3; c++) b[c] += d[j * 4 + c];
      }
      if (!n) { next.push(i); continue; }
      for (let c = 0; c < 4; c++) l[i * 4 + c] = a[c] / n;
      for (let c = 0; c < 3; c++) d[i * 4 + c] = b[c] / n;
      found.push(i);
    }
    for (const i of found) open[i] = 1;
    todo = next;
  }
}
/** Evens out what the rays' chance left, a little, without carrying light through what's solid. */
function smooth(v: Float32Array<ArrayBuffer>, dead: Uint8Array, nx: number, ny: number, nz: number) {
  const out = new Float32Array(v.length);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    let w = 2;
    for (let c = 0; c < 4; c++) out[i * 4 + c] = v[i * 4 + c] * 2;
    if (!dead[i]) for (const [X, Y, Z] of [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]]) {
      if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
      const j = X + nx * (Y + ny * Z);
      if (dead[j]) continue;
      w += 0.5; for (let c = 0; c < 4; c++) out[i * 4 + c] += v[j * 4 + c] * 0.5;
    }
    for (let c = 0; c < 4; c++) out[i * 4 + c] /= w;
  }
  return out;
}
function blur2(v: Float32Array<ArrayBuffer>, nx: number, nz: number) {
  const out = new Float32Array(v.length);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let s = 0, w = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = i + a, Y = j + b; if (X < 0 || Y < 0 || X >= nx || Y >= nz) continue; const k = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += v[Y * nx + X] * k; w += k; }
    out[j * nx + i] = s / w;
  }
  return out;
}
