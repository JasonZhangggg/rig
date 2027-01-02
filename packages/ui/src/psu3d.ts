// The power supply, drawn as it looks out of the case: a two-part steel shell, the fan set in behind a wire guard, its
// label, the inlet and switch at the back and the modular sockets at the front.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTex, makeFan, rng, type Kit } from "./parts3d";
import { Batch } from "./drives3d";
import { circleRing, facing, press, rectRing, solid, type Ring } from "./press3d";

/** Every printed face of the power supply in one painted map (side label, top sticker, rear, front), so they cost one draw
 *  call. Regions in canvas pixels: [x, y, w, h]. */
const PSU_ATLAS = { W: 1024, H: 1024, label: [0, 0, 1024, 512], sticker: [0, 512, 512, 256], rear: [512, 512, 512, 256], front: [0, 768, 512, 256] } as const;
/** The modular sockets on the front: left, top, columns, rows and the name printed under each, in the front's own pixels. */
const CELL = 14;
const SOCKETS: [number, number, number, number, string][] = [
  [26, 34, 4, 2, "CPU"], [102, 34, 4, 2, "CPU"], [178, 34, 4, 2, "PCIe"], [254, 34, 4, 2, "PCIe"], [332, 34, 11, 2, "MB 24-PIN"],
  [26, 146, 6, 1, "SATA"], [130, 146, 6, 1, "SATA"], [234, 146, 6, 1, "PERIF"], [352, 138, 8, 2, "12V-2x6"],
];
const socketSize = (cols: number, rows: number) => [cols * CELL + 8, rows * CELL + 8] as const;
type Region = readonly [number, number, number, number];

function psuAtlas() {
  return canvasTex("psu-atlas", PSU_ATLAS.W, PSU_ATLAS.H, (g) => {
    const font = (wt: number, px: number, it = false) => `${it ? "italic " : ""}${wt} ${px}px Arial, Helvetica, sans-serif`;
    const r = rng(27);
    // Side label: slanted bars and a broad band running off it, lines of print and a small table. No maker or wattage:
    // Windows never says them.
    {
      const [x, y, w, h] = PSU_ATLAS.label;
      g.save();
      g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = "#1b1c1e"; g.fillRect(x, y, w, h);
      const slant = (x0: number, wide: number, y0: number, y1: number, c: string) => {
        const lean = (y1 - y0) * 0.45;
        g.fillStyle = c; g.beginPath(); g.moveTo(x + x0 + lean, y + y0); g.lineTo(x + x0 + lean + wide, y + y0); g.lineTo(x + x0 + wide, y + y1); g.lineTo(x + x0, y + y1); g.fill();
      };
      slant(70, 34, 120, 300, "#c9cacc"); slant(132, 34, 120, 300, "#c9cacc"); slant(194, 34, 120, 300, "#c9cacc");
      slant(262, 900, 120, 300, "#55585d");
      slant(262, 900, 308, 318, "#c9cacc");
      g.fillStyle = "rgba(226,227,229,0.55)";
      [300, 236, 268].forEach((n, k) => g.fillRect(x + 74, y + 372 + k * 30, n, 9));
      g.strokeStyle = "rgba(226,227,229,0.55)"; g.lineWidth = 3;
      g.strokeRect(x + 620, y + 364, 330, 96);
      for (let k = 1; k < 3; k++) { g.beginPath(); g.moveTo(x + 620, y + 364 + k * 32); g.lineTo(x + 950, y + 364 + k * 32); g.stroke(); }
      for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(x + 620 + k * 66, y + 364); g.lineTo(x + 620 + k * 66, y + 460); g.stroke(); }
      g.restore();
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
    // Rear: a honeycomb vent, with plain steel left for the inlet and switch
    {
      const [x, y, w, h] = PSU_ATLAS.rear;
      g.fillStyle = "#1f2022"; g.fillRect(x, y, w, h);
      g.fillStyle = "#060607";
      const hr = 11, dx = hr * 2.05, dy = hr * 1.78;
      for (let row = 0, yy = y + 20; yy < y + h - 14; row++, yy += dy) for (let xx = x + 186 + (row % 2 ? dx / 2 : 0); xx < x + w - 14; xx += dx) {
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(xx + Math.cos(a) * hr, yy + Math.sin(a) * hr); }
        g.fill();
      }
      g.fillStyle = "#c9c9c9"; g.font = font(700, 15); g.textAlign = "center"; g.fillText("I", x + 72, y + 196); g.fillText("O", x + 98, y + 196);
    }
    // Front: each modular socket's cells, with its printed name
    {
      const [x, y, w, h] = PSU_ATLAS.front;
      g.fillStyle = "#1f2022"; g.fillRect(x, y, w, h);
      for (const [sx, sy, cols, rows, name] of SOCKETS) {
        const [sw, sh] = socketSize(cols, rows);
        g.fillStyle = "#121315"; g.fillRect(x + sx, y + sy, sw, sh);
        g.fillStyle = "#030303";
        for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) { g.beginPath(); g.roundRect(x + sx + 5 + a * CELL, y + sy + 5 + b * CELL, CELL - 3, CELL - 3, 2); g.fill(); }
        g.fillStyle = "rgba(225,225,222,0.75)"; g.font = font(700, 12); g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(name, x + sx, y + sy + sh + 17);
      }
    }
  });
}

