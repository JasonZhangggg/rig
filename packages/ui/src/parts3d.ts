// Real-looking PC parts for the 3D views, built in code from each part's record (core build.ts).
// Each maker's design is drawn from its own features: shroud shape and trim, fan blades, fin stacks,
// heatpipes, heatspreaders and the printed names, so a TUF card reads as a TUF card.
//
// Frame for everything that sits on the motherboard ("board frame"), 1 unit = 100 mm:
//   X along the board from its rear edge to its front edge, Y up, Z out of the board toward the viewer.
// The tower and the board view both use this frame, so a part sits the same way in both.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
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
export const MATTE = { env: 0.7, minRough: 0.4, metal: 0.8, metalEnv: 0.85, metalMinRough: 0.3 };

/**
 * What every material in every 3D view shares, set from the scene's theme: how light black is drawn (SceneTheme.blackLevel)
 * and the light along the silhouettes of dark parts (edgeLight, in edgeColor). One set of values, so a new theme needs
 * no new shaders.
 */
export const LOOK = {
  // The light theme's values (themes.ts) until a PC view sets its theme's.
  edgeColor: { value: new THREE.Color("#ffffff") }, edgeStrength: { value: 0.3 }, blackLevel: { value: 0.036 },
  /**
   * The inside of the case, in world units, and how much its corners hold back the room's light (0 none), set by the PC
   * view while it draws. A real case
   * is darker in its corners and close to the board than at the glass, and a part darker at its foot than at its top:
   * this stands in for that occlusion, from where a point is, at the cost of a few sums per pixel. The board's face is
   * at aoMax.x. aoMin and aoMax are the faces of the walls seen from inside; AO_REACH is how far past them it goes.
   */
  aoMin: { value: new THREE.Vector3() }, aoMax: { value: new THREE.Vector3() }, aoStrength: { value: 0 },
  /** The big parts standing off the board, as boxes (two corners each): what lies close to one is in its shade. Empty: none. */
  aoBoxMin: { value: [new THREE.Vector3(), new THREE.Vector3()] }, aoBoxMax: { value: [new THREE.Vector3(), new THREE.Vector3()] },
};
/**
 * How far into a wall the case's shading reaches, so the wall's inner face is always in it and its outer face never is:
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
    Object.assign(sh.uniforms, LOOK);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 edgeColor;\nuniform float edgeStrength;\nuniform float blackLevel;\nuniform vec3 aoMin;\nuniform vec3 aoMax;\nuniform float aoStrength;\nuniform vec3 aoBoxMin[2];\nuniform vec3 aoBoxMax[2];")
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
      #ifdef RIG_CASE_AO
      if (aoStrength > 0.0) {
        vec3 wp = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
        vec3 lo = wp - aoMin, hi = aoMax - wp;
        if (min(min(lo.x, lo.y), min(lo.z, min(hi.x, min(hi.y, hi.z)))) > -${AO_REACH}) {
          // A wall hides the room from what faces it and half of it from what stands across it, but nothing from a
          // face lying on it: so the floor darkens toward the corners, not all over, and a part toward its foot.
          vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz;
          float ao = (1.0 - aoStrength * (1.0 - smoothstep(0.0, 0.5, hi.x)) * 0.5 * (1.0 + wn.x))
            * (1.0 - aoStrength * (1.0 - smoothstep(0.0, 0.9, lo.y)) * 0.5 * (1.0 - wn.y))
            * (1.0 - aoStrength * (1.0 - smoothstep(0.0, 0.7, hi.y)) * 0.5 * (1.0 + wn.y))
            * (1.0 - aoStrength * (1.0 - smoothstep(0.0, 0.8, lo.z)) * 0.5 * (1.0 - wn.z))
            * (1.0 - aoStrength * (1.0 - smoothstep(0.0, 0.6, hi.z)) * 0.5 * (1.0 + wn.z));
          for (int i = 0; i < 2; i++) {
            // Toward the nearest point of the box: a face turned to it takes its whole shade, one square to the way there half,
            // and one turned away none, so the part itself keeps its light.
            vec3 off = clamp(wp, aoBoxMin[i], aoBoxMax[i]) - wp;
            float d = length(off);
            if (d > 0.0 && d < 0.6) ao *= 1.0 - aoStrength * 0.75 * (1.0 - smoothstep(0.0, 0.6, d)) * (0.5 + 0.5 * dot(wn, off / d));
          }
          reflectedLight.indirectDiffuse *= ao;
          reflectedLight.indirectSpecular *= ao;
          reflectedLight.directDiffuse *= mix(1.0, ao, 0.7);
        }
      }
      #endif`)
      // White paint reflects nearly all the light, but not quite: near-white is eased down a little (to about 0.9), so a
      // white case's lit faces keep a trace of shading without going grey.
      .replace("#include <color_fragment>", "#include <color_fragment>\n#ifndef USE_MAP\ndiffuseColor.rgb = mix(vec3(blackLevel), vec3(1.0), diffuseColor.rgb);\ndiffuseColor.rgb = min(diffuseColor.rgb, 0.04 + 0.92 * diffuseColor.rgb);\n#endif")
      // Plastic, paint and solder mask have a fine texture that breaks up the sheen a perfectly smooth face would show: they
      // take half the reflections, or a black board mirrors the lights and reads as dark metal. Bare metal keeps all its own.
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef STANDARD\nmaterial.specularColor *= mix(0.5, 1.0, metalnessFactor);\n#endif")
      .replace("#include <opaque_fragment>", `{
        float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float facing = saturate(dot(normal, normalize(vViewPosition)));
        // Only where the surface turns away: a flat side seen edge on is thinner than a pixel, and lit it was a row of bright
        // dashes along every blade and frame.
        float turn = fwidth(facing), curve = smoothstep(0.004, 0.03, turn) * (1.0 - smoothstep(0.2, 0.5, turn));
        outgoingLight += edgeColor * edgeStrength * curve * smoothstep(0.8, 1.0, 1.0 - facing) * (1.0 - smoothstep(0.04, 0.3, lum));
      }
      #include <opaque_fragment>`);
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
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float glassBase;")
      .replace("#include <opaque_fragment>", `outgoingLight = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * diffuseColor.a * ${GLASS.haze.toFixed(3)}
        + (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * saturate(diffuseColor.a / glassBase);
      #include <opaque_fragment>`)
      .replace("#include <premultiplied_alpha_fragment>", "");
  };
  m.customProgramCacheKey = () => "rig-glass";
}
/** How much of glass's own lit color shows over what's behind it, as a share of its tint, and how much of the room it
 *  reflects: enough for a faint sheen of the studio's lights, not so much that the room's grey veils a dark case's inside. */
export const GLASS = { haze: 0.12, env: 0.18 };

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
/** Frosted plastic over a light that's off. */
const BAND = "#5d6066";
export interface FanLook {
  blades: number; blade: string; bladeOp?: number;
  /** Square frame color; missing for a frameless graphics card fan that sits in its shroud. */
  frame?: string;
  hub?: string; sticker?: { text: string; bg: string; color: string };
  /** A ring joining the blade tips (ASUS Axial-tech, Founders Edition). */
  ring?: boolean;
  /** Blade tips joined in pairs (MSI TORX). */
  pairs?: boolean;
  /** Rubber corner pads (Noctua). */
  pads?: string;
  /** A lit ring around the frame (RGB fans). */
  rgb?: string;
  /** How far blades sweep (radians) and how much of the circle they fill (0 to 1). */
  sweep?: number; fill?: number;
  /** Frame outside size when not square (Noctua NF-A15 is 150 by 140). */
  w?: number; h?: number;
}

/**
 * Blades as one mesh: each a pitched, swept, cupped surface with a thickness edge along its leading and trailing edges
 * and round its tip. The face is drawn from both sides, so the edge strips alone give the blade its body: from any side
 * it reads as a moulded blade a couple of millimetres thick, and the cup and the edges catch the light.
 * Texture coordinates run across the blade (u, 0 at the leading edge) and out along it (v, 0 at the root), for
 * bladeShade.
 */
