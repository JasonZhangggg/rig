import * as THREE from "three";

/** The two tones of the tabletop a 3D view stands on: its top and its front edge. */
export interface TableTones { top: string; edge: string }

/**
 * A tabletop for a 3D view: a slab whose top is one flat tone and whose sides are another, unlit, so it reads as a
 * plane seen a little from above with a front edge, and never shades into a gradient. `up` is the axis its top faces
 * in the space it's added to.
 */
export function makeTable(up: "y" | "z") {
  const top = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const edge = new THREE.MeshBasicMaterial({ color: 0xe8e8ed, toneMapped: false });
  // BoxGeometry's faces: +x, -x, +y, -y, +z, -z.
  const faces = up === "y" ? [edge, edge, top, edge, edge, edge] : [edge, edge, edge, edge, top, edge];
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), faces);
  mesh.renderOrder = -2;
  mesh.visible = false;
  return {
    mesh,
    setTones(t: TableTones | undefined) {
      mesh.visible = !!t;
      if (t) { top.color.set(t.top); edge.color.set(t.edge); }
    },
    dispose() { mesh.geometry.dispose(); top.dispose(); edge.dispose(); },
  };
}
