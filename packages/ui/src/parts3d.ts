// Real-looking PC parts for the 3D views, built in code from each part's record (core build.ts).
// Each maker's design is drawn from its own features: shroud shape and trim, fan blades, fin stacks,
// heatpipes, heatspreaders and the printed names, so a TUF card reads as a TUF card.
//
// Frame for everything that sits on the motherboard ("board frame"), 1 unit = 100 mm:
//   X along the board from its rear edge to its front edge, Y up, Z out of the board toward the viewer.
// The tower and the board view both use this frame, so a part sits the same way in both.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { GI, giFragment, GI_PARS } from "./gi/volume";
import type { CoolerShape, GpuShape, MemoryShape } from "@rig/core";

export interface MatOpts {
  op?: number; emissive?: string; ei?: number;
  /**
   * Bare metal: plated screws and heatpipes, aluminium fins, connector shells, a machined plate. Left out for everything
   * else, painted and anodised metal too: paint is what the light meets there. Nothing is part metal, because a plastic
   * or a circuit board drawn a little metallic mirrors the room and reads as polished steel.
   */
  metal?: boolean;
  /** 0 mirror to 1 matte. */
  rough?: number;
  /** Polished plastic or glass over something (a pump's face, a light's cover): how rough, 0 a mirror. Takes the studio's lights whole. */
  gloss?: number;
  map?: THREE.Texture; alphaMap?: THREE.Texture; roughMap?: THREE.Texture; bump?: THREE.Texture; bumpScale?: number;
  /** The map's colors also glow (lit logos). */
  emap?: boolean;
  /** A printed or cut-out shape: the map's alpha decides what shows. */
  cutout?: boolean;
  side?: THREE.Side; glass?: boolean;
  /** How much of the room the part reflects, at most MATTE.env. */
  envI?: number;
}
export type MakeMat = (color: THREE.ColorRepresentation, o?: MatOpts) => THREE.Material;

export interface Kit {
  M: MakeMat;
  /** Fan rotors register here so the view can spin them. A view whose fans stand still leaves it out. */
  spin?(rotor: THREE.Object3D): void;
  /** The PC's light color, for RGB parts. */
  accent: string;
}

/**
 * How much of the room every 3D view's parts reflect. Rig draws parts matte, like a product shot on a soft white
 * stage: a part's own finish (metal, rough) still tells metal from plastic, but no face turns into a white mirror of the
 * room. Glass keeps its smooth surface and takes the same small share of the room.
 */
export const MATTE = { env: 0.7, minRough: 0.34, metal: 1, metalEnv: 1.15, metalMinRough: 0.16 };

/**
 * What every material in every 3D view shares, set from the scene's theme: how light black is drawn (SceneTheme.blackLevel)
 * and the light along the silhouettes of dark parts (edgeLight, in edgeColor). One set of values, so a new theme needs
 * no new shaders.
 */
export const LOOK = {
  // The light theme's values (themes.ts) until a PC view sets its theme's.
  edgeColor: { value: new THREE.Color("#ffffff") }, edgeStrength: { value: 0.3 }, blackLevel: { value: 0.036 },
  /** What the glass shows of a tall light in the room, and how high the glass reaches. */
  gleam: { value: new THREE.Color(0.07, 0.07, 0.075) }, gleamTop: { value: 4.6 },
};
/**
 * How far into a wall the case's own light (gi/volume.ts) reaches, so the wall's inner face is always in it and its outer face never is:
 * half the 2 mm steel. At the steel's own thickness the outside of the top and back lay right on its edge, where rounding
 * put one pixel in the shade and the next out of it.
 */
export const AO_REACH = 0.01;
/**
 * Draws `m` with LOOK: near-black parts are lifted off black so the light has something to catch, and a dark part's
 * rounded edges and silhouette catch the edge light where they turn nearly edge-on to the camera (not a face seen at a
 * slant). A printed picture (a label, the laptop's screen) keeps its own blacks.
 */
export function lookShader(m: THREE.Material) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LOOK, GI);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 edgeColor;\nuniform float edgeStrength;\nuniform float blackLevel;")
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n#ifdef RIG_CASE_LIGHT\n${GI_PARS}\n#endif`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>\n#ifdef RIG_CASE_LIGHT\n${giFragment(AO_REACH)}\n#endif`)
      // White paint reflects nearly all the light, but not quite: near-white is eased down a little (to about 0.9), so a
      // white case's lit faces keep a trace of shading without going grey.
      .replace("#include <color_fragment>", "#include <color_fragment>\n#ifndef USE_MAP\ndiffuseColor.rgb = mix(vec3(blackLevel), vec3(1.0), diffuseColor.rgb);\ndiffuseColor.rgb = min(diffuseColor.rgb, 0.04 + 0.92 * diffuseColor.rgb);\n#endif")
      // Plastic, paint and solder mask have a fine texture that breaks up the sheen a perfectly smooth face would show: they
      // take half the reflections, or a black board mirrors the lights and reads as dark metal. Bare metal keeps all its own.
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#if defined( STANDARD ) && ! defined( RIG_GLOSS )\nmaterial.specularColor *= mix(0.5, 1.0, metalnessFactor);\n#endif")
      // A curve too tight for the screen turns its one bright line into a row of dots: there the shine is spread out instead.
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n#ifdef STANDARD\n{ float bend = length(fwidth(normal)); reflectedLight.directSpecular /= 1.0 + 5.0 * bend; reflectedLight.indirectSpecular /= 1.0 + 1.5 * bend; }\n#endif")
      // A light is white where it's brightest and shows its color only toward its edges.
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef RIG_LAMP\n{ float hot = max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)); totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(hot), 0.85 * smoothstep(0.9, 1.9, hot)); }\n#endif")
      .replace("#include <opaque_fragment>", `{
        float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float facing = saturate(dot(normal, normalize(vViewPosition)));
        // Only where the surface turns away: a flat side seen edge on is thinner than a pixel, and lit it was a row of bright
        // dashes along every blade and frame.
        float turn = fwidth(facing), curve = smoothstep(0.004, 0.03, turn) * (1.0 - smoothstep(0.2, 0.5, turn));
        outgoingLight += edgeColor * edgeStrength * curve * smoothstep(0.8, 1.0, 1.0 - facing) * (1.0 - smoothstep(0.04, 0.3, lum));
      }
      // White paint seen edge on gives back a little less, so a white case keeps its outline on a white page.
      outgoingLight *= 1.0 - 0.2 * smoothstep(0.45, 0.8, dot(diffuseColor.rgb, vec3(0.333))) * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
      // A light far brighter than white would win every pixel its edge only grazes, and the edge would step.
      outgoingLight = min(outgoingLight, vec3(2.4));
      #include <opaque_fragment>`)
      // Holes too small to draw one by one melt into an even sheet sooner than the screen's own sampling would have them: left
      // to that, mesh draws waves and stripes that crawl as the PC turns.
      .replace("#include <alphamap_fragment>", "#ifdef USE_ALPHAMAP\ndiffuseColor.a *= texture2D(alphaMap, vAlphaMapUv, 0.35).g;\n#endif");
  };
  m.customProgramCacheKey = () => "rig-edge";
}
/** A part's finish as drawn: rougher and a little less metallic than asked, so nothing reads as glossy. */
export const matteRough = (rough: number) => MATTE.minRough + (1 - MATTE.minRough) * rough;

/** Physically based material for the "real" finish and the board view, drawn matte (MATTE). */
export function realMaterial(color: THREE.ColorRepresentation, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const op = o.op ?? 1;
  const m = o.glass ? new THREE.MeshPhysicalMaterial() : new THREE.MeshStandardMaterial();
  m.color.set(color);
  const bare = !!o.metal;
  m.metalness = bare ? MATTE.metal : 0;
  m.roughness = matteRough(o.rough ?? 0.6);
  m.envMapIntensity = MATTE.env;
  // Bare metal (aluminium trim, fins, heatpipes) is satin, not matte: a little smoother and a little more of the room,
  // so its chamfers carry a soft line of light. Plastic and paint stay matte.
  if (bare) { m.roughness = MATTE.metalMinRough + (1 - MATTE.metalMinRough) * (o.rough ?? 0.6); m.envMapIntensity = MATTE.metalEnv; }
  if (o.gloss !== undefined) { m.roughness = o.gloss; m.envMapIntensity = 1; m.defines = { ...m.defines, RIG_GLOSS: "" }; }
  m.opacity = op;
  m.transparent = op < 1 || !!o.cutout;
  m.depthWrite = op >= 0.5 && !o.cutout;
  m.side = o.side ?? THREE.FrontSide;
  if (o.map) m.map = o.map;
  // Fine mesh and vents blend their holes in: up close each hole shows, and further away the alpha map's smaller copies
  // (mipmaps) average them into an even see-through sheet. A hashed or hard cut drew far-off mesh as noisy dots.
  if (o.alphaMap) { m.alphaMap = o.alphaMap; m.transparent = true; m.depthWrite = false; m.alphaTest = 0.002; m.userData.blend = true; }
  if (o.roughMap) m.roughnessMap = o.roughMap;
  if (o.bump) { m.bumpMap = o.bump; m.bumpScale = o.bumpScale ?? 1; }
  if (o.emissive) {
    m.emissive.set(o.emissive);
    m.emissiveIntensity = o.ei ?? 1;
    if (o.emap && o.map) m.emissiveMap = o.map;
  }
  if (o.cutout) { m.alphaTest = 0.04; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.userData.cutout = true; }
  // Glass stays smooth, so it still reads as glass, but takes no more of the room than anything else.
  if (o.glass) { m.roughness = 0.08; m.metalness = 0; m.envMapIntensity = GLASS.env; }
  if (o.envI !== undefined) m.envMapIntensity = Math.min(o.envI, bare ? MATTE.metalEnv : MATTE.env);
  if (o.glass) glassShader(m, op);
  else lookShader(m);
  return m;
}

/**
 * Glass as glass is: it passes what's behind it, dimmed by its tint (`op`), and adds only what it reflects. Drawn as a
 * plain see-through sheet, its own lit color covered the inside in a grey veil and its reflections were cut to the same
 * small share; here the lit color counts for a fraction of `op` and the reflections count whole (premultiplied blending),
 * so the parts behind stay clear and the pane still shows a faint sheen of the studio. When the pane fades (a PC coming
 * apart), its reflections fade with it.
 */
function glassShader(m: THREE.MeshStandardMaterial, op: number) {
  m.premultipliedAlpha = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.glassBase = { value: Math.max(op, 0.01) };
    sh.uniforms.gleam = LOOK.gleam; sh.uniforms.gleamTop = LOOK.gleamTop;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float glassBase;\nuniform vec3 gleam;\nuniform float gleamTop;")
      .replace("#include <opaque_fragment>", `outgoingLight = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * diffuseColor.a * ${GLASS.haze.toFixed(3)}
        + (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * saturate(diffuseColor.a / glassBase);
      {
        // One broad soft light in the room, mirrored in the pane where its flat face puts it, so it drifts across as the PC turns.
        vec3 at = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz, away = normalize(at - cameraPosition);
        vec3 face = normalize((vec4(normal, 0.0) * viewMatrix).xyz), back = reflect(away, face);
        vec3 side = abs(face.x) > 0.7 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        vec3 on = at + back * 4.0 / max(0.2, dot(back, face));
        // It comes and goes softly: with an edge to it, it reads as a wedge of fog.
        float s = mod(dot(on, side) + on.y * 0.7 + 0.6, 8.0);
        float lit = smoothstep(0.0, 0.9, s) * (1.0 - smoothstep(0.7, 2.6, s)) * smoothstep(0.25, 1.05, at.y / gleamTop);
        float graze = pow(1.0 - saturate(dot(-away, face)), 3.0);
        outgoingLight += gleam * lit * (1.0 + 4.0 * graze) * saturate(diffuseColor.a / glassBase);
      }
      #include <opaque_fragment>`)
      .replace("#include <premultiplied_alpha_fragment>", "");
  };
  m.customProgramCacheKey = () => "rig-glass";
}
/** How much of glass's own lit color shows over what's behind it, as a share of its tint, and how much of the room it
 *  reflects: enough for a faint sheen of the studio's lights, not so much that the room's grey veils a dark case's inside. */
export const GLASS = { haze: 0.12, env: 0.04 };

// ---------- textures ----------
const texCache = new Map<string, THREE.Texture>();
const shared = new Set<THREE.Texture>();
/** Painted textures are kept for every build that uses them; a model being freed leaves them alone. */
export const isSharedTexture = (t: THREE.Texture) => shared.has(t);
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/** A texture painted on a canvas once and shared. Data maps (roughness, alpha) skip the color space. */
export function canvasTex(key: string, w: number, h: number, draw: Draw, o: { data?: boolean; repeat?: [number, number] } = {}) {
  let t = texCache.get(key);
  if (!t) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (g) draw(g, w, h);
    t = new THREE.CanvasTexture(c);
    if (!o.data) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    texCache.set(key, t);
    shared.add(t);
  }
  if (!o.repeat) return t;
  const r = t.clone();
  r.wrapS = r.wrapT = THREE.RepeatWrapping;
  r.repeat.set(...o.repeat);
  r.needsUpdate = true;
  return r;
}

/** Repeatable random numbers, so painted textures come out the same every time. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fine streaks for brushed aluminum, as a roughness map. */
export function brushed(repeat: [number, number] = [1, 1]) {
  return canvasTex("brushed", 256, 256, (g, w, h) => {
    const r = rng(7);
    g.fillStyle = "#7a7a7a"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const y = r() * h, v = Math.round(90 + r() * 80);
      g.fillStyle = `rgba(${v},${v},${v},${0.15 + r() * 0.3})`;
      g.fillRect(0, y, w, 0.6 + r() * 1.2);
    }
  }, { data: true, repeat });
}

/** Round holes, as an alpha map: white is metal, black is a hole. */
export function perforated(key: string, repeat: [number, number], hole = 0.32, hex = true) {
  return canvasTex(`perf-${key}-${hole}-${hex}`, 64, 64, (g) => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#000";
    const pts = hex ? [[16, 16], [48, 16], [0, 48], [32, 48], [64, 48]] : [[16, 16], [48, 16], [16, 48], [48, 48]];
    for (const [x, y] of pts) { g.beginPath(); g.arc(x, y, 32 * hole, 0, Math.PI * 2); g.fill(); }
  }, { data: true, repeat });
}

export interface TextOpts { color?: string; weight?: number; family?: string; italic?: boolean; spacing?: number; size?: number; glow?: string }

/** A line of printed text on a transparent canvas, and its width over its height. */
export function textTex(text: string, o: TextOpts = {}) {
  const size = o.size ?? 96;
  const font = `${o.italic ? "italic " : ""}${o.weight ?? 800} ${size}px ${o.family ?? "Arial, Helvetica, 'DejaVu Sans', sans-serif"}`;
  const spacing = o.spacing ?? 0;
  const probe = document.createElement("canvas").getContext("2d");
  let tw = size * text.length * 0.6;
  if (probe) { probe.font = font; tw = probe.measureText(text).width + spacing * size * Math.max(0, text.length - 1); }
  const pad = size * 0.2;
  const w = Math.ceil(tw + pad * 2), h = Math.ceil(size * 1.3);
  const tex = canvasTex(`text-${text}-${font}-${o.color}-${spacing}-${o.glow}`, w, h, (g) => {
    g.font = font;
    g.textBaseline = "middle";
    g.fillStyle = o.color ?? "#ffffff";
    if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = size * 0.25; }
    let x = pad;
    if (!spacing) g.fillText(text, x, h / 2);
    else for (const ch of text) { g.fillText(ch, x, h / 2); x += g.measureText(ch).width + spacing * size; }
  });
  return { tex, aspect: w / h };
}

/** Printed text as a flat plate facing +Z, `height` tall (the text's cap area is about 70% of it). */
export function decal(kit: Kit, text: string, height: number, o: TextOpts & { rough?: number; lit?: number } = {}) {
  const { tex, aspect } = textTex(text, o);
  const m = kit.M("#ffffff", { map: tex, cutout: true, rough: o.rough ?? 0.6, ...(o.lit ? { emissive: "#ffffff", ei: o.lit, emap: true } : {}) });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(height * aspect, height), m);
  mesh.renderOrder = 2;
  return mesh;
}

