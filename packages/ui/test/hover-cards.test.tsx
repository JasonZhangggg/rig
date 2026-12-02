// Every chart, bar and meter answers a hover (or focus, or tap) with one small card: what the mark is and its value.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

const KEY = "rig.dashboard.v1:demo";
const showOnly = (shown: string[]) =>
  localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: [...shown, ...KIND_ORDER.filter((k) => !shown.includes(k))].map((kind) => ({ id: kind, kind, hidden: !shown.includes(kind), size: "m" })) }));
const card = () => document.querySelector(".tip");

describe("hover cards", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("reads the Last hour chart at a moment, one line per part, and closes with Escape", async () => {
    showOnly(["trend"]);
    render(<RigApp client={new DemoClient()} />);
    const chart = await screen.findByRole("img", { name: /^Processor \d+°, Graphics card \d+°$/ });
    expect(card()).toBeNull();
    fireEvent.keyDown(chart, { key: "End" });
    await waitFor(() => expect(card()).not.toBeNull());
    expect(card()!.textContent).toMatch(/^\d{1,2}:\d{2}\s?[AP]MProcessor\d+°Graphics card\d+°$/);
    fireEvent.keyDown(chart, { key: "Escape" });
    expect(card()).toBeNull();
  });
});
