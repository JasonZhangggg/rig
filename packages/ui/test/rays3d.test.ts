// A ray through the sorted shapes finds the same triangle three.js finds by trying every one, whatever the shape, the way
// it's turned, or which of its sides show.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { blocked, firstHit, sort } from "../src/rays3d";

/** Numbers that look random and are the same every time. */
function dice(seed = 1) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

function pile() {
  const r = dice(7), sides = [THREE.FrontSide, THREE.DoubleSide, THREE.BackSide], out: THREE.Mesh[] = [];
  const shapes = [new THREE.TorusKnotGeometry(0.6, 0.2, 120, 12), new THREE.BoxGeometry(1, 0.1, 2), new THREE.PlaneGeometry(1.4, 1.1), new THREE.SphereGeometry(0.5, 24, 16).toNonIndexed(), new THREE.RingGeometry(0.2, 0.7, 40), new THREE.CylinderGeometry(0.3, 0.5, 1, 30, 4, true)];
  const root = new THREE.Group();
  for (let i = 0; i < 24; i++) {
    const g = shapes[i % shapes.length], mat = new THREE.MeshBasicMaterial({ side: sides[i % 3] });
    const m = i % 6 === 5 ? new THREE.InstancedMesh(g, mat, 5) : new THREE.Mesh(g, mat);
    m.position.set(r() * 6 - 3, r() * 6 - 3, r() * 6 - 3);
    m.rotation.set(r() * 6, r() * 6, r() * 6);
    // Stretched, and some of them mirrored.
    m.scale.set(0.5 + r(), 0.5 + r(), (0.5 + r()) * (i % 4 === 3 ? -1 : 1));
    if (m instanceof THREE.InstancedMesh) for (let k = 0; k < 5; k++) m.setMatrixAt(k, new THREE.Matrix4().makeTranslation(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1));
    root.add(m); out.push(m);
  }
  root.updateMatrixWorld(true);
  return out;
}

describe("rays through the 3D PC", () => {
  it("meet what three.js's own rays meet, as far away", () => {
    const meshes = pile(), r = dice(99), ray = new THREE.Raycaster();
    let met = 0;
    for (let i = 0; i < 1500; i++) {
      const from = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).setLength(8), to = new THREE.Vector3(r() * 5 - 2.5, r() * 5 - 2.5, r() * 5 - 2.5);
      ray.set(from, to.sub(from).normalize());
      const real = ray.intersectObjects(meshes, false)[0], mine = firstHit(meshes, ray.ray);
      expect(!!mine, `ray ${i}`).toBe(!!real);
      if (!real || !mine) continue;
      met++;
      expect(mine.distance).toBeCloseTo(real.distance, 4);
      expect(mine.point.distanceTo(real.point)).toBeLessThan(1e-3);
      expect(mine.object).toBe(real.object);
      expect(mine.instanceId).toBe(real.instanceId);
      // Something's in the way of anywhere behind it, and nothing of anywhere in front.
      for (const m of meshes) sort(m);
      expect(blocked(meshes, ray.ray, real.distance + 0.01, () => true)).toBe(true);
      expect(blocked(meshes, ray.ray, real.distance - 0.01, () => true)).toBe(false);
    }
    expect(met).toBeGreaterThan(300);
  });

  it("go through what they're told to pass", () => {
    const meshes = [0, 1].map((i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()); m.position.z = -i * 3; m.updateMatrixWorld(); return m; });
    const ray = new THREE.Ray(new THREE.Vector3(0.1, 0.1, 5), new THREE.Vector3(0, 0, -1));
    expect(firstHit(meshes, ray)!.object).toBe(meshes[0]);
    expect(firstHit(meshes, ray, (m) => m !== meshes[0])!.object).toBe(meshes[1]);
  });

  it("sort at most one shape for a frame, and say so until they know", () => {
    const meshes = [0, 1, 2].map((i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ side: THREE.BackSide })); m.position.z = -i * 3; m.updateMatrixWorld(); return m; });
    const ray = new THREE.Ray(new THREE.Vector3(3, 0.1, 5), new THREE.Vector3(-0.45, 0, -0.9).normalize());
    let asked = 0, answer: boolean | undefined;
    while ((answer = blocked(meshes, ray, 50, () => true)) === undefined) expect(++asked).toBeLessThan(4);
    expect(answer).toBe(true);
  });

  it("find a whole PC's worth of triangles in well under a frame", () => {
    const big = new THREE.Mesh(new THREE.TorusKnotGeometry(1.4, 0.4, 1200, 120), new THREE.MeshBasicMaterial());
    big.updateMatrixWorld();
    sort(big);
    const r = dice(3), ray = new THREE.Ray();
    const t = performance.now();
    for (let i = 0; i < 300; i++) { ray.origin.set(0, 0, 8); ray.direction.set((r() - 0.5) * 0.5, (r() - 0.5) * 0.5, -1).normalize(); firstHit([big], ray); }
    // 288,000 triangles: one of three.js's rays takes about as long as these 300 together.
    expect((performance.now() - t) / 300).toBeLessThan(1);
  });
});