/** Rainbow light for RGB parts, as a strip texture. */
export function rgbStrip(stops = ["#ff3b6b", "#ff9a3b", "#ffe14a", "#4dff9a", "#3bc7ff", "#7a5cff", "#ff3bd5"]) {
  return canvasTex(`rgb-${stops.join()}`, 256, 8, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    stops.forEach((s, i) => grad.addColorStop(i / (stops.length - 1), s));
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
}

// ---------- shapes ----------
export const mm = (v: number) => v / 100;

/** A box with softly rounded edges, centered on (x, y, z). */
export function rbox(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, r?: number) {
  const rad = r ?? Math.min(0.012, Math.min(w, h, d) * 0.3);
  const g = rad > 0.002 ? new RoundedBoxGeometry(w, h, d, 2, rad) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** A box from its min and max corners. */
export function span(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material, r?: number) {
  return rbox(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, r);
}

/** Marks a piece that moves aside when its part is shown alone, so you can see inside: a cooler's fans lift off its fins,
 *  as they unclip for cleaning. Parts that are never taken apart, like a graphics card or a memory stick, stay shut. */
export function opensBy<T extends THREE.Object3D>(piece: T, x: number, y: number, z: number): T {
  piece.userData.open = [x, y, z];
  return piece;
}

/** Moves every marked piece of a part k of the way out (0 shut, 1 open). */
export function openUp(part: THREE.Object3D, k: number) {
  part.traverse((o) => {
    const by = o.userData.open as [number, number, number] | undefined;
    if (!by) return;
    const from = (o.userData.openFrom ??= o.position.clone()) as THREE.Vector3;
    o.position.set(from.x + by[0] * k, from.y + by[1] * k, from.z + by[2] * k);
  });
}

export function roundRect(w: number, h: number, r: number, cx = 0, cy = 0) {
  const s = new THREE.Shape();
  const x0 = cx - w / 2, y0 = cy - h / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x0 + w - r, y0); s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  s.lineTo(x0 + w, y0 + h - r); s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  s.lineTo(x0 + r, y0 + h); s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}
/** A round hole of n straight sides, so a big hole can be smooth and a small one cheap in the same outline. */
const circle = (r: number, x = 0, y = 0, n = 64) =>
  new THREE.Path(Array.from({ length: n }, (_, i) => new THREE.Vector2(x + r * Math.cos(-(i / n) * Math.PI * 2), y + r * Math.sin(-(i / n) * Math.PI * 2))));

/** A flat outline (drawn in X and Z) made thick along Y, from y0 up. Lies like a plate on a card's face. */
export function plateXZ(shape: THREE.Shape, depth: number, y0: number, bevel = 0) {
  // The shape is drawn with its second axis as -Z so the turn below is a rotation, not a mirror.
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 28 });
  g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, y0, 0, -1, 0, 0, 0, 0, 0, 1));
  return g;
}
/** Shape points in X and Z for plateXZ. */
const xz = (pts: [number, number][]) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Vector3[], rot?: THREE.Euler[]) {
  const im = new THREE.InstancedMesh(geo, mat, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  at.forEach((p, i) => { q.setFromEuler(rot?.[i] ?? new THREE.Euler()); im.setMatrixAt(i, m.compose(p, q, one)); });
  im.castShadow = true; im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/** Bent pipes as one mesh: each path through its points, with rounded ends unless the caller caps them itself. */
function pipes(paths: THREE.Vector3[][], r: number, mat: THREE.Material, roundEnds = true) {
  const geos: THREE.BufferGeometry[] = [];
  for (const p of paths) {
    const curve = new THREE.CatmullRomCurve3(p, false, "centripetal");
    // A pipe is thin on screen even close up: ten sides and six steps between bends look as round as more.
    geos.push(new THREE.TubeGeometry(curve, Math.max(12, p.length * 6), r, 10, false).toNonIndexed());
    if (roundEnds) for (const end of [p[0], p[p.length - 1]]) {
      const cap = new THREE.SphereGeometry(r, 10, 5).toNonIndexed();
      cap.translate(end.x, end.y, end.z);
      geos.push(cap);
    }
  }
  for (const g of geos) { g.deleteAttribute("uv"); }
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.castShadow = true;
  return mesh;
}

// ---------- fans ----------
/** Frosted plastic, as fan blades are moulded in. */
const FROST = "#bcbfc5";
/**
 * A frosted cover over a light. Rig doesn't know whether the light is on, so by itself it barely glows: `lamp` marks it for
 * a view that lights its PC to turn up.
 */
function lamp(kit: Kit, ei = 0.1) {
  const m = kit.M("#aeb1b7", { rough: 0.5, emissive: "#ffffff", ei });
  m.userData.lamp = true;
  m.defines = { ...m.defines, RIG_LAMP: "" };
  return m;
}
export interface FanLook {
  blades: number; blade: string;
  /** Square frame color; missing for a frameless graphics card fan that sits in its shroud. */
  frame?: string;
  hub?: string; sticker?: { text: string; bg: string; color: string };
  /** A ring joining the blade tips (ASUS Axial-tech, Founders Edition). */
  ring?: boolean;
  /** Blade tips joined in pairs (MSI TORX). */
  pairs?: boolean;
  /** Rubber corner pads. */
  pads?: string;
  /** Frosted rings round the opening, front and back, with a light behind them (RGB fans). */
  rgb?: string;
  /** How far blades sweep (radians) and how much of the circle they fill (0 to 1). */
  sweep?: number; fill?: number;
  /** Frame outside size when not square (Noctua NF-A15 is 150 by 140). */
  w?: number; h?: number;
}

/** Gives every corner of a shape one color, so pieces of different plastics can be one mesh in one white material. */
function tinted(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
/** The white material that tinted shapes are drawn in. */
function tintMat(kit: Kit, o: MatOpts) {
  const m = kit.M("#ffffff", o);
  m.vertexColors = true;
  return m;
}
/**
 * Blades as one closed shape: each a swept aerofoil, thickest near its leading edge, steeper at the root than at the tip,
 * cupped, its tip corners rounded. The faces share their normals round the leading edge, so a highlight rolls over it.
 */
function bladesGeometry(n: number, r0: number, r1: number, depth: number, sweep: number, fill: number, roundTip: boolean, thick: number) {
  const NR = 9, NC = 8;
  const pos: number[] = [], idx: number[] = [], across: number[] = [];
  const place = (b: number, i: number, j: number, face: 1 | -1) => {
    const f = 1 - (1 - i / NR) ** 1.5, t = (1 - Math.cos((j / NC) * Math.PI)) / 2 - 0.5;
    // The tip's corners fall back from the circle, more at the trailing edge, as a moulded blade's are cut.
    const corner = roundTip ? f ** 5 * (0.16 * Math.abs(2 * t) ** 4 + 0.05 * Math.max(0, t)) : 0;
    const r = r0 + (r1 - r0) * (f - corner);
    const width = ((Math.PI * 2) / n) * fill * (1.1 - 0.12 * f);
    const a = (b / n) * Math.PI * 2 + sweep * f ** 1.7 + width * t;
    const x = t + 0.5;
    const body = thick * (1 - 0.35 * f) * (2.2 * Math.sqrt(x) - 1.1 * x - 1.8 * x * x + 0.7 * x ** 3 + 0.12);
    across.push(x, 0);
    const z = -t * depth * (1 - 0.34 * f) + depth * 0.42 * (0.25 - t * t) + (face * body) / 2;
    return [r * Math.cos(a), r * Math.sin(a), z] as const;
  };
  for (let b = 0; b < n; b++) {
    const s = pos.length / 3, row = 2 * NC + 1;
    // Round the section: back along the far face from the trailing edge to the leading one, then along the near face.
    for (let i = 0; i <= NR; i++) {
      for (let j = NC; j > 0; j--) pos.push(...place(b, i, j, -1));
      for (let j = 0; j <= NC; j++) pos.push(...place(b, i, j, 1));
    }
    for (let i = 0; i < NR; i++) for (let j = 0; j < row - 1; j++) {
      const a = s + i * row + j, c = a + row;
      idx.push(a, c, a + 1, c, c + 1, a + 1);
    }
    // The trailing edge and the tip keep corners of their own, so they stay crisp.
    const te = pos.length / 3;
    for (let i = 0; i <= NR; i++) pos.push(...place(b, i, NC, 1), ...place(b, i, NC, -1));
    for (let i = 0; i < NR; i++) { const p = te + i * 2; idx.push(p, p + 2, p + 1, p + 2, p + 3, p + 1); }
    const tip = pos.length / 3;
    for (let j = 0; j <= NC; j++) pos.push(...place(b, NR, j, 1), ...place(b, NR, j, -1));
    for (let j = 0; j < NC; j++) { const p = tip + j * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(across, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A hub sticker: a printed disc with a fine ring and the maker's name. */
function sticker(kit: Kit, r: number, s: NonNullable<FanLook["sticker"]>) {
  const tex = canvasTex(`sticker-${s.text}-${s.bg}-${s.color}`, 256, 256, (g) => {
    g.fillStyle = s.bg; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
    g.strokeStyle = s.color; g.globalAlpha = 0.35; g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1; g.fillStyle = s.color; g.textAlign = "center"; g.textBaseline = "middle";
    const size = Math.min(70, 300 / Math.max(3, s.text.length) * 1.35);
    g.font = `800 ${size}px Arial, Helvetica, sans-serif`;
    g.fillText(s.text, 128, 130);
  });
  return new THREE.Mesh(new THREE.CircleGeometry(r, 32), kit.M("#ffffff", { map: tex, rough: 0.45 }));
}

/** Shades a shape as one curve wherever its faces meet at less than `angle` (radians), and flat everywhere else. */
function creased(g: THREE.BufferGeometry, angle: number) {
  // three.js takes corners within a hundredth of a unit for one: a millimetre here, as wide as a whole bevel.
  return toCreasedNormals(g.scale(100, 100, 100), angle).scale(0.01, 0.01, 0.01);
}

/** A turned shape about Z from a profile of (radius, z) points, without texture coordinates. Its outside faces right of the
 *  way the profile runs, seen with the axis upward. */
function turned(profile: [number, number][], seg: number) {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  g.deleteAttribute("uv");
  // Curves shade as curves, and where the profile turns a corner its faces stay flat right up to it.
  return creased(g, 0.7);
}

/** Joins shapes into one (all made alike, with or without texture coordinates). */
function joined(geos: THREE.BufferGeometry[]) {
  const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(flat, false);
  for (const g of [...geos, ...flat]) if (g !== out) g.dispose();
  return out;
}
/** Shapes in their own colors, joined into one for tintMat. */
function tintedTogether(list: [THREE.BufferGeometry, THREE.ColorRepresentation][]) {
  return joined(list.map(([g, c]) => { g.deleteAttribute("uv"); return tinted(g, c); }));
}

/**
 * Shapes built once and shared by every part that draws them alike: a PC has many fans of one size, and the frame and
 * blades cost the most to build. Nothing changes a shape after it's made; freeing a model only drops its GPU copy, which
 * the next model that uses the shape makes again.
 */
const shapeCache = new Map<string, THREE.BufferGeometry>();
function kept(key: string, make: () => THREE.BufferGeometry) {
  let g = shapeCache.get(key);
  if (!g) { g = make(); shapeCache.set(key, g); }
  return g;
}

/** A flat outline made `depth` thick along Z from z0, every edge rounded by `b` without growing the outline. */
function slabZ(s: THREE.Shape, z0: number, depth: number, b: number, curve = 10, steps = 2) {
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: steps, curveSegments: curve });
  g.translate(0, 0, z0 + b);
  // Round corners shade as one curve. The bevel stays its own facets: smoothed into a face, it drags a fan of shading over it.
  return creased(g, 0.25);
}

/** Where the walls of a fan's frame stand, from the blades' circle out. */
const fanRadii = (size: number) => ({ tip: size * 0.444, duct: size * 0.456, mouth: size * 0.482 });

/**
 * One corner of a fan frame, for the corner at +X +Y. A pad is a square with its inner corner cut off clear of the opening
 * (`clear` from the axle) and the screw's hole through it; a post between the lips (no `hole`) reaches in to the duct.
 */
function cornerShape(fw: number, fh: number, size: number, clear: number, grow: number, hole = 0) {
  const x = fw / 2 + grow, y = fh / 2 + grow, cr = size * 0.07, e = size * 0.01;
  const reach = hole ? size * 0.165 : Math.min(x, y) - clear / Math.SQRT2;
  const s = new THREE.Shape(), ax = x - reach, ay = y - reach, cut = clear * Math.SQRT2 - ax - ay;
  s.moveTo(x, ay + e);
  s.lineTo(x, y - cr); s.quadraticCurveTo(x, y, x - cr, y);
  s.lineTo(ax + e, y); s.quadraticCurveTo(ax, y, ax, y - e);
  if (cut > size * 0.01) { s.lineTo(ax, ay + cut); s.lineTo(ax + cut, ay); } else s.lineTo(ax, ay);
  s.lineTo(x - e, ay); s.quadraticCurveTo(x, ay, x, ay + e);
  if (hole) s.holes.push(circle(hole, fw / 2 - size * 0.06, fh / 2 - size * 0.06, 20));
  return s;
}
/** The +X +Y corner's piece at all four corners: turned, not mirrored, so each still faces out. */
function atCorners(make: (w: number, h: number) => THREE.BufferGeometry, fw: number, fh: number) {
  return [0, 1, 2, 3].map((k) => make(k % 2 ? fh : fw, k % 2 ? fw : fh).rotateZ((k * Math.PI) / 2));
}

/**
 * A fan's frame as one mesh, `thick` deep and centered on z = 0, moulded as a real one is: a thin lip at the front and the
 * back with a round opening, the duct between them, solid posts in the corners, rubber pads over the corners, and behind
 * the blades the motor on its swept struts. From the side, as the fans under a radiator are seen, the duct's curve shows
 * between the posts.
 */
function fanFrameGeometry(fw: number, fh: number, thick: number, size: number, hubR: number, look: FanLook) {
  const { duct, mouth } = fanRadii(size), frame = look.frame!, zf = thick / 2;
  const lip = thick * 0.17, b = Math.min(size * 0.007, lip * 0.3), flare = thick * 0.2;
  const list: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  const face = roundRect(fw, fh, size * 0.07);
  face.holes.push(circle(mouth, 0, 0, 64));
  const plate = slabZ(face, zf - lip, lip, b, 10, 2);
  list.push([plate, frame], [plate.clone().translate(0, 0, lip - thick), frame]);
  // The duct's inside, and its outside between the lips.
  list.push([turned([[duct, zf - flare], [duct, flare - zf]], 64), frame]);
  const shell = duct + size * 0.011;
  list.push([turned([[shell, lip - zf - 0.002], [shell, zf - lip + 0.002]], 64), frame]);
  // Each lip closes onto it, or a slit round the opening shows the far side's flare as a bright dot.
  for (const [a, b2, z] of [[shell - 0.001, mouth + b * 2, zf - lip], [mouth + b * 2, shell - 0.001, lip - zf]]) list.push([turned([[a, z], [b2, z]], 64), frame]);
  if (!look.rgb) for (const g of mouths(size, thick)) list.push([g, frame]);
  for (const g of atCorners((w, h) => slabZ(cornerShape(w, h, size, shell - 0.005, -size * 0.006), lip - zf - 0.004, thick - 2 * lip + 0.008, 0.002, 10, 1), fw, fh)) list.push([g, frame]);
  if (look.pads) {
    const pads = atCorners((w, h) => slabZ(cornerShape(w, h, size, mouth + size * 0.016, size * 0.002, size * 0.02), zf - lip - 0.004, lip + 0.01, size * 0.004, 10, 2), fw, fh);
    for (const p of pads) list.push([p.clone().rotateX(Math.PI), look.pads], [p, look.pads]);
  }
  // The motor's cup, its back a shallow dome inside a rim.
  const zb = -zf + 0.004, cup = hubR * 1.04;
  list.push([turned([[0, zb + 0.004], [cup * 0.5, zb + 0.003], [cup * 0.8, zb + 0.006], [cup * 0.84, zb], [cup * 0.95, zb], [cup, zb + cup * 0.05], [cup, zb + thick * 0.24], [0, zb + thick * 0.24]], 40), frame]);
  for (let i = 0; i < 4; i++) list.push([strutGeometry(i * (Math.PI / 2) + 0.35, cup * 0.96, duct + size * 0.004, size * (i === 3 ? 0.05 : 0.026), zb + 0.002, thick * 0.13), frame]);
  return tintedTogether(list);
}
/** The opening's flare at the front and the back, from the lip's edge in to the duct. */
function mouths(size: number, thick: number) {
  const { duct, mouth } = fanRadii(size), zf = thick / 2, flare = thick * 0.2, w = mouth - duct;
  const arc = [0, 1, 2, 3, 4, 5].map((k) => { const a = (k / 5) * (Math.PI / 2); return [mouth + 0.002 - (w + 0.002) * Math.sin(a), zf - 0.001 - flare * (1 - Math.cos(a))] as [number, number]; });
  return [turned(arc, 64), turned(arc.map(([r, z]) => [r, -z] as [number, number]).reverse(), 64)];
}
/** One strut from the motor to the duct, leaning as it goes out, rounded along its edges. */
function strutGeometry(a0: number, r0: number, r1: number, w: number, z0: number, depth: number) {
  const N = 5, left: THREE.Vector2[] = [], right: THREE.Vector2[] = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N, r = r0 + (r1 - r0) * f, a = a0 + 0.42 * f ** 1.4, half = ((w / 2) * (1.15 - 0.3 * f)) / r;
    left.push(new THREE.Vector2(r * Math.cos(a - half), r * Math.sin(a - half)));
    right.push(new THREE.Vector2(r * Math.cos(a + half), r * Math.sin(a + half)));
  }
  return slabZ(new THREE.Shape([...left, ...right.reverse()]), z0, depth, Math.min(w, depth) * 0.22, 1, 1);
}

/** How a lit fan's blades take the light of the rings round them, as milky plastic does: most at the tips, dying away toward
 *  the hub (v runs from the axle to the tips), less through the thick of the blade than its thin trailing edge (u runs across
 *  it from the leading edge). Used only by a view that turns the lamps up. */
const bladeGlow = () => canvasTex("fan-blade-glow", 64, 128, (g, w, h) => {
  const out = g.createLinearGradient(0, h, 0, 0);
  for (const [t, v] of [[0, 0], [0.36, 14], [0.5, 44], [0.68, 104], [0.84, 176], [0.95, 234], [1, 255]]) out.addColorStop(t, `rgb(${v},${v},${v})`);
  g.fillStyle = out; g.fillRect(0, 0, w, h);
  const thick = g.createLinearGradient(0, 0, w, 0);
  for (const [t, a] of [[0, 0], [0.06, 0.24], [0.3, 0.38], [0.65, 0.18], [1, 0]]) thick.addColorStop(t, `rgba(0,0,0,${a})`);
  g.fillStyle = thick; g.fillRect(0, 0, w, h);
});
/** A lit ring's frosted cover: brightest along its middle, over the light behind it, and softer out to both its edges. */
const ringGlow = () => canvasTex("fan-ring-glow", 4, 64, (g, w, h) => {
  const grad = g.createLinearGradient(0, 0, 0, h);
  for (const [t, v] of [[0, 80], [0.18, 146], [0.42, 236], [0.56, 255], [0.7, 216], [0.88, 138], [1, 72]]) grad.addColorStop(t, `rgb(${v},${v},${v})`);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
});

/** A fan's hub and blades as one shape, each in its own plastic. */
function rotorGeometry(look: FanLook, thick: number, size: number, hubR: number, tipR: number) {
  const hub = look.hub ?? look.blade, sweep = look.sweep ?? -0.55;
  const z0 = -thick * 0.25, z1 = thick * 0.4, e = Math.min(hubR * 0.2, thick * 0.14);
  const edge: [number, number][] = [0, 1, 2, 3, 4].map((k) => { const a = (k / 4) * (Math.PI / 2); return [hubR - e + e * Math.cos(a), z1 - e + e * Math.sin(a)]; });
  // A cap with a print stays flat under it; a plain one is a shallow dome with a fine groove round it.
  const cap: [number, number][] = look.sticker ? [[hubR * 0.88, z1], [hubR * 0.87, z1 - 0.002], [0, z1 - 0.002]]
    : [[hubR * 0.76, z1 + e * 0.1], [hubR * 0.745, z1 - 0.005], [hubR * 0.715, z1 - 0.005], [hubR * 0.7, z1 + e * 0.16], [hubR * 0.45, z1 + e * 0.34], [hubR * 0.2, z1 + e * 0.43], [0, z1 + e * 0.45]];
  const list: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [[turned([[0, z0], [hubR, z0], ...edge, ...cap], 48), hub]];
  list.push([bladesGeometry(look.blades, hubR * 0.95, tipR, thick * (look.rgb ? 0.46 : 0.6), sweep, look.fill ?? 0.8, !look.ring && !look.pairs, size * 0.0135), look.blade]);
  const t = size * 0.006;
  const band = (half: number, from?: number, by?: number) => {
    const g = new THREE.LatheGeometry([[tipR - t, half], [tipR - t, -half], [tipR + t / 2, -half], [tipR + t / 2, half], [tipR - t, half]].map(([r, z]) => new THREE.Vector2(r, z)), by ? 12 : 64, from === undefined ? 0 : from + Math.PI / 2, by ?? Math.PI * 2);
    return g.toNonIndexed().rotateX(Math.PI / 2);
  };
  if (look.ring) { const g = band(thick * 0.15); g.computeVertexNormals(); list.push([g, look.blade]); }
  // TORX: an arc ties each pair of blade tips together
  if (look.pairs) for (let i = 0; i + 1 < look.blades; i += 2) {
    const g = band(thick * 0.11, (i / look.blades) * Math.PI * 2 + sweep - 0.18, (Math.PI * 2) / look.blades + 0.36);
    g.computeVertexNormals(); list.push([g, look.blade]);
  }
  return joined(list.map(([g, c]) => {
    const u = g.attributes.uv, lit = look.rgb && c === look.blade && c !== hub;
    setUV(tinted(g, c), (x, y) => [0.5, Math.hypot(x, y) / tipR]);
    if (!lit) return g;
    // Milky plastic over the dark inside of the fan: deeper toward the hub
    const uv = g.attributes.uv, col = g.attributes.color;
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, u.getX(i));
      const k = 0.07 + 0.26 * uv.getY(i) ** 2;
      col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
    }
    return g;
  }));
}

/**
 * A fan facing +Z (air in at +Z), `size` across the blades' circle, `thick` deep.
 * Its rotor, which spins about Z, is handed to kit.spin.
 */
export function makeFan(kit: Kit, size: number, thick: number, look: FanLook) {
  const g = new THREE.Group();
  const hubR = size * (look.frame ? 0.165 : 0.2), tipR = look.frame ? fanRadii(size).tip : size * 0.458;
  if (look.frame) {
    const fw = look.w ?? size, fh = look.h ?? size;
    const key = [fw, fh, thick, size, look.frame, look.pads, !!look.rgb].join("|");
    const frame = new THREE.Mesh(kept(`fan-frame|${key}`, () => fanFrameGeometry(fw, fh, thick, size, hubR, look)), tintMat(kit, { rough: 0.62 }));
    frame.castShadow = true; frame.receiveShadow = true;
    g.add(frame);
    if (look.rgb) {
      const { duct, mouth } = fanRadii(size), cover = lamp(kit);
      cover.userData.gain = 1.5;
      if ("emissiveMap" in cover) { (cover as THREE.MeshStandardMaterial).emissiveMap = ringGlow(); cover.userData.gain = 1.5; }
      // v runs round the flare's curve, from the lip in to the duct
      g.add(new THREE.Mesh(kept(`fan-rings|${size}|${thick}`, () => setUV(joined(mouths(size, thick)), (x, y) => [0.5, Math.asin(THREE.MathUtils.clamp((mouth + 0.002 - Math.hypot(x, y)) / (mouth + 0.002 - duct), 0, 1)) / (Math.PI / 2)])), cover));
    }
  }
  const rotor = new THREE.Group();
  const rotorMat = tintMat(kit, { rough: 0.42 });
  if (look.rgb && "emissiveMap" in rotorMat) { (rotorMat as THREE.MeshStandardMaterial).emissiveMap = bladeGlow(); rotorMat.userData.lamp = "blades"; rotorMat.userData.gain = 1.35; }
  const shape = [size, thick, hubR, tipR, look.blades, look.blade, look.hub, look.sweep, look.fill, look.ring, look.pairs, !!look.sticker, !!look.rgb].join("|");
  rotor.add(new THREE.Mesh(kept(`fan-rotor|${shape}`, () => rotorGeometry(look, thick, size, hubR, tipR)), rotorMat));
  if (look.sticker) {
    const st = sticker(kit, hubR * 0.86, look.sticker);
    st.position.z = thick * 0.4 - 0.001;
    rotor.add(st);
  }
  g.add(rotor);
  if (kit.spin) {
    rotor.userData.blades = look.blades;
    rotor.traverse((o) => { o.userData.noShadow = true; });
    kit.spin(rotor);
    g.add(spinBlur(kit, look, hubR * 0.96, look.frame ? fanRadii(size).duct : tipR, thick * 0.34));
  }
  g.add(fanHitArea(tipR));
  return g;
}

/**
 * How fast a fan turns on screen, in radians a second: with its reading, but never more than a third of the way from one
 * blade to the next between two frames, at the frames a second the view really draws. Any faster and the eye can't follow
 * a blade from frame to frame, so the fan seems to stutter, stand still or run backwards instead of turning.
 */
export function fanSpeed(rpm: number, blades: number, fps = 60) {
  return Math.min(rpm * 0.012, ((Math.PI * 2) / blades / 3) * fps);
}

/**
 * A still, see-through disc behind the blades, whichever side they're seen from: what the eye sees of a spinning fan.
 * Between two frames the blades turn further than the gaps between them are wide, so without it whatever is behind the fan
 * (a cooler's fins, a case wall) shows through in a new place every frame and flashes. A step darker than the blades, as
 * the gaps are, so they stand out from it. It also casts the blades' shadow, which stays put, as the turning blades cast
 * none: the view keeps its shadows while fans turn and casts them again only when something moves, so a blade's shadow
 * would sit still and jump.
 */
function spinBlur(kit: Kit, look: FanLook, r0: number, r1: number, z: number) {
  const tone = new THREE.Color(look.blade).lerp(new THREE.Color(look.frame ?? look.hub ?? look.blade), 0.6);
  const m = kit.M(tone, { op: 0.6 });
  m.userData.outlineParameters = { visible: false };
  const front = new THREE.RingGeometry(r0, r1, 64), back = front.clone().rotateY(Math.PI);
  return new THREE.Mesh(joined([front.translate(0, 0, -z), back.translate(0, 0, z)]), m);
}

const hitMaterial = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
// Every fan shares it, so rebuilding the PC leaves it be.
hitMaterial.userData.shared = true;
/**
 * A still disc over a fan's blades that's never drawn but catches the pointer. Without it the pointer falls through the
 * gaps between spinning blades, and the fan lights up and goes dark over and over while it's pointed at.
 */
export function fanHitArea(radius: number) {
  const hit = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), hitMaterial);
  hit.userData.noShadow = true;
  return hit;
}

