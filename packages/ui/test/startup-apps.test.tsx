// The startup apps list: opened from Home's finding or Ctrl K, switches only draft, and the review sheet makes the change.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Step } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

const offAll = (names: string[]) => names.map((name) => ({ kind: "fix", call: { kind: "startup.app", name, enabled: false } }));

async function openFromHome(client = new DemoClient()) {
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^8 apps start with Windows/ }));
  const dialog = await screen.findByRole("dialog", { name: "Startup apps" });
  return { client, dialog: within(dialog) };
}

describe("Startup apps", () => {
  it("opens from Home's finding with Rig's suggestions drafted off, and Best left on folded", async () => {
    const { dialog } = await openFromHome();
    expect(dialog.getByText(/8 of 9 start with Windows/)).toBeTruthy();
    const suggests = within(dialog.getByRole("region", { name: "Rig suggests turning off" }));
    expect(suggests.getAllByRole("switch")).toHaveLength(5);
    for (const n of ["Steam", "Discord", "Spotify", "Epic Games Launcher", "Adobe Creative Cloud"]) {
      expect(suggests.getByRole("switch", { name: n }).getAttribute("aria-checked")).toBe("false");
    }
    expect(dialog.getAllByText("Game store and launcher. Off after review")).toHaveLength(2);
    expect(dialog.getByRole("switch", { name: "NVIDIA Broadcast" }).getAttribute("aria-checked")).toBe("false");
    expect(dialog.getByText("Chat and meetings for work or school")).toBeTruthy();
    // Best left on is folded until asked for.
    expect(dialog.queryByRole("switch", { name: "OneDrive" })).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: /Best left on/ }));
    expect(dialog.getByRole("switch", { name: "OneDrive" }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.getByText("Keeps your files backed up to OneDrive. Best left on")).toBeTruthy();
    expect(dialog.getAllByRole("switch")).toHaveLength(9);
    // No line restating that the review comes first and Undo after: the buttons say it.
    expect(dialog.queryByText(/Nothing changes until/)).toBeNull();
    // The one filled button reviews the five.
    expect((dialog.getByRole("button", { name: "Review 5 changes" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("holds the page still behind it, and lets go when it closes", async () => {
    const { dialog } = await openFromHome();
    expect(document.documentElement.style.overflow).toBe("hidden");
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Startup apps" })).toBeNull());
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("reviews only the switches as they're set, and changes nothing until you approve", async () => {
    const client = new DemoClient();
    const preview = vi.spyOn(client, "preview");
    const apply = vi.spyOn(client, "apply");
    const { dialog } = await openFromHome(client);
    // Keep Discord, and turn NVIDIA Broadcast on.
    fireEvent.click(dialog.getByRole("switch", { name: "Discord" }));
    fireEvent.click(dialog.getByRole("switch", { name: "NVIDIA Broadcast" }));
    expect(dialog.getByRole("switch", { name: "Discord" }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.getByText("Chat and voice for games. Fine to turn off")).toBeTruthy();
    // Flipping one back and forth leaves it as it was.
    fireEvent.click(dialog.getByRole("switch", { name: "Microsoft Teams" }));
    fireEvent.click(dialog.getByRole("switch", { name: "Microsoft Teams" }));
    fireEvent.click(dialog.getByRole("button", { name: "Review 5 changes" }));

    const sheet = await screen.findByRole("dialog", { name: "Change 5 startup apps?" });
    const steps = preview.mock.lastCall![1] as Step[];
    expect(steps).toEqual(expect.arrayContaining([
      { kind: "fix", call: { kind: "startup.app", name: "Steam", enabled: false } },
      { kind: "fix", call: { kind: "startup.app", name: "NVIDIA Broadcast", enabled: true } },
    ]));
    expect(JSON.stringify(steps)).not.toMatch(/Discord|Microsoft Teams/);
    expect(within(sheet).getByText("Steam")).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();

    // Cancel goes back to the list with the picks kept.
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    const list = within(await screen.findByRole("dialog", { name: "Startup apps" }));
    expect(list.getByRole("switch", { name: "Discord" }).getAttribute("aria-checked")).toBe("true");
    expect(apply).not.toHaveBeenCalled();
  });

  it("turns off every app Rig suggests once approved", async () => {
    const client = new DemoClient();
    const apply = vi.spyOn(client, "apply");
    const { dialog } = await openFromHome(client);
    const names = ["Steam", "Discord", "Spotify", "Epic Games Launcher", "Adobe Creative Cloud"];
    expect(dialog.getByRole("switch", { name: "Microsoft Teams" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(dialog.getByRole("button", { name: "Review 5 changes" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Turn off 5 startup apps?" }));
    fireEvent.click(sheet.getByRole("button", { name: "Apply 5 changes" }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    const steps = apply.mock.calls[0][1] as Step[];
    expect(steps).toHaveLength(5);
    expect(steps).toEqual(expect.arrayContaining(offAll(names)));
    expect(apply.mock.calls[0][2]).toMatchObject({ by: "you" });

    // Done closes the list too; opening it again shows them off, with nothing left to review.
    await screen.findByText("Done: Turned off 5 startup apps.");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "startup" } });
    fireEvent.click(palette.getByRole("button", { name: /^Startup apps/ }));
    const list = within(await screen.findByRole("dialog", { name: "Startup apps" }));
    await waitFor(() => expect(list.getAllByText("Game store and launcher. Turned off")).toHaveLength(2));
    expect(list.getByText(/3 of 9 start with Windows/)).toBeTruthy();
    expect((list.getByRole("button", { name: "Review changes" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("puts focus back on Review when the review sheet over it closes", async () => {
    const { dialog } = await openFromHome();
    const reviewBtn = dialog.getByRole("button", { name: "Review 5 changes" });
    fireEvent.click(reviewBtn);
    const sheet = within(await screen.findByRole("dialog", { name: "Turn off 5 startup apps?" }));
    fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Turn off 5 startup apps?" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(reviewBtn));
  });

  it("opens from Ctrl K", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "startup" } });
    fireEvent.click(palette.getByRole("button", { name: /^Startup apps/ }));
    expect(await screen.findByRole("dialog", { name: "Startup apps" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
  });

  it("asks Rig about them from the list", async () => {
    const { dialog } = await openFromHome();
    // Asking is a quiet link under the list; the foot keeps to the two buttons that close the list, so on a phone they
    // sit on one line instead of three rows covering the list.
    const foot = dialog.getByRole("button", { name: "Review 5 changes" }).parentElement!;
    expect(within(foot).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Review 5 changes"]);
    fireEvent.click(dialog.getByRole("button", { name: "Ask Rig about these" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Startup apps" })).toBeNull());
    await screen.findByRole("complementary", { name: "Ask" });
    expect(await screen.findByText("Which of my startup apps can I safely turn off?")).toBeTruthy();
  });

  it("is read-only where the PC can't be changed from, like the website", async () => {
    const client = new DemoClient();
    Object.assign(client, { caps: { local: false, applyChanges: false } });
    const { dialog } = await openFromHome(client);
    for (const s of dialog.getAllByRole("switch")) expect((s as HTMLButtonElement).disabled).toBe(true);
    expect(dialog.queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(dialog.getByRole("switch", { name: "Steam" }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.getByText("Startup apps are changed from the Rig app on Atlas.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await act(async () => {});
    expect(screen.queryByRole("dialog", { name: "Startup apps" })).toBeNull();
  });
});
