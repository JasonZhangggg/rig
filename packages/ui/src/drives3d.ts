// Drives and the processor, drawn as the parts they are: an M.2 drive (its board, controller and memory chips under a
// label), a 2.5-inch SATA drive (a metal shell, its label and the connector at one end) and a processor (the green
// substrate with its gold edge and a chamfered heat spreader). Also the small shape tools the
// board, memory and power supply share: chamfered slabs, flat UVs, and a batch that joins pieces by material.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTex, rng, type Kit } from "./parts3d";
import { circleRing, facing, press, rectRing, roundPoly, type Way } from "./press3d";

// ---------- shape tools ----------
/**
 * A flat outline (in X and Y) pressed out along +Z from 0 to depth, every edge cut at 45 degrees by c, so its edges
 * catch the light as a real machined or stamped part's do. The footprint stays the outline itself.
 */
export function chamferSlab(shape: THREE.Shape, depth: number, c: number, curveSegments = 4): THREE.BufferGeometry {
  const cc = Math.min(c, depth / 2 - 1e-4);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, depth - 2 * cc), curveSegments,
    bevelEnabled: cc > 0, bevelSize: cc, bevelThickness: cc, bevelOffset: -cc, bevelSegments: 1,
  });
  g.translate(0, 0, cc);
  return g;
}

/** A rectangle outline centered on (cx, cy), its corners cut by k. */
export function cutRect(w: number, h: number, k = 0, cx = 0, cy = 0): THREE.Shape {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  const pts: [number, number][] = k > 0
    ? [[x0 + k, y0], [x1 - k, y0], [x1, y0 + k], [x1, y1 - k], [x1 - k, y1], [x0 + k, y1], [x0, y1 - k], [x0, y0 + k]]
    : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
}

/** Gives a shape UVs straight down its Z axis, so a painted map lands on its top face as drawn on the canvas. */
export function planarUV(g: THREE.BufferGeometry, x0: number, x1: number, y0: number, y1: number) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - x0) / (x1 - x0); uv[i * 2 + 1] = (p.getY(i) - y0) / (y1 - y0); }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);

/**
 * Pieces gathered by material and joined into one mesh each, so a part with many screws, fins and chips still costs
 * one draw call per look.
 */
export class Batch {
  private by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  /** Adds a shape in its own place; the batch owns it from here. */
  add(geo: THREE.BufferGeometry, mat: THREE.Material, m?: THREE.Matrix4) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    if (m) g = g.applyMatrix4(m);
    const list = this.by.get(mat);
    if (list) list.push(g); else this.by.set(mat, [g]);
    return this;
  }
  /** Adds a shape at (x, y, z), turned by (rx, ry, rz). */
  at(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    return this.add(geo, mat, tmpM.compose(new THREE.Vector3(x, y, z), tmpQ.setFromEuler(tmpE.set(rx, ry, rz)), one));
  }
  /** A box from its min and max corners. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material) {
    return this.at(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  /** One mesh per material, added to `into`. */
  build(into: THREE.Object3D, shadow = true) {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.by) {
      const g = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) for (const x of list) x.dispose();
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      into.add(mesh);
      out.push(mesh);
    }
    this.by.clear();
    return out;
  }
}

// ---------- M.2 drive ----------
function m2Art() {
  return canvasTex("m2drive", 512, 144, (g, w, h) => {
    const r = rng(31);
    g.fillStyle = "#111214"; g.fillRect(0, 0, w, h);
    // Traces and small parts round the edge, mostly hidden by the label
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let i = 0; i < 160; i++) g.fillRect(r() * w, r() * h, 3 + r() * 10, 1);
    g.fillStyle = "#5a554c";
    for (let i = 0; i < 70; i++) { const x = 40 + r() * (w - 60), y = r() < 0.5 ? 4 + r() * 10 : h - 14 + r() * 10; g.fillRect(x, y, 5, 3); }
    // Gold fingers on the plug end, split by the key notch
    g.fillStyle = "#c9a85a";
    for (let y = 10; y < h - 10; y += 6.4) if (Math.abs(y - h * 0.3) > 6) g.fillRect(0, y, 22, 3.8);
    // The half-moon for the screw at the far end, plated
    g.fillStyle = "#b9b4a1"; g.beginPath(); g.arc(w, h / 2, 16, 0, Math.PI * 2); g.fill();
  });
}