// ---------- graphics cards ----------
// A card is built the way its maker builds it: a shroud of chamfered plates with a raised, bevelled rim round each fan,
// the maker's own trim plates and screws on top, the fin stack and heatpipe bends showing along the edges, a backplate
// with chamfered edges and its vents, the board with its gold fingers, the power plug, and the slot bracket with its vent
// slots and output openings. Fine detail (panel lines, slats, printed names) is painted once and shared, not modelled.
// Pieces that never move are joined into one shape per material, so a card draws in a handful of calls.

/** A finish: color, bare metal or not, and how rough (0 to 1). */
type Finish = [color: string, metal: boolean, rough: number];

interface GpuDesign {
  /** The shroud's body, the maker's accent plates, the fan rims, the backplate and the bracket. */
  shroud: Finish; trim: Finish; rim: Finish; back: Finish; bracket: Finish;
  /** Fin stack color: bare aluminum on most cards, black on a Founders Edition. */
  fins: string;
  fan: FanLook;
  /** How deep the shroud's body is, and how far its wall along the top edge reaches toward the backplate, as shares of the thickness. */
  depth: number; wall: number;
  /** Where the shroud rises to meet the backplate along the top edge: up to here from the bracket, and from here on to the far end,
   *  as shares of the length. The fins show between. */
  rise: [number, number];
  /** Width of the raised rim round each fan opening. */
  rimW: number;
  /** Name printed on the top edge, the side that faces the glass. */
  edge?: string; edgeColor?: string; edgeLit?: number;
  /** Lit strip on the top edge: rainbow, a soft white bar that is off until the scene lights it, or none. */
  edgeLight?: "rgb" | "white";
  backText?: string;
  /** Air passes through the far end of the card (cut-out backplate). */
  flow: boolean;
}

const gpuDesigns: Record<string, GpuDesign> = {
  tuf: {
    shroud: ["#2c2e33", false, 0.55], trim: ["#5a5f67", false, 0.5], rim: ["#6a6f77", false, 0.5], back: ["#2f3136", false, 0.55], bracket: ["#4a4d52", false, 0.5],
    fins: "#959ba2", depth: 0.3, wall: 0.46, rise: [0.34, 0.8], rimW: 0.03,
    fan: { blades: 11, blade: "#1a1b1e", ring: true, hub: "#1a1b1e", sticker: { text: "TUF", bg: "#1a1b1e", color: "#c8ccd2" }, sweep: -0.5, fill: 0.86 },
    edge: "TUF GAMING", edgeColor: "#e4e6ea", edgeLit: 0.5, backText: "TUF GAMING", flow: true,
  },
  strix: {
    shroud: ["#232428", false, 0.55], trim: ["#9a9ea5", true, 0.5], rim: ["#4a4d53", false, 0.5], back: ["#232428", false, 0.6], bracket: ["#26272b", false, 0.5],
    fins: "#959ba2", depth: 0.3, wall: 0.48, rise: [0.36, 0.78], rimW: 0.032,
    fan: { blades: 11, blade: "#121315", ring: true, hub: "#121315", sticker: { text: "ROG", bg: "#121315", color: "#e04a4a" }, sweep: -0.55, fill: 0.86 },
    edge: "ROG STRIX", edgeColor: "#f2f2f2", edgeLight: "rgb", backText: "REPUBLIC OF GAMERS", flow: true,
  },
  ventus: {
    shroud: ["#292b2f", false, 0.6], trim: ["#6d7177", false, 0.5], rim: ["#34363b", false, 0.55], back: ["#2a2b2f", false, 0.6], bracket: ["#b9bcc0", true, 0.5],
    fins: "#959ba2", depth: 0.33, wall: 0.44, rise: [0.3, 0.84], rimW: 0.022,
    fan: { blades: 9, blade: "#18191b", pairs: true, hub: "#18191b", sticker: { text: "MSI", bg: "#18191b", color: "#d0d2d6" }, sweep: -0.6, fill: 0.78 },
    edge: "VENTUS", edgeColor: "#a4a7ac", backText: "MSI", flow: false,
  },
  fe: {
    shroud: ["#1f2023", false, 0.6], trim: ["#8d9299", true, 0.45], rim: ["#8d9299", true, 0.45], back: ["#8d9299", true, 0.45], bracket: ["#9a9ea4", true, 0.5],
    fins: "#232528", depth: 0.08, wall: 0.2, rise: [1, 1], rimW: 0.026,
    fan: { blades: 7, blade: "#131416", ring: true, hub: "#131416", sweep: -0.7, fill: 0.9 },
    edge: "GEFORCE RTX", edgeColor: "#f4f6f8", edgeLit: 1.4, backText: "", flow: true,
  },
  generic: {
    shroud: ["#1f2022", false, 0.95], trim: ["#5d6065", true, 0.45], rim: ["#303236", false, 0.6], back: ["#3b3d41", true, 0.36], bracket: ["#94989f", true, 0.45],
    fins: "#a3a8ae", depth: 0.32, wall: 0.45, rise: [0.3, 0.82], rimW: 0.022,
    fan: { blades: 9, blade: "#1b1c1e", hub: "#1b1c1e", sweep: -0.55, fill: 0.8 },
    edgeColor: "#9da1a7", flow: true,
  },
};

/** How many slots a card's bracket fills, and where the bracket's foot and top are, in the card's frame. */
export const gpuSlots = (s: Pick<GpuShape, "thick">) => Math.max(2, Math.ceil(mm(s.thick) / 0.2032));
export const gpuBracket = (s: Pick<GpuShape, "thick">) => ({ y0: 0.04 - gpuSlots(s) * 0.2032, y1: 0.04 });

/** Each output's opening in the bracket, mm (long side along the bracket); the card close-up draws its ports in them. */
const outputOpening: Record<string, { w: number; h: number }> = { hdmi: { w: 14, h: 4.5 }, dp: { w: 16, h: 4.8 }, "usb-c": { w: 8.4, h: 2.6 }, dvi: { w: 37, h: 9 } };

/** A card's still pieces, gathered by material and joined into one shape each. */
class CardPieces {
  private by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(mat: THREE.Material, geo: THREE.BufferGeometry) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (!g.attributes.uv) setUV(g, () => [0.5, 0.5]);
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    g.clearGroups();
    const list = this.by.get(mat);
    if (list) list.push(g); else this.by.set(mat, [g]);
  }
  into(parent: THREE.Object3D) {
    for (const [mat, list] of this.by) {
      const merged = list.length > 1 ? mergeGeometries(list) : list[0];
      if (list.length > 1) for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}

/** Texture coordinates worked out from each point's place. */
function setUV(g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => [number, number]) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const [u, v] = f(p.getX(i), p.getY(i), p.getZ(i)); uv[i * 2] = u; uv[i * 2 + 1] = v; }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Extrude options for a plate `depth` thick whose edges are chamfered by `b` inside its outline, so a plate never grows past
 *  the outline it's drawn from. */
const chamfered = (depth: number, b: number, curve: number, round = 1): THREE.ExtrudeGeometryOptions =>
  ({ depth: depth - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: round, curveSegments: curve });

/** A plate drawn in X and Z (see xz) filling y0 to y0 + depth: lies on a card's face. */
function faceSlab(shape: THREE.Shape, y0: number, depth: number, bevel: number, curve = 6) {
  const b = Math.min(bevel, depth / 2.2);
  const g = new THREE.ExtrudeGeometry(shape, chamfered(depth, b, curve));
  g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, y0 + b, 0, -1, 0, 0, 0, 0, 0, 1));
  return g;
}
/** A plate drawn in X and Y filling z0 to z0 + depth: stands on a card's top or bottom edge. */
function edgeSlab(pts: [number, number][], z0: number, depth: number, bevel: number) {
  const b = Math.min(bevel, depth / 2.2);
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), chamfered(depth, b, 4));
  g.translate(0, 0, z0 + b);
  // Round corners shade as one curve. The bevel stays its own facets: smoothed into a face, it drags a fan of shading over it.
  return creased(g, 0.25);
}
/** A plate drawn in Y and Z filling x0 to x0 + depth: stands across the card, like its end or its bracket. */
function endSlab(shape: THREE.Shape, x0: number, depth: number, bevel: number, round = 1) {
  const b = Math.min(bevel, depth / 2.2);
  const g = new THREE.ExtrudeGeometry(shape, chamfered(depth, b, 4, round));
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x0 + b, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  return g;
}
/** Slants a piece that runs along the card from x0 to x1: its near end leans by `from` and its far end by `to`, in X per unit of Y
 *  past yAt. */
function lean(g: THREE.BufferGeometry, x0: number, x1: number, from: number, to: number, yAt: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getX(i) - x0) / (x1 - x0)));
    p.setX(i, p.getX(i) + (p.getY(i) - yAt) * (from * (1 - t) + to * t));
  }
  g.computeVertexNormals();
  return g;
}
/** Outline points in Y and Z for endSlab. */
const yz = (pts: [number, number][]) => new THREE.Shape(pts.map(([y, z]) => new THREE.Vector2(z, -y)));
/** A rectangle with its corners cut by c, as [a, b] points. */
const cutRect = (a0: number, a1: number, b0: number, b1: number, c: number): [number, number][] =>
  [[a0 + c, b0], [a1 - c, b0], [a1, b0 + c], [a1, b1 - c], [a1 - c, b1], [a0 + c, b1], [a0, b1 - c], [a0, b0 + c]];
const boxAt = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const rectPath = (a0: number, a1: number, b0: number, b1: number) =>
  new THREE.Path([new THREE.Vector2(a0, b0), new THREE.Vector2(a0, b1), new THREE.Vector2(a1, b1), new THREE.Vector2(a1, b0)]);

/**
 * The raised rim round a fan opening, turned like a lathe part: it lines the opening, rolls over a chamfer onto a flat top
 * that catches the light and steps down into the shroud on the outside. Built facing -Y with its face at y = 0; `deep` is
 * how far the lining runs in.
 */
function fanRim(r: number, w: number, deep: number, sink: number) {
  const c = Math.min(0.007, w * 0.3);
  const pts = [[r, deep], [r, c], [r + c * 0.7, 0], [r + w - c, 0], [r + w, c], [r + w, sink]].map(([a, b]) => new THREE.Vector2(a, b));
  return new THREE.LatheGeometry(pts, 40);
}

/**
 * A plate on a card's fan face whose outer surface is tilted, so it takes the light at its own angle and reads as a
 * separate plane: its outline in X and Z (convex), its face `dRidge` out from the fan face (-T) along the line a-b and
 * falling back to `dEdge` at point c, its walls running back to `yBack`. Flat shaded.
 */
function tiltedPlate(pts: [number, number][], a: [number, number], b: [number, number], c: [number, number], dRidge: number, dEdge: number, T: number, yBack: number) {
  const ex = b[0] - a[0], ez = b[1] - a[1], len = Math.hypot(ex, ez);
  const off = (x: number, z: number) => ((x - a[0]) * ez - (z - a[1]) * ex) / len;
  const k = (dEdge - dRidge) / off(c[0], c[1]);
  const y = (x: number, z: number) => -T + Math.max(0.001, Math.min(T + yBack, dRidge + k * off(x, z)));
  const pos: number[] = [];
  const P = new THREE.Vector3(), Q = new THREE.Vector3(), R = new THREE.Vector3(), n = new THREE.Vector3();
  /** One triangle, wound so its normal points along `want` (in X and Z for walls, -Y for the face). */
  const tri = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, want: THREE.Vector3) => {
    n.subVectors(q, p).cross(R.copy(r).sub(p));
    const [u, v] = n.dot(want) >= 0 ? [q, r] : [r, q];
    pos.push(p.x, p.y, p.z, u.x, u.y, u.z, v.x, v.y, v.z);
  };
  const out = new THREE.Vector3(0, -1, 0);
  for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
    const [p, q, r] = [pts[i], pts[j], pts[l]].map(([x, z]) => new THREE.Vector3(x, y(x, z), z));
    tri(p, q, r, out);
  }
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  pts.forEach(([x0, z0], i) => {
    const [x1, z1] = pts[(i + 1) % pts.length];
    const want = new THREE.Vector3((x0 + x1) / 2 - cx, 0, (z0 + z1) / 2 - cz);
    P.set(x0, y(x0, z0), z0); Q.set(x1, y(x1, z1), z1);
    const P2 = new THREE.Vector3(x0, yBack, z0), Q2 = new THREE.Vector3(x1, yBack, z1);
    tri(P.clone(), Q.clone(), Q2, want); tri(P.clone(), Q2, P2, want);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Painted maps start light grey, not white, so print and highlights can go lighter than the surface; the material's
 *  color is raised by PAINT_LIFT to make up for it (paint()). */
const PAINT_BASE = "#808080", PAINT_LIFT = 1 / 0.2159;
/** A material for a painted map, its own color raised so the map's grey base shows the color as given. */
function paint(m: THREE.Material, color: string) {
  const c = (m as THREE.MeshStandardMaterial).color;
  if (c instanceof THREE.Color) c.set(color).multiplyScalar(PAINT_LIFT);
  return m;
}

/** The shroud's own paint: panel lines, slats, vents and small print. Also its bump, so lines read as grooves. */
function shroudTex(look: string, L: number, Hc: number, centers: number[], hr: number) {
  const W = 512, H = Math.round((W * Hc) / L);
  return canvasTex(`gpu-face-${look}-${L}-${Hc}`, W, H, (g) => {
    const X = (x: number) => (x / L) * W, Z = (z: number) => (1 - z / Hc) * H;
    g.fillStyle = PAINT_BASE; g.fillRect(0, 0, W, H);
    const r = rng(11);
    for (let i = 0; i < 1400; i++) { const v = r() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${0.02 + r() * 0.025})`; g.fillRect(r() * W, r() * H, 1, 1); }
    /** A groove: a dark line, too fine to cut. */
    const groove = (pts: [number, number][], w = 1.4) => {
      g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = w; g.beginPath();
      pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.stroke();
    };
    /** Slots in a row. */
    const slats = (x0: number, x1: number, z0: number, z1: number, n: number, slant = 0) => {
      for (let i = 0; i < n; i++) {
        const z = z0 + ((z1 - z0) * (i + 0.5)) / n, t = ((z1 - z0) / n) * 0.42;
        g.fillStyle = "rgba(0,0,0,0.72)";
        g.beginPath(); g.moveTo(X(x0), Z(z + t / 2)); g.lineTo(X(x1), Z(z + t / 2 + slant)); g.lineTo(X(x1), Z(z - t / 2 + slant)); g.lineTo(X(x0), Z(z - t / 2)); g.fill();
      }
    };
    const print = (text: string, x: number, z: number, size: number, color: string, italic = false) => {
      g.fillStyle = color; g.font = `${italic ? "italic " : ""}800 ${size * H}px Arial, Helvetica, sans-serif`; g.textBaseline = "middle"; g.fillText(text, X(x), Z(z));
    };
    const m = centers.length > 1 ? (centers[0] + centers[1]) / 2 : L * 0.6;
    if (look === "tuf") {
      // Grooves following the frame and down each side of the armor between the fans
      groove([[0.06, 0.06], [L - 0.06, 0.06]]); groove([[0.06, Hc - 0.06], [L - 0.06, Hc - 0.06]]);
      for (let i = 0; i < centers.length - 1; i++) {
        const c = (centers[i] + centers[i + 1]) / 2;
        groove([[c - 0.2, Hc - 0.06], [c - 0.05, Hc - 0.33], [c - 0.05, 0.33], [c - 0.2, 0.06]]);
        groove([[c + 0.2, Hc - 0.06], [c + 0.05, Hc - 0.33], [c + 0.05, 0.33], [c + 0.2, 0.06]]);
      }
      slats(L - 0.2, L - 0.05, 0.35, Hc - 0.35, 9);
    } else if (look === "strix") {
      // Fine diagonal texture at the ends and two cut lines through the middle
      g.save(); g.beginPath(); g.rect(0, 0, X(centers[0] - hr * 0.6), H); g.rect(X(centers[centers.length - 1] + hr * 0.6), 0, W, H); g.clip();
      g.strokeStyle = "rgba(255,255,255,0.05)"; g.lineWidth = 1;
      for (let k = -H; k < W; k += 5) { g.beginPath(); g.moveTo(k, H); g.lineTo(k + H, 0); g.stroke(); }
      g.restore();
      for (let i = 0; i < centers.length - 1; i++) {
        const c = (centers[i] + centers[i + 1]) / 2;
        groove([[c - 0.12, Hc - 0.05], [c + 0.06, 0.05]]); groove([[c + 0.02, Hc - 0.05], [c + 0.2, 0.05]]);
      }
    } else if (look === "ventus") {
      groove([[0.05, 0.05], [L - 0.05, 0.05], [L - 0.05, Hc - 0.05], [0.05, Hc - 0.05], [0.05, 0.05]], 1.2);
      slats(m - 0.04, m + 0.04, 0.12, 0.34, 5); slats(m - 0.04, m + 0.04, Hc - 0.34, Hc - 0.12, 5);
      print("VENTUS", L - 0.42, 0.09, 0.03, "rgba(200,203,208,0.5)");
    } else if (look === "fe") {
      // The black fin window beyond the fan: slats of fins showing through
      const x0 = centers[0] + hr + 0.12;
      slats(x0, L - 0.1, 0.12, Hc - 0.12, 26);
    } else {
      groove([[0.05, 0.05], [L - 0.05, 0.05]]); groove([[0.05, Hc - 0.05], [L - 0.05, Hc - 0.05]]);
    }
  });
}

/** The backplate's paint: a faint grain and the maker's name; on bare metal the brush's own streaks, and a broad sheen across
 *  it, which a flat face under soft light would not show by itself. Its panels and vents are shaped, not painted. */
function backplateTex(d: GpuDesign, look: string, L: number, Hc: number, at: { x: number; z: number; w: number }) {
  const W = 1024, H = Math.round((W * Hc) / L);
  return canvasTex(`gpu-back-${look}-${L}-${Hc}`, W, H, (g) => {
    const X = (x: number) => (x / L) * W, Z = (z: number) => (z / Hc) * H;
    g.fillStyle = PAINT_BASE; g.fillRect(0, 0, W, H);
    const r = rng(3);
    if (d.back[1]) {
      const sheen = g.createLinearGradient(W * 0.02, 0, W * 0.9, H * 0.9);
      for (const [t, v] of [[0, 84], [0.2, 102], [0.42, 128], [0.52, 132], [0.7, 104], [1, 70]]) sheen.addColorStop(t, `rgb(${v},${v},${v})`);
      g.fillStyle = sheen; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 2600; i++) { const v = r() < 0.5 ? 0 : 255, w = W * (0.15 + r() * 0.6); g.fillStyle = `rgba(${v},${v},${v},${0.02 + r() * 0.07})`; g.fillRect(r() * (W + w) - w, r() * H, w, 0.6 + r() * 0.8); }
    } else for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.035})`; g.fillRect(0, r() * H, W, 1); }
    if (d.backText) {
      g.fillStyle = look === "strix" ? "rgba(230,232,236,0.75)" : "rgba(235,237,240,0.62)";
      const size = Math.min(H * 0.14, ((X(at.w) / d.backText.length) * 1.45));
      g.font = `${look === "tuf" || look === "strix" ? "italic " : ""}800 ${size}px Arial, Helvetica, sans-serif`;
      g.textBaseline = "middle"; g.textAlign = "center";
      g.fillText(d.backText, X(at.x), Z(at.z), X(at.w));
    }
  });
}

/** A fin stack seen edge on, one fin across: the fin's edge, then the dark gap to the next, and the folded tabs that lock the
 *  fins together in two lines along it. Repeats along the card. The profile is a smooth swell, not a hard stripe: a hard edge's
 *  fine harmonics beat against the pixels as wavy moire when the stack is a few pixels a fin. */
const finStripes = () => canvasTex("gpu-fin-stripes", 32, 128, (g, w, h) => {
  for (let i = 0; i < w; i++) {
    const c = (1 + Math.cos((2 * Math.PI * (i + 0.5)) / w)) / 2;
    const k = Math.round(255 * (0.2 + 0.5 * c ** 1.4)), tab = Math.round(255 * (0.5 + 0.16 * c));
    g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(i, 0, 1, h);
    g.fillStyle = `rgb(${tab},${tab},${tab})`; for (const v of [0.2, 0.76]) g.fillRect(i, h * v, 1, h * 0.05);
  }
}, { data: true, repeat: [1, 1] });

/** The gold fingers that go into the slot: one pad, repeated along the edge. */
const fingerTex = () => canvasTex("gpu-finger", 16, 64, (g, w, h) => {
  g.fillStyle = "#1b2a22"; g.fillRect(0, 0, w, h);
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "#9c7a2e"); grad.addColorStop(0.5, "#e8c66a"); grad.addColorStop(1, "#9c7a2e");
  g.fillStyle = grad; g.beginPath(); g.roundRect(3, 4, w - 6, h - 6, 3); g.fill();
}, { repeat: [1, 1] });

