// Turning, moving and zooming a 3D view by hand, and the glides from one view to another. Used by the 3D PC and the
// close-ups of the board and the graphics card, so they all handle the same.
//
// A drag turns the model by exactly as far as the pointer has gone, on the next frame: nothing eases toward the pointer,
// which would leave the model trailing behind it. Let go while moving, and it runs on from the speed it had and slows
// down. Everything is worked out from the time a frame covers, so it looks the same at 60 and at 165 frames a second.
import * as THREE from "three";

/** How long a released drag takes to lose 63% of its speed, in seconds. */
const COAST = 0.25;
/** The same for the distance a wheel's step has left to go. */
const ZOOM = 0.12;
/** The fastest a released drag may turn the model, in radians a second: a hard flick shows its other side, not a blur. */
const MAX_COAST = 7;
/** The release speed is the pointer's over this long, and a pointer that had rested this long before it was let go has none. */
const SPEED_MS = 60, REST_MS = 50;
/** How fast a glide goes, as a spring without bounce: most of the way in 4/PACE seconds. */
export const PACE = 9;
/** A press that moves less than this, in px, is a click with an unsteady hand. */
const CLICK_PX = 5;
/** A glide is over once it has less than this share of the view's distance left to go: under half a pixel. */
const DONE = 2e-4;

/** A value on its way to another as a spring with no bounce, exact over any step, so it can be sent elsewhere halfway and keep its speed. */
export class Glide {
  v = 0;
  to: number;
  constructor(public x: number) { this.to = x; }
  step(dt: number, pace: number) {
    const d = this.x - this.to, c = this.v + pace * d, e = Math.exp(-pace * dt);
    this.x = this.to + (d + c * dt) * e;
    this.v = (this.v - pace * c * dt) * e;
  }
  left() { return Math.abs(this.x - this.to) + Math.abs(this.v) * 0.05; }
}

export interface OrbitOptions {
  minDistance: number;
  maxDistance: number;
  /** How far down the camera may go, from straight above (0) to straight below (π). */
  maxPolarAngle?: number;
  /** The view has to be drawn again: something here moved or is about to. */
  onInput?: () => void;
  /** The model is held, by a mouse button or a finger. */
  onGrab?: () => void;
  /** It's let go, or the wheel turned; used says whether the view was moved by it. */
  onRelease?: (used: boolean) => void;
}

export interface Orbit {
  /** What the camera looks at and turns about. */
  readonly target: THREE.Vector3;
  minDistance: number;
  maxDistance: number;
  enableZoom: boolean;
  enablePan: boolean;
  /** Where the target may be moved to. */
  bounds: THREE.Box3 | null;
  /** A button or a finger holds the model. */
  readonly held: boolean;
  /** Something will move on the next frame without any more input. */
  readonly moving: boolean;
  /** A glide is under way. */
  readonly gliding: boolean;
  /** The view is held or still visibly on its way somewhere, by hand or by a glide. */
  readonly busy: boolean;
  /** When the input the next frame answers was made (the event's own time), or 0. */
  readonly inputAt: number;
  /** Takes the camera there over the next moments, from any speed it has. speed is how fast it's turning by itself already. */
  glideTo(position: THREE.Vector3, target: THREE.Vector3, pace?: number, speed?: number): void;
  /** Where a glide under way ends, or where the camera is. */
  goal(): { position: THREE.Vector3; target: THREE.Vector3 };
  /** Puts the camera there at once. */
  place(position: THREE.Vector3, target?: THREE.Vector3): void;
  /** Turns the camera about the target by itself, as the sway does. */
  turn(angle: number): void;
  /** Moves the camera by what came in and what's under way over dt seconds. True when it moved. */
  update(dt: number): boolean;
  dispose(): void;
}

type Hold = "turn" | "move" | "zoom" | "pinch";

