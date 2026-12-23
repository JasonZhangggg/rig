// Tune: every tool that makes the PC faster or quieter, with what each kept change gained. Each row opens the tool's
// own sheet or card, and nothing on the PC changes until the person approves it there.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Change, HistoryPoint } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());
function fast() { const pace = DemoClient.pace; DemoClient.pace = 0; onTestFinished(() => { DemoClient.pace = pace; }); }
const changesOf = (c: DemoClient, pc = "demo-atlas") => (c as unknown as { pcs: Record<string, { changes: Change[] }> }).pcs[pc].changes;

async function show(client = new DemoClient(), pc = "demo-atlas") {
  localStorage.setItem("rig.pc", pc);
  location.hash = "tune";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("heading", { level: 1, name: "Tune" });
  return client;
}

const card = (name: RegExp | string) => within(screen.getByRole("region", { name }));
const rowOf = (region: ReturnType<typeof card>, title: string) => region.getByText(title).closest("li")!;
/** Opens a row or a tile, which is itself the button, and returns its sheet. */
const press = (region: ReturnType<typeof card>, title: string) => fireEvent.click(region.getByText(title).closest("button")!);
const sheet = (name: string) => within(screen.getByRole("dialog", { name }));

describe("Tune", () => {
  it("sits under Fix problems in the sidebar and opens from it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const side = within(screen.getByRole("navigation", { name: "Main" }));
    const group = side.getByText("Fix problems").closest(".fp-group")!;
    expect(within(group as HTMLElement).getByRole("link", { name: /^Tune/ }).getAttribute("href")).toBe("#tune");
    fireEvent.click(side.getByRole("link", { name: /^Tune/ }));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("heading", { level: 1, name: "Tune" })).toBeTruthy();
  });

  it("a kept change shows its measurement, with Undo", async () => {
    await show();
    const kept = card(/^Kept, and what it gained/);
    await waitFor(() => expect(kept.getByText(/^Saved about [\d.]+ GB of memory\.$/)).toBeTruthy(), { timeout: 10_000 });
    const widgets = rowOf(kept, "Widgets off");
    expect(within(widgets).getByRole("button", { name: "Undo: Widgets off" })).toBeTruthy();
    press(kept, "Widgets off");
    expect(within(sheet("Widgets off").getByRole("group", { name: "Before and after" })).getByText("Memory in use when quiet")).toBeTruthy();
    expect(sheet("Widgets off").getByRole("button", { name: "Undo: Widgets off" })).toBeTruthy();
    // A change that made no difference says so plainly.
    expect(within(rowOf(kept, "Turned off NVIDIA Broadcast at startup")).getByText(/^(No clear difference yet\.|Saved about|The processor)/)).toBeTruthy();
  });

  it("what a change gained counts up as the measurement comes in, and screen readers get only the final figure", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    await show();
    const widgets = rowOf(card(/^Kept, and what it gained/), "Widgets off");
    const meta = await waitFor(() => {
      const m = widgets.querySelector(".lr-what > span [aria-hidden='true']");
      expect(m).toBeTruthy();
      return m!.parentElement!;
    }, { timeout: 10_000 });
    const final = meta.querySelector(".sr-only")!.textContent!;
    expect(final).toMatch(/^Saved about [\d.]+ GB of memory\.$/);
    expect(meta.querySelector("[aria-hidden]")!.textContent).toMatch(/^Saved about ([\d.]+ GB|\d+ MB) of memory\.$/);
    expect(meta.querySelector("[aria-hidden]")!.textContent).not.toBe(final);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(meta.textContent).toBe(final);
    expect(meta.querySelector("[aria-hidden]")).toBeNull();
  });

  it("marks a kept change that made the PC heavier as needing a look, in plain words", async () => {
    // Memory ran higher after Widgets went off, not lower.
    class Heavier extends DemoClient {
      async history(id: string, range: Parameters<DemoClient["history"]>[1]): Promise<HistoryPoint[]> {
        const at = Date.parse(changesOf(this).find((c) => c.title === "Widgets off")!.at);
        return (await super.history(id, range)).map((p) => (p.t >= at && p.mem != null ? { ...p, mem: p.mem + 10 } : p));
      }
    }
    await show(new Heavier());
    const kept = card(/^Kept, and what it gained/);
    await waitFor(() => expect(kept.getByText(/^Uses about [\d.]+ GB of memory more\. Undo puts it back\.$/)).toBeTruthy(), { timeout: 10_000 });
    expect(within(rowOf(kept, "Widgets off")).getByRole("img", { name: "Needs a look:" })).toBeTruthy();
    expect(screen.queryByText(/heavier/)).toBeNull();
  });

  it("lists what's worth trying, with the startup apps count and the background apps still on", async () => {
    await show();
    const trying = card("Worth trying");
    expect(within(rowOf(trying, "Startup apps")).getByText(/^8 of 9 on\. Rig suggests turning \d off$/)).toBeTruthy();
    expect(within(rowOf(trying, "Stop background apps")).getByText(/^Edge startup boost, Edge running after it's closed, Store apps in the background\./)).toBeTruthy();
    // Atlas's Windows drive has plenty of room.
    expect(trying.queryByText("Free up space")).toBeNull();
    const checks = card("Checks and power");
    expect(checks.getAllByRole("button").map((b) => b.querySelector("b")!.textContent)).toEqual(["Slow or loud?", "Is it my PC or my internet?", "As fast as it should be?", "Power plan"]);
    expect(checks.getByText("Balanced")).toBeTruthy();
  });

  it("rows open the existing sheets", { timeout: 20_000 }, async () => {
    fast();
    const low = new DemoClient();
    (low as unknown as { pcs: Record<string, { inv: { volumes: { freeGb: number }[] } }> }).pcs["demo-atlas"].inv.volumes[0].freeGb = 200;
    await show(low);
    const trying = card("Worth trying");
    press(trying, "Startup apps");
    expect(await screen.findByRole("dialog", { name: "Startup apps" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Startup apps" })).toBeNull());

    press(card("Checks and power"), "Slow or loud?");
    expect((await screen.findByRole("dialog")).className).toContain("sl-sheet");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    press(card("Checks and power"), "Is it my PC or my internet?");
    expect((await screen.findByRole("dialog")).className).toContain("net-check");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    press(card("Worth trying"), "Free up space");
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await waitFor(() => expect(location.hash).toMatch(/^#pc/));
    expect(await screen.findByRole("dialog", { name: "Clear leftovers" }, { timeout: 10_000 })).toBeTruthy();
  });

  it("a power plan switch changes nothing until Apply on the review sheet", async () => {
    fast();
    const client = await show();
    const before = changesOf(client).length;
    press(card("Checks and power"), "Power plan");
    const power = sheet("Power plan");
    expect(within(rowOf(power, "Balanced")).getByText("In use")).toBeTruthy();
    fireEvent.click(power.getByRole("button", { name: "Switch to High performance" }));
    // The review sheet opens over the plans, and closing it goes back to them, with nothing changed.
    const review = async () => { await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(2)); return within(screen.getAllByRole("dialog").find((d) => d.getAttribute("aria-labelledby") !== "detail-h")!); };
    expect((await review()).getByText("High performance")).toBeTruthy();
    expect(changesOf(client)).toHaveLength(before);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(sheet("Power plan")).toBeTruthy();
    expect(changesOf(client)).toHaveLength(before);
    fireEvent.click(power.getByRole("button", { name: "Switch to High performance" }));
    fireEvent.click((await review()).getByRole("button", { name: /^Apply/ }));
    await waitFor(() => expect(within(rowOf(sheet("Power plan"), "High performance")).getByText("In use")).toBeTruthy());
    expect(changesOf(client)).toHaveLength(before + 1);
  });

  it("offers Windows' hidden Ultimate Performance plan on a desktop, says what it costs, and adds it only with the card's word typed", async () => {
    fast();
    const client = await show();
    press(card("Checks and power"), "Power plan");
    const power = sheet("Power plan");
    const row = within(rowOf(power, "Ultimate Performance plan"));
    expect(row.getByText(/gains little over High performance/)).toBeTruthy();
    const before = changesOf(client).length;
    fireEvent.click(row.getByRole("button", { name: "Add the Ultimate Performance plan" }));
    const adding = row;
    expect(await adding.findByText(/without switching to it/)).toBeTruthy();
    const typeIt = await adding.findByLabelText(/to turn on Apply/);
    const apply = adding.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(changesOf(client)).toHaveLength(before);
    fireEvent.change(typeIt, { target: { value: adding.getByText(/to turn on Apply/).querySelector("b")!.textContent } });
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose to add this plan on Tune.");
  });

  it("Stop background apps reads each setting and changes nothing until a card is approved", async () => {
    fast();
    const client = new DemoClient();
    const applied = vi.spyOn(client, "applyStep");
    await show(client);
    const before = changesOf(client).length;
    press(card("Worth trying"), "Stop background apps");
    const set = within(screen.getByRole("group", { name: "Stop background apps" }));
    const names = ["Edge startup boost", "Edge running after it's closed", "Store apps in the background"];
    for (const name of names) {
      const apply = await within(set.getByRole("region", { name })).findByRole("button", { name: "Turn off" }) as HTMLButtonElement;
      await waitFor(() => expect(apply.disabled).toBe(false));
    }
    expect(applied).not.toHaveBeenCalled();
    expect(changesOf(client)).toHaveLength(before);
    // Saying Not now to every card closes the set, still with nothing changed.
    for (const name of names) fireEvent.click(within(set.getByRole("region", { name })).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Stop background apps" })).toBeNull());
    expect(applied).not.toHaveBeenCalled();
    expect(changesOf(client)).toHaveLength(before);
    expect(within(rowOf(card("Worth trying"), "Stop background apps")).getByText(/^Edge startup boost, Edge running after it's closed, Store apps in the background\./)).toBeTruthy();
  });

  it("offers the background apps set only where Rig can both make and undo the change", async () => {
    for (const lack of [{ caps: { local: true, applyChanges: false } }, { undoStep: undefined }]) {
      const client = new DemoClient();
      Object.assign(client, lack);
      await show(client);
      const row = within(rowOf(card("Worth trying"), "Stop background apps"));
      expect(row.queryByRole("button")).toBeNull();
      expect(row.getByText(/You can do this from Rig on Atlas\.$/)).toBeTruthy();
      cleanup();
    }
  });

  it("starts the background apps set one card at a time, each read first and applied only once approved", async () => {
    fast();
    const client = await show();
    const before = changesOf(client).length;
    press(card("Worth trying"), "Stop background apps");
    const set = within(screen.getByRole("group", { name: "Stop background apps" }));
    for (const name of ["Edge startup boost", "Edge running after it's closed", "Store apps in the background"]) expect(set.getByRole("region", { name })).toBeTruthy();
    expect(set.queryByRole("region", { name: "Widgets" })).toBeNull();
    const boostRegion = set.getByRole("region", { name: "Edge startup boost" });
    const boost = within(boostRegion);
    // Each card reads the setting as it opens and waits: nothing has changed yet.
    const apply = await boost.findByRole("button", { name: "Turn off" }) as HTMLButtonElement;
    // One line: the name, what it is now (an unset policy leaves it to Edge) and what it becomes, and when.
    expect(boost.getByRole("heading", { name: "Edge startup boost" })).toBeTruthy();
    await waitFor(() => expect(boostRegion.querySelector(".cc-row-change")!.textContent).toBe("Now: Edge's own setting → , after: Off"));
    expect(boost.getByText("Takes effect after a restart")).toBeTruthy();
    expect(boost.queryByRole("table")).toBeNull();
    expect(boost.queryByText("Rig saves the current value first, so you can undo this.")).toBeNull();
    expect(boost.getByRole("button", { name: "Show what runs" }).getAttribute("aria-expanded")).toBe("false");
    expect(changesOf(client)).toHaveLength(before);
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].title).toBe("Edge startup boost off");
    // The set stays open to show what happened, and the kept list takes the new change.
    expect(screen.getByRole("group", { name: "Stop background apps" })).toBeTruthy();
    // Not now puts one card away and leaves the others.
    fireEvent.click(within(set.getByRole("region", { name: "Store apps in the background" })).getByRole("button", { name: "Not now" }));
    expect(set.queryByRole("region", { name: "Store apps in the background" })).toBeNull();
    expect(set.getByRole("region", { name: "Edge running after it's closed" })).toBeTruthy();
    await waitFor(() => expect(card(/^Kept, and what it gained/).getByText("Edge startup boost off")).toBeTruthy());
  });

  it("undoing a kept change takes it off the list and offers it again", async () => {
    fast();
    const client = await show();
    const kept = card(/^Kept, and what it gained/);
    fireEvent.click(await kept.findByRole("button", { name: "Undo: Widgets off" }));
    await waitFor(() => expect(card(/^Kept, and what it gained/).queryByText("Widgets off")).toBeNull());
    expect(changesOf(client).find((c) => c.title === "Widgets off")!.status).toBe("undone");
    expect(within(rowOf(card("Worth trying"), "Stop background apps")).getByText(/Widgets/)).toBeTruthy();
  });

  it("says nothing that only restates how a change goes", async () => {
    await show();
    expect(screen.queryByText("You see every change first, say yes, and can undo it.")).toBeNull();
    expect(screen.queryByText(/Changes nothing\./)).toBeNull();
  });

  it("reads as a laptop's on the demo laptop, with its one power plan", async () => {
    await show(new DemoClient(), "demo-comet");
    expect(card(/^Kept, and what it gained/).getByText(/^Nothing yet\..*your laptop gained\.$/)).toBeTruthy();
    expect(card("Checks and power").getByText("Is it my laptop or my internet?")).toBeTruthy();
    press(card("Checks and power"), "Power plan");
    expect(sheet("Power plan").getByText("It's the only plan on this laptop")).toBeTruthy();
    expect(sheet("Power plan").queryByText("Ultimate Performance plan")).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bPC\b/);
  });
});