/** The name makers print along the top edge, where the card's own name says it has it. */
const chipBrand = (model: string) => (/\bRTX\b/i.test(model) ? "GEFORCE RTX" : /\bGTX\b/i.test(model) ? "GEFORCE GTX" : /\bRX\s?\d/i.test(model) ? "RADEON" : undefined);

/** Where along the card its power plugs sit: the middle on a Founders Edition, past it on most others. */
export const gpuPlugAt = (s: GpuShape) => mm(s.length) * (s.look === "fe" ? 0.5 : s.look === "fe30" ? 0.53 : 0.6);

/** A 12-pin power plug standing on a card's top edge, its openings up and its backplate side at py1; with the four small
 *  sense pins of a 12V-2x6 behind them, or without, as NVIDIA's own 12-pin of the RTX 30 cards is. */
function topPlug(kit: Kit, P: CardPieces, plugX: number, Hc: number, py1: number, socket: THREE.Material, sense: boolean) {
  const w = 0.21, h = sense ? 0.09 : 0.076, plug = new THREE.Shape(cutRect(plugX - w / 2, plugX + w / 2, py1 - h, py1, 0.008).map(([x, y]) => new THREE.Vector2(x, y)));
  const hole = (x: number, y: number, a: number, b: number) => plug.holes.push(rectPath(x - a / 2, x + a / 2, y - b / 2, y + b / 2));
  for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) hole(plugX + (c - 2.5) * 0.031, py1 - (sense ? 0.044 : 0.022) - r * 0.03, 0.022, 0.021);
  if (sense) for (let c = 0; c < 4; c++) hole(plugX + (c - 1.5) * 0.024, py1 - 0.017, 0.013, 0.01);
  P.add(socket, new THREE.ExtrudeGeometry(plug, chamfered(0.06, 0.003, 1)).translate(0, 0, Hc - 0.067));
  P.add(kit.M("#050506", { rough: 0.9 }), boxAt(plugX - w / 2 + 0.006, plugX + w / 2 - 0.006, py1 - h + 0.006, py1 - 0.006, Hc - 0.09, Hc - 0.05));
  P.add(socket, boxAt(plugX - 0.035, plugX + 0.035, py1 - h - 0.012, py1 - h, Hc - 0.045, Hc - 0.016));
}

/** The bracket at the back of the case, with an opening for each output and its vents: long slots, or NVIDIA's own grille
 *  of square holes. */
function slotBracket(kit: Kit, P: CardPieces, s: GpuShape, mat: THREE.Material, grille = false) {
  const Hc = mm(s.height);
  const { y0: yb0, y1: yb1 } = gpuBracket(s);
  const bracket = yz([[yb1, -0.05], [yb1, 1.2], [yb0 + 0.02, 1.2], [yb0, 1.18], [yb0, 0.02], [yb0 + 0.03, 0], [-0.12, 0], [-0.12, -0.05]]);
  const portMat = kit.M("#0f1011", { rough: 0.7 });
  const outs = s.ports?.outputs ?? [];
  if (outs.length) {
    // Openings exactly where the card close-up puts its outputs, from the slot up, with the ports showing behind them
    const gap = mm(4), rowY = -0.085, m = mm(1.1);
    const spanZ = outs.reduce((a, q) => a + mm(outputOpening[q.kind].w), 0) + gap * (outs.length - 1);
    let z = Math.max(0.1, Math.min(Hc, 1.1) / 2 + 0.03 - spanZ / 2);
    for (const q of outs) {
      const { w, h } = outputOpening[q.kind];
      bracket.holes.push(rectPath(z - m, z + mm(w) + m, -(rowY + mm(h) / 2 + m), -(rowY - mm(h) / 2 - m)));
      P.add(portMat, boxAt(0.004, 0.06, rowY - mm(h) / 2, rowY + mm(h) / 2, z, z + mm(w)));
      z += mm(w) + gap;
    }
  }
  // Vent slots across the slots the fans fill
  const yv0 = yb0 + 0.05, yv1 = -0.16;
  if (grille) {
    const a0 = yb0 + 0.045, a1 = -0.145, rows = 5, cols = 15, ph = (a1 - a0) / rows, pw = 0.056, z0 = 0.5 * 1.16 - (cols * pw) / 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) bracket.holes.push(rectPath(z0 + c * pw + 0.006, z0 + (c + 1) * pw - 0.006, -(a0 + (r + 1) * ph - 0.005), -(a0 + r * ph + 0.005)));
    P.add(portMat, boxAt(0.003, 0.006, a0, a1, z0, z0 + cols * pw));
  } else if (yv1 - yv0 > 0.06) {
    const cols = Math.max(1, Math.round((yv1 - yv0) / 0.22)), len = (yv1 - yv0) / cols;
    for (let c = 0; c < cols; c++) for (let z = 0.07; z < 1.1; z += 0.06) {
      bracket.holes.push(rectPath(z, z + 0.026, -(yv0 + len * (c + 1) - 0.015), -(yv0 + len * c + 0.015)));
    }
  }
  P.add(mat, endSlab(bracket, -0.015, 0.012, 0));
}

/** The gold contacts along the card's slot edge, on a board whose top is `bp` under the backplate. */
function goldFingers(kit: Kit, P: CardPieces, bp: number) {
  const pitch = 0.01, f0 = 0.42, notch = f0 + 0.115;
  const fingers = [boxAt(f0, notch, -bp - 0.015, -bp - 0.001, -0.07, -0.01), boxAt(notch + 0.019, 1.31, -bp - 0.015, -bp - 0.001, -0.07, -0.01)];
  const goldMat = kit.M("#ffffff", { metal: true, rough: 0.45, map: fingerTex() });
  for (const g of fingers) P.add(goldMat, setUV(g, (x, _y, z) => [(x - f0) / pitch, (z + 0.07) / 0.06]));
}

/** Points through `pts` (each x, z and how round its corner is), the corners drawn as arcs. An open run keeps its ends. */
function rounded(pts: [number, number, number][], closed: boolean, seg = 9) {
  const out: [number, number][] = [], n = pts.length;
  pts.forEach(([x, z, r], i) => {
    if (!r || (!closed && (i === 0 || i === n - 1))) { out.push([x, z]); return; }
    const a = new THREE.Vector2(pts[(i + n - 1) % n][0] - x, pts[(i + n - 1) % n][1] - z).normalize(), b = new THREE.Vector2(pts[(i + 1) % n][0] - x, pts[(i + 1) % n][1] - z).normalize();
    const half = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) / 2, c = a.clone().add(b).normalize().multiplyScalar(r / Math.sin(half));
    const from = a.multiplyScalar(r / Math.tan(half)).sub(c), to = b.multiplyScalar(r / Math.tan(half)).sub(c);
    const t0 = from.angle(); let dt = to.angle() - t0;
    if (dt > Math.PI) dt -= Math.PI * 2; if (dt < -Math.PI) dt += Math.PI * 2;
    for (let k = 0; k <= seg; k++) { const t = t0 + (dt * k) / seg; out.push([x + c.x + r * Math.cos(t), z + c.y + r * Math.sin(t)]); }
  });
  return out;
}
/** A line's outline from `a` to `b` across it, to the left of the way it runs (less than 0: the right). */
function stroked(line: [number, number][], a: number, b: number) {
  const side = (o: number) => line.map(([x, z], i): [number, number] => {
    const p = line[Math.max(0, i - 1)], q = line[Math.min(line.length - 1, i + 1)], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz);
    return [x - (dz / l) * o, z + (dx / l) * o];
  });
  return [...side(a), ...side(b).reverse()];
}
/** Light and dark wedges round a disc's middle: how brushed metal turned on a lathe takes the light. */
const spunMetal = () => canvasTex("spun-metal", 256, 256, (g) => {
  const c = g.createConicGradient(0.5, 128, 128);
  ([[0, 235], [0.1, 150], [0.22, 92], [0.36, 120], [0.5, 220], [0.61, 140], [0.74, 88], [0.88, 125], [1, 235]] as const).forEach(([t, v]) => c.addColorStop(t, `rgb(${v},${v},${v})`));
  g.fillStyle = c; g.fillRect(0, 0, 256, 256);
}, { repeat: [1, 1] });

/**
 * NVIDIA's RTX 3070 Founders Edition, from its own measurements (242 by 112 mm, two slots) and photos of every side: one
 * dark silver band that runs round the card in an S, black fins laid along the same slant, two fans on one face with spun
 * metal caps, the 12-pin plug sunk in the fins at the middle of the top edge, and a black backplate, ridged over the board
 * and open past it where the far fan blows through.
 */
function makeFounders30(kit: Kit, s: GpuShape, o: { power?: boolean }) {
  const L = mm(s.length), T = mm(s.thick), Hc = mm(s.height), card = new THREE.Group(), P = new CardPieces();
  const silver = kit.M("#8b8680", { metal: true, rough: 0.5 }), black = kit.M("#1c1c1e", { rough: 0.5 }), fins = kit.M("#232325", { metal: true, rough: 0.55 }), dark = kit.M("#0b0b0c", { rough: 0.9 });
  const fs = mm(s.fanMm), R = fs * 0.465, fanZ = Hc * 0.5, fans = [L * 0.236, L * 0.764];
  const w = 0.044, zT = Hc - w / 2, zB = 0.014 + w / 2, xN = 0.022 + w / 2, xF = L - 0.008 - w / 2, bp = 0.046;
  const gap: [number, number] = [L * 0.392, L * 0.603], low: [number, number] = [L * 0.42, L * 0.632], k = (gap[1] - low[0]) / (zT - zB);

  // The band: along the top from the middle to the bracket, down, back along the bottom, up across the card, and round the far end
  const seg = 9, line = rounded([[gap[0], zT, 0], [xN, zT, 0.13], [xN, zB, 0.13], [low[0], zB, 0.13], [gap[1], zT, 0.13], [xF, zT, 0.14], [xF, zB, 0.14], [low[1], zB, 0]], false, seg);
  const near = line.slice(0, 1 + 3 * (seg + 1)), far = line.slice(1 + 3 * (seg + 1));
  const plate = (pts: [number, number][], y0: number, depth: number, b: number) => creased(faceSlab(xz(pts), y0, depth, b), 0.5);
  P.add(silver, plate(stroked(line, -w / 2, w / 2), -T, 0.05, 0.011));
  // Its outside walls run the card's whole depth, down to the backplate
  P.add(silver, plate(stroked(near, -w / 2 + 0.001, -w / 2 + 0.018), -T + 0.03, T - 0.03 - bp, 0.002));
  P.add(silver, plate(stroked(far, w / 2 - 0.018, w / 2 - 0.001), -T + 0.03, T - 0.03 - bp, 0.002));

  // ---------- fins ----------
  // A dark bed with the fans' ducts through it, and the stack behind
  const bed = xz(rounded([[xN, zB, 0.12], [xF, zB, 0.12], [xF, zT - 0.02, 0.12], [xN, zT - 0.02, 0.12]], true));
  for (const x of fans) bed.holes.push(circle(R + 0.006, x, -fanZ, 48));
  P.add(dark, faceSlab(bed, -T + 0.045, 0.16, 0));
  P.add(dark, faceSlab(xz(rounded([[0.05, 0.05, 0.1], [L - 0.05, 0.05, 0.12], [L - 0.05, Hc - 0.06, 0.12], [0.05, Hc - 0.06, 0.1]], true)), -T + 0.19, T - 0.194 - bp, 0));
  const strip = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, wide: number, mat = fins) =>
    P.add(mat, new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0), y1 - y0, wide).rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  /** The stretches of a line from p to q where `open` holds, as fins. */
  const along = (p: [number, number], q: [number, number], open: (x: number, z: number) => boolean, y0: number, y1: number, wide: number, mat = fins) => {
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.008), at = (i: number): [number, number] => [p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n];
    let from = -1;
    for (let i = 0; i <= n + 1; i++) {
      const on = i <= n && open(...at(i));
      if (on && from < 0) from = i;
      if (!on && from >= 0) { if (i - 1 - from > 2) strip(...at(from), ...at(i - 1), y0, y1, wide, mat); from = -1; }
    }
  };
  const box = (x0: number, x1: number, z0: number, z1: number, r: number) => (x: number, z: number) => {
    const dx = Math.max(x0 + r - x, x - x1 + r, 0), dz = Math.max(z0 + r - z, z - z1 + r, 0);
    return Math.hypot(dx, dz) <= r;
  };
  const inside = box(xN + w / 2, xF - w / 2, zB + w / 2, zT - w / 2, 0.1), pitch = 0.0265, top = Hc - 0.024, foot = 0.03;
  const clear = (x: number, z: number) => fans.every((c) => Math.hypot(x - c, z - fanZ) > R + 0.016);
  const fin0 = -T + 0.014, fin1 = -T + 0.055;
  for (let z = zB + w; z < zT - w / 2; z += pitch) along([xN, z], [fans[0], z], (x, q) => inside(x, q) && clear(x, q), fin0, fin1, 0.008);
  const lean = Math.hypot(1, k), plugX = gpuPlugAt(s);
  for (let c = fans[0] - k * 0.6; c < L + k; c += pitch * lean) {
    const X = (z: number) => c + k * (z - fanZ), diag = (low[0] + gap[1]) / 2 + k * (fanZ - (zB + zT) / 2);
    if (Math.abs(c - diag) < (w / 2 + 0.008) * lean) continue;
    const open = (x: number, z: number) => x > fans[0] + 0.01 && clear(x, z) && (inside(x, z) || (z > fanZ ? x > gap[0] + 0.008 && x < gap[1] - 0.05 && z < top : x > low[0] + 0.05 && x < low[1] - 0.008 && z > foot));
    along([X(foot), foot], [X(top), top], open, fin0, fin1, 0.008);
    // Where the band leaves the edges open, each fin turns down the card's side; over the plug they stop short
    for (const [x, z0, z1, a, b] of [[X(top), Hc - 0.07, top, gap[0] + 0.008, gap[1] - 0.02], [X(foot), foot, 0.07, low[0] + 0.02, low[1] - 0.008]]) {
      if (x < a || x > b) continue;
      P.add(fins, boxAt(x - 0.004, x + 0.004, fin0, z1 === top && Math.abs(x - plugX) < 0.13 ? -bp - 0.125 : -bp, z0, z1));
    }
  }

  // ---------- fans ----------
  const look: FanLook = { blades: 9, blade: "#2a2a2c", ring: true, hub: "#1a1a1c", sweep: -0.62, fill: 0.88 };
  const cap = kit.M("#8f8c89", { metal: true, rough: 0.35, map: spunMetal() }), hubR = fs * 0.2;
  for (const x of fans) {
    const f = makeFan(kit, fs, 0.13, look);
    f.rotation.x = Math.PI / 2; f.position.set(x, -T + 0.08, fanZ);
    card.add(f);
    const ring = new THREE.Shape(circle(R + 0.016, x, -fanZ, 56).getPoints()); ring.holes.push(circle(R + 0.002, x, -fanZ, 56));
    P.add(black, creased(faceSlab(ring, -T + 0.008, 0.05, 0.004), 0.5));
    const rim = new THREE.LatheGeometry([[hubR * 0.86, 0.004], [hubR * 0.9, 0], [hubR * 0.97, 0], [hubR * 1.0, 0.006], [hubR * 1.0, 0.03]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 48);
    P.add(black, creased(rim.translate(x, -T + 0.016, fanZ), 0.5));
    P.add(cap, new THREE.CircleGeometry(hubR * 0.87, 48).rotateX(Math.PI / 2).translate(x, -T + 0.019, fanZ));
  }

  // ---------- backplate ----------
  const back = xz(rounded([[0.006, 0.002, 0.03], [L - 0.004, 0.002, 0.15], [L - 0.004, Hc - 0.002, 0.15], [0.006, Hc - 0.002, 0.07]], true));
  const win: [number, number, number, number] = [L * 0.676, L - 0.06, 0.066, Hc - 0.066], hole = rounded([[win[0], win[2], 0.1], [win[1], win[2], 0.1], [win[1], win[3], 0.1], [win[0], win[3], 0.1]], true);
  back.holes.push(new THREE.Path(xz(hole).getPoints().reverse()));
  P.add(black, creased(faceSlab(back, -bp, bp, 0.016), 0.5));
  P.add(dark, boxAt(win[0] - 0.02, win[1] + 0.02, -bp - 0.02, -bp - 0.012, win[2] - 0.02, win[3] + 0.02));
  const inWin = box(win[0] + 0.004, win[1] - 0.004, win[2] + 0.004, win[3] - 0.004, 0.096);
  for (let c = win[0] - k; c < win[1] + k; c += pitch * lean) along([c - k * 0.55, fanZ - 0.55], [c + k * 0.55, fanZ + 0.55], inWin, -bp - 0.012, -0.018, 0.008);
  // Ridges over the board, from the bracket to a line on the card's own slant
  const edgeX = (z: number) => L * 0.44 + k * 1.12 * z, ridge = kit.M("#2b2b2d", { rough: 0.5 }), onBoard = box(0.03, L, 0.028, Hc - 0.028, 0.05);
  for (let c = -k; c < L * 0.56; c += 0.0235 * lean) along([c, 0.02], [c + k * 1.12 * (Hc - 0.04), Hc - 0.02], (x, z) => onBoard(x, z) && x < edgeX(z) + 0.001, -0.001, 0.0035, 0.011, ridge);
  const name = decal(kit, "RTX 3070", 0.05, { color: "#a9a6a2", weight: 600, rough: 0.5 }), nz = Hc * 0.2, tilt = Math.hypot(1, k * 1.12);
  name.matrixAutoUpdate = true;
  name.setRotationFromMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3((k * 1.12) / tilt, 0, 1 / tilt), new THREE.Vector3(1 / tilt, 0, (-k * 1.12) / tilt), new THREE.Vector3(0, 1, 0)));
  name.position.set(edgeX(nz) + 0.055, 0.0012, nz);
  card.add(name);
  const head = new THREE.LatheGeometry([[0.021, 0], [0.019, 0.002], [0.016, 0.002], [0.015, -0.004], [0, -0.004]].map(([r, y]) => new THREE.Vector2(r, y)), 18);
  for (const [x, z] of [[0.086, Hc - 0.05], [0.387, Hc - 0.05], [0.705, Hc - 0.045], [0.045, 0.055], [0.343, 0.05], [0.655, 0.05]]) P.add(black, head.clone().translate(L * x, 0.004, z));
  head.dispose();

  // ---------- the band's name, the plug, the board's edge and the bracket ----------
  const brand = decal(kit, "GEFORCE RTX", 0.052, { color: "#d9d5cf", weight: 700, spacing: 0.06 });
  brand.position.set(L * 0.808, -bp - (T - bp) * 0.5, Hc + 0.0012);
  card.add(brand);
  for (const z of [Hc * 0.35, Hc * 0.55]) P.add(silver, new THREE.LatheGeometry([[0.017, 0], [0.015, 0.002], [0.007, 0.002], [0.006, -0.002], [0, -0.002]].map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateZ(-Math.PI / 2).translate(L - 0.007, -bp - 0.06, z));
  if (o.power !== false) topPlug(kit, P, plugX, Hc - 0.01, -bp - 0.006, black, false);
  P.add(kit.M("#121314", { rough: 0.7 }), boxAt(0.36, 1.33, -bp - 0.016, -bp, -0.01, 0.05));
  goldFingers(kit, P, bp);
  slotBracket(kit, P, s, kit.M("#857f78", { metal: true, rough: 0.3 }), true);
  P.into(card);
  return card;
}

/**
 * A graphics card in the board frame: X from the bracket (0) to the far end (length), Y down from the
 * backplate (0) to the fans (-thickness), Z from the slot edge (0) to the top edge (height).
 */
