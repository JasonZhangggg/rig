// The soft room that every 3D view's metal and plastic reflect, and what brings a view back after the browser or
// graphics driver throws its picture away.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** Bakes the room into a texture for scene.environment. The room is only needed to bake it, so it and the baking buffers are freed straight after. */
export function bakeRoom(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const texture = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  return texture;
}

/**
 * Sleep and wake, a driver update or too many 3D pages at once can make the browser drop a view's graphics context.
 * three.js sets itself up again when the context comes back, but the baked room and shadows lived only on the graphics
 * card, and the views draw only when something changes, so without this the view stays blank or flat until it's touched.
 * Returns a function that stops listening.
 */
export function redrawOnRestore(renderer: THREE.WebGLRenderer, scene: THREE.Scene, redraw: () => void): () => void {
  const restored = () => {
    scene.environment?.dispose();
    scene.environment = bakeRoom(renderer);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  };
  const canvas = renderer.domElement;
  canvas.addEventListener("webglcontextrestored", restored);
  return () => canvas.removeEventListener("webglcontextrestored", restored);
}
