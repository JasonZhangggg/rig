// Handling a 3D view: the model is where the pointer puts it on the very next frame, it runs on from the speed it was let
// go at, and none of it depends on how many frames a second the screen shows.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { createOrbit, type Orbit } from "../src/orbit3d";

beforeAll(() => {
  if (typeof window.PointerEvent !== "function") {
    class PointerEvent extends MouseEvent {
      pointerId: number; pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; this.pointerType = init.pointerType ?? ""; }
    }
    Object.assign(globalThis, { PointerEvent });
  }
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});

let orbit: Orbit | null = null;
afterEach(() => { orbit?.dispose(); orbit = null; });
const H = 600;
function view(fps = 60, limits = {}) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientHeight", { value: H });
  const camera = new THREE.PerspectiveCamera(32, 1.5, 0.1, 100);
  camera.position.set(0, 3, 10);
  orbit?.dispose();
  const o = orbit = createOrbit(camera, el, { minDistance: 4, maxDistance: 22, maxPolarAngle: Math.PI * 0.49, ...limits });
  let t = 1000;
  const send = (type: string, x: number, y: number, more: PointerEventInit = {}) => {
    const e = new PointerEvent(type, { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true, ...more });
    Object.defineProperty(e, "timeStamp", { value: t });
    el.dispatchEvent(e);
  };
  const sph = () => new THREE.Spherical().setFromVector3(camera.position.clone().sub(o.target));
  o.update(1 / fps);
  return {
    o, camera, el, send,
    frame: () => { t += 1000 / fps; return o.update(1 / fps); },
    run(seconds: number) { for (let i = 0; i < Math.round(seconds * fps); i++) { t += 1000 / fps; o.update(1 / fps); } },
    wait: (ms: number) => { t += ms; },
    angle: () => sph().theta, phi: () => sph().phi, dist: () => sph().radius,
    wheel: (deltaY: number, more: WheelEventInit = {}) => el.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true, ...more })),
  };
}
const px = (n: number) => (2 * Math.PI * n) / H;

describe("dragging a 3D view", () => {
  it("puts the model where the pointer is on the next frame, all the way, at any frame rate", () => {
    for (const fps of [30, 60, 120, 165]) {
      const v = view(fps);
      v.send("pointerdown", 300, 300);
      for (let i = 1; i <= 20; i++) {
        v.wait(1000 / fps);
        v.send("pointermove", 300 + i * 4, 300);
        v.o.update(1 / fps);
        expect(v.angle()).toBeCloseTo(-px(i * 4), 9);
      }
    }
  });

  it("stays put while it's held still, and when it's let go after that", () => {
    const v = view();
    v.send("pointerdown", 300, 300);
    for (let i = 1; i <= 10; i++) { v.wait(16); v.send("pointermove", 300 + i * 10, 300); v.frame(); }
    const at = v.angle();
    v.run(0.2);
    expect(v.angle()).toBe(at);
    v.send("pointerup", 400, 300);
    v.run(1);
    expect(v.angle()).toBe(at);
    expect(v.o.moving).toBe(false);
  });

  it("runs on from the speed it was let go at and slows to a stop, by the same way at any frame rate", () => {
    const turned = [60, 120, 144, 165].map((fps) => {
      const v = view(fps), step = 1000 / fps, speed = 0.4; // px a ms
      v.send("pointerdown", 100, 300);
      let x = 100;
      for (let t = step; t <= 300; t += step) { v.frame(); x = 100 + t * speed; v.send("pointermove", x, 300); v.o.update(0); }
      const at = v.angle();
      v.send("pointerup", x, 300);
      v.frame();
      // The first frame after goes on at the speed of the hand.
      expect(Math.abs(v.angle() - at)).toBeGreaterThan(px(speed * step) * 0.9);
      expect(Math.abs(v.angle() - at)).toBeLessThan(px(speed * step) * 1.01);
      v.run(0.3);
      const after = Math.abs(v.angle() - at);
      v.run(3);
      expect(v.o.moving).toBe(false);
      const all = Math.abs(v.angle() - at);
      expect(after / all).toBeGreaterThan(0.55);
      return all;
    });
    for (const t of turned) expect(t).toBeCloseTo(turned[0], 1);
    expect(turned[0]).toBeGreaterThan(px(0.4 * 200));
    expect(turned[0]).toBeLessThan(px(0.4 * 300));
  });

  it("stops under a hand put on it while it runs on", () => {
    const v = view();
    v.send("pointerdown", 100, 300);
    for (let i = 1; i <= 10; i++) { v.wait(16); v.send("pointermove", 100 + i * 10, 300); v.frame(); }
    v.send("pointerup", 200, 300);
    v.run(0.1);
    v.send("pointerdown", 250, 300);
    const at = v.angle();
    v.run(0.2);
    expect(v.angle()).toBe(at);
  });

  it("never spins faster than the eye can follow, however hard the flick", () => {
    const v = view();
    v.send("pointerdown", 100, 300);
    for (let i = 1; i <= 5; i++) { v.wait(16); v.send("pointermove", 100 + i * 150, 300); v.frame(); }
    const at = v.angle();
    v.send("pointerup", 850, 300);
    v.frame();
    const by = Math.abs(Math.atan2(Math.sin(v.angle() - at), Math.cos(v.angle() - at)));
    expect(by * 60).toBeLessThan(7.1);
  });

  it("keeps the camera above the floor and off the pole, and turns back at once from there", () => {
    const v = view();
    v.send("pointerdown", 300, 300);
    v.send("pointermove", 300, -900); v.frame();
    expect(v.phi()).toBeCloseTo(Math.PI * 0.49, 6);
    v.send("pointermove", 300, -890); v.frame();
    expect(v.phi()).toBeCloseTo(Math.PI * 0.49 - px(10), 6);
    v.send("pointermove", 300, 5000); v.frame();
    expect(v.phi()).toBeGreaterThan(0);
    expect(Number.isFinite(v.camera.quaternion.x)).toBe(true);
  });

  it("moves the view with the right button or Shift, no further than its box, and not at all where it's fixed", () => {
    for (const how of [{ button: 2 }, { button: 0, shiftKey: true }]) {
      const v = view();
      v.o.bounds = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
      const was = v.angle();
      v.send("pointerdown", 300, 300, how);
      v.send("pointermove", 260, 300); v.frame();
      expect(v.o.target.x).toBeGreaterThan(0.1);
      expect(v.angle()).toBeCloseTo(was, 6);
      v.send("pointermove", -4000, 300); v.frame();
      expect(v.o.target.x).toBe(1);
      const fixed = view();
      fixed.o.enablePan = false;
      fixed.send("pointerdown", 300, 300, how);
      fixed.send("pointermove", 260, 300); fixed.frame();
      expect(fixed.o.target.x).toBe(0);
    }
  });
});

