// Look with admin rights: a read Windows answers only to administrators waits on a small green card in the chat.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function ask(q: string) {
  render(<RigApp client={new DemoClient()} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.change(await screen.findByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  return within(await screen.findByRole("region", { name: "Look with admin rights" }, { timeout: 4000 }));
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("Look with admin rights", () => {
  it("shows what it reads, that it changes nothing and the exact read; Look reads it and the answer goes on", async () => {
    const card = await ask("Which Windows features are on?");
    expect(card.getByText("Lists Windows features.")).toBeTruthy();
    expect(card.getByText("Changes nothing")).toBeTruthy();
    expect(card.getByText("Show what runs")).toBeTruthy();
    expect(card.getByText(/Get-WindowsOptionalFeature -Online/)).toBeTruthy();
    expect(card.getByRole("button", { name: "Look" }).className).toBe("btn primary sm");
    fireEvent.click(card.getByRole("button", { name: "Look" }));
    expect(await card.findByText("Looked", {}, { timeout: 4000 })).toBeTruthy();
    expect(card.getByText("Rig read it with admin rights. Nothing changed.")).toBeTruthy();
    expect(card.queryByRole("button", { name: "Look" })).toBeNull();
    expect(await screen.findByText(/WSL isn't on yet/, {}, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("reads nothing after Not now, and says how to see it yourself", async () => {
    const card = await ask("Is WSL turned on?");
    fireEvent.click(card.getByRole("button", { name: "Not now" }));
    expect(await card.findByText("Not looked at", {}, { timeout: 4000 })).toBeTruthy();
    expect(await screen.findByText(/Turn Windows features on or off/, {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/Here's what's on/)).toBeNull();
  }, 20_000);
});
