// Real-PC 3D prototype: /proto/?build=<preset> for the PC, /proto/?board=<item kind or id> for the board
// (&read=msi|asrock for a layout read from a manual, &mb=<maker>|<model> for a board Rig only knows by name).
// &hot=gpu makes one part read hot.
import "@rig/ui/styles.css";
import { coolers, gpus, layoutFromReading, resolveBuild, type BuildInput, type CoolerShape, type LayoutReading, type PC } from "@rig/core";
import msiRead from "../../../packages/core/test/fixtures/layout-msi-pro-b650-a.json";
import asrockRead from "../../../packages/core/test/fixtures/layout-asrock-b650m-pro-rs.json";
import { DemoClient } from "@rig/core/demo";
import { createBoardScene, createGpuScene, createScene, makeCooler, makeGpu, makeRam, plainFan, realMaterial, defaultAppearance, sceneThemeFor, type Kit } from "@rig/ui/proto3d";

const presets: Record<string, { title: string; input: BuildInput }> = {
  generic: { title: "Today: one typical tower for every PC", input: {} },
  atlas: {
    title: "Detected only: MSI B650 Tomahawk layout, Corsair Vengeance 35 mm in A2 and B2, a typical 4070 SUPER",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, memory: { slotsTotal: 4, modules: [{ partNumber: "CMK32GX5M2B6000C30", slot: "DIMM_A2" }, { partNumber: "CMK32GX5M2B6000C30", slot: "DIMM_B2" }] } },
  },
  plain: {
    title: "A typical white case, an RTX 3070 and a liquid cooler Rig can't name: a 360 mm radiator under the top panel",
    input: { gpu: { name: "NVIDIA GeForce RTX 3070", subsysVendor: "10de" }, board: { manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)" }, cooler: { liquid: true } },
  },
  demo: {
    title: "The demo's PC: a typical white case with the B650 Tomahawk, a 4070 SUPER and an Arctic Liquid Freezer III 360",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1462" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, memory: { slotsTotal: 4, modules: [{ partNumber: "CMK32GX5M2B6000C30", slot: "DIMM_A2" }, { partNumber: "CMK32GX5M2B6000C30", slot: "DIMM_B2" }] }, picks: { cooler: "arctic-lf3-360" } },
  },
  north: {
    title: "Fractal North + ASUS TUF 4070 SUPER (301 mm, 3 fans) + Noctua NH-D15",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1043" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, memory: { modules: [{ partNumber: "CMK32GX5M2B6000C30", slot: "DIMM_A2" }, { partNumber: "CMK32GX5M2B6000C30", slot: "DIMM_B2" }] }, picks: { case: "fractal-north", cooler: "noctua-nh-d15", gpu: "asus-tuf-4070s-oc" } },
  },
  o11: {
    title: "Lian Li O11 EVO + ROG Strix 4070 SUPER (339 mm) + 360 mm liquid cooler + Dominator 56 mm",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1043" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, memory: { modules: ["A1", "A2", "B1", "B2"].map((s) => ({ partNumber: "CMT64GX5M4B6000C30", slot: s })) }, picks: { case: "lianli-o11-evo", cooler: "arctic-lf3-360", gpu: "asus-strix-4070s-oc" } },
  },
  kraken: {
    title: "NZXT H5 Flow + Ventus 2X 4070 SUPER + NZXT Kraken 280, named by its own controller: pump on the processor, radiator with two 140 mm fans behind the front panel",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1462" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, memory: { modules: [{ partNumber: "CMH32GX5M2B6000C30", slot: "DIMM_A2" }, { partNumber: "CMH32GX5M2B6000C30", slot: "DIMM_B2" }] }, cooler: { name: "NZXT Kraken 280", liquid: true }, picks: { case: "nzxt-h5-flow" } },
  },
  front240: {
    title: "A typical case + Corsair H100i, named by its own controller: 240 mm radiator with two 120 mm fans behind the front panel",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, cooler: { name: "Corsair H100i RGB Elite", liquid: true } },
  },
  h5: {
    title: "NZXT H5 Flow + MSI Ventus 2X 4070 SUPER (242 mm, 2 fans) + Peerless Assassin",
    input: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1462" }, board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, memory: { modules: [{ partNumber: "CMH32GX5M2B6000C30", slot: "DIMM_A2" }, { partNumber: "CMH32GX5M2B6000C30", slot: "DIMM_B2" }] }, picks: { case: "nzxt-h5-flow", cooler: "thermalright-pa120se" } },
  },
};