function m2Label() {
  // Drawn at the label's own shape (43 by 19 mm), so the print isn't squeezed.
  return canvasTex("m2label", 512, 224, (g, w, h) => {
    // A silver label with a dark band at its far end: reads as a bright bar from afar, and its print reads up close.
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#e2e4e7"); grad.addColorStop(0.55, "#c8cbcf"); grad.addColorStop(1, "#aeb2b7");
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = "#17181b"; g.fillRect(w * 0.84, 0, w * 0.16, h);
    g.fillStyle = "#c8a24e"; g.fillRect(w * 0.84 - 5, 0, 5, h);
    // Lines of small print, not words: a size or a name Rig made up would be wrong on most PCs.
    g.fillStyle = "rgba(28,30,33,0.7)";
    [0.44, 0.3, 0.36, 0.24, 0.4].forEach((n, i) => g.fillRect(24, h * (0.2 + i * 0.14), w * n, i ? 7 : 16));
    // Barcode and fine print
    const r = rng(4);
    g.fillStyle = "#1c1e21";
    for (let x = w * 0.55; x < w * 0.79;) { const bw = 1 + Math.floor(r() * 3); g.fillRect(x, h * 0.12, bw, h * 0.32); x += bw + 1 + Math.floor(r() * 2); }
  });
}

/** A chip's top: dark epoxy with its pin-1 dot and two lines of faint print. One map for every chip. */
function chipTop() {
  return canvasTex("m2-chip-top", 128, 128, (g, w, h) => {
    g.fillStyle = "#1d1e21"; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#2b2c30"; g.beginPath(); g.arc(18, 18, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(200,202,206,0.3)"; g.fillRect(w * 0.3, h * 0.42, w * 0.4, 8); g.fillRect(w * 0.36, h * 0.58, w * 0.28, 5);
  });
}

/**
 * An M.2 drive lying in the board frame (X along it, plug end at -X; Y across; Z up from its board), `len` by `wid`,
 * centered: its board with the gold fingers and screw half-moon, the controller and its memory chip by the plug, and the
 * flash chips under a label.
 */
export function makeM2Drive(kit: Kit, len = 0.8, wid = 0.22) {
  const g = new THREE.Group();
  const t = 0.008, x0 = -len / 2, x1 = len / 2, y0 = -wid / 2, y1 = wid / 2;
  // The board's outline: key notch at the plug end, the screw's half-moon at the far end
  const s = new THREE.Shape();
  const nY = y0 + wid * 0.3, moon = 0.018;
  s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, -moon);
  s.absarc(x1, 0, moon, -Math.PI / 2, -Math.PI * 1.5, true);
  s.lineTo(x1, y1); s.lineTo(x0, y1); s.lineTo(x0, nY + 0.006); s.lineTo(x0 + 0.03, nY + 0.006); s.lineTo(x0 + 0.03, nY - 0.006); s.lineTo(x0, nY - 0.006);
  s.closePath();
  const pcb = new THREE.Mesh(planarUV(chamferSlab(s, t, 0.0015, 6), x0, x1, y0, y1), kit.M("#ffffff", { map: m2Art(), rough: 0.55 }));
  pcb.castShadow = pcb.receiveShadow = true;
  g.add(pcb);
  // The controller and its memory chip by the plug, chamfered so their edges catch the light; the flash chips under
  // the label
  const chips = new Batch(), dark = kit.M("#ffffff", { map: chipTop(), rough: 0.45 });
  const chip = (cx: number, cy: number, w: number, d: number, h: number) =>
    chips.add(planarUV(chamferSlab(cutRect(w, d, 0, cx, cy), h, 0.002), cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2).translate(0, 0, t), dark);
  const cz = 0.009;
  chip(x0 + 0.15, 0, 0.13, 0.13, 0.012);
  chip(x0 + 0.27, 0.035, 0.06, 0.09, 0.009);
  chip(x0 + 0.4, 0, 0.15, 0.15, cz);
  chip(x0 + 0.58, 0, 0.15, 0.15, cz);
  // Small parts beside the controller
  const smd = kit.M("#6b6458", { rough: 0.5 });
  for (let k = 0; k < 6; k++) chips.box(x0 + 0.075 + k * 0.022, x0 + 0.087 + k * 0.022, y1 - 0.03, y1 - 0.016, t, t + 0.004, smd);
  chips.build(g);
  const lx0 = x0 + 0.31, lx1 = x1 - 0.06;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(lx1 - lx0, wid * 0.88), kit.M("#ffffff", { map: m2Label(), rough: 0.55 }));
  label.position.set((lx0 + lx1) / 2, 0, t + cz + 0.0006);
  label.receiveShadow = true;
  g.add(label);
  return g;
}