/** A rectangle w by h facing +z, its UVs moved onto one region of the power supply's painted map. */
function psuDecal(w: number, h: number, reg: Region) {
  const geo = new THREE.PlaneGeometry(w, h).toNonIndexed(), uv = geo.attributes.uv;
  const u0 = reg[0] / PSU_ATLAS.W, u1 = (reg[0] + reg[2]) / PSU_ATLAS.W, v0 = 1 - (reg[1] + reg[3]) / PSU_ATLAS.H, v1 = 1 - reg[1] / PSU_ATLAS.H;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return geo;
}

/**
 * A power supply in the tower frame, centered, w across (x), h tall (y), d long (z): a black steel shell in two halves,
 * the fan behind its guard on its fan face (the bottom, or the larger side when it stands on edge), a label on both sides,
 * the ratings sticker opposite the fan, the inlet, switch and vent at the rear (-z) and the modular sockets at the front.
 * fanUp prints the labels the other way up, for a supply shown lying with its fan up.
 */
export function makePsu(kit: Kit, w: number, h: number, d: number, o: { fanUp?: boolean } = {}) {
  const g = new THREE.Group();
  // Drawn with the fan facing -y; a narrow one standing on edge is turned so its fan faces +x
  const onEdge = h > w;
  const A = onEdge ? h : w, B = onEdge ? w : h;
  const body = new THREE.Group();
  if (onEdge) body.rotation.z = Math.PI / 2;
  g.add(body);
  const paint = kit.M("#1f2022", { rough: 0.62 }), black = kit.M("#121315", { rough: 0.55 }), deep = kit.M("#050506", { rough: 1 });
  const b = new Batch(), R = Math.min(A, d) * 0.43, well = 0.13, seam = 0.004;
  // The upper half, a closed box, and the lower one with the fan's round opening, a hairline between them
  const y0 = -B / 2 + well;
  b.add(press(rectRing(-A / 2, A / 2, y0 + seam, B / 2, [0, 0, 0.03, 0.03], 4), [], d, { r: 0.014, backR: 0.014, seg: 3 }).translate(0, 0, -d / 2), paint);
  b.add(facing(press(rectRing(-A / 2, A / 2, -d / 2, d / 2, 0.016, 3), [circleRing(0, 0, R, 56)], well, { r: 0.022, holeR: 0.016, seg: 4, open: true }), "-y", y0), paint);
  b.add(facing(press(circleRing(0, 0, R + 0.01, 40), [], 0.002, { open: true }), "-y", y0 + 0.004), deep);
  // The fan, deep in its opening. It has no reading of its own, so it stands still.
  const fan = makeFan({ ...kit, spin: undefined }, R * 1.94, 0.08, { blades: 9, blade: "#232427", hub: "#232427", sweep: 0.5, fill: 0.82 });
  fan.rotation.x = Math.PI / 2;
  fan.position.y = y0 - 0.05;
  body.add(fan);
  // The wire guard over it: rings on four bars, its hub plate in the middle
  const gy = -B / 2 + 0.004, wire = 0.0085;
  for (let k = 1; k <= 6; k++) b.add(new THREE.TorusGeometry(R * (0.26 + k * 0.122), wire, 5, 30 + k * 6).rotateX(Math.PI / 2).translate(0, gy, 0), black);
  for (let k = 0; k < 4; k++) b.add(new THREE.CylinderGeometry(wire, wire, R * 1.98, 5).rotateZ(Math.PI / 2).rotateY(Math.PI / 8 + (k * Math.PI) / 4).translate(0, gy + wire * 1.6, 0), black);
  b.add(facing(press(circleRing(0, 0, R * 0.25, 28), [], 0.014, { r: 0.007, seg: 2 }), "-y", gy + 0.008), black);

  const e = 0.0012, flip = o.fanUp ? Math.PI : 0, fl = o.fanUp ? -1 : 1;
  const decals: THREE.BufferGeometry[] = [];
  // Labels: a card as tall as the side allows, on a field pressed a little proud of it
  const mid = (y0 + B / 2) / 2, lh = Math.min(B / 2 - y0 - 0.1, d * 0.42), lw = Math.min(lh * 2, d - 0.16);
  for (const s of [1, -1] as const) {
    const at = s > 0 ? "+x" : "-x";
    b.add(facing(press(rectRing(-lw / 2 - 0.025, lw / 2 + 0.025, mid - lh / 2 - 0.025, mid + lh / 2 + 0.025, 0.03, 4), [], 0.007, { r: 0.006, seg: 2, open: true }), at, s * (A / 2 - 0.0005)), paint);
    decals.push(facing(psuDecal(lw, lh, PSU_ATLAS.label).rotateZ(flip).translate(0, mid, 0), at, s * (A / 2 + 0.0065 + e)));
  }
  const sw = Math.min(A - 0.2, d * 0.6);
  decals.push(facing(psuDecal(sw, sw / 2, PSU_ATLAS.sticker), "+y", B / 2 + e).translate(0, 0, -d * 0.1));
  const rw = A - 0.1, rh = Math.min(rw / 2, B - 0.1), s = rw / 512, sv = rh / 256;
  decals.push(facing(psuDecal(rw, rh, PSU_ATLAS.rear).rotateZ(flip), "-z", -d / 2 - e));
  decals.push(facing(psuDecal(rw, rh, PSU_ATLAS.front).rotateZ(flip), "+z", d / 2 + e));
  const atlas = psuAtlas();
  const printed = solid(mergeGeometries(decals, false), kit.M("#ffffff", { map: atlas, rough: 0.6 }));
  printed.castShadow = false;
  decals.forEach((x) => x.dispose());
  body.add(printed);
  /** A block standing off the front or back, over the map's pixels [x0, x1] by [y0, y1], with what's cut through it. */
  const on = (way: "+z" | "-z", px: [number, number, number, number], tall: number, hole: number, mat: THREE.Material, back = 0) => {
    const u0 = fl * (px[0] * s - rw / 2), u1 = fl * (px[1] * s - rw / 2), v0 = fl * (rh / 2 - px[3] * sv), v1 = fl * (rh / 2 - px[2] * sv);
    const ring = (k: number): Ring => rectRing(Math.min(u0, u1) + k, Math.max(u0, u1) - k, Math.min(v0, v1) + k, Math.max(v0, v1) - k, Math.max(0.004, 0.012 - k), 3);
    b.add(facing(press(ring(0), hole ? [ring(hole)] : [], tall, { r: 0.005, holeR: 0.002, seg: 2, open: true }), way, (way === "+z" ? 1 : -1) * (d / 2 + back)), mat);
  };
  // Each socket's housing stands round its cells
  for (const [x, y, cols, rows] of SOCKETS) { const [cw, ch] = socketSize(cols, rows); on("+z", [x - 3, x + cw + 3, y - 3, y + ch + 3], 0.032, 0.012, black); }
  // The inlet, its three pins down in it, and the rocker switch
  on("-z", [26, 144, 50, 138], 0.02, 0.022, black);
  on("-z", [36, 134, 58, 130], 0.0015, 0, deep, e);
  for (const x of [60, 85, 110]) on("-z", [x - 4, x + 4, 82, 106], 0.014, 0, kit.M("#77797d", { rough: 0.5 }), e);
  on("-z", [46, 124, 166, 228], 0.012, 0.014, black);
  on("-z", [56, 114, 176, 218], 0.018, 0, kit.M("#2a2b2e", { rough: 0.45 }), e);
  b.build(body);
  return g;
}
