// A toast stays for a set time, shown by a hairline that runs out under it, and holds while someone is reading it:
// the pointer over it, focus in it, or the window hidden. It then goes on with the time it had left.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const { RigApp } = await import("../src/App");
const { animating } = await import("./toast-leaving");

const DONE = "Done: Set LG 27GP850 to 165 Hz.";
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const toast = () => document.querySelector<HTMLElement>(".toast:not([data-closing])");

let hidden = false;
Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });

let motion: ReturnType<typeof animating> | undefined;
afterEach(() => { cleanup(); hidden = false; location.hash = ""; motion?.stop(); motion = undefined; });


/** Presses Undo the way a person does: the pointer goes over the toast, then Undo is focused and clicked. */
async function pressUndo(card: HTMLElement) {
  fireEvent.pointerEnter(card);
  const undo = within(card).getByRole("button", { name: "Undo" });
  act(() => undo.focus());
  await act(async () => { fireEvent.click(undo); await Promise.resolve(); });
}

/** Applies a change, so a toast with Undo comes up; the clock only moves when the test moves it. */
async function undoToast() {
  location.hash = "changes";
  render(<RigApp client={new DemoClient()} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /^Review: / }));
  const apply = await screen.findByRole("button", { name: /^Apply/ });
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  fireEvent.click(apply);
  for (let i = 0; i < 100 && !screen.queryByText(DONE); i++) await tick(10);
  expect(toast()?.textContent).toContain(DONE);
  return toast()!;
}

describe("Toast timer", () => {
  it("goes after its time, with a line that runs out over exactly that time", async () => {
    const card = await undoToast();
    expect(card.style.getPropertyValue("--toast-ms")).toBe("6000ms");
    expect(card.querySelector(".toast-time")?.getAttribute("aria-hidden")).toBe("true");
    await tick(5900);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    await tick(200);
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it("holds while the pointer is over it, and goes on with the time it had left", async () => {
    const card = await undoToast();
    await tick(4000);
    fireEvent.pointerEnter(card);
    expect(card.hasAttribute("data-held")).toBe(true);
    await tick(20000);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    fireEvent.pointerLeave(card);
    expect(card.hasAttribute("data-held")).toBe(false);
    await tick(1900);
    expect(screen.getByText(DONE)).toBeTruthy();
    await tick(200);
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it("holds while focus is on Undo", async () => {
    const card = await undoToast();
    await tick(3000);
    act(() => screen.getByRole("button", { name: "Undo" }).focus());
    await tick(20000);
    expect(screen.getByText(DONE)).toBeTruthy();
    act(() => (document.activeElement as HTMLElement).blur());
    expect(card.hasAttribute("data-held")).toBe(false);
    await tick(2900);
    expect(screen.getByText(DONE)).toBeTruthy();
    await tick(200);
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it("holds while the window is hidden", async () => {
    const card = await undoToast();
    await tick(1000);
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(card.hasAttribute("data-held")).toBe(true);
    await tick(60000);
    expect(screen.getByText(DONE)).toBeTruthy();
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await tick(4900);
    expect(screen.getByText(DONE)).toBeTruthy();
    await tick(200);
    expect(screen.queryByText(DONE)).toBeNull();
  });

  // Undo brought the change back, but the toast it was on stayed on screen for good, still offering Undo.
  it("goes once Undo is pressed on a change just made, though the pointer was on it", async () => {
    motion = animating();
    const card = await undoToast();
    await pressUndo(card);
    await tick(500);
    await motion.end();
    expect(screen.queryByText(DONE)).toBeNull();
    expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(0);
    expect(document.querySelectorAll(".toast[data-closing]")).toHaveLength(0);
  });

  it("keeps an error until Dismiss, with no line", async () => {
    const client = new DemoClient();
    client.preview = () => Promise.reject(new Error("offline"));
    location.hash = "changes";
    render(<RigApp client={client} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const review = await screen.findByRole("button", { name: /^Review: / });
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(review);
    for (let i = 0; i < 100 && !screen.queryByRole("alert"); i++) await tick(10);
    const card = screen.getByRole("alert");
    expect(card.textContent).toMatch(/^Couldn't read the current settings/);
    expect(card.querySelector(".toast-time")).toBeNull();
    await tick(60000);
    expect(screen.getByRole("alert")).toBe(card);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("holds the line too, and shows no moving line with less motion", () => {
    const sheet = postcss.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/components.css"), "utf8"));
    const found: { sel: string; at: string; decls: Record<string, string> }[] = [];
    sheet.walkRules((r) => {
      if (!r.selector.includes("toast-time")) return;
      const at = r.parent?.type === "atrule" ? (r.parent as postcss.AtRule).params : "";
      found.push({ sel: r.selector, at, decls: Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [(d as postcss.Declaration).prop, (d as postcss.Declaration).value])) });
    });
    const line = found.find((r) => r.sel === ".toast-time::after" && !r.at)!.decls;
    expect(line.height).toBe("1px");
    expect(line["transform-origin"]).toBe("left");
    expect(line.animation).toMatch(/var\(--toast-ms.*\) linear forwards/);
    expect(found.find((r) => r.sel === ".toast[data-held] .toast-time::after")?.decls["animation-play-state"]).toBe("paused");
    // A toast fading out shows no line: the copy that fades would start it again from full.
    expect(found.find((r) => r.sel === ".toast[data-closing] .toast-time")?.decls.display).toBe("none");
    expect(found.find((r) => r.sel === ".toast-time" && r.at === "(prefers-reduced-motion: reduce)")?.decls.display).toBe("none");
    expect(found.find((r) => r.sel === ':root[data-motion="reduce"] .toast-time')?.decls.display).toBe("none");
  });
});
