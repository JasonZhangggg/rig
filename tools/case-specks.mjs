// Looks for specks on the 3D PC's case: dots of what's inside that show through its solid panels, counted from ten angles.
// It draws each view twice, with and without the parts inside, and counts the pixels that differ all on their own.
//   pnpm --filter @rig/web dev        (in another window)
//   node tools/case-specks.mjs http://127.0.0.1:5173 1.25 plain north h5
// The builds are the prototype page's (apps/web/src/proto.ts). Needs Playwright's Chromium, or CHROMIUM=<path to one>.
// Views from the back corner (the first two) also count small parts seen through the glass and the grille; from the solid
// sides the count should be about nought. A software renderer isn't a graphics card, so a clean count here isn't proof.
import { chromium } from "playwright";

const [url = "http://127.0.0.1:5173", ratio = "1.25", ...builds] = process.argv.slice(2);
if (!builds.length) builds.push("plain", "north", "o11", "h5");
const views = [[-175, 6], [-160, 10], [-150, 25], [170, 8], [150, 12], [130, 20], [90, 10], [60, 25], [30, 12], [100, 40]];

/** Runs in the page before anything else: takes hold of the view's renderer and camera, so it can be drawn from any angle. */
function hook() {
  const hooks = new EventTarget();
  window.__THREE_DEVTOOLS__ = hooks;
  hooks.addEventListener("observe", (e) => {
    const r = e.detail;
    if (r.isScene || !r.domElement) return;
    const draw = r.render;
    window.__r = r;
    r.render = function (scene, camera) {
      if (scene.isScene && camera.isPerspectiveCamera && !r.getRenderTarget()) { window.__s = scene; window.__c = camera; }
      return draw.call(this, scene, camera);
    };
  });
}

/** Runs in the page: the lone differing pixels from each view. */
function count(views) {
  const scene = window.__s, camera = window.__c, r = window.__r, inside = [];
  scene.traverse((o) => { if ((o.isMesh || o.isSprite) && o.visible && o.userData.part && o.userData.part !== "case") inside.push(o); });
  const look = ([az, el]) => {
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180, d = 10.5, c = document.createElement("canvas");
    camera.clearViewOffset();
    camera.position.set(d * Math.sin(a) * Math.cos(e), 2.2 + d * Math.sin(e), d * Math.cos(a) * Math.cos(e));
    camera.lookAt(0, 2.2, 0); camera.updateMatrixWorld(true);
    r.render(scene, camera);
    c.width = r.domElement.width; c.height = r.domElement.height;
    const g = c.getContext("2d");
    g.fillStyle = "#888"; g.fillRect(0, 0, c.width, c.height); g.drawImage(r.domElement, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  };
  return views.map((v) => {
    const all = look(v);
    for (const o of inside) o.visible = false;
    const shell = look(v);
    for (const o of inside) o.visible = true;
    const { width: w, height: h } = all, differs = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) differs[i] = Math.max(...[0, 1, 2].map((k) => Math.abs(all.data[i * 4 + k] - shell.data[i * 4 + k]))) > 6 ? 1 : 0;
    let alone = 0;
    for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) if (differs[y * w + x]) {
      let near = 0;
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) near += differs[(y + j) * w + x + i];
      if (near <= 5) alone++;
    }
    return alone;
  });
}

const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", ...(process.env.CHROMIUM ? ["--no-sandbox"] : [])];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args });
for (const build of builds) {
  const context = await browser.newContext({ viewport: { width: 460, height: 500 }, deviceScaleFactor: Number(ratio), reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(hook);
  await page.goto(`${url}/proto/?build=${build}`, { timeout: 170_000 });
  await page.waitForFunction(() => window.__ready, null, { timeout: 170_000 });
  const got = await page.evaluate(count, views);
  console.log(build.padEnd(10), views.map(([az], i) => `${az}°: ${got[i]}`).join("  "));
  await context.close();
}
await browser.close();
