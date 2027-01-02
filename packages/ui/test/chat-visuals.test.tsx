// Ask draws what it's asked about: the League graph in the answer, the same graph when the chat is opened again, and
// its figures in the words Copy takes.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { kvChats, memoryKV, type ChatMessage, type LinesVisual } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { copyFlow, flowOf } = await import("../src/pages/chat/visuals/AnswerFlow");

const store = kvChats(memoryKV());
async function openAsk() {
  location.hash = "";
  const c = new DemoClient();
  c.chatStore = store;
  render(<RigApp client={c} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("textbox", { name: "Message" });
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
}
async function ask(q: string) {
  const box = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: q } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy(), { timeout: 10000 });
  return [...document.querySelectorAll<HTMLElement>(".msg.claude .body")].at(-1)!;
}

beforeAll(() => { DemoClient.pace = 0; });
beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => cleanup());

const Q = "How were my temps while playing League?";

describe("a drawn answer", () => {
  it("shows the League graph with its hottest moment, and again when the chat is reopened", async () => {
    await openAsk();
    const body = await ask(Q);
    const card = within(body).getByRole("figure");
    within(card).getByText("League of Legends");
    const chart = within(card).getByRole("img", { name: /League of Legends/ });
    const hottest = /reached (\d+°C)/.exec(body.textContent!)![1];
    expect(chart.textContent).toContain(hottest);
    within(card).getByRole("button", { name: "See more" });

    await waitFor(async () => expect((await store.list("demo-atlas")).some((c) => c.title === Q)).toBe(true));
    cleanup();
    await openAsk();
    fireEvent.click(screen.getByRole("button", { name: /^(Past chats|See all)$/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Past chats" })).getByText(Q));
    const again = within(await screen.findByRole("figure"));
    expect(again.getByRole("img", { name: /League of Legends/ }).textContent).toContain(hottest);
  }, 20000);

  it("shows the person's own unit", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    await openAsk();
    const body = await ask(Q);
    expect(body.textContent).not.toMatch(/\d°C/);
    expect(within(body).getByRole("figure").textContent).toMatch(/1\d\d°F/);
  }, 20000);

  it("opens a chat with a visual this Rig can't draw, and leaves that one out", async () => {
    const at = new Date().toISOString();
    const messages = [{ id: "1", from: "you", text: "Show it", at }, { id: "2", from: "claude", text: "Here it is.", at, visuals: [{ at: 0, visual: { kind: "hologram", title: "New" } }] }] as unknown as ChatMessage[];
    await store.save({ id: "newer", machineId: "demo-atlas", title: "From a newer Rig", startedAt: at, updatedAt: at, messages });
    await openAsk();
    fireEvent.click(screen.getByRole("button", { name: /^(Past chats|See all)$/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Past chats" })).getByText("From a newer Rig"));
    await screen.findByText("Here it is.");
    expect(screen.queryByRole("figure")).toBeNull();
  }, 20000);
});

describe("where a visual goes", () => {
  const visual: LinesVisual = { kind: "lines", title: "League of Legends", unit: "temp", lines: [{ name: "Graphics card", lead: true, high: 77, usual: 70 }], points: [[0, 70], [1, 77]] };
  it("waits for the end of the paragraph it came in", () => {
    expect(flowOf("First part.\n\nSecond part.", [{ at: 5, visual }])).toEqual([{ text: "First part." }, { shown: { at: 5, visual } }, { text: "\n\nSecond part." }]);
  });
  it("is its figures in words when the answer is copied", () => {
    expect(copyFlow("They were fine.", [{ at: 0, visual }], "c")).toBe("League of Legends\nGraphics card: highest 77°C, 70°C most of the time\n\nThey were fine.");
  });
});
