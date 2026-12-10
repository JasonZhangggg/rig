// A chart of separate marks (bars, pills, rows) is one Tab stop: the arrow keys step through its marks, the card reads
// the mark they're on, and Enter or a click goes where that mark leads.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useMarks, useTip } from "../src/components/Tip";

const days = [{ day: "Monday", peak: 61 }, { day: "Tuesday", peak: 74 }, { day: "Wednesday", peak: 68 }, { day: "Thursday", peak: 70 }];

function Peaks({ onPick, side }: { onPick?: (i: number) => void; side?: "above" | "below" | "beside" }) {
  const m = useMarks({ n: days.length, tip: (i) => ({ title: days[i].day, rows: [{ name: "Hottest", value: `${days[i].peak}°` }] }), onPick, side });
  return (
    <>
      <div role="img" aria-label="Hottest each day" {...m.groupProps}>
        {days.map((d, i) => <span key={d.day} {...m.mark(i)}>{d.day.slice(0, 3)}</span>)}
      </div>
      {m.node}
    </>
  );
}

// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}

const chart = () => screen.getByRole("img", { name: "Hottest each day" });
const card = () => document.querySelector(".tip");
const marks = () => [...chart().children];

afterEach(() => cleanup());

describe("a chart of marks", () => {
  it("is one Tab stop, not one per mark", () => {
    render(<Peaks />);
    expect(chart().getAttribute("tabindex")).toBe("0");
    expect(marks().filter((el) => el.hasAttribute("tabindex"))).toEqual([]);
  });

  it("steps with Down and Up too, for marks that sit in rows", () => {
    render(<Peaks side="beside" />);
    fireEvent.keyDown(chart(), { key: "ArrowDown" });
    fireEvent.keyDown(chart(), { key: "ArrowDown" });
    expect(card()!.textContent).toBe("TuesdayHottest74°");
    fireEvent.keyDown(chart(), { key: "ArrowUp" });
    expect(card()!.textContent).toBe("MondayHottest61°");
  });

  it("sets a row's card past the row's end when the keys move it, so it doesn't cover the row", () => {
    render(<Peaks side="beside" />);
    marks()[0].getBoundingClientRect = () => ({ left: 100, top: 50, width: 200, height: 20, right: 300, bottom: 70, x: 100, y: 50, toJSON: () => ({}) });
    fireEvent.keyDown(chart(), { key: "ArrowDown" });
    expect(parseFloat((card() as HTMLElement).style.left)).toBeGreaterThanOrEqual(300);
  });

  it("reads the next or previous mark with Right and Left, and the ends with Home and End", () => {
    render(<Peaks />);
    fireEvent.focus(chart());
    expect(card()).toBeNull();
    fireEvent.keyDown(chart(), { key: "ArrowRight" });
    expect(card()!.textContent).toBe("MondayHottest61°");
    fireEvent.keyDown(chart(), { key: "ArrowRight" });
    expect(card()!.textContent).toBe("TuesdayHottest74°");
    fireEvent.keyDown(chart(), { key: "ArrowLeft" });
    expect(card()!.textContent).toBe("MondayHottest61°");
    fireEvent.keyDown(chart(), { key: "ArrowLeft" });
    expect(card()!.textContent).toBe("MondayHottest61°");
    fireEvent.keyDown(chart(), { key: "End" });
    expect(card()!.textContent).toBe("ThursdayHottest70°");
    fireEvent.keyDown(chart(), { key: "Home" });
    expect(card()!.textContent).toBe("MondayHottest61°");
  });

  it("clears the card with Escape, and when focus leaves the chart", () => {
    render(<Peaks />);
    fireEvent.keyDown(chart(), { key: "End" });
    expect(card()).not.toBeNull();
    fireEvent.keyDown(chart(), { key: "Escape" });
    expect(card()).toBeNull();
    fireEvent.keyDown(chart(), { key: "ArrowLeft" });
    expect(card()!.textContent).toBe("ThursdayHottest70°");
    fireEvent.blur(chart());
    expect(card()).toBeNull();
  });

  it("marks the mark the card reads, by key or by pointer, so the others can step back", () => {
    render(<Peaks />);
    const on = () => marks().filter((el) => el.hasAttribute("data-on")).map((el) => el.textContent);
    expect(on()).toEqual([]);
    fireEvent.keyDown(chart(), { key: "ArrowRight" });
    expect(on()).toEqual(["Mon"]);
    expect(chart().hasAttribute("data-active")).toBe(true);
    fireEvent.pointerEnter(marks()[2], { pointerType: "mouse" });
    expect(on()).toEqual(["Wed"]);
    expect(card()!.textContent).toBe("WednesdayHottest68°");
    fireEvent.pointerLeave(marks()[2], { pointerType: "mouse" });
    expect(on()).toEqual([]);
    expect(chart().hasAttribute("data-active")).toBe(false);
    expect(card()).toBeNull();
  });

  it("goes where a mark leads on Enter or a click", () => {
    const picked: number[] = [];
    render(<Peaks onPick={(i) => picked.push(i)} />);
    fireEvent.keyDown(chart(), { key: "Enter" });
    expect(picked).toEqual([]);
    fireEvent.keyDown(chart(), { key: "ArrowRight" });
    fireEvent.keyDown(chart(), { key: "ArrowRight" });
    fireEvent.keyDown(chart(), { key: "Enter" });
    expect(picked).toEqual([1]);
    fireEvent.click(marks()[3]);
    expect(picked).toEqual([1, 3]);
  });

  it("pins the card on a tap, moves it on a tap on another mark, goes on a second tap, and clears on a tap elsewhere", () => {
    const picked: number[] = [];
    render(<Peaks onPick={(i) => picked.push(i)} />);
    const tap = (el: Element) => {
      fireEvent.pointerEnter(el, { pointerType: "touch" });
      fireEvent.pointerDown(el, { pointerType: "touch" });
      fireEvent.pointerLeave(el, { pointerType: "touch" });
      fireEvent.click(el);
    };
    tap(marks()[1]);
    expect(card()!.textContent).toBe("TuesdayHottest74°");
    expect(picked).toEqual([]);
    tap(marks()[2]);
    expect(card()!.textContent).toBe("WednesdayHottest68°");
    expect(picked).toEqual([]);
    tap(marks()[2]);
    expect(picked).toEqual([2]);
    fireEvent.pointerDown(document.body, { pointerType: "touch" });
    expect(card()).toBeNull();
  });

  it("puts a row's card beside the pointer, level with the row, so it doesn't cover the row above", () => {
    render(<Peaks side="beside" />);
    const row = marks()[1];
    row.getBoundingClientRect = () => ({ left: 100, top: 200, width: 600, height: 24, right: 700, bottom: 224, x: 100, y: 200, toJSON: () => ({}) });
    fireEvent.pointerEnter(row, { pointerType: "mouse", clientX: 300 });
    fireEvent.pointerMove(row, { pointerType: "mouse", clientX: 340 });
    // jsdom lays nothing out, so the card is 0 by 0 and its top is the row's middle.
    expect((card() as HTMLElement).style.left).toBe("352px");
    expect((card() as HTMLElement).style.top).toBe("212px");
  });
});

