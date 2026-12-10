// On a PC's first open the app can ask two things at once: how Rig's AI should run, and which model its graphics card
// is. They come one at a time, and the one in front can always be used.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalClient, MemoryStore } from "@rig/core";
import { SimulatedLink, createDemoAi, fixtures } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(cleanup);

/** Not inside anything inert, so it can be clicked and reached with Tab. */
const usable = (el: HTMLElement) => {
  for (let at: HTMLElement | null = el; at; at = at.parentElement) if (at.inert) return false;
  return true;
};

describe("Two questions on a PC's first open", () => {
  it("lets the person answer the one in front, then the other", async () => {
    const client = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts), new MemoryStore(), null, {});
    render(<RigApp client={client} host={{ ai: createDemoAi() }} />);
    const later = await screen.findByRole("button", { name: "Choose later" });
    await screen.findByText(/Which .* is it\?/);
    expect(usable(later)).toBe(true);
    fireEvent.click(later);
    const card = await screen.findByText(/Which .* is it\?/);
    expect(usable(card)).toBe(true);
    expect(usable(document.querySelector<HTMLElement>(".shell-fpanel")!)).toBe(false);
  });

  it("lets Escape close the one in front and leaves the other unanswered", async () => {
    const client = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts), new MemoryStore(), null, {});
    render(<RigApp client={client} host={{ ai: createDemoAi() }} />);
    await screen.findByRole("button", { name: "Choose later" });
    await screen.findByText(/Which .* is it\?/);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Choose later" })).toBeNull());
    const card = await screen.findByText(/Which .* is it\?/);
    expect(usable(card)).toBe(true);
  });
});
