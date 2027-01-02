// How a 3D view's picture is finished: drawn in full range of light, given the fine shade where things meet (ambient
// occlusion from the picture's own depth), a faint bloom round what's brighter than white, and then the tone curve. The
// page still shows through where nothing is drawn.
import * as THREE from "three";
import { TONE } from "./room3d";

const VERT = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";
const DEPTH = `
uniform highp sampler2D tDepth; uniform vec2 nearFar; uniform vec4 lens;
float away( float d ) { return nearFar.x * nearFar.y / ( nearFar.y - d * ( nearFar.y - nearFar.x ) ); }
// A spot is put where the depth it reads was taken, not where it was asked for, or a slanted wall comes out in steps.
vec3 place( vec2 at ) { vec2 n = vec2( textureSize( tDepth, 0 ) ), uv = ( floor( at * n - 0.01 ) + 0.5 ) / n; float z = away( texture2D( tDepth, uv ).x ); return vec3( ( uv * 2.0 - 1.0 ) * lens.xy * z + lens.zw * z, - z ); }`;

const SHADE = `varying vec2 vUv; uniform vec2 px; uniform float reach; uniform float scale;
${DEPTH}
void main() {
	float d = texture2D( tDepth, vUv ).x;
	if ( d >= 1.0 ) { gl_FragColor = vec4( 1.0, 9.0, 0.0, 1.0 ); return; }
	vec3 p = place( vUv );
	// The face's direction from its neighbours, on whichever side lies on the same face.
	vec3 r = place( vUv + vec2( px.x, 0.0 ) ) - p, l = p - place( vUv - vec2( px.x, 0.0 ) ), u = place( vUv + vec2( 0.0, px.y ) ) - p, b = p - place( vUv - vec2( 0.0, px.y ) );
	vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
	vec2 cell = mod( floor( gl_FragCoord.xy ), 4.0 );
	float spin = ( cell.x * 4.0 + mod( cell.y + cell.x * 2.0, 4.0 ) + 0.5 ) / 16.0;
	float rad = reach * scale / - p.z, sum = 0.0;
	for ( int i = 0; i < 14; i ++ ) {
		float k = ( float( i ) + fract( spin * 7.0 ) * 0.8 + 0.2 ) / 14.0, a = ( float( i ) * 2.39996 ) + spin * 6.2832;
		vec2 o = vec2( cos( a ), sin( a ) ) * k * rad;
		vec3 v = place( vUv + o * vec2( px.x / px.y, 1.0 ) ) - p;
		float vv = dot( v, v ), vn = dot( v, n ) - 0.0025 * - p.z * 0.12;
		float f = max( 1.0 - vv / ( reach * reach ), 0.0 );
		sum += f * f * max( vn, 0.0 ) / sqrt( vv + 1e-6 );
	}
	gl_FragColor = vec4( clamp( 1.0 - sum / 14.0 * 2.6, 0.0, 1.0 ), fract( - p.z ), 0.0, 1.0 );
}`;
/** How much two spots lie at one distance. Only the part past the whole unit is kept, which a half float holds finely enough that
 *  a slanted wall shows no steps; 9 marks the page behind. */
const NEAR = `float near( float a, float b ) { return a > 5.0 || b > 5.0 ? 0.0 : max( 0.0, 1.0 - abs( fract( a - b + 0.5 ) - 0.5 ) * 9.0 ); }`;
/** Evens out the shade's 4 by 4 pattern, on one side of an edge at a time. It reads whole spots, 4 each way, so none of the
 *  pattern is left to beat against the screen's own pixels; that puts the result half a spot up and left, which FINISH undoes. */
