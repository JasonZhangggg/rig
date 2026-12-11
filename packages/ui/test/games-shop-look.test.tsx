// How Games and Upgrades look on the page they're drawn on: the stylesheet applied to the real markup at a window
// width (test/cascade.ts), since jsdom draws nothing itself.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { computed } from "./cascade";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function show(route: string, client = new DemoClient()) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Games", () => {
  // The empty card's heading sat 6px under its top edge: the page's card padding won over the card's own.
  it("gives the empty card room above its heading, on a desktop and a phone, with its ghost button lined up", async () => {
    const client = new DemoClient();
    client.history = async () => [{ t: Date.now() - 36e5, cpu: 45, gpu: 38, busy: false, game: null }];
    await show("games", client);
    const card = (await screen.findByText("No games this week")).closest(".card")!;
    expect(computed(card, "padding-top", { width: 1440 })).toBe("28px");
    expect(computed(card, "padding-left", { width: 1440 })).toBe("20px");
    expect(computed(card, "padding-top", { width: 390 })).toBe("22px");
    expect(computed(screen.getByRole("button", { name: "Show the month" }), "margin-left")).toBe("calc(-1 * var(--hang))");
  });
});
