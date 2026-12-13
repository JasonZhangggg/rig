// "Safe and up to date": the Safety tab of My PC and its Home widget, from the demo PCs' readings. Atlas has an update
// waiting since yesterday for a restart; Pebble's virus definitions are 9 days old. Everything else reads as fine, with what was read.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

const KEY = "rig.dashboard.v1:demo";
const rowsOf = async () => within(await screen.findByRole("list", { name: "Safe and up to date" })).getAllByRole("listitem");

describe("safe and up to date", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("shows the four rows on My PC's Safety tab, with a chip only on the one that needs a look", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    const rows = await rowsOf();
    expect(rows.map((r) => r.querySelector(".row-title > span")?.textContent)).toEqual(["Windows updates", "Virus protection", "Firewall", "Backup"]);
    expect(within(rows[0]).getByText("Last update 12 days ago")).toBeTruthy();
    expect(within(rows[1]).getByText("9 days old")).toBeTruthy();
    expect(within(rows[1]).getByText("Microsoft Defender, on, updated 9 days ago")).toBeTruthy();
    expect(within(rows[2]).getByText("On for every network")).toBeTruthy();
    expect(within(rows[3]).getByText("File History copied 2 days ago")).toBeTruthy();
    expect(rows.flatMap((r) => [...r.querySelectorAll(".chip")]).length).toBe(1);
    // The verdict is the tab's title, and the one row that needs a look is its one filled button, at the foot.
    expect(screen.getByRole("heading", { level: 2, name: "One thing needs a look" })).toBeTruthy();
    expect(screen.getByText("Checked 5 minutes ago")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Ask/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Ask about virus protection" }).className).toContain("primary");
    expect(screen.getByRole("link", { name: "Safety" }).getAttribute("aria-current")).toBe("page");
  });

  it("says a fresh restart is waiting without calling it a problem", async () => {
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    const rows = await rowsOf();
    expect(within(rows[0]).getByText("Last update yesterday, restart to finish it")).toBeTruthy();
    // Whether the restart matters is said on the row, not behind Details: a row with nothing to do has no Details.
    expect(within(rows[0]).getByText(/Restart when it suits you\./)).toBeTruthy();
    expect(within(rows[0]).getByText("Fine:")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Details:/ })).toBeNull();
    expect(rows.flatMap((r) => [...r.querySelectorAll(".chip")]).length).toBe(0);
    // Under My PC's line about the whole PC (here, a hot graphics card), the all-clear says what it covers.
    expect(screen.getByRole("heading", { level: 2, name: "Updates, virus protection, firewall and backup are fine" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Nothing needs a look" })).toBeNull();
    // Nothing to look at: one quiet Ask for all four, not one per row.
    expect(screen.getAllByRole("button", { name: /^Ask/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Ask Rig about these" }).className).not.toContain("primary");
  });

  it("says why and what to do in Details, and asks the chat about the one that needs a look", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    await rowsOf();
    fireEvent.click(screen.getByRole("button", { name: "Details: Virus protection" }));
    expect(screen.getByText(/under Protection updates choose Check for updates/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask about virus protection" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(location.hash).toBe("#safety");
  });

  it("shows the Home widget when it's added, and opens the Safety tab from a row", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: ["safety", ...KIND_ORDER.filter((k) => k !== "safety")].map((kind) => ({ id: kind, kind, hidden: kind !== "safety", size: "m" })) }));
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { name: "Safe and up to date" })).toBeTruthy();
    const row = await screen.findByRole("button", { name: /^Virus protection/ });
    expect(row.textContent).toContain("Microsoft Defender, on, updated 9 days ago");
    expect(row.getAttribute("data-sev")).toBe("warn");
    expect(screen.getByRole("button", { name: /^Firewall/ }).getAttribute("data-sev")).toBeNull();
    fireEvent.click(row);
    await waitFor(() => expect(location.hash).toBe("#safety"));
  });

  it("isn't on a new Home, and the problem still shows in Things to look at", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    expect((await screen.findAllByText("Virus definitions are 9 days old")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Safe and up to date" })).toBeNull();
  });
});