export function makeGpu(kit: Kit, s: GpuShape, o: { power?: boolean } = {}) {
  if (s.look === "fe30") return makeFounders30(kit, s, o);
  const look = s.look && gpuDesigns[s.look] ? s.look : "generic";
  const d = gpuDesigns[look];
  const L = mm(s.length), T = mm(s.thick), Hc = mm(s.height);
  const fe = look === "fe", strix = look === "strix";
  // Designs whose face sits deeper, so their armor can stand out of it in tilted planes
  const deep = strix || look === "ventus" || look === "generic";
  const card = new THREE.Group();
  const P = new CardPieces();
  const fin = (f: Finish, x: MatOpts = {}) => kit.M(f[0], { metal: f[1], rough: f[2], ...x });

  // Fan places. A Founders Edition has one fan on each side: by the bracket in front, at the far end behind.
  const n = s.fans, fs = mm(s.fanMm);
  const centers: number[] = [];
  if (fe) centers.push(L * 0.27);
  else {
    const gap = (L - 0.08 - n * fs) / (n + 1);
    for (let i = 0; i < n; i++) centers.push(0.04 + gap * (i + 1) + fs * (i + 0.5));
  }
  const x2 = L * 0.72;
  const fanZ = Hc / 2 + 0.01;
  // The openings hug the fans; the rims round them stop just short of touching their neighbors.
  const hr = fs * 0.485;
  const spacing = centers.length > 1 ? centers[1] - centers[0] : 9;
  const rimW = Math.max(0.012, Math.min(d.rimW, spacing / 2 - 0.004 - hr, Hc / 2 - 0.03 - hr));

  const bp = 0.025, finTop = -bp - 0.03, finBottom = -T + (fe ? 0.16 : 0.165);
  // Past here the card has no board, and its backplate is cut open so the air can pass.
  const ventFrom = d.flow ? 0.67 : 0.82;
  // The paint is light grey on white, so the shroud's own color tints it and a flat (toon) finish shows the same color.
  const face = shroudTex(look, L, Hc, centers, hr);
  const shroudMat = paint(fin(d.shroud, { map: face, bump: face, bumpScale: 0.6 }), d.shroud[0]);
  // Only bare metal is brushed; paint is even.
  const trimMat = fin(d.trim, d.trim[1] ? { roughMap: brushed([3, 1]) } : {});
  const rimMat = fin(d.rim, d.rim[1] ? { roughMap: brushed([1, 1]) } : {});
  const faceUV = (g: THREE.BufferGeometry) => setUV(g, (x, _y, z) => [x / L, z / Hc]);

  // ---------- backplate side ----------
  if (fe) {
    // Founders Edition: the metal frame's back plate, with the far fan's opening and its rim
    const plate = new THREE.Shape(cutRect(0.02, L - 0.02, -(Hc - 0.015), -0.015, 0.03).map(([x, z]) => new THREE.Vector2(x, z)));
    plate.holes.push(circle(hr, x2, -fanZ, 40));
    P.add(trimMat, faceUV(faceSlab(plate, -0.034, 0.028, 0.008)));
    P.add(rimMat, fanRim(hr, rimW, 0.08, 0.035).rotateX(Math.PI).translate(x2, 0, fanZ));
    // The black field of fins round it, as on the card's face
    const field = xz([[x2 - hr - 0.22, 0.06], [L - 0.05, 0.06], [L - 0.05, Hc - 0.06], [x2 - hr - 0.06, Hc - 0.06]]);
    field.holes.push(circle(hr + rimW + 0.004, x2, -fanZ, 40));
    P.add(shroudMat, setUV(faceSlab(field, -0.012, 0.0135, 0.003), () => [0.002, 0.002]));
    const fins = kit.M(d.fins, { rough: 0.6 });
    for (let x = x2 - hr - 0.2; x < L; x += 0.03) for (const [za, zb] of [[0.075, Hc / 2], [Hc / 2, Hc - 0.075]]) {
      // Each fin runs from the field's edge to the rim
      const d2 = (hr + rimW + 0.02) ** 2 - (x - x2) ** 2, reach = d2 > 0 ? Math.sqrt(d2) : 0, lean2 = x2 - hr - 0.19 + ((za === 0.075 ? za : zb) / Hc) * 0.16;
      const a = za === 0.075 ? za : Math.max(za, fanZ + reach), b = za === 0.075 ? Math.min(zb, fanZ - reach) : zb;
      if (x < lean2 || x > L - 0.065 || b - a < 0.02) continue;
      P.add(fins, boxAt(x - 0.007, x + 0.007, 0, 0.006, a, b));
    }
    const f2 = makeFan(kit, fs, 0.13, d.fan);
    f2.rotation.x = -Math.PI / 2;
    f2.position.set(x2, -0.1, fanZ);
    card.add(f2);
  } else if (s.backplate) {
    const backUV = (g: THREE.BufferGeometry) => setUV(g, (x, _y, z) => [x / L, 1 - z / Hc]);
    // Every slanted line on it leans the same way, `k` in X for each unit across; a card Rig can't name is cut square.
    const k = look === "generic" ? 0 : 0.42, gx = L * 0.3, gz = Hc * 0.48, zTop = Hc - 0.004, mid = Hc / 2;
    const bar = (xa: number, xb: number, za: number, zb: number): [number, number][] =>
      [[xa + (za - mid) * k, za], [xb + (za - mid) * k, za], [xb + (zb - mid) * k, zb], [xa + (zb - mid) * k, zb]];
    const outline = xz(cutRect(0.02, L - 0.01, 0.02, zTop, 0.025));
    const cut = (pts: [number, number][]) => outline.holes.push(new THREE.Path(xz(pts).getPoints().reverse()));
    // The window the chip's spring bracket sits in, and the slots at the far end that the fins show through
    cut(cutRect(gx - 0.235, gx + 0.235, gz - 0.235, gz + 0.235, 0.05));
    const half = (Hc - 0.25) / 2, reach = (half / 2) * k, v0 = L * ventFrom + 0.06 + reach, v1 = L - 0.06 - reach, nv = Math.max(2, Math.round((v1 - v0) / 0.085)), vp = (v1 - v0) / nv;
    for (let i = 0; i < nv; i++) for (const z of [0.1 + half / 2, Hc - 0.1 - half / 2]) cut(bar(v0 + vp * (i + 0.2) + (mid - z) * k, v0 + vp * (i + 0.8) + (mid - z) * k, z - half / 2, z + half / 2));
    const ze = Hc - 0.07, pa = gx + 0.33, pb = L * ventFrom - 0.05;
    // The maker's name goes on the panel past the chip, on the side nearer the glass
    const nameZ = (mid + 0.03 + ze) / 2, name = { x: (pa + pb - 0.2) / 2 + (nameZ - mid) * k, z: nameZ, w: pb - pa - 0.36 };
    const bare = d.back[1], low = `#${new THREE.Color(d.back[0]).multiplyScalar(d.back[1] ? 0.78 : 0.62).getHexString()}`;
    const backMat = paint(kit.M("#ffffff", { metal: bare, rough: d.back[2], map: backplateTex(d, look, L, Hc, name), ...(bare ? { roughMap: brushed([1, 2]) } : {}) }), d.back[0]);
    const under = bare ? paint(kit.M("#ffffff", { metal: true, rough: d.back[2] + 0.1, map: backplateTex(d, look, L, Hc, name), roughMap: brushed([1, 2]) }), low) : fin([low, false, d.back[2]]);
    P.add(under, backUV(faceSlab(outline, -0.025, 0.015, 0.005)));
    // Its edges fold down over the board, along the side that faces the glass and the one by the slot
    P.add(under, edgeSlab(cutRect(0.05, L - 0.04, -0.046, -0.014, 0.012), zTop - 0.016, 0.014, 0.004));
    P.add(under, edgeSlab(cutRect(L * ventFrom + 0.02, L - 0.04, finTop - 0.02, -0.014, 0.01), 0.024, 0.014, 0.004));
    // Panels pressed up out of it, slanted where they meet
    const press = (pts: [number, number][], mat = backMat) => P.add(mat, backUV(faceSlab(xz(pts), -0.013, 0.013, 0.006)));
    const slantEnd = (xa: number, xb: number, za: number, zb: number): [number, number][] => [[xa, za], [xb + (za - mid) * k, za], [xb + (zb - mid) * k, zb], [xa, zb]];
    // One plain plate on a card Rig can't name.
    if (look !== "generic") {
    press(slantEnd(0.07, gx - 0.33, 0.07, ze));
    press(bar(pa, pb - 0.2, 0.07, mid - 0.03)); press(bar(pa, pb - 0.2, mid + 0.03, ze));
    press(bar(pb - 0.165, pb - 0.125, 0.07, ze), fin(d.trim)); press(bar(pb - 0.09, pb, 0.07, ze));
    }
    // The spring bracket over the chip: a steel cross held by four screws
    const spring = kit.M("#6d7177", { metal: true, rough: 0.6 });
    for (const a of [Math.PI / 4, -Math.PI / 4]) P.add(spring, faceSlab(xz(cutRect(-0.245, 0.245, -0.028, 0.028, 0.012)), a > 0 ? -0.0165 : -0.0135, 0.008, 0.002).rotateY(a).translate(gx, 0, gz));
    P.add(spring, faceSlab(xz(cutRect(gx - 0.085, gx + 0.085, gz - 0.085, gz + 0.085, 0.03)), -0.017, 0.016, 0.003));
  }

  // ---------- board and gold fingers ----------
  // A short board where air flows through the far end; on a Founders Edition it stops before the far fan.
  const pcbEnd = fe ? x2 - hr - 0.05 : L * ventFrom;
  P.add(kit.M("#121314", { rough: 0.7 }), boxAt(0.015, pcbEnd, -bp - 0.016, -bp, -0.01, Hc - (fe ? 0.05 : 0.03)));
  goldFingers(kit, P, bp);

  // ---------- fin stack and heatpipes ----------
  // The stack is one block painted with its fins, edge after edge (finStripes): drawn as thin plates, every fin would be
  // seen side on from the glass and catch the scene's edge light, so the stack read as a white wall. A block also stops
  // the eye, and the pointer, passing through the card between the fins.
  const fz0 = 0.04, fz1 = Hc - (fe ? 0.04 : 0.07), pitchF = 0.021;
  const finMat = kit.M(d.fins, { metal: !fe, rough: 0.65, map: finStripes(), envI: 0.5 });
  const finUV = (g: THREE.BufferGeometry) => setUV(g, (x, y) => [x / pitchF, (y - finBottom) / (finTop - finBottom)]);
  if (fe) {
    // On a Founders Edition the far fan sits in the fins; they stop short of it.
    P.add(finMat, finUV(boxAt(0.12, x2 - hr - 0.02, finBottom, finTop, fz0, fz1)));
    P.add(finMat, finUV(boxAt(x2 - hr - 0.02, L - 0.05, finBottom, -0.175, fz0, fz1)));
    // Along both edges the fins run on down past the front fan, so the gap between the frame rails shows fins, not the fan.
    for (const [z0, z1] of [[fz0, fz0 + 0.02], [fz1 - 0.02, fz1]]) P.add(finMat, finUV(boxAt(0.12, x2 - hr - 0.02, -T + 0.045, finBottom, z0, z1)));
  }
  // The notch the plugs stand in: as wide as the ones the card is known to have, or one
  const plugX = gpuPlugAt(s), plugHalf = 0.05 + Math.max(1, s.ports?.power.length ?? 1) * 0.13, xA = L * d.rise[0], xB = L * d.rise[1];
  if (!fe) {
    // Two stacks with a gap the heatpipes cross, and a notch in the far one for the power plugs
    const gapA = Math.min(plugX - plugHalf - 0.1, (xA + plugX) / 2), gapB = gapA + 0.06, n0 = plugX - plugHalf, n1 = plugX + plugHalf, low = Math.min(-0.165, finTop - 0.06);
    P.add(finMat, finUV(boxAt(0.12, gapA, finBottom, finTop, fz0, fz1)));
    P.add(finMat, finUV(boxAt(gapB, n0, finBottom, finTop, fz0, fz1)));
    P.add(finMat, finUV(boxAt(n1, L - 0.05, finBottom, finTop, fz0, fz1)));
    P.add(finMat, finUV(boxAt(n0, n1, finBottom, low, fz0, fz1)));
    P.add(finMat, finUV(boxAt(n0, n1, low, finTop, fz0, Hc - 0.2)));
    // Nickel heatpipes: out from under the rise, along the near stack, over the gap and into the far one
    const pipeMat = fin(["#cdd0d5", true, 0.1]), r = 0.027, room = finTop - finBottom, nPipes = room > 0.27 ? 3 : 2, near = xA - 0.1;
    for (let i = 0; i < nPipes; i++) {
      const y = finTop - 0.042 - ((room - 0.085) / (nPipes - 1)) * i * 0.8, za = Hc - 0.084, x1 = n0 - 0.03 - i * 0.03;
      const path = [[near, za], [x1 - 0.13, za], ...[1, 2, 3, 4, 5, 6].map((k) => { const a = (k / 6) * (Math.PI / 2); return [x1 - 0.1 + 0.1 * Math.sin(a), za - 0.1 + 0.1 * Math.cos(a)]; }), [x1, za - 0.2]].map(([x, z]) => new THREE.Vector3(x, y, z));
      P.add(pipeMat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, false, "centripetal"), 30, r, 10, false));
      for (const z of [Hc - 0.3, Hc - 0.45]) P.add(pipeMat, new THREE.CylinderGeometry(r, r, 0.1, 10).rotateZ(Math.PI / 2).translate((gapA + gapB) / 2, y, z));
    }
  }

  // ---------- shroud ----------
  // The body's face; rims and trim stand proud of it, out to -T. A Strix's face sits deeper, so its armor can stand out
  // of it in tilted planes.
  const yF = -T + (deep ? 0.026 : 0.014);
  const shD = fe ? 0.03 : Math.max(0.15, T * d.depth);
  const bodyPts: [number, number][] = fe ? cutRect(0.02, L - 0.02, 0.015, Hc - 0.015, 0.03)
    : look === "tuf" ? [[0.02, 0.012], [L - 0.09, 0.012], [L - 0.03, 0.07], [L - 0.03, Hc - 0.05], [L - 0.05, Hc - 0.03], [0.05, Hc - 0.03], [0.02, Hc - 0.05]]
      : look === "strix" ? [[0.05, 0.012], [L - 0.14, 0.012], [L - 0.03, 0.12], [L - 0.03, Hc - 0.06], [L - 0.06, Hc - 0.03], [0.02, Hc - 0.03], [0.02, 0.04]]
        : cutRect(0.02, L - 0.03, 0.012, Hc - 0.03, 0.035);
  const body = xz(bodyPts);
  for (const cx of centers) body.holes.push(circle(hr, cx, -fanZ, 40));
  // A wide chamfer round the body's outline, so its long edges catch the light as a sculpted shroud's do
  P.add(shroudMat, faceUV(faceSlab(body, yF, shD, fe ? 0.012 : strix ? 0.035 : 0.022)));
  // Rims round the openings, standing proud of the face, and the fans in them blowing up into the fins
  for (const cx of centers) {
    P.add(rimMat, fanRim(hr, rimW, shD * 0.8, Math.max(0.02, yF + T + 0.006)).translate(cx, -T, fanZ));
    const f = makeFan(kit, fs, 0.13, d.fan);
    f.rotation.x = Math.PI / 2;
    f.position.set(cx, -T + 0.08, fanZ);
    card.add(f);
  }

  // The side that faces the glass. A wall runs the card's whole length, rolled under at the fan face and cut back at its top so
  // both edges catch the light; over it the shroud rises to the backplate at both ends, and the fins show between.
  const wallTop = -T + Math.max(0.12, T * d.wall), lo = -T + 0.004, face0 = Hc - 0.012, under = -0.05;
  if (!fe) {
    const plain = (g: THREE.BufferGeometry) => setUV(g, () => [0.002, 0.002]), SL = look === "generic" ? 0 : 0.5;
    /** A piece along the card from xa to xb with the cross-section `pts` (y, z), its ends leaning. */
    const along = (mat: THREE.Material, pts: [number, number][], xa: number, xb: number, from: number, to: number, c = 0.009) => P.add(mat, plain(lean(endSlab(yz(pts), xa, xb - xa, c, 3), xa, xb, from, to, wallTop)));
    const back = face0 - 0.06, c1 = Math.min(0.06, T * 0.11);
    along(shroudMat, [[lo, back], [lo, face0 - c1], [lo + c1 * 0.85, face0], [wallTop - 0.016, face0], [wallTop, face0 - 0.03], [wallTop, back]], 0.02, L - 0.014, 0, 0);
    const upper: [number, number][] = [[wallTop - 0.03, back], [wallTop - 0.03, face0 - 0.014], [under - 0.03, face0 - 0.014], [under, face0 - 0.04], [under, back]];
    along(shroudMat, upper, 0.02, xA, 0, SL);
    along(shroudMat, upper, xB, L - 0.014, SL, 0);
    // A lighter band closes each rise, down over the wall, on the maker's own slant
    const band: [number, number][] = [[lo + c1, face0 - 0.02], [lo + c1, Hc - 0.004], [under - 0.025, Hc - 0.004], [under - 0.008, face0 - 0.012], [under - 0.008, face0 - 0.03]];
    along(trimMat, band, xA + 0.012, xA + 0.05, SL, SL, 0.004);
    along(trimMat, band, xB - 0.05, xB - 0.012, SL, SL, 0.004);
    // Three ribs on the far rise follow the band
    if (look !== "generic") for (let i = 0; i < 3; i++) along(rimMat, [[wallTop + 0.022, face0 - 0.03], [wallTop + 0.022, face0 - 0.005], [under - 0.045, face0 - 0.005], [under - 0.045, face0 - 0.03]], xB + 0.045 + i * 0.045, xB + 0.066 + i * 0.045, SL, SL, 0.004);
    // A long panel lies on the wall between them; on TUF and Strix cards it is the face's metal trim wrapping round
    const px0 = xA + 0.085, px1 = xB - 0.085, ph0 = lo + c1 + 0.006, ph1 = wallTop - 0.026;
    if (ph1 - ph0 > 0.05) along(look === "tuf" || look === "strix" ? trimMat : rimMat, [[ph0, face0 - 0.02], [ph0, Hc - 0.006], [ph1, Hc - 0.006], [ph1, face0 - 0.02]], px0, px1, SL, SL, 0.004);
    // The edge by the slot, and the far end: a frame open over the fins, with a row of vents under them
    P.add(shroudMat, plain(edgeSlab([[0.05, lo + 0.004], [L - 0.1, lo + 0.004], [L - 0.16, -T + T * 0.34], [0.09, -T + T * 0.34]], 0.012, 0.03, 0.008)));
    const end = yz([[lo + 0.03, 0.05], [lo + 0.03, face0 - c1], [lo + 0.03 + c1 * 0.6, face0 - 0.02], [under, face0 - 0.02], [under, face0 - 0.2], [wallTop - 0.03, face0 - 0.34], [wallTop - 0.03, 0.34], [under, 0.2], [under, 0.03], [lo + 0.06, 0.03]]);
    const vy0 = lo + 0.075, vy1 = wallTop - 0.07;
    if (vy1 - vy0 > 0.03) for (let z = 0.2; z < Hc - 0.24; z += 0.085) end.holes.push(new THREE.Path(yz([[vy0, z], [vy0, z + 0.05], [vy1, z + 0.05 + (vy1 - vy0) * SL], [vy1, z + (vy1 - vy0) * SL]]).getPoints().reverse()));
    P.add(shroudMat, plain(endSlab(end, L - 0.036, 0.034, 0.009, 3)));
    P.add(kit.M("#121314", { rough: 0.7 }), boxAt(L - 0.06, L - 0.045, lo + 0.05, wallTop - 0.05, 0.08, Hc - 0.12));
  } else {
    // Founders Edition: the metal frame's rails along both edges, both faces' bands, and its ends
    for (const [z0, z1] of [[Hc - 0.03, Hc], [0, 0.03]]) {
      P.add(trimMat, faceUV(edgeSlab(cutRect(0.02, L - 0.02, -T, -T + 0.075, 0.012), z0, z1 - z0, 0.008)));
      P.add(trimMat, faceUV(edgeSlab(cutRect(0.02, L - 0.02, -0.075, 0, 0.012), z0, z1 - z0, 0.008)));
    }
    P.add(trimMat, faceUV(endSlab(yz(cutRect(-T, 0, 0.0, Hc, 0.02)), L - 0.03, 0.03, 0.008)));
    // The face's frame band round the black panel
    const band = xz(cutRect(0.02, L - 0.02, 0.03, Hc - 0.03, 0.02));
    band.holes.push(new THREE.Path(roundRect(L - 0.16, Hc - 0.15, 0.04, L / 2, -Hc / 2).getPoints(4)));
    P.add(trimMat, faceUV(faceSlab(band, -T, 0.022, 0.007)));
  }

  // ---------- each maker's own trim on the fan face ----------
  const trimY = -T + 0.002, trimD = deep ? 0.026 : 0.016;
  const plate = (pts: [number, number][], mat = trimMat) => P.add(mat, faceUV(faceSlab(xz(pts), trimY, trimD, 0.005, 2)));
  const screws: THREE.Vector3[] = [];
  const between = centers.slice(0, -1).map((c, i) => (c + centers[i + 1]) / 2);
  const yBack = yF + 0.006, zt = Hc - 0.066, zb = fanZ + 0.12;
  /** Armor between the fans: a wedge tapering down between the rims, folded along a slanted ridge into a light half and
   *  a dark half that fall away from the ridge at their own angles, so they take the light in different tones. The bottom
   *  ones are the top ones turned half round, as on the cards. */
  const wedges = (wl: number, wr: number, wb: number, light: THREE.Material, dark: THREE.Material) => {
    for (const m of between) for (const flip of [false, true]) {
      const f = ([x, z]: [number, number]): [number, number] => (flip ? [2 * m - x, 2 * fanZ - z] : [x, z]);
      const A: [number, number] = [m - 0.06, zt], B: [number, number] = [m, zb];
      const half = (pts: [number, number][], c: [number, number], mat: THREE.Material) =>
        P.add(mat, faceUV(tiltedPlate(pts.map(f), f(A), f(B), f(c), 0.004, 0.022, T, yBack)));
      half([[m - wl, zt], A, B, [m - wb, zb]], [m - wl, zt], light);
      half([A, [m + wr, zt], [m + wb, zb], B], [m + wr, zt], dark);
    }
  };
  if (look === "tuf") {
    // A gunmetal frame round the face, armor wedges between the fans and in the corners, held by exposed screws
    const ix = Math.min(0.065, centers[0] - hr - rimW - 0.006);
    const frame = xz([[0.03, 0.022], [L - 0.075, 0.022], [L - 0.022, 0.075], [L - 0.022, Hc - 0.085], [L - 0.045, Hc - 0.062], [0.055, Hc - 0.062], [0.03, Hc - 0.085]]);
    frame.holes.push(new THREE.Path(xz(cutRect(ix, L - ix, 0.058, Hc - 0.094, 0.05)).getPoints()));
    P.add(trimMat, faceUV(faceSlab(frame, trimY, trimD, 0.005, 2)));
    for (const m of between) {
      plate([[m - 0.15, Hc - 0.096], [m + 0.15, Hc - 0.096], [m + 0.035, Hc - 0.3], [m - 0.035, Hc - 0.3]]);
      plate([[m - 0.035, 0.3], [m + 0.035, 0.3], [m + 0.15, 0.06], [m - 0.15, 0.06]]);
      screws.push(new THREE.Vector3(m, -T, Hc - 0.12), new THREE.Vector3(m, -T, 0.12));
    }
    for (const [x0, sx] of [[ix, 1], [L - ix, -1]] as const) {
      plate(sx > 0 ? [[x0, Hc - 0.094], [x0 + 0.26, Hc - 0.094], [x0, Hc - 0.34]] : [[x0 - 0.26, Hc - 0.094], [x0, Hc - 0.094], [x0, Hc - 0.34]]);
      plate(sx > 0 ? [[x0, 0.32], [x0 + 0.26, 0.058], [x0, 0.058]] : [[x0, 0.32], [x0, 0.058], [x0 - 0.26, 0.058]]);
      screws.push(new THREE.Vector3(x0 + sx * 0.06, -T, Hc - 0.12), new THREE.Vector3(x0 + sx * 0.06, -T, 0.12));
    }
  } else if (look === "strix") {
    const armor = fin(["#2b2d32", false, 0.55], { roughMap: brushed([3, 1]) });
    wedges(0.21, 0.2, 0.04, trimMat, armor);
    // Armor along both long edges, between the wedges and the corner pieces: strips that fall away from a gunmetal rail
    // over the fans toward the edge, running on into the body's chamfer, so each edge reads as a sculpted bevel.
    const zr = fanZ + hr + rimW + 0.012, cuts = [0.33, ...between.flatMap((m) => [m - 0.235, m + 0.225]), L - 0.23];
    for (const flip of [false, true]) for (let i = 0; i + 1 < cuts.length; i += 2) {
      const f = ([x, z]: [number, number]): [number, number] => (flip ? [L - x, 2 * fanZ - z] : [x, z]);
      const xa = cuts[i], xb = cuts[i + 1];
      if (xb - xa < 0.2) continue;
      const pts: [number, number][] = [[xa, zt], [xb, zt], [xb - 0.1, zr], [xa + 0.1, zr]];
      P.add(armor, faceUV(tiltedPlate(pts.map(f), f([xa, zr]), f([xb, zr]), f([xa, zt]), 0.006, 0.024, T, yBack)));
      P.add(rimMat, faceUV(faceSlab(xz(([[xa + 0.1, zr], [xb - 0.1, zr], [xb - 0.11, zr + 0.014], [xa + 0.11, zr + 0.014]] as [number, number][]).map(f)), trimY, 0.009, 0.003, 1)));
    }
    plate([[0.035, zt], [0.3, zt], [0.1, Hc - 0.33], [0.035, Hc - 0.33]]);
    plate([[L - 0.035, 0.12], [L - 0.035, 0.3], [L - 0.1, 0.3], [L - 0.15, 0.035], [L - 0.12, 0.035]]);
    plate([[L - 0.22, zt], [L - 0.05, zt], [L - 0.05, Hc - 0.19]], rimMat);
    const lit = new THREE.Mesh(faceSlab(xz([[L - 0.13, 0.33], [L - 0.1, 0.33], [L - 0.04, Hc - 0.2], [L - 0.07, Hc - 0.2]]), -T + 0.02, 0.02, 0.002, 2), kit.M("#ffffff", { map: rgbStrip(), emissive: "#ffffff", ei: 1.1, emap: true }));
    card.add(lit);
  } else if (look === "ventus") {
    // Folded grey and black armor between the fans, and an angled grey plate at the far end that leans toward it
    wedges(0.12, 0.2, 0.06, trimMat, fin(["#2a2b2f", false, 0.6]));
    const e = centers[centers.length - 1] + hr + rimW + 0.015;
    if (L - 0.03 - e > 0.04) {
      const pts: [number, number][] = [[e + 0.03, 0.035], [L - 0.045, 0.035], [L - 0.045, zt], [e, zt]];
      P.add(trimMat, faceUV(tiltedPlate(pts, [e + 0.03, 0.035], [e, zt], [L - 0.045, 0.035], 0.004, 0.02, T, yBack)));
    }
  } else if (!fe && look !== "generic") {
    // Large panels cut along lines that just miss the rims: one in each corner and a folded pair between each two fans, all
    // high by the fans and falling away to the card's edges.
    const reach = (hr + rimW + 0.012) * Math.SQRT2, first = centers[0], last = centers[n - 1];
    for (const top of [true, false]) {
      const ze = top ? zt : 0.03, up = top ? 1 : -1, h = Math.abs(ze - fanZ), far = reach - h;
      const side = (cx: number, xe: number, sx: number) => {
        const inner = (x: number): [number, number] => [x, fanZ + up * (reach - Math.abs(x - cx))], x0 = cx + sx * Math.max(far, 0.02);
        // One slope in two pieces: a lighter band along the fan, and the darker rest out to the edge.
        const a: [number, number] = [x0, ze], b = inner(xe), e: [number, number] = [xe, ze];
        const to = (p: [number, number], t: number): [number, number] => [p[0] + (e[0] - p[0]) * t, p[1] + (e[1] - p[1]) * t];
        for (const [pts, m] of [[[a, b, to(b, 0.2), to(a, 0.2)], trimMat], [[to(a, 0.23), to(b, 0.23), e], rimMat]] as [[number, number][], THREE.Material][]) P.add(m, faceUV(tiltedPlate(pts, a, b, e, 0.004, 0.022, T, yBack)));
      };
      side(first, 0.05, -1); side(last, L - 0.05, 1);
      for (let i = 0; i < n - 1; i++) { const m = between[i]; side(centers[i], m - 0.005, 1); side(centers[i + 1], m + 0.005, -1); }
    }
  }

  // ---------- printed names and lights on the top edge ----------
  const edge = d.edge ?? chipBrand(s.model);
  if (edge) {
    // On the rise by the bracket; on a Founders Edition, on a black band between the frame rails, over the fins
    const h = fe ? Math.min(0.08, (T - 0.15) * 0.45) : Math.min(0.082, (under - wallTop) * 0.5), y = fe ? -T / 2 : (under + wallTop) / 2 - 0.008;
    const t = decal(kit, edge, h, { color: d.edgeColor, weight: look === "generic" ? 600 : 800, italic: look === "tuf" || look === "strix", spacing: fe ? 0.12 : 0.05, lit: d.edgeLit });
    const tw = (t.geometry as THREE.PlaneGeometry).parameters.width;
    t.position.set(fe ? 0.2 + tw / 2 : 0.1 + tw / 2, y, fe ? Hc + 0.002 : face0 - 0.012);
    if (fe) P.add(kit.M("#0d0e10", { rough: 0.6 }), boxAt(0.12, 0.28 + tw, -T + 0.075, -0.075, Hc - 0.02, Hc - 0.004));
    card.add(t);
  }
  if (d.edgeLight) {
    // A slim bar let into the long panel on the wall. The white one is a frosted lens, dark until the scene says its light is on.
    const y = (lo + Math.min(0.06, T * 0.11) + wallTop - 0.02) / 2, x0 = xA + 0.16, x1 = xB - 0.16, white = d.edgeLight === "white";
    const lens = lean(edgeSlab(cutRect(x0, x1, y - 0.009, y + 0.009, 0.003), Hc - 0.016, 0.0125, 0.002), x0, x1, 0.5, 0.5, y);
    const light = new THREE.Mesh(white ? lens : setUV(lens, (x) => [(x - x0) / (x1 - x0), 0.5]), kit.M(white ? "#b9bcc0" : "#ffffff", white ? { rough: 0.6, emissive: "#ffffff", ei: 0 } : { map: rgbStrip(), emissive: "#ffffff", ei: 1.3, emap: true }));
    if (white) light.userData.lamp = true;
    card.add(light);
  }

  // ---------- power plug (12V-2x6) on the top edge. The card close-up draws its own, with its pins. ----------
  const socket = kit.M("#17181a", { rough: 0.6 });
  // The dark frame the plugs stand in
  if (!fe) for (const sx of [-1, 1]) P.add(socket, boxAt(plugX + sx * (plugHalf - 0.007) - 0.007, plugX + sx * (plugHalf - 0.007) + 0.007, Math.min(-0.165, finTop - 0.06), -bp - 0.018, Hc - 0.2, Hc - 0.062));
  if (o.power !== false) topPlug(kit, P, plugX, Hc, -bp - 0.02, socket, true);

  // ---------- slot bracket at the back of the case ----------
  slotBracket(kit, P, s, fin(d.bracket));

  // Screws on the fan face, over the chip's bracket and along the edges of the backplate
  if (s.backplate && !fe) {
    const gx = L * 0.3, gz = Hc * 0.48;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) screws.push(new THREE.Vector3(gx + dx * 0.155, 0, gz + dz * 0.155));
    for (const x of [0.055, L * ventFrom + 0.03, L - 0.045]) for (const z of [0.045, Hc - 0.035]) screws.push(new THREE.Vector3(x, 0, z));
  }
  if (screws.length) {
    const head = new THREE.LatheGeometry([[0.017, 0], [0.017, 0.005], [0.012, 0.009], [0.006, 0.009], [0.005, 0.006], [0, 0.006]].map(([a, y]) => new THREE.Vector2(a, y)), 14);
    const mat = kit.M("#9b9fa5", { metal: true, rough: 0.5 });
    for (const q of screws) P.add(mat, q.y < -0.1 ? head.clone().rotateX(Math.PI).translate(q.x, -T + 0.009, q.z) : head.clone().translate(q.x, q.x > L * 0.2 && q.x < L * 0.4 ? -0.006 : -0.011, q.z));
    head.dispose();
  }

  P.into(card);
  return card;
}

