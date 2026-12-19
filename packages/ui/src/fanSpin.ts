// The start screen's moving mark. One brushstroke as thick as the R draws a round fan, which turns at one steady speed
// for as long as Rig is loading. Once Rig is ready, the fan carries on to the top of its next turn, eases out of the
// spin and rolls into the R in the same movement, so it never stops between the two. Everything here is a pure function
// of time, in the R's own units (RIG_MARK's viewBox), so the screen only has to draw the outline it gives.

export type Pt = [number, number];

/** Rig's mark, the same path as RIG_MARK in App.tsx and --brand-mark in styles/tokens.css. */
const R_PATH = "M195 760V495A317 287 0 0 1 830 490C830 575 800 640 745 680Q735 688 737 702C740 735 752 765 768 788Q778 803 766 812Q758 818 748 817C690 812 640 790 612 748Q606 742 596 742H556C487 742 440 692 440 627C440 562 487 513 556 513H592C672 513 725 470 725 395C725 315 660 272 578 272C450 272 372 360 370 500V700C370 765 320 818 262 818H252Q195 818 195 760Z";
export const BOX = { x: 195, y: 205, w: 635, h: 613 };
const CX = BOX.x + BOX.w / 2, CY = BOX.y + BOX.h / 2;

// ----- Timing -----

/** One turn of the fan while Rig loads, in seconds. */
export const TURN = 1.1;
const W = (2 * Math.PI) / TURN;
/** How long the brush takes to draw the ring. */
export const DRAW = 0.95;
/** The ring is drawn and at full weight from then on, so a quick load still sees it finished. */
const READY = DRAW + 0.25;
/** The spin eases out over two thirds of a turn, its speed falling as (1 - x²), which takes this long. */
const STOP = (2 * Math.PI * 2) / 3, STOP_T = (1.5 * STOP) / W;
/** The change into the R starts this long into the ease-out and takes MORPH_DUR, rolling along the stroke over MORPH_WAVE. */
const MORPH_AT = 0.4, MORPH_DUR = 0.9, MORPH_WAVE = 0.4;
/** From the ease-out starting to the R at rest. */
export const FINISH = MORPH_AT + MORPH_DUR + MORPH_WAVE;

// ----- Easing and paths -----

/** CSS cubic-bezier, solved for x by Newton's method then bisection. */
function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t, sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) { const e = sx(t) - x; if (Math.abs(e) < 1e-6) return sy(t); const d = dx(t); if (Math.abs(d) < 1e-6) break; t -= e / d; }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) { const v = sx(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return sy(t);
  };
}
const easeOut = bezier(0.23, 1, 0.32, 1);
const easeInOut = bezier(0.77, 0, 0.175, 1);
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number) => x * x * (3 - 2 * x);
/** A settle with a little follow-through: it passes its mark by a few percent and comes back, like a sprung brush. */
const sprung = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-6.5 * x) * Math.cos(8.5 * x) * (1 - x) - x * Math.exp(-6.5) * Math.cos(8.5));

