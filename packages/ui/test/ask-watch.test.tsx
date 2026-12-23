// Watch for it and tell me; check the fix worked: the cards in the chat, Check back under a change, and Undo the fix.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { Change, ChatMessage, Watch } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const DAY = 864e5;

async function openAsk(client: DemoClient = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("textbox", { name: "Message" });
  return client;
}
async function ask(q: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

/** Atlas with one change applied from a chat card, and that chat open. */
class Fixed extends DemoClient {
  change: Change;
  constructor(private seed?: (c: Change) => Watch, private asked = "My screen keeps going black in games.") {
    super();
    this.change = { id: "c-roll", machineId: "demo-atlas", at: new Date(Date.now() - 8 * DAY).toISOString(), title: "Roll back the graphics driver", by: "rig", status: "applied", why: "", diff: [], result: "", applied: [], from: { proposalId: "p-roll", messageId: "a1" } } as unknown as Change;
  }
  override async changes(id: string) { return id === "demo-atlas" ? [this.change, ...(await super.changes(id))] : super.changes(id); }
  override async undo(id: string, c: string) { if (c !== this.change.id) return super.undo(id, c); this.change = { ...this.change, status: "undone" }; return this.change; }
  override conversation(id: string): ChatMessage[] {
    if (id !== "demo-atlas") return [];
    return [
      { id: "q1", from: "you", text: this.asked },
      { id: "a1", from: "rig", text: "Rolling back the graphics driver usually stops it.", proposal: { id: "p-roll", title: "Roll back the graphics driver", why: "x", steps: [], tier: 2, rows: [], status: "applied" } },
    ];
  }
  override async watches(id: string) {
    const list = await super.watches(id);
    if (this.seed && !list.some((w) => w.id === "w-roll")) await this.addWatch(id, this.seed(this.change));
    return super.watches(id);
  }
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("watch for it and tell me", () => {
  it("watches for the screen going black: a card with the days left and a bar, nothing seen yet, and Stop watching", async () => {
    await openAsk();
    await ask("Tell me if my screen goes black again");
    const card = within(await screen.findByRole("region", { name: "Watching for graphics driver resets" }, { timeout: 4000 }));
    expect(card.getByText("7 days left")).toBeTruthy();
    expect(card.getByRole("progressbar", { name: "Time watched" })).toBeTruthy();
    expect(card.getByText("Not seen yet.")).toBeTruthy();
    expect(card.getByText(/a notification brings you back here/)).toBeTruthy();
    fireEvent.click(card.getByRole("button", { name: "Stop watching" }));
    expect(await card.findByText("Stopped")).toBeTruthy();
    expect(card.queryByRole("button", { name: "Stop watching" })).toBeNull();
  }, 20_000);

  it("shows a check back's result in a past chat: before → after and what it means", async () => {
    await openAsk();
    fireEvent.click(await screen.findByRole("button", { name: "Past chats" }));
    const list = within(screen.getByRole("dialog", { name: "Past chats" }));
    fireEvent.click(list.getAllByRole("button").find((b) => b.classList.contains("past-open") && /restart by itself/i.test(b.textContent ?? ""))!);
    const card = within(await screen.findByRole("region", { name: "Rig checked back" }, { timeout: 4000 }));
    expect(card.getByText("Since Rig started watching: 0 sudden shutdowns in 8 days (1 in the 8 days before).")).toBeTruthy();
    expect(card.getByText("It's happened less than before.")).toBeTruthy();
    expect(card.getByText("Done")).toBeTruthy();
  }, 20_000);
});

describe("check the fix worked", () => {
  it("offers Check back in 7 days under a change applied from the chat, and counts down once set", async () => {
    await openAsk(new Fixed());
    fireEvent.click(await screen.findByRole("button", { name: "Check back in 7 days" }, { timeout: 4000 }));
    const card = within(await screen.findByRole("region", { name: /^Check back / }, { timeout: 4000 }));
    expect(card.getByText("Roll back the graphics driver")).toBeTruthy();
    expect(card.getByText("7 days left")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Check back in 7 days" })).toBeNull());
  }, 20_000);

  it("knows a PC that turns off by the words people use for it, and not a battery that's empty", async () => {
    for (const said of ["It just dies when I open a game", "My PC powers down by itself", "The power cuts out and it goes dead", "It loses power in the middle of a match", "It locks up every evening"]) {
      await openAsk(new Fixed(undefined, said));
      expect(await screen.findByRole("button", { name: "Check back in 7 days" }, { timeout: 4000 }), said).toBeTruthy();
      cleanup();
      location.hash = "";
    }
    await openAsk(new Fixed(undefined, "My battery dies in two hours"));
    await screen.findByText("Rolling back the graphics driver usually stops it.");
    expect(screen.queryByRole("button", { name: "Check back in 7 days" })).toBeNull();
  }, 30_000);

  it("offers Undo the fix when crashes didn't go down since the change", async () => {
    const client = new Fixed((c) => ({
      id: "w-roll", machineId: "demo-atlas", chatId: "q1", what: "driverReset", label: "graphics driver resets", mode: "check", createdAt: Date.parse(c.at), endsAt: Date.now() - 1000,
      since: Date.parse(c.at), change: { id: c.id, title: c.title }, hits: [], state: "done",
      result: { at: Date.now() - 1000, after: 2, before: 1, days: 8, verdict: "worse", times: [Date.now() - DAY, Date.now() - 2 * DAY] },
    }));
    await openAsk(client);
    const card = within(await screen.findByRole("region", { name: "Rig checked back" }, { timeout: 4000 }));
    expect(card.getByText('Since "Roll back the graphics driver": 2 graphics driver resets in 8 days (1 in the 8 days before).')).toBeTruthy();
    expect(card.getByText("It happens more since, so the fix didn't help.")).toBeTruthy();
    expect(card.getByRole("list", { name: "When it happened" }).children).toHaveLength(2);
    fireEvent.click(card.getByRole("button", { name: "Undo the fix" }));
    await waitFor(() => expect(client.change.status).toBe("undone"));
  }, 20_000);
});