// ---------- processor coolers ----------
/** A box with every edge cut at 45 degrees, `c` across the cut, centered on the origin: w along X, h along Y, d along Z. */
function chamferBox(w: number, h: number, d: number, c: number) {
  // A chamfer grows the outline by c halfway up, so the outline is drawn c smaller, its own corners cut too.
  const x = w / 2 - c, y = h / 2 - c, k = Math.min(c * 0.7, x * 0.5, y * 0.5);
  const s = new THREE.Shape();
  s.moveTo(-x + k, -y); s.lineTo(x - k, -y); s.lineTo(x, -y + k); s.lineTo(x, y - k);
  s.lineTo(x - k, y); s.lineTo(-x + k, y); s.lineTo(-x, y - k); s.lineTo(-x, -y + k);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.0005, d - 2 * c), bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelSegments: 1 });
  g.translate(0, 0, -d / 2 + c);
  return g;
}
/** A chamfered box as a mesh, centered on (x, y, z). */
function cbox(w: number, h: number, d: number, c: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(chamferBox(w, h, d, c), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
/** A round shape turned about Z from (radius, z) points, as a mesh. */
const turn = (profile: [number, number][], seg: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(turned(profile, seg), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
};

interface TowerSpec {
  towers: number[]; tw: number; fw: number; z0: number; z1: number;
  fin: string; tip: string; saw: boolean; fan: FanLook; fanSize: number; fanW?: number; fanH?: number; fanAt: number[]; fanZ: number;
  pipesPerTower: number;
  /** A plate over the top of each tower, in this color; missing: the stack ends in a fin like the rest. */
  cover?: string;
  /** How far the memory beside the socket reaches up from the board: the fan over it slides up to clear it, as real dual-tower fans do. */
  clear?: number;
  /** Stamped into the top fin. */
  logo?: string;
}

/**
 * One fin's outline. The sides the air goes in and out by are cut back in steps, deepest in the middle, so the stack's
 * faces have a profile of their own; Noctua's are cut in fine teeth as well.
 */
function finShape(tw: number, fw: number, saw: boolean) {
  const s = new THREE.Shape(), x = tw / 2, y = fw / 2, step = Math.min(0.022, tw * 0.05);
  const side: [number, number][] = [[x, -y + 0.02], [x, -y + fw * 0.16], [x - step, -y + fw * 0.19], [x - step, -y + fw * 0.34], [x - 2 * step, -y + fw * 0.37], [x - 2 * step, -y + fw * 0.63], [x - step, -y + fw * 0.66], [x - step, -y + fw * 0.81], [x, -y + fw * 0.84], [x, y - 0.02]];
  const teeth: [number, number][] = [];
  if (saw) for (let i = 1; i < 18; i++) teeth.push([x - (i % 2 ? 0.016 : 0), -y + (fw * i) / 18]);
  const edge = saw ? [[x, -y] as [number, number], ...teeth, [x, y] as [number, number]] : side;
  for (const [a, b] of edge) { if (s.curves.length || s.currentPoint.lengthSq()) s.lineTo(a, b); else s.moveTo(a, b); }
  if (!saw) s.lineTo(x - 0.02, y);
  if (!saw) s.lineTo(-x + 0.02, y);
  for (const [a, b] of edge) s.lineTo(-a, -b);
  if (!saw) { s.lineTo(-x + 0.02, -y); s.lineTo(x - 0.02, -y); }
  return s;
}

function towerCooler(kit: Kit, sp: TowerSpec) {
  const g = new THREE.Group();
  // Fins: thin plates parallel to the board, stacked away from it, their ends folded over onto the next.
  const fin = new THREE.ExtrudeGeometry(finShape(sp.tw, sp.fw, sp.saw), { depth: 0.007, bevelEnabled: false });
  const at: THREE.Vector3[] = [];
  const pitch = 0.027;
  for (const tx of sp.towers) for (let z = sp.z0; z <= sp.z1; z += pitch) at.push(new THREE.Vector3(tx, 0, z));
  g.add(instanced(fin, kit.M(sp.fin, { metal: true, rough: 0.35 }), at));
  // Between the fins, the stack's inside, where little light gets; and down each side the folded ends, which close it up.
  const inside = kit.M("#4b4e53", { rough: 0.7 });
  const folded = kit.M(new THREE.Color(sp.fin).multiplyScalar(0.82), { metal: true, rough: 0.5 });
  for (const tx of sp.towers) {
    g.add(span(tx - sp.tw / 2 + 0.055, tx + sp.tw / 2 - 0.055, -sp.fw / 2 + 0.03, sp.fw / 2 - 0.03, sp.z0, sp.z1, inside, 0));
    for (const s of [-1, 1]) g.add(span(tx - sp.tw * 0.3, tx + sp.tw * 0.3, s * (sp.fw / 2 - 0.016), s * (sp.fw / 2 - 0.004), sp.z0, sp.z1 + 0.006, folded, 0));
  }
  // The top: a plate with a rolled edge over the stack, or a thicker fin cut like the rest, its step pressed a few
  // millimetres in from the edge and the maker's name into it.
  const finish = { metal: true, rough: 0.38, roughMap: brushed([1, 2]) };
  const topMat = kit.M(sp.fin, finish);
  const coverMat = sp.cover ? kit.M(sp.cover, { rough: 0.5 }) : topMat;
  const zt = sp.z1 + 0.007 + (sp.cover ? 0.026 : 0.014);
  for (const tx of sp.towers) {
    const tops: THREE.BufferGeometry[] = [];
    if (sp.cover) {
      tops.push(slabZ(roundRect(sp.tw + 0.012, sp.fw + 0.012, 0.045), sp.z1 + 0.007, 0.022, 0.006, 10, 3));
      tops.push(slabZ(roundRect(sp.tw - 0.075, sp.fw - 0.075, 0.03), sp.z1 + 0.025, 0.008, 0.003, 10, 2));
    } else {
      tops.push(slabZ(finShape(sp.tw - 0.004, sp.fw - 0.004, sp.saw), sp.z1 + 0.007, 0.01, 0.002, 1, 1));
      tops.push(slabZ(roundRect(sp.tw - 0.085, sp.fw - 0.07, 0.025), sp.z1 + 0.014, 0.007, 0.0025, 10, 2));
    }
    for (const t of tops) setUV(t, (x, y) => [x / sp.tw + 0.5, y / sp.fw + 0.5]);
    const top = new THREE.Mesh(joined(tops), coverMat);
    top.position.x = tx;
    top.castShadow = true; top.receiveShadow = true;
    g.add(top);
    if (sp.logo) {
      const name = decal(kit, sp.logo, Math.min(0.09, sp.tw * 0.18), { color: "#80848a", weight: 700, rough: 0.6 });
      name.rotation.z = Math.PI / 2;
      name.position.set(tx, 0, zt + 0.0006);
      g.add(name);
    }
  }
  // Heatpipes: through the base, bending up into each tower, ends showing above the top
  const n = sp.pipesPerTower, paths: THREE.Vector3[][] = [];
  const [ta, tb] = sp.towers.length > 1 ? sp.towers : [sp.towers[0] - 0.08, sp.towers[0] + 0.08];
  for (let i = 0; i < n; i++) {
    const yb = (i / (n - 1) - 0.5) * 0.3, yt = (i / (n - 1) - 0.5) * sp.fw * 0.72, dx = (i % 2 ? 1 : -1) * Math.min(0.08, sp.tw * 0.18);
    paths.push([
      new THREE.Vector3(ta + dx, yt, sp.z1 + 0.03), new THREE.Vector3(ta + dx, yt, sp.z0 + 0.05), new THREE.Vector3(ta * 0.62, (yt + yb) / 2, 0.19),
      new THREE.Vector3(ta * 0.2, yb, 0.08), new THREE.Vector3(tb * 0.2, yb, 0.08), new THREE.Vector3(tb * 0.62, (yt + yb) / 2, 0.19),
      new THREE.Vector3(tb - dx, yt, sp.z0 + 0.05), new THREE.Vector3(tb - dx, yt, sp.z1 + 0.03),
    ]);
  }
  const pipeMat = kit.M(sp.tip, { metal: true, rough: 0.35 });
  g.add(pipes(paths, 0.03, pipeMat, false));
  // Each pipe's end: the collar punched round it, and the plated tube drawn in to a dome where it was sealed.
  const r = 0.03;
  const capGeo = kept("tower-pipe-cap", () => turned([[r * 1.45, 0], [r * 1.42, 0.004], [r * 1.1, 0.006], [r, 0.008], [r, 0.026], [r * 0.96, 0.033], [r * 0.84, 0.04], [r * 0.62, 0.0455], [r * 0.3, 0.0485], [0, 0.0492]], 20));
  const caps: THREE.BufferGeometry[] = [];
  for (const p of paths) for (const end of [p[0], p[p.length - 1]]) caps.push(capGeo.clone().translate(end.x, end.y, zt - 0.001));
  const capMesh = new THREE.Mesh(joined(caps), pipeMat);
  capMesh.castShadow = true;
  g.add(capMesh);
  // Base: the nickel cold plate, the block the pipes are soldered into, its cover, and the mounting bar with its two
  // spring-loaded screws
  const nickel = kit.M("#d0d3d7", { metal: true, rough: 0.22 });
  g.add(cbox(0.44, 0.44, 0.05, 0.008, nickel, 0, 0, 0.045));
  g.add(cbox(0.4, 0.34, 0.06, 0.01, nickel, 0, 0, 0.1));
  g.add(cbox(0.34, 0.28, 0.025, 0.006, topMat, 0, 0, 0.1425));
  const bar = kit.M("#b7babf", { metal: true, rough: 0.35 });
  g.add(cbox(0.9, 0.12, 0.03, 0.006, bar, 0, 0, 0.135));
  for (const sx of [-0.38, 0.38]) {
    const screw = turn([[0, 0.15], [0.022, 0.15], [0.022, 0.19], [0.032, 0.19], [0.034, 0.2], [0.03, 0.208], [0, 0.208]], 14, nickel);
    screw.position.x = sx;
    g.add(screw);
  }
  // Fans, blowing front to back through the towers
  // Shown alone, the fans lift clear of the fins.
  const fanW = sp.fanW ?? sp.fanSize, fanH = sp.fanH ?? sp.fanSize;
  const lift = sp.z1 + 0.1 - sp.fanZ + fanH / 2;
  const clip = kit.M("#c5c8cc", { metal: true, rough: 0.3 });
  for (const fx of sp.fanAt) {
    // A fan and the wire clips holding it to the fins lift off together.
    const unit = new THREE.Group();
    const f = makeFan(kit, sp.fanSize, 0.25, { ...sp.fan, w: sp.fanW, h: sp.fanH });
    f.rotation.y = Math.PI / 2;
    const fanZ = fx > 0 && sp.clear != null ? Math.max(sp.fanZ, sp.clear + (sp.fanW ?? sp.fanSize) / 2 + 0.01) : sp.fanZ;
    f.position.set(fx, 0, fanZ);
    unit.add(f);
    // Each clip: a wire along the fan's side, its ends bent in over the frame's front to the corner holes.
    const wires: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const front = fx + 0.136, x = fx + 0.02, zo = fanZ + s * (fanW / 2 + 0.012), zin = fanZ + s * (fanW / 2 - 0.07), h1 = fanH / 2 - 0.075;
      const half = [new THREE.Vector3(front, h1, zin), new THREE.Vector3(front, h1 + 0.004, zo - s * 0.008), new THREE.Vector3(front - 0.02, h1, zo), new THREE.Vector3(x + 0.03, h1 - 0.03, zo), new THREE.Vector3(x, h1 - 0.12, zo)];
      const path = [...half, new THREE.Vector3(x - 0.01, 0, zo + s * 0.006), ...half.map((p) => new THREE.Vector3(p.x, -p.y, p.z)).reverse()];
      const w = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, false, "centripetal"), 52, 0.008, 6, false);
      w.deleteAttribute("uv");
      wires.push(w);
    }
    unit.add(new THREE.Mesh(joined(wires), clip));
    g.add(opensBy(unit, 0, 0, lift));
  }
  return g;
}