function bladesGeometry(n: number, r0: number, r1: number, depth: number, sweep: number, fill: number, roundTip: boolean, thick: number) {
  // Rows from root to tip, closer together toward the tip, where the edge curves most and the tip rounds off.
  const NR = 10, NC = 6;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const at = (b: number, i: number, j: number) => {
    const base = (b / n) * Math.PI * 2;
    const f = 1 - (1 - i / NR) ** 1.6, r = r0 + (r1 - r0) * f;
    // A broad tip, its corners rounded off, as a moulded blade's are.
    const round = roundTip && f > 0.86 ? Math.sqrt(Math.max(0.3, 1 - ((f - 0.86) / 0.14) ** 2)) : 1;
    // Wide at the root, where the blades overlap seen face on as a real rotor's do, and narrowing a little to the tip.
    const width = ((Math.PI * 2) / n) * fill * (1.12 - 0.16 * f) * round;
    const mid = base + sweep * f * f;
    const t = j / NC - 0.5, a = mid + width * t;
    // Steeper at the root, flatter at the tip, cupped, and the trailing edge curls a little more than the leading edge.
    const z = -t * depth * (1 - 0.42 * f) + depth * 0.34 * (0.25 - t * t) - depth * 0.06 * Math.max(0, t) * f;
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
  const fAt = (i: number) => 1 - (1 - i / NR) ** 1.6;
  for (let b = 0; b < n; b++) {
    const start = pos.length / 3;
    for (let i = 0; i <= NR; i++) for (let j = 0; j <= NC; j++) { pos.push(...at(b, i, j)); uv.push(j / NC, fAt(i)); }
    for (let i = 0; i < NR; i++) for (let j = 0; j < NC; j++) {
      const a = start + i * (NC + 1) + j, c = a + NC + 1;
      idx.push(a, c, a + 1, c, c + 1, a + 1);
    }
    // Edge strips: their own corners, so the edge is crisp against the face.
    const strip = (pts: number[][], u: (k: number) => number, v: (k: number) => number) => {
      const s = pos.length / 3;
      pts.forEach(([x, y, z], k) => { pos.push(x, y, z, x, y, z - thick); uv.push(u(k), v(k), u(k), v(k)); });
      for (let k = 0; k < pts.length - 1; k++) { const p = s + k * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
    };
    const lead: number[][] = [], trail: number[][] = [], tip: number[][] = [];
    for (let i = 0; i <= NR; i++) { lead.push(at(b, i, 0)); trail.push(at(b, i, NC)); }
    for (let j = 0; j <= NC; j++) tip.push(at(b, NR, j));
    strip(lead, () => 0, fAt); strip(trail, () => 1, fAt); strip(tip, (k) => k / NC, () => 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * How light falls across a moulded blade, painted once: a soft bright band along the leading edge, then the face
 * darkening toward the trailing edge as it twists away, a little lighter out toward the tip, where the blade lies flatter.
 * A real blade shows its twist this way in a product shot; the dark plastic alone takes too little light to show it.
 * Light blades get a gentler fall-off, or they would turn grey. Drawn times the blade's color (bladeTone).
 */
function bladeShade(light: boolean) {
  return pixelTex(`fan-blade-shade-${light ? "light" : "dark"}`, 64, 64, (x, y) => {
    const u = (x + 0.5) / 64, v = 1 - (y + 0.5) / 64;
    const edge = Math.exp(-(((u - 0.05) / 0.07) ** 2));
    const fall = 1 - Math.min(1, Math.max(0, (u - 0.04) / 0.96)) ** 0.8;
    const lo = light ? 0.84 : 0.5;
    const tone = lo + (1 - lo) * (0.62 * fall + 0.12 * v) + (1 - lo) * 0.3 * edge;
    return Math.round(255 * Math.min(1, tone));
  });
}
/** The color a blade is drawn in under bladeShade: lighter than the plastic, so the band along the edge can be lighter
 *  than the plain blade and the face behind it darker, and the whole averages to about the plastic's own tone. */
function bladeTone(color: string) {
  const c = new THREE.Color(color), lum = Math.max(1e-4, 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
  const light = lum > 0.3, lead = Math.min(1, lum + (light ? 0.04 : 0.075));
  const k = lead / lum;
  return { color: new THREE.Color(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)), light };
}

/** A hub sticker: a printed disc with a fine ring and the maker's name. */
function sticker(kit: Kit, r: number, s: NonNullable<FanLook["sticker"]>) {
  const tex = canvasTex(`sticker-${s.text}-${s.bg}-${s.color}`, 256, 256, (g) => {
    g.fillStyle = s.bg; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
    // A soft sheen across the paper, so the flat disc doesn't read as a hole.
    const sheen = g.createLinearGradient(0, 0, 256, 256);
    sheen.addColorStop(0, "rgba(255,255,255,0.08)"); sheen.addColorStop(0.5, "rgba(255,255,255,0)"); sheen.addColorStop(1, "rgba(0,0,0,0.12)");
    g.fillStyle = sheen; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
    g.strokeStyle = s.color; g.globalAlpha = 0.35; g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1; g.fillStyle = s.color; g.textAlign = "center"; g.textBaseline = "middle";
    const size = Math.min(70, 300 / Math.max(3, s.text.length) * 1.35);
    g.font = `800 ${size}px Arial, Helvetica, sans-serif`;
    g.fillText(s.text, 128, 130);
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), kit.M("#ffffff", { map: tex, rough: 0.45 }));
  return m;
}

/** A turned shape about Z from a profile of (radius, z) points, without texture coordinates. */
function turned(profile: [number, number][], seg: number) {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  g.deleteAttribute("uv");
  return g;
}

/** Joins shapes into one (all made alike, with or without texture coordinates). */
function joined(geos: THREE.BufferGeometry[]) {
  const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(flat, false);
  for (const g of [...geos, ...flat]) if (g !== out) g.dispose();
  return out;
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

/** A wall standing from z0 to z1 along an outline: facing out for a counterclockwise outline, in for a clockwise one. */
function wallStrip(outline: THREE.Vector2[], z0: number, z1: number) {
  const pts = outline[0].distanceTo(outline[outline.length - 1]) < 1e-6 ? outline.slice(0, -1) : outline;
  const n = pts.length, pos: number[] = [], idx: number[] = [];
  for (const p of pts) pos.push(p.x, p.y, z0, p.x, p.y, z1);
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2;
    idx.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(n * 4).fill(0), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * How a fan frame's faces are toned, as vertex colors times the plastic's own color: a moulded frame shows a clear step
 * between its flat face and its sides, and its chamfers and the flared mouth round the blades catch the light as a soft
 * satin line. Dark plastic takes too little light to show that by itself, so the step is painted into the shape; light
 * plastic gets a gentler one, or its sides would go grey.
 */
const FRAME_TONES = {
  dark: { face: 1, edge: 1.9, side: 0.95, waist: 0.5, duct: 0.55 },
  light: { face: 1, edge: 1.04, side: 0.97, waist: 0.82, duct: 0.8 },
};
type FrameTones = (typeof FRAME_TONES)["dark"];
/** Colors a shape's vertices by which way they face: flat faces (along Z; those nearer the middle than `inner` face in
 *  between the lips), chamfers and flares, outside walls, inside walls. */
function toneByFacing(g: THREE.BufferGeometry, t: FrameTones | number, inner = 0) {
  const p = g.attributes.position, n = g.attributes.normal, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    let v: number;
    if (typeof t === "number") v = t;
    else {
      const nz = Math.abs(n.getZ(i)), out = n.getX(i) * p.getX(i) + n.getY(i) * p.getY(i);
      // Between face and wall the tone eases through the edge's, so a rounded chamfer reads as one soft highlight. A face
      // turned in between the lips sits in the duct's shade.
      const wall = out > 0 ? t.side : t.duct;
      v = nz > 0.97 ? (Math.abs(p.getZ(i)) < inner ? t.waist : t.face) : nz < 0.15 ? wall : t.edge + (nz > 0.6 ? (t.face - t.edge) * ((nz - 0.6) / 0.37) ** 2 : (wall - t.edge) * ((0.6 - nz) / 0.45) ** 2);
    }
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * A square fan frame as one shape, `thick` deep and centered on z = 0, moulded as a real one is: a lip at the front and
 * the back, each with a rounded chamfer round its outside and round its opening (a small bell mouth into the duct), and
 * between the lips the round duct itself, its wall close to the sides at their middle and falling away toward the
 * corners, where a post round each screw hole ties the lips together. Seen from the side, as the fans under a radiator
 * are, the duct's curve and the posts show between the lips, so it reads as a fan's frame and not as a block. Toned by
 * FRAME_TONES.
 */
function fanFrameGeometry(fw: number, fh: number, R: number, thick: number, size: number, tones: FrameTones) {
  const lip = Math.max(0.016, thick * 0.25), cr = size * 0.075, c = size * 0.058;
  // A 120 mm frame's opening nearly meets its sides, so the chamfers are as broad as the strip of face between them allows.
  const half = Math.min(fw, fh) / 2, b = Math.min(size * 0.017, lip * 0.3, (half - R + size * 0.005) / 2);
  // A chamfer grows the outline by `b` halfway through, and shrinks a hole by as much: the opening is round R at the face
  // (or as near as the side allows) and a chamfer's width narrower inside, still clear of the blade tips.
  const open = Math.min(R + b, half - b - size * 0.003), ductR = open - b;
  const s = roundRect(fw - 2 * b, fh - 2 * b, cr - b);
  s.holes.push(circle(open, 0, 0, 48));
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) s.holes.push(circle(size * 0.021 + b, sx * (fw / 2 - c), sy * (fh / 2 - c), 10));
  const front = new THREE.ExtrudeGeometry(s, { depth: lip - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 6 });
  const back = front.clone();
  front.translate(0, 0, thick / 2 - lip + b);
  back.translate(0, 0, -thick / 2 + b);
  // Between the lips only walls: the duct's inside and outside, and the posts. They reach into the lips past their
  // chamfers, where the lips' holes are straight, so no seam opens at the joint.
  const z0 = -thick / 2 + lip - 1.5 * b, z1 = thick / 2 - lip + 1.5 * b;
  const duct = wallStrip(circle(ductR, 0, 0, 48).getPoints(), z0, z1);
  const shell = wallStrip(circle(Math.min(ductR + size * 0.012, half - b - size * 0.004), 0, 0, 48).getPoints().reverse(), z0 + b, z1 - b);
  // Each post fills its corner out to the outline, so nothing shows through the frame past the duct.
  const pi = c + size * 0.042, pw = pi - b - size * 0.008;
  const posts = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) =>
    wallStrip(roundRect(pw, pw, size * 0.0375, sx * (fw / 2 - pi + pw / 2), sy * (fh / 2 - pi + pw / 2)).getPoints(3), z0 + b, z1 - b));
  // A narrow ledge inside the duct behind the blade tips, so the gap round the tips shows the fan's own dark inside
  const ledge = new THREE.RingGeometry(R - size * 0.03, ductR + 0.001, 48, 1);
  ledge.translate(0, 0, -thick / 2 + lip);
  const parts = [front, back, duct, ...posts].map((g) => { g.deleteAttribute("uv"); return toneByFacing(g, tones, thick / 2 - lip * 0.5); });
  for (const g of [ledge, shell]) g.deleteAttribute("uv");
  // No picture goes on it, and without texture coordinates it joins the motor and struts behind it in one shape. The
  // duct's outside is set back between the lips, in their shade, a step darker than their sides.
  return joined([toneByFacing(ledge, tones.duct), toneByFacing(shell, tones.waist), ...parts]);
}

/**
 * The plastic a fan frame is moulded in: near-black is lifted to a dark charcoal, as a product shot shows a black frame,
 * so its faces have something to catch the light with; satin, not matte. Its color comes from its shape (vertexColors).
 */
function frameMaterial(kit: Kit, color: string) {
  const c = new THREE.Color(color), lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, floor = 0.04;
  if (lum < 1e-4) c.setRGB(floor, floor, floor);
  else if (lum < floor) c.multiplyScalar(floor / lum);
  const m = kit.M(c, { rough: 0.22 });
  m.vertexColors = true;
  return { m, light: lum > 0.3 };
}

/**
 * A fan facing +Z (air in at +Z), `size` across the blades' circle, `thick` deep.
 * Its rotor, which spins about Z, is handed to kit.spin.
 */
export function makeFan(kit: Kit, size: number, thick: number, look: FanLook) {
  const g = new THREE.Group();
  const R = size * 0.47, hubR = size * (look.frame ? 0.17 : 0.2);
  if (look.frame) {
    const fw = look.w ?? size, fh = look.h ?? size, ft = Math.max(0.012, thick * 0.13);
    const { m: frameMat, light } = frameMaterial(kit, look.frame);
    const tones = FRAME_TONES[light ? "light" : "dark"];
    const frame = new THREE.Mesh(kept(`fan-frame|${fw}|${fh}|${thick}|${size}|${light}`, () => fanFrameGeometry(fw, fh, R, thick, size, tones)), frameMat);
    frame.castShadow = true; frame.receiveShadow = true;
    g.add(frame);
    if (look.pads) {
      // Rubber pads wrapped round each corner, front and back
      const padMat = kit.M(look.pads, { rough: 0.9 });
      const p = size * 0.12, pd = Math.max(0.02, thick * 0.24);
      const padGeo = kept(`fan-pads|${fw}|${fh}|${thick}|${size}`, () => {
        const pads: THREE.BufferGeometry[] = [];
        for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) for (const sz of [-1, 1]) {
          const pad = new RoundedBoxGeometry(p, p, pd, 2, Math.min(p, pd) * 0.4);
          pad.translate(sx * (fw / 2 - p / 2 + 0.004), sy * (fh / 2 - p / 2 + 0.004), sz * (thick / 2 - pd / 2 + 0.004));
          pads.push(pad);
        }
        return joined(pads);
      });
      g.add(new THREE.Mesh(padGeo, padMat));
    }
    // Motor housing at the back, with a turned rim, and the swept struts that hold it to the frame
    const zb = -thick / 2, mh = ft * 1.6;
    const backGeo = kept(`fan-back|${size}|${thick}|${hubR}|${ft}|${light}`, () => {
      const parts: THREE.BufferGeometry[] = [turned([[0, zb], [hubR * 1.02, zb], [hubR * 1.04, zb + mh * 0.6], [hubR * 0.98, zb + mh], [hubR * 0.4, zb + mh], [0, zb + mh]], 28)];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4, len = R - hubR + size * 0.01;
        const st = new THREE.BoxGeometry(len, size * (i === 3 ? 0.05 : 0.03), ft);
        st.deleteAttribute("uv");
        st.rotateZ(a + 0.22);
        st.translate(Math.cos(a) * (hubR + len / 2 - size * 0.005), Math.sin(a) * (hubR + len / 2 - size * 0.005), zb + ft / 2);
        parts.push(st);
      }
      // The motor and struts sit back in the duct, a little darker than the frame's face.
      return toneByFacing(joined(parts), tones.duct * 1.3);
    });
    const back = new THREE.Mesh(backGeo, frameMat);
    back.castShadow = true; back.receiveShadow = true;
    g.add(back);
    if (look.rgb) {
      // The frosted band a light ring is behind, unlit: Rig doesn't know whether it's on. Lit, it was a white line drawn
      // round every fan.
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R + size * 0.012, size * 0.01, 6, 64), kit.M(BAND, { rough: 0.8 }));
      ring.position.z = thick / 2 - 0.002;
      g.add(ring);
    }
  }
  const rotor = new THREE.Group();
  const tone = bladeTone(look.blade);
  const bladeMat = kit.M(tone.color, { map: bladeShade(tone.light), rough: 0.5, op: look.bladeOp ?? 1, side: THREE.DoubleSide });
  // A hub in the blades' color takes their material, at a tone on the shade map a little above the blades' average, so it
  // is one shape with them when the part is joined up; both faces, like the blades.
  const sameHub = (look.hub ?? look.blade) === look.blade && (look.bladeOp ?? 1) === 1;
  const hubMat = sameHub ? bladeMat : kit.M(look.hub ?? look.blade, { rough: 0.35, side: THREE.DoubleSide });
  // A turned hub: a slight taper, a rounded front edge and a shallow dish for the sticker
  const z0 = -thick * 0.23, z1 = thick * 0.43, e = Math.min(hubR * 0.12, thick * 0.08);
  const hub = new THREE.Mesh(kept(`fan-hub|${hubR}|${thick}|${sameHub}`, () => {
    const h = turned([[0, z0], [hubR * 1.03, z0], [hubR, z1 - e], [hubR - e * 0.35, z1 - e * 0.25], [hubR - e, z1], [hubR * 0.9, z1], [hubR * 0.88, z1 - e * 0.3], [0, z1 - e * 0.3]], 32);
    if (sameHub) h.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(h.attributes.position.count * 2).fill(0).map((_, i) => (i % 2 ? 0.6 : 0.2)), 2));
    return h;
  }), hubMat);
  rotor.add(hub);
  if (look.sticker) {
    const st = sticker(kit, hubR * 0.86, look.sticker);
    st.position.z = z1 - e * 0.3 + 0.001;
    rotor.add(st);
  }
  const tipR = R - size * 0.012;
  const bladeArgs = [look.blades, hubR * 0.96, tipR, thick * 0.62, look.sweep ?? -0.55, look.fill ?? 0.8, !look.ring && !look.pairs, size * 0.012] as const;
  const blades = new THREE.Mesh(kept(`fan-blades|${bladeArgs.join("|")}`, () => bladesGeometry(...bladeArgs)), bladeMat);
  rotor.add(blades);
  if (look.ring) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(tipR + 0.004, tipR + 0.004, thick * 0.3, 64, 1, true), kit.M(look.blade, { rough: 0.35, side: THREE.DoubleSide }));
    ring.rotation.x = Math.PI / 2;
    ring.position.z = -thick * 0.02;
    rotor.add(ring);
  }
  if (look.pairs) {
    // TORX: an arc ties each pair of blade tips together
    for (let i = 0; i < look.blades; i += 2) {
      const a0 = (i / look.blades) * Math.PI * 2 + (look.sweep ?? -0.55) - 0.25;
      const arc = new THREE.Mesh(new THREE.CylinderGeometry(tipR + 0.003, tipR + 0.003, thick * 0.22, 24, 1, true, a0, (Math.PI * 2 / look.blades) * 1.9), kit.M(look.blade, { rough: 0.35, side: THREE.DoubleSide }));
      arc.rotation.x = Math.PI / 2;
      rotor.add(arc);
    }
  }
  g.add(rotor);
  if (kit.spin) {
    rotor.userData.blades = look.blades;
    rotor.traverse((o) => { o.userData.noShadow = true; });
    kit.spin(rotor);
    g.add(spinBlur(kit, look, hubR * 0.96, tipR, thick * 0.62 * 0.6));
  }
  g.add(fanHitArea(R));
  return g;
}

