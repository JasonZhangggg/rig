import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CoolerShape, GpuShape } from "@rig/core";
import { makeCooler, makeGpu, openUp, plainFan, type Kit } from "../src/parts3d";
import { mergeStatic } from "../src/merge3d";

// The 3D PC joins each part's pieces that never move on their own into a few shapes, so it draws a frame in about half
// as many steps. Nothing you see or do with a part may change: it sits where it did, the pointer still picks it, its
// fans still turn and the pieces that move aside when it's shown alone still move.

const tuf: GpuShape = { model: "ASUS TUF RTX 4070 SUPER OC", source: "catalog", length: 301, height: 139, thick: 63, fans: 3, fanMm: 92, shroud: "#3a3c40", backplate: true, look: "tuf" };
const d15: CoolerShape = { model: "Noctua NH-D15", source: "catalog", kind: "dual-tower", height: 165, fanMm: 140, color: "#c8ccd1", fanColor: "#d9c4a3", look: "nh-d15" };

/** A part built as the 3D PC builds it: one material per look, every mesh pickable and named for its part. */
function built(make: (kit: Kit) => THREE.Object3D) {
  const rotors: THREE.Object3D[] = [];
  const kit: Kit = {
    M: (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: (o?.op ?? 1) < 1, opacity: o?.op ?? 1 }),
    spin: (r) => rotors.push(r), accent: "#ffffff",
  };
  const part = make(kit);
  const pickable = new Set<THREE.Object3D>();
  part.traverse((o) => { if (o instanceof THREE.Mesh) { o.userData.part = "it"; if ((o.material as THREE.Material).visible) pickable.add(o); } });
  return { part, rotors, pickable };
}

const meshes = (o: THREE.Object3D) => { let n = 0; o.traverse((m) => { if (m instanceof THREE.Mesh) n++; }); return n; };
const box = (o: THREE.Object3D) => (o.updateMatrixWorld(true), new THREE.Box3().setFromObject(o, true));

describe("a part's still pieces joined into a few shapes", () => {
  it("draws a tower cooler in far fewer pieces, in the same place", () => {
    const { part, rotors, pickable } = built((kit) => makeCooler(kit, d15, plainFan("#222222")).head);
    const before = meshes(part), was = box(part);
    mergeStatic(part, new Set(rotors), pickable);
    // The cooler already joins each fan's frame, struts, pads and clips itself, so the merge has fewer pieces left to join.
    expect(meshes(part)).toBeLessThan(before * 0.75);
    const now = box(part);
    for (const k of ["x", "y", "z"] as const) {
      expect(now.min[k]).toBeCloseTo(was.min[k], 4);
      expect(now.max[k]).toBeCloseTo(was.max[k], 4);
    }
  });

  it("still lets the pointer pick the card anywhere on its face", () => {
    const { part, rotors, pickable } = built((kit) => makeGpu(kit, tuf));
    const b = box(part), c = b.getCenter(new THREE.Vector3());
    const shoot = () => {
      const ray = new THREE.Raycaster(new THREE.Vector3(c.x, c.y, b.max.z + 5), new THREE.Vector3(0, 0, -1));
      return ray.intersectObjects([...pickable], false)[0];
    };
    const hitBefore = shoot();
    expect(hitBefore).toBeDefined();
    mergeStatic(part, new Set(rotors), pickable);
    // Every pickable shape is still in the card, and the ray still lands on the card where it did.
    for (const o of pickable) { let p: THREE.Object3D | null = o; while (p && p !== part) p = p.parent; expect(p).toBe(part); }
    const hit = shoot();
    expect(hit).toBeDefined();
    expect(hit.object.userData.part).toBe("it");
    expect(hit.distance).toBeCloseTo(hitBefore.distance, 4);
  });

  it("leaves a fan's blades turning on their own", () => {
    const { part, rotors, pickable } = built((kit) => makeCooler(kit, d15, plainFan("#222222")).head);
    mergeStatic(part, new Set(rotors), pickable);
    expect(rotors.length).toBeGreaterThan(0);
    for (const r of rotors) {
      let inPart = false;
      for (let p: THREE.Object3D | null = r; p; p = p.parent) if (p === part) inPart = true;
      expect(inPart).toBe(true);
      // Turning the rotor turns its blades.
      let blade: THREE.Mesh | null = null;
      r.traverse((o) => { if (!blade && o instanceof THREE.Mesh && o !== r) blade = o; });
      expect(blade).not.toBeNull();
      const tip = () => { part.updateMatrixWorld(true); const b = blade! as THREE.Mesh; const v = new THREE.Vector3().fromBufferAttribute(b.geometry.getAttribute("position") as THREE.BufferAttribute, b.geometry.getAttribute("position").count - 1); return v.applyMatrix4(b.matrixWorld); };
      const was = tip();
      r.rotation.z += 0.7;
      expect(tip().distanceTo(was)).toBeGreaterThan(0.01);
    }
  });

  it("still lifts a tower cooler's fans off its fins, each as one", () => {
    const { part, rotors, pickable } = built((kit) => makeCooler(kit, d15, plainFan("#222222")).head);
    mergeStatic(part, new Set(rotors), pickable);
    const units: THREE.Object3D[] = [];
    part.traverse((o) => { if (o.userData.open) units.push(o); });
    expect(units.length).toBeGreaterThan(0);
    const shut = units.map((u) => box(u));
    openUp(part, 1);
    units.forEach((u, i) => {
      const by = u.userData.open as [number, number, number];
      const open = box(u);
      expect(open.min.x - shut[i].min.x).toBeCloseTo(by[0], 4);
      expect(open.min.y - shut[i].min.y).toBeCloseTo(by[1], 4);
      expect(open.min.z - shut[i].min.z).toBeCloseTo(by[2], 4);
    });
  });
});
