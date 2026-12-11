// Evenings as a calendar week: a column an evening, the clock running down from 6 PM, each sitting a block placed when
// it started and as tall as it ran, named inside where the name fits whole. A busy evening of short sittings is the
// hard case: its blocks are too short for their names, so they show none rather than half of one.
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
// Short sittings packed into the first two hours, then a long one, then a last one past midnight.
const busy = [session("Slay the Spire 2", 0.2, 0.3), session("Microsoft Flight Simulator 2024", 0.7, 0.2, "hot"), session("Counter-Strike 2", 1.1, 0.25), session("TFT", 4, 2), session("Slay the Spire 2", 6.5, 0.5)];
// Each day from local midnight, so the card's clock reads 6 PM where a sitting starts at 6 PM.
const evenings = (byDay: Record<number, EveningSession[]>): WeekEvenings => ({
  days: Array.from({ length: 7 }, (_, i) => ({ day: new Date(2026, 11, 1 + i).getTime(), sessions: byDay[i] ?? [] })),
  hours: 0,
});
const week = evenings({ 2: [session("TFT", 1, 1.5)], 6: busy });

const days = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".ev-day")];
const blocks = (day: HTMLElement) => [...day.querySelectorAll<HTMLElement>(".ev-s")];
/** What a block shows inside it, as it reads, leaving out the words that are hidden because they don't fit. */
const shown = (b: HTMLElement) => [...b.querySelectorAll(".ev-line:not([data-cut])")].map((l) => l.textContent);
const heard = (day: HTMLElement) => blocks(day).map((b) => b.querySelector(".sr-only")!.textContent);
const place = (b: HTMLElement) => ({ y: Number(b.style.getPropertyValue("--y")), h: Number(b.style.getPropertyValue("--h")) });
/** A card's rows as they read, with the narrow space some locales put before PM as a plain one. */
const cardRows = (sel = ".tip-row") => [...document.querySelectorAll(sel)].map((r) => r.textContent!.replace(/\s/g, " "));
const hours = (c: HTMLElement) => [...c.querySelectorAll(".ev-hours > li")].map((l) => l.textContent!.replace(/\s/g, " "));

