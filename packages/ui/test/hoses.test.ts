// A liquid cooler's hoses run from the pump to the radiator in plain view behind the glass, so they may not pass through each
// other or through the memory beside the socket, whatever the case, the cooler and the memory's height.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { resolveBuild, type BuildInput } from "@rig/core";
import { makeCooler, mm, plainFan, radiatorHoseEnds, sleevedHose, type Kit } from "../src/parts3d";
import { radiatorMount } from "../src/scene";

const kit: Kit = { M: () => new THREE.MeshBasicMaterial(), accent: "#ffffff" };
const gpu = { name: "NVIDIA GeForce RTX 3070" };
const builds: Record<string, BuildInput> = {
  "an unnamed cooler in a typical case": { gpu, cooler: { liquid: true } },
  "an unnamed cooler in a Lian Li O11": { gpu, cooler: { liquid: true }, picks: { case: "lianli-o11-evo" } },
  "a Kraken 280 behind an NZXT H5's front": { gpu, cooler: { name: "NZXT Kraken 280", liquid: true }, picks: { case: "nzxt-h5-flow" } },
  "a Corsair H100i behind the front": { gpu, cooler: { name: "Corsair H100i", liquid: true } },
  "an Arctic Liquid Freezer III 360": { gpu, picks: { cooler: "arctic-lf3-360" } },
};
/** Points close together all over a hose's sleeve. */
function skin(hose: THREE.Object3D) {
  let most: THREE.BufferAttribute | undefined;
  hose.traverse((o) => { if (o instanceof THREE.Mesh) { const p = o.geometry.attributes.position; if (!most || p.count > most.count) most = p; } });
  return Array.from({ length: most!.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(most!, i));
}

describe("a liquid cooler's hoses", () => {
  for (const [name, input] of Object.entries(builds)) for (const tall of [34, 57]) {
    it(`clear each other and ${tall} mm memory: ${name}`, () => {
      const b = resolveBuild(input), memory = mm(tall) + 0.04;
      const socket = b.board.items.find((i) => i.id === "socket")!;
      const at = new THREE.Vector3(mm(socket.u + socket.w / 2), -mm(socket.v + socket.h / 2), 0);
      const cooler = makeCooler(kit, b.cooler, plainFan("#222222"), memory);
      const mount = radiatorMount(b.case, b.cooler, { surf: mm(b.case.w) / 2 - 0.3, yTop: mm(b.case.h) - 0.5, shroud: 1 }, mm(b.board.w));
      const place = new THREE.Object3D();
      place.position.set(...mount.at);
      place.rotation.set(0, mount.where === "top" ? Math.PI : 0, mount.turn);
      place.updateMatrix();
      const ends = radiatorHoseEnds(b.cooler).map((e) => ({ at: e.at.clone().applyMatrix4(place.matrix), dir: e.dir.clone().transformDirection(place.matrix) }));
      const [one, two] = cooler.hoses!.map((h, i) => skin(sleevedHose(kit, { at: h.at.clone().add(at), dir: h.dir }, ends[i])));
      let apart = Infinity;
      for (const p of one) for (const q of two) apart = Math.min(apart, p.distanceToSquared(q));
      expect(Math.sqrt(apart)).toBeGreaterThan(0.01);
      const sticks = b.board.items.filter((i) => i.kind === "dimm" && b.memory.slots.includes(i.name));
      expect(sticks.length).toBeGreaterThan(0);
      for (const s of sticks) for (const p of [...one, ...two]) {
        const over = Math.abs(p.x - mm(s.u + s.w / 2)) < 0.04 && p.y < -mm(s.v) && p.y > -mm(s.v + s.h);
        if (over) expect(p.z).toBeGreaterThan(memory);
      }
    });
  }
});
