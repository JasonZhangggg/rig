// The light inside the 3D PC as its materials read it (bake.ts works it out): two small 3D pictures over the case's
// inside, one of how much light is at each point and one of which way it comes from, and a flat one of the shadow on
// the floor. Until the first bake comes back, a plain guess stands in: brighter toward the glass.
import * as THREE from "three";
import type { Baked, BakeJob, FloorSpec, Grid, Lamp, Sky, Soup } from "./bake";

/** What every material that takes the baked light shares. The PC view sets it while it draws (scene.ts). */
export const GI = {
  giLight: { value: null as THREE.Data3DTexture | null }, giLean: { value: null as THREE.Data3DTexture | null },
  giMin: { value: new THREE.Vector3() }, giMax: { value: new THREE.Vector3() }, giSize: { value: new THREE.Vector3(1, 1, 1) },
  /** The faces of the walls from inside: only what's between them takes this light. */
  giBoxMin: { value: new THREE.Vector3() }, giBoxMax: { value: new THREE.Vector3() },
  /** The light strips by the door, for the long highlights they lay on what's shiny: each one's two ends, and its light. */
  giStripA: { value: [new THREE.Vector3(), new THREE.Vector3()] }, giStripB: { value: [new THREE.Vector3(), new THREE.Vector3()] }, giStripGlow: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  /** 0 is lit by the open studio, 1 by the case's own light. */
  giAmount: { value: 0 }, giGain: { value: 1 },
  /** The studio's light falls off over what stands in it: from 1 to 0 along this (a direction and an offset), by `giFallBy`. */
  giFall: { value: new THREE.Vector4(0, 1, 0, 0) }, giFallBy: { value: 0 },
  /** How much of the studio's light the theme lets on what stands outside the case, by color. */
  giOut: { value: new THREE.Color(1, 1, 1) },
  /** How much of it each way a case can face gets: up, toward the sides, toward the front and back; and the line of light along its rounded edges. */
  giFaces: { value: new THREE.Vector4(1, 1, 1, 0) },
  /** How far that light falls off from the case's front to its back, how much its outline darkens, the line of light along the edges of the parts inside, and how dark the card's shadow is. */
  giLines: { value: new THREE.Vector4() },
  /** The power supply's cover (y) and the lowest light worked out over it: what stands on it takes none from the dark underneath. */
  /** The graphics card's box, low corner then high: the light worked out is too coarse to carry the shadow it throws under itself. */
  giCard: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  giShelf: { value: new THREE.Vector2(-1e3, -1e3) },
};
const empty = (() => { const t = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1); t.type = THREE.HalfFloatType; t.needsUpdate = true; return t; })();
GI.giLight.value = GI.giLean.value = empty;

const half = THREE.DataUtils.toHalfFloat;
function picture(n: Grid["n"]) {
  const t = new THREE.Data3DTexture(new Uint16Array(n[0] * n[1] * n[2] * 4), ...n);
  t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 2;
  return t;
}

