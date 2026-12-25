// What moves by itself stops when nobody can see it move: off screen, in a hidden window, with motion turned down, and once
// it's gone from the page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Loops, whileSeen } from "../src/motion";

let seen: (on: boolean) => void, reduced: boolean, tell: () => void;
beforeEach(() => {
  reduced = false;
  vi.stubGlobal("matchMedia", (media: string) => ({ media, get matches() { return reduced; }, addEventListener: (_: string, fn: () => void) => { tell = fn; }, removeEventListener() {} }));
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private fn: (e: object[]) => void) {}
    observe(target: Element) { seen = (isIntersecting) => this.fn([{ target, isIntersecting }]); }
    unobserve() {} disconnect() {}
  });
});
const hide = (state: string) => { Object.defineProperty(document, "visibilityState", { value: state, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
afterEach(() => { hide("visible"); document.documentElement.removeAttribute("data-motion"); vi.unstubAllGlobals(); });

/** A turning fan: what the browser was last told to do with it. */
function fan() {
  const el = document.createElement("div"), host = document.createElement("div"), did: string[] = [];
  const a = { play: () => did.push("play"), pause: () => did.push("pause"), cancel: () => did.push("cancel"), updatePlaybackRate: (r: number) => did.push(`rate ${r}`) };
  el.animate = (() => a) as unknown as typeof el.animate;
  const loops = new Loops(), stop = loops.watch(host), loop = loops.add(el, [], 1000);
  loop.pace(1);
  return { did, stop, loop, last: () => did.filter((d) => !d.startsWith("rate")).at(-1) };
}

describe("a turning fan", () => {
  it("turns only while it's on screen", () => {
    const f = fan();
    expect(f.last()).toBe("pause");
    seen(true); expect(f.last()).toBe("play");
    seen(false); expect(f.last()).toBe("pause");
    f.stop();
  });
  it("stands still in a hidden window, and turns again when it shows", () => {
    const f = fan(); seen(true);
    hide("hidden"); expect(f.last()).toBe("pause");
    hide("visible"); expect(f.last()).toBe("play");
    f.stop();
  });
  it("stands still with reduced motion, from Windows or from Rig's own setting", async () => {
    const f = fan(); seen(true);
    reduced = true; tell(); expect(f.last()).toBe("pause");
    reduced = false; tell(); expect(f.last()).toBe("play");
    document.documentElement.setAttribute("data-motion", "reduce");
    await vi.waitFor(() => expect(f.last()).toBe("pause"));
    f.stop();
  });
  it("is gone from the browser when it leaves the page", () => {
    const f = fan(); seen(true); f.stop();
    expect(f.last()).toBe("cancel");
  });
  it("isn't told a pace again for a flicker, stops at 0 and starts again from it", () => {
    const f = fan(); seen(true); f.did.length = 0;
    f.loop.pace(1.02); expect(f.did).toEqual([]);
    f.loop.pace(1.5); expect(f.did[0]).toBe("rate 1.5");
    f.loop.pace(0); expect(f.last()).toBe("pause");
    f.loop.pace(1); expect(f.last()).toBe("play");
    f.stop();
  });
});

it("tells a piece to stop when it's taken away while running", () => {
  const did: boolean[] = [], stop = whileSeen(document.createElement("div"), (on) => did.push(on));
  seen(true); stop();
  expect(did).toEqual([true, false]);
});
