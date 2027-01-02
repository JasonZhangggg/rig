// Finds what a ray through the 3D PC meets first, without going over every triangle of it. three.js tests each one in
// turn, which for a whole PC took tens of milliseconds: a dropped frame each time a label looked for what's in front of
// it, and another for every move of the mouse. Here each shape's triangles are sorted once into boxes within boxes, and a
// ray only looks into the boxes it passes through. The answer is the same as three.js's, down to the triangle.
import * as THREE from "three";

/** A box holding this few triangles isn't split further. */
const LEAF = 8;

interface Tree {
  /** What it was made from, to make it again when the shape has changed. */
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; version: number;
  /** Each box: its low and high corner. */
  box: Float32Array;
  /** Each box: its first triangle and how many, or the second of its two halves and 0 (the first follows it). */
  node: Uint32Array;
  /** The triangles' corners, nine numbers each, in the order the boxes hold them. */
  tri: Float32Array;
}

const trees = new WeakMap<THREE.BufferGeometry, Tree>();

function build(g: THREE.BufferGeometry): Tree {
  const position = g.attributes.position as Tree["position"], index = g.index;
  const count = Math.floor((index ? index.count : position.count) / 3);
  const from = new Float32Array(count * 9), mid = new Float32Array(count * 3), order = new Uint32Array(count);
  for (let t = 0; t < count; t++) {
    order[t] = t;
    for (let c = 0; c < 3; c++) {
      const i = index ? index.getX(t * 3 + c) : t * 3 + c, o = t * 9 + c * 3;
      from[o] = position.getX(i); from[o + 1] = position.getY(i); from[o + 2] = position.getZ(i);
    }
    for (let a = 0; a < 3; a++) mid[t * 3 + a] = (from[t * 9 + a] + from[t * 9 + 3 + a] + from[t * 9 + 6 + a]) / 3;
  }
  const box: number[] = [], node: number[] = [];
  const split = (start: number, end: number) => {
    const me = node.length / 2;
    node.push(start, end - start);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], ml = [Infinity, Infinity, Infinity], mh = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const t = order[i];
      for (let a = 0; a < 3; a++) {
        for (let c = 0; c < 9; c += 3) { const n = from[t * 9 + c + a]; if (n < lo[a]) lo[a] = n; if (n > hi[a]) hi[a] = n; }
        const m = mid[t * 3 + a]; if (m < ml[a]) ml[a] = m; if (m > mh[a]) mh[a] = m;
      }
    }
    box.push(...lo, ...hi);
    if (end - start <= LEAF) return;
    // Halved across its longest side by space, or by number where that leaves one side empty.
    const a = mh[0] - ml[0] >= mh[1] - ml[1] ? (mh[0] - ml[0] >= mh[2] - ml[2] ? 0 : 2) : mh[1] - ml[1] >= mh[2] - ml[2] ? 1 : 2;
    const cut = (ml[a] + mh[a]) / 2;
    let i = start, j = end - 1;
    while (i <= j) { if (mid[order[i] * 3 + a] < cut) i++; else { const o = order[i]; order[i] = order[j]; order[j--] = o; } }
    if (i === start || i === end) i = (start + end) >> 1;
    split(start, i);
    node[me * 2] = node.length / 2; node[me * 2 + 1] = 0;
    split(i, end);
  };
  if (count) split(0, count);
  const tri = new Float32Array(count * 9);
  for (let i = 0; i < count; i++) tri.set(from.subarray(order[i] * 9, order[i] * 9 + 9), i * 9);
  return { position, version: versionOf(position), box: new Float32Array(box), node: new Uint32Array(node), tri };
}
const versionOf = (p: Tree["position"]) => ((p as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (p as THREE.InterleavedBufferAttribute).data.version : (p as THREE.BufferAttribute).version);

function treeOf(g: THREE.BufferGeometry) {
  let t = trees.get(g);
  const p = g.attributes.position as Tree["position"];
  if (!t || t.position !== p || t.version !== versionOf(p)) trees.set(g, t = build(g));
  return t;
}
/** Whether a shape is sorted already, so a ray through it costs next to nothing. */
export const sorted = (o: THREE.Mesh) => trees.has(o.geometry);
/** Sorts a shape ahead of the first ray. */
export const sort = (o: THREE.Mesh) => { treeOf(o.geometry); };

const stack = new Uint32Array(128);
/**
 * How far along the ray (o + t d, in the shape's own space) the first triangle is, short of `far`; Infinity for none.
 * side is the material's: a front face is only met from its front.
 */
function trace(tree: Tree, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, side: THREE.Side, any: boolean) {
  const { box, node, tri } = tree;
  if (!node.length) return Infinity;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let best = far, hit = false, top = 0;
  stack[top++] = 0;
  while (top) {
    const n = stack[--top], b = n * 6;
    // Where the ray goes in and out of the box. A ray along a side gives NaN there, which Math.min would spread.
    let t0 = 0, t1 = best, a = (box[b] - ox) * ix, c = (box[b + 3] - ox) * ix;
    if (a > c) { const s = a; a = c; c = s; }
    if (a > t0) t0 = a; if (c < t1) t1 = c;
    a = (box[b + 1] - oy) * iy; c = (box[b + 4] - oy) * iy;
    if (a > c) { const s = a; a = c; c = s; }
    if (a > t0) t0 = a; if (c < t1) t1 = c;
    a = (box[b + 2] - oz) * iz; c = (box[b + 5] - oz) * iz;
    if (a > c) { const s = a; a = c; c = s; }
    if (a > t0) t0 = a; if (c < t1) t1 = c;
    // A flat shape's box has no depth, so a hair's difference in rounding mustn't miss it.
    if (t0 > t1 * (1 + 1e-6) + 1e-7) continue;
    const count = node[n * 2 + 1];
    if (!count) { stack[top++] = node[n * 2]; stack[top++] = n + 1; continue; }
    for (let i = node[n * 2] * 9, end = i + count * 9; i < end; i += 9) {
      const e1x = tri[i + 3] - tri[i], e1y = tri[i + 4] - tri[i + 1], e1z = tri[i + 5] - tri[i + 2];
      const e2x = tri[i + 6] - tri[i], e2y = tri[i + 7] - tri[i + 1], e2z = tri[i + 8] - tri[i + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det === 0 || (side === THREE.FrontSide && det < 0) || (side === THREE.BackSide && det > 0)) continue;
      const inv = 1 / det, sx = ox - tri[i], sy = oy - tri[i + 1], sz = oz - tri[i + 2];
      const u = (sx * px + sy * py + sz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const w = (dx * qx + dy * qy + dz * qz) * inv;
      if (w < 0 || u + w > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t < 0 || t >= best) continue;
      best = t; hit = true;
      if (any) return t;
    }
  }
  return hit ? best : Infinity;
}

const inverse = new THREE.Matrix4(), local = new THREE.Matrix4(), world = new THREE.Matrix4(), sphere = new THREE.Sphere(), o = new THREE.Vector3(), d = new THREE.Vector3(), onRay = new THREE.Vector3();

/** What a ray met: as much of three.js's own answer as the views read. */
export interface Met { object: THREE.Mesh; distance: number; point: THREE.Vector3; instanceId?: number }

/** Whether the ray comes near enough to the shape to be worth a closer look. */
function near(m: THREE.Mesh, ray: THREE.Ray, far: number) {
  const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null;
  const own: THREE.Mesh | THREE.InstancedMesh | THREE.BufferGeometry = inst ?? m.geometry;
  const holder = own as { boundingSphere: THREE.Sphere | null; computeBoundingSphere(): void };
  if (!holder.boundingSphere) holder.computeBoundingSphere();
  sphere.copy(holder.boundingSphere!).applyMatrix4(m.matrixWorld);
  onRay.copy(sphere.center).sub(ray.origin);
  const along = onRay.dot(ray.direction);
  return along + sphere.radius >= 0 && along - sphere.radius <= far && onRay.lengthSq() - along * along <= sphere.radius * sphere.radius * 1.0001;
}

function meet(m: THREE.Mesh, ray: THREE.Ray, far: number, any: boolean): { t: number; i?: number } | null {
  const mat = Array.isArray(m.material) ? m.material[0] : m.material;
  if (!mat) return null;
  const tree = treeOf(m.geometry);
  const cast = (matrix: THREE.Matrix4, limit: number) => {
    inverse.copy(matrix).invert();
    o.copy(ray.origin).applyMatrix4(inverse);
    // Not made one long again, so that how far along it a triangle is stays the distance in the world.
    const e = inverse.elements, r = ray.direction;
    d.set(e[0] * r.x + e[4] * r.y + e[8] * r.z, e[1] * r.x + e[5] * r.y + e[9] * r.z, e[2] * r.x + e[6] * r.y + e[10] * r.z);
    return trace(tree, o.x, o.y, o.z, d.x, d.y, d.z, limit, mat.side, any);
  };
  const inst = m as THREE.InstancedMesh;
  if (!inst.isInstancedMesh) { const t = cast(m.matrixWorld, far); return t < Infinity ? { t } : null; }
  let t = far, i = -1;
  for (let k = 0; k < inst.count; k++) {
    inst.getMatrixAt(k, local);
    const n = cast(world.multiplyMatrices(m.matrixWorld, local), t);
    if (n < t) { t = n; i = k; if (any) break; }
  }
  return i < 0 ? null : { t, i };
}

/** The first of `meshes` the ray meets, as three.js's Raycaster would find it. */
export function firstHit(meshes: Iterable<THREE.Mesh>, ray: THREE.Ray, take: (m: THREE.Mesh) => boolean = () => true): Met | null {
  let best: Met | null = null, far = Infinity;
  for (const m of meshes) {
    if (!near(m, ray, far) || !take(m)) continue;
    const hit = meet(m, ray, far, false);
    if (!hit || hit.t >= far) continue;
    far = hit.t;
    best = { object: m, distance: hit.t, point: new THREE.Vector3(), instanceId: hit.i };
  }
  best?.point.copy(ray.direction).multiplyScalar(best.distance).add(ray.origin);
  return best;
}

/**
 * Whether anything in `meshes` is on the ray nearer than `far`. Undefined when a shape on its way isn't sorted yet: one is
 * sorted for the next call, so a frame never waits for more than that.
 */
export function blocked(meshes: Iterable<THREE.Mesh>, ray: THREE.Ray, far: number, take: (m: THREE.Mesh) => boolean): boolean | undefined {
  let unsorted: THREE.Mesh | null = null;
  for (const m of meshes) {
    if (!near(m, ray, far) || !take(m)) continue;
    if (!sorted(m)) { unsorted ??= m; continue; }
    if (meet(m, ray, far, true)) return true;
  }
  if (!unsorted) return false;
  sort(unsorted);
  return undefined;
}

/** Sorts the shapes while the page has nothing else to do. Returns a function that stops it. */
export function sortWhenIdle(meshes: readonly THREE.Mesh[]): () => void {
  if (typeof window.requestIdleCallback !== "function") return () => {};
  const due = [...meshes];
  let id = 0;
  const go = (left: IdleDeadline) => {
    while (due.length && left.timeRemaining() > 4) { const m = due.pop()!; if (!sorted(m)) sort(m); }
    id = due.length ? window.requestIdleCallback(go) : 0;
  };
  id = window.requestIdleCallback(go);
  return () => { if (id) window.cancelIdleCallback(id); };
}
