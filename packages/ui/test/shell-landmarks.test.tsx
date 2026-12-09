// The frame around every page: a way past the sidebar for the keyboard, the sidebar announced as navigation, the
// phone's top bar naming the page that's open, and the review sheet naming the PC in its own words.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const phone = () => vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));

describe("the frame around every page", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("starts with a link that skips the sidebar and puts focus on the page, without leaving it", async () => {
    location.hash = "#logs";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Logs" })).toBeTruthy();
    const skip = screen.getByRole("link", { name: "Skip to the page" });
    // First in the page, ahead of the sidebar's controls.
    const first = document.querySelector("a[href], button");
    expect(first).toBe(skip);
    fireEvent.click(skip);
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(location.hash).toBe("#logs");
    expect(screen.getByRole("heading", { level: 1, name: "Logs" })).toBeTruthy();
  });

  it("announces the sidebar as the main navigation", async () => {
    render(<RigApp client={new DemoClient()} />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: /^Home/ })).toBeTruthy();
  });

  it("names Your PCs in the phone's top bar", async () => {
    phone();
    location.hash = "#web";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Your PCs" })).toBeTruthy();
    const top = screen.getByRole("banner");
    expect(within(top).getByText("Your PCs")).toBeTruthy();
    expect(within(top).queryByText("web")).toBeNull();
  });
});
