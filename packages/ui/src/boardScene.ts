// 3D view of one motherboard, built from its layout (BoardShape in core build.ts) with the same realistic
// board the tower uses (board3d.ts). Picking a kind ("Fan headers") or one header lights it up and steps the
// rest of the board back; labels hang off each lit item the way the PC view's labels do. One header with
// named pins also gets a pin map beside the board: the pins as they sit, colored by what plugs in, and the
// same colors on the pins in 3D so the two can be matched at a glance.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { endDragsOnRelease } from "./dragEnd";
import type { BoardItem, BoardShape } from "@rig/core";
import { makeBoard, pinNumber, type BoardNode } from "./board3d";
import { canvasTex, isSharedTexture, rbox, realMaterial, type Kit } from "./parts3d";
import { reducedMotion } from "./appearance";
import { makeTable, type TableTones } from "./table3d";
import { bakeRoom, redrawOnRestore } from "./room3d";
import { createSceneLabels, type LabelItem, type LabelPoint } from "./sceneLabels";

export { pinNumber } from "./board3d";

/** What the pointer is over on the board: an item, and one of its pins when it's over a pin. */
export interface BoardHover { id: string; pin?: number; x: number; y: number }

export interface BoardScene {
  /** Light up every item of a kind, one item by id, or nothing, and move the camera to it. */
  highlight(sel: { kind?: BoardItem["kind"]; id?: string } | null): void;
  /** A soft light on some items without moving the camera, as when the pointer is over their row in a list. */
  hover(ids: string[]): void;
  /** Back to the whole board. */
  reset(): void;
  /** Marks slots in use (a filled frame), in use below full speed (filled in the heat color) and free (an outline). Slots left out get no mark. */
  setUsage(states: Record<string, "used" | "free" | "slow">): void;
  /** Warms heatsinks and the socket by how near each runs to its limit, 0 (cool, no tint) to 1. Items left out cool off. */
  setHeat(spots: { items: string[]; level: number }[]): void;
  /** Draws where a new part would go: a see-through outline of it standing in each of these slots, or nothing with null. */
  setPlan(ids: string[] | null): void;
  dispose(): void;
  /** Triangles and draw calls in the last frame, for the size and speed checks. */
  stats(): { triangles: number; calls: number; ms: number; frames: number };
  /** Draws the power cables from the supply to their plugs (the cable guide), or takes them away with null. */
  setCables(cables: CableDraw[] | null): void;
  /** Lights one cable and fades the rest, or lights them all again. */
  hoverCable(id: string | null): void;
  /** Moves the camera to one cable's plug. */
  focusCable(id: string): void;
}

/** One power cable for the board to draw: the board item it plugs into, or null for the graphics card. */
export interface CableDraw {
  id: string;
  /** Its number in the order to plug them in. */
  step: number;
  title: string;
  /** Printed name of the plug on the board, or the plug's kind ("16-pin"). */
  code?: string;
  to: string | null;
  optional?: boolean;
  /** The graphics card's size in mm, for the card's outline and where its plug sits. */
  card?: { length: number; height: number; thick: number };
}

/** One pin of one header, by its index in grid order. */
interface PinAt { node: BoardNode; i: number }

export { cableColor, IN_USE, pinGroups, pinInk, pinNote, soft, type PinGroup } from "./boardPins";
import { cableColor, IN_USE, pinGroups, pinInk, pinNote, soft, type PinGroup } from "./boardPins";

/** How far from a pin (in scene units, 1 = 100 mm) the pointer still counts as on it. */
const PIN_REACH = 0.02;
const reduced = () => { try { return reducedMotion(); } catch { return false; } };
/**
 * A close-up taking over from the 3D PC (the board here, the graphics card in gpuScene.ts) starts a little further
 * out than its resting view and glides in, carrying on the PC's own flight to the part as it fades in over it.
 */
export const INTRO_FROM = 1.35, INTRO_DELAY = 0, INTRO_MS = 900;

/** The items worth naming when nothing is picked. */
const landmarks = ["socket", "dimm-1", "pcie1", "m2-1", "atx24", "eps", "fp"];

/** A soft rounded glow, drawn once and tinted per use. */
const glowTex = () => canvasTex("board-glow", 256, 256, (g) => {
  g.filter = "blur(18px)";
  g.fillStyle = "#fff";
  g.beginPath(); g.roundRect(44, 44, 168, 168, 26); g.fill();
});
/** The board's own soft shadow on the surface under it. */
const shadowTex = () => canvasTex("board-shadow", 256, 256, (g) => {
  g.filter = "blur(22px)";
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.beginPath(); g.roundRect(40, 40, 176, 176, 12); g.fill();
});

