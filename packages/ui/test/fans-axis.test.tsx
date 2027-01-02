// The Fans card's day names under its columns, in a narrow tile and a wide one.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FanTrend } from "@rig/core";
import { FansCard } from "../src/pages/overview/FansCard";

const SLICE = 6 * 3_600_000;
const start = new Date(2026, 11, 1).getTime();
const trend: FanTrend = { columns: Array.from({ length: 16 }, (_, i) => ({ from: start + i * SLICE, rpm: 900 + i * 10, level: 0.5 })), scale: 1050 };
const fans = [{ label: "Fan 1", rpm: 900, max: 2000 }];

const axisAt = (width: number) => {
  vi.stubGlobal("ResizeObserver", class {
    constructor(private cb: ResizeObserverCallback) {}
    observe() { this.cb([{ contentRect: { width, height: 14 } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
    disconnect() {}
    unobserve() {}
  });
  const { container } = render(<FansCard fans={fans as never} trend={trend} />);
  return [...container.querySelectorAll<HTMLElement>(".pl-axis > span")].map((s) => ({
    text: s.textContent!, at: s.classList.contains("now") ? width : (parseFloat(s.style.left) / 100) * width,
  }));
};

describe("Fans day names", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  // In a narrow tile "Mon" ran into "Now".
  it("names only the days it has room for in a narrow tile, never closer than a name's width or into Now", () => {
    const names = axisAt(100);
    expect(names.at(-1)!.text).toBe("Today");
    names.slice(1).forEach((n, i) => expect(n.at - names[i].at).toBeGreaterThanOrEqual(30));
  });

  it("names every day that starts in the chart in a wide tile", () => {
    expect(axisAt(600).map((n) => n.text)).toHaveLength(5);
  });
});