/** Frames a second the view draws while fans turn (scene.ts). */
export const FAN_FPS = 20;
/**
 * How fast a fan turns on screen, in radians a second: with its reading, but never more than a third of the way from one
 * blade to the next between two frames. Any faster and the eye can't follow a blade from frame to frame, so the fan seems
 * to stutter, stand still or run backwards instead of turning.
 */
export function fanSpeed(rpm: number, blades: number) {
  return Math.min(rpm * 0.012, ((Math.PI * 2) / blades / 3) * FAN_FPS);
}

/**
 * A still, see-through disc just behind the blades, in their color: what the eye sees of a spinning fan. The view draws
 * at 20 frames a second, and between two frames the blades turn further than the gaps between them are wide, so without
 * it whatever is behind the fan (a cooler's fins, a case wall) shows through in a new place every frame and flashes. It
 * also casts the blades' shadow, which stays put, as the turning blades cast none: the view keeps its shadows while fans
 * turn and casts them again only when something moves, so a blade's shadow would sit still and jump.
 */
function spinBlur(kit: Kit, look: FanLook, r0: number, r1: number, z: number) {
  const m = kit.M(look.blade, { op: 0.72 * (look.bladeOp ?? 1), side: THREE.DoubleSide });
  m.userData.outlineParameters = { visible: false };
  const disc = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 64), m);
  disc.position.z = -z;
  return disc;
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
    shroud: ["#25272a", false, 0.55], trim: ["#50545b", false, 0.5], rim: ["#2e3135", false, 0.5], back: ["#2b2d31", false, 0.55], bracket: ["#b9bcc0", true, 0.5],
    fins: "#a3a8ae", depth: 0.32, wall: 0.45, rise: [0.3, 0.82], rimW: 0.022,
    fan: { blades: 9, blade: "#1b1c1e", hub: "#1b1c1e", sweep: -0.55, fill: 0.8 },
    edgeColor: "#c9ccd1", edgeLight: "white", flow: true,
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
  return g;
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