// ---------- 2.5-inch SATA drive ----------
function sataLabel() {
  return canvasTex("sata-label", 640, 448, (g, w, h) => {
    g.fillStyle = "#1b1c1f"; g.fillRect(0, 0, w, h);
    // A pale panel across one end cut on a slant, and lines of small print: no words, since Rig would be making them up
    g.fillStyle = "#8b8f95"; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.5, 0); g.lineTo(w * 0.34, h); g.lineTo(0, h); g.fill();
    g.fillStyle = "#4a4d53"; g.beginPath(); g.moveTo(w * 0.53, 0); g.lineTo(w * 0.57, 0); g.lineTo(w * 0.41, h); g.lineTo(w * 0.37, h); g.fill();
    g.fillStyle = "rgba(22,23,26,0.75)"; g.fillRect(w * 0.06, h * 0.12, w * 0.24, 20);
    g.fillStyle = "rgba(210,212,215,0.45)";
    for (let k = 0; k < 4; k++) g.fillRect(w * 0.62, h * (0.68 + k * 0.06), w * (0.3 - k * 0.05), 7);
  });
}

function sataPlug() {
  return canvasTex("sata-plug", 256, 64, (g, w, h) => {
    g.fillStyle = "#141416"; g.fillRect(0, 0, w, h);
    // Data plug (7 pins) and power plug (15 pins), each an L-shaped slot with its gold contacts
    for (const [x, pw] of [[12, 70], [96, 148]] as const) {
      g.fillStyle = "#050506"; g.fillRect(x, 18, pw, 28);
      g.fillStyle = "#c9a85a";
      for (let k = 6; k < pw - 4; k += 6) g.fillRect(x + k, 22, 3, 10);
    }
  });
}

/**
 * A 2.5-inch SATA drive in the tower frame, centered: `w` across (X), `h` thick (Y), `d` long (Z), the connector at the
 * -Z end. A chamfered metal shell with its label on top and the plug in a notch at its end.
 */
