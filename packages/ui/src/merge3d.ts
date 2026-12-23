import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Joins a part's pieces that never move on their own into one shape per look, so the 3D PC draws a part in a few draw
 * calls instead of one for every screw, label and fin. A part still moves, fades and lights up as a whole.
 *
 * A piece that moves aside when the part opens up is joined up the same way inside itself, so it still moves as one, and
 * so is a fan's rotor, which turns on its own: its hub and blades become one shape that turns.
 * Left as they are: see-through pieces (drawn back to front), pieces many times over (already one draw call), pieces with children or
 * anything noted on them, and mirrored pieces (baking a mirror in would turn them inside out).
 *
 * pickable holds the meshes the pointer can pick; joined pieces leave it, and the shape they make joins it. notes are the
 * keys a piece may carry in its userData and still be joined, because nothing reads them from the joined shape.
 */
export function mergeStatic(part: THREE.Object3D, moving: Set<THREE.Object3D>, pickable?: Set<THREE.Object3D>, notes: string[] = []) {
  const ok = new Set(["noShadow", "part", ...notes]);
  part.updateMatrixWorld(true);
  const groups = new Map<string, { root: THREE.Object3D; list: THREE.Mesh[] }>();
  const users = new Map<THREE.BufferGeometry, number>();
  const matUsers = new Map<THREE.Material, number>();
  moving = new Set(moving);
  part.traverse((o) => { if (o.userData.rotor) moving.add(o.userData.rotor); });
  part.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    users.set(o.geometry, (users.get(o.geometry) ?? 0) + 1);
    for (const m of [o.material].flat()) matUsers.set(m, (matUsers.get(m) ?? 0) + 1);
    const root = o === part || o.userData.open ? null : rootOf(o, part, moving, ok);
    if (!root) return;
    const key = `${root.uuid}|${lookOf(o.material as THREE.Material)}|${o.castShadow}|${o.receiveShadow}|${!!o.userData.noShadow}|${pickable?.has(o) ?? false}|${shapeOf(o.geometry)}`;
    const g = groups.get(key);
    if (g) g.list.push(o); else groups.set(key, { root, list: [o] });
  });
  let joined = 0;
  for (const { root, list } of groups.values()) {
    if (list.length < 2) continue;
    const toRoot = root.matrixWorld.clone().invert();
    const geos = list.map((o) => {
      const g = o.geometry.clone();
      g.clearGroups();
      return g.applyMatrix4(toRoot.clone().multiply(o.matrixWorld));
    });
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const first = list[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    if (first.userData.noShadow) mesh.userData.noShadow = true;
    if (first.userData.part) mesh.userData.part = first.userData.part;
    for (const o of list) {
      o.parent!.remove(o);
      if (pickable?.delete(o)) pickable.add(mesh);
      const n = users.get(o.geometry)! - 1;
      users.set(o.geometry, n);
      if (!n) o.geometry.dispose();
      const m = o.material as THREE.Material;
      const k = matUsers.get(m)! - 1;
      matUsers.set(m, k);
      if (!k && m !== first.material && !m.userData.shared) m.dispose();
    }
    root.add(mesh);
    joined += list.length - 1;
  }
  return joined;
}

/**
 * Sets each face of what's inside a case back by as much as its own depth changes over a pixel. A face seen edge on is a
 * sliver whose depth runs off steeply, and dots of it could land in front of the solid panel it's behind; set back like
 * this it goes well behind, and a face seen square doesn't move.
 */
export function setBack(m: THREE.Material) {
  if (m.polygonOffset) return;
  m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 0;
}

/** What a piece that never moves on its own moves with: the part, or the nearest piece above it that moves by itself (a
 *  rotor, or a piece that moves aside when the part opens up). Null for a piece that can't be joined. */
function rootOf(o: THREE.Mesh, part: THREE.Object3D, moving: Set<THREE.Object3D>, ok: Set<string>): THREE.Object3D | null {
  if (o instanceof THREE.InstancedMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || o.children.length) return null;
  if (Object.keys(o.userData).some((k) => !ok.has(k))) return null;
  const m = o.material;
  if (Array.isArray(m) || m.visible === false || m.transparent || m.opacity < 1) return null;
  if (Object.keys(o.geometry.morphAttributes).length || !o.geometry.attributes.position) return null;
  if (o.matrixWorld.determinant() <= 0) return null;
  let root: THREE.Object3D | null = null;
  for (let p: THREE.Object3D | null = o; p && p !== part; p = p.parent) {
    if (!p.visible || (p === o && moving.has(p))) return null;
    if (!root && p !== o && (p.userData.open || moving.has(p))) root = p;
  }
  return root ?? part;
}

/** Everything about a material that shows, so two made alike count as one look. */
function lookOf(m: THREE.Material) {
  const out: string[] = [m.type];
  for (const [k, v] of Object.entries(m)) {
    if (k === "uuid" || k === "id" || k === "name" || k === "version" || k === "userData" || k.startsWith("_") || typeof v === "function") continue;
    out.push(k + "=" + valueOf(v));
  }
  const u = m.userData ?? {};
  out.push("ud=" + JSON.stringify({ glow: u.glow, cutout: u.cutout, outline: u.outlineParameters }));
  return out.join(";");
}

function valueOf(v: unknown): string {
  if (v === null || v === undefined) return String(v);
  if (v instanceof THREE.Color) return v.getHexString();
  if (v instanceof THREE.Texture) return v.uuid;
  if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Euler) return v.toArray().join(",");
  if (typeof v === "object") { try { return JSON.stringify(v); } catch { return "?"; } }
  return String(v);
}

function shapeOf(g: THREE.BufferGeometry) {
  return (g.index ? "i" : "n") + Object.entries(g.attributes).map(([n, a]) => `${n}:${a.itemSize}:${a.normalized}:${(a as THREE.BufferAttribute).array?.constructor.name}`).sort().join(",");
}