/** The backplate's paint: a faint grain and the maker's name. Its panels and vents are shaped, not painted. */
function backplateTex(d: GpuDesign, look: string, L: number, Hc: number, at: { x: number; z: number; w: number }) {
  const W = 1024, H = Math.round((W * Hc) / L);
  return canvasTex(`gpu-back-${look}-${L}-${Hc}`, W, H, (g) => {
    const X = (x: number) => (x / L) * W, Z = (z: number) => (z / Hc) * H;
    g.fillStyle = PAINT_BASE; g.fillRect(0, 0, W, H);
    const r = rng(3);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.035})`; g.fillRect(0, r() * H, W, 1); }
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
export const gpuPlugAt = (s: GpuShape) => mm(s.length) * (s.look === "fe" ? 0.5 : 0.6);

/**
 * A graphics card in the board frame: X from the bracket (0) to the far end (length), Y down from the
 * backplate (0) to the fans (-thickness), Z from the slot edge (0) to the top edge (height).
 */
export function makeGpu(kit: Kit, s: GpuShape, o: { power?: boolean } = {}) {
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
    // Every slanted line on it leans the same way, `k` in X for each unit across.
    const k = 0.42, gx = L * 0.3, gz = Hc * 0.48, zTop = Hc - 0.004, mid = Hc / 2;
    const bar = (xa: number, xb: number, za: number, zb: number): [number, number][] =>
      [[xa + (za - mid) * k, za], [xb + (za - mid) * k, za], [xb + (zb - mid) * k, zb], [xa + (zb - mid) * k, zb]];
    const outline = xz(cutRect(0.02, L - 0.01, 0.02, zTop, 0.025));
    const cut = (pts: [number, number][]) => outline.holes.push(new THREE.Path(xz(pts).getPoints().reverse()));
    // The window the chip's spring bracket sits in, and the slots at the far end that the fins show through
    cut(cutRect(gx - 0.235, gx + 0.235, gz - 0.235, gz + 0.235, 0.05));
    const half = (Hc - 0.25) / 2, reach = (half / 2) * k, v0 = L * ventFrom + 0.06 + reach, v1 = L - 0.06 - reach, nv = Math.max(2, Math.round((v1 - v0) / 0.085)), vp = (v1 - v0) / nv;
    for (let i = 0; i < nv; i++) for (const z of [0.1 + half / 2, Hc - 0.1 - half / 2]) cut(bar(v0 + vp * (i + 0.2) + (mid - z) * k, v0 + vp * (i + 0.8) + (mid - z) * k, z - half / 2, z + half / 2));
    const under = fin([`#${new THREE.Color(d.back[0]).multiplyScalar(0.62).getHexString()}`, d.back[1], d.back[2]]);
    P.add(under, faceSlab(outline, -0.025, 0.015, 0.005));
    // Its edges fold down over the board, along the side that faces the glass and the one by the slot
    P.add(under, edgeSlab(cutRect(0.05, L - 0.04, -0.046, -0.014, 0.012), zTop - 0.016, 0.014, 0.004));
    P.add(under, edgeSlab(cutRect(L * ventFrom + 0.02, L - 0.04, finTop - 0.02, -0.014, 0.01), 0.024, 0.014, 0.004));
    const ze = Hc - 0.07, pa = gx + 0.33, pb = L * ventFrom - 0.05;
    // The maker's name goes on the panel past the chip, on the side nearer the glass
    const nameZ = (mid + 0.03 + ze) / 2, name = { x: (pa + pb - 0.2) / 2 + (nameZ - mid) * k, z: nameZ, w: pb - pa - 0.36 };
    const backMat = paint(kit.M("#ffffff", { metal: d.back[1], rough: d.back[2], map: backplateTex(d, look, L, Hc, name) }), d.back[0]);
    // Panels pressed up out of it, slanted where they meet
    const press = (pts: [number, number][], mat = backMat) => P.add(mat, backUV(faceSlab(xz(pts), -0.013, 0.013, 0.006)));
    const slantEnd = (xa: number, xb: number, za: number, zb: number): [number, number][] => [[xa, za], [xb + (za - mid) * k, za], [xb + (zb - mid) * k, zb], [xa, zb]];
    press(slantEnd(0.07, gx - 0.33, 0.07, ze));
    press(bar(pa, pb - 0.2, 0.07, mid - 0.03)); press(bar(pa, pb - 0.2, mid + 0.03, ze));
    press(bar(pb - 0.165, pb - 0.125, 0.07, ze), fin(d.trim)); press(bar(pb - 0.09, pb, 0.07, ze));
    // The spring bracket over the chip: a steel cross held by four screws
    const spring = kit.M("#6d7177", { metal: true, rough: 0.6 });
    for (const a of [Math.PI / 4, -Math.PI / 4]) P.add(spring, faceSlab(xz(cutRect(-0.245, 0.245, -0.028, 0.028, 0.012)), a > 0 ? -0.0165 : -0.0135, 0.008, 0.002).rotateY(a).translate(gx, 0, gz));
    P.add(spring, faceSlab(xz(cutRect(gx - 0.085, gx + 0.085, gz - 0.085, gz + 0.085, 0.03)), -0.017, 0.016, 0.003));
  }

  // ---------- board and gold fingers ----------
  // A short board where air flows through the far end; on a Founders Edition it stops before the far fan.
  const pcbEnd = fe ? x2 - hr - 0.05 : L * ventFrom;
  P.add(kit.M("#121314", { rough: 0.7 }), boxAt(0.015, pcbEnd, -bp - 0.016, -bp, -0.01, Hc - (fe ? 0.05 : 0.03)));
  const pitch = 0.01, f0 = 0.42, notch = f0 + 0.115;
  const fingers = [boxAt(f0, notch, -bp - 0.015, -bp - 0.001, -0.07, -0.01), boxAt(notch + 0.019, 1.31, -bp - 0.015, -bp - 0.001, -0.07, -0.01)];
  const goldMat = kit.M("#ffffff", { metal: true, rough: 0.45, map: fingerTex() });
  for (const g of fingers) P.add(goldMat, setUV(g, (x, _y, z) => [(x - f0) / pitch, (z + 0.07) / 0.06]));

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
    const pipeMat = fin(["#9a9ea4", true, 0.5]), r = 0.027, room = finTop - finBottom, nPipes = room > 0.27 ? 3 : 2, near = xA - 0.1;
    for (let i = 0; i < nPipes; i++) {
      const y = finTop - 0.042 - ((room - 0.085) / (nPipes - 1)) * i * 0.8, za = Hc - 0.084, x1 = n0 - 0.03 - i * 0.03;
      const path = [[near, za], [x1 - 0.06, za], [x1 - 0.045, za - 0.002], [x1 - 0.014, za - 0.018], [x1, za - 0.05], [x1, za - 0.16]].map(([x, z]) => new THREE.Vector3(x, y, z));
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
    const plain = (g: THREE.BufferGeometry) => setUV(g, () => [0.002, 0.002]), SL = 0.5;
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
    for (let i = 0; i < 3; i++) along(rimMat, [[wallTop + 0.022, face0 - 0.03], [wallTop + 0.022, face0 - 0.005], [under - 0.045, face0 - 0.005], [under - 0.045, face0 - 0.03]], xB + 0.045 + i * 0.045, xB + 0.066 + i * 0.045, SL, SL, 0.004);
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
    const lit = new THREE.Mesh(faceSlab(xz([[L - 0.13, 0.33], [L - 0.1, 0.33], [L - 0.04, Hc - 0.2], [L - 0.07, Hc - 0.2]]), -T + 0.001, 0.027, 0.002, 2), kit.M("#ffffff", { map: rgbStrip(), emissive: "#ffffff", ei: 1.1, emap: true }));
    card.add(lit);
  } else if (look === "ventus") {
    // Folded grey and black armor between the fans, and an angled grey plate at the far end that leans toward it
    wedges(0.12, 0.2, 0.06, trimMat, fin(["#2a2b2f", false, 0.6]));
    const e = centers[centers.length - 1] + hr + rimW + 0.015;
    if (L - 0.03 - e > 0.04) {
      const pts: [number, number][] = [[e + 0.03, 0.035], [L - 0.045, 0.035], [L - 0.045, zt], [e, zt]];
      P.add(trimMat, faceUV(tiltedPlate(pts, [e + 0.03, 0.035], [e, zt], [L - 0.045, 0.035], 0.004, 0.02, T, yBack)));
    }
  } else if (!fe) {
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
    const t = decal(kit, edge, h, { color: d.edgeColor, weight: 800, italic: look === "tuf" || look === "strix", spacing: fe ? 0.12 : 0.05, lit: d.edgeLit });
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
  if (o.power !== false) {
    const py1 = -bp - 0.02, w = 0.21, h = 0.09, plug = new THREE.Shape(cutRect(plugX - w / 2, plugX + w / 2, py1 - h, py1, 0.008).map(([x, y]) => new THREE.Vector2(x, y)));
    const hole = (x: number, y: number, a: number, b: number) => plug.holes.push(rectPath(x - a / 2, x + a / 2, y - b / 2, y + b / 2));
    for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) hole(plugX + (c - 2.5) * 0.031, py1 - 0.044 - r * 0.03, 0.022, 0.021);
    for (let c = 0; c < 4; c++) hole(plugX + (c - 1.5) * 0.024, py1 - 0.017, 0.013, 0.01);
    P.add(socket, new THREE.ExtrudeGeometry(plug, chamfered(0.06, 0.003, 1)).translate(0, 0, Hc - 0.067));
    P.add(kit.M("#050506", { rough: 0.9 }), boxAt(plugX - w / 2 + 0.006, plugX + w / 2 - 0.006, py1 - h + 0.006, py1 - 0.006, Hc - 0.09, Hc - 0.05));
    P.add(socket, boxAt(plugX - 0.035, plugX + 0.035, py1 - h - 0.012, py1 - h, Hc - 0.045, Hc - 0.016));
  }

  // ---------- slot bracket at the back of the case ----------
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
  if (yv1 - yv0 > 0.06) {
    const cols = Math.max(1, Math.round((yv1 - yv0) / 0.22)), len = (yv1 - yv0) / cols;
    for (let c = 0; c < cols; c++) for (let z = 0.07; z < 1.1; z += 0.06) {
      bracket.holes.push(rectPath(z, z + 0.026, -(yv0 + len * (c + 1) - 0.015), -(yv0 + len * c + 0.015)));
    }
  }
  P.add(fin(d.bracket), endSlab(bracket, -0.015, 0.012, 0));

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
  /** How far the memory beside the socket reaches up from the board: the fan over it slides up to clear it, as real dual-tower fans do. */
  clear?: number;
  /** Stamped into the top fin. */
  logo?: string;
}