export function makeSataDrive(kit: Kit, w = 0.7, h = 0.07, d = 1.0) {
  const g = new THREE.Group();
  // Built lying: X across, Y along (plug at +Y), Z up; turned to the tower frame at the end.
  const lie = new THREE.Group();
  const notchW = w * 0.62, notchD = 0.035, x0 = -w / 2, x1 = w / 2, y0 = -d / 2, y1 = d / 2;
  const s = new THREE.Shape();
  s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0 + 0.05 + notchW, y1); s.lineTo(x0 + 0.05 + notchW, y1 - notchD);
  s.lineTo(x0 + 0.05, y1 - notchD); s.lineTo(x0 + 0.05, y1); s.lineTo(x0, y1); s.closePath();
  const shell = new THREE.Mesh(press(s.getPoints(), [], h, { r: Math.min(0.014, h * 0.25), backR: 0.006, seg: 3 }), kit.M("#26272b", { rough: 0.45 }));
  shell.castShadow = shell.receiveShadow = true;
  lie.add(shell);
  // The label reads along the drive's length
  const top = new THREE.Mesh(new THREE.PlaneGeometry(d - 0.13, w - 0.08), kit.M("#ffffff", { map: sataLabel(), rough: 0.5 }));
  top.rotation.z = -Math.PI / 2;
  top.position.set(0, -0.02, h + 0.0006);
  top.receiveShadow = true;
  lie.add(top);
  // The plug sits in the notch, in the lower half of the drive's end
  const plugMat = kit.M("#141416", { rough: 0.6 });
  const plug = new Batch();
  plug.box(x0 + 0.055, x0 + 0.045 + notchW, y1 - notchD, y1 - 0.004, 0.006, h * 0.62, plugMat);
  plug.build(lie);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(notchW - 0.02, h * 0.56), kit.M("#ffffff", { map: sataPlug(), rough: 0.6 }));
  face.rotation.x = Math.PI / 2;
  face.position.set(x0 + 0.05 + notchW / 2, y1 - 0.0035, 0.006 + h * 0.28);
  lie.add(face);
  lie.rotation.x = -Math.PI / 2;
  lie.position.y = -h / 2;
  g.add(lie);
  return g;
}

// ---------- 3.5-inch hard drive ----------
function hddLabel() {
  return canvasTex("hdd-label", 512, 512, (g, w, h) => {
    g.fillStyle = "#e4e5e6"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#3a3d42"; g.fillRect(0, 0, w, h * 0.13);
    // Lines of small print and a barcode, no words: the drawing is the same for every hard drive.
    g.fillStyle = "rgba(40,42,46,0.75)";
    [0.5, 0.34, 0.42, 0.28].forEach((n, k) => g.fillRect(w * 0.08, h * (0.22 + k * 0.08), w * n, k ? 9 : 18));
    const r = rng(12);
    for (let x = w * 0.08; x < w * 0.72;) { const bw = 2 + Math.floor(r() * 4); g.fillRect(x, h * 0.72, bw, h * 0.16); x += bw + 2 + Math.floor(r() * 3); }
  });
}

/**
 * A 3.5-inch hard drive in the tower frame, centered: `w` across (X), `h` thick (Y), `d` long (Z), its connectors at the
 * -Z end. A cast body painted black, the pressed aluminium lid set into it with the round boss over the platters' motor,
 * its label, and screws round the edge.
 */
