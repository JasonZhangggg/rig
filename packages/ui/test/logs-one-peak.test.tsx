// The week's hottest moment reads the same wherever Logs shows it: the week's story, every sensor over the week, and the
// closer look Rig took at it. Home's week says it too.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { RecordedPoint } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { thin } = await import("../src/pages/performance/stretch");
const { AllSensors } = await import("../src/pages/logs/Lanes");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

const degrees = (text: string, re: RegExp) => Number(re.exec(text)?.[1]);

describe("The week's hottest", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => cleanup());

  it("reads the same in the week's story, every sensor, the closer look and Home", { timeout: 30000 }, async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const home = await screen.findByText("Temperatures this week");
    const figure = await waitFor(() => { const f = home.closest(".bl-temps")!.querySelector(".pl-figure"); if (!f) throw new Error("no figure yet"); return f; });
    const homePeak = degrees(figure.textContent!, /^(\d+)°Hottest$/);

    await open("logs");
    const readings = await screen.findByRole("region", { name: "Readings" });
    const story = await within(readings).findByRole("region", { name: /^A normal week/ });
    const hottest = degrees(within(story).getByLabelText("This week against the week before").textContent!, /Hottest(\d+)°/);
    const list = within(story).getByRole("list", { name: "What happened this week" });
    const hot = within(list).getAllByRole("listitem").find((li) => /took the graphics card to/.test(li.textContent!))!;
    const said = degrees(hot.textContent!, /to (\d+)°C/);
    const under = degrees(hot.textContent!, /(\d+)° under its (\d+)°C limit/);

    // Every sensor over the same week: the graphics card's row and its line in the chart's table.
    fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
    const parts = await within(readings).findByRole("region", { name: "Parts" });
    const row = within(parts).getAllByRole("button").find((b) => /^Graphics card/.test(b.textContent!))!;
    const rowPeak = degrees(row.textContent!, /Highest (\d+)°C/);
    const rowUnder = degrees(row.textContent!, /, (\d+)° under its limit/);

    // The closer look Rig took at the driver reset.
    fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
    const again = await within(readings).findByRole("list", { name: "What happened this week" });
    const reset = within(again).getAllByRole("listitem").find((li) => /driver reset/.test(li.textContent!))!;
    fireEvent.click(await within(reset).findByRole("button", { name: /^Closer look:/ }));
    const figures = await screen.findByLabelText("Key readings");
    const lookPeak = degrees(figures.textContent!, /Graphics card(\d+)°C/);
    const verdict = await screen.findByText(/^Heat may have played a part/);
    const lookUnder = degrees(verdict.textContent!, /within (\d+)°/);

    expect(hottest).toBeGreaterThan(80);
    expect({ said, rowPeak, lookPeak, homePeak }).toEqual({ said: hottest, rowPeak: hottest, lookPeak: hottest, homePeak: hottest });
    expect({ rowUnder, lookUnder }).toEqual({ rowUnder: under, lookUnder: under });
  });

  it("counts the same seven days in the story and in every sensor, early on the day after the hottest one left the week", { timeout: 30000 }, async () => {
    // A Wednesday morning: the demo's hot evening was the Wednesday before, under seven times 24 hours ago but not in this week.
    vi.setSystemTime(new Date(2026, 11, 23, 7));
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("logs");
    const readings = await screen.findByRole("region", { name: "Readings" });
    const story = await within(readings).findByRole("region", { name: /^A normal week/ });
    const hottest = degrees(within(story).getByLabelText("This week against the week before").textContent!, /Hottest(\d+)°/);
    fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
    const parts = await within(readings).findByRole("region", { name: "Parts" });
    const row = within(parts).getAllByRole("button").find((b) => /^Graphics card/.test(b.textContent!))!;
    expect(degrees(row.textContent!, /Highest (\d+)°C/)).toBe(hottest);
  });

  it("draws the week's chart up to the highest its table says", () => {
    const t0 = Date.now() - 7 * 864e5;
    const sensors = [{ id: "g", hw: "gpu" as const, hwName: "", type: "temperature" as const, name: "GPU Core", part: "gpu" }];
    // A reading every 4 minutes for a week, about 50°C, with ten minutes at 89°C one evening.
    const points: RecordedPoint[] = Array.from({ length: 2520 }, (_, k) => ({ t: t0 + k * 240_000, v: [k >= 1000 && k < 1003 ? 89 : 50 + (k % 3)] }));
    const r = { sensors, points, full: true, parts: [{ id: "gpu", name: "Graphics card", sensors: [0], lead: 0 }] };
    render(<AllSensors r={{ ...r, points: thin(points, t0, 7 * 864e5) }} whole={r} from={t0} to={t0 + 7 * 864e5} limits={{ gpu: 90 }} />);
    const chart = screen.getByRole("img", { name: "Temperatures" });
    expect(within(chart.closest(".ln-card") as HTMLElement).getAllByText("89°C").length).toBeGreaterThan(0);
    // The line's top, read against two of the chart's gridlines.
    const ticks = [...chart.querySelectorAll("text.chart-tick")].flatMap((t) => { const m = /^(\d+)°$/.exec(t.textContent!); return m ? [{ v: Number(m[1]), y: Number(t.getAttribute("y")) - 4 }] : []; });
    const [a, b] = [ticks[0], ticks[ticks.length - 1]];
    const d = chart.querySelector("path.ln-line")!.getAttribute("d") ?? "";
    const top = Math.min(...[...d.matchAll(/[ML]-?[\d.]+,(-?[\d.]+)/g)].map((m) => Number(m[1])));
    expect(a.v + ((top - a.y) * (b.v - a.v)) / (b.y - a.y)).toBeCloseTo(89, 0);
  });

  it("draws a long stretch's chart through each slot's highest reading, so a spike between drawn points keeps its height", () => {
    const t0 = Date.UTC(2026, 11, 14);
    const span = 7 * 864e5;
    // A reading every 4 minutes for a week, steady at 50°C but for one at 89°C.
    const points: RecordedPoint[] = Array.from({ length: span / 240_000 }, (_, k) => ({ t: t0 + k * 240_000, v: [k === 1000 ? 89 : 50, 10] }));
    const drawn = thin(points, t0, span);
    expect(drawn.length).toBeLessThan(points.length / 4);
    expect(Math.max(...drawn.map((p) => p.v[0]!))).toBe(89);
    expect(drawn.filter((p) => p.v[0] === 89)).toHaveLength(1);
  });
});
