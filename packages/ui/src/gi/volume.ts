// The light inside the 3D PC as its materials read it (bake.ts works it out): two small 3D pictures over the case's
// inside, one of how much light is at each point and one of which way it comes from, and a flat one of the shadow on
// the floor. Until the first bake comes back, a plain guess stands in: brighter toward the glass.
import * as THREE from "three";
import type { Baked, BakeJob, FloorSpec, Grid, Sky, Soup } from "./bake";

/** What every material that takes the baked light shares. The PC view sets it while it draws (scene.ts). */
export const GI = {
  giLight: { value: null as THREE.Data3DTexture | null }, giLean: { value: null as THREE.Data3DTexture | null },
  giMin: { value: new THREE.Vector3() }, giMax: { value: new THREE.Vector3() }, giSize: { value: new THREE.Vector3(1, 1, 1) },
  /** The faces of the walls from inside: only what's between them takes this light. */
  giBoxMin: { value: new THREE.Vector3() }, giBoxMax: { value: new THREE.Vector3() },
  /** 0 is lit by the open studio, 1 by the case's own light. */
  giAmount: { value: 0 }, giGain: { value: 1 },
};
const empty = (() => { const t = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1); t.type = THREE.HalfFloatType; t.needsUpdate = true; return t; })();
GI.giLight.value = GI.giLean.value = empty;

const half = THREE.DataUtils.toHalfFloat;
function picture(data: Float32Array, n: Grid["n"]) {
  const h = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) h[i] = half(Math.max(-60000, Math.min(60000, data[i])));
  const t = new THREE.Data3DTexture(h, ...n);
  t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 2;
  t.needsUpdate = true;
  return t;
}

export interface LightVolume { light: THREE.Data3DTexture; lean: THREE.Data3DTexture; grid: Grid }
export const volumeOf = (b: Pick<Baked, "light" | "lean">, grid: Grid): LightVolume => ({ light: picture(b.light, grid.n), lean: picture(b.lean, grid.n), grid });

/** A stand-in until the bake is back: light coming in through the glass (-x), dimmer away from it. */
export function guess(grid: Grid, sky: Sky): LightVolume {
  const n: Grid["n"] = [4, 4, 4], light = new Float32Array(256), lean = new Float32Array(256);
  for (let i = 0; i < 64; i++) {
    const x = (i % 4) / 3, y = (Math.floor(i / 4) % 4) / 3, v = sky.side * (0.85 - 0.4 * x) * (0.7 + 0.3 * y);
    light.set([v, v, v, 0.4], i * 4); lean.set([-0.4 * v, 0.2 * v, 0.05 * v, 0], i * 4);
  }
  return volumeOf({ light, lean }, { ...grid, n });
}

/** The floor's shadow as an alpha picture, faded out before its edge. */
export function floorPicture(v: Float32Array, f: FloorSpec) {
  const d = new Uint8Array(f.nx * f.nz * 4);
  for (let j = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++) {
    const a = Math.hypot((i + 0.5) / f.nx * 2 - 1, (j + 0.5) / f.nz * 2 - 1), k = Math.min(1, Math.max(0, (1 - a) / 0.7)), s = Math.round(255 * Math.min(1, Math.max(0, 1 - v[j * f.nx + i])) ** 1.35 * k * k * (3 - 2 * k));
    d.set([s, s, s, 255], (j * f.nx + i) * 4);
  }
  const t = new THREE.DataTexture(d, f.nx, f.nz);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const c = new THREE.Color(), v = new THREE.Vector3();
const means = new WeakMap<THREE.Texture, [number, number, number]>();
/** A painted picture's average color, linear. */
function mean(t: THREE.Texture): [number, number, number] {
  let m = means.get(t);
  if (m) return m;
  m = [0.5, 0.5, 0.5];
  try {
    const el = document.createElement("canvas"); el.width = el.height = 8;
    const g = el.getContext("2d", { willReadFrequently: true });
    if (g && t.image) {
      g.drawImage(t.image as CanvasImageSource, 0, 0, 8, 8);
      const p = g.getImageData(0, 0, 8, 8).data, s = [0, 0, 0];
      for (let i = 0; i < p.length; i += 4) { c.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255, t.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace); s[0] += c.r; s[1] += c.g; s[2] += c.b; }
      m = [s[0] / 64, s[1] / 64, s[2] / 64];
    }
  } catch { /* a picture that can't be read counts as mid grey */ }
  means.set(t, m);
  return m;
}

