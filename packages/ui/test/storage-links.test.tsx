// Links into Storage land on what they promise: "See what to clear" on Home opened the page at its top, two screens above
// the list, and Back from there went to the parts list and not to Home.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Inventory } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const inv = (c: DemoClient) => (c as unknown as { pcs: Record<string, { inv: Inventory }> }).pcs["demo-atlas"].inv;

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

/** Home, with its finding's own next step pressed. */
async function fromHome(client: DemoClient, press: RegExp) {
  render(<RigApp client={client} />);
  const go = (await screen.findAllByRole("button", { name: press }, { timeout: 10_000 }))[0];
  const steps = history.length;
  fireEvent.click(go);
  await screen.findByRole("heading", { level: 1, name: "Storage" }, { timeout: 10_000 });
  await waitFor(() => expect(location.hash).toBe("#pc/ssd"));
  return history.length - steps;
}
const back = () => act(async () => { history.back(); await new Promise((r) => setTimeout(r, 40)); });

describe("a link into Storage", { timeout: 20_000 }, () => {
  it("opens what to clear for a full C:, as one step, so Back closes it and the next Back is Home", async () => {
    expect(await fromHome(new DemoClient({ atlasFull: true }), /See what to clear/)).toBe(1);
    expect(await screen.findByRole("dialog", { name: "Clear leftovers" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await back();
    expect(location.hash).not.toMatch(/^#pc/);
    expect(await screen.findByText(/Things to look at/i)).toBeTruthy();
  });

  it("opens Storage however soon after Home is drawn it's pressed", async () => {
    // Pressed as soon as the row is in the page, ahead of the 3D view being told that no part is picked.
    const pressed = new Promise<void>((done) => {
      const seen = new MutationObserver(() => {
        const go = [...document.querySelectorAll("button")].find((b) => /See what to clear/.test(b.textContent ?? ""));
        if (go) { seen.disconnect(); fireEvent.click(go); done(); }
      });
      seen.observe(document.body, { subtree: true, childList: true });
    });
    render(<RigApp client={new DemoClient({ atlasFull: true })} />);
    await pressed;
    expect(await screen.findByRole("heading", { level: 1, name: "Storage" })).toBeTruthy();
  });

  it("opens a failing drive's own sheet, at what to do first", async () => {
    const client = new DemoClient();
    const a = (id: number, raw: number) => ({ id, current: 100, worst: 100, raw });
    inv(client).disks[1].smart = [a(5, 1_840), a(187, 12), a(197, 96), a(198, 96)];
    await fromHome(client, /See the drive/);
    expect((await screen.findByRole("dialog", { name: "Seagate BarraCuda 4 TB" })).textContent).toContain("Copy anything you need off it now.");
  });

  it("opens what fills D: when D: is the full one, since what Rig clears is on C:", async () => {
    const client = new DemoClient();
    inv(client).volumes.find((v) => v.letter === "D:")!.freeGb = 60;
    await fromHome(client, /See what fills it/);
    await screen.findByRole("dialog", { name: "Find big files" });
    expect(screen.getByRole("button", { name: "D:" }).getAttribute("aria-pressed")).toBe("true");
  });
});