/** An SVG path's first contour as points about `step` apart. Takes the commands Rig's mark and strokes use. */
function flatten(d: string, step = 2): Pt[] {
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const pts: Pt[] = [];
  let x = 0, y = 0, sx = 0, sy = 0, i = 0, cmd = "";
  const num = () => parseFloat(toks[i++]);
  const curve = (f: (t: number) => Pt, len: number) => { const n = Math.max(4, Math.ceil(len / step)); for (let k = 1; k <= n; k++) pts.push(f(k / n)); };
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const C = cmd;
    if (C === "M") { if (pts.length) break; x = num(); y = num(); sx = x; sy = y; pts.push([x, y]); cmd = "L"; }
    else if (C === "L") { const nx = num(), ny = num(), x0 = x, y0 = y; curve((t) => [lerp(x0, nx, t), lerp(y0, ny, t)], Math.hypot(nx - x0, ny - y0)); x = nx; y = ny; }
    else if (C === "H") { const nx = num(), x0 = x, y0 = y; curve((t) => [lerp(x0, nx, t), y0], Math.abs(nx - x0)); x = nx; }
    else if (C === "V") { const ny = num(), x0 = x, y0 = y; curve((t) => [x0, lerp(y0, ny, t)], Math.abs(ny - y0)); y = ny; }
    else if (C === "C") {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), nx = num(), ny = num(), x0 = x, y0 = y;
      const len = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(nx - x2, ny - y2);
      curve((t) => { const u = 1 - t; return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * nx, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ny]; }, len);
      x = nx; y = ny;
    } else if (C === "Q") {
      const x1 = num(), y1 = num(), nx = num(), ny = num(), x0 = x, y0 = y;
      curve((t) => { const u = 1 - t; return [u * u * x0 + 2 * u * t * x1 + t * t * nx, u * u * y0 + 2 * u * t * y1 + t * t * ny]; }, Math.hypot(x1 - x0, y1 - y0) + Math.hypot(nx - x1, ny - y1));
      x = nx; y = ny;
    } else if (C === "A") {
      let rx = Math.abs(num()), ry = Math.abs(num());
      const phi = (num() * Math.PI) / 180, large = num(), sweep = num(), nx = num(), ny = num();
      // Endpoint to centre parameters (SVG implementation notes, F.6.5).
      const cs = Math.cos(phi), sn = Math.sin(phi), dx2 = (x - nx) / 2, dy2 = (y - ny) / 2;
      const x1p = cs * dx2 + sn * dy2, y1p = -sn * dx2 + cs * dy2;
      const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
      if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
      const sg = large !== sweep ? 1 : -1;
      const co = sg * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p) / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
      const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
      const ccx = cs * cxp - sn * cyp + (x + nx) / 2, ccy = sn * cxp + cs * cyp + (y + ny) / 2;
      const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
      let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
      if (!sweep && dth > 0) dth -= 2 * Math.PI;
      else if (sweep && dth < 0) dth += 2 * Math.PI;
      curve((t) => { const a = th1 + dth * t; return [ccx + rx * Math.cos(a) * cs - ry * Math.sin(a) * sn, ccy + rx * Math.cos(a) * sn + ry * Math.sin(a) * cs]; }, Math.abs(dth) * Math.max(rx, ry));
      x = nx; y = ny;
    } else if (C === "Z") {
      if (Math.hypot(x - sx, y - sy) > 0.01) { const x0 = x, y0 = y; curve((t) => [lerp(x0, sx, t), lerp(y0, sy, t)], Math.hypot(x0 - sx, y0 - sy)); }
      // Drop the closing point that repeats the first.
      if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01) pts.pop();
      break;
    } else throw new Error(`Unsupported path command ${cmd}`);
  }
  return pts;
}

