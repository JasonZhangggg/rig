// Ctrl K finds past chats by their words, Windows events, and changes by what they changed, and asks Rig about a hit with it as context.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { kvChats, memoryKV, type ChatEvent, type ChatMessage, type SavedChat } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** The demo, answering every question with "Answer to: <question>" and keeping what it was sent. */
class Demo extends DemoClient {
  sent: ChatMessage[][] = [];
  override async chat(_id: string, history: ChatMessage[], on: (e: ChatEvent) => void) {
    this.sent.push(history);
    on({ type: "text", text: `Answer to: ${history[history.length - 1].text}` });
    on({ type: "done" });
  }
}

async function openSearch(c: DemoClient = new Demo()) {
  render(<RigApp client={c} />);
  await screen.findByText(/Things to look at/i);
  fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
  return within(screen.getByRole("dialog", { name: "Search" }));
}
type Search = Awaited<ReturnType<typeof openSearch>>;
const type = (p: Search, text: string) => fireEvent.change(p.getByRole("textbox", { name: "Search" }), { target: { value: text } });
const group = (p: Search, label: string) => p.getAllByText(label, { selector: ".pal-label" })[0].parentElement!;
/** Ask is showing: the Ask page, or Ask open beside the page where it opens beside any page. */
const askShown = () => location.hash === "#chat" || !!screen.queryByRole("complementary", { name: "Ask" });

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Ctrl K finds everything", () => {
  it("finds a past chat by its words", async () => {
    const p = await openSearch();
    // "WHEA" is only in Rig's answer, not in the chat's title.
    type(p, "whea");
    const hit = await p.findByRole("button", { name: /^Windows says a hardware error was corrected\. Should I worry\?/ });
    expect(hit.textContent).toMatch(/from WHEA-Logger, the part of Windows/);
    expect(group(p, "Chats").contains(hit)).toBe(true);
    fireEvent.click(hit);
    await waitFor(() => expect(location.hash).toBe("#chat"));
    expect(await screen.findByText(/The processor caught a small error and fixed it itself/)).toBeTruthy();
  });

  it("finds one chat among 50 saved ones, as fast as you type", async () => {
    const store = kvChats(memoryKV());
    const at = (i: number) => new Date(Date.now() - (i + 1) * 36e5).toISOString();
    const chat = (i: number): SavedChat => ({
      id: `c${i}`, machineId: "demo-atlas", title: `Question ${i}`, startedAt: at(i), updatedAt: at(i),
      messages: [{ id: `c${i}-q`, from: "you", text: `Question ${i}` }, { id: `c${i}-a`, from: "rig", text: i === 37 ? "Your cooler needs fresh thermal paste." : "All good. ".repeat(400) }],
    });
    for (let i = 0; i < 50; i++) await store.save(chat(i));
    const c = new Demo();
    c.chatStore = store;
    const p = await openSearch(c);
    type(p, "paste thermal");
    const hit = await p.findByRole("button", { name: /^Question 37/ });
    expect(hit.textContent).toMatch(/fresh thermal paste/);
    expect(group(p, "Chats").querySelectorAll(".pal-item")).toHaveLength(1);
    const started = performance.now();
    for (const q of ["t", "th", "the", "ther", "therm"]) type(p, q);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("finds an event", async () => {
    const p = await openSearch();
    type(p, "whea");
    const hit = await p.findByRole("button", { name: /^A hardware error was corrected/ });
    expect(hit.textContent).toMatch(/Microsoft-Windows-WHEA-Logger, event 19/);
    expect(group(p, "Events").contains(hit)).toBe(true);
    fireEvent.click(hit);
    await waitFor(() => expect(location.hash).toBe("#events"));
  });

  it("finds a change by what it changed", async () => {
    const p = await openSearch();
    // The row's own words, not its title: NVIDIA Broadcast went from "Starts with Windows" to "Off".
    type(p, "starts with windows");
    const hit = await p.findByRole("button", { name: /^Turned off NVIDIA Broadcast at startup/ });
    expect(group(p, "Changes").contains(hit)).toBe(true);
    // And by why it was made.
    type(p, "never use");
    expect(await p.findByRole("button", { name: /^Turned off NVIDIA Broadcast at startup/ })).toBeTruthy();
    fireEvent.click(p.getByRole("button", { name: /^Turned off NVIDIA Broadcast at startup/ }));
    await waitFor(() => expect(location.hash).toBe("#changes"));
  });

  it("asking about a hit carries it", async () => {
    const c = new Demo();
    const p = await openSearch(c);
    type(p, "whea");
    const event = await p.findByRole("button", { name: /^A hardware error was corrected/ });
    fireEvent.mouseEnter(event);
    expect(p.getByText(/to ask Rig about it/)).toBeTruthy();
    fireEvent.keyDown(p.getByRole("textbox", { name: "Search" }), { key: "Enter", ctrlKey: true });
    await screen.findByText(/^Answer to: Windows logged "A hardware error was corrected"/);
    expect(askShown()).toBe(true);
    const chip = [...document.querySelectorAll(".thread .msg.you")].pop()!.querySelector(".about-chip")!;
    expect(chip.textContent).toMatch(/Microsoft-Windows-WHEA/);
    expect(c.sent.at(-1)!.at(-1)!.context).toEqual([expect.objectContaining({ kind: "event", source: "Microsoft-Windows-WHEA-Logger", eventId: 19 })]);
  });

  it("asks about a change from its row's button", async () => {
    const c = new Demo();
    const p = await openSearch(c);
    type(p, "broadcast");
    fireEvent.mouseEnter(await p.findByRole("button", { name: /^Turned off NVIDIA Broadcast at startup/ }));
    fireEvent.click(p.getByRole("button", { name: "Ask Rig about Turned off NVIDIA Broadcast at startup" }));
    await screen.findByText(/^Answer to: .*Turned off NVIDIA Broadcast at startup/);
    expect(c.sent.at(-1)!.at(-1)!.context).toEqual([{ kind: "change", id: "seed1", label: "Turned off NVIDIA Broadcast at startup" }]);
  });

  it("asks about what's typed until the person moves to a line", async () => {
    const c = new Demo();
    const p = await openSearch(c);
    type(p, "rtx");
    await p.findByRole("button", { name: /^NVIDIA GeForce RTX/ });
    expect(p.getByText(/to ask Rig$/)).toBeTruthy();
    fireEvent.keyDown(p.getByRole("textbox", { name: "Search" }), { key: "Enter", ctrlKey: true });
    await screen.findByText("Answer to: rtx");
    expect(c.sent.at(-1)!.at(-1)!.context).toBeUndefined();
    expect(askShown()).toBe(true);
  });

  it("asks about the line the arrow keys moved to", async () => {
    const c = new Demo();
    const p = await openSearch(c);
    type(p, "broadcast");
    await p.findByRole("button", { name: /^Turned off NVIDIA Broadcast at startup/ });
    const box = p.getByRole("textbox", { name: "Search" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(p.getByText(/to ask Rig about it/)).toBeTruthy();
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await screen.findByText(/^Answer to: .*Turned off NVIDIA Broadcast at startup/);
    expect(c.sent.at(-1)!.at(-1)!.context).toEqual([{ kind: "change", id: "seed1", label: "Turned off NVIDIA Broadcast at startup" }]);
  });

  it("asks about what's typed when the line it's on is not something Rig can ask about", async () => {
    const c = new Demo();
    const p = await openSearch(c);
    type(p, "whea");
    fireEvent.mouseEnter(await p.findByRole("button", { name: /^Windows says a hardware error was corrected/ }));
    expect(p.getByText(/to ask Rig$/)).toBeTruthy();
    fireEvent.keyDown(p.getByRole("textbox", { name: "Search" }), { key: "Enter", ctrlKey: true });
    await screen.findByText("Answer to: whea");
    expect(c.sent.at(-1)!.at(-1)!.context).toBeUndefined();
  });

  // The palette called a finished background log "Recording for 1 hour" while Logs > Recordings said there were none.
  it("names the background log as a log, as Logs does, not as a recording", async () => {
    const p = await openSearch();
    type(p, "background log for");
    // The demo makes Atlas's background logs after it opens.
    const hit = (await p.findAllByRole("button", { name: /^Background log for/ }, { timeout: 15000 }))[0];
    expect(hit.textContent).toMatch(/Background log, in Readings and Events/);
    expect(hit.textContent).not.toMatch(/Recording for|Finished/);
  }, 20000);
});
