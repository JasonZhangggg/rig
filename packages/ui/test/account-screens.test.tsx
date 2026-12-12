// The account's screens: Your PCs, sign-in and approving a PC's sign-in from the website.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

describe("Your PCs", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => cleanup());

  // The page is the account's, reached from the PC switcher's menu, but nothing in the sidebar said where you were.
  it("marks the PC switcher, where it's reached from, as the place you are", async () => {
    render(<RigApp client={new DemoClient()} />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    const switcher = within(nav).getByRole("button", { name: /switch PC$/ });
    expect(switcher.getAttribute("aria-current")).toBeNull();
    await open("web");
    expect(await screen.findByRole("heading", { level: 1, name: "Your PCs" })).toBeTruthy();
    expect(switcher.getAttribute("aria-current")).toBe("page");
    expect(within(nav).queryAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(0);
    await open("overview");
    expect(switcher.getAttribute("aria-current")).toBeNull();
  });
});
