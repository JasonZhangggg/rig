// Cards in a past chat: a result lands in its own chat even when another is open, and an old restart reads as set, not happening now.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@rig/core";
import { kvChats, memoryKV } from "@rig/core";
import { DemoClient, demoCards, demoNativeCards, demoProposal, type AnyDemoCard } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { AppProvider, useActions, useData } = await import("../src/state");
const card = (key: string): AnyDemoCard => [...demoCards, ...demoNativeCards].find((c) => c.key === key)!;

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Cards in past chats", () => {
  class OneCard extends DemoClient {
    override conversation(id: string): ChatMessage[] { return id === "demo-atlas" ? [{ id: "m", from: "you", text: "Lower latency?" }, { id: "m2", from: "rig", text: "One step.", proposal: demoProposal(card("gpu"), "g") }] : []; }
  }
  let actions!: ReturnType<typeof useActions>;
  let data!: ReturnType<typeof useData<"chat" | "chatId" | "chats">>;
  function Probe() { actions = useActions(); data = useData("chat", "chatId", "chats"); return null; }

  it("a step applied while another chat is open is kept as applied in its own chat", async () => {
    const client = new OneCard();
    const realApply = client.applyStep.bind(client);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    // Like Windows' permission prompt staying up a while.
    vi.spyOn(client, "applyStep").mockImplementation(async (...a) => { await gate; return realApply(...a); });
    render(<AppProvider client={client} fallback={(t) => <p>{t}</p>}><Probe /></AppProvider>);
    await waitFor(() => expect(data?.chats.map((c) => c.id)).toContain("m"));
    await waitFor(() => expect(data.chats.length).toBeGreaterThanOrEqual(3));
    let applying!: Promise<void>;
    act(() => { applying = actions.commandStep("g", 0, "apply"); });
    await act(() => actions.openChat("demo-past-hot"));
    expect(data.chatId).toBe("demo-past-hot");
    release();
    await act(() => applying);
    expect((await client.changes("demo-atlas"))[0]?.status).toBe("applied");
    await act(() => actions.openChat("m"));
    const p = data.chat.find((m) => m.proposal)!.proposal!;
    expect(p.outcomes?.[0]?.apply.outcome).toBe("applied");
  });

  it("a firmware restart set days ago reads as set, not as happening now", async () => {
    const store = kvChats(memoryKV());
    const client = new DemoClient();
    client.chatStore = store;
    const first = render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: card("restartToFirmware").ask } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Restart into firmware setup" }, { timeout: 4000 }));
    fireEvent.click(await screen.findByRole("button", { name: "Restart in 1 minute" }, { timeout: 4000 }));
    await screen.findByRole("timer", {}, { timeout: 4000 });
    const title = (await store.list("demo-atlas"))[0].title;
    await waitFor(async () => {
      const id = (await store.list("demo-atlas"))[0].id;
      const saved = await store.get("demo-atlas", id);
      expect(saved!.messages.some((m) => m.restart?.outcome?.apply.outcome === "applied")).toBe(true);
    });
    first.unmount();

    // Two days later, after the PC restarted into firmware setup and back.
    const later = Date.now() + 2 * 864e5;
    vi.spyOn(Date, "now").mockReturnValue(later);
    const c2 = new DemoClient();
    c2.chatStore = store;
    location.hash = "";
    render(<RigApp client={c2} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("button", { name: "Past chats" }));
    const btn = [...document.querySelectorAll<HTMLButtonElement>(".past-open")].find((b) => b.querySelector("b")!.textContent === title)!;
    fireEvent.click(btn);
    expect(await screen.findByText(/^Rig set Atlas to restart into firmware setup on /)).toBeTruthy();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel restart" })).toBeNull();
  });
});