/** How long a new answer takes to ease in over the last one, seconds. */
const EASE = 0.7;
/** The light as it's shown: it eases from each answer to the next, so the case never changes its light in one frame. */
export interface LightShown {
  readonly grid: Grid; readonly light: THREE.Data3DTexture; readonly lean: THREE.Data3DTexture; readonly floor: THREE.DataTexture;
  /** What to ease to; `now` shows it at once. */
  to(b: Baked, now?: boolean): void;
  /** Moves on by dt seconds; true while there's further to go. */
  step(dt: number): boolean;
  dispose(): void;
}
export function showLight(first: Baked, grid: Grid, spec: FloorSpec): LightShown {
  const light = picture(grid.n), lean = picture(grid.n), floor = new THREE.DataTexture(new Uint8Array(spec.nx * spec.nz * 4), spec.nx, spec.nz);
  floor.minFilter = floor.magFilter = THREE.LinearFilter;
  let from = first, goal = first, k = 1;
  const mixed = (a: Float32Array, b: Float32Array, i: number, e: number) => a[i] + (b[i] - a[i]) * e;
  const show = () => {
    const e = k * k * (3 - 2 * k), l = light.image.data as unknown as Uint16Array, d = lean.image.data as unknown as Uint16Array, f = floor.image.data;
    for (let i = 0; i < l.length; i++) { l[i] = half(Math.max(-60000, Math.min(60000, mixed(from.light, goal.light, i, e)))); d[i] = half(Math.max(-60000, Math.min(60000, mixed(from.lean, goal.lean, i, e)))); }
    for (let i = 0; i < goal.floor.length; i++) { const s = 255 * mixed(from.floor, goal.floor, i, e); f[i * 4] = f[i * 4 + 1] = f[i * 4 + 2] = s; f[i * 4 + 3] = 255; }
    light.needsUpdate = lean.needsUpdate = floor.needsUpdate = true;
  };
  show();
  return {
    grid, light, lean, floor,
    to(b, now) {
      const e = k * k * (3 - 2 * k);
      // From what shows now, if the last one was still easing in.
      const at = (x: Float32Array, y: Float32Array) => (k >= 1 ? y : y.map((_, i) => mixed(x, y, i, e)));
      from = { light: at(from.light, goal.light), lean: at(from.lean, goal.lean), floor: at(from.floor, goal.floor) };
      goal = b; k = now ? 1 : 0;
      show();
    },
    step(dt) { if (k >= 1) return false; k = Math.min(1, k + dt / EASE); show(); return k < 1; },
    dispose() { light.dispose(); lean.dispose(); floor.dispose(); },
  };
}

/** How far from the middle of the floor's square a spot is, 0 to 1 at its edge, and the shadow's own fade toward that edge. */
const faded = (i: number, j: number, f: FloorSpec) => { const a = Math.hypot((i + 0.5) / f.nx * 2 - 1, (j + 0.5) / f.nz * 2 - 1), k = Math.min(1, Math.max(0, (1 - a) / 0.7)); return { a, fade: k * k * (3 - 2 * k) }; };

/** A stand-in until the bake is back: light coming in through the glass (-x), dimmer away from it, and a round shadow. */
export function guess(grid: Grid, sky: Sky, lamps: Lamp[], f: FloorSpec): Baked {
  // The lamps' light, spread over the walls it falls on: bright at the top, where most of them are.
  const [W, H, D] = [0, 1, 2].map((a) => grid.max[a] - grid.min[a]), walls = 2 * (W * H + W * D + H * D);
  const sent = [0, 1, 2].map((k) => lamps.reduce((a, l) => a + 4 * Math.hypot(...l.u) * Math.hypot(...l.v) * l.glow[k], 0) / walls);
  const [nx, ny, nz] = grid.n, light = new Float32Array(nx * ny * nz * 4), lean = new Float32Array(light.length), floor = new Float32Array(f.nx * f.nz);
  for (let i = 0; i < nx * ny * nz; i++) {
    const x = (i % nx) / (nx - 1), y = (Math.floor(i / nx) % ny) / (ny - 1), v = sky.side * (0.85 - 0.4 * x) * (0.7 + 0.3 * y), rgb = sent.map((q) => v + q * (0.06 + 0.24 * y)), m = (rgb[0] + rgb[1] + rgb[2]) / 3;
    light.set([...rgb, 0.4], i * 4); lean.set([-0.4 * m, 0.2 * m, 0.05 * m, 0], i * 4);
  }
  for (let j = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++) { const { a, fade } = faded(i, j, f); const s = 0.5 * Math.exp(-7 * a * a); floor[j * f.nx + i] = (f.lit ? 1 - s * 2 : s) * fade; }
  return { light, lean, floor };
}