export function createBoardScene(
  container: HTMLElement,
  board: BoardShape,
  opts: {
    accent?: string;
    /** The tabletop's two tones; without them the board floats on the page. */
    table?: TableTones;
    onPick?: (id: string | null) => void;
    /** The item (and pin) under the pointer, with the pointer's place in the view, or null when it leaves the board. */
    onHover?: (h: BoardHover | null) => void;
    /** Opens zooming in from further out, as the close-up takes over from the 3D PC. */
    intro?: boolean;
    /** Name a few landmarks (socket, memory, power) while nothing is picked. Off where pointing at a part says what it is. */
    landmarks?: boolean;
    /** The app's heat color: what a part near its limit warms to, and the mark on a slot running below full speed. */
    hot?: string;
    /** The processor in the socket, as Windows names it. */
    cpu?: string;
  } = {},
): BoardScene {
  const accent = new THREE.Color(opts.accent ?? "#8A8F98");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  // Asking the driver for each shader's error log makes the page wait for the shader to finish compiling; only worth it while developing.
  renderer.debug.checkShaderErrors = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Nothing on the board moves but the cables, so the shadows are drawn again only when cables come or go, not on every frame.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  if (getComputedStyle(container).position === "static") container.style.position = "relative";
  container.appendChild(renderer.domElement);
  const layer = document.createElement("div");
  layer.className = "scene-labels board-labels";
  container.appendChild(layer);
  // Callouts beside the board, as in the PC view (sceneLabels.ts).
  const callouts = createSceneLabels(layer, {
    onPick: (id) => { highlight({ id }); opts.onPick?.(id); },
    onHover: (id) => { hovered = id; invalidate(); },
  });
  let hovered: string | null = null, roomKey = "";
  // The cable guide's numbers, one at each cable's plug, in the cable's own color. The list beside the board says what each is.
  const tags = document.createElement("div");
  tags.className = "cable-tags";
  container.appendChild(tags);
  const card = document.createElement("div");
  card.className = "pinout";
  card.hidden = true;
  container.appendChild(card);

  const scene = new THREE.Scene();
  scene.environment = bakeRoom(renderer);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a968c, 0.55));
  const key = new THREE.DirectionalLight(0xfff8ef, 1.8);
  key.position.set(-4.5, 5, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const sc = key.shadow.camera;
  sc.left = -2.2; sc.right = 2.2; sc.top = 2.2; sc.bottom = -2.2; sc.near = 0.5; sc.far = 15;
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xe8eefc, 0.5);
  rim.position.set(4, 2, -3);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.02, 60);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  // The same buttons as the 3D PC: drag turns, right-drag (or Shift-drag) slides the board across the view, scroll zooms.
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = 0.12;
  controls.maxDistance = 12;
  // A drag ends when the button comes up, even outside the window where WebView2 can lose the release.
  const stopDragWatch = endDragsOnRelease(renderer.domElement);

  // ---------- the board ----------
  const kit: Kit = { M: (c, o) => realMaterial(c, o), accent: `#${accent.getHexString()}` };
  const built = makeBoard(kit, board, { pins: true, ppm: 8, cpu: opts.cpu });
  const BW = board.w / 100, BH = board.h / 100;
  const root = new THREE.Group();
  root.rotation.x = -0.42; // tilted back, like a board lying on a desk in front of you
  scene.add(root);
  built.group.position.set(-BW / 2, BH / 2, 0);
  root.add(built.group);
  built.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.receiveShadow = true;
    if (o !== built.pcb && o.geometry.type !== "PlaneGeometry") o.castShadow = true;
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(BW * 1.45, BH * 1.45), new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false, opacity: 0.55 }));
  shadow.position.set(0.04, -0.06, -0.12);
  root.add(shadow);
  // The desk the board lies on, just under its shadow, a little larger than the board, its front edge toward you.
  const table = makeTable("z");
  table.mesh.scale.set(BW * 1.32, BH * 1.26, 0.05);
  table.mesh.position.set(0.02, -0.04, -0.12 - 0.025 - 0.001);
  table.setTones(opts.table);
  root.add(table.mesh);

  // The socket and heatsinks warm on their own, so each takes materials no other part of the board shares.
  const warmable = (n: BoardNode) => n.item.kind === "socket" || n.item.kind === "heatsink" || n.item.kind === "chipset";
  for (const n of built.nodes) {
    if (!warmable(n)) continue;
    const own = new Map<THREE.Material, THREE.Material>();
    n.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
      const m = o.material as THREE.Material;
      if (!own.has(m)) own.set(m, m.clone());
      o.material = own.get(m)!;
    });
  }

  // Everything the dimming touches, with its own color to come back to
  const nodes = built.nodes;
  const baseColor = new Map<THREE.Material, THREE.Color>();
  const remember = (m: THREE.Material) => { if ("color" in m && !baseColor.has(m)) baseColor.set(m, (m as THREE.MeshStandardMaterial).color.clone()); };
  built.group.traverse((o) => { if (o instanceof THREE.Mesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(remember); });
  const nodeMats = new Map<BoardNode, Set<THREE.Material>>();
  for (const n of nodes) {
    const set = new Set<THREE.Material>();
    n.group.traverse((o) => { if (o instanceof THREE.Mesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => set.add(m)); });
    nodeMats.set(n, set);
  }

  // ---------- highlight ----------
  let focus: BoardNode[] = [];
  let pinCells: HTMLElement[] = [];
  const halos: THREE.Mesh[] = [];
  const pinMats: THREE.MeshStandardMaterial[] = [];
  let painted: BoardNode | null = null;
  interface Label { id: string; at: THREE.Object3D }
  let labels: Label[] = [];
  const target = new THREE.Vector3(), camGoal = new THREE.Vector3();
  // The camera glides to a new view over a fixed time, so a slow computer gets there as soon as a fast one.
  const fromPos = new THREE.Vector3(), fromTarget = new THREE.Vector3();
  let tweenStart = -1, tweenMs = 650;
  let offsetFor: "right" | "bottom" | null = null;

  function clearFocus() {
    halos.forEach(freeMesh);
    halos.length = 0;
    painted?.pins?.unpaint();
    painted = null;
    renderer.shadowMap.needsUpdate = true;
    for (const m of pinMats) m.dispose();
    pinMats.length = 0;
    for (const l of labels) l.at.removeFromParent();
    labels = [];
    card.hidden = true;
    card.replaceChildren();
    pinCells = [];
    offsetFor = null; roomKey = "";
  }

  function addLabel(n: BoardNode) {
    const at = new THREE.Object3D();
    at.position.set(0, 0, n.top + 0.01);
    n.group.add(at);
    labels.push({ id: n.item.id, at });
  }

  function makeHalo(n: BoardNode, opacity: number) {
    const w = n.item.w / 100, h = n.item.h / 100;
    const pad = Math.max(0.035, Math.min(w, h) * 0.25);
    const m = new THREE.MeshBasicMaterial({ map: glowTex(), color: accent, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry((w + pad * 2) * 1.4, (h + pad * 2) * 1.4), m);
    halo.position.z = 0.0015;
    halo.renderOrder = 1;
    n.group.add(halo);
    return halo;
  }
  function addHalo(n: BoardNode) { halos.push(makeHalo(n, 0.62)); }

  // ---------- in use / free ----------
  // A filled frame around each slot in use and a thin outline around each free one, so the board reads like the Slots tab.
  let usageMarks: THREE.Mesh[] = [], usageKey = "";
  const USED = new THREE.Color(IN_USE); // filled, as .board-key and the Slots tab fill a cell in use
  const rounded = (w: number, h: number, r: number, path: THREE.Path = new THREE.Shape()) => {
    const x = -w / 2, y = -h / 2;
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    path.moveTo(x + r, y);
    path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r);
    path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r);
    path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y);
    return path;
  };
  const SLOW = new THREE.Color(opts.hot ?? "#d9822b");
  function setUsage(states: Record<string, "used" | "free" | "slow">) {
    const key = Object.keys(states).sort().map((k) => `${k}=${states[k]}`).join("|");
    if (key === usageKey) return;
    usageKey = key;
    usageMarks.forEach(freeMesh);
    usageMarks = [];
    for (const n of nodes) {
      const state = states[n.item.id];
      if (!state) continue;
      const used = state !== "free", pad = 0.012, t = used ? 0.011 : 0.007, r = 0.014;
      const w = n.item.w / 100 + pad * 2, h = n.item.h / 100 + pad * 2;
      const frame = rounded(w, h, r) as THREE.Shape;
      frame.holes.push(rounded(w - t * 2, h - t * 2, r - t, new THREE.Path()));
      const parts: [THREE.Shape, number][] = [[frame, used ? 1 : 0.45]];
      if (used) parts.push([rounded(w - t * 2, h - t * 2, r - t) as THREE.Shape, 0.55]);
      for (const [shape, opacity] of parts) {
        const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 6), new THREE.MeshBasicMaterial({ color: state === "slow" ? SLOW : used ? USED : 0xffffff, transparent: true, opacity, depthWrite: false, toneMapped: false }));
        m.position.z = n.top + 0.002;
        m.renderOrder = 2;
        n.group.add(m);
        usageMarks.push(m);
      }
    }
    invalidate();
  }

  // ---------- heat ----------
  // Cool parts look as they are. A part past about 60% of its limit takes on a warm glow that deepens toward its limit,
  // in eighths, so readings that wobble a degree don't draw the board again.
  const hot = new THREE.Color(opts.hot ?? "#d9822b");
  let heatKey = "";
  let heatLevels = new Map<string, number>();
  let lit = new Set<BoardNode>();
  function setHeat(spots: { items: string[]; level: number }[]) {
    const level = new Map<string, number>();
    for (const s of spots) for (const id of s.items) level.set(id, Math.round(Math.min(1, Math.max(0, s.level)) * 8) / 8);
    const key = [...level].filter(([, k]) => k > 0).map(([id, k]) => `${id}=${k}`).sort().join("|");
    if (key === heatKey) return;
    heatKey = key;
    heatLevels = level;
    for (const n of nodes) if (warmable(n)) paint(n);
    invalidate();
  }
  // A warmable part's own color: the accent while it's pointed at (a glow beside a tall part hides under its body, and
  // one over its metal washes out), else its warmth, else as it was made.
  function paint(n: BoardNode) {
    const k = heatLevels.get(n.item.id) ?? 0;
    for (const mat of nodeMats.get(n) ?? []) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const was = (mat.userData.unheated ??= { color: mat.emissive.clone(), i: mat.emissiveIntensity }) as { color: THREE.Color; i: number };
      if (lit.has(n)) { mat.emissive.copy(accent); mat.emissiveIntensity = 0.55; }
      else if (k > 0) { mat.emissive.copy(hot); mat.emissiveIntensity = 0.06 + 0.42 * k; }
      else { mat.emissive.copy(was.color); mat.emissiveIntensity = was.i; }
    }
  }

  // ---------- upgrade preview ----------
  // The new part as a see-through outline in its slot, in the highlight's color: a stick standing up, a drive lying
  // flat, a card standing in its slot. Ports get only the frame, since what plugs in sits elsewhere in the case.
  let planMarks: THREE.Object3D[] = [], planKey = "";
  const ghostHeight: Partial<Record<BoardItem["kind"], number>> = { dimm: 0.31, m2: 0.014, pcie: 0.12 };
  function setPlan(ids: string[] | null) {
    const key = ids?.join("|") ?? "";
    if (key === planKey) return;
    planKey = key;
    for (const o of planMarks) {
      o.removeFromParent();
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    }
    planMarks = [];
    for (const n of nodes) {
      if (!ids?.includes(n.item.id)) continue;
      const w = n.item.w / 100, h = n.item.h / 100, pad = 0.012, t = 0.009, r = 0.014;
      const frame = rounded(w + pad * 2, h + pad * 2, r) as THREE.Shape;
      frame.holes.push(rounded(w + pad * 2 - t * 2, h + pad * 2 - t * 2, r - t, new THREE.Path()));
      const ring = new THREE.Mesh(new THREE.ShapeGeometry(frame, 6), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
      ring.position.z = n.top + 0.003;
      ring.renderOrder = 3;
      n.group.add(ring);
      planMarks.push(ring);
      const tall = ghostHeight[n.item.kind];
      if (!tall) continue;
      // A card stands as a thin board along its slot; a stick and a drive keep their slot's footprint.
      const depth = n.item.kind === "pcie" ? Math.min(h, 0.05) : h;
      const box = new THREE.BoxGeometry(w, depth, tall);
      const body = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.14, depthWrite: false, toneMapped: false }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.75, toneMapped: false }));
      for (const o of [body, edges]) {
        o.position.z = n.top + 0.004 + tall / 2;
        o.renderOrder = 3;
        n.group.add(o);
        planMarks.push(o);
      }
    }
    invalidate();
  }

  // ---------- hover ----------
  // A softer glow than a pick, and the pin under the pointer stands up a little.
  let hoverHalos: THREE.Mesh[] = [], hoverKey = "";
  let hoverPin: PinAt | null = null;
  function freeMesh(h: THREE.Mesh) {
    h.removeFromParent();
    h.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
  function hover(ids: string[]) {
    const key = ids.join("|");
    if (key === hoverKey) return;
    hoverKey = key;
    hoverHalos.forEach(freeMesh);
    hoverHalos = nodes.filter((n) => ids.includes(n.item.id) && !focus.includes(n)).map((n) => makeHalo(n, 0.55));
    const was = lit;
    lit = new Set(nodes.filter((n) => warmable(n) && ids.includes(n.item.id)));
    for (const n of new Set([...was, ...lit])) paint(n);
    invalidate();
  }
  function hoverPinAt(pin: PinAt | null) {
    if (pin?.node === hoverPin?.node && pin?.i === hoverPin?.i) return;
    if (hoverPin && !hoverPin.node.pins!.isLit(hoverPin.i)) hoverPin.node.pins!.setScale(hoverPin.i, 1, 1, 1);
    hoverPin = pin;
    if (pin) pin.node.pins!.setScale(pin.i, 1.5, 1.5, 1.2);
    // The pins are the only parts that grow and shrink, so their shadows are cast again with them.
    renderer.shadowMap.needsUpdate = true;
    // The same pin on the pin map, when the map is for this header.
    const mapped = pin && focus.length === 1 && focus[0] === pin.node ? pin.i : -1;
    pinCells.forEach((c, i) => c.classList.toggle("is-hover", i === mapped));
    invalidate();
  }

  /**
   * The pin map for one header: its pins as they sit on the board, each run of pins named right beside it, above the
   * top row and below the bottom one (or to the right of a header that stands on end). Signed pins show + and −.
   * A header with more than two rows of named pins keeps a list under the map instead.
   */
  function showCard(n: BoardNode, groups: PinGroup[]) {
    const it = n.item, p = it.pins!;
    const head = document.createElement("div");
    head.className = "po-head";
    head.innerHTML = `<span class="po-name"></span><span class="po-label"></span>`;
    head.children[0].textContent = it.name;
    head.children[1].textContent = it.label;
    const grid = document.createElement("div");
    grid.className = "po-grid";
    const groupOf = new Map<number, PinGroup>(), signOf = new Map<number, string>();
    for (const g of groups) for (const q of g.pins) { groupOf.set(q.index, g); signOf.set(q.index, q.sign); }
    const onEnd = p.cols === 1 && p.rows > 1;
    const labeled = groups.length > 0 && (p.rows <= 2 || onEnd);
    const top = labeled && !onEnd && p.rows === 2 ? 1 : 0; // a label row above the pins
    grid.style.gridTemplateColumns = onEnd && labeled ? "var(--po-pin) auto" : `repeat(${p.cols}, var(--po-pin))`;
    if (labeled) grid.classList.add("is-labeled");
    const cells: HTMLElement[] = [];
    for (let i = 0; i < p.cols * p.rows; i++) {
      const c = document.createElement("span");
      c.className = "po-pin";
      c.style.gridRow = String(Math.floor(i / p.cols) + 1 + top);
      c.style.gridColumn = String((i % p.cols) + 1);
      if ((p.missing ?? []).includes(i)) c.classList.add("is-empty");
      else {
        const g = groupOf.get(i), sign = signOf.get(i);
        c.textContent = labeled && sign ? sign : String(pinNumber(it, i));
        if (g) { c.style.setProperty("--c", g.color); c.style.color = pinInk(g.color); } else c.classList.add("is-unused");
        if (pinNumber(it, i) === 1) c.classList.add("is-first");
      }
      cells.push(c);
      grid.append(c);
    }
    const mark = (g: PinGroup, on: boolean) => {
      for (const q of g.pins) {
        cells[q.index].classList.toggle("is-lit", on);
        if (n.pins) { n.pins.setLit(q.index, on); n.pins.setScale(q.index, on ? 1.35 : 1, on ? 1.35 : 1, on ? 1.12 : 1); }
      }
      grid.classList.toggle("has-lit", on);
      renderer.shadowMap.needsUpdate = true;
      invalidate();
    };
    const tag = (g: PinGroup) => {
      const el = document.createElement("span");
      el.className = "po-tag";
      el.style.setProperty("--c", g.color);
      el.textContent = g.name;
      el.addEventListener("pointerenter", () => mark(g, true));
      el.addEventListener("pointerleave", () => mark(g, false));
      return el;
    };
    if (labeled && onEnd) {
      // One name per run of pins, beside them.
      for (let r = 0; r < p.rows; ) {
        const g = groupOf.get(r);
        let end = r + 1;
        while (g && end < p.rows && groupOf.get(end) === g) end++;
        if (g) { const el = tag(g); el.classList.add("is-side"); el.style.gridRow = `${r + 1} / ${end + 1}`; el.style.gridColumn = "2"; grid.append(el); }
        r = end;
      }
    } else if (labeled) {
      // Runs of same-named pins along the top row get their name above, along the bottom row below.
      const rows = p.rows === 2 ? [0, 1] : [0];
      for (const row of rows) {
        const above = p.rows === 2 && row === 0;
        for (let col = 0; col < p.cols; ) {
          const g = groupOf.get(row * p.cols + col);
          let end = col + 1;
          while (g && end < p.cols && groupOf.get(row * p.cols + end) === g) end++;
          if (g) {
            const el = tag(g);
            el.classList.add(above ? "is-above" : "is-below");
            if (end - col === 1) el.classList.add(col === 0 ? "is-start" : col === p.cols - 1 ? "is-end" : "is-one");
            el.style.gridRow = String(above ? 1 : p.rows + 1 + top);
            el.style.gridColumn = `${col + 1} / ${end + 1}`;
            grid.append(el);
          }
          col = end;
        }
      }
    }
    // Pins only the manual names get no grid: numbers Rig can't vouch for would only mislead.
    const parts: HTMLElement[] = p.from === "manual" ? [head] : [head, grid];
    if (!labeled && groups.length) {
      const legend = document.createElement("ul");
      legend.className = "po-legend";
      for (const g of groups) {
        const li = document.createElement("li");
        li.style.setProperty("--c", g.color);
        li.innerHTML = `<i></i><b></b><span></span>`;
        li.children[1].textContent = g.name;
        li.children[2].textContent = g.pins.map((q) => `${q.number}${q.sign ? ` ${q.sign}` : ""}`).join(", ");
        li.addEventListener("pointerenter", () => mark(g, true));
        li.addEventListener("pointerleave", () => mark(g, false));
        legend.append(li);
      }
      parts.push(legend);
    }
    const note = document.createElement("p");
    note.className = "po-note";
    note.textContent = pinNote(it, groups);
    card.append(...parts, note);
    card.hidden = false;
    cells.forEach((c, i) => { c.dataset.pin = String(i); });
    pinCells = cells;
  }

  function highlight(sel: { kind?: BoardItem["kind"]; id?: string } | null) {
    clearFocus();
    if (sel) cableFocus = null;
    focus = sel ? nodes.filter((n) => (sel.id ? n.item.id === sel.id : n.item.kind === sel.kind)) : [];
    const dim = focus.length > 0;
    // With the cables drawn, the board steps back so they stand out, and their plugs stay lit.
    const keep = dim ? focus : cables.flatMap((c) => c.lit);
    for (const [m, c] of baseColor) { const sm = m as THREE.MeshStandardMaterial; sm.color.copy(c); sm.envMapIntensity = sm.userData.envI ??= sm.envMapIntensity; }
    if (keep.length) {
      // Step the rest back: the board darker, every other part darker still
      const lit = new Set<THREE.Material>();
      for (const n of keep) for (const m of nodeMats.get(n)!) lit.add(m);
      for (const [m, c] of baseColor) if (!lit.has(m)) { const sm = m as THREE.MeshStandardMaterial; sm.color.copy(c).multiplyScalar(0.34); sm.envMapIntensity = sm.userData.envI * 0.3; }
    }
    for (const n of focus) addHalo(n);
    const one = focus.length === 1 ? focus[0] : null;
    const groups = one ? pinGroups(one.item) : [];
    // A header whose pins only the manual names still gets its map, to say so where the reader is looking.
    const mapped = !!one && (groups.length > 0 || one.item.pins?.from === "manual");
    if (one && mapped) {
      const runs = groups.map((g) => {
        const m = realMaterial(g.color, { metal: 0.35, rough: 0.32, emissive: g.color, ei: 0.28 });
        pinMats.push(m);
        return { pins: g.pins.map((q) => q.index), material: m };
      });
      if (one.pins && runs.length) { one.pins.paint(runs); painted = one; }
      showCard(one, groups);
    }
    // Labels: every lit item, or a few landmarks when nothing is picked. A header with a pin map is named by the map.
    const named = dim ? focus.filter((n) => !(n === one && mapped)) : opts.landmarks === false || cables.length ? [] : nodes.filter((n) => landmarks.includes(n.item.id));
    const items: LabelItem[] = [];
    for (const n of named) {
      const it = n.item;
      const plain = it.id === "dimm-1" && !dim ? "Memory slots" : it.label;
      const code = it.id === "dimm-1" && !dim ? "" : it.name && !/^Rear I\/O$/.test(it.name) ? it.name : "";
      addLabel(n);
      items.push({ id: it.id, title: plain, code: code || undefined });
    }
    callouts.setItems(items);
    layer.hidden = items.length === 0;
    const was = hoverKey; hoverKey = "\0";
    hover(was ? was.split("|") : []);
    frame();
    fromPos.copy(camera.position); fromTarget.copy(controls.target);
    tweenStart = performance.now(); tweenMs = 650;
    invalidate();
  }

  // Where the camera goes: the whole board, or the lit items, framed with room for the pin map.
  function frame() {
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const one = !focus.length && cableFocus ? cables.find((c) => c.draw.id === cableFocus) : undefined;
    if (focus.length) for (const n of focus) box.expandByObject(n.group);
    else if (one) { for (const o of one.near) box.expandByObject(o); one.start.getWorldPosition(c1); box.expandByPoint(c1); }
    else {
      box.setFromObject(built.pcb);
      // The cables come in past the board's edges: keep where each comes in in view, but not the card's height.
      for (const c of cables) { c.start.getWorldPosition(c1); box.expandByPoint(c1); }
    }
    box.getCenter(target);
    // One small header near an edge: lean the view a little toward the board's middle so it shows where on the board it is
    // One header: close enough to count its pins. A slot or anything bigger: framed whole.
    const close = focus.length > 0 || !!one;
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, focus.length === 1 ? (focus[0].item.pins ? 0.16 : 0.3) : one ? 0.55 : 0.3);
    const fit = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * (close ? 1.25 : 0.98);
    const dir = new THREE.Vector3(0.08, close ? 0.5 : 0.32, 1).normalize();
    // The callout columns, or a phone's list, take room beside the board: fit the board in what's left.
    const room = w && labels.length ? callouts.room(w) : null;
    const uw = Math.max(1, w - (room ? room.l + room.r : 0)), uh = Math.max(1, h - (room ? room.t + room.b : 0));
    const squeeze = room ? (h / uh) / Math.min(1, uw / uh) * Math.min(1, camera.aspect) : 1;
    camGoal.copy(target).addScaledVector(dir, Math.max(fit * squeeze / Math.min(1, camera.aspect), controls.minDistance + 0.05));
  }

  // ---------- cables ----------
  // The cable guide: each power cable comes through the case's cable hole nearest its plug (where most cases have one)
  // and ends in a plug sitting on its connector. The graphics card isn't part of the board, so it shows as an outline
  // standing in its slot, with its power plug on its top edge where most cards have it.
  interface CableNode {
    draw: CableDraw;
    to: BoardNode | null;
    /** Plugs that stay lit while the board steps back. */
    lit: BoardNode[];
    plug: THREE.Object3D;
    /** What the camera frames for this cable: its plug and what it plugs into. */
    near: THREE.Object3D[];
    start: THREE.Object3D;
    end: THREE.Vector3;
    mats: THREE.Material[];
    tag: HTMLButtonElement;
  }
  let cables: CableNode[] = [], cableKey = "", cableRoot: THREE.Group | null = null, cableFocus: string | null = null, cableLit: string | null = null;
  const PLUG = 0.14; // a plug's height above its connector, 14 mm
  const noPick = (o: THREE.Object3D) => { o.raycast = () => {}; return o; };

  function freeCables() {
    cableRoot?.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    cableRoot?.removeFromParent();
    cableRoot = null;
    renderer.shadowMap.needsUpdate = true;
    cables = [];
    tags.replaceChildren();
  }

  function setCables(list: CableDraw[] | null) {
    const key = JSON.stringify(list);
    if (key === cableKey) return;
    cableKey = key;
    freeCables();
    cableFocus = null; cableLit = null;
    if (list?.length) {
      cableRoot = new THREE.Group();
      built.group.add(cableRoot);
      for (const d of list) {
        const c = makeCable(d);
        if (c) cables.push(c);
      }
    }
    labels = []; // the old anchors went with the old cables
    highlight(null);
  }

  // A dark slot in the tray where a cable comes through, facing the viewer.
  function grommet(at: THREE.Vector3, w: number, h: number, mats: THREE.Material[]) {
    const m = new THREE.MeshStandardMaterial({ color: "#0d0e10", roughness: 0.8 });
    mats.push(m);
    const g = new THREE.Mesh(new THREE.ShapeGeometry(rounded(w, h, Math.min(w, h) / 2) as THREE.Shape, 6), m);
    g.position.copy(at).setZ(at.z - 0.004);
    return noPick(g);
  }

  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  /**
   * A power cable as it is: a wire per pin, each about 3.5 mm thick, side by side in the plug's rows, running together
   * along the route. The rows keep facing the same way as the cable bends, so the cable stays a flat bundle.
   */
  function wires(curve: THREE.Curve<THREE.Vector3>, [long, short, axis]: [number, number, THREE.Vector3], [cols, rows]: [number, number], mat: THREE.Material) {
    const STEPS = 72, pitch = Math.min(long / cols, short / rows, 0.045), r = Math.min(0.018, pitch * 0.42);
    const centre = curve.getSpacedPoints(STEPS), across = new THREE.Vector3(), side = new THREE.Vector3(), t = new THREE.Vector3();
    const lines = Array.from({ length: cols * rows }, () => [] as THREE.Vector3[]);
    centre.forEach((c, i) => {
      curve.getTangentAt(i / STEPS, t);
      across.copy(axis).addScaledVector(t, -axis.dot(t)).normalize();
      side.crossVectors(t, across);
      for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
        lines[a * rows + b]!.push(c.clone().addScaledVector(across, (a - (cols - 1) / 2) * pitch).addScaledVector(side, (b - (rows - 1) / 2) * pitch));
      }
    });
    return lines.map((pts) => {
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), STEPS, r, 6, false), mat);
      m.castShadow = true;
      return noPick(m);
    });
  }

  function makeCable(d: CableDraw): CableNode | null {
    const color = cableColor[d.id] ?? soft.grey;
    const mats: THREE.Material[] = [];
    const group = new THREE.Group();
    const sleeve = realMaterial(color, { metal: 0.05, rough: 0.62 });
    const housing = realMaterial("#1c1d20", { metal: 0.05, rough: 0.5 });
    const band = realMaterial(color, { metal: 0.05, rough: 0.5 });
    mats.push(sleeve, housing, band);
    let to: BoardNode | null = null, end: THREE.Vector3, route: THREE.Vector3[], hole: [number, number];
    // The plug's footprint (long side, short side, and which way the long side runs) and its pins, so the wires land on them.
    let foot: [number, number, THREE.Vector3], pins: [number, number];
    const lit: BoardNode[] = [];
    let plug: THREE.Object3D;
    const near: THREE.Object3D[] = [];
    if (d.to) {
      to = nodes.find((n) => n.item.id === d.to) ?? null;
      if (!to) return null;
      lit.push(to);
      near.push(to.group);
      const p = to.group.position, w = to.item.w / 100, h = to.item.h / 100, top = to.top;
      end = new THREE.Vector3(p.x, p.y, top + PLUG);
      plug = rbox(w + 0.012, h + 0.012, PLUG, housing, p.x, p.y, top + PLUG / 2, 0.006);
      group.add(plug, rbox(w + 0.016, h + 0.016, 0.03, band, p.x, p.y, top + PLUG - 0.018, 0.004));
      const n = to.item.pins ? [Math.max(to.item.pins.cols, to.item.pins.rows), Math.min(to.item.pins.cols, to.item.pins.rows)] : d.id === "atx24" ? [12, 2] : [4, 2];
      foot = [Math.max(w, h), Math.min(w, h), w >= h ? X : Y];
      pins = [n[0]!, n[1]!];
      if (d.id === "atx24") {
        // Through the hole beside the board's front edge
        const g = new THREE.Vector3(BW + 0.22, p.y - 0.05, -0.06);
        route = [g, new THREE.Vector3(BW + 0.2, p.y - 0.02, 0.16), new THREE.Vector3(p.x + 0.06, p.y, top + PLUG + 0.24), end];
        hole = [0.13, 0.24];
      } else {
        // Through the hole above the board's top rear corner
        const g = new THREE.Vector3(p.x - 0.04, 0.17, -0.06);
        route = [g, new THREE.Vector3(p.x - 0.03, 0.1, 0.1), new THREE.Vector3(p.x, p.y + 0.04, top + PLUG + 0.14), end];
        hole = [0.16, 0.11];
      }
    } else {
      // The graphics card: an outline standing in its slot, its cooler hanging below it as in a tower.
      const slot = nodes.find((n) => n.item.id === "pcie1") ?? nodes.find((n) => n.item.kind === "pcie");
      if (!slot) return null;
      lit.push(slot);
      const card = d.card ?? { length: 267, height: 134, thick: 42 };
      const L = card.length / 100, Hc = card.height / 100, T = card.thick / 100;
      const x0 = -0.02, y1 = slot.group.position.y + 0.006;
      const ghost = new THREE.MeshStandardMaterial({ color: "#3a3c42", roughness: 0.6, metalness: 0.2, transparent: true, opacity: 0.42, depthWrite: false });
      const edges = new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, toneMapped: false });
      mats.push(ghost, edges);
      const shape = new THREE.BoxGeometry(L, T, Hc);
      const body = new THREE.Mesh(shape, ghost);
      body.position.set(x0 + L / 2, y1 - T / 2, Hc / 2);
      body.renderOrder = 3;
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(shape), edges);
      outline.position.copy(body.position);
      group.add(noPick(body), noPick(outline));
      near.push(body);
      // Its power plug: on the top edge, a little past the middle toward the front.
      const px = x0 + L * 0.62, py = y1 - 0.03;
      end = new THREE.Vector3(px, py, Hc + PLUG);
      plug = rbox(0.21, 0.08, PLUG, housing, px, py, Hc + PLUG / 2, 0.006);
      group.add(plug, rbox(0.214, 0.084, 0.03, band, px, py, Hc + PLUG - 0.018, 0.004));
      // A 16-pin plug has 12 power wires (its 4 sense wires are hair-thin); the others have a wire per pin.
      const count = Number(/\d+/.exec(d.code ?? "")?.[0] ?? 16);
      foot = [0.21, 0.08, X];
      pins = [count >= 16 ? 6 : Math.max(1, Math.round(count / 2)), 2];
      // Up from the power supply's cover below the board, then over the card's edge to the plug.
      const g = new THREE.Vector3(px + 0.4, -BH - 0.2, -0.06);
      route = [g, new THREE.Vector3(px + 0.42, -BH - 0.06, 0.24), new THREE.Vector3(px + 0.36, y1 - T - 0.32, Hc * 0.8), new THREE.Vector3(px + 0.12, py, Hc + PLUG + 0.24), end];
      hole = [0.16, 0.11];
    }
    group.add(...wires(new THREE.CatmullRomCurve3(route, false, "centripetal"), foot, pins, sleeve), grommet(route[0], hole[0], hole[1], mats));
    plug.castShadow = true;
    group.traverse(noPick);
    for (const m of mats) { m.transparent = true; m.userData.op = m.opacity; }
    const start = new THREE.Object3D();
    start.position.copy(route[0]);
    group.add(start);
    cableRoot!.add(group);
    renderer.shadowMap.needsUpdate = true;
    const tag = document.createElement("button");
    tag.type = "button";
    tag.className = "cable-tag";
    tag.textContent = String(d.step);
    tag.style.setProperty("--c", color);
    tag.setAttribute("aria-label", `${d.step}. ${d.title}. Show its plug`);
    tag.addEventListener("pointerenter", () => lightCables(d.id));
    tag.addEventListener("pointerleave", () => lightCables(null));
    tag.addEventListener("click", () => focusCable(d.id));
    tags.append(tag);
    near.push(plug);
    return { draw: d, to, lit, plug, near, start, end, mats, tag };
  }

  /** One cable at full strength and the rest faded, or all of them as they are. */
  function lightCables(id: string | null) {
    const on = id ?? cableFocus;
    if (on === cableLit) return;
    cableLit = on;
    for (const c of cables) {
      for (const m of c.mats) m.opacity = (m.userData.op as number) * (!on || c.draw.id === on ? 1 : 0.2);
      c.tag.classList.toggle("is-faded", !!on && c.draw.id !== on);
    }
    invalidate();
  }
  function hoverCable(id: string | null) { lightCables(id); }
  function focusCable(id: string) {
    if (!cables.some((c) => c.draw.id === id)) return;
    cableFocus = id;
    lightCables(null);
    highlight(null);
  }

  // ---------- picking ----------
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener("pointerdown", (ev) => { down = { x: ev.clientX, y: ev.clientY }; });
  // The pins are tiny, so a pin a hair off the pointer still counts when the pointer is over its header.
  const pinNear = (n: BoardNode | undefined, p: THREE.Vector3) => {
    const pins = n?.pins;
    if (!n || !pins) return null;
    let best: PinAt | null = null, bd = PIN_REACH;
    for (let i = 0; i < pins.at.length; i++) {
      if (!pins.present[i]) continue;
      const d = pins.worldPos(i, c1).distanceTo(p);
      if (d < bd) { bd = d; best = { node: n, i }; }
    }
    return best;
  };
  const c1 = new THREE.Vector3();
  let lastHover = "";
  function pointAt(ev: PointerEvent) {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(built.group, true).find((h) => h.object.userData.id);
    const id = (hit?.object.userData.id as string | undefined) ?? null;
    const node = id ? nodes.find((n) => n.item.id === id) : undefined;
    const on = hit ? node?.pins?.pinOf(hit) : undefined;
    const pin: PinAt | null = hit && node ? (on !== undefined ? { node, i: on } : pinNear(node, hit.point)) : null;
    return { id, pin, x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  renderer.domElement.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || ev.buttons) return;
    const at = pointAt(ev);
    const was = hovered;
    hovered = at.id && labels.some((l) => l.id === at.id) ? at.id : null;
    hoverPinAt(at.pin);
    hover(at.id ? [at.id] : []);
    renderer.domElement.style.cursor = at.id ? "pointer" : "";
    const key = `${at.id}:${at.pin?.i ?? ""}`;
    if (was !== hovered) invalidate();
    if (opts.onHover && (key !== lastHover || at.id)) opts.onHover(at.id ? { id: at.id, pin: at.pin?.i, x: at.x, y: at.y } : null);
    lastHover = key;
  });
  renderer.domElement.addEventListener("pointerleave", () => {
    hoverPinAt(null); hover([]); hovered = null; lastHover = "";
    renderer.domElement.style.cursor = "";
    opts.onHover?.(null);
  });
  renderer.domElement.addEventListener("pointerup", (ev) => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return; // a drag, not a click
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(built.group, true).find((h) => h.object.userData.id);
    const id = (hit?.object.userData.id as string | undefined) ?? null;
    // A click on the board where nothing is keeps the view where it is; only a click on a part moves it.
    if (!id && !focus.length) return;
    highlight(id ? { id } : null);
    opts.onPick?.(id);
  });

  // ---------- frame loop ----------
  // Drawn only when something changes (a drag, the camera gliding, a hover, a new size), so a board at rest costs nothing.
  let w = 0, h = 0, raf = 0, lastMs = 0, frames = 0, ticking = false, disposed = false;
  function invalidate() { if (!raf && !disposed) raf = requestAnimationFrame(tick); }
  function resize() {
    w = container.clientWidth; h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    offsetFor = null; roomKey = "";
    frame();
    // A new size puts the whole board back in view.
    if (tweenStart < 0 && !focus.length) { camera.position.copy(camGoal); controls.target.copy(target); }
    invalidate();
  }
  // Panning stops at the board's edges, so the board can't be slid out of sight.
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(built.pcb).expandByScalar(0.08);
  const panShift = new THREE.Vector3();
  controls.addEventListener("change", () => {
    const t = controls.target;
    const clamped = panShift.copy(t).clamp(bounds.min, bounds.max).sub(t);
    if (clamped.lengthSq() > 0) { t.add(clamped); camera.position.add(clamped); }
    if (!ticking) invalidate(); // in a frame, tick decides whether another is needed
  });
  controls.addEventListener("start", () => { tweenStart = -1; });
  document.fonts?.ready.then(() => invalidate());
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  highlight(null);
  camera.position.copy(camGoal);
  controls.target.copy(target);
  tweenStart = -1;
  if (opts.intro && !reduced()) zoomIn();

  /** Starts further out and glides in to the whole board, a moment after the close-up starts fading in. */
  function zoomIn() {
    fromTarget.copy(target);
    fromPos.copy(camGoal).sub(target).multiplyScalar(INTRO_FROM).add(target);
    camera.position.copy(fromPos);
    tweenStart = performance.now() + INTRO_DELAY;
    tweenMs = INTRO_MS;
    invalidate();
  }

  // Move the picture aside for the pin map: left of it on a wide stage, above it on a narrow one.
  function offsetView() {
    const want = card.hidden ? null : window.innerWidth >= 640 ? "right" : "bottom"; // as the card's own CSS places it
    const room = labels.length ? callouts.room(w) : null;
    const key = `${want}:${room ? [room.t, room.r, room.b, room.l].join(",") : ""}`;
    if (key === roomKey) return;
    roomKey = key;
    offsetFor = want;
    const l = room?.l ?? 0, t = room?.t ?? 0;
    const r = (room?.r ?? 0) + (want === "right" ? card.offsetWidth + 24 : 0);
    const b = (room?.b ?? 0) + (want === "bottom" ? card.offsetHeight + 16 : 0);
    if (!l && !r && !t && !b) camera.clearViewOffset();
    else camera.setViewOffset(w, h, (r - l) / 2, (b - t) / 2, w, h);
  }

  const v = new THREE.Vector3(), c0 = new THREE.Vector3(), _pb = new THREE.Box3();
  function layoutLabels() {
    const toScreen = (p: THREE.Vector3): [number, number, number] => { v.copy(p).project(camera); return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h, v.z]; };
    const points: LabelPoint[] = labels.map((l) => {
      l.at.getWorldPosition(c0);
      const [x, y, z] = toScreen(c0);
      return { id: l.id, x, y, off: z > 1 };
    });
    // The board's outline on screen: the callout columns sit outside it.
    _pb.setFromObject(built.pcb);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < 8; k++) {
      const [sx, sy] = toScreen(c0.set(k & 1 ? _pb.max.x : _pb.min.x, k & 2 ? _pb.max.y : _pb.min.y, k & 4 ? _pb.max.z : _pb.min.z));
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
    const right = card.hidden || offsetFor !== "right" ? w : w - card.offsetWidth - 24;
    callouts.layout(points, { width: right, height: h, box: { x0, y0, x1: Math.min(x1, right), y1 }, hovered, selected: focus.length === 1 ? focus[0].item.id : null });
    // Each cable's number sits just above its plug; hidden while one part is picked.
    tags.hidden = !cables.length || focus.length > 0;
    if (!tags.hidden) {
      // Two plugs side by side (the processor's two) keep their numbers apart, the later one nudged to the right.
      const at: [number, number][] = [];
      for (const c of cables) {
        let [x, y, z] = toScreen(c0.copy(c.end).setZ(c.end.z + 0.04).applyMatrix4(built.group.matrixWorld));
        for (const [px, py] of at) if (Math.abs(x - px) < 28 && Math.abs(y - py) < 28) x = px + 28;
        at.push([x, y]);
        c.tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        c.tag.hidden = z > 1;
      }
    }
  }

  const wasT = new THREE.Vector3(), wasP = new THREE.Vector3();
  function tick() {
    raf = 0;
    offsetView();
    let moving = false;
    if (tweenStart >= 0) {
      const t = Math.min(1, Math.max(0, performance.now() - tweenStart) / (reduced() ? 1 : tweenMs)), e = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(fromPos, camGoal, e);
      controls.target.lerpVectors(fromTarget, target, e);
      if (t >= 1) { tweenStart = -1; tweenMs = 650; } else moving = true;
    }
    // While damping eases a drag out, keep drawing until the camera settles. OrbitControls keeps saying it moved
    // while a pan's leftover drifts by far less than a pixel, so the board stops once a frame moves less than a twentieth of a pixel.
    wasT.copy(controls.target); wasP.copy(camera.position);
    ticking = true;
    const changed = controls.update();
    ticking = false;
    if (changed) {
      const px = camera.position.distanceTo(controls.target) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, h);
      const still = (0.05 * px) ** 2; // a twentieth of a pixel
      if (wasT.distanceToSquared(controls.target) > still || wasP.distanceToSquared(camera.position) > still) moving = true;
    }
    const t0 = performance.now();
    renderer.render(scene, camera);
    frames++;
    lastMs = performance.now() - t0;
    layoutLabels();
    if (moving) invalidate();
  }
  invalidate();
  const unRestore = redrawOnRestore(renderer, scene, invalidate);

  return {
    highlight,
    hover,
    setUsage,
    setHeat,
    setPlan,
    setCables,
    hoverCable,
    focusCable,
    reset() { cableFocus = null; cableLit = null; lightCables(null); highlight(null); },
    stats: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, ms: lastMs, frames }),
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      unRestore();
      clearFocus();
      hoverHalos.forEach(freeMesh);
      freeCables();
      stopDragWatch();
      controls.dispose();
      // Geometry and materials are the board's own; textures drawn once and shared between views stay.
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const v of Object.values(m)) if (v instanceof THREE.Texture && !isSharedTexture(v)) v.dispose();
          m.dispose();
        }
      });
      scene.environment?.dispose();
      renderer.dispose();
      // The browser keeps about 16 contexts and drops the oldest, which can be the 3D PC, when close-ups opened again and again pile them up.
      renderer.forceContextLoss();
      renderer.domElement.remove();
      callouts.dispose();
      layer.remove();
      tags.remove();
      card.remove();
    },
  };
}
