// A plan from Ask: steps in a row on a track with Rig's colour for each, approved one at a time or the green ones
// together, a restart with its countdown and Cancel, and Rig going on after Windows starts again, with the check's
// before and after. What a person sees at each step.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

DemoClient.pace = 0;

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const go = async (route: string) => { await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); }); };

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => { cleanup(); });

/** Windows starts again only when the test says so, so the restart's countdown can be seen first. */
class HeldRestart extends DemoClient {
  booted = false;
  override async bootedAt() { return this.booted ? Date.now() : Date.now() - 5 * 36e5; }
}

/** Asks about stutter in a fresh chat on Atlas with Game Mode off, and waits for the plan card. */
async function planCard(client: DemoClient = new HeldRestart({ stutter: true })) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await go("chat");
  fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
  const box = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: "My games stutter. Can you fix it?" } });
  fireEvent.keyDown(box, { key: "Enter" });
  const found = await screen.findByRole("region", { name: "Plan: Fix stutter in games" }, { timeout: 8000 });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
  return found;
}

const card = () => screen.getByRole("region", { name: "Plan: Fix stutter in games" });
const steps = () => within(within(card()).getByRole("list", { name: "Steps" })).getAllByRole("listitem").filter((li) => li.classList.contains("plan-step"));
const title = (li: HTMLElement) => li.querySelector(".plan-line b")!.textContent;
const stateOf = (li: HTMLElement) => [...li.classList].find((c) => c.startsWith("is-") && c !== "is-restart");
const chipOf = () => card().querySelector(":scope > .proposal-head .chip")!.textContent;

