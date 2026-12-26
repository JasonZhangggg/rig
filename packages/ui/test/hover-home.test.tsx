// Home's charts, bars, rings and meters each answer a hover with a small card: what the mark is and its figures.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

const KEY = "rig.dashboard.v1:demo";
type Shown = { kind: string; style?: string; size?: string; opts?: Record<string, unknown> };
const showOnly = (shown: Shown[]) =>
  localStorage.setItem(KEY, JSON.stringify({
    v: 1,
    widgets: [...shown, ...KIND_ORDER.filter((k) => !shown.some((s) => s.kind === k)).map((kind) => ({ kind, hidden: true }))]
      .map((w) => ({ id: w.kind, size: "l", hidden: false, ...w })),
  }));
const card = () => document.querySelector(".tip")?.textContent ?? null;

/** Renders Home with only these widgets, waits for a mark, and hovers it. */
async function hover(shown: Shown[], selector: string, pick: (els: Element[]) => Element = (els) => els[els.length - 1]) {
  showOnly(shown);
  render(<RigApp client={new DemoClient()} />);
  let marks: Element[] = [];
  await waitFor(() => { marks = [...document.querySelectorAll(selector)]; expect(marks.length).toBeGreaterThan(0); });
  fireEvent.pointerEnter(pick(marks));
  await waitFor(() => expect(card()).not.toBeNull());
  return card()!;
}

describe("hover cards on Home", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("reads a day of temperatures from each style", async () => {
        expect(await hover([{ kind: "temps", style: "big" }], ".pl-big-day", (els) => els[0])).toMatch(/^[A-Z][a-z]+day(Idle\d+°)?(Gaming\d+°)?Peak\d+°/);
  });

  it("names the hottest day when the pointer is on it", async () => {
    showOnly([{ kind: "temps", style: "big" }]);
    render(<RigApp client={new DemoClient()} />);
    await waitFor(() => expect(document.querySelectorAll(".pl-big-day").length).toBe(7));
    const said: string[] = [];
    for (const day of document.querySelectorAll(".pl-big-day")) {
      fireEvent.pointerEnter(day);
      await waitFor(() => expect(card()).toMatch(/Peak\d+°/));
      said.push(card()!);
      fireEvent.pointerLeave(day);
    }
    // The hottest day came near the limit, so its card says it ran hot.
    expect(said.filter((t) => /Ran hot$/.test(t))).toHaveLength(1);
  });

  it("gives a fan slice's fastest speed", async () => {
        expect(await hover([{ kind: "fans", style: "bars" }], ".pl-bars > span")).toMatch(/Fastest fan[\d,]+ rpmSo far$/);
  });

  it("says when a sitting ran, what it was and how long, without a native tooltip", async () => {
    const text = await hover([{ kind: "evenings" }], ".ev-s", (els) => els.find((e) => e.textContent?.includes("Baldur"))!);
    expect(text).toMatch(/^([A-Z][a-z]+day|Today)Baldur's Gate 3, \d{1,2}(:\d{2})?\s[AP]M to \d{1,2}(:\d{2})?\s[AP]M[\d.]+ h(Played[\d.]+ h)?$/);
    expect(document.querySelector(".ev [title]")).toBeNull();
  });

  it("says the same of a sitting's arc on the clock", async () => {
    const text = await hover([{ kind: "evenings", style: "clock" }], ".evd-dial", (els) => els.find((e) => e.querySelector(".evd-face > .sr-only")?.textContent?.startsWith("Baldur"))!.querySelector(".evd-sit")!);
    expect(text).toMatch(/^([A-Z][a-z]+day|Today)Baldur's Gate 3, \d{1,2}(:\d{2})?\s[AP]M to \d{1,2}(:\d{2})?\s[AP]M[\d.]+ h(Played[\d.]+ h)?$/);
    expect(document.querySelector(".evd [title]")).toBeNull();
  });

  it("lists what holds the health score down, from the ring or the big number", async () => {
    showOnly([{ kind: "health", style: "number" }]);
    render(<RigApp client={new DemoClient()} />);
    const ring = await screen.findByRole("img", { name: /^Health \d+ of 100$/ });
    fireEvent.focus(ring);
    await waitFor(() => expect(card()).toMatch(/^Lowest scoresCrashes and errors\d+Startup and speed\d+/));
    fireEvent.blur(ring);
    expect(card()).toBeNull();
    cleanup();
    expect(await hover([{ kind: "health", style: "number" }], ".f-hnum")).toMatch(/^Lowest scoresCrashes and errors\d+Startup and speed\d+/);
  });

  it("says what an area of health takes off the score, not the score printed beside it", async () => {
    const text = await hover([{ kind: "health", opts: { breakdown: true } }], ".f-hparts > li", (els) => els.find((e) => e.textContent?.startsWith("Startup"))!);
    expect(text).toMatch(/^Startup and speedOff the health score\d+ points?$/);
    cleanup();
    expect(await hover([{ kind: "health", opts: { breakdown: true } }], ".f-hparts > li", (els) => els.find((e) => e.textContent?.startsWith("Storage"))!)).toBe("StorageFull marks, nothing off the score");
  });

  it("gives a storage share in GB and against all the space", async () => {
    expect(await hover([{ kind: "storage", style: "bar" }], ".f-store-bar i", (els) => els[0])).toMatch(/^C: WindowsUsed[\d.]+ [GT]BOf all space\d+%$/);
  });

  it("puts a live temperature against where the part slows down", async () => {
    const text = await hover([{ kind: "live", style: "meters" }], ".f-live-list > li", (els) => els.find((e) => e.textContent?.startsWith("CPU"))!);
    expect(text).toMatch(/^CPUCurrent\d+°Slows down at\d+°\d+% busy$/);
  });

  it("reads a part's track: its reading now and its usual first, then its highest this week, when that was, and where it slows down", async () => {
    showOnly([{ kind: "pc", style: "parts" }]);
    render(<RigApp client={new DemoClient()} />);
    await screen.findAllByText(/ran hot this week/);
    fireEvent.pointerEnter(document.querySelector(".pbp-track:not(.none)")!);
    await waitFor(() => expect(card()).toMatch(/^Graphics cardCurrent\d+°Usual\d+–\d+°Highest this week\d+°((Made for up to|Slows down at)\d+°)?(Today|[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+), in Cyberpunk 2077$/));
  });

  it("says what wore a drive from its life left bar", async () => {
    expect(await hover([{ kind: "drives", style: "meters" }], ".f-rows-meter", (els) => els[0])).toMatch(/^Samsung 990 PRO 2 TBWritten so far[\d.]+ TB$/);
  });

  it("says when a running log started and when it ends", async () => {
    showOnly([{ kind: "logs" }]);
    const client = new DemoClient();
    await client.startRecording("demo-atlas", { reason: "Why is it loud?", minutes: 30 });
    render(<RigApp client={client} host={{ thisPC: () => "demo-atlas" }} />);
    await waitFor(() => expect(document.querySelector(".f-rows-meter")).not.toBeNull());
    fireEvent.pointerEnter(document.querySelector(".f-rows-meter")!);
    await waitFor(() => expect(card()).toMatch(/^RecordingStarted\d{1,2}:\d{2}\s?[AP]MEnds\d{1,2}:\d{2}\s?[AP]M$/));
  });
});
