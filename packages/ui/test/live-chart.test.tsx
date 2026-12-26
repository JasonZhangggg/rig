// A live chart: its numbers are calm, its line's points are the readings, and pointing at it says the value there.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reading } from "@rig/core";
import { Calm } from "../src/calm";
import { BigChart } from "../src/pages/simple/BigChart";

vi.mock("../src/components/sheet/SensorTable", () => ({ useOverDay: () => undefined }));
afterEach(cleanup);

const T = 1_800_000_000_000, points = (n: number, of: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ t: T + i * 1000, v: of(i) }));
const read = (value: number, type: Reading["type"] = "clock") => [{ id: "a", part: "cpu", name: "Core", type, value } as Reading];

describe("the numbers on screen", () => {
  it("are the average of the last three seconds where they flicker, and as they come where they don't", () => {
    const calm = new Calm();
    expect(calm.of(read(2000), T)[0].value).toBe(2000);
    expect(calm.of(read(4000), T + 1000)[0].value).toBe(3000);
    expect(calm.of(read(3000), T + 2000)[0].value).toBe(3000);
    expect(calm.of(read(3000), T + 3000)[0].value).toBeCloseTo(3333.3);
    const warm = new Calm();
    warm.of(read(40, "temperature"), T);
    expect(warm.of(read(60, "temperature"), T + 1000)[0].value).toBe(60);
  });
  it("say 0 at once, and forget what came before a break", () => {
    const calm = new Calm();
    calm.of(read(80, "load"), T);
    expect(calm.of(read(0, "load"), T + 1000)[0].value).toBe(0);
    expect(calm.of(read(50, "load"), T + 60_000)[0].value).toBe(50);
  });
});

describe("a live chart", () => {
  const draw = (n: number) => <BigChart title="Usage" unit="%" scale={{ from: 0, to: 100, ticks: [0, 25, 50, 75, 100] }} points={points(n, (i) => i)} now={42} say={(v) => String(Math.round(v))} />;
  const box = () => { const el = screen.getByRole("slider"); el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 330, right: 600, bottom: 330, x: 0, y: 0, toJSON: () => "" }); return el; };

  const point = (el: Element, x: number) => fireEvent(el, new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: 50, buttons: 1 }));

  it("says the value in a card at the pointer, and leaves the figures over it alone", () => {
    render(draw(61));
    const plot = box(), over = document.querySelector(".sp-h")!.textContent;
    point(plot, 300);
    expect(document.querySelector(".sp-tip")!.textContent).toBe("30% 30 s ago");
    expect(document.querySelector(".sp-h")!.textContent).toBe(over);
    // On the right half the card stands to the left of the point, so it stays inside and off it.
    point(plot, 590);
    expect(document.querySelector<HTMLElement>(".sp-tip")!.dataset.side).toBe("left");
    fireEvent.pointerLeave(plot);
    expect(document.querySelector(".sp-tip")).toBeNull();
  });
  it("says the same from the keyboard", () => {
    render(draw(61));
    fireEvent.keyDown(box(), { key: "Home" });
    expect(document.querySelector(".sp-tip")!.textContent).toBe("0% 1 min ago");
  });
  it("tints what's under the line, and labels 0 and 100%", () => {
    render(draw(61));
    expect(document.querySelectorAll(".sp-plot .wash")).toHaveLength(1);
    expect([...document.querySelectorAll(".sp-y span")].map((s) => s.textContent)).toEqual(["0%", "25%", "50%", "75%", "100%"]);
  });
  it("runs a new reading in from the right at the speed of time, and stands still for someone who asked for less motion", () => {
    const moved: Keyframe[][] = [], animate = vi.fn(function (this: Element, frames: Keyframe[], o: KeyframeAnimationOptions) { if (this.hasAttribute("data-flow")) { moved.push(frames); expect(o.easing).toBe("linear"); } return { cancel() {} } as Animation; });
    Element.prototype.animate = animate as never;
    try {
      const { rerender } = render(draw(60));
      expect(moved).toHaveLength(0);
      act(() => rerender(draw(61)));
      // A second is a sixtieth of the minute it shows.
      expect(moved[0][0].transform).toBe("translateX(1.667%)");
      expect(moved[0][1].transform).toBe("none");
      moved.length = 0;
      document.documentElement.dataset.motion = "reduce";
      act(() => rerender(draw(62)));
      expect(moved).toHaveLength(0);
    } finally { delete (Element.prototype as { animate?: unknown }).animate; delete document.documentElement.dataset.motion; }
  });
});