function Ring({ onPick }: { onPick: () => void }) {
  const t = useTip();
  return (
    <>
      <span role="img" aria-label="Drive 61% full" tabIndex={0} {...t.on({ title: "Drive", rows: [{ name: "Used", value: "61%" }] }, "above", onPick)}>61%</span>
      {t.node}
    </>
  );
}

describe("a single mark", () => {
  it("goes where it leads on Enter or a click, and a finger's first tap only shows its card", () => {
    let picked = 0;
    render(<Ring onPick={() => picked++} />);
    const ring = screen.getByRole("img", { name: "Drive 61% full" });
    fireEvent.focus(ring);
    expect(card()!.textContent).toBe("DriveUsed61%");
    fireEvent.keyDown(ring, { key: "Enter" });
    expect(picked).toBe(1);
    fireEvent.click(ring);
    expect(picked).toBe(2);
    fireEvent.blur(ring);
    // A finger enters the mark just before it presses.
    const tap = () => {
      fireEvent.pointerEnter(ring, { pointerType: "touch" });
      fireEvent.pointerDown(ring, { pointerType: "touch" });
      fireEvent.click(ring);
    };
    tap();
    expect(card()!.textContent).toBe("DriveUsed61%");
    expect(picked).toBe(2);
    tap();
    expect(picked).toBe(3);
  });
});