export function makeHardDrive(kit: Kit, w = 1.02, h = 0.26, d = 1.47) {
  const g = new THREE.Group(), lie = new THREE.Group();
  const parts = new Batch(), lidT = Math.min(0.016, h * 0.1), top = h - 0.006;
  const cast = kit.M("#1f2023", { rough: 0.7 }), lid = kit.M("#a4a7ac", { metal: true, rough: 0.6 });
  // The cast body: a foot round the circuit board and the deeper tub over it, a groove between them
  const foot = h * 0.24, hx = w / 2, hy = d / 2;
  parts.add(press(rectRing(-hx, hx, -hy, hy, 0.03, 4), [], foot, { r: 0.008, backR: 0.008, seg: 2 }), cast);
  parts.add(press(rectRing(-hx + 0.012, hx - 0.012, -hy + 0.012, hy - 0.012, 0.03, 4), [], 0.02).translate(0, 0, foot - 0.004), kit.M("#101113", { rough: 0.9 }));
  parts.add(press(rectRing(-hx, hx, -hy, hy, 0.035, 4), [], h - lidT - foot - 0.012, { r: 0.014, backR: 0.008, seg: 3 }).translate(0, 0, foot + 0.012), cast);
  parts.add(press(roundPoly(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => [x * (hx - 0.025), y * (hy - 0.08) - 0.045] as [number, number]), 0.07, 5), [], lidT, { r: 0.006, seg: 2 }).translate(0, 0, top - lidT), lid);
  // Its mounting holes, three along each side
  for (const s of ["+x", "-x"] as Way[]) for (const y of [-hy + 0.2, 0.02, hy - 0.28]) {
    parts.add(facing(press(circleRing(0, 0, 0.03, 16), [circleRing(0, 0, 0.018, 12)], 0.004, { r: 0.002, seg: 1, open: true }), s, s === "+x" ? hx - 0.001 : -hx + 0.001).applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2)).translate(0, y, h * 0.55), cast);
    parts.add(facing(press(circleRing(0, 0, 0.019, 12), [], 0.0015, { open: true }), s, s === "+x" ? hx - 0.0005 : -hx + 0.0005).applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2)).translate(0, y, h * 0.55), kit.M("#08080a", { rough: 1 }));
  }
  parts.add(new THREE.CylinderGeometry(0.13, 0.14, 0.008, 32).rotateX(Math.PI / 2).translate(0, -d * 0.16, top + 0.002), lid);
  for (const sx of [-1, 1]) for (const y of [-d / 2 + 0.09, -0.05, d / 2 - 0.18]) parts.add(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 6).rotateX(Math.PI / 2).translate(sx * (w / 2 - 0.055), y, top + 0.002), lid);
  // The plug in the end wall, in black plastic a step in from it
  parts.box(-w / 2 + 0.12, w / 2 - 0.2, d / 2 - 0.02, d / 2 + 0.003, 0.02, 0.09, kit.M("#0c0c0d", { rough: 0.8 }));
  parts.build(lie);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.62, w * 0.56), kit.M("#ffffff", { map: hddLabel(), rough: 0.7 }));
  label.position.set(0, d * 0.19, top + 0.0012);
  label.receiveShadow = true;
  lie.add(label);
  lie.rotation.x = -Math.PI / 2;
  lie.position.y = -h / 2;
  g.add(lie);
  return g;
}

// ---------- processor ----------
function substrateArt() {
  return canvasTex("cpu-substrate", 256, 256, (g, w, h) => {
    const r = rng(23);
    g.fillStyle = "#2f5b3c"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.04})`; g.fillRect(r() * w, r() * h, 2, 2); }
    // Gold pads round the edge and the pin 1 triangle
    g.fillStyle = "#cfae5e";
    for (let k = 10; k < w - 10; k += 7) { g.fillRect(k, 3, 4, 5); g.fillRect(k, h - 8, 4, 5); g.fillRect(3, k, 5, 4); g.fillRect(w - 8, k, 5, 4); }
    g.beginPath(); g.moveTo(10, h - 10); g.lineTo(28, h - 10); g.lineTo(10, h - 28); g.fill();
    // Small capacitors beside the heat spreader
    for (let i = 0; i < 40; i++) {
      const side = i % 4, k = 40 + (i >> 2) * 18;
      const [x, y] = side === 0 ? [k, 20] : side === 1 ? [k, h - 26] : side === 2 ? [20, k] : [w - 26, k];
      g.fillStyle = "#3b3632"; g.fillRect(x, y, side < 2 ? 8 : 5, side < 2 ? 5 : 8);
      g.fillStyle = "#c9c4b6"; g.fillRect(x, y, side < 2 ? 2 : 5, side < 2 ? 5 : 2);
    }
  });
}

function ihsArt(lines: string[]) {
  return canvasTex(`cpu-ihs-${lines.join("|")}`, 256, 256, (g, w, h) => {
    // Nickel plating: a cool light grey, lapped in faint rings round the middle, with the printed name in dark ink
    const grad = g.createRadialGradient(w * 0.42, h * 0.38, 0, w / 2, h / 2, w * 0.75);
    grad.addColorStop(0, "#d3d6da"); grad.addColorStop(1, "#a9adb3");
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    const r = rng(41);
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(${r() < 0.5 ? "255,255,255" : "0,0,0"},${0.02 + r() * 0.03})`; g.lineWidth = 1 + r() * 2; g.beginPath(); g.arc(w / 2, h / 2, 6 + r() * w * 0.7, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = "rgba(28,30,33,0.85)"; g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach((t, i) => { g.font = `${i === 0 ? 800 : 700} ${i === 0 ? 38 : 16}px Arial, Helvetica, sans-serif`; g.fillText(t, w / 2, h * (0.4 + i * 0.11 + (i ? 0.04 : 0))); });
    g.strokeStyle = "rgba(28,30,33,0.45)"; g.lineWidth = 3; g.strokeRect(w * 0.17, h * 0.26, w * 0.66, h * 0.52);
  });
}

