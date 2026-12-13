// The Ask screen: starting a conversation, sending with Enter, and starting over.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openChat() {
  render(<RigApp client={new DemoClient()} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return screen.findByRole("textbox", { name: "Message" });
}

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => cleanup());

describe("Ask", () => {
  it("offers questions to start with before anything is asked", async () => {
    await openChat();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.getByRole("heading", { name: /What's going on with Atlas\?/ })).toBeTruthy();
    const starters = within(screen.getByRole("list", { name: "Questions to start with" })).getAllByRole("button");
    expect(starters).toHaveLength(4);
    expect(starters[0].textContent).toMatch(/startup apps/);
    expect(screen.getByText(/Nothing changes without your yes/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New chat" })).toBeNull();
  });

  it("keeps the bar to past chats and a new chat, with the readings left to Home", async () => {
    await openChat();
    const bar = document.querySelector<HTMLElement>(".chat-bar")!;
    expect(within(bar).getAllByRole("button").map((b) => b.textContent!.trim())).toEqual(["Past chats", "New chat"]);
    expect(screen.queryByRole("list", { name: "What Rig can see now" })).toBeNull();
    expect(bar.textContent).not.toMatch(/Processor|°/);
  });

  it("puts the cursor in the message box when its padding is tapped", async () => {
    const box = await openChat();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).not.toBe(box);
    fireEvent.click(box.closest("form")!);
    expect(document.activeElement).toBe(box);
  });

  it("sends with Enter, keeps Shift and Enter for a new line, and shows Rig's answer", async () => {
    const box = await openChat() as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Why is startup slow?" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(box.value).toBe("Why is startup slow?");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("");
    expect(screen.getByText("Why is startup slow?", { selector: ".bubble" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop answering" })).toBeTruthy();
    await screen.findByRole("button", { name: "Review" }, { timeout: 4000 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
    expect(within(screen.getByLabelText("Ask next")).queryByRole("button", { name: /Why is startup slow/ })).toBeNull();
  });

  it("asks a follow-up when it's pressed", async () => {
    await openChat();
    const next = within(await screen.findByLabelText("Ask next")).getAllByRole("button")[0];
    const question = next.textContent!;
    fireEvent.click(next);
    expect(screen.getByText(question, { selector: ".bubble" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop answering" })).toBeTruthy();
  });

  it("starts a new chat", async () => {
    const box = await openChat();
    fireEvent.change(box, { target: { value: "Hello" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy(), { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.queryByText("Hello", { selector: ".bubble" })).toBeNull();
    expect(screen.getByRole("heading", { name: /What's going on with Atlas\?/ })).toBeTruthy();
  });
});

describe("A failed answer", () => {
  it("can be asked again with Retry, which replaces the failed try", async () => {
    const client = new DemoClient();
    const asked: { from: string; text: string }[][] = [];
    client.chat = async (_pc, history, on) => {
      asked.push(history.map((m) => ({ from: m.from, text: m.text })));
      if (asked.length === 1) on({ type: "error", message: "Something went wrong on Rig's side while answering. Try again." });
      else on({ type: "text", text: "Yes, it's safe to restart now." });
      on({ type: "done" });
    };
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    const q = "A Windows update has waited 13 days for a restart. Is it safe to restart now?";
    fireEvent.change(box, { target: { value: q } });
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText(/Something went wrong on Rig's side/);
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByText("Yes, it's safe to restart now.");
    expect(screen.queryByText(/Something went wrong on Rig's side/)).toBeNull();
    expect(screen.getAllByText(q, { selector: ".bubble" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(asked[1]).toEqual(asked[0]);
    expect(asked[1].filter((m) => m.text === q)).toHaveLength(1);
  });

  it("offers Retry only on the newest answer", async () => {
    const client = new DemoClient();
    let n = 0;
    client.chat = async (_pc, _history, on) => {
      if (n++ === 0) on({ type: "error", message: "Rig is busy right now. Try again in a minute." });
      else on({ type: "text", text: "Here's what I found." });
      on({ type: "done" });
    };
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "First" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByRole("button", { name: "Retry" });
    fireEvent.change(box, { target: { value: "Second" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText("Here's what I found.");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

describe("What Rig is doing", () => {
  async function askWith(chat: DemoClient["chat"]) {
    const client = new DemoClient();
    client.chat = chat;
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Is my graphics driver ok?" } });
    fireEvent.keyDown(box, { key: "Enter" });
  }
  const texts = (el: HTMLElement) => within(el).getAllByRole("listitem").map((li) => li.textContent);

  it("shows each step as it happens, then folds what Rig did away above the answer", async () => {
    let go!: () => void;
    const gate = new Promise<void>((r) => { go = r; });
    await askWith(async (_pc, _h, on) => {
      on({ type: "activity", text: "Looking over the readings from Atlas", brief: true });
      on({ type: "activity", text: "Reading Intel's support page" });
      on({ type: "activity", text: "Looking at your drivers" });
      await gate;
      on({ type: "text", text: "Your driver is the newest one." });
      on({ type: "done" });
    });
    const working = await screen.findByRole("list", { name: "What Rig is doing" });
    expect(texts(working)).toEqual(["Looking over the readings from Atlas", "Reading Intel's support page", "Looking at your drivers"]);
    // The newest step is the one going on now.
    expect(within(working).getByRole("listitem", { current: "step" }).textContent).toBe("Looking at your drivers");
    expect(document.querySelector(".thinking")).toBeNull();

    await act(async () => go());
    await screen.findByText("Your driver is the newest one.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
    expect(screen.queryByRole("list", { name: "What Rig is doing" })).toBeNull();
    const record = screen.getByText(/^Worked for under a second, 2 steps$/).closest("details")!;
    expect(record.open).toBe(false);
    fireEvent.click(within(record).getByText(/2 steps$/));
    expect(record.open).toBe(true);
    expect(texts(record)).toEqual(["Reading Intel's support page", "Looking at your drivers"]);
    expect(within(record).queryByRole("listitem", { current: "step" })).toBeNull();
  });

  it("shows a step that comes after Rig has started writing as the one going on", async () => {
    let go!: () => void;
    const gate = new Promise<void>((r) => { go = r; });
    await askWith(async (_pc, _h, on) => {
      on({ type: "text", text: "Let me check your drivers." });
      on({ type: "activity", text: "Looking at your drivers" });
      await gate;
      on({ type: "text", text: " They're up to date." });
      on({ type: "done" });
    });
    await screen.findByText("Looking at your drivers", { selector: "summary span" });
    await act(async () => go());
    await screen.findByText(/^Worked for .*, 1 step$/);
  });

  it("keeps nothing extra on an answer that only looked over the readings", async () => {
    await askWith(async (_pc, _h, on) => {
      on({ type: "activity", text: "Looking over the readings from Atlas", brief: true });
      on({ type: "text", text: "It's running cool." });
      on({ type: "done" });
    });
    await screen.findByText("It's running cool.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
    expect(screen.queryByText(/What Rig did/)).toBeNull();
    expect(screen.queryByText("Looking over the readings from Atlas")).toBeNull();
  });
});