/** Where a hose leaves a fitting, and which way. */
export interface HoseEnd { at: THREE.Vector3; dir: THREE.Vector3 }
/** A liquid cooler's hose, sleeve and all: 11.5 mm across. */
const HOSE_R = 0.0575;
const Z = new THREE.Vector3(0, 0, 1);
/** A shape made along +Z, stood on a point along a direction. */
function aimed(g: THREE.BufferGeometry, at: THREE.Vector3, dir: THREE.Vector3) {
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z, dir)).translate(at.x, at.y, at.z);
}
/** A swivel fitting's collar along +Z: a turned body with two fine grooves, and the lip the hose's ferrule meets. */
function collarGeo(len: number, r: number) {
  const g = r * 0.93;
  return turned([[0, 0], [r * 0.9, 0], [r, len * 0.1], [r, len * 0.34], [g, len * 0.37], [g, len * 0.43], [r, len * 0.46], [r, len * 0.62], [g, len * 0.65], [g, len * 0.71], [r, len * 0.74], [r, len * 0.92], [r * 0.9, len], [0, len]], 28);
}
/**
 * A swivel elbow: its foot on a block at `at`, facing `out`, a ball the two halves turn on, and the arm the hose comes off,
 * along `dir`. Gives where the hose starts.
 */
function elbow(at: THREE.Vector3, out: THREE.Vector3, dir: THREE.Vector3, into: THREE.BufferGeometry[], long = 0.075): HoseEnd {
  const r = HOSE_R * 1.06, foot = 0.05, ball = at.clone().addScaledVector(out, foot + r * 0.35);
  into.push(aimed(collarGeo(foot, r * 1.14), at, out));
  const s = new THREE.SphereGeometry(r * 1.02, 24, 14); s.deleteAttribute("uv");
  into.push(s.translate(ball.x, ball.y, ball.z));
  const arm = ball.clone().addScaledVector(dir, r * 0.5);
  into.push(aimed(collarGeo(long, r), arm, dir));
  return { at: arm.addScaledVector(dir, long), dir };
}
/** How far up a hose leans as it leaves the pump toward the front, to pass over the memory beside the socket. */
const overMemory = (from: number, clear = 0.4) => Math.min(1.15, Math.max(0.35, Math.atan2(clear + HOSE_R * 1.7 - from, 0.17)));
/** And how long its elbow's arm is: longer under memory taller than the pump. */
const armOver = (clear = 0.4) => 0.075 + Math.max(0, clear - 0.42) * 1.35;

/** Arctic Liquid Freezer III pump head, in the board frame on the socket. */
function lf3Pump(kit: Kit, clear?: number) {
  const g = new THREE.Group();
  const list: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [
    [slabZ(roundRect(0.82, 0.74, 0.045, 0.04, 0), 0.05, 0.37, 0.008, 8, 2), "#1f2023"],
    [slabZ(roundRect(0.79, 0.71, 0.038, 0.04, 0), 0.41, 0.022, 0.004, 10, 1), "#101113"],
    // The cover stands clear of the body on a shadow gap, its edge rolled over.
    [slabZ(roundRect(0.8, 0.72, 0.042, 0.04, 0), 0.427, 0.045, 0.006, 8, 2), "#2a2b2f"],
  ];
  // The small fan for the board's power parts blows through a row of slots.
  for (let i = 0; i < 9; i++) list.push([slabZ(roundRect(0.034, 0.12, 0.017, 0.04 + (i - 4) * 0.055, -0.2), 0.4705, 0.003, 0.0008, 4, 1), "#0c0d0e"]);
  const fits: THREE.BufferGeometry[] = [], tilt = overMemory(0.33, clear);
  const dir = new THREE.Vector3(Math.cos(tilt) * 0.5, Math.cos(tilt) * 0.86, Math.sin(tilt)).normalize();
  const hoses = [-0.12, 0.12].map((dx) => elbow(new THREE.Vector3(0.24 + dx, 0.365, 0.3), new THREE.Vector3(0, 1, 0), dir, fits));
  for (const f of fits) list.push([f, "#17181a"]);
  const body = new THREE.Mesh(tintedTogether(list), tintMat(kit, { rough: 0.5 }));
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  g.add(cbox(0.6, 0.56, 0.05, 0.008, kit.M("#b9bcc0", { metal: true, rough: 0.35 }), 0.04, 0, 0.03));
  const name = decal(kit, "ARCTIC", 0.08, { color: "#d9dbde", weight: 700, spacing: 0.18 });
  name.position.set(0.04, 0.1, 0.4735);
  g.add(name);
  return { head: g, hoses };
}

/**
 * A liquid cooler's pump, in the board frame on the socket: a copper plate on the processor, a black bracket held down by
 * four spring screws, a round housing on it, and a cap that stands clear of the housing on a fine shadow gap: satin sides,
 * a rolled edge, a frosted ring and a dark glass face. No words: Rig rarely knows whose pump it is. Two swivel elbows come
 * off the side toward the front of the case.
 */
function pumpBlock(kit: Kit, c: CoolerShape, clear?: number) {
  const g = new THREE.Group();
  const black = new THREE.Color(c.color), soft = `#${black.clone().lerp(new THREE.Color("#9da1a8"), 0.07).getHexString()}`;
  g.add(cbox(0.54, 0.54, 0.04, 0.006, kit.M("#b06f45", { metal: true, rough: 0.5 }), 0, 0, 0.03));
  const list: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  // The bracket: a ring round the housing's foot with an arm out to each of the socket's corners.
  const arms = roundRect(0.94, 0.13, 0.065);
  for (const a of [Math.PI / 4, -Math.PI / 4]) list.push([slabZ(arms, 0.075, 0.032, 0.007, 10, 2).rotateZ(a), "#2b2c30"]);
  list.push([turned([[0, 0.05], [0.33, 0.05], [0.345, 0.058], [0.345, 0.112], [0.335, 0.122], [0.3, 0.122]], 64), "#2b2c30"]);
  // The housing, then the gap, then the cap.
  const r = 0.325, z1 = 0.47, e = 0.03;
  const roll: [number, number][] = [0, 1, 2, 3, 4, 5].map((k) => { const a = (k / 5) * (Math.PI / 2); return [r - e + e * Math.cos(a), z1 - e + e * Math.sin(a)]; });
  list.push([turned([[0.305, 0.115], [0.305, 0.222], [0.297, 0.23], [0.28, 0.23]], 64), `#${black.getHexString()}`]);
  list.push([turned([[0.285, 0.225], [0.285, 0.246]], 48), "#0b0c0d"]);
  list.push([turned([[0.28, 0.24], [r - 0.008, 0.24], [r, 0.248], ...roll, [0.281, z1], [0.277, z1 - 0.008]], 80), soft]);
  // The ring and the glass sit in the cap's rim.
  const ring = new THREE.Mesh(turned([[0.2785, z1 - 0.01], [0.2775, z1 - 0.003], [0.274, z1 - 0.0015], [0.264, z1 - 0.0015], [0.261, z1 - 0.004]], 80), lamp(kit));
  g.add(ring);
  const glassMat = kit.M("#0d0e10", { gloss: 0.07 });
  const glass = new THREE.Mesh(turned([[0.262, z1 - 0.004], [0.256, z1 + 0.001], [0.19, z1 + 0.004], [0.1, z1 + 0.006], [0, z1 + 0.007]], 64), glassMat);
  g.add(glass);
  // The elbows come off a block that grows out of the cap's side.
  const fits: THREE.BufferGeometry[] = [], tilt = overMemory(0.36, clear);
  const dir = new THREE.Vector3(Math.cos(tilt), 0.16, Math.sin(tilt)).normalize();
  list.push([slabZ(roundRect(0.16, 0.36, 0.05, 0.275, 0), 0.262, 0.15, 0.014, 10, 3), soft]);
  const hoses = [0.095, -0.095].map((dy) => elbow(new THREE.Vector3(0.35, dy, 0.337), new THREE.Vector3(1, 0, 0), dir, fits, armOver(clear)));
  for (const f of fits) list.push([f, "#1a1b1d"]);
  const body = new THREE.Mesh(tintedTogether(list), tintMat(kit, { rough: 0.45 }));
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  // A knurled nut pressing on a spring at the end of each arm.
  const steel: THREE.BufferGeometry[] = [];
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const coil: [number, number][] = [];
    for (let k = 0; k <= 16; k++) coil.push([0.026 + 0.004 * Math.cos(k * Math.PI), 0.105 + k * 0.0045]);
    const s = joined([turned([[0, 0.1], ...coil, [0.02, 0.178]], 16), turned([[0.02, 0.175], [0.04, 0.175], [0.042, 0.179], [0.042, 0.212], [0.038, 0.218], [0.018, 0.218], [0.016, 0.21], [0, 0.21]], 24)]);
    steel.push(s.translate(sx * 0.288, sy * 0.288, 0));
  }
  const screws = new THREE.Mesh(joined(steel), kit.M("#8f9298", { metal: true, rough: 0.55 }));
  screws.castShadow = true;
  g.add(screws);
  return { head: g, hoses };
}

/** A radiator's fans and size: fans across its length (140 mm fans on a 140, 280 or 420), its length, width and thickness. */
export function radiatorSize(c: Pick<CoolerShape, "radiator">) {
  const mmLong = c.radiator ?? 360;
  const fan = mmLong % 140 === 0 && mmLong % 120 !== 0 ? 1.4 : 1.2;
  const n = Math.max(1, Math.round(mmLong / 100 / fan));
  return { n, fan, len: n * fan + 0.38, wid: fan, th: 0.3 };
}

/** A tile painted pixel by pixel from f(x, y), which gives the 0 to 255 value of each channel (gray when one value). */
function pixelTex(key: string, w: number, h: number, f: (x: number, y: number) => number | [number, number, number], o: { data?: boolean; repeat?: [number, number] } = {}) {
  return canvasTex(key, w, h, (g) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = f(x, y), [r, gg, b] = typeof v === "number" ? [v, v, v] : v, i = (y * w + x) * 4;
      img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, o);
}

/**
 * A tangent-space normal map from a repeating height field (0 to 1 over the tile): fine relief such as fins and ribs,
 * painted once. Unlike a bump map, which takes its slopes from the screen and sparkles once the relief is finer than a
 * pixel or two, a normal map's smaller copies average the slopes out, so far off the relief settles into an even surface.
 */
function normalTex(key: string, w: number, h: number, height: (x: number, y: number) => number, strength: number, repeat?: [number, number]) {
  // Heights are worked out only when the tile is first painted.
  let H: Float32Array | undefined;
  const at = (x: number, y: number) => {
    if (!H) { H = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) H[j * w + i] = height(i, j); }
    return H[((y + h) % h) * w + ((x + w) % w)];
  };
  return pixelTex(`normal-${key}`, w, h, (x, y) => {
    // Canvas rows run down, the texture's v up (the canvas is flipped on upload), so a rise down the canvas tilts toward -v.
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [(-dx / l * 0.5 + 0.5) * 255, (-dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  }, { data: true, repeat });
}

/** Gives a material a normal map, where its kind takes one (both of the app's finishes do). */
function withNormals(m: THREE.Material, tex: THREE.Texture, scale: number) {
  const s = m as THREE.MeshStandardMaterial;
  if ("normalMap" in s) { s.normalMap = tex; s.normalScale = new THREE.Vector2(scale, scale); }
  return m;
}

/**
 * A radiator's fin field, one tile 8 mm square (one tube's pitch), repeated: a flat tube along the top of the tile and below
 * it the folded fin, six folds across (about 1.3 mm apart, as a real one's are), each fold's face cut with louvres. All of
 * it is black paint on aluminium, so the tile's colors stay close together and the relief is in the normal map: its smaller
 * copies (mipmaps) average out to an even satin face, where a tile of dark gaps and bright crests beat into moving bands.
 */
const RAD_TILE = 256, RAD_TUBE = 50, RAD_FOLDS = 6, RAD_PITCH = 0.08;
function radFold(x: number, y: number) {
  if (y < RAD_TUBE) { const t = ((y + 0.5) / RAD_TUBE) * 2 - 1; return { h: 0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - t ** 4)), tone: 84 }; }
  const p = (((x + 0.5) * RAD_FOLDS) / RAD_TILE) % 1, ridge = 1 - Math.abs(p * 2 - 1);
  const shade = Math.min(1, (y - RAD_TUBE) / 8, (RAD_TILE - y) / 8);
  const louvre = 0.12 * Math.sin(((y - RAD_TUBE) / (RAD_TILE - RAD_TUBE)) * Math.PI * 16);
  return { h: (ridge ** 0.8 * 0.5 + louvre * ridge) * shade, tone: 30 + 44 * ridge * shade };
}
const radColor = () => pixelTex("rad-fins-color", RAD_TILE, RAD_TILE, (x, y) => { const v = radFold(x, y).tone; return [v, v * 1.01, v * 1.04]; });
const radNormal = () => normalTex("rad-fins", RAD_TILE, RAD_TILE, (x, y) => radFold(x, y).h, 6);
const tiled = (t: THREE.Texture) => {
  const r = t.clone();
  r.wrapS = r.wrapT = THREE.RepeatWrapping;
  r.anisotropy = 16;
  r.needsUpdate = true;
  return r;
};

/** A box with rounded edges between two corners, for joining. */
function block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r: number, seg = 2) {
  const g = new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, seg, r);
  return g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

/**
 * A radiator with its fans, in the board frame, lying flat under the top panel: X along its length,
 * Y its thickness (fans underneath blowing up), Z across. Centered on its own middle.
 */
export function makeRadiator(kit: Kit, c: CoolerShape, fallbackFan?: FanLook) {
  const g = new THREE.Group();
  const { n, fan, len, wid, th } = radiatorSize(c);
  const arctic = c.look === "lf3";
  // Darker than it reads on its own: a big black slab right under the top panel gets the most light in the case.
  const paint = `#${new THREE.Color(c.color).multiplyScalar(0.55).getHexString()}`, tankTone = `#${new THREE.Color(c.color).lerp(new THREE.Color("#9da1a8"), 0.06).getHexString()}`;
  const coreLen = len - 0.4, y0 = 0.007, y1 = th - 0.016, half = wid / 2;
  // The core: tubes and folded fins, painted rather than built, seen from above, from below and along the sides.
  const core = new THREE.BoxGeometry(coreLen + 0.02, y1 - y0 - 0.012, wid - 0.024).toNonIndexed();
  const nor = core.attributes.normal;
  const along = core.attributes.position.clone();
  let i = 0;
  setUV(core, (x, y, z) => { const side = Math.abs(nor.getZ(i)) > 0.5; i++; return [x / RAD_PITCH, (side ? y : z) / RAD_PITCH]; });
  core.setAttribute("position", along).translate(0, (y0 + y1) / 2, 0);
  const coreMesh = new THREE.Mesh(core, withNormals(kit.M("#ffffff", { map: tiled(radColor()), rough: 0.35 }), tiled(radNormal()), 0.5));
  coreMesh.castShadow = true; coreMesh.receiveShadow = true;
  g.add(coreMesh);

  const list: [THREE.BufferGeometry, THREE.ColorRepresentation][] = [];
  const at = (k: number) => (k - (n - 1) / 2) * (fan + 0.01);
  // Each long side is open between two flanges, so the tubes and fins show: they are what makes it a radiator at a glance.
  for (const s of [-1, 1]) {
    for (const [a, b] of [[y0 - 0.004, y0 + 0.032], [y1 - 0.032, y1 + 0.004]]) {
      list.push([block(-coreLen / 2, coreLen / 2, a, b, s > 0 ? half - 0.05 : -half - 0.006, s > 0 ? half + 0.006 : -half + 0.05, 0.009), paint]);
    }
    for (const [a, b] of [[y0 - 0.004, y0 + 0.008], [y1 - 0.008, y1 + 0.004]]) list.push([block(-coreLen / 2, coreLen / 2, a, b, s > 0 ? half - 0.11 : -half, s > 0 ? half : -half + 0.11, 0.004, 1), paint]);
  }
  // The fans' screw holes along both flanges.
  const hs = fan > 1.3 ? 1.25 : 1.05;
  for (let k = 0; k < n; k++) for (const dx of [-hs / 2, hs / 2]) for (const s of [-1, 1]) for (const up of [1, -1]) {
    const ringG = new THREE.RingGeometry(0.015, 0.023, 14, 1), disc = new THREE.CircleGeometry(0.015, 14);
    for (const [q, tone] of [[ringG, "#3a3c40"], [disc, "#08090a"]] as const) {
      q.rotateX(up > 0 ? -Math.PI / 2 : Math.PI / 2).translate(at(k) + dx, up > 0 ? y1 + 0.005 : y0 - 0.005, (s * hs) / 2);
      list.push([q.toNonIndexed(), tone]);
    }
  }
  // End tanks: a rounded moulding wider than the core, and the cap crimped over its end, with the gasket's seam between.
  const tz = half + 0.016;
  for (const s of [-1, 1]) {
    const x = (a: number, b: number) => (s > 0 ? [len / 2 - b, len / 2 - a] : [-len / 2 + a, -len / 2 + b]) as [number, number];
    list.push([block(...x(0.062, 0.205), 0, th, -tz, tz, 0.026, 3), tankTone]);
    list.push([block(...x(0, 0.055), 0.004, th - 0.004, -tz + 0.004, tz - 0.004, 0.024, 3), tankTone]);
    list.push([block(...x(0.03, 0.09), 0.012, th - 0.012, -tz + 0.012, tz - 0.012, 0.008, 1), "#0c0d0e"]);
  }
  // The hoses' fittings, on the tank's face beside the fans.
  for (const end of radiatorHoseEnds(c)) {
    const hex = new THREE.CylinderGeometry(HOSE_R * 1.3, HOSE_R * 1.3, 0.022, 6).rotateX(Math.PI / 2);
    const foot = end.at.clone().addScaledVector(end.dir, -FITTING);
    list.push([creased(aimed(hex, foot.clone().addScaledVector(end.dir, 0.006), end.dir), 0.5), "#2b2c30"]);
    list.push([aimed(collarGeo(FITTING - 0.015, HOSE_R * 1.08), foot.addScaledVector(end.dir, 0.015), end.dir), "#1a1b1d"]);
  }
  const body = new THREE.Mesh(tintedTogether(list), tintMat(kit, { rough: 0.3 }));
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  if (arctic) {
    const name = decal(kit, "ARCTIC", 0.08, { color: "#cfd2d6", weight: 700, spacing: 0.18 });
    name.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    name.position.set(-len / 2 + 0.135, th + 0.001, 0);
    g.add(name);
  }
  const fanLook: FanLook = arctic
    ? { blades: 5, blade: "#4a4d53", frame: "#0f1011", hub: "#131416", sticker: { text: "ARCTIC", bg: "#151618", color: "#cfd2d6" }, sweep: -0.6, fill: 0.92 }
    : { ...(fallbackFan ?? plainFan("#1d1e20", FROST)), ...(fallbackFan?.rgb ? { frame: "#1b1c1e", hub: "#1b1c1e", pads: "#3c3f44" } : {}) };
  for (let k = 0; k < n; k++) {
    const f = makeFan(kit, fan, 0.25, { ...fanLook, w: fan, h: fan });
    f.rotation.x = Math.PI / 2;
    f.position.set(at(k), -0.125, 0);
    g.add(f);
  }
  return g;
}
/** How far a radiator's fittings stand off its tank. */
const FITTING = 0.07;
/** Where a radiator's hoses come in, in its own frame: fittings on the end tank at -X, pointing down past the fans. */
export function radiatorHoseEnds(c: Pick<CoolerShape, "radiator">): HoseEnd[] {
  const { len } = radiatorSize(c);
  return [-0.1, 0.1].map((dz) => ({ at: new THREE.Vector3(-len / 2 + 0.1, -FITTING, dz), dir: new THREE.Vector3(0, -1, 0) }));
}