const q = new URLSearchParams(location.search);
const stage = document.getElementById("stage")!;
const cap = document.getElementById("cap")!;
// A script that takes pictures gets a PC that stands still: drawing it turning on every frame, in software, leaves the
// browser no time to take one.
if (navigator.webdriver && !q.has("perf") && !q.has("sway")) document.documentElement.dataset.motion = "reduce";
const w = window as unknown as { __ready?: boolean; __stats?: unknown };

async function cad(n: number) {
  const { THREE } = await import("@rig/ui/proto3d");
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setSize(stage.clientWidth, stage.clientHeight);
  stage.appendChild(r.domElement);
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x777777, 1));
  const cam = new THREE.PerspectiveCamera(32, stage.clientWidth / stage.clientHeight, 0.1, 100);
  cam.position.set(0, 0, 6);
  // A torus knot with about n triangles stands in for a decimated maker CAD model of one card.
  const seg = Math.round(Math.sqrt(n / 8));
  const geo = new THREE.TorusKnotGeometry(1.4, 0.4, seg * 4, seg);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x777777 }));
  sc.add(mesh);
  const bytes = (geo.attributes.position.array.byteLength + geo.attributes.normal.array.byteLength + geo.attributes.uv.array.byteLength + (geo.index?.array.byteLength ?? 0));
  let ms = 0, k = 0;
  const loop = () => { mesh.rotation.y += 0.01; const t = performance.now(); r.render(sc, cam); ms += performance.now() - t; k++; requestAnimationFrame(loop); if (k === 40) { w.__stats = { triangles: r.info.render.triangles, mb: +(bytes / 1e6).toFixed(1), renderMs: +(ms / k).toFixed(1) }; w.__ready = true; } };
  loop();
  cap.textContent = `Stand-in for a maker CAD model: ${n.toLocaleString()} triangles`;
}

/** The app's own light rig (room3d.ts lightRig, as scene.ts createScene uses it, real finish): the baked studio, sky
 *  and ground, a soft key with shadows, rim and cool fill, the shared black level and edge light, and the app's tone curve
 *  and exposure. &dark takes the night theme's values, &bg=studio a mid-gray backdrop like a product photo. */
/** The page and caption bar in the theme's tones, so the night theme is judged on a dark page. */
function pageTone(bg: string, dark: boolean) {
  if (!dark) { document.body.style.background = "#F5F5F7"; return; }
  document.documentElement.dataset.theme = "dark";
  document.body.style.background = bg;
  Object.assign(cap.style, { background: "#232325", color: "#e8e8ea", borderBottom: "1px solid #38383b" });
}

async function studio(r: import("@rig/ui/proto3d").THREE.WebGLRenderer) {
  const { THREE, bakeRoom, drawAsRig, lightRig, setRig, aimRig, LOOK, sceneTheme, sceneThemeDark } = await import("@rig/ui/proto3d");
  const th = q.has("dark") ? sceneThemeDark : sceneTheme;
  r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  r.setSize(stage.clientWidth, stage.clientHeight);
  drawAsRig(r, th.exposure);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(r.domElement);
  const sc = new THREE.Scene();
  sc.environment = bakeRoom(r);
  const bg = q.get("bg") === "studio" ? "#5d5b58" : q.has("dark") ? th.bg : "#f2f2f4";
  pageTone(th.bg, q.has("dark"));
  sc.background = new THREE.Color(bg);
  const rig = lightRig(sc);
  setRig(rig, th);
  LOOK.edgeColor.value.set(th.rimColor ?? "#ffffff");
  LOOK.edgeStrength.value = th.edgeLight ?? 0;
  LOOK.blackLevel.value = th.blackLevel ?? 0;
  // A part alone stands about here; the flat-lay aims the key itself.
  aimRig(rig, 1, new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 3));
  // The studio backdrop's floor is a darker grey than its far wall once the key lands on it, as in a product photo.
  const floorColor = new THREE.Color(bg).multiplyScalar(q.get("bg") === "studio" ? 0.5 : 1);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: floorColor, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
  return { THREE, sc, th, key: rig.key };
}

/** Draws once per frame and reports what one frame costs: triangles, draw calls, GPU memory and the time to draw and
 *  finish a frame (a 1-pixel read makes the browser wait for the frame), averaged over 30 frames after warming up. */