export function createOrbit(camera: THREE.PerspectiveCamera, el: HTMLElement, opts: OrbitOptions): Orbit {
  const { onInput = () => {}, onGrab = () => {}, onRelease = () => {} } = opts;
  const maxPolar = opts.maxPolarAngle ?? Math.PI, EPS = 1e-4;
  const target = new THREE.Vector3();
  const at = new THREE.Spherical(), v = new THREE.Vector3();
  const lastPos = new THREE.Vector3(Infinity), lastTarget = new THREE.Vector3(Infinity);

  const pointers = new Map<number, { x: number; y: number }>();
  // What the hand does, and whether it's still doing it: the last of a drag is drawn after the button has come up.
  let hold: Hold | null = null, held = false, used = false;
  const from = { x: 0, y: 0 };
  // Where the pointer is, where it was when the camera last followed it, and how far apart two fingers were then.
  const now = { x: 0, y: 0, gap: 0 }, done = { x: 0, y: 0, gap: 0 };
  let trail: { t: number; x: number; y: number }[] = [];
  let coast: { kind: "turn" | "move"; x: number; y: number } | null = null;
  let zoomTo: number | null = null, turned = 0, inputAt = 0, ctrl = false;
  let glide: { theta: Glide; phi: Glide; dist: Glide; look: [Glide, Glide, Glide]; pace: number; dir: boolean; far: boolean; aim: boolean } | null = null;

  const self: Orbit = {
    target, minDistance: opts.minDistance, maxDistance: opts.maxDistance, enableZoom: true, enablePan: true, bounds: null,
    get held() { return held; },
    get moving() { return !!glide || !!coast || zoomTo !== null || moved(); },
    get gliding() { return !!glide; },
    get busy() { return held || !!coast || zoomTo !== null || (!!glide && left() > 0.004); },
    get inputAt() { return inputAt; },
    glideTo(position, aim, pace = PACE, speed = 0) {
      const to = new THREE.Spherical().setFromVector3(v.copy(position).sub(aim));
      if (!glide) {
        at.setFromVector3(v.copy(camera.position).sub(target));
        glide = { theta: new Glide(at.theta), phi: new Glide(at.phi), dist: new Glide(Math.log(at.radius)), look: [new Glide(target.x), new Glide(target.y), new Glide(target.z)], pace, dir: true, far: true, aim: true };
        glide.theta.v = speed;
      }
      Object.assign(glide, { pace, dir: true, far: true, aim: true });
      // The short way round.
      const by = to.theta - glide.theta.x;
      glide.theta.to = glide.theta.x + Math.atan2(Math.sin(by), Math.cos(by));
      glide.phi.to = to.phi;
      glide.dist.to = Math.log(Math.max(to.radius, 1e-3));
      aim.toArray().forEach((n, i) => { glide!.look[i].to = n; });
      coast = null; zoomTo = null;
      onInput();
    },
    goal() {
      if (!glide) return { position: camera.position.clone(), target: target.clone() };
      const t = new THREE.Vector3(glide.look[0].to, glide.look[1].to, glide.look[2].to);
      return { target: t, position: new THREE.Vector3().setFromSphericalCoords(Math.exp(glide.dist.to), glide.phi.to, glide.theta.to).add(t) };
    },
    place(position, aim) {
      glide = null; coast = null; zoomTo = null;
      camera.position.copy(position);
      if (aim) target.copy(aim);
      onInput();
    },
    turn(angle) { turned += angle; },
    update,
    dispose() {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", menu);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("keyup", key, true);
    },
  };

  const moved = () => now.x !== done.x || now.y !== done.y || now.gap !== done.gap;
  function left() {
    const g = glide!;
    const look = Math.hypot(...g.look.map((l) => l.left())) / Math.exp(g.dist.x);
    return Math.max(g.dir ? g.theta.left() + g.phi.left() : 0, g.far ? g.dist.left() : 0, g.aim ? look : 0);
  }

  /** Turns by a move of the pointer: the stage's height is once round, whichever way. */
  const perPx = () => (2 * Math.PI) / Math.max(1, el.clientHeight);
  function turnBy(x: number, y: number) {
    // The camera may have been put outside the limits; it isn't pulled back in, but goes no further out.
    at.theta -= x * perPx();
    const phi = at.phi - y * perPx();
    at.phi = Math.max(Math.min(EPS, at.phi), Math.min(Math.max(maxPolar, at.phi), phi));
    return at.phi !== phi;
  }
  const side = new THREE.Vector3(), upward = new THREE.Vector3();
  function moveBy(x: number, y: number) {
    const px = (2 * at.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, el.clientHeight);
    side.setFromMatrixColumn(camera.matrix, 0); upward.setFromMatrixColumn(camera.matrix, 1);
    v.copy(target);
    target.addScaledVector(side, -x * px).addScaledVector(upward, y * px);
    if (self.bounds && !self.bounds.isEmpty()) target.clamp(self.bounds.min, self.bounds.max);
    return v.distanceToSquared(target) < (px * 0.01) ** 2;
  }
  const within = (log: number) => Math.min(Math.max(log, Math.log(self.minDistance)), Math.log(self.maxDistance));

  function update(dt: number) {
    at.setFromVector3(v.copy(camera.position).sub(target));
    const byHand = hold && moved() ? hold : null;
    if (glide) {
      const g = glide;
      // What the hand does, the glide no longer does; the rest of it carries on.
      if (byHand === "turn") g.dir = false;
      if (byHand === "move" || byHand === "pinch") g.aim = false;
      if (byHand === "zoom" || byHand === "pinch") g.far = false;
      for (const s of [g.theta, g.phi, g.dist, ...g.look]) s.step(dt, g.pace);
      if (left() < DONE) { for (const s of [g.theta, g.phi, g.dist, ...g.look]) s.x = s.to; glide = null; }
      if (g.dir) { at.theta = g.theta.x; at.phi = g.phi.x; }
      if (g.far) at.radius = Math.exp(g.dist.x);
      if (g.aim) target.set(g.look[0].x, g.look[1].x, g.look[2].x);
    }
    if (turned) { at.theta += turned; if (glide?.dir) { glide.theta.x += turned; glide.theta.to += turned; } turned = 0; }
    if (byHand) {
      const x = now.x - done.x, y = now.y - done.y;
      if (byHand === "turn") turnBy(x, y);
      if (byHand === "zoom") at.radius = Math.exp(within(Math.log(at.radius) + y * 0.01 * -Math.log(0.95)));
      if (byHand === "pinch") {
        if (self.enableZoom && now.gap > 0 && done.gap > 0) at.radius = Math.exp(within(Math.log(at.radius * (done.gap / now.gap))));
        if (self.enablePan) moveBy(x, y);
      }
      if (byHand === "move") moveBy(x, y);
      Object.assign(done, now);
    } else if (coast) {
      // The ground covered by a speed that falls off over the step, so the steps add up the same at any frame rate.
      const k = Math.exp(-dt / COAST), go = COAST * 1000 * (1 - k);
      const stopped = coast.kind === "turn" ? turnBy(coast.x * go, coast.y * go) : moveBy(coast.x * go, coast.y * go);
      coast.x *= k; coast.y *= k;
      // At the lowest the camera goes, it still runs on sideways; a target at the edge of its box has nowhere to go.
      if (stopped && coast.kind === "turn") coast.y = 0;
      if ((stopped && coast.kind === "move") || Math.hypot(coast.x, coast.y) * COAST * 1000 < 0.3) coast = null;
    }
    if (zoomTo !== null) {
      const d = Math.log(at.radius), to = d + (zoomTo - d) * (1 - Math.exp(-dt / ZOOM));
      if (Math.abs(zoomTo - to) < 3e-4) { at.radius = Math.exp(zoomTo); zoomTo = null; } else at.radius = Math.exp(to);
    }
    camera.position.setFromSpherical(at).add(target);
    if (camera.position.distanceToSquared(lastPos) < 1e-14 && target.distanceToSquared(lastTarget) < 1e-14) return false;
    lastPos.copy(camera.position); lastTarget.copy(target);
    camera.lookAt(target);
    // So what's laid over the picture before it's drawn goes by this view, not the last.
    camera.updateMatrixWorld();
    return true;
  }

  // ---------- the pointer ----------
  /** Where the hand is: the pointer, or the middle of the first two fingers and how far apart they are. */
  function read() {
    const [a, b] = pointers.values();
    if (!a) return;
    now.x = b ? (a.x + b.x) / 2 : a.x; now.y = b ? (a.y + b.y) / 2 : a.y;
    now.gap = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
  /** A button or finger went down or up: whatever it holds now starts from here. */
  function start(next: Hold | null) {
    hold = next; held = !!next;
    read(); Object.assign(done, now);
    trail = [];
  }
  function holdOf(e: PointerEvent): Hold | null {
    if (e.pointerType === "touch") return pointers.size > 1 ? (self.enablePan || self.enableZoom ? "pinch" : null) : "turn";
    if (e.button === 0) return !(e.ctrlKey || e.metaKey || e.shiftKey) ? "turn" : self.enablePan ? "move" : null;
    if (e.button === 1) return self.enableZoom ? "zoom" : null;
    return e.button === 2 && self.enablePan ? "move" : null;
  }
  function down(e: PointerEvent) {
    if (pointers.size && e.pointerType !== "touch") return;
    if (!pointers.size) { used = false; from.x = e.clientX; from.y = e.clientY; try { el.setPointerCapture(e.pointerId); } catch { /* a pointer that has gone already */ } }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A hand on a model that's running on stops it, as it would the real thing.
    coast = null;
    start(holdOf(e));
    if (hold === "zoom" || hold === "pinch") zoomTo = null;
    trail.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    inputAt = e.timeStamp;
    if (hold) { onGrab(); onInput(); }
  }
  function move(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    if (!p || !held) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size > 1 || Math.hypot(p.x - from.x, p.y - from.y) > CLICK_PX) used = true;
    read();
    if (pointers.size === 1) {
      trail.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      while (trail.length > 2 && e.timeStamp - trail[1].t >= SPEED_MS) trail.shift();
    }
    inputAt = e.timeStamp;
    onInput();
  }
  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) { start(pointers.size > 1 ? "pinch" : "turn"); return; }
    try { el.releasePointerCapture(e.pointerId); } catch { /* it never had it */ }
    const was = hold, a = trail[0], b = trail[trail.length - 1];
    // A release that got lost (dragEnd.ts) arrives as a cancel, and then nothing runs on. Nor does a still hand.
    if (e.type === "pointerup" && used && (was === "turn" || was === "move") && a && b && b.t > a.t && e.timeStamp - b.t < REST_MS) {
      let x = (b.x - a.x) / (b.t - a.t), y = (b.y - a.y) / (b.t - a.t);
      const fast = Math.hypot(x, y) * perPx() * 1000 / MAX_COAST;
      if (fast > 1) { x /= fast; y /= fast; }
      if (x || y) coast = { kind: was, x, y };
    }
    held = false;
    onInput();
    if (was) onRelease(used);
  }

  function wheel(e: WheelEvent) {
    if (!self.enableZoom) return;
    e.preventDefault();
    // A trackpad's pinch arrives as small wheel steps with Ctrl held, though no one is holding it.
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1) * (e.ctrlKey && !ctrl ? 10 : 1);
    if (!delta) return;
    onGrab();
    const now = zoomTo ?? (glide?.far ? glide.dist.to : Math.log(camera.position.distanceTo(target)));
    if (glide) glide.far = false;
    zoomTo = within(now - delta * 0.01 * Math.log(0.95));
    inputAt = e.timeStamp;
    onInput();
    onRelease(true);
  }
  const menu = (e: Event) => { e.preventDefault(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Control") ctrl = e.type === "keydown"; };

  el.style.touchAction = "none";
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("contextmenu", menu);
  window.addEventListener("keydown", key, true);
  window.addEventListener("keyup", key, true);
  return self;
}