/** A braided sleeve, one diamond of the weave per tile: its strands as height, one going over the other by turns. */
function braidHeight(x: number, y: number) {
  const u = x / 64, v = y / 64;
  const strand = (t: number) => { const d = ((t % 1) + 1) % 1 - 0.5; return Math.sqrt(Math.max(0, 1 - (2.1 * d) ** 2)); };
  const a = strand((u + v) * 2), b = strand((u - v) * 2);
  const over = Math.sin((u + v) * Math.PI * 2) * Math.sin((u - v) * Math.PI * 2) > 0;
  return over ? Math.max(a, b * 0.55) : Math.max(b, a * 0.55);
}
const braidTone = () => { const t = pixelTex("braid-tone", 64, 64, (x, y) => { const v = 24 + 20 * braidHeight(x, y); return [v, v, v * 1.05]; }); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const braidNormal = () => { const t = normalTex("braid", 64, 64, braidHeight, 2.5); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };

/**
 * A liquid cooler's hose from one fitting to another: a braided sleeve with a collar crimped on at each end. It leaves each
 * fitting straight and bends evenly between them, sagging a little under its own weight (`sag`, the way down).
 */
export function sleevedHose(kit: Kit, from: HoseEnd, to: HoseEnd, sag = new THREE.Vector3(0, -1, 0)) {
  const g = new THREE.Group(), r = HOSE_R;
  // Each end runs on as far as the other lies that way, so the hose makes one sweep and never swings past.
  const gap = to.at.clone().sub(from.at), reach = gap.length();
  const pull = (e: HoseEnd, way: 1 | -1) => e.at.clone().addScaledVector(e.dir, Math.max(reach * 0.25, gap.dot(e.dir) * way * 0.62));
  const curve = new THREE.CubicBezierCurve3(from.at, pull(from, 1).addScaledVector(sag, reach * 0.04), pull(to, -1), to.at);
  const geo = new THREE.TubeGeometry(curve, 56, r, 16, false);
  // One braid tile every 5 mm along the hose and eight round it: the texture repeats in the shape, so every hose shares it.
  const L = curve.getLength(), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * L) / 0.05, uv.getY(i) * 8);
  const sleeve = new THREE.Mesh(geo, withNormals(kit.M("#ffffff", { map: braidTone(), rough: 0.75 }), braidNormal(), 0.5));
  sleeve.castShadow = true; sleeve.receiveShadow = true;
  g.add(sleeve);
  const collars = [from, to].map((e) => aimed(turned([[r * 1.02, 0], [r * 1.2, 0.004], [r * 1.24, 0.014], [r * 1.24, 0.034], [r * 1.17, 0.04], [r * 1.17, 0.048], [r * 1.24, 0.054], [r * 1.24, 0.098], [r * 1.16, 0.11], [r * 0.95, 0.112]], 28), e.at, e.dir));
  const collar = new THREE.Mesh(joined(collars), kit.M("#26272b", { rough: 0.4 }));
  collar.castShadow = true;
  g.add(collar);
  return g;
}

/** AMD Wraith Prism: a round shroud with a lit ring over a round heatsink. */
function wraith(kit: Kit, h: number, amd: boolean) {
  const g = new THREE.Group();
  const finAt: THREE.Vector3[] = [], rot: THREE.Euler[] = [];
  for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; finAt.push(new THREE.Vector3(Math.cos(a) * 0.32, Math.sin(a) * 0.32, h * 0.33)); rot.push(new THREE.Euler(0, 0, a)); }
  g.add(instanced(new THREE.BoxGeometry(0.3, 0.008, h * 0.5), kit.M("#b8bcc1", { metal: true, rough: 0.4 }), finAt, rot));
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, h * 0.55, 24), kit.M("#c27a4a", { metal: true, rough: 0.3 }));
  core.rotation.x = Math.PI / 2; core.position.z = h * 0.3;
  g.add(core);
  // The shroud: a turned wall with a rolled lip at the top
  const shroud = turn([[0.54, h * 0.51], [0.545, h * 0.53], [0.545, h * 0.9], [0.54, h * 0.93], [0.5, h * 0.935], [0.49, h * 0.92]], 48, kit.M("#141416", { rough: 0.45, side: THREE.DoubleSide }));
  g.add(opensBy(shroud, 0, 0, h * 0.75));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.025, 10, 96), lamp(kit));
  ring.position.z = h * 0.93;
  g.add(opensBy(ring, 0, 0, h * 0.75));
  const f = makeFan(kit, 0.98, 0.2, { blades: 7, blade: "#4a4d52", hub: "#141416", sticker: amd ? { text: "AMD", bg: "#141416", color: "#e8e8e8" } : undefined, sweep: -0.7, fill: 0.85 });
  f.position.z = h * 0.8;
  g.add(opensBy(f, 0, 0, h * 0.75));
  return g;
}

/**
 * head sits on the socket. A liquid cooler also has its radiator, with its fans, for the view to mount where the case
 * has room, and hoses: where the hoses leave the pump, in the head's frame.
 */
export interface CoolerParts { head: THREE.Group; radiator?: THREE.Group; hoses?: HoseEnd[] }

/** The processor cooler in the board frame, centered on the socket at the board's surface. */
/** clear: how far the memory beside the socket reaches up from the board, when the memory is drawn there. */
export function makeCooler(kit: Kit, c: CoolerShape, fallbackFan: FanLook, clear?: number): CoolerParts {
  const h = mm(c.height);
  if (c.kind === "aio") {
    const pump = c.look === "lf3" ? lf3Pump(kit, clear) : pumpBlock(kit, c, clear);
    return { ...pump, radiator: makeRadiator(kit, c, fallbackFan) };
  }
  if (c.kind === "low-profile") return { head: wraith(kit, h, /\bamd\b|wraith/i.test(c.model)) };
  if (c.look === "nh-d15") {
    return { head: towerCooler(kit, {
      towers: [-0.375, 0.375], tw: 0.5, fw: 1.5, z0: 0.36, z1: h - 0.08, fin: "#cdd1d6", tip: "#d6d8dc", saw: true, logo: "noctua",
      fan: { blades: 7, blade: "#6a3f2e", frame: "#d3c0a1", hub: "#6a3f2e", pads: "#6a3f2e", sticker: { text: "noctua", bg: "#6a3f2e", color: "#e9d8bb" }, sweep: -0.85, fill: 0.96 },
      fanSize: 1.4, fanW: 1.4, fanH: 1.5, fanAt: [0, 0.75], fanZ: 0.97, pipesPerTower: 6, clear,
    }) };
  }
  if (c.look === "pa120") {
    return { head: towerCooler(kit, {
      towers: [-0.3, 0.3], tw: 0.44, fw: 1.25, z0: 0.34, z1: h - 0.07, fin: c.color, tip: "#d6d8dc", saw: false, logo: "Thermalright",
      fan: { blades: 9, blade: "#1a1b1e", frame: c.fanColor ?? "#18191b", hub: "#18191b", sticker: { text: "Thermalright", bg: "#18191b", color: "#cfd2d6" }, sweep: -0.6, fill: 0.82 },
      fanSize: 1.2, fanAt: [0, 0.645], fanZ: 0.86, pipesPerTower: 6, clear,
    }) };
  }
  const dual = c.kind === "dual-tower";
  const fs = mm(c.fanMm);
  return { head: towerCooler(kit, {
    towers: dual ? [-0.3, 0.3] : [0], tw: dual ? 0.44 : 0.5, fw: fs + 0.05, z0: 0.34, z1: h - 0.07, fin: "#c9ccd0", tip: "#d6d8dc", saw: false, cover: c.color === "#c9ccd0" ? "#26272b" : c.color,
    fan: fallbackFan, fanSize: fs, fanAt: dual ? [0, 0.645] : [0.38], fanZ: h / 2 + 0.06, pipesPerTower: 4, clear,
  }) };
}

// ---------- memory ----------
/** A memory stick's circuit board: dark board, small parts peeking below the heatspreader, and the gold contacts
 *  along its bottom edge split by the key notch. Painted once; drawn on both faces. */
function ramBoardArt() {
  return canvasTex("ram-pcb", 1024, 96, (g, w, h) => {
    const r = rng(19);
    g.fillStyle = "#15171a"; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let i = 0; i < 220; i++) g.fillRect(r() * w, h * 0.1 + r() * h * 0.45, 4 + r() * 16, 1);
    for (let i = 0; i < 90; i++) { const x = r() * w, y = h * 0.18 + r() * h * 0.3; g.fillStyle = "#4a4640"; g.fillRect(x, y, 7, 4); g.fillStyle = "#b9b4a6"; g.fillRect(x, y, 2, 4); g.fillRect(x + 5, y, 2, 4); }
    // Gold fingers along the bottom edge, a contact every 1.7 mm (the canvas is the stick's length)
    const notch = w * 0.47;
    g.fillStyle = "#d1ad58";
    for (let x = 6; x < w - 6; x += 7.6) if (Math.abs(x - notch) > 9) g.fillRect(x, h * 0.72, 4.6, h * 0.28);
    g.fillStyle = "rgba(255,240,200,0.35)"; g.fillRect(0, h * 0.72, w, 2);
  });
}

/** Fine ribs running along a stick's brushed top band, as a bump map: a rounded ridge every ~4 mm (the band's UVs are
 *  in units, so the repeat sets the pitch). */
const ramRibs = () => canvasTex("ram-ribs", 4, 32, (g, w, h) => {
  for (let i = 0; i < h; i++) { const k = Math.round(255 * Math.sin((Math.PI * (i + 0.5)) / h) ** 0.7); g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(0, i, w, 1); }
}, { data: true, repeat: [1, 25] });

/**
 * A stick Rig can't name: two pressed plates in satin black, a second, lighter panel raised on each, and a frosted bar along the top that the plates' edges dip to show, held by a dark clip at each end.
 */
function plainSpreader(kit: Kit, m: MemoryShape, g: THREE.Group) {
  const H = mm(m.height), L = 1.33, y0 = -L / 2, y1 = L / 2, gap = 0.008, plate = 0.0165;
  const out = (pts: [number, number][], from: number, depth: number, b: number) => {
    const geo = slabZ(new THREE.Shape(pts.map(([y, z]) => new THREE.Vector2(y, z))), from, depth, b, 1, 2).applyMatrix4(YZX);
    return [geo, geo.clone().rotateZ(Math.PI)];
  };
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    const mesh = new THREE.Mesh(joined(geos), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);
  };
  const dip = H - 0.07, top = H - 0.022;
  // The plates' top edge: full height at the ends and the middle, dipped between.
  const edge: [number, number][] = [[y1, top], [y1 - 0.13, top], [y1 - 0.175, dip], [0.14, dip], [0.095, top], [-0.095, top], [-0.14, dip], [y0 + 0.175, dip], [y0 + 0.13, top], [y0, top]];
  const dark = [...out([[y0, 0.055], [y1, 0.055], ...edge], gap, plate, 0.0035)];
  // Clips over the ends of the bar and its middle, a hair proud of the plates.
  for (const [a, b] of [[y0, y0 + 0.1], [y1 - 0.1, y1], [-0.06, 0.06]]) {
    dark.push(block(-gap - plate - 0.0025, gap + plate + 0.0025, a, b, H - 0.05, H, 0.005));
  }
  for (const d of dark) d.deleteAttribute("uv");
  add(dark, kit.M(new THREE.Color(m.color).lerp(new THREE.Color("#a9adb4"), 0.12), { rough: 0.5 }));
  const face = gap + plate - 0.002, zA = 0.085, zB = dip - 0.022, rise = 0.0095;
  const panels: THREE.BufferGeometry[] = [];
  const a = y0 + 0.05, b = y1 - 0.05;
  panels.push(...out([[a, zA], [b, zA], [b, zB], [a, zB]], face, rise, 0.0035));
  add(panels, kit.M(new THREE.Color(m.color).lerp(new THREE.Color("#a9adb4"), 0.42), { rough: 0.3 }));
  const bar = new THREE.Mesh(block(-0.019, 0.019, y0 + 0.06, y1 - 0.06, H - 0.1, H - 0.004, 0.008, 3), lamp(kit));
  g.add(bar);
}

/** One memory stick in the board frame: X its thickness, Y its length (centered), Z up from the slot. */
export function makeRam(kit: Kit, m: MemoryShape) {
  const g = new THREE.Group();
  const H = mm(m.height), L = 1.33, look = m.look ?? "generic";
  // The board, its key notch cut from the bottom edge, with the painted contacts on both faces
  const pcbTop = H - 0.03, notchY = -L / 2 + L * 0.47;
  const z0 = 0.02;
  const pcbShape = new THREE.Shape([[-L / 2, z0], [notchY - 0.008, z0], [notchY - 0.008, z0 + 0.022], [notchY + 0.008, z0 + 0.022], [notchY + 0.008, z0], [L / 2, z0], [L / 2, pcbTop], [-L / 2, pcbTop]].map(([y, z]) => new THREE.Vector2(y, z)));
  const pcbGeo = new THREE.ExtrudeGeometry(pcbShape, { depth: 0.008, bevelEnabled: false });
  const uv = pcbGeo.attributes.uv, pos = pcbGeo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + L / 2) / L, (pos.getY(i) - z0) / 0.096);
  // The art covers the board's bottom 9.6 mm; above that the board is under the heatspreader, so its top row repeats.
  pcbGeo.applyMatrix4(YZX);
  pcbGeo.translate(-0.004, 0, 0);
  const pcb = new THREE.Mesh(pcbGeo, kit.M("#ffffff", { map: ramBoardArt(), rough: 0.5 }));
  pcb.castShadow = true;
  g.add(pcb);
  if (look === "generic") { plainSpreader(kit, m, g); return g; }

  const lit = look === "vengeance-rgb" ? 0.085 : look === "dominator" ? 0.1 : 0;
  const top = H - lit;
  const bottom = 0.06;
  // Heatspreader outline, drawn along Y and up Z, pressed out to each side with its edges chamfered
  const profile = (): [number, number][] => {
    if (look === "vengeance") return [[-L / 2, bottom], [L / 2, bottom], [L / 2, top - 0.05], [L / 2 - 0.08, top - 0.03], [L * 0.12, top - 0.03], [L * 0.08, top], [-L * 0.42, top], [-L / 2, top - 0.06]];
    if (look === "vengeance-rgb") return [[-L / 2, bottom], [L / 2, bottom], [L / 2, top], [L * 0.3, top], [L * 0.26, top - 0.03], [-L / 2 + 0.06, top - 0.03], [-L / 2, top]];
    // Dominator: the plates run up beside the light bar to the top bar
    if (look === "dominator") return [[-L / 2, bottom], [L / 2, bottom], [L / 2, H - 0.04], [-L / 2, H - 0.04]];
    return [[-L / 2, 0.05], [L / 2, 0.05], [L / 2, top - 0.01], [-L / 2, top - 0.01]];
  };
  const shape = (p: [number, number][]) => new THREE.Shape(p.map(([y, z]) => new THREE.Vector2(y, z)));
  const color = new THREE.Color(look === "dominator" ? "#2b2d31" : m.color).lerp(new THREE.Color("#a9adb4"), 0.1);
  const spreader = kit.M(color, { rough: 0.5, roughMap: brushed([1, 4]) });
  // Each plate is thinner than the old flat slab by what its raised panels add, so the stick keeps its outer size.
  const gap = 0.008, plate = 0.023, c = 0.008;
  const face = gap + plate;
  const pressed = (s: THREE.Shape, depth: number, ch: number) => {
    const geo = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * ch, bevelEnabled: true, bevelSize: ch, bevelThickness: ch, bevelOffset: -ch, bevelSegments: 1, curveSegments: 1 });
    geo.translate(0, 0, ch);
    // Shape (Y, Z) pressed out along X: a rotation, not a mirror
    return geo.applyMatrix4(YZX);
  };
  /** A panel standing `rise` proud of the plate's outer face, its edge cut at 45 degrees all round by `ch`, on both sides
   *  (the far side turned half round, so it reads the same from there). Its back chamfer hides inside the plate. */
  const raised = (pts: [number, number][], rise: number, ch: number, into: THREE.BufferGeometry[]) => {
    const geo = new THREE.ExtrudeGeometry(shape(pts), { depth: Math.max(1e-4, rise - ch), bevelEnabled: true, bevelSize: ch, bevelThickness: ch, bevelOffset: -ch, bevelSegments: 1, curveSegments: 1 });
    geo.translate(0, 0, ch).applyMatrix4(YZX).translate(face - ch, 0, 0);
    into.push(geo, geo.clone().rotateZ(Math.PI));
  };
  const sides: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) sides.push(pressed(shape(profile()), plate, c).translate(side > 0 ? gap : -gap - plate, 0, 0));
  // Raised panels on each outer face, cut to the design, so the face catches light on several planes, not one
  const panels: THREE.BufferGeometry[] = [], bright: THREE.BufferGeometry[] = [];
  let rise = 0, nameZ = (bottom + top) / 2, nameY = -0.17;
  const y0 = -L / 2, y1 = L / 2;
  if (look === "dominator") {
    // A dark panel under the name, then a brushed silver band stepping up to the top bar, both with wide chamfers
    const zA = bottom + (H - 0.04 - bottom) * 0.62;
    rise = 0.009;
    raised([[y0 + 0.045, bottom + 0.03], [y1 - 0.045, bottom + 0.03], [y1 - 0.045, zA - 0.045], [y1 - 0.09, zA], [y0 + 0.09, zA], [y0 + 0.045, zA - 0.045]], rise, 0.0075, panels);
    raised([[y0 + 0.025, zA + 0.02], [y1 - 0.025, zA + 0.02], [y1 - 0.025, H - 0.085], [y1 - 0.055, H - 0.055], [y0 + 0.055, H - 0.055], [y0 + 0.025, H - 0.085]], 0.0075, 0.0065, bright);
    nameZ = (bottom + 0.03 + zA) / 2; nameY = 0.02;
  } else if (look === "vengeance") {
    // An angled panel under the name and a second one, cut parallel to it, under the maker's name: a sloped groove between
    rise = 0.0085;
    raised([[y0 + 0.05, bottom + 0.03], [L * 0.2, bottom + 0.03], [L * 0.28, top - 0.07], [y0 + 0.05, top - 0.07]], rise, 0.0065, panels);
    raised([[L * 0.255, bottom + 0.03], [y1 - 0.045, bottom + 0.03], [y1 - 0.045, top - 0.085], [L * 0.335, top - 0.085]], rise, 0.0065, panels);
    nameZ = (bottom + 0.03 + top - 0.07) / 2;
  } else if (look === "vengeance-rgb") {
    rise = 0.0075;
    raised([[y0 + 0.05, bottom + 0.03], [L * 0.24, bottom + 0.03], [L * 0.3, top - 0.06], [y0 + 0.05, top - 0.06]], rise, 0.006, panels);
    nameZ = (bottom + 0.03 + top - 0.06) / 2;
  }
  const join = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
    const merged = mergeGeometries(list, false);
    list.forEach((x) => x.dispose());
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    g.add(mesh);
  };
  join(sides, spreader);
  if (panels.length) {
    // The panels take a finer, lighter finish than the plate, so their chamfers read as separate planes
    join(panels, look === "dominator" ? kit.M("#3b3e43", { rough: 0.5, roughMap: brushed([1, 6]) }) : kit.M("#36383d", { rough: 0.5, roughMap: brushed([1, 4]) }));
  }
  if (look === "dominator") {
    // Brushed aluminium: the stepped band with fine ribs along it, and the top bar over both plates, its ends cut at an
    // angle, framing the light. Grain and ribs run along the stick, so its whole length catches the light.
    const silver = kit.M("#aeb3b9", { metal: true, rough: 0.42, roughMap: brushed([1, 8]), bump: ramRibs(), bumpScale: 0.8, envI: 0.45 });
    const rail = shape([[y0, H - 0.042], [y1, H - 0.042], [y1, H - 0.028], [y1 - 0.03, H], [y0 + 0.03, H], [y0, H - 0.028]]);
    const crown = plate + 0.0085;
    for (const side of [-1, 1]) bright.push(pressed(rail, crown, 0.008).translate(side > 0 ? gap : -gap - crown, 0, 0));
    join(bright, silver);
  }
  // Printed name on the side facing the front of the case
  const name = look === "vengeance" ? "VENGEANCE" : look === "vengeance-rgb" ? "VENGEANCE RGB" : look === "dominator" ? "DOMINATOR" : "";
  const outer = face + rise + 0.001;
  if (name) {
    const t = decal(kit, name, look === "dominator" ? 0.1 : 0.085, { color: look === "dominator" ? "#d9dbdf" : "#a3a6ac", weight: 800, spacing: 0.06 });
    t.rotation.set(0, Math.PI / 2, Math.PI / 2);
    t.position.set(outer, nameY, nameZ);
    g.add(t);
    if (look !== "dominator") {
      const brand = decal(kit, "CORSAIR", 0.05, { color: "#83868c", weight: 700, spacing: 0.1 });
      brand.rotation.set(0, Math.PI / 2, Math.PI / 2);
      brand.position.set(look === "vengeance" ? outer : face + 0.001, L * 0.385, look === "vengeance" ? (bottom + 0.03 + top - 0.085) / 2 : (bottom + top) / 2 - 0.01);
      g.add(brand);
    }
  }
  if (lit) {
    // The frosted cover over the lights along the top, between the plates (Dominator) or on top of them (Vengeance RGB)
    const lightMat = lamp(kit);
    if (look === "dominator") g.add(span(-gap - 0.0005, gap + 0.0005, -L / 2 + 0.05, L / 2 - 0.05, top, H - 0.004, lightMat, 0.003));
    else g.add(span(-0.03, 0.03, -L / 2 + 0.02, L / 2 - 0.02, top, H, lightMat, 0.012));
  }
  return g;
}

/** Shape (Y, Z) pressed out along X: maps the shape's x to Y, its y to Z and the press to X. */
const YZX = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);

/** The default case and cooler fan when the model isn't known: frosted blades in a frame of its color, its corner pads a
 *  step nearer grey. */
export const plainFan = (frame: string, blade = FROST): FanLook => ({
  blades: 9, blade, frame, hub: frame, pads: `#${new THREE.Color(frame).lerp(new THREE.Color("#808388"), 0.2).getHexString()}`, sweep: -0.5, fill: 0.86,
});