function measure(r: import("@rig/ui/proto3d").THREE.WebGLRenderer, sc: import("@rig/ui/proto3d").THREE.Scene, cam: import("@rig/ui/proto3d").THREE.Camera, extra: Record<string, unknown> = {}) {
  const gl = r.getContext(), px = new Uint8Array(4);
  let k = 0, ms = 0;
  const loop = () => {
    const t = performance.now();
    r.render(sc, cam);
    if (k >= 10 && k < 40) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms += performance.now() - t; }
    k++;
    if (k === 40) {
      w.__stats = { triangles: r.info.render.triangles, calls: r.info.render.calls, geometries: r.info.memory.geometries, textures: r.info.memory.textures, frameMs: +(ms / 30).toFixed(2), ...extra };
      w.__ready = true;
    }
    requestAnimationFrame(loop);
  };
  loop();
}

/** One part alone: /proto/?part=gpu:asus-tuf-4070s-oc, cooler:noctua-nh-d15, ram:CMT64GX5M4B6000C30, fan:120, psu, board;
 *  gpu:plain and board:plain draw a preset's own. cooler:aio, cooler:air and cooler:tower are the ones Rig draws for a cooler it can't name.
 *  &view=top|side|fans|front. */
async function showcase(spec: string) {
  const { THREE: T } = await import("@rig/ui/proto3d");
  const { makeFan, makePsu, makeBoard } = await import("@rig/ui/proto3d");
  const r = new T.WebGLRenderer({ antialias: true });
  const { THREE, sc } = await studio(r);
  const [kind, id] = spec.split(":");
  const rotors: unknown[] = [];
  const kit: Kit = { M: (c, o) => realMaterial(c, o), spin: (x) => rotors.push(x), accent: "#E6D3A3" };
  const t0 = performance.now();
  const g = new THREE.Group();
  let title = "";
  if (kind === "gpu") { const s = { source: "picked" as const, ...(presets[id] ? resolveBuild(presets[id].input).gpu! : gpus[id] ?? Object.values(gpus)[0]) }; const card = makeGpu(kit, s); g.add(card); title = s.model; }
  else if (kind === "cooler") { const plain: Record<string, CoolerShape> = {
      aio: resolveBuild({ cooler: { liquid: true } }).cooler, air: resolveBuild({ picks: { cooler: "air" } }).cooler,
      tower: { model: "Single tower", source: "generic", kind: "tower", height: 155, fanMm: 120, color: "#2c2d30" },
    };
    const c = plain[id] ?? coolers[id] ?? coolers["noctua-nh-d15"]; const p = makeCooler(kit, { ...c, source: "picked" }, plainFan("#1b1c1e")); g.add(p.head); if (p.radiator) { p.radiator.position.set(0, 1.4, 0); g.add(p.radiator); } title = c.model; }
  else if (kind === "ram") {
    // A kit of two stood on their edges, lengthwise to the camera and staggered, as memory is shown on its own: the board
    // frame's X (thickness) faces the camera, its Y (length) runs across, its Z (up from the slot) stands up.
    const b = resolveBuild({ memory: { modules: [{ partNumber: id }] } });
    const stand = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
    for (const [dx, dz] of [[-0.12, -0.16], [0.12, 0.16]]) { const s = makeRam(kit, b.memory); s.quaternion.copy(stand); s.position.set(dx, 0, dz); g.add(s); }
    title = b.memory.model;
  }
  else if (kind === "fan") { g.add(makeFan(kit, Number(id || 120) / 100, 0.25, plainFan("#1b1c1e"))); title = `${id || 120} mm fan`; }
  else if (kind === "psu") { g.add(makePsu(kit, 1.5, 0.86, 1.6)); title = "Power supply"; }
  else if (kind === "board") { g.add(makeBoard(kit, resolveBuild((presets[id] ?? presets.atlas).input).board, { ppm: 6 }).group); title = "Motherboard"; }
  const buildMs = performance.now() - t0;
  // Parts are built lying in the board's frame; stand the board up the way a PC holds it, glass side to the camera.
  const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
  g.position.sub(c);
  const holder = new THREE.Group(); holder.add(g); sc.add(holder);
  // Rest it on the floor.
  holder.position.y = -new THREE.Box3().setFromObject(holder).min.y + 0.001;
  const view = q.get("view") ?? "top";
  const cam = new THREE.PerspectiveCamera(30, stage.clientWidth / stage.clientHeight, 0.01, 100);
  const dir = view === "fans" ? new THREE.Vector3(0.35, -1, 0.55) : view === "side" ? new THREE.Vector3(0.6, 0.35, 1) : view === "front" ? new THREE.Vector3(0.15, 0.3, 1) : new THREE.Vector3(0.45, 0.75, 1);
  if (view === "fans") { holder.rotation.x = Math.PI; holder.position.y = -new THREE.Box3().setFromObject(holder).min.y + holder.position.y + 0.001; dir.set(0.35, 1, 0.55); }
  const target = new THREE.Box3().setFromObject(holder).getCenter(new THREE.Vector3());
  cam.position.copy(target).add(dir.normalize().multiplyScalar(size * 1.75));
  cam.lookAt(target);
  if (kind === "ram") {
    // Memory is framed to fit whole, with a margin: its box's corners, seen from the camera, scaled to fill 80% of the view.
    const bb = new THREE.Box3().setFromObject(holder);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    let reach = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).project(cam);
      reach = Math.max(reach, Math.abs(p.x), Math.abs(p.y));
    }
    cam.position.copy(target).add(dir.multiplyScalar(reach / 0.8));
    cam.lookAt(target);
  }
  cap.textContent = title;
  measure(r, sc, cam, { buildMs: +buildMs.toFixed(1) });
}

