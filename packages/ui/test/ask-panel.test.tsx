// Asking from a page opens Ask beside it, so the answer sits next to what it explains.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoAi, DemoClient } from "@rig/core/demo";
import { kvChats, memoryKV, type ChatEvent, type ChatMessage, type PC } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** The demo PC with its graphics card hot, so its page offers "Ask what to do", and an answer that echoes the question. */
class HotGpu extends DemoClient {
  constructor() { super(); this.chatStore = kvChats(memoryKV()); }
  override watch(id: string, cb: (pc: PC) => void) {
    return super.watch(id, (pc) => cb(!pc.parts?.gpu ? pc : {
      ...pc,
      parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, temp: 86, warn: true } },
      issues: (pc.issues ?? []).filter((i) => i.part !== "gpu"),
      alerts: (pc.alerts ?? []).filter((a) => a.part !== "gpu"),
    }));
  }
  override async chat(_id: string, history: ChatMessage[], on: (e: ChatEvent) => void) {
    on({ type: "text", text: `Answer to: ${history[history.length - 1].text}` });
    on({ type: "done" });
  }
}

const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const panel = () => screen.queryByRole("complementary", { name: "Ask" });

async function askFromGpu() {
  render(<RigApp client={new HotGpu()} />);
  await screen.findByText(/Things to look at/i);
  await go("pc/gpu");
  const button = await screen.findByRole("button", { name: "Ask what to do" });
  button.focus();
  fireEvent.click(button);
  return button;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Ask beside the page", () => {
  it("asking from a page keeps the page", async () => {
    await askFromGpu();
    const side = await screen.findByRole("complementary", { name: "Ask" });
    await within(side).findByText(/^Answer to: My graphics card is at 86°C/);
    expect(location.hash).toBe("#pc/gpu");
    // The part's page is still there beside it, and the chip says what the question was about.
    expect(screen.getByRole("main").contains(screen.getByRole("button", { name: "Ask what to do" }))).toBe(true);
    expect(within(side).getByRole("list", { name: "About" }).textContent).toBe("Graphics card, 86°C");
    expect(side.compareDocumentPosition(screen.getByRole("main")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("answers an event from Logs beside the log, which stays", async () => {
    render(<RigApp client={new HotGpu()} />);
    await screen.findByText(/Things to look at/i);
    await go("events");
    fireEvent.click((await screen.findAllByText("Discord.exe crashed"))[0].closest("button")!);
    fireEvent.click(await screen.findByRole("button", { name: "Ask Rig about it" }));
    await within(await screen.findByRole("complementary", { name: "Ask" })).findByText(/^Answer to: Windows logged/);
    expect(location.hash).toBe("#events");
    expect(screen.getByRole("region", { name: "Log" })).toBeTruthy();
  });

  it("Escape closes the panel and returns focus", async () => {
    const button = await askFromGpu();
    const side = await screen.findByRole("complementary", { name: "Ask" });
    await within(side).findByText(/^Answer to:/);
    const box = within(side).getByRole("textbox", { name: "Message" });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() => expect(panel()).toBeNull());
    expect(document.activeElement).toBe(button);
    expect(location.hash).toBe("#pc/gpu");
  });

  it("each question from the page brings the keyboard back to the box, even when the chat is the same length", async () => {
    const button = await askFromGpu();
    const side = await screen.findByRole("complementary", { name: "Ask" });
    await within(side).findByText(/^Answer to:/);
    const box = within(side).getByRole("textbox", { name: "Message" });
    expect(document.activeElement).toBe(box);
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(document.activeElement).toBe(box));
    await within(side).findByText(/^Answer to:/);
  });

  it("switching PC leaves the keyboard where it was", async () => {
    await askFromGpu();
    const side = await screen.findByRole("complementary", { name: "Ask" });
    await within(side).findByText(/^Answer to:/);
    fireEvent.click(screen.getByRole("button", { name: /switch PC$/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Pebble/ }));
    await screen.findByRole("heading", { level: 1, name: "Pebble" });
    await waitFor(() => expect(within(side).queryByText(/^Answer to:/)).toBeNull());
    expect(panel()).toBe(side);
    expect(side.contains(document.activeElement)).toBe(false);
  });

  it("Close puts it away the same way", async () => {
    const button = await askFromGpu();
    const side = await screen.findByRole("complementary", { name: "Ask" });
    fireEvent.click(within(side).getByRole("button", { name: "Close Ask" }));
    await waitFor(() => expect(panel()).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("the panel's chat is the same chat as the Ask page", async () => {
    await askFromGpu();
    const side = await screen.findByRole("complementary", { name: "Ask" });
    await within(side).findByText(/^Answer to:/);
    fireEvent.change(within(side).getByRole("textbox", { name: "Message" }), { target: { value: "And the fans?" } });
    fireEvent.click(within(side).getByRole("button", { name: "Send" }));
    await within(side).findByText("Answer to: And the fans?");
    const said = () => [...document.querySelectorAll(".thread .bubble, .thread .msg.claude .body")].map((m) => m.textContent);
    const inPanel = said();
    expect(inPanel).toHaveLength(4);
    expect(within(side).getByRole("link", { name: "Open as a page" }).getAttribute("href")).toBe("#chat");
    await go("chat");
    await waitFor(() => expect(panel()).toBeNull());
    expect(said()).toEqual(inPanel);
    // Back on a page, the panel stays put until the next question there.
    await go("pc/gpu");
    expect(panel()).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Ask what to do" }));
    await within(await screen.findByRole("complementary", { name: "Ask" })).findByText(/^Answer to: My graphics card/);
  });

  it("scrolls the conversation in its own box, never the page beside it", async () => {
    const rect = Element.prototype.getBoundingClientRect;
    const at = (top: number) => ({ top, bottom: top + 40, left: 0, right: 0, width: 0, height: 40, x: 0, y: top, toJSON() {} }) as DOMRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.matches(".ask-panel .chat-main")) return at(100);
      if (this.matches(".ask-panel .msg.you")) return at(300);
      return rect.call(this);
    };
    const sizes = (["scrollHeight", "clientHeight"] as const).map((k) => [k, Object.getOwnPropertyDescriptor(Element.prototype, k)!] as const);
    Object.defineProperty(Element.prototype, "scrollHeight", { configurable: true, get(this: Element) { return this.matches(".ask-panel .chat-main") ? 3000 : 0; } });
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get(this: Element) { return this.matches(".ask-panel .chat-main") ? 400 : 0; } });
    const scrolled = vi.fn();
    try {
      render(<RigApp client={new HotGpu()} />);
      await screen.findByText(/Things to look at/i);
      await go("pc/gpu");
      const ask = await screen.findByRole("button", { name: "Ask what to do" });
      window.scrollTo = scrolled;
      fireEvent.click(ask);
      const side = await screen.findByRole("complementary", { name: "Ask" });
      await within(side).findByText(/^Answer to:/);
      const box = side.querySelector<HTMLElement>(".chat-main")!;
      // A long answer is read from its question, which comes to rest at the box's top (its margin is in the stylesheet,
      // which isn't loaded here).
      expect(box.scrollTop).toBe(300 - 100);
      expect(document.documentElement.scrollTop).toBe(0);
      expect(scrolled).not.toHaveBeenCalled();
      // Reading from the question, the newest words are far below: the button back down shows, and takes the box there.
      act(() => { box.dispatchEvent(new Event("scroll")); });
      const down = within(side).getByRole("button", { name: /Go to the newest message/ });
      expect(down.className).toContain("is-shown");
      box.scrollTo = vi.fn() as unknown as typeof box.scrollTo;
      fireEvent.click(down);
      expect(box.scrollTo).toHaveBeenCalledWith({ top: 3000, behavior: "smooth" });
      expect(scrolled).not.toHaveBeenCalled();
    } finally {
      Element.prototype.getBoundingClientRect = rect;
      for (const [k, d] of sizes) Object.defineProperty(Element.prototype, k, d);
    }
  });

  it("takes a question asked of Claude in the person's own Claude app to the Ask page, which says how", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    render(<RigApp client={new HotGpu()} host={{ ai: createDemoAi({ checkMs: 10, connectMs: 60, signInMs: 40 }) }} />);
    await screen.findByText(/Things to look at/i);
    await go("pc/gpu");
    fireEvent.click(await screen.findByRole("button", { name: "Ask what to do" }));
    await waitFor(() => expect(location.hash).toBe("#chat"));
    expect(await screen.findByRole("heading", { name: "Ask in Claude" })).toBeTruthy();
    expect(panel()).toBeNull();
  });

  it("asking on the Ask page stays on the Ask page", async () => {
    render(<RigApp client={new HotGpu()} />);
    await screen.findByText(/Things to look at/i);
    await go("chat");
    fireEvent.change(await screen.findByRole("textbox", { name: "Message" }), { target: { value: "Is it hot?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Answer to: Is it hot?");
    expect(location.hash).toBe("#chat");
    expect(panel()).toBeNull();
  });

  it("phones open it full screen", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    const button = await askFromGpu();
    const sheet = await screen.findByRole("dialog", { name: "Ask" });
    expect(sheet.classList.contains("ask-panel")).toBe(true);
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    await within(sheet).findByText(/^Answer to:/);
    // The page under it holds still and takes no keys; the keyboard starts on Close, not the message box.
    expect(screen.getByRole("main", { hidden: true }).closest("[inert]") ?? (screen.getByRole("main", { hidden: true }) as HTMLElement).inert).toBeTruthy();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Close Ask" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Close Ask" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask" })).toBeNull());
    expect(document.documentElement.style.overflow).toBe("");
    expect(location.hash).toBe("#pc/gpu");
    expect(document.activeElement).toBe(button);
  });

  it("a phone's Back closes it and keeps the page under it", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    await askFromGpu();
    const sheet = await screen.findByRole("dialog", { name: "Ask" });
    await within(sheet).findByText(/^Answer to:/);
    await act(async () => { history.back(); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ask" })).toBeNull());
    expect(location.hash).toBe("#pc/gpu");
    expect(screen.getByRole("button", { name: "Ask what to do" })).toBeTruthy();
  });
});