/** A light strip the bake sees and the view doesn't draw: hidden behind the case's own frame, as real ones are. */
export interface Lamp { at: [number, number, number]; u: [number, number, number]; v: [number, number, number]; glow: number; color?: [number, number, number] }

/**
 * The PC as plain triangles for the bake, as it stands now. Left out: what's hidden, glass (light goes through it), what
 * turns, and pieces too small to change the light.
 */
export function soupOf(root: THREE.Object3D, black: number, skip: (o: THREE.Object3D) => boolean, lamps: Lamp[] = []): Soup {
  const tri: number[] = [], mat: number[] = [], mats: number[] = [], ids = new Map<THREE.Material, number>();
  const idOf = (m: THREE.MeshStandardMaterial) => {
    let id = ids.get(m);
    if (id !== undefined) return id;
    id = mats.length / 8; ids.set(m, id);
    const k = m.map ? mean(m.map) : [1, 1, 1], lift = m.map ? 0 : black;
    const of = (x: number, t: number) => Math.min(0.9, lift + (1 - lift) * x * t);
    const e = m.emissiveIntensity * (m.userData.lamp ? 1 : 0);
    mats.push(of(m.color.r, k[0]), of(m.color.g, k[1]), of(m.color.b, k[2]), m.emissive.r * e, m.emissive.g * e, m.emissive.b * e, m.alphaMap ? 0.45 : 0, 0);
    return id;
  };
  root.updateMatrixWorld(true);
  const world = new THREE.Matrix4(), local = new THREE.Matrix4();
  const walk = (o: THREE.Object3D) => {
    if (!o.visible || skip(o)) return;
    for (const x of o.children) walk(x);
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (!m.isMeshStandardMaterial || !m.visible || m.userData.cutout || (m.opacity < 0.5 && !m.alphaMap)) return;
    const g = mesh.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (g.boundingSphere!.radius < 0.04 || (inst && n / 3 * inst.count > 30_000)) return;
    const id = idOf(m), pts = new Float32Array(n * 3);
    for (let q = 0; q < (inst?.count ?? 1); q++) {
      world.copy(mesh.matrixWorld);
      if (inst) { inst.getMatrixAt(q, local); world.multiply(local); }
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(p as THREE.BufferAttribute, ix ? ix.getX(i) : i).applyMatrix4(world); pts[i * 3] = v.x; pts[i * 3 + 1] = v.y; pts[i * 3 + 2] = v.z; }
      for (let i = 0; i + 8 < pts.length; i += 9) { for (let j = 0; j < 9; j++) tri.push(pts[i + j]); mat.push(id); }
    }
  };
  walk(root);
  for (const l of lamps) {
    const id = mats.length / 8; const [r, g, b] = l.color ?? [1, 1, 1]; mats.push(0.5, 0.5, 0.5, l.glow * r, l.glow * g, l.glow * b, 0, 0);
    const q = (a: number, b: number) => [0, 1, 2].map((i) => l.at[i] + l.u[i] * a + l.v[i] * b), [p0, p1, p2, p3] = [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)];
    tri.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3); mat.push(id, id);
  }
  return { tri: new Float32Array(tri), mat: new Uint16Array(mat), mats: new Float32Array(mats) };
}

