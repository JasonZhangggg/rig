// Ask's past chats: each chat is kept on this device, listed newest first, and can be opened to go on, or deleted.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { CHATS_KEEP, kvChats, memoryKV, type ChatMessage, type ChatStore } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** A demo PC that answers every question with "Answer to: <question>", and remembers what it was sent. */
function client(store: ChatStore = kvChats(memoryKV())) {
  const c = new DemoClient();
  c.chatStore = store;
  const sent: ChatMessage[][] = [];
  c.chat = async (_pc, history, on) => {
    sent.push(history);
    on({ type: "text", text: `Answer to: ${history[history.length - 1].text}` });
    on({ type: "done" });
  };
  return { c, sent };
}

/** Opens Ask. With `fresh`, moves on from the demo's example conversation to a new chat. */
async function openAsk(c: DemoClient, fresh = true) {
  location.hash = "";
  const view = render(<RigApp client={c} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("textbox", { name: "Message" });
  if (fresh) fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  return view;
}

async function send(text: string) {
  const box = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByText(`Answer to: ${text}`);
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
}

function openList() {
  fireEvent.click(screen.getByRole("button", { name: /^(Past chats|See all)$/ }));
  return within(screen.getByRole("dialog", { name: "Past chats" }));
}

/** A chat's row in the list, by its title. */
const row = (list: ReturnType<typeof openList>, title: RegExp) => list.getAllByRole("button").find((b) => b.classList.contains("past-open") && title.test(b.querySelector("b")!.textContent!))!;
const titles = (list: ReturnType<typeof openList>) => list.getAllByRole("button").filter((b) => b.classList.contains("past-open")).map((b) => b.querySelector("b")!.textContent);

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => cleanup());

describe("Past chats", () => {
  it("lists the PC's chats newest first, with when each was used and where they're kept", async () => {
    await openAsk(new DemoClient(), false);
    const list = openList();
    expect(list.getByText("Kept on this PC")).toBeTruthy();
    // The demo's example conversation is on screen; its older chats follow it.
    expect(titles(list)).toEqual([expect.stringMatching(/^My screen went black .*…$/), "Is 85° too hot for my graphics card while gaming?", "Why did my PC restart by itself?", "Windows says a hardware error was corrected. Should I worry?"]);
    expect(list.getAllByRole("button").find((b) => b.getAttribute("aria-current") === "true")!.textContent).toMatch(/Open now/);
    expect(row(list, /85° too hot/).textContent).toMatch(/Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday/);
  });

  it("opens a past chat, and going on sends the whole chat to Rig", async () => {
    const { c, sent } = client();
    await openAsk(c);
    await send("Why is it loud?");
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await send("Is my drive healthy?");

    const list = openList();
    expect(titles(list).slice(0, 2)).toEqual(["Is my drive healthy?", "Why is it loud?"]);
    fireEvent.click(row(list, /Why is it loud\?/));
    expect(screen.queryByRole("dialog", { name: "Past chats" })).toBeNull();
    await screen.findByText("Answer to: Why is it loud?");
    expect(screen.queryByText("Is my drive healthy?", { selector: ".bubble" })).toBeNull();

    await send("And at night?");
    expect(sent[sent.length - 1].map((m) => m.text)).toEqual(["Why is it loud?", "Answer to: Why is it loud?", "And at night?"]);
    // It's the same chat, now the newest, not a new one.
    await waitFor(() => expect(titles(openList()).slice(0, 2)).toEqual(["Why is it loud?", "Is my drive healthy?"]));
  });

  it("keeps chats after Rig is closed and opened again", async () => {
    const store = kvChats(memoryKV());
    const first = await openAsk(client(store).c);
    await send("Why does my fan spin up at idle?");
    await waitFor(async () => expect((await store.list("demo-atlas")).map((c) => c.title)).toContain("Why does my fan spin up at idle?"));
    first.unmount();

    await openAsk(client(store).c);
    fireEvent.click(row(openList(), /fan spin up at idle/));
    await screen.findByText("Answer to: Why does my fan spin up at idle?");
  });

  it("asks before deleting, and deleting the open chat starts a new one", async () => {
    const { c } = client();
    await openAsk(c);
    await send("Can I add more memory?");
    const list = openList();
    fireEvent.click(list.getByRole("button", { name: "Delete “Can I add more memory?”" }));
    fireEvent.click(list.getByRole("button", { name: "Keep" }));
    expect(titles(list)).toContain("Can I add more memory?");

    fireEvent.click(list.getByRole("button", { name: "Delete “Can I add more memory?”" }));
    expect(list.getByText("Delete this chat?")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(titles(list)).not.toContain("Can I add more memory?"));
    expect(screen.getByRole("heading", { name: /What's going on with Atlas\?/ })).toBeTruthy();
    await waitFor(async () => expect((await c.chatStore!.list("demo-atlas")).map((x) => x.title)).not.toContain("Can I add more memory?"));
    // The list stays open for the next one.
    expect(screen.getByRole("dialog", { name: "Past chats" })).toBeTruthy();
  });

  it("closes with Escape", async () => {
    await openAsk(new DemoClient(), false);
    screen.getByRole("button", { name: "Past chats" }).focus();
    openList();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Past chats" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Past chats" }));
  });

  it("keeps chats in the browser when the app has no store of its own, as on the website", async () => {
    const make = () => { const x = client(); x.c.chatStore = undefined; return x.c; };
    const first = await openAsk(make());
    await send("What's using my memory?");
    await waitFor(() => expect(Object.keys(localStorage).some((k) => k.startsWith("rig.chats."))).toBe(true));
    first.unmount();
    await openAsk(make());
    expect(titles(openList())).toContain("What's using my memory?");
  });
});

