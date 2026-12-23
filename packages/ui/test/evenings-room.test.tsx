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
  ({ from: 0, to: 0, start, hours, game, play: game ? [{ name: game, hours }] : [], kind });
// Short sittings packed into the first two hours, then a long one, then a last one past midnight.
const busy = [session("Slay the Spire 2", 0.2, 0.3), session("Microsoft Flight Simulator 2024", 0.7, 0.2, "hot"), session("Counter-Strike 2", 1.1, 0.25), session("TFT", 4, 2), session("Slay the Spire 2", 6.5, 0.5)];
// Each day from local midnight, so the card's clock reads 6 PM where a sitting starts at 6 PM.
const evenings = (byDay: Record<number, EveningSession[]>, opens: WeekEvenings["opens"] = 18): WeekEvenings => ({
  opens,
  days: Array.from({ length: 7 }, (_, i) => ({ day: new Date(2026, 11, 1 + i).getTime(), sessions: byDay[i] ?? [] })),
  hours: 0,
});
const week = evenings({ 2: [session("TFT", 1, 1.5)], 6: busy });

const days = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".ev-day")];
const blocks = (day: HTMLElement) => [...day.querySelectorAll<HTMLElement>(".ev-s")];
/** What a block shows inside it, as it reads, leaving out the words that are hidden because they don't fit. */
const shown = (b: HTMLElement) => [...b.querySelectorAll(".ev-line:not([data-cut])")].map((l) => l.textContent!.replace(/\s/g, " "));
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
    expect(hours(c)).toEqual(["6 PM", "7 PM", "8 PM", "9 PM", "10 PM", "11 PM", "12 AM", "1 AM"]);
  });

  it("keeps the clock at least six hours long, and no longer than twelve", () => {
    const short = render(<WeekCard week={evenings({ 6: [session("TFT", 1, 1)] })} recorded name="Atlas" />).container;
    expect(hours(short)).toHaveLength(7);
    cleanup();
    const long = render(<WeekCard week={evenings({ 6: [session("TFT", 10, 4)] })} recorded name="Atlas" />).container;
    expect(hours(long)).toHaveLength(13);
    expect(hours(long).at(-1)).toBe("6 AM");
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

  it("names each sitting inside its block with its clock and its hours, in minutes under an hour", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(shown(blocks(days(c)[2])[0])).toEqual(["TFT", "7 PM to 8:30 PM", "1.5 h"]);
    expect(shown(blocks(days(c)[6])[0])).toEqual(["Slay the Spire 2", "6:12 PM to 6:30 PM", "18 min"]);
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
    const names = days(c).map((d) => d.querySelector(".ev-wd")!.textContent);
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
   * share of the column, and a name `name(text)` pixels long, across or written down the block; every other line is
   * `line(text)` pixels long.
   */
  function layout(w: number, colH: number, name: (text: string) => number, line: (text: string) => number = () => 30) {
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
    const along = (el: Element) => (el.classList.contains("name") ? name(el.textContent!) : line(el.textContent!));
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
    expect(shown(today[3])).toEqual(["TFT", "10 PM to 12 AM", "2 h"]);
    expect(shown(today[1])).toEqual([]);
    expect(c.querySelector(".ev")!.hasAttribute("data-down")).toBe(false);
  });

  it("writes the names down the blocks where columns are too narrow to name them across", () => {
    layout(36, 700, (text) => text.length * 7);
    const c = render(<WeekCard week={evenings({ 1: [session("Baldur's Gate 3", 1, 3)], 4: [session("Cyberpunk 2077", 0.5, 4, "hot")] })} recorded name="Atlas" />).container;
    expect(c.querySelector(".ev")!.hasAttribute("data-down")).toBe(true);
    expect(shown(blocks(days(c)[1])[0])).toEqual(["Baldur's Gate 3", "7 PM to 10 PM", "3 h"]);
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
      expect(shown(blocks(days(c)[6])[3])).toEqual(["TFT", "10 PM to 12 AM", "2 h"]);
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  // A narrow block had room for the hours but not the clock, and the clock took the hours down with it.
  it("drops a clock too wide for its block and shows the hours in its place", () => {
    layout(60, 420, (text) => text.length * 7, (text) => text.length * 7);
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    expect(shown(blocks(days(c)[6])[3])).toEqual(["TFT", "2 h"]);
  });

  it("says ran hot inside a block with room for it, and not again under it", () => {
    layout(120, 420, (text) => text.length * 7);
    const c = render(<WeekCard week={evenings({ 4: [session("Cyberpunk 2077", 0.5, 4, "hot")] })} recorded name="Atlas" />).container;
    const hot = blocks(days(c)[4])[0];
    expect(shown(hot)).toEqual(["Cyberpunk 2077", "6:30 PM to 10:30 PM", "4 h", "ran hot"]);
    expect(hot.nextElementSibling!.hasAttribute("data-cut")).toBe(true);
  });

  it("heads each column with its weekday over its date, today's named Today", () => {
    const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
    const head = (d: HTMLElement) => [d.querySelector(".ev-wd")!.textContent, d.querySelector(".ev-date")!.textContent];
    // December 1 to 7, 2026: Tuesday to Monday, and Monday is today.
    expect(days(c).map(head)).toEqual([["Tue", "1"], ["Wed", "2"], ["Thu", "3"], ["Fri", "4"], ["Sat", "5"], ["Sun", "6"], ["Today", "7"]]);
    expect(c.querySelectorAll(".today .ev-date")).toHaveLength(1);
  });

  it("marks now in today's column at the time it is, and nowhere outside the clock", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 9:30 PM today, three and a half hours into a clock that runs from 6 PM to 1 AM.
      vi.setSystemTime(new Date(2026, 11, 7, 21, 30));
      const c = render(<WeekCard week={week} recorded name="Atlas" />).container;
      const now = c.querySelectorAll<HTMLElement>(".ev-now");
      expect(now).toHaveLength(1);
      expect(days(c)[6].contains(now[0])).toBe(true);
      expect(Number(now[0].style.getPropertyValue("--y"))).toBeCloseTo(3.5 / 7);
      cleanup();
      // At noon the evening hasn't started, so there is no line.
      vi.setSystemTime(new Date(2026, 11, 7, 12, 0));
      expect(render(<WeekCard week={week} recorded name="Atlas" />).container.querySelector(".ev-now")).toBeNull();
    } finally {
      vi.useRealTimers();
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

// The whole day counts from 6 AM: the calendar's clock starts at the hour the day's play did, and says it is the day.
describe("When you played, the whole day as a calendar", () => {
  afterEach(cleanup);
  // Thursday's TFT from 2 PM to 4 PM, today's Hades II from 8 PM to 9 PM: hours after 6 AM.
  const day = evenings({ 2: [session("TFT", 8, 2)], 6: [session("Hades II", 14, 1)] }, 6);

  it("runs the clock from the hour the earliest sitting started to the hour the latest ended", () => {
    const c = render(<WeekCard week={day} recorded name="Atlas" />).container;
    expect(hours(c)).toEqual(["2 PM", "3 PM", "4 PM", "5 PM", "6 PM", "7 PM", "8 PM", "9 PM"]);
    expect(place(blocks(days(c)[2])[0])).toEqual({ y: 0, h: 2 / 7 });
  });

  it("starts the clock at 6 PM when nothing ran before, and keeps it six hours long", () => {
    const c = render(<WeekCard week={evenings({ 6: [session("Hades II", 14, 1)] }, 6)} recorded name="Atlas" />).container;
    expect(hours(c)).toEqual(["6 PM", "7 PM", "8 PM", "9 PM", "10 PM", "11 PM", "12 AM"]);
  });

  it("says when an afternoon's sitting ran, on its card and to a screen reader", () => {
    const c = render(<WeekCard week={day} recorded name="Atlas" />).container;
    expect(heard(days(c)[2]).map((t) => t!.replace(/\s/g, " "))).toEqual(["TFT, 2 PM to 4 PM, 2 h"]);
    fireEvent.pointerEnter(blocks(days(c)[2])[0], { pointerType: "mouse" });
    expect(cardRows()).toEqual(["TFT, 2 PM to 4 PM2 h"]);
  });

  it("is titled for the whole day, this week or the days shown", () => {
    render(<WeekCard week={day} recorded name="Atlas" />);
    expect(screen.getByRole("heading", { name: "When you played" })).toBeTruthy();
    expect(screen.getByText("This week")).toBeTruthy();
    expect(screen.getByRole("list", { name: "What ran each day" })).toBeTruthy();
    cleanup();
    render(<WeekCard week={day} recorded name="Atlas" days={3} />);
    expect(screen.getByText("Last 3 days")).toBeTruthy();
  });

  it("says plainly when nothing ran all week, and while Rig is still learning", () => {
    render(<WeekCard week={evenings({}, 6)} recorded name="Atlas" />);
    expect(screen.getByText("Nothing ran on Atlas this week.")).toBeTruthy();
    cleanup();
    render(<WeekCard week={evenings({}, 6)} recorded={false} name="Atlas" />);
    expect(screen.getByText("Rig is still learning this week. When you play or leave Atlas working, it shows up here.")).toBeTruthy();
    cleanup();
    render(<WeekCard week={evenings({})} recorded name="Atlas" />);
    expect(screen.getByText("Nothing ran on Atlas after 6 PM this week.")).toBeTruthy();
  });
});

// Each day as a clock dial: an evening on a 12-hour face from 6 PM at the bottom, round by midnight at the top, to
// 6 AM; the whole day on a 24-hour face. Every sitting is an arc where the hand was while it ran, the hours played in
// the middle.
describe("When you played as clock dials", () => {
  afterEach(cleanup);
  const clockWeek = evenings({ 2: [session("TFT", 1, 1.5)], 3: [session(null, 2, 1, "background")], 6: busy });
  const card = (w: WeekEvenings = clockWeek) => render(<WeekCard week={w} recorded name="Atlas" style="clock" />).container;

  const dials = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".evd-dial")];
  const middle = (dial: HTMLElement) => dial.querySelector(".evd-mid")?.textContent ?? null;
  const said = (dial: HTMLElement) => [...dial.querySelectorAll(".evd-face > .sr-only")].map((s) => s.textContent!.replace(/\s/g, " "));
  const arcs = (dial: HTMLElement) => [...dial.querySelectorAll<SVGGElement>(".evd-sit")];
  /** The hours a face names on the first dial, top, right, bottom and left. */
  const named = (c: HTMLElement) => [...dials(c)[0].querySelectorAll(".evd-q")].map((q) => [...q.children].map((l) => l.textContent).join(" ").replace(/\s/g, " "));

  /** Where an arc starts and ends on the face, as the hour a 12-hour clock's hand would point at there (12 at the top). */
  function clockOf(arc: Element) {
    const [x0, y0, x1, y1] = [...arc.querySelector(".evd-arc")!.getAttribute("d")!.matchAll(/(?:M|A[\d.]+ [\d.]+ 0 [01] 1 )([\d.]+) ([\d.]+)/g)].flatMap((m) => [Number(m[1]), Number(m[2])]);
    const hour = (x: number, y: number) => ((Math.atan2(x - 50, 50 - y) / (2 * Math.PI)) * 12 + 12) % 12 || 12;
    return [hour(x0, y0), hour(x1, y1)];
  }

  it("draws each evening's sitting as an arc where the hour hand was while it ran", () => {
    const [tft, late] = arcs(dials(card())[6]).slice(3);
    // TFT from 10 PM to midnight: from the ten to the twelve, short of each end only by its round cap.
    const [from, to] = clockOf(tft);
    expect(from).toBeCloseTo(10, 0);
    expect(from).toBeGreaterThan(10);
    expect(to).toBeLessThan(12);
    expect(to).toBeCloseTo(12, 0);
    // Half past midnight to 1 AM sits just past the twelve.
    expect(clockOf(late)[0]).toBeGreaterThan(0);
    expect(clockOf(late)[1]).toBeLessThan(1);
  });

  it("draws the whole day on a 24-hour face: 12 AM at the top, 6 AM at the right, 12 PM at the bottom, 6 PM at the left", () => {
    // 6 AM to 9 AM, and 6 PM to 7 PM, in hours after 6 AM.
    const c = card(evenings({ 0: [session("TFT", 0, 3), session("Hades II", 12, 1)] }, 6));
    const [morning, evening] = arcs(dials(c)[0]).map(clockOf);
    // On a 12-hour dial's numbers, the 24-hour face's 6 AM is at the three and 6 PM at the nine.
    expect(morning[0]).toBeCloseTo(3, 0);
    expect(morning[1]).toBeCloseTo(4.5, 0);
    expect(evening[0]).toBeCloseTo(9, 0);
    expect(evening[1]).toBeCloseTo(9.5, 0);
    expect(named(c)).toEqual(["12 AM", "6 AM", "12 PM", "6 PM"]);
  });

  it("names the evening face's quarter hours on the first dial, each with its AM or PM", () => {
    const c = card();
    expect(named(c)).toEqual(["12 AM", "3 AM", "6 PM", "9 PM"]);
    expect(dials(c).slice(1).every((d) => !d.querySelector(".evd-q"))).toBe(true);
  });

  it("gives every sitting its own arc, in the order they ran, read out with when and how long", () => {
    expect(said(dials(card())[6])).toEqual([
      "Slay the Spire 2, 6:12 PM to 6:30 PM, 18 min",
      "Microsoft Flight Simulator 2024, ran hot, 6:42 PM to 6:54 PM, 12 min",
      "Counter-Strike 2, 7:06 PM to 7:21 PM, 15 min",
      "TFT, 10 PM to 12 AM, 2 h",
      "Slay the Spire 2, 12:30 AM to 1 AM, 30 min",
    ]);
    expect(arcs(dials(card())[6])).toHaveLength(5);
  });

  it("puts the day's hours played in the middle of its dial, in minutes under an hour", () => {
    const c = card();
    expect(middle(dials(c)[2])).toBe("1.5 h");
    expect(middle(dials(c)[6])).toBe("3.3 h");
    const short = card(evenings({ 5: [session("Counter-Strike 2", 2, 0.75)] }));
    expect(middle(dials(short)[5])).toBe("45 min");
    expect(short.textContent).not.toMatch(/\b0 h\b/);
  });

  it("names what took each day under it: the longest game and how many more", () => {
    const c = card();
    expect(dials(c)[2].querySelector(".evd-what")!.textContent).toBe("TFT");
    expect(dials(c)[6].querySelector(".evd-what")!.textContent).toBe("TFT +3");
  });

  it("draws the most played game in blue, other games grey, and background tasks as a thin quiet arc", () => {
    const c = card();
    expect(arcs(dials(c)[6]).map((a) => a.getAttribute("class"))).toEqual(["evd-sit other", "evd-sit other", "evd-sit other", "evd-sit top", "evd-sit other"]);
    const mon = dials(c)[3];
    expect(arcs(mon).map((a) => a.getAttribute("class"))).toEqual(["evd-sit background"]);
    expect(middle(mon)).toBeNull();
    expect(mon.querySelector(".evd-what")!.textContent).toBe("Background tasks");
    const key = within(c).getByRole("list", { name: "Games" });
    expect([...key.querySelectorAll("li.top")].map((li) => li.textContent)).toEqual(["TFT 3.5 h"]);
  });

  it("ends a sitting that ran hot in amber, and says ran hot under the dial and on its card", () => {
    const today = dials(card())[6];
    expect(arcs(today).map((a) => a.querySelector(".evd-cap") != null)).toEqual([false, true, false, false, false]);
    const note = today.querySelector(".evd-note .evd-hot")!;
    expect(note.textContent).toBe("ran hot");
    expect(note.querySelector(".warm-mark")).not.toBeNull();
    fireEvent.pointerEnter(arcs(today)[1], { pointerType: "mouse" });
    expect(document.querySelector(".tip-note")!.textContent).toBe("Ran hot");
  });

  it("says nothing ran, or nothing yet today, on an empty dial", () => {
    const c = card();
    expect(dials(c)[0].querySelector(".evd-note")!.textContent).toBe("Nothing ran");
    expect(arcs(dials(c)[0])).toHaveLength(0);
    expect(middle(dials(c)[0])).toBeNull();
    const quiet = card(evenings({ 2: [session("TFT", 1, 1.5)] }));
    expect(dials(quiet).at(-1)!.textContent).toBe("TodayNothing yet");
  });

  it("names the last day Today, under its dial and on its card", () => {
    const c = card();
    const names = dials(c).map((d) => d.querySelector(".evd-day")!.textContent);
    expect(names.at(-1)).toBe("Today");
    expect(names.slice(0, -1)).not.toContain("Today");
    fireEvent.pointerEnter(arcs(dials(c)[6])[0], { pointerType: "mouse" });
    expect(document.querySelector(".tip-title")!.textContent).toBe("Today");
  });

  it("gives a sitting's card its clock and hours, then the day's hours played", () => {
    const c = card();
    fireEvent.pointerEnter(arcs(dials(c)[6])[3], { pointerType: "mouse" });
    expect(cardRows()).toEqual(["TFT, 10 PM to 12 AM2 h", "Played3.3 h"]);
    fireEvent.pointerLeave(arcs(dials(c)[6])[3], { pointerType: "mouse" });
    expect(document.querySelector(".tip")).toBeNull();
    fireEvent.pointerEnter(arcs(dials(c)[2])[0], { pointerType: "mouse" });
    expect(cardRows()).toEqual(["TFT, 7 PM to 8:30 PM1.5 h"]);
  });

  it("steps through the week's sittings in order with the arrow keys", () => {
    card();
    const list = screen.getByRole("list", { name: "What ran each evening" });
    fireEvent.keyDown(list, { key: "Home" });
    expect(cardRows()[0]).toBe("TFT, 7 PM to 8:30 PM1.5 h");
    fireEvent.keyDown(list, { key: "End" });
    expect(cardRows()[0]).toBe("Slay the Spire 2, 12:30 AM to 1 AM30 min");
    for (let k = 0; k < 3; k++) fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(cardRows()[0]).toBe("Microsoft Flight Simulator 2024, 6:42 PM to 6:54 PM12 min");
    expect(document.querySelector(".tip-note")!.textContent).toBe("Ran hot");
  });

  // jsdom lays nothing out, so this reads Home's stylesheet: a dial is as large as the tile's height leaves room for, up
  // to a most, so a tall tile has bigger dials rather than blank under small ones.
  it("sizes the dials from the tile's height, up to a most", () => {
    const root = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/home.css"), "utf8"));
    const rule = (selector: string) => {
      const out: Record<string, string> = {};
      root.walkRules((r) => { if (r.selector === selector && r.parent?.type === "root") r.walkDecls((d) => { out[d.prop] = d.value; }); });
      return out;
    };
    expect(rule(".evd")["--face"]).toMatch(/^clamp\(\d+px, 100cqh - \d+px, \d+px\)$/);
    expect(rule(".evd-face").width).toBe("min(100%, var(--face))");
  });
});

describe("the When you played calendar in a narrow tile", () => {
  afterEach(cleanup);

  const sitting = (game: string, start: number, hours: number): EveningSession => ({ from: 0, to: 0, start, hours, game, play: [{ name: game, hours }], kind: "played" });
  // Saturday to Friday, the last one today.
  const satToFri: WeekEvenings = {
    opens: 18, hours: 0,
    days: Array.from({ length: 7 }, (_, i) => ({ day: new Date(2026, 11, 5 + i).getTime(), sessions: i === 6 ? [sitting("TFT", 1, 1)] : [] })),
  };

  // The short names read "S S M T W T T": Saturday and Sunday alike, and Thursday and today (a Friday, as "Today") alike.
  it("gives every weekday a short name of its own, today's by its weekday", () => {
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 11, 23));
    const c = render(<WeekCard week={satToFri} recorded name="Atlas" />).container;
    const short = [...c.querySelectorAll<HTMLElement>(".ev-wd")].map((d) => d.dataset.short);
    expect(new Set(short).size).toBe(7);
    const fri = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(new Date(2026, 11, 11));
    expect(short.at(-1)).toBe(fri.slice(0, 2));
  });
});
