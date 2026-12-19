import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { gpus, type GpuShape } from "@rig/core";
import { makeGpu, type Kit } from "../src/parts3d";

// Rig places a graphics card in its slot and checks what it clears from the card's own length, height and thickness, so
// however much detail the card is drawn with, it has to stay inside those: nothing past the fan face, the far end or the
// top edge. Only the slot bracket reaches past them, as a real one does, and the gold fingers go down into the slot.

const kit: Kit = { M: (c) => new THREE.MeshBasicMaterial({ color: c }), spin: () => {}, accent: "#ffffff" };
const plain: GpuShape = { model: "A card", source: "catalog", length: 240, height: 115, thick: 42, fans: 2, fanMm: 90, shroud: "#333333", backplate: true };
const cards: GpuShape[] = [...Object.values(gpus).map(({ chip: _c, maker: _m, subsys: _s, ...g }) => ({ ...g, source: "catalog" as const })), plain];

describe("a graphics card drawn within its own size", () => {
  for (const s of cards) {
    it(`keeps the ${s.model} inside its length, height and thickness`, () => {
      const card = makeGpu(kit, s);
      card.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(card, true);
      // The card without its bracket, which covers every slot the card fills
      const body = new THREE.Box3();
      card.traverse((o) => { if (o instanceof THREE.Mesh) { const m = new THREE.Box3().setFromObject(o, true); if (m.max.x > 0.001) body.union(m); } });
      const L = s.length / 100, T = s.thick / 100, H = s.height / 100, e = 1e-4;
      expect(body.min.y).toBeGreaterThanOrEqual(-T - e);
      expect(b.max.x).toBeLessThanOrEqual(L + e);
      expect(b.max.z).toBeLessThanOrEqual(Math.max(H + 0.003, 1.2 + e));
      // The bracket: just behind the card's start, and no further out than a slot cover's top
      expect(b.min.x).toBeGreaterThanOrEqual(-0.015 - e);
      expect(b.max.y).toBeLessThanOrEqual(0.04 + e);
      expect(b.min.z).toBeGreaterThanOrEqual(-0.07 - e);
    });
  }
});