const EVEN = `varying vec2 vUv; uniform sampler2D tShade; uniform vec2 px;
${NEAR}
void main() {
	vec2 c = texture2D( tShade, vUv ).xy; float s = 0.0, w = 0.0;
	for ( int y = - 2; y < 2; y ++ ) for ( int x = - 2; x < 2; x ++ ) {
		vec2 t = texture2D( tShade, vUv + vec2( float( x ), float( y ) ) * px ).xy;
		float k = near( t.y, c.y ) + 1e-4; s += t.x * k; w += k;
	}
	gl_FragColor = vec4( s / w, c.y, 0.0, 1.0 );
}`;
const DOWN = `varying vec2 vUv; uniform sampler2D tFrom; uniform vec2 px; uniform float knee;
void main() {
	vec3 s = vec3( 0.0 );
	for ( int i = 0; i < 4; i ++ ) { vec2 o = vec2( i < 2 ? - 1.0 : 1.0, mod( float( i ), 2.0 ) < 0.5 ? - 1.0 : 1.0 ); vec3 c = texture2D( tFrom, vUv + o * px ).rgb; s += knee > 0.0 ? max( c - knee, 0.0 ) / ( 1.0 + max( c.r, max( c.g, c.b ) ) ) : c; }
	gl_FragColor = vec4( s * 0.25, 1.0 );
}`;
const UP = `varying vec2 vUv; uniform sampler2D tFrom; uniform vec2 px;
void main() {
	vec3 s = texture2D( tFrom, vUv ).rgb * 4.0;
	for ( int i = 0; i < 4; i ++ ) { vec2 o = i == 0 ? vec2( 1.0, 0.0 ) : i == 1 ? vec2( - 1.0, 0.0 ) : i == 2 ? vec2( 0.0, 1.0 ) : vec2( 0.0, - 1.0 ); s += texture2D( tFrom, vUv + o * px * 1.5 ).rgb * 2.0; }
	for ( int i = 0; i < 4; i ++ ) { vec2 o = vec2( i < 2 ? - 1.0 : 1.0, mod( float( i ), 2.0 ) < 0.5 ? - 1.0 : 1.0 ); s += texture2D( tFrom, vUv + o * px ).rgb; }
	gl_FragColor = vec4( s / 16.0, 1.0 );
}`;
const FINISH = `varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tShade; uniform sampler2D tBloom; uniform vec2 spx; uniform float shade; uniform float bloom; uniform float toneMappingExposure; uniform vec2 cpx; uniform float finer; uniform float toe;
${DEPTH}
${TONE}
${NEAR}
vec3 screen( vec3 c ) { return mix( 1.055 * pow( max( c, 0.0 ), vec3( 0.41666 ) ) - 0.055, c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) ); }
float shadeAt( vec2 uv ) {
	float d = texture2D( tDepth, uv ).x;
	if ( shade <= 0.0 || d >= 1.0 ) return 1.0;
	// The shade is kept at a smaller size: of the spots round this one, those on the same face count.
	float z = fract( away( d ) ), s = 0.0, w = 0.0;
	for ( int i = 0; i < 4; i ++ ) { vec2 o = vec2( i < 2 ? 0.0 : 1.0, mod( float( i ), 2.0 ) < 0.5 ? 0.0 : 1.0 ); vec2 t = texture2D( tShade, uv + o * spx ).xy; float k = near( t.y, z ) + 1e-3; s += t.x * k; w += k; }
	return mix( 1.0, s / w, shade );
}
vec4 spot( vec2 uv, vec3 glow, float dim ) {
	vec4 c = texture2D( tColor, uv );
	c.rgb *= dim;
	// Colors arrive times their own see-through share; the curve is for the color itself.
	float a = clamp( c.a, 0.0, 1.0 );
	vec3 v = a > 0.0 ? screen( CustomToneMapping( c.rgb / a + glow ) ) : vec3( 0.0 );
	// The darkest parts are drawn deeper, and everything from mid grey up is left alone.
	vec3 up = 1.0 - min( v, 1.0 );
	v -= toe * v * up * up * up;
	return vec4( v * a, a );
}
void main() {
	vec3 glow = bloom > 0.0 ? texture2D( tBloom, vUv ).rgb * bloom : vec3( 0.0 );
	vec4 c;
	// Drawn finer than the screen: each of the finer spots goes through the curve on its own, so a bright edge on a dark one
	// steps evenly, and a little of the spots just past this pixel's edge counts too, so a line thinner than a pixel stays one line.
	float dim = shadeAt( vUv );
	if ( finer > 1.5 ) {
		c = vec4( 0.0 );
		for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) {
			bool ex = x == 0 || x == 3, ey = y == 0 || y == 3;
			if ( ex && ey ) continue;
			c += spot( vUv + ( vec2( float( x ), float( y ) ) - 1.5 ) * cpx, glow, dim ) * ( ex || ey ? 0.0575 : 0.135 );
		}
	} else c = spot( vUv, glow, dim );
	float halo = clamp( max( glow.r, max( glow.g, glow.b ) ), 0.0, 1.0 ) * ( 1.0 - c.a ) * 0.6;
	c.rgb += screen( glow ) * ( 1.0 - c.a ) * 0.6; c.a += halo;
	// Under one step of color, so a smooth wall shows no bands.
	float grain = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5;
	gl_FragColor = vec4( c.rgb + grain * c.a / 255.0, c.a );
}`;

export interface Finish {
  /**
   * Sets how finely it draws: css size, pixels per css pixel, whether it can afford the shade and bloom, and whether to draw
   * twice as finely as the screen and even it out. On a screen with one pixel to a css pixel, thin lines and edges crawl as
   * the model turns without that.
   */
  setSize(w: number, h: number, ratio: number, full: boolean, twice: boolean): void;
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, draw?: () => void): void;
  /** How strong the shade is and how far it reaches (scene units), and the bloom. */
  look: { shade: number; reach: number; bloom: number; /** How much deeper the darkest parts are drawn. */ toe: number };
  dispose(): void;
}