function finShape(tw: number, fw: number, saw: boolean) {
  const s = new THREE.Shape();
  const teeth = 9, t = 0.016;
  s.moveTo(-tw / 2, -fw / 2);
  s.lineTo(tw / 2, -fw / 2);
  // A straight edge needs no points along it: every fin is drawn, so points that add no shape cost the most here.
  if (saw) for (let i = 1; i < teeth * 2; i++) s.lineTo(tw / 2 - (i % 2 ? t : 0), -fw / 2 + (fw * i) / (teeth * 2));
  s.lineTo(tw / 2, fw / 2);
  s.lineTo(-tw / 2, fw / 2);
  if (saw) for (let i = 1; i < teeth * 2; i++) s.lineTo(-tw / 2 + (i % 2 ? t : 0), fw / 2 - (fw * i) / (teeth * 2));
  return s;
}

/**
 * A tower's top fin, painted once and stretched over it: fine brushing across it, as the roughness map runs, and the stamped step a few
 * millimetres in from its edge, a soft dark line with a light one inside it, as the press leaves in sheet aluminium.
 */
const topFinArt = () => canvasTex("tower-top-fin", 128, 256, (g, w, h) => {
  const r = rng(11);
  g.fillStyle = "#f6f6f6"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) {
    const y = r() * h, v = Math.round(222 + r() * 33);
    g.fillStyle = `rgba(${v},${v},${v},${0.2 + r() * 0.3})`;
    g.fillRect(0, y, w, 0.5 + r() * 1);
  }
  const step = (inset: number, color: string, lw: number) => { g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); g.roundRect(inset, inset * 0.5, w - 2 * inset, h - inset, 5); g.stroke(); };
  step(10, "rgba(110,112,116,0.4)", 1.5);
  step(11.5, "rgba(255,255,255,0.55)", 1.2);
});

