import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { resolveBuild } from "@rig/core";
import { makeBoard, type BoardNode } from "../src/board3d";
import { cpuLid } from "../src/drives3d";
import { realMaterial } from "../src/parts3d";

const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const build = () => {
  const b = makeBoard({ M: (c, o) => realMaterial(c, o), accent: "#ffffff" }, board, { pins: true, ppm: 8 });
  b.group.updateMatrixWorld(true);
  return b;
};
const meshes = (o: THREE.Object3D) => { const out: THREE.Mesh[] = []; o.traverse((m) => { if (m instanceof THREE.Mesh) out.push(m); }); return out; };

// Where each drawn pin sits, as "x,y,z" in the board's frame, with how many times it's drawn.
function drawnPins(n: BoardNode) {
  n.group.updateMatrixWorld(true);
  const at = new Map<string, number>(), m = new THREE.Matrix4(), p = new THREE.Vector3();
  for (const mesh of n.pins!.meshes) for (let k = 0; k < mesh.count; k++) {
    mesh.getMatrixAt(k, m);
    p.setFromMatrixPosition(m).applyMatrix4(mesh.matrixWorld);
    const key = p.toArray().map((v) => v.toFixed(4)).join(",");
    at.set(key, (at.get(key) ?? 0) + 1);
  }
  return at;
}
const fp = (b: ReturnType<typeof build>) => b.nodes.find((n) => n.item.id === "fp")!;

describe("board header pins", () => {
  it("draws each header's pins in one draw call, every pin where it belongs", () => {
    const b = build();
    const headers = b.nodes.filter((n) => n.pins);
    expect(headers.length).toBeGreaterThan(5);
    for (const n of headers) {
      expect(meshes(n.group).filter((m) => m.geometry === n.pins!.meshes[0].geometry)).toHaveLength(1);
      const present = n.pinAt.filter((_, i) => n.pins!.present[i]);
      const drawn = drawnPins(n);
      expect([...drawn.values()].every((c) => c === 1)).toBe(true);
      expect(drawn.size).toBe(present.length);
      for (const p of present) expect(drawn.has(p.clone().applyMatrix4(n.group.matrixWorld).toArray().map((v) => v.toFixed(4)).join(","))).toBe(true);
      expect(n.pins!.meshes[0].castShadow).toBe(true);
    }
  });

  it("finds the pin under a ray straight down onto it", () => {
    const b = build(), n = fp(b), ray = new THREE.Raycaster();
    for (const i of [0, 3, n.pinAt.length - 1].filter((i) => n.pins!.present[i])) {
      const top = n.pins!.worldPos(i, new THREE.Vector3());
      ray.set(top.clone().setZ(top.z + 1), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(b.group, true).find((h) => h.object.userData.id);
      expect(hit?.object.userData.id).toBe("fp");
      expect(n.pins!.pinOf(hit!)).toBe(i);
    }
  });

  it("paints runs of pins in their own color and puts them back, each pin still drawn once in place", () => {
    const b = build(), n = fp(b), before = drawnPins(n);
    const red = realMaterial("#ff0000"), blue = realMaterial("#0000ff");
    n.pins!.paint([{ pins: [0, 1], material: red }, { pins: [2], material: blue }]);
    expect(drawnPins(n)).toEqual(before);
    const byMat = (m: THREE.Material) => n.pins!.meshes.filter((x) => x.material === m).reduce((s, x) => s + x.count, 0);
    expect(byMat(red)).toBe(2);
    expect(byMat(blue)).toBe(1);
    b.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), top = n.pins!.worldPos(2, new THREE.Vector3());
    ray.set(top.clone().setZ(top.z + 1), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(b.group, true).find((h) => h.object.userData.id)!;
    expect((hit.object as THREE.Mesh).material).toBe(blue);
    expect(n.pins!.pinOf(hit)).toBe(2);
    n.pins!.unpaint();
    expect(n.pins!.meshes).toHaveLength(1);
    expect(drawnPins(n)).toEqual(before);
  });

  it("grows one pin without moving the others", () => {
    const b = build(), n = fp(b), m = new THREE.Matrix4(), s = new THREE.Vector3();
    n.pins!.setScale(1, 1.5, 1.5, 1.2);
    const base = n.pins!.meshes[0];
    const scales = Array.from({ length: base.count }, (_, k) => { base.getMatrixAt(k, m); return s.setFromMatrixScale(m).x; });
    expect(scales.filter((x) => x > 1.4)).toHaveLength(1);
    expect(drawnPins(n).size).toBe(n.pins!.present.filter(Boolean).length);
  });
});

// An i7-9700's board was drawn with an AMD Ryzen in its socket.
describe("the processor in the board's socket", () => {
  it("carries the PC's own chip's name, and none when Rig can't tell", () => {
    expect(cpuLid("Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz")).toEqual({ lines: ["INTEL", "CORE I7-9700"], notched: false });
    expect(cpuLid("Intel(R) Core(TM) Ultra 7 265K")).toEqual({ lines: ["INTEL", "CORE ULTRA 7 265K"], notched: false });
    expect(cpuLid("AMD Ryzen 7 7800X3D 8-Core Processor")).toEqual({ lines: ["RYZEN", "7 7800X3D"], notched: true });
    expect(cpuLid("AMD Ryzen 5 5600X 6-Core Processor")).toEqual({ lines: ["RYZEN", "5 5600X"], notched: false });
    for (const unknown of [undefined, "", "Processor"]) expect(cpuLid(unknown)).toEqual({ lines: [], notched: false });
  });
});
