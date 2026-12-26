// Customizing Home on the page: widgets moved and resized from the keyboard and by pointer, hidden and added back,
// undone, restyled, reset, and kept. The layout model on its own is tested in layout.test.ts.
import { seedClassicHome } from "./classic-home";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { computed } from "./cascade";
import { LAYOUT_VERSION, type Cell } from "../src/pages/overview/layout";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const KEY = "rig.dashboard.v1:demo";
const at = (cells: Cell[], i: string) => cells.find((c) => c.i === i)!;
const gaps = (cells: Cell[], cols = 12) => { let n = 0; for (let x = 0; x < cols; x++) { const col = cells.filter((c) => c.x <= x && x < c.x + c.w); n += Math.max(0, ...col.map((c) => c.y + c.h)) - col.reduce((s, c) => s + c.h, 0); } return n; };
const overlapping = (cells: Cell[]) => cells.some((a) => cells.some((b) => a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
describe("customizing Home", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); seedClassicHome(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  const customize = async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Customize Home" }));
    return screen.getByRole("toolbar", { name: "Customize Home" });
  };
  const tile = (name: string) => screen.getByRole("group", { name: new RegExp(`^${name}, `) });
  const said = () => document.querySelector("[aria-live]")!.textContent;
  const options = (name: string) => { fireEvent.click(screen.getByRole("button", { name: `${name} options` })); return within(screen.getByRole("dialog", { name: `${name} options` })); };
  const stored = () => JSON.parse(localStorage.getItem(KEY)!);

  // While customizing Home on a phone, Escape in the open menu finished customizing and left the menu over the page.
  it("closes just the phone menu with Escape, even while Home is being customized", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      fireEvent.click(await screen.findByRole("button", { name: "Customize Home" }));
      expect(screen.getByRole("toolbar", { name: "Customize Home" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
      await screen.findByRole("dialog", { name: "Main" });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Main" })).toBeNull());
      expect(screen.getByRole("toolbar", { name: "Customize Home" })).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // The PC is on screen before the account is, so every start drew the layout Home comes with, then the person's own.
  it("starts with the person's own Home, while Rig still reads which account is signed in", async () => {
    await customize();
    fireEvent.click(screen.getByRole("button", { name: "Hide Fans" }));
    await waitFor(() => expect(stored().widgets.find((w: { kind: string }) => w.kind === "fans").hidden).toBe(true));
    cleanup();
    class Slow extends DemoClient { override account() { return new Promise<never>(() => {}); } }
    render(<RigApp client={new Slow()} />);
    await screen.findByText(/Things to look at/i);
    expect(document.querySelector('[data-kind="temps"]')).not.toBeNull();
    expect(document.querySelector('[data-kind="fans"]')).toBeNull();
  });

  it("moves a widget with the arrow keys and resizes it with shift, saying what changed", async () => {
    await customize();
    expect(tile("Fans").getAttribute("aria-label")).toBe("Fans, Medium, place 8 of 9");
    fireEvent.keyDown(tile("Fans"), { key: "ArrowLeft" });
    expect(tile("Fans").getAttribute("aria-label")).toBe("Fans, Medium, place 7 of 9");
    expect(said()).toBe("Fans moved to place 7 of 9.");
    fireEvent.keyDown(tile("Fans"), { key: "ArrowLeft" });
    expect(said()).toBe("Fans can't move further left.");
    fireEvent.keyDown(tile("Fans"), { key: "ArrowRight", shiftKey: true });
    expect(tile("Fans").getAttribute("aria-label")).toBe("Fans, 6 columns by 5 rows, place 7 of 9");
    expect(said()).toBe("Fans is now 6 columns by 5 rows.");
    expect(stored().layouts.lg).toContainEqual({ i: "fans", x: 0, y: 16, w: 6, h: 5 });
    fireEvent.keyDown(tile("Fans"), { key: "Escape" });
    expect(screen.queryByRole("toolbar", { name: "Customize Home" })).toBeNull();
    expect(screen.queryByRole("group", { name: /^Fans, / })).toBeNull();
  });

  it("gives a chart its compact content once its tile is too short for the full one", async () => {
    await customize();
    expect(await screen.findByText("Idle")).toBeTruthy();
    fireEvent.keyDown(tile("Temperatures"), { key: "ArrowUp", shiftKey: true });
    expect(said()).toBe("Temperatures is now 7 columns by 4 rows.");
    expect(screen.queryByText("Idle")).toBeNull();
  });

  // On a narrower window the Temperatures tile kept its full form, so its pills, day names and row names ran together.
  it("gives Temperatures its small form once its tile is too narrow for the days, and names the rows under the days a little wider", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) { return this.classList.contains("dash") ? 1000 : 0; });
    try {
      await customize();
      const temps = () => tile("Temperatures");
      for (let i = 0; i < 3; i++) fireEvent.keyDown(tile("Temperatures"), { key: "ArrowLeft", shiftKey: true });
      expect(said()).toBe("Temperatures is now 4 columns by 5 rows.");
      const text = temps().textContent!;
      const days = [...temps().querySelectorAll("small")].map((d) => d.textContent!).filter(Boolean);
      for (const name of ["Peak", "Gaming", "Idle"]) expect(within(temps()).getByText(name)).toBeTruthy();
      expect(text.indexOf("Idle")).toBeGreaterThan(text.lastIndexOf(days.at(-1)!));
      fireEvent.keyDown(tile("Temperatures"), { key: "ArrowLeft", shiftKey: true });
      expect(said()).toBe("Temperatures is now 3 columns by 5 rows.");
      await waitFor(() => expect(within(temps()).queryByText("Idle")).toBeNull());
    } finally {
      width.mockRestore();
    }
  });

  it("hides a widget from its corner, closes the gap, and adds it back from the library", async () => {
    await customize();
    fireEvent.click(screen.getByRole("button", { name: "Hide Fans" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Fans" })).toBeNull());
    expect(said()).toBe("Fans hidden. Add it back from Add widget.");
    expect(gaps(stored().layouts.lg)).toBe(0);
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^When you played, .*place 8 of 8$/);
    fireEvent.click(screen.getByRole("button", { name: /^Add widget/ }));
    const library = within(screen.getByRole("dialog", { name: "Add widget" }));
    fireEvent.click(library.getByRole("button", { name: "Add Fans" }));
    expect(await screen.findByRole("heading", { name: "Fans" })).toBeTruthy();
    expect(tile("Fans").getAttribute("aria-label")).toBe("Fans, Medium, place 9 of 9");
  });

  it("hides the focused widget with Delete and moves focus to the one that takes its place, or the last one", async () => {
    await customize();
    tile("Fans").focus();
    fireEvent.keyDown(tile("Fans"), { key: "Delete" });
    await waitFor(() => expect(screen.queryByRole("group", { name: /^Fans, / })).toBeNull());
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^When you played, .*place 8 of 8$/);
    const last = screen.getAllByRole("group").find((g) => /place 8 of 8$/.test(g.getAttribute("aria-label")!))!;
    last.focus();
    fireEvent.keyDown(last, { key: "Backspace" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/place 7 of 7$/));
  });

  it("resizes Health taller and shorter from its bottom edge, the tile and its landing spot agreeing and the tiles below moving out of the way", async () => {
    await customize();
    const box = (el: Element) => {
      const s = (el as HTMLElement).style, held = "hold" in (el as HTMLElement).dataset;
      const [x, y] = ((held ? s.getPropertyValue("--hold-t") : s.transform).match(/[-\d.]+/g) ?? []).map(Number);
      return { x, y, w: parseFloat(held ? s.getPropertyValue("--hold-w") : s.width), h: parseFloat(held ? s.getPropertyValue("--hold-h") : s.height) };
    };
    const health = () => document.querySelector('.dg[data-id="health"]')!;
    const handle = health().querySelector(".dw-rh-s")!;
    const tiles = () => [...document.querySelectorAll(".dash-grid > .dg")].map((el) => ({ i: (el as HTMLElement).dataset.id!, ...box(el) }));
    const apart = () => tiles().every((a) => tiles().every((b) => a.i === b.i || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
    fireEvent.mouseDown(handle, { button: 0, clientX: 1000, clientY: 200 });
    for (const y of [260, 330, 420, 500, 420, 330, 230]) {
      fireEvent.mouseMove(document, { clientX: 1000, clientY: y });
      const held = box(health()), spot = box(document.querySelector(".dash-spot")!);
      expect(health().classList.contains("resizing")).toBe(true);
      expect([held.x, held.y, held.w, held.h]).toEqual([spot.x, spot.y, spot.w, spot.h]);
      expect(apart()).toBe(true);
    }
    fireEvent.mouseMove(document, { clientX: 1000, clientY: 330 });
    fireEvent.mouseUp(document, { clientX: 1000, clientY: 330 });
    expect(said()).toMatch(/^Health is now /);
    const saved: Cell[] = stored().layouts.lg;
    expect(at(saved, "health").h).toBeGreaterThan(2);
    expect(overlapping(saved)).toBe(false);
    expect(gaps(saved)).toBe(0);
    expect(apart()).toBe(true);
  });

  // There was no bar on a card's left or top, only on its right and bottom.
  it("resizes a card from its left and its top, the edge across from it staying put, and undoes it", async () => {
    await customize();
    const box = (id: string) => {
      const el = document.querySelector<HTMLElement>(`.dg[data-id="${id}"]`)!, s = el.style, held = "hold" in el.dataset;
      const [x, y] = ((held ? s.getPropertyValue("--hold-t") : s.transform).match(/[-\d.]+/g) ?? []).map(Number);
      return { x, y, right: x + parseFloat(held ? s.getPropertyValue("--hold-w") : s.width), foot: y + parseFloat(held ? s.getPropertyValue("--hold-h") : s.height) };
    };
    const pull = (id: string, side: "w" | "n", dx: number, dy: number, keeps: "right" | "foot") => {
      const was = box(id), handle = document.querySelector(`.dg[data-id="${id}"] .dw-rh-${side}`)!;
      fireEvent.mouseDown(handle, { button: 0, clientX: 600, clientY: 400 });
      for (const k of [0.3, 0.6, 1, 0.5, 1]) {
        fireEvent.mouseMove(document, { clientX: 600 + dx * k, clientY: 400 + dy * k });
        expect(box(id)[keeps]).toBeCloseTo(was[keeps], 0);
      }
      fireEvent.mouseUp(document, { clientX: 600 + dx, clientY: 400 + dy });
      expect(box(id)[keeps]).toBeCloseTo(was[keeps], 0);
    };
    pull("fans", "w", -100, 0, "right");
    expect(said()).toBe("Fans is now 6 columns by 5 rows.");
    expect(at(stored().layouts.lg, "fans")).toMatchObject({ x: 6, w: 6 });
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(tile("Fans").getAttribute("aria-label")).toMatch(/^Fans, Medium, /);
    pull("storage", "n", 0, -190, "foot");
    expect(at(stored().layouts.lg, "storage").h).toBe(5);
    expect(overlapping(stored().layouts.lg)).toBe(false);
    expect(gaps(stored().layouts.lg)).toBe(0);
  });

  it("resizes from the left and the top with Control, Shift and an arrow", async () => {
    await customize();
    fireEvent.keyDown(tile("Fans"), { key: "ArrowLeft", shiftKey: true, ctrlKey: true });
    expect(said()).toBe("Fans is now 6 columns by 5 rows.");
    expect(at(stored().layouts.lg, "fans")).toMatchObject({ x: 6, w: 6 });
    fireEvent.keyDown(tile("Fans"), { key: "ArrowRight", shiftKey: true, ctrlKey: true });
    expect(at(stored().layouts.lg, "fans")).toMatchObject({ x: 7, w: 5 });
    fireEvent.keyDown(tile("Health"), { key: "ArrowUp", shiftKey: true, ctrlKey: true });
    expect(said()).toBe("Health can't get any taller from the top.");
  });

  // The way in to Home held each card's animation, so the wiggle was in the stylesheet and never ran.
  it("wiggles every card while customizing, a pixel or so whatever its size and out of step, and holds it still while it's worked on", async () => {
    await customize();
    const cards = [...document.querySelectorAll<HTMLElement>(".dash-grid > .dg")];
    const wiggles = (el: Element, w = { width: 1440 } as Parameters<typeof computed>[2]) => /dw-jiggle/.test(computed(el, "animation", w) ?? "");
    for (const dg of cards) {
      const card = dg.querySelector<HTMLElement>(".dw")!;
      expect(wiggles(card)).toBe(true);
      expect(wiggles(card, { width: 1440, reduce: true })).toBe(false);
      const px = (Math.hypot(parseFloat(dg.style.width), parseFloat(dg.style.height)) / 2) * parseFloat(card.style.getPropertyValue("--jig")) * (Math.PI / 180);
      expect(px).toBeGreaterThan(0.8);
      expect(px).toBeLessThan(1.5);
      // The 3D view stands still and only its edge moves; every other card moves whole.
      expect(computed(dg, "--jig-on")).toBe("heavy" in dg.dataset ? "none" : undefined);
    }
    expect(new Set(cards.map((dg) => dg.querySelector<HTMLElement>(".dw")!.style.getPropertyValue("--jig-d"))).size).toBe(cards.length);
    const fans = document.querySelector<HTMLElement>('.dg[data-id="fans"]')!;
    fireEvent.mouseDown(fans.querySelector(".dw-rh-w")!, { button: 0, clientX: 600, clientY: 400 });
    fireEvent.mouseMove(document, { clientX: 500, clientY: 400 });
    expect(computed(fans, "--jig-on")).toBe("none");
    fireEvent.mouseUp(document, { clientX: 500, clientY: 400 });
    expect(computed(fans, "--jig-on")).toBeUndefined();
    document.documentElement.dataset.motion = "reduce";
    try { expect(wiggles(fans.querySelector(".dw")!)).toBe(false); } finally { delete document.documentElement.dataset.motion; }
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(wiggles(fans.querySelector(".dw")!)).toBe(false);
  });

  it("undoes the last change from the note, and with Ctrl Z", async () => {
    await customize();
    fireEvent.keyDown(tile("Fans"), { key: "ArrowLeft" });
    fireEvent.click(screen.getByRole("button", { name: "Hide Storage" }));
    expect(screen.queryByRole("group", { name: /^Storage, / })).toBeNull();
    const bar = screen.getByRole("toolbar", { name: "Customize Home" });
    const note = screen.getAllByRole("button", { name: "Undo" }).find((b) => !bar.contains(b))!;
    fireEvent.click(note);
    expect(tile("Storage")).toBeTruthy();
    expect(said()).toBe("Undone.");
    expect(tile("Fans").getAttribute("aria-label")).toMatch(/place 7 of 9$/);
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(tile("Fans").getAttribute("aria-label")).toMatch(/place 8 of 9$/);
  });

  it("keeps Undo in the bar once the note has gone, for touch, where there's no Ctrl Z", async () => {
    const bar = within(await customize());
    const undo = bar.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    expect(undo.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Hide Storage" }));
    expect(screen.queryByRole("group", { name: /^Storage, / })).toBeNull();
    expect(undo.disabled).toBe(false);
    fireEvent.click(undo);
    expect(tile("Storage")).toBeTruthy();
    expect(said()).toBe("Undone.");
    expect(undo.disabled).toBe(true);
  });

  it("changes what a widget shows when its style and tone change, and sizes and moves it without dragging", async () => {
    await customize();
    const temps = () => screen.getByRole("heading", { name: "Temperatures this week" }).closest(".dw")!;
    await waitFor(() => expect(within(temps() as HTMLElement).getByRole("img").textContent).toMatch(/Gaming/));
    const panel = options("Temperatures");
    fireEvent.click(panel.getByRole("button", { name: "Big numbers" }));
    expect(temps().querySelector(".pl-big")).toBeTruthy();
    expect(temps().classList.contains("tone-dark")).toBe(false);
    fireEvent.click(panel.getByRole("button", { name: "Dark" }));
    expect(temps().classList.contains("tone-dark")).toBe(true);
    // A dark widget is a tile of its own, so sitting open on the page isn't a choice.
    expect(within(panel.getByRole("group", { name: "Frame" })).getByRole("button", { name: "Open" })).toHaveProperty("disabled", true);
    fireEvent.click(panel.getByRole("switch", { name: "Name each row" }));
    expect(within(temps() as HTMLElement).queryByText("Graphics card, peak")).toBeNull();
    for (const name of ["Reset this widget", "Hide widget"]) expect(panel.queryByRole("button", { name })).toBeNull();
    const size = panel.getByRole("combobox", { name: "Size" }) as HTMLSelectElement;
    const other = [...size.options].find((o) => !o.selected)!;
    fireEvent.change(size, { target: { value: other.value } });
    await waitFor(() => expect((options("Temperatures").getByRole("combobox", { name: "Size" }) as HTMLSelectElement).selectedOptions[0].textContent).toBe(other.textContent));
    for (const name of ["Move left", "Move up", "Move down", "Move right"]) expect(panel.getByRole("button", { name })).toBeTruthy();
  });

  it("puts everything back after asking first", async () => {
    await customize();
    fireEvent.click(options("Health").getByRole("button", { name: "Dark" }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Reset…" }));
    const confirm = within(screen.getByRole("dialog", { name: "Reset Home?" }));
    fireEvent.click(confirm.getByRole("button", { name: "Keep my layout" }));
    expect(screen.getByRole("heading", { name: "Health" }).closest(".dw")!.classList.contains("tone-dark")).toBe(true);
    expect(screen.getByRole("heading", { name: "Temperatures this week" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Reset Home?" })).getByRole("button", { name: "Reset Home" }));
    // Home as it ships: the PC in 3D with its part blocks, Health in its first tone beside it, what needs a look, and the week.
    expect(screen.getByRole("heading", { name: "Health" }).closest(".dw")!.classList.contains("tone-dark")).toBe(false);
    expect(screen.getByRole("heading", { name: "Things to look at" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Parts and their temperatures" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Temperatures this week" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Parts" })).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("keeps the layout for the account across visits", async () => {
    await customize();
    fireEvent.keyDown(tile("Fans"), { key: "ArrowLeft" });
    fireEvent.click(options("Storage").getByRole("button", { name: "Big number" }));
    expect(stored()).toMatchObject({ v: LAYOUT_VERSION });
    cleanup();
    await customize();
    expect(tile("Fans").getAttribute("aria-label")).toBe("Fans, Medium, place 7 of 9");
    expect(screen.getByRole("img", { name: /^Health \d+ of 100$/ }).closest('[data-style="ring"]')).toBeTruthy();
  });

  // The play widget only showed the evenings, one way. Its options now pick the hours and the style.
  it("switches When you played between the whole day and the evenings, and between the calendar and clocks", async () => {
    await customize();
    const section = () => screen.getByRole("heading", { name: /^(When you played|Evenings this week)$/ }).closest("section")!;
    await waitFor(() => expect(section().querySelectorAll(".ev-day")).toHaveLength(7));
    let panel = options("When you played");
    expect(panel.getByRole("button", { name: "Calendar" }).getAttribute("aria-pressed")).toBe("true");
    expect(panel.getByRole("button", { name: "Whole day" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(panel.getByRole("button", { name: "Clock" }));
    await waitFor(() => expect(section().querySelectorAll(".evd-dial")).toHaveLength(7));
    expect(section().querySelector(".ev-day")).toBeNull();
    panel = within(screen.getByRole("dialog", { name: "When you played options" }));
    fireEvent.click(panel.getByRole("button", { name: "Evenings" }));
    expect(await screen.findByRole("heading", { name: "Evenings this week" })).toBeTruthy();
    expect(within(section()).getByRole("list", { name: "What ran each evening" }).querySelectorAll(".evd-dial")).toHaveLength(7);
    expect(stored().widgets.find((w: { kind: string }) => w.kind === "evenings")).toMatchObject({ style: "clock", opts: { hours: "evening" } });
  });

  it("carries a first version layout over to the grid", async () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: [{ id: "storage", kind: "storage", size: "m" }, { id: "pc", kind: "pc", size: "l" }] }));
    await customize();
    expect(tile("Storage").getAttribute("aria-label")).toBe("Storage, Medium, place 1 of 8");
  });

  it("lets go of a resize when the button comes up outside the window and no mouseup arrives", async () => {
    await customize();
    const health = () => document.querySelector('.dg[data-id="health"]')!;
    const handle = health().querySelector(".dw-rh-s")!;
    fireEvent.pointerDown(handle, { button: 0, clientX: 1000, clientY: 200, pointerType: "mouse" });
    fireEvent.mouseDown(handle, { button: 0, clientX: 1000, clientY: 200 });
    fireEvent.mouseMove(document, { clientX: 1000, clientY: 330 });
    expect(health().classList.contains("resizing")).toBe(true);
    // Released outside the window: nothing comes back but the mouse moving over the page with no button down.
    // jsdom has no PointerEvent, so a mouse event carries the pointer's type.
    const back = new MouseEvent("pointermove", { clientX: 1000, clientY: 600, buttons: 0, bubbles: true });
    Object.defineProperty(back, "pointerType", { value: "mouse" });
    act(() => { window.dispatchEvent(back); });
    expect(health().classList.contains("resizing")).toBe(false);
    expect(said()).toMatch(/^Health is now /);
    fireEvent.mouseMove(document, { clientX: 1000, clientY: 600 });
    expect(health().classList.contains("resizing")).toBe(false);
  });

  it("enters customizing from a widget's handle, or a long press on it, and leaves with Escape", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Move Storage" }), { detail: 0 });
    expect(screen.getByRole("toolbar", { name: "Customize Home" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Customize Home" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("toolbar", { name: "Customize Home" })).toBeNull();
    const health = screen.getByRole("heading", { name: "Health" }).closest(".dw")!;
    fireEvent.pointerDown(health, { button: 0, clientX: 10, clientY: 10, pointerType: "touch" });
    await new Promise((r) => setTimeout(r, 520));
    expect(screen.getByRole("toolbar", { name: "Customize Home" })).toBeTruthy();
    fireEvent.pointerUp(window);
  });
});