describe("zooming a 3D view", () => {
  it("eases to the wheel's distance in a few frames, never in one step, and stops at the limits", () => {
    const v = view(), from = v.dist();
    v.wheel(-300);
    v.frame();
    const first = from - v.dist();
    v.run(0.12);
    const soon = from - v.dist();
    v.run(1);
    const all = from - v.dist();
    expect(all).toBeCloseTo(from * (1 - 0.95 ** 3), 2);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(all * 0.2);
    expect(soon).toBeGreaterThan(all * 0.55);
    for (let i = 0; i < 40; i++) v.wheel(-500);
    v.run(2);
    expect(v.dist()).toBeCloseTo(4, 3);
    for (let i = 0; i < 80; i++) v.wheel(500);
    v.run(2);
    expect(v.dist()).toBeCloseTo(22, 2);
  });

  it("leaves the wheel to the page where the view doesn't zoom", () => {
    const v = view();
    v.o.enableZoom = false;
    const e = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
    v.el.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it("zooms with two fingers and turns with one", () => {
    const v = view(), from = v.dist(), touch = { pointerType: "touch" };
    v.send("pointerdown", 300, 300, touch);
    v.send("pointermove", 320, 300, touch); v.frame();
    expect(v.angle()).toBeCloseTo(-px(20), 6);
    v.send("pointerdown", 420, 300, { ...touch, pointerId: 2 });
    v.frame();
    expect(v.dist()).toBeCloseTo(from, 6);
    v.send("pointermove", 520, 300, { ...touch, pointerId: 2 }); v.frame();
    expect(v.dist()).toBeCloseTo(from / 2, 4);
    const at = v.angle();
    // Lifting one finger carries on with the other from where it is.
    v.send("pointerup", 520, 300, { ...touch, pointerId: 2 }); v.frame();
    expect(v.angle()).toBeCloseTo(at, 9);
  });
});

describe("a glide to another view", () => {
  it("ends exactly there, by the same way at any frame rate", () => {
    const half = [60, 144].map((fps) => {
      const v = view(fps), to = new THREE.Vector3(8, 4, -2), aim = new THREE.Vector3(0.5, 1, 0);
      v.o.glideTo(to, aim);
      v.run(0.25);
      const at = v.camera.position.clone();
      v.run(2);
      expect(v.camera.position.distanceTo(to)).toBeLessThan(1e-6);
      expect(v.o.target.distanceTo(aim)).toBe(0);
      expect(v.o.moving).toBe(false);
      return at;
    });
    expect(half[0].distanceTo(half[1])).toBeLessThan(0.02);
  });

  it("gives way to a drag without a jump, while the rest of it carries on", () => {
    const v = view();
    v.o.glideTo(new THREE.Vector3(12, 1, 0), new THREE.Vector3(1, 0, 0));
    v.run(0.15);
    const before = v.camera.position.clone();
    v.frame();
    const step = v.camera.position.distanceTo(before);
    v.send("pointerdown", 300, 300);
    v.send("pointermove", 302, 300);
    const at = v.angle();
    v.frame();
    expect(v.angle()).toBeCloseTo(at - px(2), 6);
    expect(v.camera.position.distanceTo(before)).toBeLessThan(step * 2 + 0.3);
    v.run(2);
    // The hand has the turn; where the view looks still gets there.
    expect(v.angle()).toBeCloseTo(at - px(2), 6);
    expect(v.o.target.x).toBeCloseTo(1, 6);
  });

  it("sent elsewhere halfway, changes course without a jump in speed", () => {
    const v = view(120);
    v.o.glideTo(new THREE.Vector3(10, 3, 0), new THREE.Vector3());
    v.run(0.15);
    const a = v.angle(); v.frame();
    const b = v.angle(); v.o.glideTo(new THREE.Vector3(-10, 3, 0), new THREE.Vector3()); v.frame();
    const c = v.angle();
    expect(b - a).toBeGreaterThan(0);
    expect(c - b).toBeGreaterThan((b - a) * 0.4);
  });
});
