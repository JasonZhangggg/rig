// The studio every 3D view's metal and plastic reflect, the lights that go with it, and what brings a view back after
// the browser or graphics driver throws its picture away.
import * as THREE from "three";

/**
 * A photo studio, baked once into a texture for scene.environment: a dim sweep (lighter overhead, dark underfoot), one
 * big softbox overhead, a strip high behind, tall strips behind on both sides, cool cards low in front and a broad
 * white card behind the camera. Being
 * large and soft, they lay long satin highlights along every chamfer and rounded edge, and give black plastic a gradient
 * to show its form, without a sharp reflection anywhere. It's all only needed to bake it, so it's freed straight after.
 * Drawing with it costs the same as with any other baked room.
 */
export function bakeRoom(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  const geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [];
  // The sweep: a sphere shaded top to bottom.
  const sky = new THREE.SphereGeometry(30, 32, 16);
  const pos = sky.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 30;
    // Brighter overhead than at the horizon, dark underfoot: light from above, a darker floor, as under a studio's lights.
    const v = y > 0 ? STUDIO.horizon + (STUDIO.top - STUDIO.horizon) * Math.pow(y, 0.8) : STUDIO.horizon - (STUDIO.horizon - STUDIO.floor) * Math.pow(-y, 0.6);
    col.set([v, v, v * 1.02], i * 3);
  }
  sky.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  room.add(new THREE.Mesh(sky, skyMat));
  geos.push(sky); mats.push(skyMat);
  /** A glowing panel of w x h at p, facing the middle of the room. */
  const panel = (w: number, h: number, p: [number, number, number], glow: number, tint = 0xffffff) => {
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({ color: tint, side: THREE.DoubleSide });
    m.color.multiplyScalar(glow);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...p);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
    geos.push(g); mats.push(m);
  };
  // The same on the left as on the right, since a view may be lit from either side (aimRig).
  panel(11, 4.6, [0, 15, 4], STUDIO.key);            // the big softbox overhead, a little to the front
  panel(18, 2.4, [0, 9, -13], STUDIO.strip * 0.7);  // a long strip high behind: a line along top edges
  panel(16, 6, [0, 4, 15], STUDIO.bounce);           // a broad white card behind the camera: front faces of metal stay bright
  // A long strip high in front, over the camera: an edge between a top and the face toward the camera mirrors it, so
  // chamfers and rounded edges carry a line of satin light that the faces either side don't.
  panel(22, 2.2, [0, 12.5, 8], STUDIO.chamfer);
  for (const sx of [-1, 1]) {
    panel(1.5, 11, [sx * 13, 5, -6], STUDIO.strip); // tall strips behind on each side: the rim along the far edges
    // Tall soft lights beside the camera: a long upright gleam on round metal and polished faces.
    panel(2.2, 9, [sx * 8.5, 5.5, 12], STUDIO.side);
    panel(6, 4, [sx * 11, 2.5, 9], STUDIO.fill, 0xf1f4ff); // cool cards low in front: fill
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(room, 0.012).texture;
  pmrem.dispose();
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  return texture;
}
/** How bright the studio's sweep and panels are (linear; white paper under the key is about 1). */
export const STUDIO = { top: 0.4, horizon: 0.2, floor: 0.04, key: 7, strip: 6, side: 4, fill: 1.0, bounce: 0.45, chamfer: 9 };

/**
 * How every 3D view turns light into colour on screen. A white case and black parts share one picture, and a film curve
 * (ACES, before) deepened the blacks and burned out the whites: the case's inside went flat white while the board and
 * radiator went flat black. Here everything up to a bright grey is drawn as lit, and only what's brighter is eased toward
 * white without ever reaching it, so white panels keep their shading and black plastic keeps its shape. The eased part
 * goes by the brightest channel, so a colour stays the colour it is.
 */
export const TONE = `vec3 CustomToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	float peak = max( color.r, max( color.g, color.b ) );
	const float knee = 0.6, room = 1.0 - knee;
	if ( peak <= knee ) return color;
	float eased = 1.0 - room * room / ( peak + room - knee );
	return color * ( eased / peak );
}`;
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\([^}]*\}/, TONE);

/** Sets a view's renderer up the way every 3D view draws: the tone curve above and sRGB out. */
export function drawAsRig(renderer: THREE.WebGLRenderer, exposure = 1) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = exposure;
}

/** The lights of every 3D view of a part or the PC, matched to the studio above. */
export interface Rig {
  /** Sky over ground: what reaches the faces turned away from every other light. */
  hemi: THREE.HemisphereLight;
  /** The softbox: the one light that casts shadows. */
  key: THREE.DirectionalLight;
  /** From behind on the far side, so silhouettes stand off the backdrop. */
  rim: THREE.DirectionalLight;
  /** Low and cool from the front on the far side, so the side away from the key never goes flat black. */
  fill: THREE.DirectionalLight;
}

export interface RigLevels { hemi: number; key: number; rim: number; fill?: number; rimColor?: string }

/** The light rig, added to `scene`. Its strengths come from a theme (setRig). */
export function lightRig(scene: THREE.Scene): Rig {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x5c5f66, 0.4);
  const key = new THREE.DirectionalLight(0xfffefb, 2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0xffffff, 0.6);
  const fill = new THREE.DirectionalLight(0xf1f4ff, 0.35);
  scene.add(hemi, key, key.target, rim, rim.target, fill, fill.target);
  const rig = { hemi, key, rim, fill };
  aimRig(rig, 1, new THREE.Sphere(new THREE.Vector3(), 8));
  return rig;
}

/** Sets the lights' strengths from a theme. */
export function setRig(rig: Rig, th: RigLevels) {
  rig.hemi.intensity = th.hemi; rig.key.intensity = th.key; rig.rim.intensity = th.rim; rig.fill.intensity = th.fill ?? 0.35;
  rig.rim.color.set(th.rimColor ?? "#ffffff");
}

/** Where the key comes from (x toward the camera's side, y up, z toward the camera): more from the side than the front. */
export const KEY_FROM = [7, 13, 3.5] as const;

/**
 * Points the lights at what's on the stage, the key from the camera's side (`side`, +1 or -1 along x), and fits the
 * key's shadow to it, so the shadow map's detail is spent on the parts and not on empty floor: parts then cast crisp,
 * soft-edged shadows on the board and the case's floor. Shadows are drawn only when parts move, so this costs nothing
 * per frame.
 */
export function aimRig(rig: Rig, side: number, on: THREE.Sphere, from: readonly [number, number, number] = KEY_FROM) {
  const c = on.center, r = Math.max(on.radius, 0.5);
  // More from the side the camera sees than from the front, so the two faces of a box seen at an angle part in tone.
  // High, so tops part from sides as clearly as the two sides part from each other.
  const dir = new THREE.Vector3(from[0] * side, from[1], from[2]).normalize();
  rig.key.target.position.copy(c);
  rig.key.position.copy(c).addScaledVector(dir, r + 6);
  rig.key.target.updateMatrixWorld();
  const cam = rig.key.shadow.camera;
  cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
  // Deep enough for a view that moves the key further off (the flat-lay).
  cam.near = 0.5; cam.far = 2 * r + 30;
  cam.updateProjectionMatrix();
  rig.rim.position.set(c.x - 7 * side, c.y + 6, c.z + 0.5);
  rig.rim.target.position.copy(c); rig.rim.target.updateMatrixWorld();
  rig.fill.position.set(c.x - 7 * side, c.y + 3, c.z + 6);
  rig.fill.target.position.copy(c); rig.fill.target.updateMatrixWorld();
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
