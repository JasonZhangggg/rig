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
    expect(await hover([{ kind: "temps", style: "caps" }], ".pl-cap-col")).toMatch(/^Today(Idle\d+°)?(Gaming\d+°)?Peak\d+°/);
    cleanup();
    expect(await hover([{ kind: "temps", style: "big" }], ".pl-big-day", (els) => els[0])).toMatch(/^[A-Z][a-z]+day(Idle\d+°)?(Gaming\d+°)?Peak\d+°/);
  });

  it("names the hottest day when the pointer is on it", async () => {
    showOnly([{ kind: "temps", style: "caps" }]);
    render(<RigApp client={new DemoClient()} />);
    await waitFor(() => expect(document.querySelector(".pl-cap.top")).not.toBeNull());
    fireEvent.pointerEnter(document.querySelector(".pl-cap.top")!.closest(".pl-cap-col")!);
    await waitFor(() => expect(card()).toMatch(/The hottest of the 7 days$/));
  });

  it("gives a fan slice's fastest speed and a fan ring's share of its top", async () => {
    expect(await hover([{ kind: "fans", style: "dots" }], ".pl-dots > g", (els) => els[els.length - 2])).toMatch(/^[A-Z][a-z]+day .+Fastest fan[\d,]+ rpm/);
    cleanup();
    expect(await hover([{ kind: "fans", style: "bars" }], ".pl-bars > g")).toMatch(/Fastest fan[\d,]+ rpmSo far$/);
    cleanup();
    expect(await hover([{ kind: "fans", style: "rings" }], ".pl-rings > li", (els) => els[0])).toMatch(/^.+Now[\d,]+ rpmTop speed[\d,]+ rpm\d+% of its top speed$/);
  });

  it("says when an evening's session started and how long it ran, without a native tooltip", async () => {
    const text = await hover([{ kind: "evenings", style: "pills" }], ".pl-tl-pill", (els) => els.find((e) => e.textContent?.includes("BG"))!);
    expect(text).toMatch(/^Baldur's Gate 3[A-Z][a-z]+day\d{1,2}:\d{2}\s?[AP]MRan for[\d.]+ h/);
    expect(document.querySelector(".pl-tl [title]")).toBeNull();
    cleanup();
    expect(await hover([{ kind: "evenings", style: "thin" }], ".pl-tl-bar")).toMatch(/Ran for[\d.]+ h/);
  });

  it("lists what holds the health score down, from the ring or the big number", async () => {
    showOnly([{ kind: "health", style: "ring" }]);
    render(<RigApp client={new DemoClient()} />);
    const ring = await screen.findByRole("img", { name: /^Health \d+ of 100$/ });
    fireEvent.focus(ring);
    await waitFor(() => expect(card()).toMatch(/^Lowest scores?Startup and speed\d+/));
    fireEvent.blur(ring);
    expect(card()).toBeNull();
    cleanup();
    expect(await hover([{ kind: "health", style: "number" }], ".f-hnum")).toMatch(/^Lowest scores?Startup and speed\d+/);
  });

  it("says what an area of health takes off the score, not the score printed beside it", async () => {
    const text = await hover([{ kind: "health", opts: { breakdown: true } }], ".f-hparts > li", (els) => els.find((e) => e.textContent?.startsWith("Startup"))!);
    expect(text).toMatch(/^Startup and speedOff the health score\d+ points?$/);
    cleanup();
    expect(await hover([{ kind: "health", opts: { breakdown: true } }], ".f-hparts > li", (els) => els.find((e) => e.textContent?.startsWith("Storage"))!)).toBe("StorageFull marks, nothing off the score");
  });

  it("gives a storage share in GB and against all the space", async () => {
    expect(await hover([{ kind: "storage", style: "bar" }], ".f-store-bar i", (els) => els[0])).toMatch(/^C: WindowsUsed[\d.]+ [GT]BOf all space\d+%$/);
    cleanup();
    expect(await hover([{ kind: "storage", style: "ring" }], ".f-store-ring")).toMatch(/^All drivesUsed[\d.]+ [GT]BFree[\d.]+ [GT]B$/);
  });

  it("puts a live temperature against where the part slows down", async () => {
    const text = await hover([{ kind: "live", style: "meters" }], ".f-live-list > li", (els) => els.find((e) => e.textContent?.startsWith("CPU"))!);
    expect(text).toMatch(/^CPUNow\d+°Slows down at\d+°\d+% busy$/);
  });

  it("reads a part's track: its highest this week, when that was, and where it slows down", async () => {
    showOnly([{ kind: "pc", style: "parts" }]);
    render(<RigApp client={new DemoClient()} />);
    await screen.findAllByText(/ran hot this week/);
    fireEvent.pointerEnter(document.querySelector(".pbp-track:not(.none)")!);
    await waitFor(() => expect(card()).toMatch(/^Graphics cardHighest this week\d+°(Slows down at\d+°)?(Today|[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+), in Cyberpunk 2077$/));
  });

  it("says what wore a drive from its life left bar", async () => {
    expect(await hover([{ kind: "drives", style: "meters" }], ".f-rows-meter", (els) => els[0])).toMatch(/^Samsung SSD 990 PRO 2TBWritten so far[\d.]+ TB$/);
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
