// Evenings with short sessions close together: each name written beside its pill or bar stays in its own free lane.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EveningSession, WeekEvenings } from "@rig/core";
import { WeekCard } from "../src/pages/overview/WeekCard";

const DAY = 86_400_000;
const session = (game: string, start: number, hours: number, kind: EveningSession["kind"] = "played"): EveningSession =>
  ({ from: 0, to: 0, start, hours, game, kind });
// Three short evenings packed into the first two hours, then a long one: the case that used to write names over each other.
const busy = [session("Slay the Spire 2", 0.2, 0.3), session("Microsoft Flight Simulator 2024", 0.7, 0.2, "hot"), session("Counter-Strike 2", 1.1, 0.25), session("TFT", 4, 2)];
const week: WeekEvenings = {
  days: Array.from({ length: 7 }, (_, i) => ({ day: Date.UTC(2026, 11, 1) + i * DAY, sessions: i === 6 ? busy : [] })),
  hours: 3,
};

type Span = { from: number; to: number };
const overlaps = (a: Span, b: Span) => a.from < b.to - 0.01 && b.from < a.to - 0.01;
const pct = (el: HTMLElement, prop: "left" | "width") => parseFloat(el.style[prop]);

describe("Evenings names", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("keeps each pill's outside name between its pill and the next evening, on whichever side has more room", () => {
    const { container } = render(<WeekCard week={week} recorded name="Atlas" />);
    const pills = [...container.querySelectorAll<HTMLElement>(".pl-tl-pill")];
    expect(pills).toHaveLength(busy.length);
    const marks = pills.map((p): Span => ({ from: pct(p, "left"), to: pct(p, "left") + pct(p, "width") }));
    pills.forEach((p, i) => {
      const room = Number(p.style.getPropertyValue("--room")) * pct(p, "width");
      expect(room).toBeGreaterThanOrEqual(0);
      const label: Span = p.dataset.side === "before" ? { from: marks[i].from - room, to: marks[i].from } : { from: marks[i].to, to: marks[i].to + room };
      expect(label.from).toBeGreaterThanOrEqual(-0.01);
      expect(label.to).toBeLessThanOrEqual(100 + 0.01);
      marks.forEach((m, j) => { if (j !== i) expect(overlaps(label, m)).toBe(false); });
      pills.forEach((q, j) => {
        if (j === i) return;
        const r = Number(q.style.getPropertyValue("--room")) * pct(q, "width");
        const other: Span = q.dataset.side === "before" ? { from: marks[j].from - r, to: marks[j].from } : { from: marks[j].to, to: marks[j].to + r };
        expect(overlaps(label, other)).toBe(false);
      });
    });
  });

  it("stops each thin bar's name before the next evening starts", () => {
    const { container } = render(<WeekCard week={week} recorded name="Atlas" style="thin" />);
    const bars = [...container.querySelectorAll<HTMLElement>(".pl-tl-bar")];
    expect(bars).toHaveLength(busy.length);
    bars.forEach((b, i) => {
      const end = pct(b, "left") + Number(b.style.getPropertyValue("--reach")) * pct(b, "width");
      const next = bars[i + 1] ? pct(bars[i + 1], "left") : 100;
      expect(end).toBeLessThanOrEqual(next + 0.01);
    });
  });

  // In a narrow tile "6 PM" and the hours after it ran together into "6 PM8 9 101112".
  it("names fewer hours under a narrow lane, never two closer than a label's width", () => {
    const lane = 200;
    vi.stubGlobal("ResizeObserver", class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() { this.cb([{ contentRect: { width: lane, height: 20 } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
      disconnect() {}
      unobserve() {}
    });
    const { container } = render(<WeekCard week={week} recorded name="Atlas" />);
    const ticks = [...container.querySelectorAll(".pl-tl-ticks > span")];
    const axis = ticks.length - 1;
    const named = ticks.map((t, h) => ({ h, text: t.textContent })).filter((t) => t.text);
    expect(named[0].text).toBe("6 PM");
    expect(named.length).toBeGreaterThan(1);
    named.slice(1).forEach((t, i) => expect(((t.h - named[i].h) / axis) * lane).toBeGreaterThanOrEqual(44));
  });

  // A session of a few minutes showed "0 h" on its pill.
  it("writes a session under an hour in minutes, never 0 h", () => {
    const short: WeekEvenings = { days: week.days.map((d, i) => (i === 6 ? { ...d, sessions: [session("TFT", 1, 0.04), session("Counter-Strike 2", 2, 0.75)] } : d)), hours: 0.8 };
    const { container } = render(<WeekCard week={short} recorded name="Atlas" />);
    const shown = [...container.querySelectorAll(".pl-tl-pill .pl-tl-in > b")].map((b) => b.textContent);
    expect(shown).toEqual(["2 min", "45 min"]);
    expect(container.textContent).not.toMatch(/\b0 h\b/);
  });
});