export function createFinish(renderer: THREE.WebGLRenderer): Finish {
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  quad.frustumCulled = false;
  const stage = new THREE.Scene(); stage.name = "finish"; stage.add(quad); stage.matrixWorldAutoUpdate = false;
  const cam = new THREE.Camera();
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth, depthBuffer: true });
  const small = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  // The shade keeps each spot's distance beside it, in more than a byte's 256 steps: those drew a faint stripe on a plain wall
  // at each step.
  const s1 = small(), s2 = small(), blooms = [0, 1, 2, 3].map(() => small()), ups = [0, 1, 2].map(() => small());
  const lens = { tDepth: { value: depth }, nearFar: { value: new THREE.Vector2() }, lens: { value: new THREE.Vector4() } };
  const shade = pass(SHADE, { ...lens, px: { value: new THREE.Vector2() }, reach: { value: 0.2 }, scale: { value: 1 } });
  const even = pass(EVEN, { tShade: { value: s1.texture }, px: { value: new THREE.Vector2() } });
  const down = pass(DOWN, { tFrom: { value: null }, px: { value: new THREE.Vector2() }, knee: { value: 0 } });
  const up = pass(UP, { tFrom: { value: null }, px: { value: new THREE.Vector2() } });
  up.blending = THREE.NoBlending;
  const finish = pass(FINISH, { ...lens, tColor: { value: main.texture }, tShade: { value: s2.texture }, tBloom: { value: ups[0].texture }, spx: { value: new THREE.Vector2() }, shade: { value: 1 }, bloom: { value: 0 }, toneMappingExposure: { value: 1 }, cpx: { value: new THREE.Vector2() }, finer: { value: 1 }, toe: { value: 0 } });
  finish.transparent = true;
  const to = (m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(stage, cam); };
  let rich = true;
  const look = { shade: 1, reach: 0.22, bloom: 0, toe: 0 };
  return {
    look,
    setSize(w, h, ratio, full, twice) {
      rich = full;
      const k2 = twice ? 2 : 1, W = Math.max(1, Math.floor(w * ratio) * k2), H = Math.max(1, Math.floor(h * ratio) * k2);
      finish.uniforms.finer.value = k2; finish.uniforms.cpx.value.set(1 / W, 1 / H);
      main.setSize(W, H);
      // The shade is soft, so a smaller picture of it does: a whole number of times smaller, or its spots and the screen's drift
      // in and out of step, which drew a faint line every few dozen pixels.
      const k = 1 / Math.ceil(Math.max(W, H) / 1100), sw = full ? Math.max(1, Math.round(W * k)) : 1, sh = full ? Math.max(1, Math.round(H * k)) : 1;
      s1.setSize(sw, sh); s2.setSize(sw, sh);
      blooms.forEach((b, i) => b.setSize(full ? Math.max(1, W >> (i + k2)) : 1, full ? Math.max(1, H >> (i + k2)) : 1));
      ups.forEach((b, i) => b.setSize(blooms[i].width, blooms[i].height));
    },
    render(scene, camera, draw) {
      const auto = renderer.shadowMap.needsUpdate;
      renderer.setRenderTarget(main);
      renderer.clear();
      if (draw) draw(); else renderer.render(scene, camera);
      if (auto) renderer.shadowMap.needsUpdate = false;
      lens.nearFar.value.set(camera.near, camera.far);
      const e = camera.projectionMatrix.elements;
      lens.lens.value.set(1 / e[0], 1 / e[5], e[8] / e[0], e[9] / e[5]);
      const ao = rich && look.shade > 0, glow = rich && look.bloom > 0;
      if (ao) {
        shade.uniforms.px.value.set(1 / s1.width, 1 / s1.height); shade.uniforms.reach.value = look.reach; shade.uniforms.scale.value = e[5] * 0.5;
        even.uniforms.px.value.copy(shade.uniforms.px.value);
        to(shade, s1); to(even, s2);
      }
      if (glow) {
        let from: THREE.WebGLRenderTarget = main;
        blooms.forEach((b, i) => { down.uniforms.tFrom.value = from.texture; down.uniforms.px.value.set(0.5 / from.width, 0.5 / from.height); down.uniforms.knee.value = i ? 0 : 1; to(down, b); from = b; });
        for (let i = 2; i >= 0; i--) { up.uniforms.tFrom.value = from.texture; up.uniforms.px.value.set(1 / from.width, 1 / from.height); to(up, ups[i]); from = ups[i]; }
      }
      finish.uniforms.shade.value = ao ? look.shade : 0; finish.uniforms.toe.value = look.toe; finish.uniforms.bloom.value = glow ? look.bloom : 0;
      finish.uniforms.spx.value.set(1 / s2.width, 1 / s2.height);
      finish.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
      to(finish, null);
    },
    dispose() {
      for (const t of [main, s1, s2, ...blooms, ...ups]) t.dispose();
      depth.dispose(); quad.geometry.dispose();
      for (const m of [shade, even, down, up, finish]) m.dispose();
    },
  };
}