function towerCooler(kit: Kit, sp: TowerSpec) {
  const g = new THREE.Group();
  // Fins: thin plates parallel to the board, stacked away from it
  const fin = new THREE.ExtrudeGeometry(finShape(sp.tw, sp.fw, sp.saw), { depth: 0.005, bevelEnabled: false });
  const at: THREE.Vector3[] = [];
  const pitch = 0.026;
  for (const tx of sp.towers) for (let z = sp.z0; z <= sp.z1; z += pitch) at.push(new THREE.Vector3(tx, 0, z));
  g.add(instanced(fin, kit.M(sp.fin, { metal: true, rough: 0.3 }), at));
  // In the gaps between fins, the stack's shadowed inside: each fin's edge then stands out as a bright line against it.
  const inside = kit.M("#2e3034", { rough: 0.72 });
  for (const tx of sp.towers) g.add(span(tx - sp.tw / 2 + 0.035, tx + sp.tw / 2 - 0.035, -sp.fw / 2 + 0.035, sp.fw / 2 - 0.035, sp.z0, sp.z1, inside, 0));
  // A slightly thicker top fin, cut like the rest and pressed from the same sheet: brushed across, with a stamped step round its
  // edge, and the maker's name pressed into it
  const topMat = kit.M(sp.fin, { metal: true, rough: 0.3, roughMap: brushed([1, 2]), map: topFinArt() });
  const topGeo = new THREE.ExtrudeGeometry(finShape(sp.tw - 0.004, sp.fw - 0.004, sp.saw), { depth: 0.012, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 });
  setUV(topGeo, (x, y) => [x / sp.tw + 0.5, y / sp.fw + 0.5]);
  for (const tx of sp.towers) {
    const top = new THREE.Mesh(topGeo, topMat);
    top.position.set(tx, 0, sp.z1 + 0.007);
    top.castShadow = true; top.receiveShadow = true;
    g.add(top);
    if (sp.logo) {
      const name = decal(kit, sp.logo, Math.min(0.09, sp.tw * 0.18), { color: "#80848a", weight: 700, rough: 0.6 });
      name.rotation.z = Math.PI / 2;
      name.position.set(tx, 0, sp.z1 + 0.0215);
      g.add(name);
    }
  }
  // Heatpipes: through the base, bending up into each tower, ends showing above the top fin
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
  const pipeMat = kit.M(sp.tip, { metal: true, rough: 0.42 });
  g.add(pipes(paths, 0.03, pipeMat, false));
  // Each pipe's end above the top fin: the fin's punched collar round it, the plated tube, and the crimped, domed cap
  // that seals it, so it reads as a sealed tube and not a bead.
  const r = 0.03, zt = sp.z1 + 0.021;
  const capGeo = kept("tower-pipe-cap", () => turned([[0, 0], [r * 1.42, 0], [r * 1.38, 0.003], [r * 1.04, 0.004], [r, 0.006], [r, 0.022],
    [r * 0.95, 0.027], [r * 0.78, 0.032], [r * 0.5, 0.0355], [r * 0.22, 0.0365], [r * 0.2, 0.039], [r * 0.1, 0.0405], [0, 0.0405]], 14));
  const caps: THREE.BufferGeometry[] = [];
  for (const p of paths) for (const end of [p[0], p[p.length - 1]]) caps.push(capGeo.clone().translate(end.x, end.y, zt));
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
    // Each clip: a wire along the fan's side, hooked into the frame's corner holes at both ends
    const wires: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const x = fx + 0.04, zo = fanZ + s * (fanW / 2 + 0.012), zin = fanZ + s * (fanW / 2 - 0.07), h1 = fanH / 2 - 0.07;
      const path = [new THREE.Vector3(x, h1, zin), new THREE.Vector3(x, h1 + 0.02, zo), new THREE.Vector3(x, 0, zo + s * 0.006), new THREE.Vector3(x, -h1 - 0.02, zo), new THREE.Vector3(x, -h1, zin)];
      const w = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, false, "centripetal"), 20, 0.006, 5, false);
      w.deleteAttribute("uv");
      wires.push(w);
    }
    unit.add(new THREE.Mesh(joined(wires), clip));
    g.add(opensBy(unit, 0, 0, lift));
  }
  return g;
}

/** A knurled fitting standing on +Y from y0 to y1 at (x, z): a ribbed swivel and a smooth collar the hose's ferrule meets. */
function fittingGeo(x: number, y0: number, y1: number, z: number, r: number) {
  const k = new THREE.CylinderGeometry(r, r, (y1 - y0) * 0.7, 12);
  k.translate(0, y0 + (y1 - y0) * 0.35, 0);
  const c = new THREE.CylinderGeometry(r * 1.12, r * 1.12, (y1 - y0) * 0.3, 18);
  c.translate(0, y0 + (y1 - y0) * 0.85, 0);
  const out = joined([k, c]);
  out.deleteAttribute("uv");
  out.translate(x, 0, z);
  return out;
}

/** A pump cap's face: smooth dark plastic with a soft sheen across it and a fine printed ring. No words: Rig rarely knows whose pump it is. */
const capFace = () => canvasTex("pump-face", 256, 256, (g) => {
  const grad = g.createLinearGradient(40, 20, 216, 236);
  grad.addColorStop(0, "#45484e"); grad.addColorStop(0.55, "#313338"); grad.addColorStop(1, "#26282c");
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(200,204,210,0.16)"; g.lineWidth = 2; g.beginPath(); g.arc(128, 128, 96, 0, Math.PI * 2); g.stroke();
});

/** Arctic Liquid Freezer III pump head, in the board frame on the socket. */
function lf3Pump(kit: Kit) {
  const g = new THREE.Group();
  const body = kit.M("#1c1d20", { rough: 0.5 });
  // Rounded body with a chamfered top edge, on its cold plate
  const b = 0.02;
  const bodyGeo = new THREE.ExtrudeGeometry(roundRect(0.82 - 2 * b, 0.74 - 2 * b, 0.08), { depth: 0.4 - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1, curveSegments: 6 });
  bodyGeo.translate(0.04, 0, 0.05 + b);
  const bm = new THREE.Mesh(bodyGeo, body);
  bm.castShadow = true; bm.receiveShadow = true;
  g.add(bm);
  g.add(cbox(0.6, 0.56, 0.05, 0.008, kit.M("#b9bcc0", { metal: true, rough: 0.35 }), 0.04, 0, 0.03));
  // Cover, set on the body with a bevel that catches the light, its vent for the small VRM fan, and the name
  const cb = 0.012;
  const coverGeo = new THREE.ExtrudeGeometry(roundRect(0.72 - 2 * cb, 0.62 - 2 * cb, 0.06), { depth: 0.03 - 2 * cb, bevelEnabled: true, bevelSize: cb, bevelThickness: cb, bevelSegments: 1, curveSegments: 6 });
  coverGeo.translate(0.04, 0, 0.44 + cb);
  g.add(new THREE.Mesh(coverGeo, kit.M("#26272b", { rough: 0.3 })));
  const ventTex = canvasTex("lf3-vent", 256, 64, (c, _w, h) => {
    c.fillStyle = "#08090a";
    for (let i = 0; i < 9; i++) { c.beginPath(); c.roundRect(8 + i * 27.5, 8, 18, h - 16, 9); c.fill(); }
  });
  const vent = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), kit.M("#ffffff", { map: ventTex, cutout: true, rough: 0.8 }));
  vent.position.set(0.04, -0.19, 0.4705);
  g.add(vent);
  const name = decal(kit, "ARCTIC", 0.08, { color: "#d9dbde", weight: 700, spacing: 0.18 });
  name.position.set(0.04, 0.1, 0.4705);
  g.add(name);
  // Hose fittings, pointing up out of the top edge
  const fit = new THREE.Mesh(joined([-0.12, 0.12].map((dx) => fittingGeo(0.3 + dx, 0.36, 0.48, 0.3, 0.052))), kit.M("#141518", { rough: 0.35 }));
  fit.castShadow = true;
  g.add(fit);
  return { head: g, hoses: [-0.12, 0.12].map((dx) => new THREE.Vector3(0.3 + dx, 0.48, 0.3)) };
}

/**
 * A liquid cooler's pump block, in the board frame on the socket: a round cap in black plastic with softly rounded
 * edges and a plain dark face, a thin frosted band let into the edge of the face, the black bracket's arms and
 * steel thumb screws round its foot, the edge of its copper plate under it, and two hose fittings on a block on the side
 * toward the top of the case.
 */
