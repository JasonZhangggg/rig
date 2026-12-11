// Evenings read as sentences: a row an evening, a bar as long as the hours played on one scale for every evening, and
// the evening in words at the bar's end. A busy evening of short sessions used to be pills too short for their names.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EveningSession, WeekEvenings } from "@rig/core";
import { WeekCard } from "../src/pages/overview/WeekCard";

// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}

const DAY = 86_400_000;
const session = (game: string | null, start: number, hours: number, kind: EveningSession["kind"] = "played"): EveningSession =>
  ({ from: 0, to: 0, start, hours, game, kind });
// Short sessions packed into the first two hours, then a long one: the evening that used to write names over each other.
const busy = [session("Slay the Spire 2", 0.2, 0.3), session("Microsoft Flight Simulator 2024", 0.7, 0.2, "hot"), session("Counter-Strike 2", 1.1, 0.25), session("TFT", 4, 2), session("Slay the Spire 2", 6.5, 0.5)];
const evenings = (byDay: Record<number, EveningSession[]>): WeekEvenings => ({
  days: Array.from({ length: 7 }, (_, i) => ({ day: Date.UTC(2026, 11, 1) + i * DAY, sessions: byDay[i] ?? [] })),
  hours: 0,
});
const week = evenings({ 2: [session("TFT", 1, 1.5)], 6: busy });

const rows = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".ev-row")];
/** An evening's words at the end of its bar, as they read. */
const words = (row: HTMLElement) => {
  const said = row.querySelector(".ev-said");
  return said ? [...said.children].map((c) => c.textContent).join(" ") : null;
};
const heard = (row: HTMLElement) => [...row.querySelectorAll(".ev-part .sr-only")].map((s) => s.textContent);
const share = (el: Element | null) => Number((el as HTMLElement).style.getPropertyValue("--f"));

describe("Evenings, a sentence an evening", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("names each evening at its bar's end: its hours, the game that took most of it, and how many more", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(words(rows(c)[2])).toBe("1.5 h TFT");
    // 3.25 h in all; TFT's two hours took most of it; one session ran hot, so the evening says so.
    expect(words(rows(c)[6])).toBe("3.3 h TFT and 3 more ran hot");
    expect(rows(c)[6].querySelector(".ev-hot .warm-mark")).not.toBeNull();
  });

  it("splits an evening's bar by game, longest first, each game's sittings added together", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(heard(rows(c)[6])).toEqual(["TFT, 2 h", "Slay the Spire 2, 48 min", "Counter-Strike 2, 15 min", "Microsoft Flight Simulator 2024, ran hot, 12 min"]);
  });

  it("draws every evening on one scale, the longest the full length", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(share(rows(c)[6].querySelector(".ev-bar"))).toBe(1);
    expect(share(rows(c)[2].querySelector(".ev-bar"))).toBeCloseTo(1.5 / 3.25);
  });

  it("writes an evening under an hour in minutes, never 0 h", () => {
    const c = render(<WeekCard week={evenings({ 6: [session("TFT", 1, 0.04)], 5: [session("Counter-Strike 2", 2, 0.75)] })} recorded name="Atlas" />).container;
    expect(rows(c).map(words).filter(Boolean)).toEqual(["45 min Counter-Strike 2", "2 min TFT"]);
    expect(c.textContent).not.toMatch(/\b0 h\b/);
  });

  it("says nothing ran, or nothing yet today, where an evening has no bar", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(rows(c)[0].textContent).toBe(`${rows(c)[0].querySelector(".ev-day")!.textContent}Nothing ran`);
    expect(within(rows(c)[5]).getByText("Nothing ran")).toBeTruthy();
    const today = evenings({ 2: [session("TFT", 1, 1.5)] });
    expect(rows(render(<WeekCard week={today} recorded name="Atlas" />).container).at(-1)!.textContent).toBe("TodayNothing yet");
  });

  // Temperatures and Day by day name today's row "Today"; Evenings gave it a weekday like the rest.
  it("names the last evening Today, on its row and on its card", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const days = rows(c).map((r) => r.querySelector(".ev-day")!.textContent);
    expect(days.at(-1)).toBe("Today");
    expect(days.slice(0, -1)).not.toContain("Today");
    fireEvent.pointerEnter(rows(c)[6].querySelector(".ev-part")!, { pointerType: "mouse" });
    expect(document.querySelector(".tip-title")!.textContent).toMatch(/^Today, /);
  });

  it("shows the evening's card from its words too, not only from its bar", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const said = rows(c)[6].querySelector(".ev-said")!;
    fireEvent.pointerEnter(said, { pointerType: "mouse" });
    const card = document.querySelector(".tip")!;
    // The card says when the evening ran and lists each game in it, the one pointed at marked.
    expect(card.querySelector(".tip-title")!.textContent).toMatch(/^[A-Z][a-z]+day, /);
    expect([...card.querySelectorAll(".tip-row")].map((r) => r.textContent)).toEqual(["TFT2 h", "Slay the Spire 248 min", "Counter-Strike 215 min", "Microsoft Flight Simulator 202412 min"]);
    expect(card.querySelector(".tip-row.on")!.textContent).toBe("TFT2 h");
    fireEvent.pointerLeave(said, { pointerType: "mouse" });
    expect(document.querySelector(".tip")).toBeNull();
  });

  it("says a part ran hot on its card", () => {
    render(<WeekCard week={week} recorded name="Atlas" />);
    fireEvent.keyDown(screen.getByRole("list", { name: "What ran each evening" }), { key: "End" });
    expect(document.querySelector(".tip-row.on")!.textContent).toBe("Microsoft Flight Simulator 202412 min");
    expect(document.querySelector(".tip-note")!.textContent).toBe("Ran hot");
  });

  /** A lane and words of these widths, where jsdom measures nothing. */
  function measured(lane: number, said: number) {
    vi.stubGlobal("ResizeObserver", class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() { this.cb([{ contentRect: { width: lane + 52, height: 300 } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
      disconnect() {}
      unobserve() {}
    });
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) { return this.classList.contains("ev-lane") ? lane : 0; });
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) { return this.classList.contains("ev-said") ? said : 0; });
    return render(<WeekCard week={week} recorded name="Atlas" />).container.querySelector<HTMLElement>(".ev")!;
  }

  // The longest evening's words used to be cut at the tile's edge: every bar now gives up the room they need.
  it("shortens every bar alike so the longest evening's words fit whole after it", () => {
    const ev = measured(800, 200);
    expect(ev.dataset.fit).toBe("end");
    // 800 px of lane, 10 between bar and words, 200 of words: the longest bar takes 590.
    expect(ev.style.getPropertyValue("--room")).toBe("210px");
  });

  it("puts the words over the bars where after them would leave the bars too short", () => {
    expect(measured(300, 200).dataset.fit).toBe("above");
  });
});