describe("Evenings, a calendar week", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("runs the clock down from 6 PM to the hour the latest sitting ends", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    // The last sitting ends at 1 AM, seven hours in.
    expect(hours(c)).toEqual(["6 PM", "7", "8", "9", "10", "11", "12 AM", "1"]);
  });

  it("keeps the clock at least six hours long, and no longer than twelve", () => {
    const short = render(<WeekCard week={evenings({ 6: [session("TFT", 1, 1)] })} recorded name="Atlas" />).container;
    expect(hours(short)).toHaveLength(7);
    cleanup();
    const long = render(<WeekCard week={evenings({ 6: [session("TFT", 10, 4)] })} recorded name="Atlas" />).container;
    expect(hours(long)).toHaveLength(13);
    expect(hours(long).at(-1)).toBe("6");
  });

  it("places each sitting when it started on the evening's clock, as tall as it ran", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const today = blocks(days(c)[6]);
    expect(today).toHaveLength(5);
    expect(place(today[3]).y).toBeCloseTo(4 / 7);
    expect(place(today[3]).h).toBeCloseTo(2 / 7);
    expect(place(today[4]).y).toBeCloseTo(6.5 / 7);
    expect(place(blocks(days(c)[2])[0])).toEqual({ y: 1 / 7, h: 1.5 / 7 });
  });

  it("names each sitting inside its block with its hours, in minutes under an hour", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(shown(blocks(days(c)[2])[0])).toEqual(["TFT", "1.5 h"]);
    expect(shown(blocks(days(c)[6])[0])).toEqual(["Slay the Spire 2", "18 min"]);
    expect(c.textContent).not.toMatch(/\b0 h\b/);
  });

  it("tells a screen reader each sitting: what ran, whether it ran hot, when, and how long", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(heard(days(c)[6]).map((t) => t!.replace(/\s/g, " "))).toEqual([
      "Slay the Spire 2, 6:12 PM to 6:30 PM, 18 min",
      "Microsoft Flight Simulator 2024, ran hot, 6:42 PM to 6:54 PM, 12 min",
      "Counter-Strike 2, 7:06 PM to 7:21 PM, 15 min",
      "TFT, 10 PM to 12 AM, 2 h",
      "Slay the Spire 2, 12:30 AM to 1 AM, 30 min",
    ]);
  });

  it("gives each evening's hours played under its column", () => {
    const withTask = evenings({ 2: [session("TFT", 1, 1.5), session(null, 3, 1, "background")], 6: busy });
    const c = render(<WeekCard week={withTask} recorded name="Atlas" />).container;
    const sums = days(c).map((d) => d.querySelector(".ev-sum")!.textContent);
    // A background task isn't play, so Thursday stays at TFT's hour and a half.
    expect(sums).toEqual(["–", "–", "1.5 h", "–", "–", "–", "3.3 h"]);
  });

  it("says nothing ran, or nothing yet today, in an empty column", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(within(days(c)[0]).getByText("Nothing ran")).toBeTruthy();
    expect(within(days(c)[5]).getByText("Nothing ran")).toBeTruthy();
    const quiet = render(<WeekCard week={evenings({ 2: [session("TFT", 1, 1.5)] })} recorded name="Atlas" />).container;
    expect(within(days(quiet)[6]).getByText("Nothing yet")).toBeTruthy();
  });

  // Temperatures and Day by day name today's row "Today"; Evenings does too, on its column and on its card.
  it("names the last evening Today, on its column and on its card", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const names = days(c).map((d) => d.querySelector(".ev-name")!.textContent);
    expect(names.at(-1)).toBe("Today");
    expect(names.slice(0, -1)).not.toContain("Today");
    expect(days(c)[6].classList).toContain("today");
    fireEvent.pointerEnter(blocks(days(c)[6])[0], { pointerType: "mouse" });
    expect(document.querySelector(".tip-title")!.textContent).toBe("Today");
  });

  it("gives a sitting's card its clock and hours, then the evening's hours played", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const tft = blocks(days(c)[6])[3];
    fireEvent.pointerEnter(tft, { pointerType: "mouse" });
    expect(cardRows()).toEqual(["TFT, 10 PM to 12 AM2 h", "Played3.3 h"]);
    fireEvent.pointerLeave(tft, { pointerType: "mouse" });
    expect(document.querySelector(".tip")).toBeNull();
  });

  it("gives no Played line on the card of an evening of one sitting", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    fireEvent.pointerEnter(blocks(days(c)[2])[0], { pointerType: "mouse" });
    expect(document.querySelector(".tip-title")!.textContent).toBe("Thursday");
    expect(cardRows()).toEqual(["TFT, 7 PM to 8:30 PM1.5 h"]);
  });

  it("marks a sitting that ran hot in amber, says so under it, and on its card", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const hot = blocks(days(c)[6])[1];
    expect(hot.classList).toContain("hot");
    expect(blocks(days(c)[6]).filter((b) => b.classList.contains("hot"))).toEqual([hot]);
    const words = hot.nextElementSibling!;
    expect(words.textContent).toBe("ran hot");
    expect(words.querySelector(".warm-mark")).not.toBeNull();
    fireEvent.pointerEnter(hot, { pointerType: "mouse" });
    expect(document.querySelector(".tip-note")!.textContent).toBe("Ran hot");
  });

  it("steps through the week's sittings in order with the arrow keys", () => {
    render(<WeekCard week={week} recorded name="Atlas" />);
    const list = screen.getByRole("list", { name: "What ran each evening" });
    fireEvent.keyDown(list, { key: "Home" });
    expect(cardRows()[0]).toBe("TFT, 7 PM to 8:30 PM1.5 h");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(cardRows()[0]).toBe("Slay the Spire 2, 6:12 PM to 6:30 PM18 min");
    fireEvent.keyDown(list, { key: "End" });
    expect(cardRows()[0]).toBe("Slay the Spire 2, 12:30 AM to 1 AM30 min");
  });

  /**
   * Lays the blocks out where jsdom lays out nothing: every column `colH` tall, a block `w` wide and as tall as its
   * share of the column, and a name `name(text, down)` pixels long, across or written down the block.
   */
  function layout(w: number, colH: number, name: (text: string) => number) {
    const rect = (x: number, y: number, width: number, height: number) => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
    const blockOf = (el: Element) => el.closest<HTMLElement>(".ev-s");
    const down = (el: Element) => el.closest(".ev")!.hasAttribute("data-down");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.classList.contains("ev-col")) return rect(0, 0, w + 6, colH);
      const b = blockOf(this);
      if (!b) return rect(0, 0, 0, 0);
      const box = rect(3, place(b).y * colH, w, place(b).h * colH);
      if (this === b) return box;
      // A line sits inside its block, one line of type deep.
      return down(this) ? rect(box.right - 19, box.top + 6, 15, box.height - 12) : rect(box.left + 7, box.top + 4, w - 14, 15);
    });
    const along = (el: Element) => (el.classList.contains("name") ? name(el.textContent!) : 30);
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
      return this.classList.contains("ev-line") && !down(this) ? along(this) : 0;
    });
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) {
      return this.classList.contains("ev-line") && !down(this) ? w - 14 : 0;
    });
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
      return this.classList.contains("ev-line") && down(this) ? along(this) : 0;
    });
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
      const b = blockOf(this);
      return b && this.classList.contains("ev-line") && down(this) ? place(b).h * colH - 12 : 0;
    });
  }

  // A name too long for its block was cut off mid-letter at the block's edge.
  it("hides a name too wide for its block rather than cutting it", () => {
    layout(120, 420, (text) => text.length * 7);
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const today = blocks(days(c)[6]);
    // "TFT" fits across its two-hour block; "Microsoft Flight Simulator 2024" is too wide, and so is its block too short.
    expect(shown(today[3])).toEqual(["TFT", "2 h"]);
    expect(shown(today[1])).toEqual([]);
    expect(c.querySelector(".ev")!.hasAttribute("data-down")).toBe(false);
  });

  it("writes the names down the blocks where columns are too narrow to name them across", () => {
    layout(36, 700, (text) => text.length * 7);
    const c = render(<WeekCard week={evenings({ 1: [session("Baldur's Gate 3", 1, 3)], 4: [session("Cyberpunk 2077", 0.5, 4, "hot")] })} recorded name="Atlas" />).container;
    expect(c.querySelector(".ev")!.hasAttribute("data-down")).toBe(true);
    expect(shown(blocks(days(c)[1])[0])).toEqual(["Baldur's Gate 3", "3 h"]);
  });

  // The names were measured before the web font arrived, in the fallback font, and never again.
  it("fits the names again once the web font has loaded", async () => {
    let loaded!: () => void;
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready: new Promise<void>((done) => { loaded = done; }) } });
    try {
      let px = 40;
      layout(120, 420, (text) => text.length * px);
      const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
      expect(shown(blocks(days(c)[6])[3])).toEqual([]);
      px = 7;
      await act(async () => loaded());
      expect(shown(blocks(days(c)[6])[3])).toEqual(["TFT", "2 h"]);
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  // jsdom lays nothing out, so this reads Home's stylesheet: the grid takes the tile's height, so a tall tile draws
  // taller hours rather than leaving a blank under the key.
  it("gives a tall tile's height to the evening's hours instead of leaving blank under them", () => {
    const root = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/home.css"), "utf8"));
    const rule = (selector: string) => {
      const out: Record<string, string> = {};
      root.walkRules((r) => { if (r.selector === selector && r.parent?.type === "root") r.walkDecls((d) => { out[d.prop] = d.value; }); });
      return out;
    };
    expect(rule(".ev").flex).toBe("1");
    expect(rule(".ev-grid").flex).toMatch(/^1 /);
    expect(rule(".ev-grid").height).toBeUndefined();
    expect(rule(".ev-s").top).toContain("var(--y) * 100%");
    expect(rule(".ev-s").height).toContain("var(--h) * 100%");
  });
});
