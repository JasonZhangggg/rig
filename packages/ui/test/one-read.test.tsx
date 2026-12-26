// One read from memory, drawn to time: what it says of each speed, and that it moves only when it may.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRef } from "react";
import { firstData, OneRead, stepsOf, type ReadKind, type ReadRow } from "../src/pages/memory/OneRead";

const XMP: ReadRow = { label: "XMP 1, DDR4-3000", timings: { ddr: 4, mts: 3000, cl: 15, rcd: 17, rp: 17, ras: 35 } };
const JEDEC: ReadRow = { label: "Without XMP, DDR4-2133", timings: { ddr: 4, mts: 2133, cl: 15, rcd: 15, rp: 15, ras: 36 } };
const EXPO: ReadRow = { label: "EXPO 1, DDR5-6000", timings: { ddr: 5, mts: 6000, cl: 30, rcd: 38, rp: 38, ras: 96 } };

/** The browser's animations, as far as the read uses them. jsdom has none. */
class Fake {
  static all = new Set<Fake>();
  currentTime = 0; running = false; onfinish: (() => void) | null = null;
  effect = { updateTiming: () => {} };
  constructor() { Fake.all.add(this); }
  play() { this.running = true; }
  pause() { this.running = false; }
  cancel() { this.running = false; Fake.all.delete(this); }
}
const moving = () => [...Fake.all].filter((a) => a.running).length;
let seen: (on: boolean) => void = () => {};
const still = (on: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && /reduced-motion/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  vi.resetModules(); Fake.all.clear(); still(false);
  Object.assign(Element.prototype, { animate: () => new Fake() });
  vi.stubGlobal("IntersectionObserver", class { els = new Set<Element>(); constructor(cb: (e: { target: Element; isIntersecting: boolean }[]) => void) { seen = (on) => act(() => cb([...this.els].map((target) => ({ target, isIntersecting: on })))); } observe(e: Element) { this.els.add(e); } unobserve(e: Element) { this.els.delete(e); } disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete (Element.prototype as Partial<Element>).animate; });

describe("a read drawn to time", () => {
  it("adds up each step in nanoseconds, by which row was open", () => {
    const first = (r: ReadRow, k: ReadKind) => Number(firstData(r.timings, k).toFixed(1));
    expect([first(XMP, "miss"), first(XMP, "empty"), first(XMP, "hit")]).toEqual([32.7, 21.3, 10]);
    expect(first(JEDEC, "miss")).toBe(42.2);
    // DDR5 sends 16 beats, two a tick.
    expect(stepsOf(EXPO.timings, "hit").at(-1)).toMatchObject({ id: "data", ticks: 8 });
  });
  it("says each speed under the name it was given, and stands still on its own", () => {
    render(<OneRead rows={[XMP, JEDEC]} kind="miss" />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("XMP 1, DDR4-3000: 32.7 ns to the first data. Close the old row 11.3 ns, Open the right row 11.3 ns, Find the column 10.0 ns. Without XMP, DDR4-2133: 42.2 ns to the first data. Close the old row 14.1 ns, Open the right row 14.1 ns, Find the column 14.1 ns.");
    expect(screen.queryByRole("slider")).toBeNull();
    expect(Fake.all.size).toBe(0);
  });
});

/** A fresh Rig, which hasn't played the read yet. */
async function scrubbed() {
  const { useReadClock } = await import("../src/pages/memory/readClock"), { OneRead: Read } = await import("../src/pages/memory/OneRead");
  function Page({ kind = "miss" }: { kind?: ReadKind }) { const box = useRef<HTMLDivElement>(null), clock = useReadClock(box); return <div ref={box}><Read rows={[XMP, JEDEC]} kind={kind} scrub={clock} /></div>; }
  return render(<Page />);
}
const moment = () => screen.getByRole("slider").getAttribute("aria-valuetext");

describe("a read that plays", () => {
  it("plays the first time it's on screen, and not again", async () => {
    await scrubbed();
    expect(moving()).toBe(0);
    seen(true);
    expect(moving()).toBeGreaterThan(0);
    act(() => { for (const a of [...Fake.all]) a.onfinish?.(); });
    expect(moving()).toBe(0);
    expect(moment()).toBe("45.9 nanoseconds, Data");
    seen(false); seen(true);
    expect(moving()).toBe(0);
  });
  it("stops off screen, in a hidden window and once it's gone", async () => {
    const page = await scrubbed();
    seen(true); seen(false);
    expect(moving()).toBe(0);
    fireEvent.keyDown(screen.getByRole("slider"), { key: " " });
    seen(true);
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(moving()).toBe(0);
    hidden.mockRestore();
    page.unmount();
    expect(Fake.all.size).toBe(0);
  });
  it("stands finished with reduced motion, and still moves by hand", async () => {
    still(true);
    await scrubbed();
    seen(true);
    expect(moving()).toBe(0);
    expect(moment()).toBe("45.9 nanoseconds, Data");
    fireEvent.keyDown(screen.getByRole("slider"), { key: "Home" });
    expect(moment()).toBe("0.0 nanoseconds, Close the old row");
    for (let i = 0; i < 12; i++) fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
    expect(moment()).toBe("12.0 nanoseconds, Open the right row");
  });
  it("is stopped by a hand on it", async () => {
    await scrubbed();
    seen(true);
    const at = screen.getByRole("slider");
    at.getBoundingClientRect = () => ({ left: 0, width: 480 }) as DOMRect;
    fireEvent(at, new MouseEvent("pointerdown", { bubbles: true, clientX: 200, buttons: 1 }));
    expect(moving()).toBe(0);
    expect(moment()).toBe("20.0 nanoseconds, Open the right row");
  });
});
