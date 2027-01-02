// 3D view of the PC, drawn in ink: flat toon shading with outlined edges.
// Models are built in code from each part's real size and layout (pc.build,
// from core build.ts); anything Rig doesn't know is a typical part of its kind.
// Units: 1 unit = 100 mm.
import * as THREE from "three";
import { endDragsOnRelease } from "./dragEnd";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { OutlineEffect } from "three/addons/effects/OutlineEffect.js";
import { formatTemp, pcBuild, placeDrives, type CaseShape, type CoolerShape, type DrivePlace, type PC, type Part, type TempUnit } from "@rig/core";
import { reducedMotion } from "./appearance";
import { heatLevel } from "./heat";
import { createSceneLabels, type LabelPoint } from "./sceneLabels";
import { createOrbit, Glide, PACE } from "./orbit3d";
import { FrameClock, Ramp, Sway, watchUse } from "./pace3d";
import { QualityGovernor, type Quality } from "./quality3d";
import { blocked, firstHit, sortWhenIdle } from "./rays3d";
import { MotionLog, type MotionStats } from "./motionLog";
import { mergeStatic, setBack } from "./merge3d";
import { fanHitArea, fanSpeed, gpuBracket, gpuPlugAt, gpuSlots, isSharedTexture, LOOK, lookShader, makeCooler, MATTE, matteRough, makeFan, makeGpu, makeRam, mm, opensBy, openUp, radiatorHoseEnds, radiatorSize, realMaterial, sleevedHose, type Kit, type MakeMat, type MatOpts } from "./parts3d";
import { makeBoard } from "./board3d";
import { makeHardDrive, makeM2Drive, makeSataDrive } from "./drives3d";
import { aimRig, bakeRoom, drawAsRig, lightRig, redrawOnRestore, setRig } from "./room3d";
import { IO_CLEARANCE, makeCase, makePsu, rearFanX } from "./case3d";
import { cableRuns, makeCables } from "./cables3d";
import { BOARD, LAPTOP, makeLaptopBody } from "./laptop3d";
import { createFinish } from "./post3d";
import { createBaker, GI, guess, showLight, soupOf, type LightShown } from "./gi/volume";
import type { FloorSpec, Grid, Lamp, Sky } from "./gi/bake";
import type { TableTones } from "./table3d";

export interface SceneTheme {
  bg: string; floor: string; caseColor: string; trim: string; glass: string; glassOpacity: number;
  board: string; heatsink: string; fins: string; copper: string; fanFrame: string; ram: string;
  gpuShroud: string; gpuBack: string; gpuFanRing: string; psu: string; laptopShell: string;
  chip: string; battery: string; ssd: string; keys: string; trackpad: string;
  screenBg: string; screenPanel: string; screenLine: string;
  heatCool: string; heatWarm: string; heatHot: string; highlight: string;
  /** Light strips, fan rings and the turntable rim. Without it they take the PC's own accent. */
  accent?: string;
  hemi: number; key: number; rim: number; rimColor?: string; exposure?: number;
  /** The cool fill from the front on the far side. */
  fill?: number;
  /** The ink finish's own light, drawn without the studio's reflections (it keeps the levels it was tuned with). */
  inkLight?: { hemi: number; key: number; rim: number; fill?: number };
  /**
   * The PC view's own light on the app's page, over the studio levels above: a high-key product shot on a light page
   * takes more sky and exposure than the same parts on a grey studio backdrop, so a white case reads white, not grey.
   */
  pageLight?: { hemi?: number; key?: number; fill?: number; exposure?: number };
  /**
   * A light along the silhouettes of dark parts, the way a studio lights a black product, so they stand off a dark page
   * (0 to 1; in rimColor). Light parts don't take it.
   */
  edgeLight?: number;
  /**
   * How light black is drawn, as a share of white (linear): near-black parts (memory, fans, chips) are drawn this much
   * lighter, lighter parts less and white not at all, so the light has something to catch and their shading shows.
   */
  blackLevel?: number;
  /** The same in a black case, whose panels would turn grey with it (blackLevel if left out). */
  darkCaseBlack?: number;
  /** Let the page show through behind the model; only a soft shadow stays on the floor. */
  transparent?: boolean;
  /** Strength of the soft shadow under the PC (0 to 1). */
  shadow?: number;
  /** Thin outline on glass and panel edges, so the case reads clearly. */
  edge?: string; edgeOpacity?: number;
  /** Soft light halos around fans and light strips. "add" glows on dark backdrops, "normal" tints on light ones. */
  glow?: number; glowBlend?: "add" | "normal";
  /** Colored light inside the case, in the PC's accent color. */
  interior?: number;
  /** How many times the white light inside a dark case is the light inside a pale one (1 if left out). */
  darkCaseFill?: number;
  /** The light inside the case (gi/bake.ts): the room it stands in, and how bright the light strips behind the door's frame are. */
  inside?: { sky: Sky; strip: number; /** The strips' color, if not white. */ tint?: string; gain: number };
  /** The PC's own lights (the ring round the pump, the memory's top edge, the fans), all one color: how bright, and how much the fans' frosted blades carry. */
  lamps?: { color: string; glow: number; blades: number };
  /** How strong the fine shade where things meet is, and the bloom round what's brighter than white. */
  finishing?: { shade: number; bloom: number; /** How much deeper the darkest parts are drawn. */ toe?: number };
  /** How much of the room's tall lights the side glass mirrors. */
  gleam?: number;
  /** How much of the studio's light falls on the case from outside, as a color; all of it if left out. */
  outside?: string;
  /** How much of it the case's top, its sides and its front get, and how bright the line along its rounded edges is. */
  faces?: [top: number, side: number, front: number, edge: number];
  /** How far that light falls off from front to back, how much the case's outline darkens (a white case on a white page), and how bright the edges of the parts inside are, and how dark the shadow under the graphics card is. */
  lines?: [sweep: number, outline: number, parts: number, shadow: number];
  /** How much the light outside the PC falls off from its top to its feet, 0 to 1. */
  fall?: number;
  /** On a dark page a shadow can't show, so the PC stands in a faint pool of light instead: how bright it is. */
  pool?: number;
  /** How dark the two shaded steps of the ink look are, 0 to 255 (white is unshaded). Near 255 the PC is a line drawing: flat fills, form carried by its outlines. */
  shade?: [number, number];
  /** The tabletop the PC stands on, in two flat tones. */
  table?: TableTones;
  /** Turntable the PC stands on. */
  pedestal?: string; pedestalRim?: number;
  /** "real": metal, plastic, glass and wood that catch the light like the real parts. "ink" (default): flat toon shading with outlines. */
  finish?: "ink" | "real";
}

export interface PCScene {
  setPC(pc: PC, theme: SceneTheme): void;
  /** New readings for the same PC: updates fan speeds and heat colors without rebuilding. */
  update(pc: PC): void;
  setTheme(theme: SceneTheme): void;
  setExploded(v: boolean): void;
  setHeat(v: boolean): void;
  select(id: string | null): void;
  /** Lights a part up without selecting it, as when the pointer is over its row in a list. */
  hover(id: string | null): void;
  resetView(): void;
  /** Wheel zoom on or off, so a page can scroll past a small preview. */
  setZoomable(v: boolean): void;
  /** Slow side-to-side sway, for previews. */
  setSpin(v: boolean): void;
  /** The unit the part labels show temperatures in. */
  setTempUnit(unit: TempUnit): void;
  /** Lights a part up and keeps it lit, without showing it alone: a page's own pick, such as a pin or a ruler on Home. */
  mark(id: string | null): void;
  /**
   * Where each part's anchor is on the stage, every time the view is drawn, so a page can pin its own marks to the parts.
   * Returns a function that stops it.
   */
  watch(f: (points: LabelPoint[]) => void): () => void;
  /** Looks from there at once, for scripted pictures: turned and tilted from how the view opens, in degrees, and how many times nearer. */
  lookFrom(turn: number, tilt: number, nearer: number): void;
  /** Whether the light inside the case has been worked out (gi/), for scripted pictures. */
  lit(): boolean;
  /** Triangles and draw calls in the last frame. */
  stats(): { triangles: number; calls: number };
  /** How evenly the view has moved and what that cost, since it was last asked; the first ask starts the record. */
  motionStats?(): MotionStats;
  /** Keeps one quality whatever the frames take, as for a picture of it; null goes back to what the PC can keep up with. */
  holdQuality?(level: Quality | null): void;
  dispose(): void;
}

type Vec3 = [number, number, number];
/** loose: joins two parts that move apart, so it fades out as they start to. */
interface Entry { obj: THREE.Object3D; partId: string; fadeWhenExploded?: boolean; loose?: boolean }
interface Label { anchor: THREE.Object3D; hidden: boolean }
/** Shapes with no depth, which need no outline. */
const FLAT = new Set(["PlaneGeometry", "CircleGeometry", "RingGeometry", "ShapeGeometry"]);
/** The camera's vertical field of view on a landscape stage, in degrees: a long lens, as a product is photographed with. A wider one pulls the near corner at you. */
const BASE_FOV = 20;
/** How much further back that stands than the 32 degrees the views' camera spots were set for. */
const BACK = Math.tan(THREE.MathUtils.degToRad(16)) / Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2));
/**
 * Where a desktop's key comes from (room3d.ts aimRig): the glass side, from a little above and in front. It lights the
 * outside alone (case3d keeps it out of the inside). It came from high up before, through a steel top that let it by, and
 * the gaps between a radiator's fans drew bright stripes across the board.
 */
const TOWER_KEY_FROM = [10, 5, 3.4] as const;
/** A laptop lies open to the light above it. */
const LAPTOP_KEY_FROM = [6, 10, 7] as const;

/** How far the camera sits from a part shown alone so it fills the same share of the stage whatever its size: its bounds fit the narrower side of the view with a margin. */
export function soloDistance(radius: number, fov: number, aspect: number, margin = 1.3) {
  const v = THREE.MathUtils.degToRad(fov) / 2;
  const h = Math.atan(Math.tan(v) * aspect);
  return (Math.max(radius, 0.01) / Math.sin(Math.min(v, h))) * margin;
}

/** Widens the view on a stage taller than it is wide, so the sides of the PC aren't cut off. */
export function fovFor(aspect: number) {
  if (aspect >= 1) return BASE_FOV;
  const half = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2));
  return THREE.MathUtils.radToDeg(2 * Math.atan(half / aspect));
}

interface Framing { target: THREE.Vector3; cam: THREE.Vector3; camExploded: THREE.Vector3 }

/** Where the first long slot is on a board that doesn't say, in mm, and how far over its middle a card's backplate lies. */
const PCIE1 = { u: 42, v: 156, w: 89, h: 7 }, CARD_UP = 0.05;
/**
 * The card's edge rests on top of its slot, which stands 11 mm off the board, so it clears the heatsinks under it. Its
 * bracket stands just inside the back, clear of the steel, and shows through its openings.
 */
const CARD_Z = 0.1, CARD_IN = 0.042;

/** How much more light a part shown alone is given, on top of the theme's. */
const ALONE = 0.6;
/** How far the lowest drive's underside in the bay under the shroud stands over the case's floor. */
const BAY_GAP = 0.022;

export { IO_CLEARANCE, rearFanX };

/** How far a case's rear fan can slide down its mount's slots, as real ones do to clear a radiator over them. */
export const REAR_FAN_SLIDE = 0.12;

/**
 * Where the rear exhaust fan's centre sits in height, from where it would sit and its frame's half height. A radiator
 * under the top panel that comes up to it (its box, fans included, with `near` to spare) takes the room: the fan slides
 * down to sit under the radiator's fans when its slots reach that far, and otherwise the case has no room for it.
 */
export function rearFanY(y: number, half: number, fan: THREE.Box3, radiator?: THREE.Box3, near = 0.15): number | undefined {
  if (!radiator || !fan.clone().expandByScalar(near).intersectsBox(radiator)) return y;
  const under = radiator.min.y - 0.05 - half;
  if (under >= y) return y;
  return y - under <= REAR_FAN_SLIDE ? under : undefined;
}

/**
 * Heights of the fans on a dual-chamber case's side mount, bottom to top. They start just over the bottom fans and
 * stack upward, lowered as a whole when that would take the top one through the top panel.
 */
export function sideFanHeights(n: number, fan: number, caseH: number) {
  const pitch = fan + 0.06, half = (fan + 0.05) / 2;
  const first = Math.min(0.95 + fan / 2, caseH - 0.12 - half - (n - 1) * pitch);
  return Array.from({ length: n }, (_, i) => first + i * pitch);
}

/**
 * Where a liquid cooler's radiator goes, in the board frame (X from the board's rear edge toward the front panel, Y up
 * from the board's top edge, Z out toward the glass), and how it's turned. A dual-chamber case takes it under its top
 * panel, over the board. A standard case takes it behind the front panel when it fits above the power supply's
 * shroud, else under the top panel toward the glass, clear of the memory and the rear fan.
 */
export function radiatorMount(c: Pick<CaseShape, "w" | "h" | "d" | "layout">, cooler: Pick<CoolerShape, "radiator">, cs: { surf: number; yTop: number; shroud: number }, boardW: number): { where: "top" | "front"; at: [number, number, number]; turn: number } {
  const W = mm(c.w), H = mm(c.h), D = mm(c.d);
  const { len, wid, th } = radiatorSize(cooler);
  // The glass, from the board's face; the radiator's fans hang under it, 0.25 deep.
  const glassZ = cs.surf + W / 2 - 0.05;
  const topY = H - 0.06 - th - cs.yTop;
  // It stands clear of the back by the room a rear fan and its cables take.
  if (c.layout === "dual-chamber") return { where: "top", at: [Math.min(D - 0.27 - len / 2, Math.max(len / 2 + 0.12, boardW / 2 + 0.6)), topY, glassZ * 0.48], turn: 0 };
  // Front: standing on end with its fans facing in and its hoses at the top.
  const frontTop = H - 0.3;
  const frontRoom = frontTop - (cs.shroud + 0.05);
  const topRoom = D - 0.63;
  if (len <= frontRoom || len > topRoom) {
    // One too long for either place stands on the case floor rather than through it (a picked case too small for it).
    const mid = Math.max(frontTop - len / 2, 0.06 + len / 2);
    return { where: "front", at: [D - 0.5, mid - cs.yTop, cs.surf + 0.04], turn: -Math.PI / 2 };
  }
  // Top: from past the rear fan to short of the front fans, as close to the glass as it goes.
  return { where: "top", at: [Math.min(D - 0.43 - len / 2, Math.max(0.2 + len / 2, (D - 0.23) / 2)), topY, glassZ - wid / 2 - 0.04], turn: 0 };
}

