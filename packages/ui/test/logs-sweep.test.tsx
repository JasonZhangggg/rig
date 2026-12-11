// Logs, looked at closely: what each view says and where things sit as you move through it.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

async function start(client = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  return client;
}

/** Readings over a stretch, every sensor. */
async function readingsOver(span: string) {
  await open("logs");
  const readings = await screen.findByRole("region", { name: "Readings" });
  fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
  fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: span }));
  await within(readings).findByRole("img", { name: "Temperatures" });
  return readings;
}

beforeEach(() => {
  location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Logs, Readings", () => {
  // Over a month, "Wed 8:50 PM" could be any of four Wednesdays.
  it("says the date of a moment over a month, not only its weekday", async () => {
    await start();
    const readings = await readingsOver("Month");
    const parts = within(readings).getByRole("region", { name: "Parts" });
    const highs = within(parts).getAllByText(/^Highest /).map((e) => e.textContent ?? "");
    expect(highs.length).toBeGreaterThan(0);
    for (const h of highs) expect(h).toMatch(/ at [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M/);
    // The time under the crosshair says the date too.
    const chart = within(readings).getByRole("img", { name: "Temperatures" });
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    const pill = chart.closest(".ln-lane")!.querySelector(".ln-when text")!;
    expect(pill.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M$/);
  });
});
