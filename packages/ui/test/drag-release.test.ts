import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { endDragsOnRelease } from "../src/dragEnd";
import { createOrbit } from "../src/orbit3d";

// jsdom has no pointer events or pointer capture; these stand in for what WebView2 gives the 3D views.
beforeAll(() => {
  if (typeof window.PointerEvent !== "function") {
    class PointerEvent extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
        this.pointerType = init.pointerType ?? "";
      }
    }
    Object.assign(globalThis, { PointerEvent });
  }
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});

let stop = () => {};
afterEach(() => stop());

/** A 3D view as Rig builds one: a camera turned by hand on a 600 × 400 stage, drawn after every event. */
function view({ fixed }: { fixed: boolean }) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 600 });
  Object.defineProperty(el, "clientHeight", { value: 400 });
  document.body.append(el);
  const camera = new THREE.PerspectiveCamera(32, 1.5, 0.1, 100);
  camera.position.set(0, 2, 10);
  const controls = createOrbit(camera, el, { minDistance: 1, maxDistance: 50 });
  const undo = fixed ? endDragsOnRelease(el) : () => {};
  stop = () => { undo(); controls.dispose(); el.remove(); };
  const at = { x: 300, y: 200 };
  const send = (target: EventTarget, type: string, buttons: number) => {
    target.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", button: 0, buttons, clientX: at.x, clientY: at.y, bubbles: true }));
    controls.update(1 / 60);
  };
  return {
    el, camera,
    press: () => send(el, "pointerdown", 1),
    /** Moves the mouse with the button held (1) or not (0); pointer capture sends every move to the view. */
    move: (dx: number, buttons: number) => { at.x += dx; send(el, "pointermove", buttons); },
    frames: (n: number) => { for (let i = 0; i < n; i++) controls.update(1 / 60); },
    angle: () => Math.atan2(camera.position.x, camera.position.z),
  };
}

describe("turning a 3D view with the mouse", () => {
  it("stops turning when the button is let go outside the window and no release reaches the view", () => {
    for (const fixed of [false, true]) {
      const v = view({ fixed });
      v.press();
      v.move(-120, 1);
      const turned = v.angle();
      expect(Math.abs(turned)).toBeGreaterThan(0.1);
      // Let go outside the window: WebView2 sends no pointerup. Then the mouse comes back over the view.
      v.move(50, 0);
      v.move(50, 0);
      if (fixed) expect(v.angle()).toBeCloseTo(turned, 6);
      else expect(v.angle()).not.toBeCloseTo(turned, 2); // the bug, as it was: still turning with no button down
      stop();
    }
  });

  it("stops turning when the window loses focus mid-drag", () => {
    const v = view({ fixed: true });
    v.press();
    v.move(-120, 1);
    const turned = v.angle();
    window.dispatchEvent(new Event("blur"));
    v.frames(30);
    v.move(50, 1);
    expect(v.angle()).toBeCloseTo(turned, 6);
  });

  it("stops turning when the view loses the pointer without a release", () => {
    const v = view({ fixed: true });
    v.press();
    v.move(-120, 1);
    const turned = v.angle();
    v.el.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1, pointerType: "mouse" }));
    v.move(50, 1);
    expect(v.angle()).toBeCloseTo(turned, 6);
  });

  it("never takes a lost release for a click on a part", () => {
    const v = view({ fixed: true });
    let clicks = 0;
    v.el.addEventListener("pointerup", () => clicks++);
    v.press();
    v.move(-2, 1);
    v.move(2, 0);
    expect(clicks).toBe(0);
  });

  it("still turns normally, and a drag after a normal release works", () => {
    const v = view({ fixed: true });
    v.press();
    v.move(-120, 1);
    const first = v.angle();
    expect(Math.abs(first)).toBeGreaterThan(0.1);
    v.el.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "mouse", button: 0, buttons: 0, bubbles: true }));
    v.press();
    v.move(-120, 1);
    expect(Math.abs(v.angle())).toBeGreaterThan(Math.abs(first) + 0.1);
  });
});
