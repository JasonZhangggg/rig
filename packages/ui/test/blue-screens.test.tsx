// Which driver caused a blue screen, on the Logs page, from the demo: Atlas's two blue screens came after NVIDIA's 565.90
// went in, and both crash dumps point at nvlddmkm.sys. Each row says so, the line above the log names it, and the link
// opens the graphics card's page at that driver, with Roll back beside it.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("blue screens and their likely driver", () => {
  it("names the driver on each blue screen, says what it is, and links to Roll back on the card's page", async () => {
    location.hash = "events";
    render(<RigApp client={new DemoClient()} />);
    // Above the log: both dumps point at the same driver.
    const note = await screen.findByText("Both blue screens point at NVIDIA's graphics driver", {}, { timeout: 4000 });
    expect(note).toBeTruthy();
    // Each blue screen's row says its likely cause without opening it. The count shows only blue screens.
    fireEvent.click(within(screen.getByRole("group", { name: "Show only" })).getByRole("button", { name: /Blue screens/ }));
    expect((await screen.findAllByText(/Likely cause: NVIDIA's graphics driver$/, {}, { timeout: 4000 }))).toHaveLength(2);
    fireEvent.click(screen.getAllByText("Windows crashed (blue screen)")[0].closest("button")!);
    const cause = within(await screen.findByRole("group", { name: "Likely cause" }));
    expect(cause.getByText("nvlddmkm.sys, NVIDIA's graphics driver")).toBeTruthy();
    expect(cause.getByText("NVIDIA, version 32.0.15.6590")).toBeTruthy();
    expect(cause.getByText("In 2 of 2 crash dumps")).toBeTruthy();
    expect(cause.getByText("From the crash dump Windows kept: the crash happened inside this driver.")).toBeTruthy();
    fireEvent.click(cause.getByRole("button", { name: "See the driver, and roll it back" }));
    await waitFor(() => expect(location.hash).toBe("#pc/gpu"));
    const gpu = within(await screen.findByRole("region", { name: "NVIDIA GeForce RTX 4070 SUPER driver" }, { timeout: 4000 }));
    expect(await gpu.findByText("Both blue screen crash dumps point at nvlddmkm.sys, this driver", {}, { timeout: 4000 })).toBeTruthy();
    expect(gpu.getByRole("button", { name: "Roll back to 560.94…" }).className).toBe("btn primary sm");
  }, 20_000);

  it("shows no likely cause where there are no dumps, as on Pebble", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "events";
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("heading", { level: 2, name: "Nothing went wrong in the last 30 days" }, { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Likely cause/)).toBeNull();
    expect(screen.queryByText(/blue screens point at/)).toBeNull();
  }, 20_000);
});