/** The bake's floor is how much light each spot gets; what's drawn is the shadow, faded out before the picture's edge. */
export function shadowOf(v: Float32Array, f: FloorSpec) {
  return v.map((l, k) => { const s = Math.min(1, Math.max(0, 1 - l)) ** 1.35, { fade } = faded(k % f.nx, Math.floor(k / f.nx), f); return f.lit ? (1 - 0.9 * s * s) * fade ** 3.4 : s * fade; });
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

/**
 * The PC as plain triangles for the bake, as it stands now. Left out: what's hidden, glass (light goes through it), what
 * turns, and pieces too small to change the light.
 */
export function soupOf(root: THREE.Object3D, black: number, skip: (o: THREE.Object3D) => boolean): Soup {
  const tri: number[] = [], mat: number[] = [], mats: number[] = [], ids = new Map<THREE.Material, number>();
  const idOf = (m: THREE.MeshStandardMaterial) => {
    let id = ids.get(m);
    if (id !== undefined) return id;
    id = mats.length / 4; ids.set(m, id);
    const k = m.map ? mean(m.map) : [1, 1, 1], lift = m.map ? 0 : black;
    const of = (x: number, t: number) => Math.min(0.9, lift + (1 - lift) * x * t);
    mats.push(of(m.color.r, k[0]), of(m.color.g, k[1]), of(m.color.b, k[2]), m.alphaMap ? 0.45 : 0);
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
  return { tri: new Float32Array(tri), mat: new Uint16Array(mat), mats: new Float32Array(mats) };
}

/** Bakes in a worker; only the newest job's answers count. Without workers (a test, an old page) the guess stands. */
/** The last few answers, so the same PC opened on another page has its light at once. */
const known = new Map<string, Baked>();
/** What a job's answer depends on, in a few letters. */
function nameOf({ soup, ...rest }: BakeJob) {
  let h = 2166136261;
  for (const a of [new Uint32Array(soup.tri.buffer, soup.tri.byteOffset, soup.tri.length), soup.mat, new Uint32Array(soup.mats.buffer, soup.mats.byteOffset, soup.mats.length)]) for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619);
  return `${h >>> 0} ${soup.tri.length} ${JSON.stringify(rest)}`;
}

export function createBaker(onBaked: (b: Baked, done: boolean) => void) {
  let worker: Worker | null = null, id = 0;
  const stop = () => { worker?.terminate(); worker = null; };
  return {
    /** Starts on a job; an answer it already has comes back at once, as its return. */
    start(job: BakeJob, passes: number[]): Baked | undefined {
      stop();
      const me = ++id, name = nameOf(job), had = known.get(name);
      if (had) return had;
      if (typeof Worker === "undefined") return;
      try { worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }); } catch { return; }
      let left = passes.length;
      worker.onmessage = ({ data }: MessageEvent<Baked & { id: number }>) => {
        if (data.id !== id) return;
        const b = { light: data.light, lean: data.lean, floor: shadowOf(data.floor, job.floor) };
        if (!--left) { stop(); known.set(name, b); if (known.size > 4) known.delete(known.keys().next().value!); }
        onBaked(b, !left);
      };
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
uniform float giAmount; uniform float giGain; uniform vec3 giOut; uniform vec4 giFall; uniform float giFallBy; uniform vec4 giFaces; uniform vec4 giLines; uniform vec2 giShelf; uniform vec3 giCard[ 2 ];
uniform vec3 giStripA[ 2 ]; uniform vec3 giStripB[ 2 ]; uniform vec3 giStripGlow[ 2 ];
// Between the points the light is read along a curve, not a straight line: straight lines meet in faint stripes on a plain wall.
vec4 giRead( highp sampler3D from, vec3 uvw ) {
	vec3 c = uvw * giSize - 0.5, i = floor( c ), f = c - i, r = 1.0 - f;
	vec3 w0 = r * r * r / 6.0, w3 = f * f * f / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * ( 2.0 - f ), g1 = 1.0 - w0 - w1, g0 = w0 + w1;
	vec3 a = ( i - 0.5 + w1 / g0 ) / giSize, b = ( i + 1.5 + w3 / g1 ) / giSize;
	return mix(
		mix( mix( texture( from, a ), texture( from, vec3( b.x, a.yz ) ), g1.x ), mix( texture( from, vec3( a.x, b.y, a.z ) ), texture( from, vec3( b.xy, a.z ) ), g1.x ), g1.y ),
		mix( mix( texture( from, vec3( a.xy, b.z ) ), texture( from, vec3( b.x, a.y, b.z ) ), g1.x ), mix( texture( from, vec3( a.x, b.yz ) ), texture( from, b ), g1.x ), g1.y ), g1.z );
}
float giFacing( float m, vec3 lean, vec3 n ) {
	float len = length( lean ), r = min( 0.95, len / max( m, 1e-5 ) );
	if ( len < 1e-6 ) return 1.0;
	float q = 0.5 * ( 1.0 + dot( lean, n ) / len ), a = ( 1.0 - r ) / ( 1.0 + r );
	return a + ( 1.0 - a ) * ( 2.0 + 2.0 * r ) * pow( max( q, 0.0 ), 1.0 + 2.0 * r );
}`;
/** In place of the studio's light, inside the case: see bake.ts. `reach` is how far into a wall it goes. */
export const giFragment = (reach: number) => `
{
	vec3 wp = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
	vec3 lo = wp - giBoxMin, hi = giBoxMax - wp;
	if ( giAmount > 0.0 && min( min( lo.x, min( lo.y, lo.z ) ), min( hi.x, min( hi.y, hi.z ) ) ) > - ${reach.toFixed(4)} ) {
		vec3 wn = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
		// What looks out through an opening (the power supply's back, the front fans) is lit from out there.
		float out_ = max( max( smoothstep( 0.3, 0.8, - wn.z ) * ( 1.0 - smoothstep( 0.1, 0.3, lo.z ) ), smoothstep( 0.3, 0.8, wn.z ) * ( 1.0 - smoothstep( 0.15, 0.35, hi.z ) ) ), smoothstep( 0.3, 0.8, wn.y ) * ( 1.0 - smoothstep( 0.05, 0.2, hi.y ) ) );
		float k = giAmount * ( 1.0 - 0.85 * out_ );
		// Read a little off the surface, clear of what's behind it.
		vec3 cell = ( giMax - giMin ) / max( giSize - 1.0, vec3( 1.0 ) );
		vec3 from = wp + wn * cell * 0.7;
		if ( wp.y > giShelf.x - 0.005 ) from.y = max( from.y, giShelf.y );
		// The wall behind the front fans: the gap they leave is a few dark, patchy spots, so it takes the light of the room in front of them.
		if ( wn.z < - 0.7 && hi.z < 0.08 ) from.z -= 2.0 * cell.z;
		vec3 at = clamp( ( from - giMin ) / ( giMax - giMin ), 0.0, 1.0 );
		vec3 uvw = ( at * ( giSize - 1.0 ) + 0.5 ) / giSize;
		vec4 L = giRead( giLight, uvw ) * vec4( vec3( giGain ), 1.0 );
		vec3 lean = giRead( giLean, uvw ).xyz * giGain;
		// The door's own edges stand in front of the strips beside them, and get next to none of their light.
		float door = mix( 0.15, 1.0, smoothstep( 0.0, 0.03, lo.x ) ); L.rgb *= door; lean *= door;
		float m = dot( L.rgb, vec3( 1.0 / 3.0 ) );
		// A wall gets a little less than what faces up, and a ceiling less again, so the faces of a white box stay apart in tone.
		vec3 flat_ = L.rgb * giFacing( m, lean, wn ) * material.diffuseColor * ( 0.68 + 0.34 * wn.y );
		if ( wp.y < giCard[ 0 ].y ) {
			// It spreads and fades the further the card is, and leans away from the glass, where the light comes in.
			float under = giCard[ 0 ].y - wp.y, soft = 0.08 + 0.34 * under;
			vec2 at_ = wp.xz - vec2( 0.16, - 0.06 ) * under, lo_ = smoothstep( giCard[ 0 ].xz - soft, giCard[ 0 ].xz + soft, at_ ), hi_ = smoothstep( giCard[ 1 ].xz - soft, giCard[ 1 ].xz + soft, at_ );
			flat_ *= 1.0 - giLines.w * ( lo_.x - hi_.x ) * ( lo_.y - hi_.y ) / ( 1.0 + 0.5 * under );
		}
		vec3 wv = normalize( cameraPosition - wp ), rd = reflect( - wv, wn );
		// What the room's reflection loses to the walls round it, and a soft highlight from where most of the light is.
		float open = clamp( m * giFacing( m, lean, rd ) * 1.1, 0.0, 1.0 );
		#ifdef STANDARD
		// Looking back out through the glass it mirrors the studio itself, up to the window's edge.
		if ( rd.x < - 0.02 ) {
			float t = ( giBoxMin.x - wp.x ) / rd.x, soft = 0.06 + t * ( 0.1 + material.roughness );
			vec2 o = wp.yz + rd.yz * t, a = smoothstep( giBoxMin.yz - soft, giBoxMin.yz + soft, o ) * ( 1.0 - smoothstep( giBoxMax.yz - soft, giBoxMax.yz + soft, o ) );
			open = max( open, a.x * a.y );
		}
		#endif
		// Brushed metal always finds some of the room's light to mirror, or it's as black as the plastic beside it.
		#ifdef STANDARD
		open = max( open, 0.35 * metalnessFactor );
		#endif
		float len = length( lean );
		vec3 hot = vec3( 0.0 );
		#ifdef STANDARD
		if ( len > 1e-5 ) {
			vec3 ld = normalize( ( viewMatrix * vec4( lean / len, 0.0 ) ).xyz );
			float nl = saturate( dot( normal, ld ) );
			hot = L.rgb / max( m, 1e-5 ) * len * 7.0 * nl * BRDF_GGX( ld, normalize( vViewPosition ), normal, material );
			// The strips themselves: the spot on each that this face mirrors best, where enough light gets here for it to be in sight.
			for ( int i = 0; i < 2; i ++ ) {
				vec3 a = giStripA[ i ] - wp, ab = giStripB[ i ] - giStripA[ i ];
				float ra = dot( rd, ab );
				vec3 c = a + ab * clamp( ( dot( rd, a ) * ra - dot( a, ab ) ) / max( dot( ab, ab ) - ra * ra, 1e-4 ), 0.0, 1.0 );
				float d2 = max( dot( c, c ), 0.04 );
				vec3 to = c / sqrt( d2 ), lv = normalize( ( viewMatrix * vec4( to, 0.0 ) ).xyz );
				// The door's own edges stand in front of them, and get none.
				float sight = smoothstep( 0.15, 0.6, giFacing( m, lean, to ) ) * saturate( 1.0 - to.x ) * smoothstep( 0.05, 0.25, lo.x );
				hot += giStripGlow[ i ] * sight * saturate( dot( normal, lv ) ) / ( d2 + 0.3 ) * BRDF_GGX( lv, normalize( vViewPosition ), normal, material );
			}
		}
		#endif
		// A top seen edge on is a row of slots and ribs thinner than a pixel, each with its own shine.
		hot *= smoothstep( 0.02, 0.3, saturate( dot( normal, normalize( vViewPosition ) ) ) ) / ( 1.0 + 12.0 * length( fwidth( normal ) ) );
		reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, flat_, k );
		reflectedLight.directDiffuse *= 1.0 - k;
		// Black parts in front of black parts: what tells them apart is the light their rounded edges catch. Only on a tight curve
		// wide enough to draw, or a hose turns grey and a thin blade breaks into dots.
		float turn = length( fwidth( nonPerturbedNormal ) ), tight = smoothstep( 22.0, 40.0, turn / max( length( fwidth( wp ) ), 1e-5 ) ) * ( 1.0 - smoothstep( 0.3, 0.7, turn ) );
		reflectedLight.directDiffuse += giLines.z * k * tight * saturate( 0.1 + 0.9 * wn.y - 0.5 * wn.x ) * ( 0.25 + 0.75 * L.rgb );
		// A broad soft light up in front of the glass: a gradient down each black face, so a cooler, a card and a stick of memory have
		// a shape against the board, which is printed (USE_MAP) and only takes a little of it.
		#ifdef USE_MAP
		const float sheen = 0.35;
		#else
		const float sheen = 1.0;
		#endif
		float black = 1.0 - smoothstep( 0.05, 0.25, dot( diffuseColor.rgb, vec3( 0.3333 ) ) ), front = saturate( dot( wn, vec3( - 0.78, 0.5, 0.37 ) ) );
		reflectedLight.directDiffuse += giLines.z * 0.05 * k * black * front * ( 0.15 + 0.85 * smoothstep( - 0.1, 0.16, rd.y ) ) * ( 0.3 + 0.7 * min( L.rgb, vec3( 0.7 ) ) ) * sheen;
		reflectedLight.indirectSpecular *= mix( 1.0, open, k );
		reflectedLight.directSpecular = mix( reflectedLight.directSpecular, hot, k );
	} else if ( giFallBy > 0.0 || giOut.g < 1.0 ) {
		vec3 fall = giOut * ( 1.0 + giFallBy * ( 2.0 * smoothstep( - 0.1, 1.05, dot( wp, giFall.xyz ) + giFall.w ) - 1.3 ) );
		if ( giFaces.w > 0.0 ) {
			// A box of one color in one soft light has no faces. A photographer's flags give each its own tone, and a gradient across it.
			vec3 wn = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz ), q = clamp( ( wp - giBoxMin ) / ( giBoxMax - giBoxMin ), 0.0, 1.0 ), sq = wn * wn;
			float side_ = giFaces.y * ( 0.84 + 0.2 * q.y + 0.1 * q.z ) * mix( 1.0, 0.4 + 1.25 * q.z * q.z, giLines.x ), front_ = giFaces.z * ( 1.14 - 0.34 * q.x ) * ( 0.88 + 0.16 * q.y ) * ( wn.z < 0.0 ? 1.25 : mix( 1.0, 1.4 - q.x, giLines.x ) );
			float up_ = wn.y > 0.0 ? giFaces.x * ( 1.08 - 0.34 * q.x ) : 0.7;
			// A top bevel too thin to draw breaks its light into dashes: it takes the side's tone instead.
			up_ = mix( up_, min( up_, side_ ), smoothstep( 0.2, 0.5, length( fwidth( nonPerturbedNormal ) ) ) );
			fall *= ( sq.x * side_ + sq.y * up_ + sq.z * front_ ) * ( 1.0 - giLines.y * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.5 ) );
			float bevel = smoothstep( 0.03, 0.2, 1.0 - max( abs( wn.x ), max( abs( wn.y ), abs( wn.z ) ) ) ) * saturate( 0.25 + wn.y + 0.35 * abs( wn.z ) ) * ( 1.0 - smoothstep( 0.3, 0.7, length( fwidth( nonPerturbedNormal ) ) ) );
			reflectedLight.directDiffuse += giFaces.w * bevel * BRDF_Lambert( vec3( 0.1 + 0.9 * dot( diffuseColor.rgb, vec3( 0.3333 ) ) ) );
		}
		reflectedLight.directDiffuse *= fall; reflectedLight.indirectDiffuse *= fall;
		// Taken apart, the black parts stand out here, and need that same gradient to have a front, a top and a side.
		if ( giLines.z > 0.0 ) {
			vec3 bn = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz ), br = reflect( normalize( wp - cameraPosition ), bn );
			float black = 1.0 - smoothstep( 0.05, 0.25, dot( diffuseColor.rgb, vec3( 0.3333 ) ) );
			reflectedLight.directDiffuse += giLines.z * 0.17 * black * saturate( dot( bn, vec3( - 0.68, 0.6, 0.42 ) ) ) * ( 0.3 + 0.7 * smoothstep( - 0.25, 0.5, br.y ) );
		}
		reflectedLight.indirectSpecular *= mix( vec3( 1.0 ), fall, 0.6 );
	}
}`;
