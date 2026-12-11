// The line chart's readout: the nearest reading's time and values, by pointer, keys or a pinned moment.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { HistoryPoint } from "@rig/core";
import { LineChart } from "../src/chart";

const t0 = new Date(2026, 10, 18, 20, 0).getTime();
const points: HistoryPoint[] = Array.from({ length: 30 }, (_, i) => ({ t: t0 + i * 6e4, cpu: 50 + i, gpu: 60 + i, busy: false }));
const series = [{ key: "cpu" as const, cls: "cpu" }, { key: "gpu" as const, cls: "gpu" }];
// jsdom has no PointerEvent, so a pointer would carry no position; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}
const live = () => document.querySelector("[aria-live]")!.textContent;
const card = () => document.querySelector(".tip");

afterEach(() => cleanup());

describe("LineChart readout", () => {
  it("moves one reading with the arrow keys, ten with Shift, and hides with Escape", () => {
    render(<LineChart points={points} series={series} label="Temperatures" />);
    const chart = screen.getByRole("img", { name: "Temperatures" });
    expect(chart.getAttribute("tabindex")).toBe("0");
    expect(live()).toBe("");

    fireEvent.keyDown(chart, { key: "ArrowRight" });
    expect(live()).toMatch(/: Processor 50°C, Graphics card 60°C$/);
    expect(card()!.textContent).toMatch(/^8:00\sPMProcessor50°CGraphics card60°C$/);
    expect(document.querySelectorAll(".chart-dot")).toHaveLength(2);

    fireEvent.keyDown(chart, { key: "ArrowRight", shiftKey: true });
    expect(live()).toMatch(/Processor 60°C, Graphics card 70°C$/);
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(live()).toMatch(/Processor 59°C/);
    fireEvent.keyDown(chart, { key: "End" });
    expect(live()).toMatch(/Processor 79°C/);

    fireEvent.keyDown(chart, { key: "Escape" });
    expect(live()).toBe("");
    expect(card()).toBeNull();
  });

  it("opens on the pinned moment's card, which stays with the chart when the page scrolls", () => {
    render(<LineChart points={points} series={series} pin={t0 + 10 * 6e4} label="Temperatures" />);
    expect(card()!.textContent).toMatch(/^8:10\sPMProcessor60°CGraphics card70°C$/);
    // The sentence under the chart says the reading, so the card doesn't say it twice.
    expect(card()!.getAttribute("aria-hidden")).toBe("true");
    fireEvent.scroll(window);
    expect(card()!.textContent).toMatch(/^8:10\sPM/);
  });

  it("draws three gridlines at most, each with its figure", () => {
    const { unmount } = render(<LineChart points={points} series={series} label="Temperatures" />);
    const figures = () => [...document.querySelectorAll(".chart-grid")].map((l) => l.nextElementSibling!.textContent);
    expect(figures()).toEqual(["40°", "60°", "80°"]);
    unmount();
    render(<LineChart points={points} series={series} unit="percent" label="Load" />);
    expect(figures()).toEqual(["0%", "50%", "100%"]);
  });

  it("in a narrow chart, puts the pinned moment in a line of text above the plot, not in a card over the line", () => {
    render(<LineChart points={points} series={series} pin={t0 + 10 * 6e4} w={400} label="Temperatures" />);
    expect(card()).toBeNull();
    const line = screen.getByRole("img", { name: "Temperatures" }).previousElementSibling!;
    expect(line.textContent).toMatch(/^8:10\sPMProcessor60°CGraphics card70°C$/);
    fireEvent.keyDown(screen.getByRole("img", { name: "Temperatures" }), { key: "ArrowRight" });
    expect(card()!.textContent).toMatch(/^8:11\sPMProcessor61°C/);
  });

  it("shows load in percent and holds a pinned moment, letting go on Escape", () => {
    let unpinned = false;
    render(<LineChart points={points} series={series} unit="percent" pin={t0 + 10 * 6e4 + 1000} onUnpin={() => { unpinned = true; }} label="Load" />);
    expect(live()).toMatch(/: Processor 60%, Graphics card 70%$/);
    const chart = screen.getByRole("img", { name: "Load" });
    fireEvent.keyDown(chart, { key: "Escape" });
    expect(live()).toBe("");
    expect(unpinned).toBe(true);
  });

  it("shows the reading nearest the pointer and hides when it leaves", () => {
    render(<LineChart points={points} series={series} />);
    const chart = screen.getByRole("img", { name: "Temperature history" });
    chart.getBoundingClientRect = () => ({ left: 0, top: 0, width: 860, height: 300, right: 860, bottom: 300, x: 0, y: 0, toJSON: () => ({}) });
    // The plot runs from x 40 to 844; its far end is the last reading.
    fireEvent.pointerMove(chart, { clientX: 844, pointerType: "mouse" });
    expect(live()).toMatch(/Processor 79°C/);
    fireEvent.pointerLeave(chart, { pointerType: "mouse" });
    expect(live()).toBe("");
  });

  it("keeps the limit's label clear of a line that runs along the limit at the right end", () => {
    // A game that sat just over its 88° limit for the last stretch, as the graphics card does in a hot session.
    const hot: HistoryPoint[] = Array.from({ length: 30 }, (_, i) => ({ t: t0 + i * 6e4, cpu: 60, gpu: i < 20 ? 75 + i * 0.6 : 89.5, busy: false }));
    render(<LineChart points={hot} series={series} limit={{ v: 88, label: "88°C limit" }} label="Temperatures" />);
    const label = document.querySelector<SVGTextElement>(".chart-limit-label")!;
    const right = Number(label.getAttribute("x")), base = Number(label.getAttribute("y"));
    // The label's box: about 6.5px a character at 12px, from its baseline up to its cap height.
    const box = { l: right - label.textContent!.length * 6.5, r: right, t: base - 11, b: base + 2 };
    for (const line of document.querySelectorAll(".chart-line")) {
      const pts = [...line.getAttribute("d")!.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
      for (let k = 1; k < pts.length; k++) {
        const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
        for (let x = Math.max(ax, box.l); x <= Math.min(bx, box.r); x++) {
          const yy = ay + ((by - ay) * (x - ax)) / (bx - ax || 1);
          expect(yy < box.t || yy > box.b, `line at ${x},${yy.toFixed(1)} runs through the label`).toBe(true);
        }
      }
    }
  });
});
