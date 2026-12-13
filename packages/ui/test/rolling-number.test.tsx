// A result that counts up to its value: the digits move, screen readers get only the final value, and with reduced
// motion the value shows at once.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RollingNumber } from "../src/components/RollingNumber";

const gb = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} GB`;
const frames = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
/** What a sighted person sees: the moving digits while they roll, the value once they're done. */
const seen = (el: HTMLElement) => (el.querySelector("[aria-hidden]") ?? el).textContent;
/** What a screen reader gets. */
const spoken = (el: HTMLElement) => (el.querySelector(".sr-only") ?? el).textContent;

beforeEach(() => {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
});
afterEach(() => { cleanup(); delete document.documentElement.dataset.motion; });

describe("RollingNumber", () => {
  it("counts up from 0 to the value in its own format, telling screen readers only the value", async () => {
    const { container } = render(<RollingNumber value={1.6} format={gb} />);
    const el = container.firstElementChild as HTMLElement;
    expect(seen(el)).toBe("+0.0 GB");
    expect(spoken(el)).toBe("+1.6 GB");
    expect(el.querySelector("[aria-hidden='true']")).toBeTruthy();

    await frames(300);
    const mid = seen(el)!;
    expect(mid).toMatch(/^\+\d\.\d GB$/);
    expect(mid).not.toBe("+0.0 GB");
    expect(mid).not.toBe("+1.6 GB");
    expect(spoken(el)).toBe("+1.6 GB");

    await frames(600);
    // Done: one plain value, nothing hidden and nothing doubled.
    expect(el.textContent).toBe("+1.6 GB");
    expect(el.querySelector("[aria-hidden]")).toBeNull();
    expect(el.querySelector(".sr-only")).toBeNull();
    expect(el.classList.contains("num")).toBe(true); // tabular figures, so the width holds as digits change
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a new result rolls on from the old value, not from 0", async () => {
    const { container, rerender } = render(<RollingNumber value={2} format={gb} />);
    await frames(1000);
    rerender(<RollingNumber value={-1} format={gb} />);
    const el = container.firstElementChild as HTMLElement;
    expect(seen(el)).toBe("+2.0 GB");
    expect(spoken(el)).toBe("−1.0 GB");
    await frames(100);
    const mid = Number(seen(el)!.replace("−", "-").replace(" GB", ""));
    expect(mid).toBeLessThan(2);
    expect(mid).toBeGreaterThan(-1);
    await frames(1000);
    expect(el.textContent).toBe("−1.0 GB");
  });

  it("rolls a few figures in one sentence together", async () => {
    const { container } = render(<RollingNumber value={[40, 25]} format={([a, b]) => `${Math.round(a)}% → ${Math.round(b)}%`} />);
    const el = container.firstElementChild as HTMLElement;
    expect(seen(el)).toBe("0% → 0%");
    await frames(1000);
    expect(el.textContent).toBe("40% → 25%");
  });

  it("the same value again doesn't roll", async () => {
    const { container, rerender } = render(<RollingNumber value={3} format={gb} />);
    await frames(1000);
    rerender(<RollingNumber value={3} format={gb} />);
    expect((container.firstElementChild as HTMLElement).querySelector("[aria-hidden]")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("with reduced motion, shows the value at once", () => {
    document.documentElement.dataset.motion = "reduce";
    const { container } = render(<RollingNumber value={1.6} format={gb} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.textContent).toBe("+1.6 GB");
    expect(el.querySelector("[aria-hidden]")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits until it's on screen, and stops when it goes away", async () => {
    let show: (() => void) | undefined;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) { show = () => cb([{ isIntersecting: true }]); }
      observe() {}
      disconnect() {}
    });
    try {
      const { container, unmount } = render(<RollingNumber value={1.6} format={gb} />);
      const el = container.firstElementChild as HTMLElement;
      await frames(1000);
      expect(seen(el)).toBe("+0.0 GB");
      act(() => show!());
      await frames(300);
      expect(seen(el)).not.toBe("+0.0 GB");
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