/** Every part laid out flat on a table, like a product flat-lay: /proto/?lay (&bg=studio, &dark). */
async function lay() {
  const { THREE: T, makeFan, makePsu, makeBoard, makeCase, makeCpu, makeM2Drive, makeSataDrive, sceneTheme } = await import("@rig/ui/proto3d");
  const r = new T.WebGLRenderer({ antialias: true });
  const { THREE, sc, key } = await studio(r);
  const rotors: unknown[] = [];
  const kit: Kit = { M: (c, o) => realMaterial(c, o), spin: (x) => rotors.push(x), accent: "#E6D3A3" };
  const t0 = performance.now();
  const b = resolveBuild(presets.o11.input);
  const g = new THREE.Group();
  /** Puts a part flat on the floor with its footprint's center at (x, z). */
  const put = (o: import("@rig/ui/proto3d").THREE.Object3D, x: number, z: number, turn: [number, number, number] = [0, 0, 0]) => {
    const h = new THREE.Group(); h.add(o); h.rotation.set(...turn);
    h.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(h), c = bb.getCenter(new THREE.Vector3());
    h.position.set(x - c.x, -bb.min.y + 0.002, z - c.z);
    g.add(h);
    return h;
  };
  const flat: [number, number, number] = [-Math.PI / 2, 0, 0];
  // The case, standing, back left.
  const kraken = resolveBuild(presets.kraken.input);
  const cs = makeCase(kit, kraken.case, { caseColor: sceneTheme.caseColor, glass: sceneTheme.glass, glassOpacity: sceneTheme.glassOpacity, trim: sceneTheme.trim, fanFrame: sceneTheme.fanFrame });
  const caseG = new THREE.Group(); caseG.add(cs.shell, cs.top, cs.front, cs.glass);
  put(caseG, -5.0, -2.6, [0, 0.5, 0]);
  // Fan up and a label toward the camera, as a power supply is shown on its own.
  put(makePsu(kit, 1.5, 0.86, 1.6, { fanUp: true }), -0.6, -3.6, [Math.PI, Math.PI / 2 + 0.25, 0]);
  put(makeFan(kit, 1.2, 0.25, plainFan("#1b1c1e")), -1.0, -1.4, flat);
  put(makeFan(kit, 1.4, 0.25, plainFan("#1b1c1e")), -1.6, 0.4, flat);
  const lf3 = makeCooler(kit, { ...coolers["arctic-lf3-360"], source: "picked" }, plainFan("#1b1c1e"));
  if (lf3.radiator) put(lf3.radiator, 1.0, -0.6, [0, 1.45, 0]);
  put(lf3.head, 2.6, -3.4, flat);
  const board = makeBoard(kit, b.board, { ppm: 4 }).group;
  put(board, 4.6, -1.0, [-Math.PI / 2, 0, 0.12]);
  put(makeGpu(kit, b.gpu!), 4.4, 2.6, [-Math.PI / 2, 0, 0.12]);
  // Memory lying on its side, its printed face up and reading the right way round.
  const stick = () => { const s = new THREE.Group(); s.add(makeRam(kit, b.memory)); s.rotation.set(Math.PI, 0, -Math.PI / 2); return s; };
  put(stick(), 1.6, 2.2, [0, 0.12, 0]);
  put(stick(), 1.7, 2.8, [0, 0.12, 0]);
  // The small parts in a row in front, as in a flat-lay: processor, M.2 drive, 2.5-inch SATA drive.
  put(makeCpu(kit, 0.4), -1.25, 2.75, [-Math.PI / 2, 0, 0.12]);
  put(makeM2Drive(kit, 0.8, 0.22), -0.35, 2.8, [-Math.PI / 2, 0, 0.12]);
  put(makeSataDrive(kit, 0.7, 0.07, 1.0), 0.55, 3.5, [0, Math.PI / 2 + 0.12, 0]);
  const tower = makeCooler(kit, { ...coolers["noctua-nh-d15"], source: "picked" }, plainFan("#1b1c1e"));
  put(tower.head, -2.4, 2.6, [0, 0.4, 0]);
  sc.add(g);
  const buildMs = performance.now() - t0;
  const bb = new THREE.Box3().setFromObject(g), mid = bb.getCenter(new THREE.Vector3());
  key.shadow.camera.left = -10; key.shadow.camera.right = 10; key.shadow.camera.top = 10; key.shadow.camera.bottom = -10;
  key.position.set(mid.x + 6, 12, mid.z + 7); key.target.position.copy(mid); sc.add(key.target);
  const cam = new THREE.PerspectiveCamera(28, stage.clientWidth / stage.clientHeight, 0.1, 200);
  cam.position.set(mid.x + 1.0, 14.5, mid.z + 17);
  cam.lookAt(mid.x + 0.4, 0, mid.z + 0.6);
  // &near=x,z,distance: the same view moved in on one spot of the table, to check small parts up close.
  const near = q.get("near")?.split(",").map(Number);
  if (near?.length === 3) {
    const at = new THREE.Vector3(near[0], 0, near[1]);
    cam.position.copy(at).add(new THREE.Vector3(0.6, 14.5, 16.4).normalize().multiplyScalar(near[2]));
    cam.lookAt(at);
  }
  cap.textContent = "Flat lay: case, power supply, fans, 360 mm radiator and pump, tower cooler, board, card, memory";
  measure(r, sc, cam, { buildMs: +buildMs.toFixed(1) });
}