function pumpBlock(kit: Kit, c: CoolerShape) {
  const g = new THREE.Group();
  const body = kit.M(new THREE.Color(c.color).lerp(new THREE.Color("#9da1a8"), 0.09), { rough: 0.45 });
  g.add(cbox(0.5, 0.5, 0.04, 0.006, kit.M("#b06f45", { metal: true, rough: 0.5 }), 0, 0, 0.03));
  // Bracket arms across the corners, each held by a thumb screw
  const bracket = kit.M("#232427", { rough: 0.6 });
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const arm = cbox(0.86, 0.11, 0.03, 0.008, bracket, 0, 0, 0.095);
    arm.rotation.z = a;
    g.add(arm);
  }
  const screws: THREE.BufferGeometry[] = [];
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const s = turned([[0, 0.11], [0.036, 0.11], [0.036, 0.15], [0.03, 0.157], [0, 0.157]], 14);
    s.translate(sx * 0.272, sy * 0.272, 0);
    screws.push(s);
  }
  g.add(new THREE.Mesh(joined(screws), kit.M("#8f9298", { metal: true, rough: 0.55 })));
  // The cap, one moulding: a flared foot, the straight side, and a rounded edge that rolls over onto the face's rim
  const r = 0.3, e = 0.05, z1 = 0.46;
  const roll: [number, number][] = [0, 0.2, 0.4, 0.6, 0.8, 1].map((k) => { const a = (k * Math.PI) / 2; return [r - e + e * Math.cos(a), z1 - e + e * Math.sin(a)]; });
  g.add(turn([[0, 0.05], [0.312, 0.05], [0.312, 0.13], [r, 0.16], ...roll, [0.242, z1], [0.238, z1 - 0.006], [0, z1 - 0.006]], 56, body));
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.232, 48), kit.M("#ffffff", { map: capFace(), rough: 0.35 }));
  face.position.z = z1 - 0.004;
  g.add(face);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.236, 0.007, 6, 64), kit.M(BAND, { rough: 0.8 }));
  ring.position.z = z1 - 0.004;
  g.add(ring);
  // Fittings on their block, pointing up toward the radiator
  g.add(cbox(0.36, 0.12, 0.16, 0.02, body, 0, 0.29, 0.3));
  const hoses: THREE.Vector3[] = [];
  const fit = new THREE.Mesh(joined([-0.11, 0.11].map((dx) => fittingGeo(dx, 0.34, 0.38, 0.3, 0.048))), kit.M("#141518", { rough: 0.35 }));
  fit.castShadow = true;
  g.add(fit);
  for (const dx of [-0.11, 0.11]) hoses.push(new THREE.Vector3(dx, 0.38, 0.3));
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
 * A radiator's fin field, one tile 8 mm square (one tube's pitch), repeated: a flat tube along the top of the tile,
 * rounded at its edges and lighter than the rest, and below it the folded fin, six folds across (about 1.3 mm apart, as a
 * real radiator's fins are). Each fold's top edge is a thin bright line, its face falls away into the dark gap beside it,
 * as fins seen from above do. The tile is painted at 32 pixels a millimetre and its smaller copies (mipmaps) average the
 * folds out, so up close the fins show one by one, further off they settle into a dark even tone between the tubes, and
 * nothing beats into moire; only the tubes stay as bands.
 */
const RAD_TILE = 256, RAD_TUBE = 56, RAD_FOLDS = 6, RAD_PITCH = 0.08;
function radFold(x: number, y: number) {
  if (y < RAD_TUBE) { const t = ((y + 0.5) / RAD_TUBE) * 2 - 1; return { tube: Math.sqrt(Math.max(0, 1 - t ** 8)) * (1 - 0.25 * t * t), crest: 0, face: 0 }; }
  const p = (((x + 0.5) * RAD_FOLDS) / RAD_TILE) % 1, d = (p - 0.5) / 0.06;
  // Shadow under each tube's edge, where the fin meets it
  const shade = Math.min(1, (y - RAD_TUBE) / 9, (RAD_TILE - y) / 7);
  return { tube: 0, crest: Math.exp(-d * d) * shade, face: (p < 0.5 ? (p / 0.5) ** 2 : 0) * shade };
}
const radColor = () => pixelTex("rad-fins-color", RAD_TILE, RAD_TILE, (x, y) => {
  const f = radFold(x, y);
  if (f.tube) return 26 + 52 * f.tube;
  return 8 + 34 * f.face + 118 * f.crest;
});
const radNormal = () => normalTex("rad-fins", RAD_TILE, RAD_TILE, (x, y) => { const f = radFold(x, y); return f.tube ? 0.5 + 0.5 * f.tube : 0.25 * f.face + 0.35 * f.crest; }, 5);
const repeated = (t: THREE.Texture, repeat: [number, number]) => {
  const r = t.clone();
  r.wrapS = r.wrapT = THREE.RepeatWrapping;
  r.repeat.set(...repeat);
  r.anisotropy = 16;
  r.needsUpdate = true;
  return r;
};

/**
 * A radiator with its fans, in the board frame, lying flat under the top panel: X along its length,
 * Y its thickness (fans underneath blowing up), Z across. Centered on its own middle.
 */
export function makeRadiator(kit: Kit, c: CoolerShape, fallbackFan?: FanLook) {
  const g = new THREE.Group();
  const { n, fan, len, wid, th } = radiatorSize(c);
  const arctic = c.look === "lf3";
  // The core and its rails stop short of the end tanks' tops, so each tank stands proud of them as a block of its own.
  const top = th - 0.028;
  // The core: tubes and folded fins, painted rather than built, between the side rails
  const coreLen = len - 0.4;
  const rep: [number, number] = [Math.round(coreLen / RAD_PITCH), Math.round(wid / RAD_PITCH)];
  const core = withNormals(kit.M("#ffffff", { map: repeated(radColor(), rep), rough: 0.55 }), repeated(radNormal(), rep), 0.3);
  // Its ends run on into the tanks, past where the rails stop.
  g.add(span(-coreLen / 2 - 0.01, coreLen / 2 + 0.01, 0.004, top - 0.004, -wid / 2, wid / 2, core, 0));
  // Side rails, in painted steel a shade lighter than the tanks and satin, so their edges catch the light: a wall down
  // each long side pressed with a channel along its middle, and a flange over the core, top and bottom, drilled for the
  // fan screws.
  const base = new THREE.Color(c.color);
  const rail = kit.M(base.clone().lerp(new THREE.Color("#9da1a8"), 0.11), { rough: 0.55 });
  const channel = kit.M(base.clone().multiplyScalar(0.7), { rough: 0.55 });
  const fl = 0.115, ft = 0.012, ch0 = top * 0.34, ch1 = top * 0.66;
  for (const s of [-1, 1]) {
    const zo = s * (wid / 2 + ft / 2);
    g.add(cbox(coreLen, ch0, ft, 0.0045, rail, 0, ch0 / 2, zo));
    g.add(cbox(coreLen, top - ch1, ft, 0.0045, rail, 0, (top + ch1) / 2, zo));
    g.add(span(-coreLen / 2, coreLen / 2, ch0 - 0.004, ch1 + 0.004, s * wid / 2, s * (wid / 2 + ft * 0.4), channel, 0));
    for (const y of [ft / 2, top - ft / 2]) g.add(cbox(coreLen, ft, fl, 0.003, rail, 0, y, s * (wid / 2 + ft - fl / 2)));
  }
  if (arctic) {
    // The model's name pressed into the channel on the side that faces out of the case
    const label = decal(kit, "LIQUID FREEZER III", (ch1 - ch0) * 0.42, { color: "#a4a8ae", weight: 700, spacing: 0.22 });
    label.position.set(coreLen * 0.18, (ch0 + ch1) / 2, wid / 2 + ft * 0.4 + 0.001);
    g.add(label);
  }
  const hs = fan > 1.3 ? 1.25 : 1.05;
  const holeAt: THREE.Vector3[] = [], holeRot: THREE.Euler[] = [];
  for (let i = 0; i < n; i++) {
    const cx = (i - (n - 1) / 2) * (fan + 0.01);
    for (const dx of [-hs / 2, hs / 2]) for (const s of [-1, 1]) {
      holeAt.push(new THREE.Vector3(cx + dx, top + 0.0008, s * hs / 2)); holeRot.push(new THREE.Euler(-Math.PI / 2, 0, 0));
      holeAt.push(new THREE.Vector3(cx + dx, -0.0008, s * hs / 2)); holeRot.push(new THREE.Euler(Math.PI / 2, 0, 0));
    }
  }
  // Each hole is a dark disc in a countersunk rim that catches a little light, so it reads on the dark rail; all of them
  // one shape per look (not instanced: a cooler's instanced shapes are its fin stacks).
  const placed = (make: () => THREE.BufferGeometry) => joined(holeAt.map((p, i) => {
    const d = make();
    d.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(holeRot[i]), new THREE.Vector3(1, 1, 1)));
    return d;
  }));
  g.add(new THREE.Mesh(placed(() => new THREE.CircleGeometry(0.016, 10)), kit.M("#030304", { rough: 0.9 })));
  g.add(new THREE.Mesh(placed(() => new THREE.RingGeometry(0.016, 0.024, 10, 1)), kit.M("#6a6d73", { rough: 0.35 })));
  // End tanks: moulded blocks, wider and taller than the core, with broad chamfers all round that catch the light, and a
  // dark seam where each one's cap meets it
  const tw = wid + 0.04, seam = kit.M("#0b0c0d", { rough: 0.8 });
  const tank = kit.M(base.clone().lerp(new THREE.Color("#9da1a8"), 0.045), { rough: 0.6 });
  for (const s of [-1, 1]) {
    const xo = s * len / 2;
    g.add(cbox(0.065, th, tw, 0.02, tank, xo - s * 0.0325, th / 2, 0));
    g.add(cbox(0.13, th, tw, 0.016, tank, xo - s * 0.135, th / 2, 0));
    g.add(span(xo - s * 0.063, xo - s * 0.072, 0.012, th - 0.012, -tw / 2 + 0.012, tw / 2 - 0.012, seam, 0));
  }
  if (arctic) {
    const name = decal(kit, "ARCTIC", 0.08, { color: "#cfd2d6", weight: 700, spacing: 0.18 });
    name.rotation.x = -Math.PI / 2;
    name.position.set(-len / 2 + 0.135, th + 0.001, 0);
    name.rotation.z = Math.PI / 2;
    g.add(name);
  }
  // G1/4 fittings on the end tank, where the hoses come in at -len/2: a hex nut, the body and a collar
  const fitGeos: THREE.BufferGeometry[] = [];
  for (const dz of [-0.19, 0.19]) {
    const hex = new THREE.CylinderGeometry(0.062, 0.062, 0.018, 6); hex.translate(0, 0.009, 0);
    const bodyG = new THREE.CylinderGeometry(0.045, 0.045, 0.014, 16); bodyG.translate(0, 0.025, 0);
    const col = new THREE.CylinderGeometry(0.056, 0.056, 0.008, 16); col.translate(0, 0.036, 0);
    const one = joined([hex, bodyG, col]);
    one.deleteAttribute("uv");
    one.rotateZ(Math.PI / 2);
    one.translate(-len / 2, th * 0.55, dz);
    fitGeos.push(one);
  }
  const fits = new THREE.Mesh(joined(fitGeos), kit.M("#18191c", { rough: 0.32 }));
  fits.castShadow = true;
  g.add(fits);
  const fanLook: FanLook = arctic
    ? { blades: 5, blade: "#151618", frame: "#151618", hub: "#151618", sticker: { text: "ARCTIC", bg: "#151618", color: "#cfd2d6" }, sweep: -0.6, fill: 0.92 }
    : fallbackFan ?? { blades: 7, blade: "#18191b", frame: "#18191b", hub: "#18191b", sweep: -0.6, fill: 0.84 };
  for (let i = 0; i < n; i++) {
    const f = makeFan(kit, fan, 0.25, { ...fanLook, w: fan, h: fan });
    f.rotation.x = Math.PI / 2;
    f.position.set((i - (n - 1) / 2) * (fan + 0.01), -0.125, 0);
    g.add(f);
  }
  return g;
}