/** Bakes in a worker; only the newest job's answers count. Without workers (a test, an old page) the guess stands. */
export function createBaker(onBaked: (b: Baked, job: BakeJob, done: boolean) => void) {
  let worker: Worker | null = null, id = 0;
  const stop = () => { worker?.terminate(); worker = null; };
  return {
    start(job: BakeJob, passes: number[]) {
      stop();
      if (typeof Worker === "undefined") return;
      const me = ++id;
      try { worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }); } catch { return; }
      let left = passes.length;
      worker.onmessage = ({ data }: MessageEvent<Baked & { id: number }>) => { if (data.id !== id) return; left--; onBaked(data, job, !left); if (!left) stop(); };
      worker.onerror = stop;
      worker.postMessage({ id: me, job, passes }, [job.soup.tri.buffer, job.soup.mat.buffer, job.soup.mats.buffer]);
    },
    stop() { id++; stop(); },
  };
}

export const GI_PARS = `
uniform highp sampler3D giLight;
uniform highp sampler3D giLean;
uniform vec3 giMin; uniform vec3 giMax; uniform vec3 giSize; uniform vec3 giBoxMin; uniform vec3 giBoxMax;
uniform float giAmount; uniform float giGain;
float giFacing( float m, vec3 lean, vec3 n ) {
	float len = length( lean ), r = min( 0.95, len / max( m, 1e-5 ) );
	if ( len < 1e-6 ) return 1.0;
	float q = 0.5 * ( 1.0 + dot( lean, n ) / len ), a = ( 1.0 - r ) / ( 1.0 + r );
	return a + ( 1.0 - a ) * ( 2.0 + 2.0 * r ) * pow( max( q, 0.0 ), 1.0 + 2.0 * r );
}`;
/** In place of the studio's light, inside the case: see bake.ts. `reach` is how far into a wall it goes. */
export const giFragment = (reach: number) => `
if ( giAmount > 0.0 ) {
	vec3 wp = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
	vec3 lo = wp - giBoxMin, hi = giBoxMax - wp;
	if ( min( min( lo.x, min( lo.y, lo.z ) ), min( hi.x, min( hi.y, hi.z ) ) ) > - ${reach.toFixed(4)} ) {
		vec3 wn = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
		// Read a little off the surface, clear of what's behind it.
		vec3 cell = ( giMax - giMin ) / max( giSize - 1.0, vec3( 1.0 ) );
		vec3 at = clamp( ( wp + wn * cell * 0.7 - giMin ) / ( giMax - giMin ), 0.0, 1.0 );
		vec3 uvw = ( at * ( giSize - 1.0 ) + 0.5 ) / giSize;
		vec4 L = texture( giLight, uvw ) * vec4( vec3( giGain ), 1.0 );
		vec3 lean = texture( giLean, uvw ).xyz * giGain;
		float m = dot( L.rgb, vec3( 1.0 / 3.0 ) );
		vec3 flat_ = L.rgb * giFacing( m, lean, wn ) * material.diffuseColor;
		vec3 wv = normalize( cameraPosition - wp ), rd = reflect( - wv, wn );
		// What the room's reflection loses to the walls round it, and a soft highlight from where most of the light is.
		float open = clamp( m * giFacing( m, lean, rd ) * 1.1, 0.0, 1.0 );
		float len = length( lean );
		vec3 hot = vec3( 0.0 );
		#ifdef STANDARD
		if ( len > 1e-5 ) {
			vec3 ld = normalize( ( viewMatrix * vec4( lean / len, 0.0 ) ).xyz );
			float nl = saturate( dot( normal, ld ) );
			hot = L.rgb / max( m, 1e-5 ) * len * 7.0 * nl * BRDF_GGX( ld, normalize( vViewPosition ), normal, material );
		}
		#endif
		reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, flat_, giAmount );
		reflectedLight.directDiffuse *= 1.0 - giAmount;
		reflectedLight.indirectSpecular *= mix( 1.0, open, giAmount );
		reflectedLight.directSpecular = mix( reflectedLight.directSpecular, hot, giAmount );
	}
}`;