async function main() {
  if (q.has("cad")) return cad(Number(q.get("cad")));
  if (q.has("part")) return showcase(q.get("part")!);
  if (q.has("lay")) return lay();
  const pcs = await new DemoClient().machines();
  const atlas = pcs.find((p: PC) => p.kind === "tower" && p.parts)!;
  if (q.has("board")) {
    // &read=msi or &read=asrock: a layout read from that board's manual drawing, as the server reads it.
    const read = q.get("read");
    const fromManual = read === "msi" ? layoutFromReading({ maker: "MSI", model: "PRO B650-A WIFI", page: 27, reading: msiRead as LayoutReading })
      : read === "asrock" ? layoutFromReading({ maker: "ASRock", model: "B650M Pro RS WiFi", page: 10, reading: asrockRead as LayoutReading }) : undefined;
    // &mb=ASRock|H670M Pro RS: a board Rig has no layout for, drawn as a typical board of its maker and size.
    const mb = q.get("mb")?.split("|");
    const board = fromManual ? resolveBuild({ board: { manufacturer: "", product: fromManual.model }, boardLayout: fromManual }).board
      : mb ? resolveBuild({ board: { manufacturer: mb[0], product: mb[1] ?? "" } }).board : resolveBuild(presets.atlas.input).board;
    const s = createBoardScene(stage, board);
    const sel = q.get("board")!;
    if (sel) s.highlight(board.items.some((i) => i.id === sel) ? { id: sel } : { kind: sel as never });
    cap.textContent = `${board.model}${sel ? ` · ${sel}` : ""}`;
    setTimeout(() => { w.__stats = s.stats(); w.__ready = true; }, 3000);
    return;
  }
  if (q.has("card")) {
    // &card=asus-tuf-4070s-oc, or a preset's own: the card's close-up page, its ports and plugs drawn (&sel=<port or plug id>).
    const id = q.get("card")!, shape = { source: "picked" as const, ...(presets[id] ? resolveBuild(presets[id].input).gpu! : gpus[id]) };
    const s = createGpuScene(stage, shape, shape.ports ?? { outputs: [], power: [], from: "", exact: false });
    if (q.get("sel")) s.focus(q.get("sel")!);
    cap.textContent = shape.model;
    return;
  }
  const preset = presets[q.get("build") ?? "generic"] ?? presets.generic;
  const t0 = performance.now();
  const build = resolveBuild(preset.input);
  const hot = q.get("hot");
  const parts = hot && atlas.parts?.[hot] ? { ...atlas.parts, [hot]: { ...atlas.parts[hot], temp: 88, warn: true } } : atlas.parts;
  // &laptop draws the demo's laptop instead, and &solo=cpu shows one part alone, as its page does.
  const laptop = q.has("laptop") ? pcs.find((p: PC) => p.kind === "laptop") : undefined;
  const pc: PC = laptop ?? { ...atlas, parts, build };
  const scene = createScene(stage);
  // The theme as the app gives it: on the page's own ground, standing on its table.
  const th = sceneThemeFor({ ...defaultAppearance, theme: q.has("dark") ? "dark" : "light" });
  // The PC view draws on a see-through canvas, so the page behind it is the theme's own page.
  pageTone(th.bg, q.has("dark"));
  // Pictures are taken at the best quality, however slowly this machine draws; &perf lets it follow the frames as the app does.
  if (!q.has("perf")) scene.holdQuality?.(2);
  // &perf keeps a record of how evenly the view moves and what that costs: __scene.motionStats() in the console. &sway
  // turns the PC from side to side, as Home does.
  if (q.has("perf")) { Object.assign(w, { __scene: scene, __pc: pc }); scene.motionStats?.(); }
  // &gi=key=value,...: tries other values of the light inside the case, such as strip=12,glow=4,gain=1.2.
  const tune = Object.fromEntries((q.get("gi") ?? "").split(",").filter(Boolean).map((s) => s.split("=")).map(([k, v]) => [k, Number(v)]));
  if (th.inside) { const { sky } = th.inside; th.inside = { ...th.inside, strip: tune.strip ?? th.inside.strip, gain: tune.gain ?? th.inside.gain, sky: { top: tune.top ?? sky.top, side: tune.side ?? sky.side, floor: tune.floor ?? sky.floor, key: { ...sky.key, glow: tune.glow ?? sky.key.glow } } }; }
  if (tune.lamp !== undefined || tune.blades !== undefined) th.lamps = { color: q.get("lamp") ?? th.lamps?.color ?? "#dfe9ff", glow: tune.lamp ?? th.lamps?.glow ?? 0, blades: tune.blades ?? th.lamps?.blades ?? 0 };
  if (tune.shade !== undefined && th.finishing) th.finishing = { ...th.finishing, shade: tune.shade };
  if (tune.bloom !== undefined && th.finishing) th.finishing = { ...th.finishing, bloom: tune.bloom };
  if (q.has("bare")) document.head.appendChild(Object.assign(document.createElement("style"), { textContent: ".scene-labels{display:none}" }));
  if (tune.exp) { th.exposure = tune.exp; if (th.pageLight) th.pageLight = { ...th.pageLight, exposure: tune.exp }; }
  if (tune.black !== undefined) th.blackLevel = th.darkCaseBlack = tune.black;
  Object.assign(w, { __lit: () => scene.lit() });
  scene.setPC(pc, { ...th, finish: q.has("ink") ? "ink" : "real" });
  if (q.has("exploded")) scene.setExploded(true);
  if (q.get("solo")) scene.select(q.get("solo"));
  // &from=turn,tilt,nearer: another side of it, in degrees from how it opens, and how much closer.
  if (q.has("from")) { const [turn = 0, tilt = 0, nearer = 1] = q.get("from")!.split(",").map(Number); setTimeout(() => scene.lookFrom(turn, tilt, nearer), q.get("solo") ? 1500 : 100); }
  if (q.has("sway")) scene.setSpin(true);
  const built = performance.now() - t0;
  cap.textContent = `${preset.title} · ${Math.round(build.known * 100)}% of parts real`;
  setTimeout(() => { w.__stats = { ...scene.stats(), buildMs: built, known: build.known, sources: { case: build.case.source, board: build.board.source, gpu: build.gpu?.source, cooler: build.cooler.source, memory: build.memory.source } }; w.__ready = true; }, 2500);
}
main();