/** The heat spreader's outline: AM5's with the notches on its sides (the "octopus"), or a plain one with cut corners. */
function ihsShape(a: number, b: number, notched: boolean) {
  if (!notched) return cutRect(a * 2, b * 2, 0.012);
  const s = new THREE.Shape(), n = a * 0.14;
  s.moveTo(-a, -b); s.lineTo(a, -b);
  for (const y of [-b * 0.55, b * 0.3]) { s.lineTo(a, y); s.lineTo(a - n, y); s.lineTo(a - n, y + b * 0.25); s.lineTo(a, y + b * 0.25); }
  s.lineTo(a, b); s.lineTo(-a, b);
  for (const y of [b * 0.3, -b * 0.55]) { s.lineTo(-a, y + b * 0.25); s.lineTo(-a + n, y + b * 0.25); s.lineTo(-a + n, y); s.lineTo(-a, y); }
  s.closePath();
  return s;
}

/**
 * What a processor's lid says, from the name Windows gives it, and whether the lid is AM5's with its notched sides. A name
 * Rig can't place gets a plain lid: the drawing never shows a chip the PC doesn't have.
 */
export function cpuLid(name?: string): { lines: string[]; notched: boolean } {
  const n = (name ?? "").replace(/\((R|TM)\)|[®™]/gi, "").replace(/\s+CPU\b.*$|\s*@.*$|\s+\d+-Core\b.*$|\s+w\/.*$|\s+with .*$/i, "").replace(/\s+/g, " ").trim();
  const ryzen = /\bRyzen\s+(.+)$/i.exec(n);
  // Desktop Ryzen 7000 and later sit in AM5.
  if (ryzen) return { lines: ["RYZEN", ryzen[1].toUpperCase()], notched: /\b[789]\d{3}(X|X3D|F|G|GE|GT|X3D2)?$/i.test(ryzen[1]) && !/threadripper/i.test(n) };
  const maker = /^(Intel|AMD)\s+(.+)$/i.exec(n);
  return maker ? { lines: [maker[1].toUpperCase(), maker[2].toUpperCase()], notched: false } : { lines: [], notched: false };
}

/**
 * A processor lying in the board frame (Z up), centered, `size` square: its green substrate with gold pads round the
 * edge and a chamfered heat spreader. Two meshes.
 */
export function makeCpu(kit: Kit, size = 0.4, o: { notched?: boolean; lines?: string[] } = {}) {
  const g = new THREE.Group();
  const h = size / 2, t = 0.012;
  const sub = new THREE.Mesh(planarUV(chamferSlab(cutRect(size, size, 0.004), t, 0.0015), -h, h, -h, h), kit.M("#ffffff", { map: substrateArt(), rough: 0.5 }));
  sub.castShadow = sub.receiveShadow = true;
  g.add(sub);
  const a = h * 0.84, b = h * 0.84;
  // A wide chamfer round the top, so the plate's edge catches the light as a machined one does
  const ihsGeo = chamferSlab(ihsShape(a, b, o.notched ?? false), 0.035, 0.011);
  ihsGeo.translate(0, 0, t);
  const ihs = new THREE.Mesh(planarUV(ihsGeo, -a, a, -b, b), kit.M("#ffffff", { map: ihsArt(o.lines ?? []), metal: true, rough: 0.34, envI: 0.6 }));
  ihs.castShadow = ihs.receiveShadow = true;
  g.add(ihs);
  g.userData.top = t + 0.035;
  return g;
}