/** Applies the fix that's next on the track. */
async function applyFix(n: number) {
  await waitFor(() => expect(within(steps()[n]).getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(within(steps()[n]).getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(stateOf(steps()[n])).toBe("is-done"));
}

/** The restart's red card: its word typed, then Apply. */
async function restart() {
  const box = await within(steps()[2]).findByRole("textbox", {}, { timeout: 4000 });
  fireEvent.change(box, { target: { value: "restart" } });
  await waitFor(() => expect(within(steps()[2]).getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(within(steps()[2]).getByRole("button", { name: "Apply" }));
  await within(steps()[2]).findByRole("timer");
}

describe("A plan from Ask", () => {
  it("shows the steps on a track, each with Rig's colour for its risk, and opens only the one that's next", async () => {
    await planCard();
    expect(chipOf()).toBe("Not started");
    expect(steps().map(title)).toEqual(["Turn Game Mode on", "Change the power plan", "Restart the PC", "Check it worked"]);
    expect(steps().map((li) => li.querySelector(".plan-line .chip")!.textContent)).toEqual(["Undoes easily", "Undoes easily", "Asks first", "Only reads"]);
    expect(steps().map(stateOf)).toEqual(["is-now", "is-next", "is-next", "is-next"]);
    expect(within(steps()[0]).getByText("Next")).toBeTruthy();
    // What each fix changes, before and after.
    expect(steps()[0].querySelector(".plan-rows")!.textContent).toBe("Game ModeOff→On");
    expect(steps()[1].querySelector(".plan-rows")!.textContent).toBe("Power planBalanced→High performance");
    // Only the next step has a button; the meter has a segment for each step.
    expect(within(steps()[1]).queryByRole("button")).toBeNull();
    expect(card().querySelectorAll(".plan-meter i").length).toBe(4);
    expect(within(card()).getByRole("img", { name: "0 of 4 steps done" })).toBeTruthy();
    expect(within(card()).getByRole("radio", { name: "One step at a time" }).getAttribute("aria-checked")).toBe("true");
  });

  it("says over the steps what Rig read before suggesting it, and on no step a web page it didn't read", async () => {
    class Read extends HeldRestart {
      override chat(...[id, history, onEvent, signal]: Parameters<DemoClient["chat"]>) {
        return super.chat(id, history, (e) => onEvent(e.type === "plan" ? { ...e, plan: { ...e.plan, tainted: true, outside: ["command"] } } : e), signal);
      }
    }
    await planCard(new Read({ stutter: true }));
    expect(within(card()).getByText("Rig read what a command on this PC printed before suggesting this. Check each step is what you asked for.")).toBeTruthy();
    await applyFix(0);
    await applyFix(1);
    await within(steps()[2]).findByRole("textbox", {}, { timeout: 4000 });
    expect(within(card()).queryByText(/web page/)).toBeNull();
  });

  it("goes one step at a time, restarts with a countdown and Cancel, and after Windows starts again shows before and after", async () => {
    const client = new HeldRestart({ stutter: true });
    await planCard(client);
    await applyFix(0);
    expect(chipOf()).toBe("1 of 4 done");
    // Rig read the check before the first change.
    const check = within(steps()[3]).getByRole("table", { name: "Before and after" });
    expect(within(check).getAllByRole("row").slice(1).map((r) => r.textContent)).toEqual(["Game Mode0Not yet", "Power planBalancedNot yet"]);
    await applyFix(1);

    // The restart opens its own red card, read and ready, with what it does and the typed word.
    const r = steps()[2];
    expect(stateOf(r)).toBe("is-now");
    await within(r).findByText("This restarts your PC in one minute.");
    expect(steps().map((li) => li.getAttribute("aria-current"))).toEqual([null, null, "step", null]);
    expect(within(within(r).getByRole("list", { name: "Before you restart" })).getAllByRole("listitem").map((li) => [li.className, li.textContent])).toEqual([
      ["is-bad", "Open apps close when the PC restarts. Save your work first."],
      ["is-ok", "Nothing else changes. The steps before it take effect."],
      ["is-ok", "Once Windows starts again, Rig opens the plan where it stopped and checks it worked."],
    ]);
    await restart();
    expect(within(steps()[2]).getByRole("timer").textContent).toMatch(/^Restarting in (1:00|0:59|0:58)\. Save your work now\. Rig goes on with the plan once Windows starts again\.$/);
    expect(within(steps()[2]).getByRole("button", { name: "Cancel restart" })).toBeTruthy();
    // The countdown says it all: no values read back under it.
    expect(within(steps()[2]).queryByText(/It worked/)).toBeNull();
    expect(within(steps()[2]).queryByRole("list", { name: "What changed" })).toBeNull();
    expect(chipOf()).toBe("Restarting");

    // Windows starts again: the plan goes on by itself and runs the check.
    client.booted = true;
    await within(card()).findByText(/^Back after the restart: Windows started again on/, {}, { timeout: 6000 });
    await waitFor(() => expect(chipOf()).toBe("Done"));
    expect(steps().map(stateOf)).toEqual(["is-done", "is-done", "is-done", "is-done"]);
    const rows = within(within(steps()[3]).getByRole("table", { name: "Before and after" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => [...row.querySelectorAll("th, td")].map((c) => c.textContent))).toEqual([
      ["Game Mode", "0", "1", "Changed"],
      ["Power plan", "Balanced", "High performance", "Changed"],
    ]);
    expect(within(card()).getByRole("img", { name: "4 of 4 steps done" })).toBeTruthy();
  });

  it("undoes the steps that ran, newest first, and says the restart has nothing to put back", async () => {
    const client = new HeldRestart({ stutter: true });
    await planCard(client);
    await applyFix(0);
    await applyFix(1);
    await restart();
    client.booted = true;
    await waitFor(() => expect(chipOf()).toBe("Done"), { timeout: 6000 });
    expect(within(card()).getByText("Undo puts back the 2 steps that ran, newest first. The restart has nothing to put back.")).toBeTruthy();
    fireEvent.click(within(card()).getByRole("button", { name: "Undo the plan" }));
    await waitFor(() => expect(chipOf()).toBe("Undone"));
    expect(steps().slice(0, 2).map(stateOf)).toEqual(["is-undone", "is-undone"]);
    expect(await screen.findByText("Undone: every step of the plan that could be put back.")).toBeTruthy();
    // The PC is as it was: Game Mode off and Balanced again.
    const changes = await client.changes("demo-atlas");
    expect(changes.filter((c) => /Game Mode|power plan/.test(c.title)).map((c) => [c.title, c.status])).toEqual([["Changed the power plan", "undone"], ["Turned Game Mode on", "undone"]]);
  });

  it("keeps the plan at the restart after Cancel, and offers to set it again", async () => {
    await planCard();
    await applyFix(0);
    await applyFix(1);
    await restart();
    fireEvent.click(within(steps()[2]).getByRole("button", { name: "Cancel restart" }));
    await within(steps()[2]).findByText("Restart cancelled. Nothing else changed.");
    await waitFor(() => expect(chipOf()).toBe("2 of 4 done"));
    fireEvent.click(within(steps()[2]).getByRole("button", { name: "Restart again…" }));
    // A fresh read: the red card again, with its word to type.
    await within(steps()[2]).findByText("This restarts your PC in one minute.", {}, { timeout: 4000 });
    expect(await within(steps()[2]).findByRole("textbox")).toBeTruthy();
  });

  it("approves the green steps together after reading them, and still stops at the restart's red card", async () => {
    await planCard();
    fireEvent.click(within(card()).getByRole("radio", { name: "Green and amber together" }));
    const group = await within(card()).findByRole("group", { name: "Approve together" });
    // Nothing is approved before Rig has read each one.
    expect(within(group).queryByRole("button", { name: /^Approve/ })).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Read 2 steps" }));
    const approve = await within(group).findByRole("button", { name: "Approve 2 steps" });
    expect(within(group).getByText("Rig read steps 1 and 2 as they are now. Approve them together, and Rig runs them in order. A red step or the restart still asks on its own.")).toBeTruthy();
    fireEvent.click(approve);
    await waitFor(() => expect(steps().slice(0, 2).map(stateOf)).toEqual(["is-done", "is-done"]));
    // The restart is red: it asks on its own, with its word.
    expect(stateOf(steps()[2])).toBe("is-now");
    expect(await within(steps()[2]).findByRole("textbox")).toBeTruthy();
    expect(within(card()).queryByRole("group", { name: "Approve together" })).toBeNull();
  });

  it("opens the chat at the plan when Rig starts again after the restart, and runs the check", async () => {
    const client = new HeldRestart({ stutter: true });
    await planCard(client);
    await applyFix(0);
    await applyFix(1);
    await restart();
    // The chat is kept on the device with the plan's place in it, before Windows closes Rig.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    cleanup();

    // Windows starts again and Rig opens on Home.
    client.booted = true;
    location.hash = "";
    // Windows started Rig behind its icon by the clock: the plan needs the person, so its window shows.
    const show = vi.fn();
    const keep = { get: () => "watch" as const, able: () => true, subscribe: () => () => {}, set: async () => {}, tuck: async () => {}, hold: () => {}, show, quit: async () => {} };
    render(<RigApp client={client} host={{ closing: { onRequest: () => () => {}, close: async () => {}, keep } }} />);
    await screen.findByRole("region", { name: "Plan: Fix stutter in games" }, { timeout: 8000 });
    expect(location.hash).toBe("#chat");
    expect(show).toHaveBeenCalled();
    await waitFor(() => expect(chipOf()).toBe("Done"), { timeout: 6000 });
    expect(within(card()).getByText(/^Back after the restart/)).toBeTruthy();
    expect(within(within(steps()[3]).getByRole("table", { name: "Before and after" })).getAllByText("Changed")).toHaveLength(2);
  });

  it("leaves a plan that was turned down alone", async () => {
    await planCard();
    fireEvent.click(within(card()).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(chipOf()).toBe("Not now"));
    expect(within(card()).queryByRole("button", { name: "Apply" })).toBeNull();
    expect(await screen.findByText("Okay, nothing was changed.")).toBeTruthy();
  });
});
