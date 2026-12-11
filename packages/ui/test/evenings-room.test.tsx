// Evenings read as sentences: a row an evening, a bar as long as the hours played on one scale for every evening, and
// the evening in words at the bar's end. A busy evening of short sessions used to be pills too short for their names.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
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

const session = (game: string | null, start: number, hours: number, kind: EveningSession["kind"] = "played"): EveningSession =>
  ({ from: 0, to: 0, start, hours, game, kind });
// Short sessions packed into the first two hours, then a long one: the evening that used to write names over each other.
const busy = [session("Slay the Spire 2", 0.2, 0.3), session("Microsoft Flight Simulator 2024", 0.7, 0.2, "hot"), session("Counter-Strike 2", 1.1, 0.25), session("TFT", 4, 2), session("Slay the Spire 2", 6.5, 0.5)];
// Each day from local midnight, so the card's clock reads 6 PM where a session starts at 6 PM.
const evenings = (byDay: Record<number, EveningSession[]>): WeekEvenings => ({
  days: Array.from({ length: 7 }, (_, i) => ({ day: new Date(2026, 11, 1 + i).getTime(), sessions: byDay[i] ?? [] })),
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
/** A card's rows as they read, with the narrow space some locales put before PM as a plain one. */
const cardRows = (sel = ".tip-row") => [...document.querySelectorAll(sel)].map((r) => r.textContent!.replace(/\s/g, " "));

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
    expect(document.querySelector(".tip-title")!.textContent).toBe("Today");
  });

  it("shows the evening's card from its words too, not only from its bar", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const said = rows(c)[6].querySelector(".ev-said")!;
    fireEvent.pointerEnter(said, { pointerType: "mouse" });
    const card = document.querySelector(".tip")!;
    expect(card.querySelector(".tip-title")!.textContent).toBe("Today");
    expect(cardRows(".tip-row.on")).toEqual(["TFT, 10 PM to midnight2 h"]);
    fireEvent.pointerLeave(said, { pointerType: "mouse" });
    expect(document.querySelector(".tip")).toBeNull();
  });

  // The bars add an evening's sittings up and have no clock, so the card gives back when each one ran.
  it("gives each sitting on the card in the order it ran, with its clock and hours, then the hours played", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    fireEvent.pointerEnter(rows(c)[6].querySelector(".ev-part")!, { pointerType: "mouse" });
    expect(cardRows()).toEqual([
      "Slay the Spire 2, 6:12 to 6:30 PM18 min",
      "Microsoft Flight Simulator 2024, 6:42 to 6:54 PM12 min",
      "Counter-Strike 2, 7:06 to 7:21 PM15 min",
      "TFT, 10 PM to midnight2 h",
      "Slay the Spire 2, 12:30 to 1 AM30 min",
      "Played3.3 h",
    ]);
    // Both of Slay the Spire 2's sittings are marked when its part of the bar is the one pointed at.
    fireEvent.pointerEnter(rows(c)[6].querySelectorAll(".ev-part")[1], { pointerType: "mouse" });
    expect(cardRows(".tip-row.on").map((r) => r.replace(/,.*/, ""))).toEqual(["Slay the Spire 2", "Slay the Spire 2"]);
  });

  it("gives no Played line on the card of an evening of one game", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    fireEvent.pointerEnter(rows(c)[2].querySelector(".ev-part")!, { pointerType: "mouse" });
    expect(cardRows()).toEqual(["TFT, 7 to 8:30 PM1.5 h"]);
  });

  it("says a part ran hot on its card", () => {
    render(<WeekCard week={week} recorded name="Atlas" />);
    fireEvent.keyDown(screen.getByRole("list", { name: "What ran each evening" }), { key: "End" });
    expect(cardRows(".tip-row.on")).toEqual(["Microsoft Flight Simulator 2024, 6:42 to 6:54 PM12 min"]);
    expect(document.querySelector(".tip-note")!.textContent).toBe("Ran hot");
  });

  /** A lane and words of these widths, where jsdom measures nothing: a number for every sentence, or one per sentence. */
  function measure(width: number, said: number | ((words: string) => number)) {
    let lane = width;
    let seen: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        seen = () => this.cb([{ contentRect: { width: lane + 52, height: 300 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
        seen();
      }
      disconnect() {}
      unobserve() {}
    });
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) { return this.classList.contains("ev-lane") ? lane : 0; });
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
      // A sentence moved over its bar wraps to the lane, so only one read after its bar gives its own width.
      if (!this.classList.contains("ev-said")) return 0;
      if (this.closest<HTMLElement>(".ev")!.dataset.fit === "above") return lane;
      return typeof said === "number" ? said : said(this.textContent!);
    });
    /** The tile takes a new width, and the list hears of it. */
    return (w: number) => { lane = w; act(() => seen?.()); };
  }
  function measured(lane: number, said: number) {
    measure(lane, said);
    return render(<WeekCard week={week} recorded name="Atlas" />).container.querySelector<HTMLElement>(".ev")!;
  }
  const room = (c: HTMLElement) => c.querySelector<HTMLElement>(".ev")!.style.getPropertyValue("--room");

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

  // The fit was measured again only when the names in the words or the longest evening changed, so a shorter evening
  // that grew kept a fit made for its old length and its words ran off the tile.
  it("fits the words again when an evening's hours change and its words don't", () => {
    measure(800, (words) => words.length * 10);
    const flight = (h: number) => evenings({ 2: [session("Microsoft Flight Simulator 2024", 1, h)], 6: busy });
    const { container, rerender } = render(<WeekCard week={flight(1.5)} recorded name="Atlas" />);
    // "3.3 hTFT and 3 moreran hot" is the longest need: 10 + 260 px.
    expect(room(container)).toBe("270px");
    rerender(<WeekCard week={flight(3)} recorded name="Atlas" />);
    // "3 hMicrosoft Flight Simulator 2024", 340 px after a bar of 3 h in 3.25: 800 - (800 - 10 - 340) / (3 / 3.25).
    expect(room(container)).toBe("313px");
  });

  // The words were measured before the web font arrived, in the fallback font, and never again.
  it("fits the words again once the web font has loaded", async () => {
    let loaded!: () => void;
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready: new Promise<void>((done) => { loaded = done; }) } });
    try {
      let wide = 200;
      measure(800, () => wide);
      const { container } = render(<WeekCard week={week} recorded name="Atlas" />);
      expect(room(container)).toBe("210px");
      wide = 260;
      await act(async () => loaded());
      expect(room(container)).toBe("270px");
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it("puts the words back after the bars when the tile widens enough for them", () => {
    const resize = measure(300, 200);
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(c.querySelector<HTMLElement>(".ev")!.dataset.fit).toBe("above");
    resize(800);
    expect(c.querySelector<HTMLElement>(".ev")!.dataset.fit).toBe("end");
    expect(room(c)).toBe("210px");
  });

  // At size l the rows bunched at the top in 48 px each, leaving blank tile under the key. jsdom lays nothing out, so
  // this reads Home's stylesheet: the rows take the tile's height and share it, as Temperatures' and Day by day's do.
  it("shares a tall tile's height among the evenings instead of leaving blank under them", () => {
    const root = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/home.css"), "utf8"));
    const rule = (selector: string) => {
      const out: Record<string, string> = {};
      root.walkRules((r) => { if (r.selector === selector && r.parent?.type === "root") r.walkDecls((d) => { out[d.prop] = d.value; }); });
      return out;
    };
    expect(rule(".ev-rows").flex).toMatch(/^1 /);
    expect(rule(".ev-row").flex).toBe("1 1 0");
    expect(rule(".ev-row").height).toBeUndefined();
  });
});