/** Where a radiator's hoses come in, in its own frame: the fittings on its end tank. */
export function radiatorHoseEnds(c: Pick<CoolerShape, "radiator">) {
  const { len, th } = radiatorSize(c);
  return [-0.19, 0.19].map((dz) => new THREE.Vector3(-len / 2 - 0.04, th * 0.55, dz));
}

/** A braided sleeve's weave as a soft color map, one diamond of the braid per tile: low in contrast, so far off it settles
 *  into an even matte black instead of glittering. */
function braid() {
  return canvasTex("braid", 64, 64, (g, w, h) => {
    g.fillStyle = "#111214"; g.fillRect(0, 0, w, h);
    g.lineCap = "round";
    // Strands running both ways round the hose, each a soft round bundle lit along its middle
    for (const dir of [1, -1]) for (let k = -2; k <= 2; k++) {
      const o = k * 32;
      for (const [lw, c] of [[11, "#191a1d"], [5, "#25272b"]] as const) {
        g.strokeStyle = c; g.lineWidth = lw;
        g.beginPath();
        if (dir > 0) { g.moveTo(o, 0); g.lineTo(o + w, h); } else { g.moveTo(o + w, 0); g.lineTo(o, h); }
        g.stroke();
      }
    }
  }, { repeat: [1, 1] });
}

/**
 * A liquid cooler's hose along a path: a braided sleeve, soft and matte, with a ferrule crimped on at each end where it
 * meets a fitting. The path runs from the pump's fitting to the radiator's.
 */
export function sleevedHose(kit: Kit, path: THREE.Vector3[], r: number) {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(path, false, "centripetal");
  const geo = new THREE.TubeGeometry(curve, 48, r, 10, false);
  // One braid tile every 8 mm along the hose and two round it: the texture repeats in the shape, so every hose shares it.
  const L = curve.getLength(), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * L) / 0.08, uv.getY(i) * 2);
  const sleeve = new THREE.Mesh(geo, kit.M("#ffffff", { map: braid(), rough: 0.85 }));
  sleeve.castShadow = true;
  g.add(sleeve);
  const fer: THREE.BufferGeometry[] = [], z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
  for (const t of [0, 1]) {
    const p = curve.getPointAt(t), into = curve.getTangentAt(t).multiplyScalar(t ? -1 : 1);
    const f = turned([[0, 0], [r * 1.18, 0], [r * 1.3, 0.008], [r * 1.3, 0.062], [r * 1.18, 0.075], [r * 0.9, 0.075]], 16);
    f.applyQuaternion(q.setFromUnitVectors(z, into));
    f.translate(p.x, p.y, p.z);
    fer.push(f);
  }
  const ferrules = new THREE.Mesh(joined(fer), kit.M("#1d1e21", { rough: 0.35 }));
  ferrules.castShadow = true;
  g.add(ferrules);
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
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.025, 10, 96), kit.M("#ffffff", { map: rgbStrip(), emissive: "#ffffff", ei: 1.5, emap: true }));
  ring.position.z = h * 0.93;
  g.add(opensBy(ring, 0, 0, h * 0.75));
  const f = makeFan(kit, 0.98, 0.2, { blades: 7, blade: "#2a2b2e", bladeOp: 0.85, hub: "#141416", sticker: amd ? { text: "AMD", bg: "#141416", color: "#e8e8e8" } : undefined, sweep: -0.7, fill: 0.85 });
  f.position.z = h * 0.8;
  g.add(opensBy(f, 0, 0, h * 0.75));
  return g;
}

/**
 * head sits on the socket. A liquid cooler also has its radiator, with its fans, for the view to mount where the case
 * has room, and hoses: where the hoses leave the pump, in the head's frame.
 */
export interface CoolerParts { head: THREE.Group; radiator?: THREE.Group; hoses?: THREE.Vector3[] }

/** The processor cooler in the board frame, centered on the socket at the board's surface. */
/** clear: how far the memory beside the socket reaches up from the board, when the memory is drawn there. */
export function makeCooler(kit: Kit, c: CoolerShape, fallbackFan: FanLook, clear?: number): CoolerParts {
  const h = mm(c.height);
  if (c.kind === "aio") {
    const pump = c.look === "lf3" ? lf3Pump(kit) : pumpBlock(kit, c);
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
    towers: dual ? [-0.3, 0.3] : [0], tw: dual ? 0.44 : 0.5, fw: fs + 0.05, z0: 0.34, z1: h - 0.07, fin: "#c9ccd0", tip: "#d6d8dc", saw: false,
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
  const color = look === "dominator" ? "#2b2d31" : m.color;
  const spreader = kit.M(color, { rough: look === "generic" ? 0.65 : 0.5, roughMap: look === "generic" ? undefined : brushed([1, 4]) });
  // Each plate is thinner than the old flat slab by what its raised panels add, so the stick keeps its outer size.
  const generic = look === "generic", gap = 0.008, plate = generic ? 0.026 : 0.023, c = generic ? 0.004 : 0.008;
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
    // Light bar along the top: a frosted diffuser lit in rainbow, set between the plates (Dominator) or on top (Vengeance RGB)
    const lightMat = kit.M("#ffffff", { map: rgbStrip(), emissive: "#ffffff", ei: look === "dominator" ? 0.9 : 1.3, emap: true, rough: 0.4 });
    if (look === "dominator") g.add(span(-gap - 0.0005, gap + 0.0005, -L / 2 + 0.05, L / 2 - 0.05, top, H - 0.004, lightMat, 0.003));
    else g.add(span(-0.03, 0.03, -L / 2 + 0.02, L / 2 - 0.02, top, H, lightMat, 0.012));
  }
  return g;
}

/** Shape (Y, Z) pressed out along X: maps the shape's x to Y, its y to Z and the press to X. */
const YZX = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);

/** The default case and cooler fan when the model isn't known. */
export const plainFan = (frame: string, blade = frame): FanLook => ({ blades: 7, blade, frame, hub: frame, sweep: -0.45, fill: 0.84 });