describe("Past chats when something goes wrong", () => {
  afterEach(() => vi.restoreAllMocks());
  const msgs = (id: string): ChatMessage[] => [{ id: `${id}-q`, from: "you", text: `Q ${id}` }, { id: `${id}-a`, from: "rig", text: `A ${id}` }];

  it("lists no more than the device keeps, dropping the oldest", async () => {
    const store = kvChats(memoryKV());
    for (let i = 0; i < CHATS_KEEP; i++) {
      const t = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
      await store.save({ id: `c${i}`, machineId: "demo-atlas", title: `Q c${i}`, startedAt: t, updatedAt: t, messages: msgs(`c${i}`) });
    }
    await openAsk(client(store).c);
    await send("One more");
    await waitFor(async () => expect((await store.list("demo-atlas"))[0].title).toBe("One more"));
    const list = openList();
    await waitFor(() => expect(titles(list)).toHaveLength(CHATS_KEEP));
    expect(titles(list)).not.toContain("Q c0");
  });

  it("keeps a chat in the list when deleting it fails, so it can be tried again", async () => {
    const inner = kvChats(memoryKV());
    const { c } = client({ ...inner, remove: async () => { throw new Error("disk busy"); } });
    await openAsk(c);
    await send("Private question");
    const list = openList();
    fireEvent.click(list.getByRole("button", { name: "Delete “Private question”" }));
    fireEvent.click(list.getByRole("button", { name: "Delete" }));
    await screen.findByText(/Couldn't delete that chat/);
    expect(titles(list)).toContain("Private question");
    expect(screen.getByText("Answer to: Private question")).toBeTruthy();
  });

  it("says so, and lists nothing, when the browser has no room to keep a chat", async () => {
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith("rig.chat.")) throw new DOMException("full", "QuotaExceededError");
      return real.call(this, k, v);
    });
    const make = () => { const x = client(); x.c.chatStore = undefined; x.c.conversation = () => []; return x.c; };
    const first = await openAsk(make(), false);
    await send("Big question");
    await screen.findByText(/couldn't keep this chat on this device/);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Past chats" })).toBeNull());
    first.unmount();
    await openAsk(make(), false);
    expect(screen.queryByRole("button", { name: "Past chats" })).toBeNull();
  });

  it("keeps keyboard focus in the list after Keep and Delete", async () => {
    await openAsk(new DemoClient(), false);
    const list = openList();
    fireEvent.click(list.getByRole("button", { name: /^Delete “Is 85°/ }));
    expect(document.activeElement).toBe(list.getByRole("button", { name: "Keep" }));
    fireEvent.click(list.getByRole("button", { name: "Keep" }));
    await waitFor(() => expect(document.activeElement).toBe(list.getByRole("button", { name: /^Delete “Is 85°/ })));
    fireEvent.click(list.getByRole("button", { name: /^Delete “Is 85°/ }));
    fireEvent.click(list.getByRole("button", { name: "Delete" }));
    // The next row down takes focus.
    await waitFor(() => expect(document.activeElement).toBe(row(list, /restart by itself/)));
  });
});