/** The drives inside the PC to draw, from its storage map; before Rig has read them, the one drive a PC always has. */
export function insideDrives(pc: Pick<PC, "drives">): { model: string; media: DrivePlace["media"]; system?: boolean; external?: boolean }[] {
  if (!pc.drives) return [{ model: "", media: "nvme", system: true }];
  return pc.drives.filter((d) => d.model !== "Other drives" && !d.external);
}


export function createScene(
  container: HTMLElement,
  { onSelect, onHover }: { onSelect?: (id: string | null) => void; onHover?: (id: string | null) => void } = {},
): PCScene {
  const renderer = new THREE.WebGLRenderer({
    antialias: true, alpha: true,
    // A PC with graphics built into its processor beside a real card: ask for the card. Windows may choose otherwise.
    powerPreference: "high-performance",
  });
  // Asking the driver for each shader's error log makes the page wait for the shader to finish compiling; only worth it while developing.
  renderer.debug.checkShaderErrors = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  drawAsRig(renderer);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Shadows change only when parts move, so they're drawn again only then, not on every frame of a spinning fan.
  renderer.shadowMap.autoUpdate = false;
  // stats() counts a whole frame, not only the outline pass drawn last.
  renderer.info.autoReset = false;
  container.appendChild(renderer.domElement);
  const finish = createFinish(renderer);
  const outlined = new OutlineEffect(renderer, { defaultThickness: 0.004, defaultKeepAlive: false });

  // Part labels: callouts beside the PC, each joined to its part by a line (sceneLabels.ts), laid out in px each frame.
  const layer = document.createElement("div");
  layer.className = "scene-labels";
  container.appendChild(layer);
  // Pointing at a label lights its part, as pointing at the part does. The parts list beside the view is the keyboard's
  // way to each part, so the labels aren't Tab stops a second time.
  const labels = createSceneLabels(layer, { onPick: (id) => select(id), onHover: (id) => hoverFromScene(id), keyboard: false });

  const scene = new THREE.Scene();
  scene.environment = bakeRoom(renderer);

  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 200);
  // The same buttons as every other 3D view in Rig: drag turns, right-drag (or Shift-drag) moves, scroll zooms.
  const controls = createOrbit(camera, renderer.domElement, {
    minDistance: 4 * BACK, maxDistance: 22 * BACK, maxPolarAngle: Math.PI * 0.49,
    onInput: () => invalidate(),
    // Held, the sway stops; a click lets it go on, and a view that's been turned by hand stays where it was put.
    onRelease: (used) => { if (used) { spin = false; swayFresh = true; } },
  });
  // A drag ends when the button comes up, even outside the window where WebView2 can lose the release.
  const stopDragWatch = endDragsOnRelease(renderer.domElement);

  // The studio's lights (room3d.ts): sky and ground, a soft key that casts the shadows, a rim and a cool fill.
  const rig = lightRig(scene);
  // The light inside this PC's case (gi/) belongs to this view alone, so its materials read it only while it draws:
  // another view (a close-up of the card or the board) drawn with the same kind of material is lit by its own studio.
  const inside = { volume: null as LightShown | null, box: new THREE.Box3(), lamps: [] as Lamp[], shelf: 0, gain: 1, card: new THREE.Box3() };
  const v3 = new THREE.Vector3();
  scene.onBeforeRender = (_r, _s, cam) => {
    facePanels(cam.position);
    const v = inside.volume;
    if (!v || inside.box.isEmpty()) return;
    GI.giLight.value = v.light; GI.giLean.value = v.lean; GI.giGain.value = inside.gain;
    GI.giCard.value[0].copy(inside.card.min); GI.giCard.value[1].copy(inside.card.max);
    GI.giMin.value.fromArray(v.grid.min); GI.giMax.value.fromArray(v.grid.max); GI.giSize.value.fromArray(v.grid.n);
    const row = (v.grid.max[1] - v.grid.min[1]) / (v.grid.n[1] - 1);
    if (inside.shelf) GI.giShelf.value.set(inside.shelf, v.grid.min[1] + Math.ceil((inside.shelf - v.grid.min[1]) / row + 0.6) * row); else GI.giShelf.value.setScalar(-1e3);
    // Taken apart, the parts float: hard shadows of one on another would say they touch.
    rig.key.shadow.bias = state.explodeT > 0 ? -1 : -0.0004;
    fallOver();
    GI.giBoxMin.value.copy(inside.box.min); GI.giBoxMax.value.copy(inside.box.max);
    inside.lamps.forEach((l, i) => {
      const [a, b] = Math.hypot(...l.u) > Math.hypot(...l.v) ? [l.u, l.v] : [l.v, l.u], area = 4 * Math.hypot(...a) * Math.hypot(...b);
      GI.giStripA.value[i].fromArray(l.at).addScaledVector(v3.fromArray(a), -1); GI.giStripB.value[i].fromArray(l.at).addScaledVector(v3.fromArray(a), 1);
      GI.giStripGlow.value[i].fromArray(l.glow).multiplyScalar(area);
    });
    // Parts that leave the case, or stand alone, go back into the open studio's light on the way.
    GI.giAmount.value = (1 - easeInOut(state.explodeT)) * (fade.kept && fade.kept !== "case" ? 1 - fade.t : 1);
  };
  const over = new THREE.Box3(), one = new THREE.Box3(), toLight = new THREE.Vector3(-0.35, 0.75, -0.55).normalize();
  const WHITE = new THREE.Color(1, 1, 1), EVEN = new THREE.Vector4(1, 1, 1, 0);
  let overOf = "";
  /** Sets how the studio's light falls off: down the PC, and across a part shown alone, from its corner nearest the light. */
  function fallOver() {
    const alone = fade.kept && fade.kept !== "case" ? fade.t : 0, by = theme().fall ?? 0;
    // Taken apart, the case's white insides stand in the open too: a little less light keeps them from going blank.
    GI.giOut.value.set(theme().outside ?? "#ffffff").multiplyScalar(1 - 0.22 * easeInOut(state.explodeT)).lerp(WHITE, alone);
    GI.giDeep.value = theme().pool ? 0.42 : 0;
    GI.giFallBy.value = by + (0.72 - by) * alone;
    GI.giFaces.value.set(...(theme().faces ?? [1, 1, 1, 0])).lerp(EVEN, alone);
    GI.giLines.value.set(...(theme().lines ?? [0, 0, 0, 0])).multiplyScalar(1 - alone);
    under.visible = alone > 0.5 && !theme().pool && fade.kept !== "motherboard";
    if (alone < 0.5) { GI.giFall.value.set(0, 1 / Math.max(1, inside.box.max.y), 0, 0); overOf = ""; return; }
    const key = `${root.uuid} ${fade.kept}`;
    if (overOf !== key) {
      overOf = key; over.makeEmpty();
      for (const e of state.entries) if (e.partId === fade.kept) over.union(one.setFromObject(e.obj));
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 8; i++) { const d = v3.set(i & 1 ? over.max.x : over.min.x, i & 2 ? over.max.y : over.min.y, i & 4 ? over.max.z : over.min.z).dot(toLight); lo = Math.min(lo, d); hi = Math.max(hi, d); }
    const k = 1 / Math.max(0.1, hi - lo);
    if (under.visible) {
      const size = over.getSize(v3), low = Math.min(0.5, 0.12 + size.y * 0.1);
      under.scale.set(size.x + 2, size.z + 2, 1);
      over.getCenter(under.position).y = over.min.y - low;
      (under.material as THREE.MeshBasicMaterial).opacity = 0.32 * (alone - 0.5) * 2;
    }
    GI.giFall.value.set(toLight.x * k, toLight.y * k, toLight.z * k, -lo * k);
  }
  scene.onAfterRender = () => { GI.giAmount.value = 0; GI.giFallBy.value = 0; GI.giOut.value.copy(WHITE); GI.giFaces.value.copy(EVEN); GI.giLines.value.set(0, 0, 0, 0); };
  let baked = false, lighting = false, exposure = 1;
  const baker = createBaker((b, done) => { inside.volume?.to(b); baked = done; lighting = true; invalidate(); });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const shadowFloor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.ShadowMaterial({ opacity: 0.45 }));
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = 0.001;
  shadowFloor.receiveShadow = true;
  shadowFloor.visible = false;
  scene.add(shadowFloor);
  // Soft contact shadow under the PC, like a product photo
  const blobTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    if (g) {
      // alphaMap reads the green channel, so paint an opaque gray ramp
      g.fillStyle = "#000"; g.fillRect(0, 0, 256, 256);
      const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      // As dark and as wide as the baked one that takes its place in a moment (gi/), so the floor doesn't change under the PC.
      grad.addColorStop(0, "#999");
      grad.addColorStop(0.2, "#777");
      grad.addColorStop(0.42, "#1c1c1c");
      grad.addColorStop(0.7, "#000");
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
    }
    return new THREE.CanvasTexture(c);
  })();
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: blobTex, transparent: true, depthWrite: false, opacity: 0.3, toneMapped: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.003;
  // Under everything see-through, the case's far panels (facePanels) too.
  blob.renderOrder = -20;
  scene.add(blob);
  // The same under a part shown alone, a little way below it.
  const under = new THREE.Mesh(blob.geometry, blob.material.clone());
  under.rotation.x = -Math.PI / 2; under.renderOrder = -20; under.visible = false;
  under.material.color.set(0x000000);
  scene.add(under);
  // The view has no edge of its own on the page, so a shadow that reached one would end in a straight line there.
  const fadeAtEdges = (m: THREE.Material) => {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = `varying vec3 vOnView;\n${sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n\tvOnView = gl_Position.xyw;")}`;
      sh.fragmentShader = `varying vec3 vOnView;\n${sh.fragmentShader.replace("#include <opaque_fragment>", "#include <opaque_fragment>\n\tvec2 onView = abs( vOnView.xy / vOnView.z );\n\tgl_FragColor.a *= smoothstep( 1.0, 0.86, max( onView.x, onView.y ) );")}`;
    };
  };
  fadeAtEdges(blob.material);

  // Round soft dot used for halos
  const dotTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(0.25, "rgba(255,255,255,.65)");
      grad.addColorStop(0.6, "rgba(255,255,255,.18)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(c);
  })();

  // Turntable: a matte disc with a thin lit edge, like a product stand
  const PED_TOP = -0.05;
  const pedestal = new THREE.Group();
  const pedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: matteRough(0.3), metalness: 0, envMapIntensity: MATTE.env });
  const pedDisc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.02, 0.16, 96), pedMat);
  pedDisc.position.y = PED_TOP - 0.08;
  pedDisc.receiveShadow = true;
  pedestal.add(pedDisc);
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true });
  const pedRim = new THREE.Mesh(new THREE.TorusGeometry(1.012, 0.012, 8, 160), rimMat);
  pedRim.rotation.x = Math.PI / 2;
  pedRim.position.y = PED_TOP - 0.004;
  pedestal.add(pedRim);
  scene.add(pedestal);

  let root = new THREE.Group();
  scene.add(root);

  /** The case's panels round what's inside it: which ways each faces out, and how far out it stands with the PC shut. */
  let panels: { obj: THREE.Object3D; faces: { out: THREE.Vector3; at: number }[]; side: number }[] = [];
  /**
   * Has see-through things painted from the back to the front. three.js goes by how far each one's middle is, and a wide
   * panel's middle can be further off than a fan's just inside it: the fan's blur was then painted over the case's mesh.
   * A panel the camera is outside of is painted after everything in the case, its own layers from the inside out; one
   * seen from the inside, through the glass, is painted first and its layers the other way round.
   */
  function facePanels(eye: THREE.Vector3) {
    for (const p of panels) {
      const side = p.faces.some((f) => eye.dot(f.out) > f.at + p.obj.position.dot(f.out)) ? 1 : -1;
      if (side === p.side) continue;
      p.side = side;
      p.obj.traverse((o) => {
        o.userData.layer ??= o.renderOrder;
        o.renderOrder = side * (10 + o.userData.layer);
      });
    }
  }

  const state = {
    pc: null as PC | null,
    theme: null as SceneTheme | null,
    exploded: false, heat: false,
    selected: null as string | null, hovered: null as string | null, marked: null as string | null,
    /** The part shown alone: the picked one. Everything else is put away until it's let go. */
    solo: null as string | null,
    explodeT: 0,
    entries: [] as Entry[],
    rotors: [] as { rotor: THREE.Object3D; partId: string }[],
    pickables: [] as THREE.Mesh[],
    labels: {} as Record<string, Label>,
    pulses: [] as THREE.Sprite[],
    tempUnit: "c" as TempUnit,
    /** Each drive's own pieces, by its place in pc.drives. */
    drives: new Map<number, THREE.Object3D[]>(),
  };
  /** Keeps a drive's pieces apart from the other drives', under its place in pc.drives. */
  function drawnDrive(pc: PC, d: object | undefined, o: THREE.Object3D) {
    const i = d ? ((pc.drives ?? []) as object[]).indexOf(d) : -1;
    if (i >= 0) state.drives.set(i, [...(state.drives.get(i) ?? []), o]);
  }
  /** The gap between drives gathered into a column (gatherDrives). */
  const DRIVE_GAP = 0.2;
  /**
   * Drives sit far apart in a PC, some in the board's slots and some in a bay at the bottom, so shown alone they were a few
   * specks in an empty view. As the storage opens up they come together in a column, the highest at the top, and go back
   * to their places as the rest of the PC returns.
   */
  function gatherDrives() {
    const pieces = [...state.drives.values()].flat();
    if (pieces.length < 2) return;
    root.updateMatrixWorld(true);
    const at = pieces.map((o) => ({ o, b: new THREE.Box3().setFromObject(o) })).sort((a, b) => b.b.max.y - a.b.max.y);
    const mid = at.reduce((v, x) => v.add(x.b.getCenter(new THREE.Vector3())), new THREE.Vector3()).divideScalar(at.length);
    let y = mid.y + at.reduce((n, x) => n + x.b.max.y - x.b.min.y + DRIVE_GAP, -DRIVE_GAP) / 2;
    for (const { o, b } of at) {
      const h = b.max.y - b.min.y, by = new THREE.Vector3(mid.x, y - h / 2, mid.z).sub(b.getCenter(new THREE.Vector3()));
      y -= h + DRIVE_GAP;
      by.applyQuaternion(o.parent!.getWorldQuaternion(new THREE.Quaternion()).invert());
      opensBy(o, by.x, by.y, by.z);
    }
  }
  // Picking a part flies the camera in to it while the rest of the PC fades away; letting go fades the rest back in.
  // kept is the part that stays throughout, fadeT how far the others have gone (0 all there, 1 put away).
  const fade = { kept: null as string | null, t: 0 };
  /** How much of an entry shows: all of the part that stays, less of the others as they fade. */
  const shownOf = (partId: string) => (!fade.kept || partId === fade.kept ? 1 : 1 - fade.t);
  /** What's left of an entry that joins two parts, gone by the time they're a quarter of the way out. */
  const LOOSE_GONE = 0.12;
  const joinedOf = (e: Entry) => (e.loose ? Math.max(0, 1 - easeInOut(state.explodeT) / LOOSE_GONE) : 1);
  /** The part shown alone opens up once the rest of the PC has faded, so you can see inside it, and shuts again before
   *  the rest comes back. openT is how far (0 shut, 1 open). */
  let openT = 0, openId: string | null = null;
  function applyOpen() {
    const k = easeInOut(openT);
    for (const e of state.entries) openUp(e.obj, e.partId === openId ? k : 0);
  }
  const parts = (): Record<string, Part> => state.pc?.parts ?? {};
  const theme = (): SceneTheme => state.theme!;

  // ---------- helpers ----------
  const toonRamp = (() => {
    const t = new THREE.DataTexture(new Uint8Array([96, 178, 255]), 3, 1, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  })();
  // Both finishes draw with the shared black level and edge light (LOOK, set from the theme in rebuild).
  function M(color: THREE.ColorRepresentation, o: MatOpts = {}): THREE.Material {
    const op = o.op ?? 1;
    let m: THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
    if (theme().finish === "real") {
      // Near-black parts keep their lift off black and the light along their edges (realMaterial draws with LOOK), or
      // memory and fans vanish on a dark page.
      m = realMaterial(color, o);
      // Only the PC's own parts take the light inside the case.
      m.defines = { ...m.defines, RIG_CASE_LIGHT: "" };
      m.userData.outlineParameters = { visible: false };
    } else {
      m = new THREE.MeshToonMaterial({ color, gradientMap: toonRamp, transparent: op < 1 || !!o.cutout, opacity: op, depthWrite: op >= 0.5 && !o.cutout, side: o.side ?? THREE.FrontSide });
      lookShader(m);
      if (o.map) m.map = o.map;
      if (o.alphaMap) { m.alphaMap = o.alphaMap; m.alphaTest = 0.5; m.transparent = false; m.depthWrite = true; }
      if (o.cutout) { m.alphaTest = 0.04; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.userData.cutout = true; }
      // A see-through panel would show its own outline hull through it as a grey sheet, so glass gets none
      m.userData.outlineParameters = { thickness: 0.0042, color: new THREE.Color(theme().trim).toArray(), visible: op >= 0.5 && !o.cutout };
      if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei ?? 1; if (o.emap && o.map) m.emissiveMap = o.map; }
    }
    m.userData.glow = !!o.emissive;
    m.userData.baseEmissive = m.emissive.clone();
    m.userData.baseEI = m.emissiveIntensity;
    m.userData.baseOpacity = m.opacity;
    return m;
  }
  // Soft halo that faces the camera
  function halo(color: string, sx: number, sy: number, opacity: number) {
    const th = theme();
    const add = (th.glowBlend ?? "add") === "add";
    const mat = new THREE.SpriteMaterial({
      map: dotTex, color, transparent: true, depthWrite: false, toneMapped: false,
      opacity: opacity * (th.glow ?? 1), blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(sx, sy, 1);
    sp.renderOrder = 4;
    sp.userData.baseOpacity = mat.opacity;
    return sp;
  }

  // Boxes get slightly rounded edges so light catches them, like real parts.
  function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
    const r = Math.min(0.035, Math.min(w, h, d) * 0.45);
    const g = r > 0.006 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
  function roundBox(w: number, h: number, d: number, r: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
    const shape = new THREE.Shape();
    const hw = w / 2 - r, hd = d / 2 - r;
    shape.moveTo(-hw, -d / 2);
    shape.lineTo(hw, -d / 2); shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -hd);
    shape.lineTo(w / 2, hd); shape.quadraticCurveTo(w / 2, d / 2, hw, d / 2);
    shape.lineTo(-hw, d / 2); shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, hd);
    shape.lineTo(-w / 2, -hd); shape.quadraticCurveTo(-w / 2, -d / 2, -hw, -d / 2);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelThickness: Math.min(0.02, h / 4), bevelSize: Math.min(0.02, r / 2), bevelSegments: 3, curveSegments: 8 });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, h / 2, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }
  function fan(size: number, frameColor: string, accent: string, opts: { thick?: number; glow?: number; blade?: string; bladeOp?: number } = {}) {
    const g = new THREE.Group();
    const t = opts.thick ?? 0.25;
    const frameMat = M(frameColor);
    const s = size, w = 0.08;
    g.add(box(s, w, t, frameMat, 0, s / 2 - w / 2, 0));
    g.add(box(s, w, t, frameMat, 0, -s / 2 + w / 2, 0));
    g.add(box(w, s, t, frameMat, s / 2 - w / 2, 0, 0));
    g.add(box(w, s, t, frameMat, -s / 2 + w / 2, 0, 0));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(s * 0.44, 0.018, 8, 48), M(accent, { emissive: accent, ei: opts.glow ?? 0.9 }));
    ring.position.z = t / 2 - 0.01;
    g.add(ring);
    if ((opts.glow ?? 0.9) >= 0.5) {
      const h = halo(accent, s * 1.25, s * 1.25, 0.32);
      h.position.z = t / 2 + 0.05;
      g.add(h);
    }
    const rotor = new THREE.Group();
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.16, s * 0.16, t * 0.8, 24), M(frameColor));
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);
    const bladeMat = M(opts.blade ?? frameColor, { op: opts.bladeOp ?? 1 });
    bladeMat.side = THREE.DoubleSide;
    const r0 = s * 0.15, r1 = s * 0.43;
    const bs = new THREE.Shape();
    bs.moveTo(r0, -s * 0.05);
    bs.quadraticCurveTo((r0 + r1) / 2, -s * 0.15, r1, -s * 0.07);
    bs.quadraticCurveTo(r1 + s * 0.03, s * 0.04, r1 * 0.88, s * 0.11);
    bs.quadraticCurveTo((r0 + r1) / 2, s * 0.07, r0, s * 0.05);
    const bladeGeo = new THREE.ExtrudeGeometry(bs, { depth: 0.012, bevelEnabled: false, curveSegments: 10 });
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(bladeGeo, bladeMat);
      b.rotation.x = 0.42;
      // Shadows aren't redrawn while fans spin, so a blade casts none rather than a frozen one.
      b.userData.noShadow = true;
      const holder = new THREE.Group();
      holder.add(b);
      holder.rotation.z = (i / 7) * Math.PI * 2;
      rotor.add(holder);
    }
    g.add(rotor);
    g.userData.rotor = rotor;
    g.add(fanHitArea(s * 0.44));
    return g;
  }

  // Register an object as (part of) a clickable part with an explode offset.
  function add(obj: THREE.Object3D, partId: string, offset: Vec3 = [0, 0, 0], opts: { fade?: boolean; noPick?: boolean; loose?: boolean } = {}) {
    obj.userData.basePos = obj.position.clone();
    obj.userData.offset = new THREE.Vector3(...offset);
    state.entries.push({ obj, partId, fadeWhenExploded: opts.fade || opts.loose, loose: opts.loose });
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh && !o.userData.shade) {
        o.userData.part = partId;
        // The case's walls cast shadows as made (case3d): its steel does, its glass and mesh don't.
        const mat = o.material as THREE.Material;
        if (partId !== "case" && !o.userData.noShadow && mat.opacity >= 0.5 && !mat.userData?.cutout) o.castShadow = true;
        o.receiveShadow = true;
        // Nothing inside shows through the case's solid panels, not even as a dot (the case sets its own inner pieces back).
        if (partId !== "case") setBack(mat);
        if (!opts.noPick) state.pickables.push(o);
      }
    });
    root.add(obj);
    if (obj.userData.rotor) state.rotors.push({ rotor: obj.userData.rotor, partId });
    return obj;
  }

  /** What each label says, in the order the parts list beside the view uses, so a phone's numbers read the same in both. */
  function refreshLabels() {
    const order = Object.keys(parts());
    const ids = Object.keys(state.labels).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return labels.setItems(ids.flatMap((id) => {
      const p: Part | undefined = parts()[id];
      return p ? [{ id, title: p.type, value: p.temp ? formatTemp(p.temp, state.tempUnit, { mark: "degree" }) : undefined, warn: p.warn }] : [];
    }));
  }

  function addLabel(partId: string, anchor: THREE.Object3D, pos: Vec3) {
    if (!parts()[partId]) return;
    const at = new THREE.Object3D();
    at.position.set(...pos);
    anchor.add(at);
    state.labels[partId] = { anchor: at, hidden: false };
    refreshLabels();
  }

  // ---------- tower ----------
  // Which part a fan being built belongs to, so its speed follows that part's reading.
  let spinPart = "fans";
  function buildTower(pc: PC, th: SceneTheme): Framing {
    // Every size and design comes from the PC's build (pcBuild.ts): its card, board, memory and picks, typical where unknown.
    const b = pcBuild(pc);
    const accent = th.accent ?? pc.accent;
    const kit: Kit = { M, spin: (r) => state.rotors.push({ rotor: r, partId: spinPart }), accent };
    const W = mm(b.case.w), H = mm(b.case.h), D = mm(b.case.d);
    const dual = b.case.layout === "dual-chamber";

    // The case. Its glass is on the left (-x), so through the glass the front is on the right, as on a real PC.
    spinPart = "fans";
    const at = (id: string) => b.board.items.find((i) => i.id === id);
    const mid = (i: { u: number; v: number; w: number; h: number }) => new THREE.Vector3(mm(i.u + i.w / 2), -mm(i.v + i.h / 2), 0);
    const rearIo = b.board.items.find((i) => i.kind === "io"), plug24 = at("atx24");
    const cs = makeCase(kit, b.case, { caseColor: th.caseColor, glass: th.glass, glassOpacity: th.glassOpacity, trim: th.trim, fanFrame: th.fanFrame, filter: 0.5 }, {
      slots: b.gpu ? gpuSlots(b.gpu) : 0, bracketTo: b.gpu && mid(at("pcie1") ?? PCIE1).y + CARD_UP + gpuBracket(b.gpu).y0, io: rearIo && { v: mm(rearIo.v), h: mm(rearIo.h) },
      boardW: mm(b.board.w), atx: plug24 && -mid(plug24).y, card: b.gpu && { z: -D / 2 + CARD_IN + gpuPlugAt(b.gpu), out: CARD_Z + mm(b.gpu.height) },
    });
    add(cs.shell, "case");
    add(cs.top, "case", [0, 2.45, 0]);
    add(cs.front, "case", [0, 0, 2.2], { noPick: true });
    // Its print and rails are too thin to cast anything but stripes.
    cs.glass.traverse((o) => { o.castShadow = false; });
    add(cs.glass, "case", [-2.6, 0, 0], { noPick: true, fade: true });
    const panel = (obj: THREE.Object3D, ...faces: [Vec3, number][]) => ({ obj, faces: faces.map(([out, at]) => ({ out: new THREE.Vector3(...out), at })), side: 0 });
    panels = [
      panel(cs.shell, [[1, 0, 0], W / 2], [[0, 0, -1], D / 2]),
      panel(cs.top, [[0, 1, 0], H]),
      panel(cs.front, [[0, 0, 1], D / 2]),
      panel(cs.glass, [[-1, 0, 0], W / 2]),
    ];
    // What takes the case's own light: everything between its panels' inner faces, never along one (AO_REACH), as far back
    // as the tray's face.
    inside.box.set(new THREE.Vector3(-W / 2 + 0.027, cs.floor + 0.0075, -D / 2 + 0.02), new THREE.Vector3(cs.surf + 0.07, H - 0.063, D / 2 - 0.035));
    inside.shelf = cs.shroud;
    // Light strips tucked behind the door's frame, along its top and down its front edge. Real ones are there; the view doesn't draw them.
    const strip = th.inside?.strip ?? 0, tint = new THREE.Color(th.inside?.tint ?? "#ffffff"), white = (k: number): Vec3 => [k * tint.r, k * tint.g, k * tint.b];
    inside.lamps = [
      { at: [-W / 2 + 0.1, H - 0.12, 0], u: [0.05, 0, 0], v: [0, 0, D / 2 - 0.25], glow: white(strip) },
      { at: [-W / 2 + 0.1, H * 0.56, D / 2 - 0.1], u: [0.05, 0, 0], v: [0, H * 0.36, 0], glow: white(strip * 0.7) },
    ];
    // A dark case's walls give back little of the light that gets in, so its parts are lit more from inside, and its
    // corners hold back less, or a black case's board, card and cooler sink into its walls.
    const caseBody = (b.case.look ?? "generic") === "generic" ? th.caseColor : b.case.color;
    const darkCase = new THREE.Color(caseBody).getHSL({ h: 0, s: 0, l: 0 }).l < 0.35;
    if (darkCase) LOOK.blackLevel.value = th.darkCaseBlack ?? th.blackLevel ?? 0;

    // Everything on the motherboard is placed in the board's own frame (parts3d.ts), turned to face the glass.
    const onBoard = () => {
      const g = new THREE.Group();
      g.rotation.y = -Math.PI / 2;
      g.position.set(cs.surf, cs.yTop, cs.zBack);
      return g;
    };
    const BW = mm(b.board.w), BH = mm(b.board.h);

    const board = makeBoard(kit, { ...b.board, color: b.board.source === "generic" ? th.board : b.board.color }, { ppm: 6 });
    // Every drive inside: NVMe drives in the M.2 slots, SATA drives in the drive bay (core placeDrives). A slot's
    // heatsink covers its drive, so it stands for the drive. Without the drive list yet, one drive in the first slot.
    const placed = placeDrives(insideDrives(pc), b.board);
    const mb = onBoard();
    mb.add(board.group);
    const ssd = onBoard();
    let ssdAnchor: THREE.Object3D = ssd, ssdLabel: Vec3 = [0.9, -1.4, 0.05];
    for (const d of placed) {
      if (d.at.kind !== "m2") continue;
      const slot = d.at.slot, node = board.nodes.find((n) => n.item.id === slot.id);
      const p = mid(slot);
      // A slot the drawn board has no heatsink for: the drive's own plate, as long as an M.2 drive.
      let own: THREE.Object3D;
      if (node) own = node.group;
      else { own = makeM2Drive(kit, mm(slot.w), mm(slot.h)); own.position.set(p.x, p.y, 0); }
      if (node) board.group.remove(node.group);
      ssd.add(own);
      drawnDrive(pc, d.drive, own);
      if (d.main) ssdLabel = [p.x, p.y, 0.06];
    }
    // Off its tray toward the glass, but nearer it than the parts that come off the board.
    add(mb, "motherboard", [-0.7, 0, 0]);
    add(ssd, "ssd", [-2.4, 0.25, 1.1]);
    // SATA drives lie in the bay: under the shroud at the front, or behind the board tray in a dual-chamber case.
    const bays = placed.filter((d) => d.at.kind === "bay");
    if (bays.length) {
      const bay = new THREE.Group();
      const dims = (d: DrivePlace) => (d.at.kind === "bay" && d.at.size === "3.5" ? { w: 1.02, h: 0.26, d: 1.47 } : { w: 0.7, h: 0.07, d: 1.0 });
      // The drives stack up under the shroud, or side by side across the narrow chamber behind the tray, standing on
      // their long edge; a full bay squeezes them a little rather than poke through the case.
      const space = dual ? W / 2 - 0.06 - (cs.surf + 0.12) : cs.shroud - 0.04 - (cs.floor + BAY_GAP);
      const fit = Math.min(1, space / bays.reduce((n, d) => n + dims(d).h + 0.05, 0));
      let at = 0;
      for (const d of bays) {
        const s = dims(d), h = s.h * fit;
        const drive = d.at.kind === "bay" && d.at.size === "3.5" ? makeHardDrive(kit, s.w, h, s.d) : makeSataDrive(kit, s.w, h, s.d);
        if (dual) { drive.rotation.z = Math.PI / 2; drive.position.set(at + h / 2, cs.floor + s.w / 2 + 0.01, 0); }
        else drive.position.set(0, cs.floor + BAY_GAP + at + h / 2, 0);
        bay.add(drive);
        drawnDrive(pc, d.drive, drive);
        if (d.main) { ssdAnchor = bay; ssdLabel = dual ? [at + h / 2, cs.floor + s.w + 0.03, 0] : [0, cs.floor + BAY_GAP + at + h, 0]; }
        at += h + 0.05 * fit;
      }
      if (dual) bay.position.set(cs.surf + 0.12, 0, D / 2 - 0.95);
      else bay.position.set((-W / 2 + cs.surf) / 2, 0, D / 2 - 1.0);
      add(bay, "ssd", [-2.6, dual ? 0.4 : 1.1, 1.2]);
    }

    // Processor cooler on the socket. A liquid cooler has a pump block there instead, and hoses up to its radiator,
    // which stands behind the front panel or lies under the top panel, wherever the case has room for it.
    spinPart = "cpu";
    const sock = mid(at("socket") ?? { u: 85, v: 52, w: 40, h: 40 });
    // The memory stands 0.04 off the board in its slots (below); the cooler's fan over it slides up to clear it.
    const parts = makeCooler(kit, b.cooler, cs.fan, b.memory.slots.length ? mm(b.memory.height) + 0.04 : undefined);
    const cool = onBoard();
    parts.head.position.copy(sock);
    cool.add(parts.head);
    let coolTop = mm(b.cooler.height || 60);
    let radBox: THREE.Box3 | undefined;
    const mount = parts.radiator ? radiatorMount(b.case, b.cooler, cs, BW) : undefined;
    if (parts.radiator && mount) {
      const rad = parts.radiator;
      rad.position.set(...mount.at);
      // Under the top panel its hoses come down at the front, clear of the board, and sweep back to the pump in plain view.
      rad.rotation.set(0, mount.where === "top" ? Math.PI : 0, mount.turn);
      cool.add(rad);
      rad.updateMatrix();
      const ends = radiatorHoseEnds(b.cooler).map((e) => ({ at: e.at.clone().applyMatrix4(rad.matrix), dir: e.dir.clone().transformDirection(rad.matrix) }));
      (parts.hoses ?? []).forEach((h, i) => cool.add(sleevedHose(kit, { at: h.at.clone().add(sock), dir: h.dir }, ends[i])));
      coolTop = 0.55;
      // In the case's frame, as the case's own fans are placed: the cooler isn't in the scene yet.
      if (mount.where === "top") { cool.updateMatrixWorld(true); radBox = new THREE.Box3().setFromObject(rad); }
    }
    // Its pump hangs under its radiator, so it isn't shown from above.
    cool.userData.hangs = !!parts.radiator;
    add(cool, "cpu", [-0.9, 1.75, 0]);

    // Memory sticks in the slots that hold them, as tall as the kit really is
    const ram = onBoard();
    for (const name of b.memory.slots) {
      const slot = b.board.items.find((i) => i.kind === "dimm" && i.name === name);
      if (!slot) continue;
      const stick = makeRam(kit, b.memory);
      stick.position.copy(mid(slot)).setZ(0.04);
      ram.add(stick);
    }
    add(ram, "ram", [-1.9, 0.55, 0.9]);

    // Graphics card in the first long slot, its bracket at the back of the case
    let gpu: THREE.Group | null = null, gpuAnchor: Vec3 = [0, 0, 0];
    // Where the light under the card goes (case frame): in front of the lower board, or under the card where there is one.
    const under = new THREE.Vector3(cs.surf - 0.7, cs.yTop - BH * 0.72, cs.zBack + BW * 0.5);
    if (b.gpu) {
      spinPart = "gpu";
      const slot = mid(at("pcie1") ?? PCIE1);
      const card = makeGpu(kit, b.gpu);
      const cardZ = CARD_Z;
      card.position.set(-D / 2 + CARD_IN - cs.zBack, slot.y + CARD_UP, cardZ);
      gpu = onBoard();
      gpu.add(card);
      const L = mm(b.gpu.length), T = mm(b.gpu.thick), Hc = mm(b.gpu.height);
      gpuAnchor = [card.position.x + L * 0.62, card.position.y - T * 0.5, Hc + cardZ];
      // Under the card, past halfway out from the board, a little below it, over the middle of its length.
      under.set(cs.surf - cardZ - Hc * 0.6, cs.yTop + card.position.y - T - 0.3, cs.zBack + card.position.x + L * 0.5);
      // The glow of a hot graphics card is always there and shown only while it's hot, so heat coming and going doesn't rebuild the PC.
      const heat = halo(th.heatHot, 2.4, 1.2, 0.35);
      heat.position.set(card.position.x + L / 2, card.position.y - T, cardZ + Hc / 2);
      heat.userData.pulse = true;
      heat.visible = !!pc.parts?.gpu?.warn;
      gpu.add(heat);
      state.pulses.push(heat);
      add(gpu, "gpu", [-2.4, -0.6, 1.2]);
    }

    if (th.finish !== "real" && th.interior) {
      for (const [k, x, y, z, far] of [[1, -0.55, H * 0.7, 0.9, 6], [0.6, -0.5, 1.2, 1.4, 4]]) {
        const inner = new THREE.PointLight(accent, th.interior * k, far, 1.7);
        inner.position.set(x, y, z);
        root.add(inner);
      }
    }

    // Power supply: under the shroud, or behind the board tray in a dual-chamber case
    const psu = makePsu(kit, cs.psu.w, cs.psu.h, 1.6);
    psu.position.set(cs.psu.x, cs.psu.y, -D / 2 + (dual ? 1.0 : 0.83));
    add(psu, "psu", [-2.6, -0.1, 0.4]);

    // Case fans where this case has them
    spinPart = "fans";
    const fans = new THREE.Group();
    const cf = mm(b.case.fans.size);
    const row = (n: number, place: (i: number, f: THREE.Group) => void) => {
      for (let i = 0; i < n; i++) {
        const f = makeFan(kit, cf, 0.25, { ...cs.fan, w: cf + 0.05, h: cf + 0.05 });
        place(i, f);
        fans.add(f);
      }
    };
    const fanX = (-W / 2 + cs.surf) / 2;
    // A radiator's own fans take the place of the case's fans where it's mounted.
    if (mount?.where !== "front") row(b.case.fans.front, (i, f) => f.position.set(-0.04, H - 0.32 - cf / 2 - i * (cf + 0.06), D / 2 - 0.17));
    if (dual) row(b.case.fans.bottom, (i, f) => { f.rotation.x = Math.PI / 2; f.position.set(fanX, cs.floor + 0.17, D / 2 - 0.3 - cf / 2 - i * (cf + 0.06)); });
    else row(b.case.fans.bottom, (_i, f) => { f.rotation.x = Math.PI / 2 + 0.45; f.position.set(fanX - 0.05, cs.shroud + 0.2, D / 2 - 0.65); });
    const sideY = sideFanHeights(b.case.fans.side, cf, H);
    row(b.case.fans.side, (i, f) => { f.rotation.y = Math.PI / 2; f.position.set(cs.surf - 0.17, sideY[i], D / 2 - 0.3 - cf / 2); });
    if (mount?.where !== "top") row(b.case.fans.top, (i, f) => { f.rotation.x = Math.PI / 2; f.position.set(fanX, H - 0.17, D / 2 - 0.4 - cf / 2 - i * (cf + 0.06)); });
    add(fans, "fans", [0, 0, 1.0]);
    let rearFan: THREE.Object3D | undefined;
    if (b.case.fans.rear) {
      const half = (cf + 0.05) / 2, x = rearFanX(cs.surf, W, cf), z = -D / 2 + 0.16, y0 = cs.yTop - cf / 2 - 0.08;
      const spot = new THREE.Box3(new THREE.Vector3(x - half, y0 - half, z - 0.125), new THREE.Vector3(x + half, y0 + half, z + 0.125));
      const y = rearFanY(y0, half, spot, radBox);
      if (y != null) {
        const rear = makeFan(kit, cf, 0.25, { ...cs.fan, w: cf + 0.05, h: cf + 0.05 });
        rear.position.set(x, y, z);
        // In toward the glass, the way it comes out of a real case: its grille is part of the back.
        add(rear, "fans", [-2.2, 0.5, 0]);
        rearFan = rear;
      }
    }

    // The power supply's cables and the front panel's leads, from the case's grommets to the plugs they end in
    const slot1 = mid(at("pcie1") ?? PCIE1);
    add(makeCables(kit, cableRuns(b, cs, { tall: (id) => board.nodes.find((n) => n.item.id === id)?.top ?? 0.1, card: { y: cs.yTop + slot1.y + CARD_UP, z: -D / 2 + CARD_IN, up: CARD_Z } })), "cables", [0, 0, 0], { loose: true, noPick: true });

    // Labels
    if (gpu) addLabel("gpu", gpu, gpuAnchor);
    addLabel("cpu", cool, [sock.x, sock.y + 0.3, coolTop]);
    const dimm = b.board.items.find((i) => i.kind === "dimm" && i.name === b.memory.slots[0]);
    addLabel("ram", ram, dimm ? [mid(dimm).x, -0.5, mm(b.memory.height)] : [1.8, -0.5, 0.4]);
    if (placed.length) addLabel("ssd", ssdAnchor, ssdLabel);
    addLabel("psu", psu, [-0.3, 0.3, 0.6]);
    addLabel("motherboard", mb, [BW * 0.72, -BH * 0.88, 0.06]);
    // The Fans label goes on a case fan: the front ones, or where a radiator takes the front, the rear, top or bottom one.
    const fansLabel: [THREE.Object3D, Vec3] = mount?.where !== "front" && b.case.fans.front ? [fans, [-0.04, H * 0.78, D / 2 - 0.1]]
      : rearFan ? [rearFan, [0, 0, 0]]
      : mount?.where !== "top" && b.case.fans.top ? [fans, [fanX, H - 0.17, D / 2 - 0.4 - cf / 2]]
      : b.case.fans.bottom ? [fans, dual ? [fanX, cs.floor + 0.17, D / 2 - 0.3 - cf / 2] : [fanX - 0.05, cs.shroud + 0.2, D / 2 - 0.65]]
      : [fans, [-0.04, H * 0.78, D / 2 - 0.1]];
    addLabel("fans", ...fansLabel);

    const s = Math.max(H / 4.46, D / 4.64);
    return { target: new THREE.Vector3(0, H * 0.45, 0), cam: new THREE.Vector3(-11.6 * s, 2.6 * s, 6.0 * s), camExploded: new THREE.Vector3(-11 * s, 6.2 * s, 10.8 * s) };
  }

  // ---------- laptop ----------
  function buildLaptop(pc: PC, th: SceneTheme): Framing {
    const accent = th.accent ?? pc.accent;
    // The body is drawn in real materials, brushed aluminium and glass that catch the light like a product photo,
    // and keeps the ink outline of the ink look, so it sits with the parts inside and with every other PC.
    // The screen lights itself, so it takes the plain ink material: real lighting over that much of the view would
    // halve the frame rate on a slow laptop for no visible gain.
    const outline = th.finish !== "real" ? { thickness: 0.0042, color: new THREE.Color(th.trim).toArray(), visible: true } : { visible: false };
    const real: MakeMat = (color, o = {}) => {
      const m = realMaterial(color, o);
      m.userData.outlineParameters = o.emissive ? { visible: false } : outline;
      m.userData.glow = !!o.emissive;
      m.userData.baseEmissive = m.emissive.clone();
      m.userData.baseEI = m.emissiveIntensity;
      m.userData.baseOpacity = m.opacity;
      return m;
    };
    const body = makeLaptopBody(real, { shell: th.laptopShell, keys: th.keys, trackpad: th.trackpad, screenBg: th.screenBg, screenPanel: th.screenPanel, screenLine: th.screenLine }, accent, M);
    // The bottom cover stays on the turntable when the laptop is opened up; everything else lifts off it in layers.
    add(body.bottom, "chassis");

    // Inside, between the bottom cover and the top case: the board and cooling at the back, the battery under the palm rest.
    const floor = LAPTOP.cover;
    // The board fills the back between the two fans, with a few small chips of its own.
    const boardG = new THREE.Group();
    boardG.add(box(BOARD.board.w, 0.012, BOARD.board.d, M(th.board), BOARD.board.x, floor + 0.008, BOARD.board.z));
    const smd = M(th.heatsink);
    for (const [x, z, w, d] of [[-0.62, -0.8, 0.12, 0.08], [0.42, -0.82, 0.16, 0.1], [-0.6, -0.2, 0.1, 0.1], [0.5, -0.12, 0.2, 0.06]]) boardG.add(box(w, 0.01, d, smd, x, floor + 0.018, z));
    add(boardG, "board", [0, 0.42, 0.4]);
    // The processor: dies on a small green package, soldered to the board.
    const cpu = new THREE.Group(), c = BOARD.cpu;
    cpu.add(box(c.w, 0.008, c.d, M(th.ssd), c.x, floor + 0.018, c.z));
    cpu.add(box(0.15, 0.006, 0.12, M(th.chip), c.x - 0.03, floor + 0.025, c.z));
    cpu.add(box(0.06, 0.006, 0.12, M(th.chip), c.x + 0.1, floor + 0.025, c.z));
    add(cpu, "cpu", [0, 0.78, 0.4]);
    // A gaming laptop's graphics chip, beside the processor under the same heatpipes: one die ringed by its memory.
    let gpu: THREE.Group | null = null;
    if (pc.parts?.gpu) {
      const g = BOARD.gpu, vram = M(th.chip);
      gpu = new THREE.Group();
      gpu.add(box(g.w, 0.008, g.d, M(th.ssd), g.x, floor + 0.018, g.z));
      gpu.add(box(0.12, 0.006, 0.12, M(th.chip), g.x, floor + 0.025, g.z));
      for (const [dx, dz] of [[-0.09, -0.08], [0.09, -0.08], [-0.09, 0.08], [0.09, 0.08]]) gpu.add(box(0.05, 0.005, 0.05, vram, g.x + dx, floor + 0.024, g.z + dz));
      add(gpu, "gpu", [0, 0.78, 0.4]);
    }
    // Memory soldered beside the processor, as on a thin laptop.
    const ram = new THREE.Group();
    const ramMat = M(th.chip);
    for (let i = 0; i < 4; i++) ram.add(box(0.13, 0.012, 0.14, ramMat, BOARD.ram.x - 0.08 + (i % 2) * 0.16, floor + 0.02, BOARD.ram.z - 0.085 + Math.floor(i / 2) * 0.17));
    add(ram, "ram", [0, 0.62, 0.4]);
    const lfans = new THREE.Group();
    for (const x of [-1.12, 1.22]) {
      const f = fan(0.56, th.fanFrame, th.fanFrame, { thick: 0.03, glow: 0 });
      f.rotation.x = -Math.PI / 2;
      f.position.set(x, floor + 0.022, -0.6);
      lfans.add(f);
      state.rotors.push({ rotor: f.userData.rotor, partId: "fans" });
    }
    // Two heatpipes carry the processor's heat out to both fans.
    const pipeMat = M(th.copper);
    for (const dz of [-0.05, 0.05]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.0, 10), pipeMat);
      p.rotation.z = Math.PI / 2; p.position.set(0.1, floor + 0.03, -0.5 + dz);
      lfans.add(p);
    }
    add(lfans, "fans", [0, 0.92, 0.4]);
    const bat = roundBox(2.4, 0.034, 0.8, 0.05, M(th.battery), 0, floor + 0.022, 0.55);
    add(bat, "battery", [0, 0.22, 0.4]);
    // An M.2 drive (22 by 80 mm) between the processor and the right fan, and any second or third one lying
    // across the front edge of the board, in front of the processor.
    const ssd = new THREE.Group();
    const sticks = Math.min(3, Math.max(1, insideDrives(pc).length));
    for (let i = 0; i < sticks; i++) {
      const stick = box(BOARD.ssd.w, 0.008, BOARD.ssd.d, M(th.ssd), ...(i === 0 ? [BOARD.ssd.x, floor + 0.022, BOARD.ssd.z] as const : [i === 1 ? 0.2 : -0.62, floor + 0.022, 0.03] as const));
      if (i > 0) stick.rotation.y = Math.PI / 2;
      // Its controller and two flash chips.
      for (const [z, d] of [[-0.25, 0.14], [0, 0.2], [0.24, 0.2]]) stick.add(box(0.16, 0.006, d, M(th.chip), 0, 0.006, z));
      ssd.add(stick);
      drawnDrive(pc, insideDrives(pc)[i], stick);
    }
    add(ssd, "ssd", [0.2, 0.62, 0.6]);

    // The top case lifts away with the lid when the laptop is opened up.
    add(body.deck, "chassis", [0, 1.9, -1.1]);

    // Markers spread across the width, so on a phone their numbered dots don't sit on top of each other.
    addLabel("cpu", cpu, [gpu ? 0 : 0.12, floor + 0.04, -0.5]);
    if (gpu) addLabel("gpu", gpu, [BOARD.gpu.x + 0.06, floor + 0.04, BOARD.gpu.z - 0.04]);
    addLabel("ram", ram, [gpu ? -0.38 : -0.28, floor + 0.03, -0.42]);
    addLabel("battery", bat, [0.95, 0, 0.05]);
    addLabel("ssd", ssd.children[0], [0, 0.01, gpu ? 0.34 : 0.2]);
    addLabel("fans", lfans, [-1.12, floor + 0.03, -0.6]);
    addLabel("board", boardG, [-0.66, floor + 0.02, -0.15]);

    return { target: new THREE.Vector3(0, 0.62, -0.2), cam: new THREE.Vector3(4.2, 3.9, 6.4), camExploded: new THREE.Vector3(5.3, 9.8, 7.6) };
  }

  // ---------- build / theme ----------
  const keep = new Set<THREE.Texture>([blobTex, dotTex, toonRamp]);
  /** Frees the GPU copies of a model's shapes, materials and its own textures. Shared painted textures stay for the next build. */
  function freeTree(obj: THREE.Object3D) {
    const textures = new Set<THREE.Texture>();
    obj.traverse((o) => {
      const r = o as THREE.Mesh;
      if (!r.geometry && !r.material) return;
      r.geometry?.dispose();
      for (const m of ([] as THREE.Material[]).concat(r.material ?? [])) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
        if (!m.userData.shared) m.dispose();
      }
    });
    for (const t of textures) if (!keep.has(t) && t !== scene.environment && !isSharedTexture(t)) t.dispose();
  }
  /** Turns on what the parts mark as a light (userData.lamp). Where lamps are on, one whose light fades across it
   *  is turned up by its userData.gain, or it would give off less than an even one. */
  function lightLamps(l: NonNullable<SceneTheme["lamps"]>) {
    const done = new Set<THREE.Material>();
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m?.userData?.lamp || done.has(m)) return;
      done.add(m);
      m.emissive.set(l.color);
      m.emissiveIntensity = (m.userData.lamp === "blades" ? l.blades : l.glow) * (l.glow > 1 ? m.userData.gain ?? 1 : 1);
      m.userData.baseEmissive = m.emissive.clone();
      m.userData.baseEI = m.emissiveIntensity;
    });
  }
  const hasLitBlades = (r: THREE.Object3D) => {
    let lit = false;
    r.traverse((o) => { lit ||= ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.lamp === "blades"; });
    return lit;
  };
  /** The square of floor the shadow's picture covers. */
  const floorSpec = (mid: THREE.Vector3, y: number): FloorSpec => ({ x0: mid.x - blob.scale.x / 2, z0: mid.z - blob.scale.y / 2, w: blob.scale.x, d: blob.scale.y, nx: 128, nz: 128, y, lit: !!theme().pool });
  /** Works the light out for the PC as it stands now, away from the page's own thread. */
  function startBake(th: SceneTheme, floor: FloorSpec) {
    const look = th.inside;
    if (!look) return;
    const b = inside.box, none = b.isEmpty(), cell = 0.16, pad = 0.03;
    // The first sheet of points stands just outside the glass, so what's right behind it (the power supply's cover) never
    // takes its light from the dark behind itself.
    const at = (v: THREE.Vector3, by: number): [number, number, number] => [v.x + by, v.y + by, v.z + by];
    const min = none ? [0, 0, 0] as Grid["min"] : [b.min.x - 0.04, b.min.y + pad, b.min.z + pad] as Grid["min"], max = none ? [1, 1, 1] as Grid["max"] : at(b.max, -pad);
    const grid: Grid = { min, max, n: [0, 1, 2].map((a) => (none ? 2 : Math.max(2, Math.round((max[a] - min[a]) / cell) + 1))) as Grid["n"] };
    inside.gain = look.gain;
    inside.card.makeEmpty();
    for (const e of state.entries) if (e.partId === "gpu") inside.card.expandByObject(e.obj);
    if (inside.card.isEmpty()) inside.card.set(new THREE.Vector3(0, -1e3, 0), new THREE.Vector3(0, -1e3, 0));
    const turning = new Set(state.rotors.map((r) => r.rotor));
    // A fan with lit blades lights the case as a glowing disc would, from both its sides.
    const lamps = [...inside.lamps];
    if (th.lamps?.blades) {
      root.updateMatrixWorld(true);
      const e = new THREE.Vector3(), size = new THREE.Box3();
      for (const r of turning) {
        if (!hasLitBlades(r)) continue;
        const k = size.setFromObject(r).getSize(e).toArray().sort((a, b) => b - a)[0] * 0.36, m = r.matrixWorld.elements, c = new THREE.Color(th.lamps.color);
        lamps.push({ at: [0, 1, 2].map((i) => m[12 + i] + 0.13 * m[8 + i]) as Vec3, u: [0, 1, 2].map((i) => m[i] * k) as Vec3, v: [0, 1, 2].map((i) => m[4 + i] * k) as Vec3, glow: [c.r, c.g, c.b].map((x) => x * th.lamps!.blades * 45) as Vec3 });
      }
    }
    // A PC with few lit fans takes more from its light strips, at night above all, so no case goes murky.
    inside.gain *= Math.min(1.6, Math.max(1, 1 + (5 - (lamps.length - inside.lamps.length)) * (th.pool ? 0.2 : 0.05)));
    // So do the ring round the pump and the memory's top edges, by how bright they're drawn.
    if (th.lamps && th.lamps.glow > 1) {
      root.updateMatrixWorld(true);
      const around = new THREE.Box3(), c = new THREE.Color(th.lamps.color);
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).userData?.lamp !== true || lamps.length > 9 || o.userData.part === "gpu" || o.userData.part === "fans") return;
        const mid = around.setFromObject(o).getCenter(new THREE.Vector3()).toArray(), half = around.getSize(new THREE.Vector3()).multiplyScalar(0.5).toArray();
        const [i, j] = [0, 1, 2].sort((a, b) => half[b] - half[a]), side = (k: number) => [0, 1, 2].map((a) => (a === k ? half[k] : 0)) as Vec3;
        const power = (th.lamps!.glow * 1.5) / Math.max(0.02, 4 * half[i] * half[j]);
        // Off the board a little, toward the glass, so it isn't inside what carries it.
        lamps.push({ at: [mid[0] - half[0] - 0.05, mid[1], mid[2]], u: side(i), v: side(j), glow: [c.r * power, c.g * power, c.b * power] });
      });
    }
    const shown = inside.volume = showLight(guess(grid, look.sky, lamps, floor), grid, floor);
    blob.material.alphaMap = shown.floor;
    const soup = soupOf(root, LOOK.blackLevel.value, (o) => turning.has(o) || !!o.userData.shade);
    // One clean answer, never a quick one first: few rays leave grain, which looks like stains on a white panel. The plain
    // stand-in (guess) stays until then.
    const had = baker.start({ soup, lamps, sky: look.sky, grid, floor, rays: 0, bounces: 3 }, [180]);
    if (had) { shown.to(had, true); baked = true; }
  }
  let framing: Framing | null = null;
  let stopSorting = () => {};
  function rebuild() {
    scene.remove(root);
    freeTree(root);
    root = new THREE.Group();
    scene.add(root);
    panels = [];
    state.entries = []; state.rotors = []; state.pickables = []; state.labels = {}; state.pulses = []; state.drives = new Map();
    refreshLabels();
    const picked = theme();
    const th = picked.finish === "real" && picked.pageLight ? { ...picked, ...picked.pageLight } : picked;
    scene.background = th.transparent ? null : new THREE.Color(th.bg);
    scene.fog = th.transparent ? null : new THREE.Fog(th.bg, 18, 38);
    floor.material.color.set(th.floor);
    floor.visible = !th.transparent;
    shadowFloor.visible = false;
    const real = th.finish === "real";
    setRig(rig, real ? th : { ...th, fill: 0.45, ...th.inkLight });
    const [shadeLo, shadeMid] = th.shade ?? [96, 178];
    toonRamp.image.data.set([shadeLo, shadeMid, 255]);
    toonRamp.needsUpdate = true;
    LOOK.edgeColor.value.set(th.rimColor ?? "#ffffff");
    LOOK.edgeStrength.value = th.edgeLight ?? 0;
    LOOK.blackLevel.value = th.blackLevel ?? 0;
    LOOK.gleam.value.setScalar(th.gleam ?? 0.07);
    inside.box.makeEmpty(); inside.lamps = []; inside.shelf = 0;
    baker.stop(); baked = false;
    inside.volume?.dispose(); inside.volume = null;
    exposure = th.exposure ?? 1;
    finish.look.shade = real ? th.finishing?.shade ?? 0 : 0;
    finish.look.bloom = real ? th.finishing?.bloom ?? 0 : 0;

    (shadowFloor.material as THREE.ShadowMaterial).opacity = (th.shadow ?? 0.3) * 0.55;
    framing = state.pc!.kind === "laptop" ? buildLaptop(state.pc!, th) : buildTower(state.pc!, th);
    for (const at of [framing.cam, framing.camExploded]) at.sub(framing.target).multiplyScalar(BACK).add(framing.target);
    if (real && th.lamps) lightLamps(th.lamps);
    // Each part's pieces that never move on their own are joined into a few shapes, so a frame takes a few hundred
    // fewer draw calls.
    const pickable = new Set<THREE.Object3D>(state.pickables);
    // A drive's pieces are joined within the drive, so each drive can still light up on its own.
    const moving = new Set([...state.rotors.map((r) => r.rotor), ...[...state.drives.values()].flat()]);
    // (The board's pieces carry the id of the slot or header they belong to, which only the board's own close-up reads.)
    for (const e of state.entries) mergeStatic(e.obj, moving, pickable, ["id"]);
    assembled = [];
    root.traverse((o) => { if (o.userData.assembled) assembled.push(o); });
    gatherDrives();
    state.pickables = [...pickable] as THREE.Mesh[];
    stopSorting();
    stopSorting = sortWhenIdle(state.pickables);
    // Light from the side the camera looks from
    const side = Math.sign(framing.cam.x) || 1;
    const bb = new THREE.Box3().setFromObject(root);
    const size = bb.getSize(new THREE.Vector3()), mid = bb.getCenter(new THREE.Vector3());
    const ped = !!th.pedestal;
    pedestal.visible = ped;
    const pr = Math.hypot(size.x, size.z) * 0.5 + 0.3;
    pedestal.position.set(mid.x, 0, mid.z);
    pedestal.scale.set(pr, 1, pr);
    pedMat.color.set(th.pedestal ?? "#ffffff");
    rimMat.color.set(th.accent ?? state.pc!.accent);
    rimMat.opacity = th.pedestalRim ?? 0.8;
    const sy = ped ? PED_TOP + 0.002 : 0.003;
    // The floor's shadow reaches well past the PC on every side; until the bake is back a soft round one stands in.
    const reach = Math.max(size.x, size.z, size.y * 0.6) * 0.9;
    blob.scale.set(size.x + 2 * reach, size.z + 2 * reach, 1);
    blob.position.set(mid.x, sy, mid.z);
    blob.visible = !!th.transparent;
    blob.material.alphaMap = blobTex;
    blob.material.color.set(th.pool ? th.lamps?.color ?? "#ffffff" : "#000000");
    // Only the PC's own parts get outlines; the stage, shadows and halos stay clean. A flat sheet (a printed label, a
    // vent, the board's print) gets none either: its outline is the same sheet turned away from the camera, a draw call
    // that shows nothing from the front and a dark patch from behind.
    const flatOnly = new Map<THREE.Material, boolean>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const flat = FLAT.has(o.geometry.type);
      for (const m of [o.material].flat()) {
        if (!m.userData?.outlineParameters) m.userData.outlineParameters = { visible: false };
        flatOnly.set(m, (flatOnly.get(m) ?? true) && flat);
      }
    });
    // A flat sheet shows one side at a time, so a see-through one needn't be drawn twice for its two.
    for (const [m, flat] of flatOnly) if (flat) m.forceSinglePass = true;
    for (const [m, flat] of flatOnly) if (flat && m.userData.outlineParameters.visible !== false) m.userData.outlineParameters = { ...m.userData.outlineParameters, visible: false };
    keepPart(fade.kept);
    applyHighlights();
    applyExplode(true);
    applyOpen();
    if (real) startBake(th, floorSpec(mid, sy));
    // What the camera fits to the stage: the PC's box and the turntable. The turntable's sides may run a little
    // past the box, under a page's text, so the PC itself can be bigger; its front edge always shows.
    // Only the parts' solid shapes count, not the glow around fans. The exploded view gets its own box, with every
    // part where it flies to, so a stick of memory lifted over a tall cooler stays on the stage too.
    const part = new THREE.Box3();
    const boundsAt = (t: 0 | 1) => {
      const box3 = new THREE.Box3();
      for (const e of state.entries) e.obj.position.copy(e.obj.userData.basePos).addScaledVector(e.obj.userData.offset, t);
      root.updateMatrixWorld(true);
      // A part that fades away as the PC comes apart (the side glass) isn't there to frame.
      for (const e of state.entries) if (!(t && e.fadeWhenExploded)) e.obj.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        box3.union(part.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld));
      });
      return box3.isEmpty() ? box3.copy(bb) : box3;
    };
    const box3 = boundsAt(0), apart = boundsAt(1);
    applyExplode(true);
    for (const [pts, b] of [[fitPts, box3], [fitPtsApart, apart]] as const) {
      pts.length = 0;
      for (let i = 0; i < 8; i++) pts.push({ v: new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z), x: true, y: true });
      if (ped) for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        for (const [k, x, y] of [[1.02, false, true], [0.62, true, false]] as const) {
          for (const h of [PED_TOP, PED_TOP - 0.16]) pts.push({ v: new THREE.Vector3(mid.x + Math.cos(a) * pr * k, h, mid.z + Math.sin(a) * pr * k), x, y });
        }
      }
    }
    box3.getBoundingSphere(model);
    panBox.copy(box3).union(apart).expandByScalar(0.25);
    controls.bounds = panBox;
    // The key's shadow covers the PC, shut or taken apart, and no more.
    aimRig(rig, side, panBox.getBoundingSphere(new THREE.Sphere()), state.pc!.kind === "laptop" ? LAPTOP_KEY_FROM : TOWER_KEY_FROM);
  }

  // ---------- framing ----------
  // A page can ask for the PC to fill a box inside the stage, through CSS on the stage:
  // --fit-inset (top right bottom left, in px), --fit-x (0 hugs the box's left, 0.5 centres it), --fit-y (0 hugs its
  // top, 1 its bottom) and --fit-sway (how far, in radians, the slow turn is allowed for, so the PC never leaves it).
  // Without it the camera keeps its designed distance.
  const fitPts: { v: THREE.Vector3; x: boolean; y: boolean }[] = [];
  /** The same, with the PC taken apart. */
  const fitPtsApart: { v: THREE.Vector3; x: boolean; y: boolean }[] = [];
  const model = new THREE.Sphere();
  /** Moving the view stops at the PC's edges, so it can't be slid out of sight. */
  const panBox = new THREE.Box3();
  const fitCam = new THREE.PerspectiveCamera();
  let fit: { t: number; r: number; b: number; l: number; x: number; y: number; sway: number } | null = null;
  let fitD = 0;
  /** The camera's distance for the exploded view: far enough back that every part that flies out stays in the box. */
  let fitDApart = 0;
  let stageW = 0, stageH = 0, foot = 0;
  const SWAY = 0.32;

  function readFit() {
    const cs = getComputedStyle(container);
    const raw = cs.getPropertyValue("--fit-inset").trim();
    // A page can ask for only the picked part's label (--labels: picked), as Home does. Otherwise the callout
    // columns, or a phone's list, get room beside the PC.
    // A part shown alone gets no labels at all: the page's title already names it.
    labels.setPickedOnly(cs.getPropertyValue("--labels").trim() === "picked" || !!state.solo);
    // The page's buttons along the stage's bottom edge (--stage-foot, in px) are kept clear too.
    foot = parseFloat(cs.getPropertyValue("--stage-foot")) || 0;
    const room = labels.room(container.clientWidth);
    if (!raw && !room) { fit = null; return; }
    const [t, r = t, b = t, l = r] = raw ? raw.split(/\s+/).map(parseFloat) : [36, 36, 36, 36];
    const x = parseFloat(cs.getPropertyValue("--fit-x")), y = parseFloat(cs.getPropertyValue("--fit-y")), sway = parseFloat(cs.getPropertyValue("--fit-sway"));
    fit = {
      t: t + (room?.t ?? 0), r: r + (room?.r ?? 0), b: b + (room?.b ?? 0) + (room ? foot : 0), l: l + (room?.l ?? 0),
      x: Number.isFinite(x) ? x : 0.5, y: Number.isFinite(y) ? y : 0.5, sway: Number.isFinite(sway) ? sway : SWAY,
    };
  }

  // The PC's outline on screen from a camera dist away along dir, over the whole of the slow sway.
  const _p = new THREE.Vector3(), _d = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function footprint(dir: THREE.Vector3, dist: number, w: number, h: number, pts = fitPts, at = framing!.target) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const sway = fit?.sway ?? SWAY;
    for (const a of [-sway, 0, sway]) {
      fitCam.position.copy(at).addScaledVector(_d.copy(dir).applyAxisAngle(UP, a), dist);
      fitCam.lookAt(at);
      fitCam.updateMatrixWorld();
      for (const f of pts) {
        _p.copy(f.v).project(fitCam);
        const x = (_p.x + 1) / 2 * w, y = (1 - _p.y) / 2 * h;
        if (f.x) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
        if (f.y) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
    }
    return { x0, y0, x1, y1 };
  }

  function applyFit() {
    const wasFit = fitD > 0;
    if (!fit || !framing || !fitPts.length || !stageW) {
      fitD = fitDApart = 0;
      pcOffset = [0, 0];
      // A part shown alone keeps its own framing and shift (focusOn).
      if (state.solo) return;
      if (wasFit && framing) controls.place(wantPos(state.exploded));
      aimOffset(0, 0);
      return;
    }
    const w = stageW, h = stageH;
    fitCam.fov = camera.fov; fitCam.aspect = w / h; fitCam.near = camera.near; fitCam.far = camera.far;
    fitCam.updateProjectionMatrix();
    const dir = framing.cam.clone().sub(framing.target).normalize();
    const bw = Math.max(40, w - fit.l - fit.r), bh = Math.max(40, h - fit.t - fit.b);
    let dist = framing.cam.distanceTo(framing.target), o = footprint(dir, dist, w, h);
    for (let i = 0; i < 3; i++) {
      dist /= Math.min(bw / (o.x1 - o.x0), bh / (o.y1 - o.y0));
      o = footprint(dir, dist, w, h);
    }
    fitD = dist;
    const ox = fit.l + (bw - (o.x1 - o.x0)) * fit.x - o.x0, oy = fit.t + (bh - (o.y1 - o.y0)) * fit.y - o.y0;
    pcOffset = [ox, oy];
    fitDApart = apartDistance(fitD * explodedRatio(), ox, oy, w, h);
    // A part shown alone keeps its own framing (focusOn).
    if (state.solo) return;
    aimOffset(ox, oy);
    if (controls.gliding) controls.glideTo(wantPos(state.exploded), framing.target);
    else controls.place(camera.position.clone().sub(framing.target).setLength(state.exploded ? fitDApart : fitD).add(framing.target));
  }

  /**
   * The exploded view starts from its designed distance and backs off only as far as it must for every part that flies
   * out to land inside the page's box, under the same offset as the PC whole, so the view doesn't slide sideways.
   */
  function apartDistance(from: number, ox: number, oy: number, w: number, h: number) {
    if (!fit || !fitPtsApart.length) return from;
    const dir = framing!.camExploded.clone().sub(framing!.target).normalize();
    const inside = (d: number) => {
      const o = footprint(dir, d, w, h, fitPtsApart);
      return o.x0 + ox >= fit!.l - 1 && o.x1 + ox <= w - fit!.r + 1 && o.y0 + oy >= fit!.t - 1 && o.y1 + oy <= h - fit!.b + 1;
    };
    if (inside(from)) return from;
    let lo = from, hi = from * 3;
    if (!inside(hi)) return hi;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (inside(m)) hi = m; else lo = m; }
    return hi;
  }

  const explodedRatio = () => framing!.camExploded.distanceTo(framing!.target) / framing!.cam.distanceTo(framing!.target);
  function wantPos(exploded: boolean) {
    const base = exploded ? framing!.camExploded : framing!.cam;
    if (!fitD) return base.clone();
    return base.clone().sub(framing!.target).setLength(exploded ? fitDApart : fitD).add(framing!.target);
  }

  function frame(exploded: boolean, instant: boolean) {
    if (!framing) return;
    side = null;
    const want = wantPos(exploded);
    if (instant) { controls.place(want, framing.target); setOffset(pcOffset); }
    else { glideTo(want, framing.target); aimOffset(...pcOffset); }
  }
  /** Flies the camera there, carrying on from the speed the sway had. */
  function glideTo(position: THREE.Vector3, target: THREE.Vector3, pace = PACE) {
    shiftPace = pace;
    controls.glideTo(position, target, pace, swaySpeed);
    swaySpeed = 0;
    hold.reset(); swayFresh = true;
    if (reducedMotion()) { controls.place(position, target); if (shift) { setOffset([shift.x.to, shift.y.to]); shift = null; } }
  }

  // The picture's shift on the stage, in px (the camera's view offset): the PC's puts it in the page's box, a part shown
  // alone has its own to sit in the middle of that box. A change of shift glides with the camera, never jumps.
  type Offset = readonly [number, number];
  /** The whole PC's shift, from the last fit. */
  let pcOffset: Offset = [0, 0];
  const offset = (): Offset => (camera.view?.enabled ? [-camera.view.offsetX, -camera.view.offsetY] : [0, 0]);
  function setOffset([x, y]: Offset) {
    if ((!x && !y) || !stageW || !stageH) camera.clearViewOffset();
    else camera.setViewOffset(stageW, stageH, -x, -y, stageW, stageH);
  }
  /** The shift on its way to another, along with the camera. */
  let shift: { x: Glide; y: Glide } | null = null, shiftPace = PACE;
  /** Shifts the picture: along with the glide under way, or at once. */
  function aimOffset(x: number, y: number) {
    if (!controls.gliding || reducedMotion()) { shift = null; setOffset([x, y]); return; }
    if (!shift) { const [sx, sy] = offset(); shift = { x: new Glide(sx), y: new Glide(sy) }; }
    shift.x.to = x; shift.y.to = y;
  }

  // A picked part pulls the camera in until it fills most of the view, from the side you were already looking at.
  const _sphere = new THREE.Sphere();
  /** The side the PC was looked at from before the motherboard's page turned the view face on, for the part picked next. */
  let side: THREE.Vector3 | null = null;
  function focusOn(id: string) {
    // Picked in the whole PC, the case (or a laptop's body) is the PC itself, so the view stays as it is. Shown alone, on
    // its own page, it's framed in that page's box like any other part.
    if (!framing || ((id === "case" || id === "chassis") && state.solo !== id)) return;
    const mine = state.entries.filter((e) => e.partId === id && e.obj.visible);
    if (!mine.length) return;
    _box.makeEmpty();
    // Alone, a part opens up as the camera arrives, so frame it as it will be once open.
    const alone = state.solo === id;
    if (alone) for (const e of mine) openUp(e.obj, 1);
    for (const e of mine) _box.union(_part.setFromObject(e.obj));
    if (alone) { soloOutline(mine.map((e) => e.obj)); applyOpen(); }
    _box.getBoundingSphere(_sphere);
    // Framed again before the camera has arrived (the card changed size), it's from the side it's on its way to.
    const { position: eye, target: at } = controls.goal();
    let dir = side?.clone() ?? eye.clone().sub(at).normalize();
    // Alone, the part fills the stage by its own size, so a small drive shows as large as a graphics card;
    // the camera may come as close as it needs. In the PC, small parts keep a floor so the view doesn't dive in.
    // A tower's motherboard opens in its own close-up, which shows the board face on and filling the view:
    // fly to that same view, so the close-up fades in over a picture that already matches it.
    const board = alone && id === "motherboard" && state.pc?.kind === "tower";
    // Face on is the board's alone: parts that stand on it, like the memory, would be seen by their edge from there.
    side = board ? dir.clone() : null;
    // Any other part alone is seen from a little above, so it shows its top as well as its side.
    if (alone && !board && dir.y < 0.4 && !mine.some((e) => e.obj.userData.hangs)) { dir.y = 0; dir.normalize().multiplyScalar(Math.sqrt(1 - 0.16)).setY(0.4); }
    if (board) dir = faceOn(_box, dir);
    // In the head's small picture there's no close-up to match, so the board is framed like any other part.
    const solo = alone && (!board || stageH < 200) ? soloFrame(_sphere, dir) : null;
    const dist = solo ? solo.dist : alone ? soloDistance(_sphere.radius, camera.fov, camera.aspect, 0.88)
      : Math.min(Math.max(_sphere.radius, 0.45) / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2) * 1.6, camera.position.distanceTo(controls.target));
    controls.minDistance = alone ? Math.min(1, dist * 0.5) : 4;
    // Flying in to a part shown alone is quicker than other glides: it's the way into the part's page.
    glideTo(_sphere.center.clone().addScaledVector(dir, dist), _sphere.center.clone(), alone ? 15 : PACE);
    if (solo) aimOffset(...solo.offset);
    wake();
  }

  /** How much of the page's box a part shown alone fills, across its longer way on screen: a margin of 12% each side. */
  const SOLO_FILL = 0.76;
  const soloPts: { v: THREE.Vector3; x: boolean; y: boolean }[] = [];
  /** The part's outline to frame, opened up: the corners of each solid piece that shows, as the stage's own fit counts them. */
  function soloOutline(objs: THREE.Object3D[]) {
    soloPts.length = 0;
    for (const obj of objs) {
      obj.updateWorldMatrix(true, true);
      obj.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || !shown(o)) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const b = _part.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld);
        for (let i = 0; i < 8; i++) soloPts.push({ v: new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z), x: true, y: true });
      });
    }
  }
  /**
   * A part shown alone, framed by its outline on screen rather than the sphere around it, which left a flat or long part
   * small: the camera comes in until the part fills the page's box (--fit-inset) but for a margin, and the picture is
   * shifted so the part sits in the box's middle. The camera still turns about the part's own centre.
   */
  function soloFrame(sphere: THREE.Sphere, dir: THREE.Vector3): { dist: number; offset: Offset } {
    const w = stageW, h = stageH;
    let dist = soloDistance(sphere.radius, camera.fov, camera.aspect, 1.3);
    if (!w || !h || !soloPts.length) return { dist, offset: [0, 0] };
    fitCam.fov = camera.fov; fitCam.aspect = w / h; fitCam.near = camera.near; fitCam.far = camera.far;
    fitCam.updateProjectionMatrix();
    const t = fit?.t ?? 0, r = fit?.r ?? 0, b = fit?.b ?? 0, l = fit?.l ?? 0;
    const bw = Math.max(40, w - l - r), bh = Math.max(40, h - t - b);
    let o = footprint(dir, dist, w, h, soloPts, sphere.center);
    for (let i = 0; i < 4; i++) {
      dist *= Math.max((o.x1 - o.x0) / (bw * SOLO_FILL), (o.y1 - o.y0) / (bh * SOLO_FILL));
      o = footprint(dir, dist, w, h, soloPts, sphere.center);
    }
    return { dist, offset: [l + (bw - (o.x1 - o.x0)) / 2 - o.x0, t + (bh - (o.y1 - o.y0)) / 2 - o.y0] };
  }

  /** Straight at a flat part's face, from the side the camera is already on, a little from above. */
  function faceOn(box: THREE.Box3, dir: THREE.Vector3) {
    const s = box.getSize(new THREE.Vector3());
    // The thinnest side of the box is the one the face looks out of; a board lying flat keeps the view it has.
    if (s.y <= s.x && s.y <= s.z) return dir;
    const n = s.x <= s.z ? new THREE.Vector3(Math.sign(dir.x) || 1, 0, 0) : new THREE.Vector3(0, 0, Math.sign(dir.z) || 1);
    return n.setY(0.12).normalize();
  }

  function heatColor(k: number) {
    const th = theme();
    const a = new THREE.Color(th.heatCool), b = new THREE.Color(th.heatWarm), c = new THREE.Color(th.heatHot);
    return k < 0.5 ? a.lerp(b, k * 2) : b.lerp(c, (k - 0.5) * 2);
  }

  /** What the heat view's colours go by, near enough to see. */
  const heatKey = () => Object.entries(parts()).map(([id, p]) => `${id}${p.temp ? heatLevel(p.temp, p.limit).toFixed(2) : ""}`).join();
  let shownHeat = "";
  function applyHighlights() {
    const all = parts();
    for (const e of state.entries) {
      const p = all[e.partId];
      e.obj.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.MeshStandardMaterial;
        if (!m.userData || m.userData.baseEmissive === undefined) return;
        m.emissive.copy(m.userData.baseEmissive);
        m.emissiveIntensity = m.userData.baseEI;
        if (state.heat) {
          if (p && p.temp && !m.userData.glow) {
            const k = heatLevel(p.temp, p.limit);
            m.emissive.copy(heatColor(k));
            // A cool part takes a light wash of its color; one near its limit glows.
            m.emissiveIntensity = 0.4 + 0.45 * k;
          }
        }
        // The part pointed at, or picked, takes the highlight color. A part shown alone needs none.
        const isSel = state.selected === e.partId;
        const isHov = state.hovered === e.partId || state.marked === e.partId;
        if ((isSel || isHov) && !state.solo && !m.userData.glow) {
          m.emissive.set(theme().highlight);
          // A lift, not a coat: the part's own shading still shows under it.
          m.emissiveIntensity = isSel ? 0.16 : 0.12;
        }
        // Case panels go see-through in heat view so internals show
        let op = m.userData.baseOpacity;
        if (state.heat && (e.partId === "case" || e.partId === "chassis")) op = Math.min(op, 0.18);
        // A material the staying part shares with another keeps its look, so the part itself never fades.
        const k = keptMats.has(m) ? 1 : shownOf(e.partId) * joinedOf(e);
        m.opacity = op * k;
        // Mesh and vents blend their holes in (realMaterial), so they stay see-through at full opacity too.
        m.transparent = op < 1 || k < 1 || !!m.userData.cutout || !!m.userData.blend;
        // Fading parts still fill the depth buffer, or the dark outline drawn behind each one would show through it.
        m.depthWrite = op >= 0.5 && !m.userData.cutout && !m.userData.blend;
      });
    }
  }

  /** Pieces that are only there while the PC is whole. */
  let assembled: THREE.Object3D[] = [];
  function applyExplode(instant: boolean) {
    if (instant) state.explodeT = state.exploded ? 1 : 0;
    const t = easeInOut(state.explodeT);
    for (const o of assembled) o.visible = t < 0.03;
    for (const e of state.entries) {
      const { basePos, offset } = e.obj.userData;
      e.obj.position.copy(basePos).addScaledVector(offset, t);
      const joined = joinedOf(e);
      e.obj.visible = shownOf(e.partId) > 0 && joined > 0 && !(e.fadeWhenExploded && t >= 0.98);
      if (e.loose && e.obj.visible) e.obj.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.material.opacity = o.material.userData.baseOpacity * shownOf(e.partId) * joined;
        o.material.transparent = o.material.opacity < 1;
      });
    }
    // A part shown alone floats free of the turntable, which fades with the rest; the case or laptop body still stands on it.
    const standing = !fade.kept || fade.kept === "case" || fade.kept === "chassis" ? 1 : 1 - fade.t;
    const th = theme();
    pedestal.visible = !!th.pedestal && standing > 0;
    blob.visible = !!th.transparent && standing > 0;
    floor.visible = !th.transparent && standing > 0;
    pedMat.transparent = standing < 1;
    pedMat.opacity = standing;
    rimMat.opacity = (th.pedestalRim ?? 0.8) * standing;
    (blob.material as THREE.MeshBasicMaterial).opacity = (th.pool ?? th.shadow ?? 0.3) * standing;
    (floor.material as THREE.MeshStandardMaterial).transparent = standing < 1;
    (floor.material as THREE.MeshStandardMaterial).opacity = standing;
  }
  // Materials of the part that stays, kept whole if another part happens to share one.
  const keptMats = new Set<THREE.Material>();
  function keepPart(id: string | null) {
    fade.kept = id;
    keptMats.clear();
    if (id) for (const e of state.entries) if (e.partId === id) e.obj.traverse((o) => { if (o instanceof THREE.Mesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => keptMats.add(m)); });
  }
  const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

  // ---------- picking ----------
  const ray = new THREE.Raycaster();
  const ptr = new THREE.Vector2();
  let downAt: [number, number] | null = null;
  function pick(ev: { clientX: number; clientY: number }): string | null {
    const r = renderer.domElement.getBoundingClientRect();
    ptr.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    ptr.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(ptr, camera);
    return (firstHit(state.pickables, ray.ray, shown)?.object.userData.part as string | undefined) ?? null;
  }
  /** On screen: neither it nor anything holding it is put away. */
  function shown(o: THREE.Object3D | null) {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }
  renderer.domElement.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
    downAt = null;
    // A part shown alone stays until the page lets it go (its back button or Escape), so a stray click can't close it.
    if (moved > 5 || state.solo) return;
    const id = pick(e);
    select(id);
  });

  // Where the mouse is over the stage, so that once the view stops moving the part under it can be found again. What it
  // points at is looked up once a frame, not for each of the many moves a mouse can send between two.
  let pointer: { clientX: number; clientY: number } | null = null, pointed = false;
  renderer.domElement.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !inMotion) { pointed = true; wake(); } });
  container.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") pointer = { clientX: e.clientX, clientY: e.clientY }; });
  container.addEventListener("pointerleave", () => { pointer = null; pointed = false; });
  function pointAt() {
    pointed = false;
    if (!pointer || inMotion) return;
    const id = pick(pointer);
    renderer.domElement.style.cursor = id ? "pointer" : "grab";
    hoverFromScene(id);
  }
  // While the view moves (a part being framed, the PC pulled apart, a drag), parts and labels slide under a still
  // mouse. Lighting each one it passes makes the highlight jump about, so pointing is ignored until the view stops.
  let inMotion = false;

  /** The view has stopped: light whatever is under the mouse now, a label or a part, or nothing. */
  function settleHover() {
    if (!pointer) return;
    const el = document.elementFromPoint(pointer.clientX, pointer.clientY);
    if (!el || !container.contains(el)) return hoverFromScene(null);
    const label = el.closest<HTMLElement>("[data-part], [data-id]");
    if (label && container.contains(label)) return hoverFromScene(label.dataset.part ?? label.dataset.id ?? null);
    hoverFromScene(el === renderer.domElement ? pick(pointer) : null);
  }

  /** The pointer is over a part, or its label, in the 3D view itself: light it and tell the page, so a list can light its row. */
  function hoverFromScene(id: string | null) {
    if (inMotion || id === state.hovered) return;
    state.hovered = id;
    applyHighlights();
    onHover?.(id);
    invalidate();
  }

  /** Picking a part shows it alone, framed to fill the stage; letting go brings the whole PC back. */
  function select(id: string | null) {
    const was = state.selected;
    state.selected = id && parts()[id] ? id : null;
    state.solo = state.selected;
    if (state.solo && state.solo !== fade.kept) keepPart(state.solo);
    if (state.hovered && state.solo) { state.hovered = null; onHover?.(null); }
    applyExplode(false);
    if (state.selected && state.selected !== was) {
      readFit(); applyFit();
      focusOn(state.selected);
    } else if (!state.selected && was) {
      controls.minDistance = 4;
      frame(state.exploded, false);
      readFit(); applyFit();
    }
    applyHighlights();
    invalidate();
    onSelect?.(state.selected);
  }

  // ---------- labels ----------
  const _a = new THREE.Vector3(), _s = new THREE.Vector3();
  const occluder = new THREE.Ray();
  /** The cards over the view, measured when one changes size and now and then, not every frame. */
  let clear: ReturnType<typeof clearBoxes>, clearStale = true, clearedAt = 0;
  const CLEAR_MS = 500;
  /** How many labels have yet to look again for what's in front of their part, and whose turn it is. */
  let unlooked = 0, turnOf = 0;

  /** Whether something solid is in front of a part's anchor. Undefined when the answer isn't ready yet. */
  function behind(id: string, l: Label) {
    l.anchor.getWorldPosition(_a);
    const far = _a.distanceTo(camera.position) - 0.05;
    occluder.origin.copy(camera.position);
    occluder.direction.copy(_a).sub(camera.position).normalize();
    return blocked(state.pickables, occluder, far, (o) => {
      const m = o.material as THREE.Material;
      return o.userData.part !== id && m.visible && m.opacity >= 0.5 && shown(o);
    });
  }

  function layoutLabels() {
    const all = state.solo ? [] : Object.entries(state.labels);
    if (!stageW || !all.length) unlooked = 0;
    if (!stageW) return;
    const w = stageW, h = stageH;
    // Anchors behind something solid get a hollow dot. Two labels look each frame, in turn, so a turn of the PC never
    // waits for all of them at once.
    for (let n = 0; n < 2 && unlooked > 0 && all.length; n++) {
      const [id, l] = all[turnOf % all.length], hidden = behind(id, l);
      if (hidden === undefined) break;
      l.hidden = hidden; turnOf++; unlooked--;
    }
    const points: LabelPoint[] = [];
    for (const [id, l] of all) {
      l.anchor.getWorldPosition(_a);
      _s.copy(_a).project(camera);
      const x = (_s.x + 1) / 2 * w, y = (1 - _s.y) / 2 * h;
      points.push({ id, x, y, behind: l.hidden, off: _s.z > 1 || x < -0.05 * w || x > 1.05 * w || y < -0.05 * h || y > 1.05 * h });
    }
    // The page's own marks first: they measure the page before they move anything, and the labels only move.
    for (const f of watchers) f(points);
    labels.layout(points, { width: w, height: h, box: modelBox(w, h), hovered: state.hovered, selected: state.selected, foot, clear });
  }
  const watchers = new Set<(points: LabelPoint[]) => void>();
  document.fonts?.ready.then(() => { refreshLabels(); invalidate(); });

  // The PC's outline on screen, from its bounds (kept until the build or the explode changes).
  const _mb = new THREE.Box3();
  let mbKey = "";
  // Cards the page lays over the view (marked data-stage-clear), such as the picked issue, in the view's px. A card that
  // changes size, as when it pages to a longer one, lays the labels out again.
  let clearCards: HTMLElement[] = [];
  const clearRO = new ResizeObserver(() => { clearStale = true; labelsChanged(); });
  function clearBoxes() {
    const cards = [...container.closest(".stage-slot")?.parentElement?.querySelectorAll<HTMLElement>("[data-stage-clear]") ?? []];
    if (cards.length !== clearCards.length || cards.some((c, i) => c !== clearCards[i])) {
      clearRO.disconnect();
      for (const c of cards) clearRO.observe(c);
      clearCards = cards;
    }
    if (!cards.length) return undefined;
    const o = container.getBoundingClientRect();
    return [...cards].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0)
      .map((r) => ({ x0: r.left - o.left, y0: r.top - o.top, x1: r.right - o.left, y1: r.bottom - o.top }));
  }
  function modelBox(w: number, h: number) {
    const k = `${root.uuid}:${state.explodeT.toFixed(3)}`;
    if (k !== mbKey) { _mb.setFromObject(root); mbKey = k; }
    if (_mb.isEmpty()) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k2 = 0; k2 < 8; k2++) {
      _s.set(k2 & 1 ? _mb.max.x : _mb.min.x, k2 & 2 ? _mb.max.y : _mb.min.y, k2 & 4 ? _mb.max.z : _mb.min.z).project(camera);
      const sx = (_s.x + 1) / 2 * w, sy = (1 - _s.y) / 2 * h;
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
    return { x0, y0, x1, y1 };
  }

  // A part's bounds, for framing it.
  const _box = new THREE.Box3(), _part = new THREE.Box3();

  // ---------- loop ----------
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    // Parked off screen between pages it isn't drawn, so it keeps its size: resizing reallocates every buffer, twice per page change.
    if (!w || !h || container.closest(".stage-park")) return;
    clearStale = true;
    // A stage that can't zoom (Home's) is never looked at closely: one and a half pixels per CSS pixel are as sharp
    // there, and a 4K screen draws a little over half the pixels it would at two.
    const ratio = Math.min(window.devicePixelRatio, controls.enableZoom ? 2 : 1.5);
    if (ratio !== fullRatio) { fullRatio = ratio; sizeStale = true; }
    if (w !== stageW || h !== stageH) {
      stageW = w; stageH = h;
      sizeStale = true;
      camera.aspect = w / h;
      camera.fov = fovFor(camera.aspect);
      camera.updateProjectionMatrix();
    }
    readFit();
    applyFit();
    // A part shown alone is framed again for the new size, as when the stage moves from Home onto the part's page.
    if (state.solo) focusOn(state.solo);
    invalidate();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  // A new size empties the canvas, so it's given just before the frame that fills it again. Otherwise the page could
  // show the empty one in between.
  let sizeStale = false, fullRatio = renderer.getPixelRatio();

  // ---------- quality ----------
  /** How much of the full pixel ratio each level draws, and what it never goes below. */
  const LEVELS = [[0.6, 0.75], [0.8, 1], [1, 0]] as const;
  let quality: Quality = 2, heldQuality: Quality | null = null;
  const governor = new QualityGovernor(() => wake());
  /** Takes on the level the frames' times ask for. Anything else a level changes goes here. */
  function applyQuality(level: Quality) {
    quality = level;
    sizeStale = true;
  }
  function applySize() {
    sizeStale = false;
    const [share, least] = LEVELS[quality], ratio = Math.min(fullRatio, Math.max(fullRatio * share, least));
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    renderer.setSize(stageW, stageH, false);
    // Drawn twice as finely where the screen has few pixels to do it with and the card can take it.
    finish.setSize(stageW, stageH, ratio, quality > 0, quality === 2 && ratio <= 1.3 && stageW * stageH * ratio * ratio <= 1.7e6);
  }

  let spin = false;
  const clock = new FrameClock(), sway = new Sway();
  /** How much the view moves by itself: none with nobody there, all of it once they are, easing between the two. */
  const power = new Ramp(0.9);
  /** The same for the sway alone, which also rests while someone has hold of the PC or it's gliding somewhere. */
  const hold = new Ramp(0.9), GRAB_S = 0.15;
  /** The sway starts from the middle again, as the view has been moved since. Held still and let go, it carries on. */
  let swayFresh = true;
  /** How fast the sway turned the view on the last frame, in radians a second. */
  let swaySpeed = 0;
  // Draws only while the stage is on screen and the tab is showing, and then on every frame the screen shows while
  // anything on it moves: the camera, a part's look, the explode, the sway, a fan in view. A quarter second more after
  // each change lets it settle. What moves by itself does so only while the window is in front and someone has used it in
  // the last two minutes (pace3d.ts), and eases to a stop after: a window left open, behind a game or minimised draws
  // nothing. A part shown alone with no fan of its own, such as memory, stops once it has settled, though the PC's
  // other fans are still turning out of sight. With reduced motion, a still stage draws nothing.
  let raf = 0, onScreen = true, tabShown = !document.hidden, built = false, gone = false;
  let settleUntil = 0, relabel = false, drewLast = false;
  // Shadows are cast again only when a part moves or comes and goes: turning the view, or the sway, keeps them, since
  // the light doesn't move with the camera.
  let shadowsStale = true;
  // New readings that came while the stage was parked or hidden, put on its labels once it shows again.
  let readingsStale = false;
  const SETTLE_MS = 250;
  const live = () => built && onScreen && tabShown && !gone;
  const use = watchUse(() => invalidate());
  /** Draws on the next frame, never inside the caller: several changes at once make one frame, and the page paints first. */
  function wake() {
    if (raf || !live()) return;
    if (readingsStale) { readingsStale = false; refreshLabels(); applyHighlights(); }
    raf = requestAnimationFrame(tick);
  }
  function invalidate() {
    settleUntil = performance.now() + SETTLE_MS;
    lookAgain();
    wake();
  }
  /** New readings change only the labels' text, unless heat colors the parts: lay the labels out again without drawing. */
  function labelsChanged() {
    relabel = true;
    wake();
  }
  const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    // Back from the park into a page whose slot happens to be the park's size gets no resize of its own.
    if (onScreen) resize();
    invalidate();
  });
  io?.observe(container);
  const onVisibility = () => { tabShown = !document.hidden; invalidate(); };
  document.addEventListener("visibilitychange", onVisibility);
  const unRestore = redrawOnRestore(renderer, scene, invalidate);
  /** Every label looks again for what's in front of its part. */
  function lookAgain() { unlooked = Object.keys(state.labels).length; }
  /**
   * Turns the fans that can be seen: on a part that's shown, not one put away while another is shown alone. Each follows
   * its reading the way a fan does, taking a moment to change speed. True when any turns.
   */
  function turnFans(dt: number, pace: number) {
    let any = false;
    for (const { rotor, partId } of state.rotors) {
      const rpm = parts()[partId]?.fan ?? 1200;
      if (!shown(rotor)) continue;
      const to = fanSpeed(rpm, rotor.userData.blades ?? 7, 1 / clock.usual);
      const speed = (rotor.userData.speed = rotor.userData.speed === undefined ? to : rotor.userData.speed + (to - rotor.userData.speed) * (1 - Math.exp(-dt / 0.4)));
      if (rpm <= 0 && speed < 0.02) continue;
      any = true;
      rotor.rotation.z -= dt * speed * pace;
    }
    return any;
  }
  let pulseT = 0, warmAt = 0;
  const WARM_MS = 3000;
  let log: MotionLog | null = null;
  /** The one place a frame is drawn. Only the ink look has outlines, and their pass walks the whole PC a second time. */
  function draw() {
    // A part shown alone has no white case round it to light it from every side: it's exposed for itself, as a photo of it would be.
    const real = theme().finish === "real", alone = real && fade.kept && fade.kept !== "case" ? easeInOut(fade.t) : 0;
    renderer.toneMappingExposure = real ? exposure * (1 + ALONE * alone) : 1;
    finish.look.toe = real ? (theme().finishing?.toe ?? 0) * (1 - 0.6 * alone) : 0;
    finish.render(scene, camera, theme().finish === "real" ? undefined : () => outlined.render(scene, camera));
  }
  function tick(now: number) {
    raf = 0;
    if (!live()) { clock.pause(); drewLast = false; return; }
    raf = requestAnimationFrame(tick);
    const began = performance.now();
    const dt = clock.step(now), still = reducedMotion();
    // (A PC just built has shaders to compile and pictures to send over, which says nothing of how it will run.)
    if (drewLast && clock.gap && began > warmAt) governor.frame(clock.gap);
    // Everything read from the page comes before anything written to it, or the page would be laid out twice.
    if (pointed) pointAt();
    if (clearStale || now - clearedAt > CLEAR_MS) {
      const was = clear && JSON.stringify(clear);
      clear = clearBoxes(); clearStale = false; clearedAt = now;
      if ((clear && JSON.stringify(clear)) !== was) relabel = true;
    }
    // (Counted from before the step: the last one has to be drawn too, and with motion off it's the only one.)
    const relit = lighting;
    lighting = !!inside.volume?.step(still ? 1 : dt);
    const target = state.exploded ? 1 : 0;
    const exploding = state.explodeT !== target;
    if (exploding) {
      const step = still ? 1 : dt * 1.6;
      state.explodeT = target > state.explodeT ? Math.min(1, state.explodeT + step) : Math.max(0, state.explodeT - step);
      applyExplode(false);
    }
    // The rest of the PC fades out over the first part of the flight to a picked part, so the part shows well before the
    // camera gets there, and fades back in as it's let go.
    // A part that's open shuts before the rest fades back in.
    const fadeTo = state.solo || openT > 0 ? 1 : 0;
    const fading = fade.t !== fadeTo;
    if (fading) {
      const step = still ? 1 : dt * 5;
      fade.t = fadeTo > fade.t ? Math.min(1, fade.t + step) : Math.max(0, fade.t - step);
      if (fade.t === 0) keepPart(null);
      applyExplode(false);
      applyHighlights();
    }
    // Picking another part straight from this one: the old one has already gone, so it shuts at once.
    if (openId && openId !== fade.kept) { openId = null; openT = 0; applyOpen(); }
    const openTo = state.solo && fade.kept === state.solo && fade.t >= 0.6 ? 1 : 0;
    if (openTo && !openId) openId = state.solo;
    const opening = !!openId && openT !== openTo;
    if (opening) {
      const step = still ? 1 : openTo ? dt * 1.4 : dt * 3;
      openT = openTo > openT ? Math.min(1, openT + step) : Math.max(0, openT - step);
      applyOpen();
      if (openT === 0) openId = null;
    }

    power.step(use.awake(), dt);
    hold.step(spin && !controls.held && !controls.busy, dt, controls.held ? GRAB_S : undefined);
    const pace = still ? 0 : power.v;
    swaySpeed = 0;
    if (pace * hold.v > 0) {
      if (swayFresh) { sway.restart(); swayFresh = false; }
      const by = sway.step(dt, fit?.sway ?? SWAY, pace * hold.v);
      swaySpeed = by / dt;
      controls.turn(by);
    }
    const inputAt = controls.inputAt, moved = controls.update(dt);
    if (shift) {
      shift.x.step(dt, shiftPace); shift.y.step(dt, shiftPace);
      const there = Math.max(shift.x.left(), shift.y.left()) < 0.1;
      setOffset(there ? [shift.x.to, shift.y.to] : [shift.x.x, shift.y.x]);
      if (there) shift = null;
    }
    const fans = pace > 0 && turnFans(dt, pace);
    const pulsing = state.pulses.some((sp) => sp.visible);
    if (pulsing) {
      pulseT += dt * pace;
      const k = still ? 0.8 : 0.65 + Math.sin(pulseT * 2.2) * 0.35;
      for (const sp of state.pulses) (sp.material as THREE.SpriteMaterial).opacity = sp.userData.baseOpacity * k;
    }

    const changing = exploding || fading || opening;
    const wasMoving = inMotion;
    inMotion = controls.busy || changing;
    if (wasMoving && !inMotion) settleHover();
    if (changing) shadowsStale = true;
    const ms = performance.now();
    if (moved || changing || shift) { settleUntil = ms + SETTLE_MS; lookAgain(); }
    if (relit || lighting) settleUntil = ms + SETTLE_MS;
    const settling = ms < settleUntil;
    drewLast = settling || controls.moving || (pace > 0 && (fans || pulsing || hold.v > 0));
    let drawn = ms, done = ms;
    if (drewLast) {
      // The level the frames' times ask for waits until nothing that answers the person is moving.
      const level = heldQuality ?? governor.level;
      if (level !== quality && !inMotion) applyQuality(level);
      if (sizeStale) applySize();
      if (shadowsStale) { renderer.shadowMap.needsUpdate = true; shadowsStale = false; }
      renderer.info.reset();
      draw();
      drawn = done = performance.now();
    } else if (!relabel && !unlooked) {
      cancelAnimationFrame(raf);
      raf = 0;
      clock.pause();
    }
    // Turning fans move no label.
    if (settling || relabel || unlooked) {
      relabel = false;
      layoutLabels();
      done = performance.now();
    }
    log?.add({ at: now, drew: drewLast, angle: azimuth(), update: ms - began, render: drawn - ms, labels: done - drawn, input: moved && inputAt && inputAt !== answered ? drawn - inputAt : 0 });
    answered = inputAt;
  }
  let answered = 0;
  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);

  return {
    // Both passes of a frame, the parts and their outlines, and the shadows when they were cast.
    stats: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
    lookFrom(turn, tilt, nearer) {
      if (!framing) return;
      const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      s.theta += THREE.MathUtils.degToRad(turn); s.phi = THREE.MathUtils.clamp(s.phi - THREE.MathUtils.degToRad(tilt), 0.05, Math.PI * 0.49); s.radius /= nearer;
      controls.place(new THREE.Vector3().setFromSpherical(s).add(controls.target));
      invalidate();
    },
    lit: () => baked && !lighting,
    holdQuality(level) { heldQuality = level; invalidate(); },
    motionStats() { log ??= new MotionLog(); return log.read(); },
    setPC(pc, t) {
      state.pc = pc; state.theme = t; state.selected = null; state.solo = null; controls.minDistance = 4;
      fade.t = 0; fade.kept = null; openT = 0; openId = null;
      readingsStale = false; shadowsStale = true;
      rebuild(); resize(); frame(state.exploded, true);
      built = true;
      warmAt = performance.now() + WARM_MS;
      invalidate();
    },
    update(pc) {
      state.pc = pc;
      const hot = !!pc.parts?.gpu?.warn;
      let glow = false;
      for (const sp of state.pulses) if (sp.visible !== hot) { sp.visible = hot; glow = true; }
      // Parked between pages, behind another window or scrolled away, nobody sees the labels: they take the readings
      // when the stage shows again, not on every one.
      if (!live()) { readingsStale = true; return; }
      const said = refreshLabels();
      // Only the heat view's colours follow the readings, and most readings move none of them.
      const key = state.heat ? heatKey() : "";
      const warmer = key !== shownHeat;
      if (warmer) { shownHeat = key; applyHighlights(); }
      if (warmer || glow) invalidate(); else if (said) labelsChanged();
    },
    setTheme(t) { state.theme = t; if (state.pc) { shadowsStale = true; rebuild(); } invalidate(); },
    // The page may ask for different room while exploded (Home does), so the fit is read again; the glide goes to it.
    setExploded(v) { state.exploded = v; applyHighlights(); frame(v, false); readFit(); applyFit(); invalidate(); },
    setHeat(v) { state.heat = v; shownHeat = v ? heatKey() : ""; applyHighlights(); invalidate(); },
    select,
    hover(id) {
      const next = id && parts()[id] ? id : null;
      if (next === state.hovered) return;
      state.hovered = next;
      applyHighlights();
      invalidate();
    },
    resetView() { if (state.solo) focusOn(state.solo); else frame(state.exploded, false); invalidate(); },
    // A stage that can't zoom (Home's) can't be moved either: it only turns.
    setZoomable(v) {
      if (v === controls.enableZoom) return;
      controls.enableZoom = v; controls.enablePan = v;
      resize();
    },
    setSpin(v) {
      if (v === spin) return;
      spin = v;
      invalidate();
    },
    setTempUnit(unit) { state.tempUnit = unit; refreshLabels(); invalidate(); },
    mark(id) {
      const next = id && parts()[id] ? id : null;
      if (next === state.marked) return;
      state.marked = next;
      applyHighlights();
      invalidate();
    },
    watch(f) {
      watchers.add(f);
      labelsChanged();
      return () => { watchers.delete(f); };
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      clearRO.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      unRestore();
      use.dispose();
      stopSorting();
      stopDragWatch();
      controls.dispose();
      labels.dispose();
      baker.stop();
      inside.volume?.dispose();
      finish.dispose();
      freeTree(scene);
      for (const t of keep) t.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      layer.remove();
    },
  };
}