/** n points spread evenly by length along a line, or round a closed outline. */
function resample(pts: Pt[], n: number, closed = true): Pt[] {
  const L = [0];
  for (let i = 1; i < pts.length + (closed ? 1 : 0); i++) { const a = pts[i - 1], b = pts[i % pts.length]; L.push(L[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = L[L.length - 1], out: Pt[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = closed ? (total * k) / n : (total * k) / (n - 1);
    while (j < L.length - 2 && L[j + 1] < s) j++;
    const a = pts[j], b = pts[(j + 1) % pts.length], t = L[j + 1] > L[j] ? (s - L[j]) / (L[j + 1] - L[j]) : 0;
    out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  }
  return out;
}

const turn = (pts: Pt[], rot: number, ox: number, oy: number, s = 1): Pt[] => {
  const c = Math.cos(rot), n = Math.sin(rot);
  return pts.map(([x, y]) => { const dx = (x - ox) * s, dy = (y - oy) * s; return [ox + dx * c - dy * n, oy + dx * n + dy * c]; });
};

// ----- The brushstroke -----

/** The brush's width, in the R's units: as wide as the R's own stroke. */
const BRUSH = 150;
const N = 600;
/** The R's outline, the shape everything ends as. */
export const LOGO = resample(flatten(R_PATH, 1.5), N);

interface Frame { p: Pt; t: Pt; n: Pt }
const frame = (P: Pt[]): Frame[] => P.map((p, i) => {
  const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const t: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return { p, t, n: [t[1], -t[0]] }; // n: the left side as the line travels, on a screen where y runs down
});
const capPts = (c: Pt, from: Pt, ahead: Pt, h: number, k = 18): Pt[] => Array.from({ length: k + 1 }, (_, j) => {
  const th = (Math.PI * j) / k;
  return [c[0] + h * (Math.cos(th) * from[0] + Math.sin(th) * ahead[0]), c[1] + h * (Math.cos(th) * from[1] + Math.sin(th) * ahead[1])];
});
/** The outline of a brushstroke along P with a width at each point: round start, left side, round end, right side back. */
function brushOutline(P: Pt[], Wd: number[]): Pt[] {
  if (P.length < 2) return [];
  const F = frame(P), f0 = F[0], e = F.length - 1, fe = F[e];
  const L = F.map((f, i): Pt => [f.p[0] + (f.n[0] * Wd[i]) / 2, f.p[1] + (f.n[1] * Wd[i]) / 2]);
  const Rt = F.map((f, i): Pt => [f.p[0] - (f.n[0] * Wd[i]) / 2, f.p[1] - (f.n[1] * Wd[i]) / 2]);
  const start = capPts(f0.p, [-f0.n[0], -f0.n[1]], [-f0.t[0], -f0.t[1]], Wd[0] / 2);
  const end = capPts(fe.p, fe.n, fe.t, Wd[e] / 2);
  return start.concat(L.slice(1, -1), end, Rt.slice(1, -1).reverse());
}
/** How much the line bends at each point, 0 on a straight to 1 on a bend as tight as a 70-unit radius, smoothed so the brush's weight changes gradually. */
function bend(P: Pt[]): number[] {
  const n = P.length, span = 10;
  let out = P.map((_, i) => {
    const a = P[Math.max(0, i - span)], b = P[i], c = P[Math.min(n - 1, i + span)];
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
    return clamp((d / len) * 70);
  });
  for (let pass = 0; pass < 3; pass++) out = out.map((_, i) => { let s = 0, c = 0; for (let j = -15; j <= 15; j++) { const q = out[i + j]; if (q != null) { s += q; c++; } } return s / c; });
  return out;
}
/** A brush's weight along its stroke: it lands light and swells, carries more ink round bends, and eases off towards the end. */
function weights(P: Pt[]): number[] {
  const n = P.length - 1, b = bend(P);
  return P.map((_, i) => {
    const s = i / n;
    return BRUSH * (0.68 + 0.32 * smooth(clamp(s / 0.13))) * (0.8 + 0.2 * smooth(clamp((1 - s) / 0.16))) * (0.9 + 0.22 * b[i]);
  });
}

// The R as a brushstroke: up the stem, over the arch, down the right side and round into the bowl. The fan's outline is
// cut at these landmarks on the R, by where each sits along that line, so each piece of the fan becomes that piece of the R.
const R_SPINE = resample(flatten("M282 790C280 700 278 580 284 500C290 330 420 238 580 238C722 238 778 322 778 420C778 548 712 628 600 628C548 628 505 630 470 634", 1.2), 420, false);
const R_ANCHORS: Pt[] = [[195, 760], [195, 495], [512, 205], [830, 490], [766, 812], [612, 748], [440, 627], [592, 513], [725, 395], [578, 272], [370, 500], [370, 700], [262, 818]];
const nearest = (P: Pt[], q: Pt) => { let k = 0, d = Infinity; P.forEach((p, i) => { const e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (e < d) { d = e; k = i; } }); return k; };
const R_S = R_ANCHORS.map((q) => nearest(R_SPINE, q) / (R_SPINE.length - 1));
R_S[0] = Math.min(R_S[0], 0.02); R_S[6] = 1; R_S[12] = 0;
const R_PIECES = (() => {
  const idx = R_ANCHORS.map((q) => nearest(LOGO, q));
  return idx.map((a, i) => { const b = idx[(i + 1) % idx.length], out: Pt[] = []; for (let k = a; ; k = (k + 1) % LOGO.length) { out.push(LOGO[k]); if (k === b) break; } return out; });
})();
const plen = (p: Pt[]) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };
const R_TOTAL = R_PIECES.reduce((a, p) => a + plen(p), 0);

interface Morph { from: Pt[]; to: Pt[]; place: number[] }
/** A brushstroke's outline cut at the R's landmarks, each piece with the R piece's point count, and each point's place along the stroke. */
function brushToR(P: Pt[], Wd: number[]): Morph {
  const F = frame(P), n = P.length - 1;
  const at = (s: number, side: number): Pt => { const i = Math.round(clamp(s) * n), f = F[i], h = Wd[i] / 2; return [f.p[0] + side * f.n[0] * h, f.p[1] + side * f.n[1] * h]; };
  const run = (s0: number, s1: number, side: number): Pt[] => {
    const a = Math.round(s0 * n), b = Math.round(s1 * n), out: Pt[] = [], st = a <= b ? 1 : -1;
    for (let i = a; st > 0 ? i <= b : i >= b; i += st) out.push(at(i / n, side));
    return out.length > 1 ? out : [out[0], out[0]];
  };
  const f0 = F[0], fe = F[n];
  const start = capPts(f0.p, [-f0.n[0], -f0.n[1]], [-f0.t[0], -f0.t[1]], Wd[0] / 2, 24), end = capPts(fe.p, fe.n, fe.t, Wd[n] / 2, 24);
  const S = R_S;
  const src = [
    run(S[0], S[1], 1), run(S[1], S[2], 1), run(S[2], S[3], 1), run(S[3], S[4], 1), run(S[4], S[5], 1),
    run(S[5], 1, 1).concat(end.slice(1, 13)), end.slice(12).concat(run(1, S[7], -1).slice(1)),
    run(S[7], S[8], -1), run(S[8], S[9], -1), run(S[9], S[10], -1), run(S[10], S[11], -1),
    run(S[11], 0, -1).concat(start.slice(1, 13)), start.slice(12).concat(run(0, S[0], 1).slice(1)),
  ];
  const sOf = [[S[0], S[1]], [S[1], S[2]], [S[2], S[3]], [S[3], S[4]], [S[4], S[5]], [S[5], 1], [1, S[7]], [S[7], S[8]], [S[8], S[9]], [S[9], S[10]], [S[10], S[11]], [S[11], 0], [0, S[0]]];
  const from: Pt[] = [], to: Pt[] = [], place: number[] = [];
  R_PIECES.forEach((rp, i) => {
    const m = Math.max(4, Math.round((N * plen(rp)) / R_TOTAL));
    from.push(...resample(src[i], m + 1, false).slice(0, m));
    to.push(...resample(rp, m + 1, false).slice(0, m));
    for (let k = 0; k < m; k++) place.push(lerp(sOf[i][0], sOf[i][1], k / m));
  });
  return { from, to, place };
}

// The fan: one round stroke most of the way round, a little wider as it goes so it opens like a swirl, left open like a spinner.
const FAN = (() => {
  const pts: Pt[] = [], a0 = 0.72 * Math.PI, arc = 1.74 * Math.PI;
  for (let i = 0; i <= 300; i++) { const u = i / 300, a = a0 + u * arc, r = lerp(214, 246, smooth(u)); pts.push([CX + Math.cos(a) * r, CY + 10 + Math.sin(a) * r]); }
  return resample(pts, 420, false);
})();
const FAN_W = weights(FAN);
const FAN_M = brushToR(FAN, FAN_W);
const PIVOT: Pt = [CX, CY + 10];

// ----- The motion -----

/** Starts from rest without a jolt: full speed after `r` seconds, by a smooth ramp. Returns the distance covered at full speed's units. */
const ramp = (t: number, r: number) => { if (t <= 0) return 0; if (t < r) { const x = t / r; return r * (x ** 3 - x ** 4 / 2); } return r / 2 + (t - r); };
/**
 * The fan's turn while Rig loads, in radians, one way and at one speed after the first moment. It starts an ease-out
 * short of upright, so the brush lays the ring's start where the R's stem will be, and a load that ends just as the
 * ring is whole goes straight into the ease-out.
 */
const spinAngle = (t: number) => W * ramp(t, 0.3) - STOP;

/**
 * When the fan starts easing out of its spin, for a load that finished `loaded` seconds after the fan started: the first
 * moment after the ring is drawn that the turn left to its upright rest is exactly the ease-out's length. So it never
 * waits more than one turn, and always comes to rest the same way.
 */
export function stopAt(loaded: number): number {
  const from = Math.max(loaded, READY), a = spinAngle(from) + STOP;
  const k = Math.ceil(a / (2 * Math.PI) - 1e-9);
  return from + (2 * Math.PI * k - a) / W;
}

/** The fan's turn at `t`, as the angle left to its upright rest (0 there), with the ease-out starting at `stop`. */
export function turnLeft(t: number, stop: number): number {
  // stopAt makes spinAngle(stop) + STOP a whole number of turns, so while Rig loads the fan already sits at the same
  // angle it will have once the ease-out is planned.
  if (stop === Infinity) return spinAngle(t);
  if (t < stop) return spinAngle(t) - spinAngle(stop) - STOP;
  const x = clamp((t - stop) / STOP_T);
  return -STOP + W * STOP_T * (x - x ** 3 / 3);
}

/**
 * The mark's outline `t` seconds after the fan started, in the R's units, with the ease-out starting at `stop` (Infinity
 * while Rig is still loading). From `stop + FINISH` on it's the R itself.
 */
export function fanOutline(t: number, stop = Infinity): Pt[] {
  const rot = turnLeft(t, stop);
  const morph = stop + MORPH_AT;
  if (t >= stop + FINISH) return LOGO;
  if (t < morph) {
    // The brush lays the ring at an even pace, lighter at its moving tip, which fills out once the ring is whole.
    const n = FAN.length - 1, k = Math.min(n, (n * ramp(t, 0.2)) / ramp(DRAW, 0.2));
    if (k <= 0) return [];
    const i0 = Math.floor(k), f = k - i0;
    const pts = FAN.slice(0, i0 + 1), w = FAN_W.slice(0, i0 + 1);
    if (i0 < n && f > 0) { pts.push([lerp(FAN[i0][0], FAN[i0 + 1][0], f), lerp(FAN[i0][1], FAN[i0 + 1][1], f)]); w.push(lerp(FAN_W[i0], FAN_W[i0 + 1], f)); }
    if (pts.length < 2) return [];
    const moving = 1 - easeOut(seg(t, DRAW * 0.85, READY)), tip = 0.13 * n;
    const ww = w.map((v, j) => v * lerp(1, 0.78 + 0.22 * smooth(clamp((k - j) / tip)), moving));
    return turn(brushOutline(pts, ww), rot, PIVOT[0], PIVOT[1]);
  }
  // The change rolls along the stroke from its start, each point leaving gently and arriving with a little
  // follow-through, while the last of the turn plays out; it swells a touch as it turns and settles back to size.
  const shape = FAN_M.from.map((p, i): Pt => {
    const s0 = morph + FAN_M.place[i] * MORPH_WAVE, x = seg(t, s0, s0 + MORPH_DUR);
    const u = sprung(easeInOut(clamp(x * 1.6)) * 0.35 + clamp(x) * 0.65);
    return [lerp(p[0], FAN_M.to[i][0], u), lerp(p[1], FAN_M.to[i][1], u)];
  });
  const lift = 1 + 0.035 * Math.sin(Math.PI * clamp((t - morph) / (MORPH_DUR + MORPH_WAVE)));
  return turn(turn(shape, rot, PIVOT[0], PIVOT[1]), 0, CX, CY, lift);
}
