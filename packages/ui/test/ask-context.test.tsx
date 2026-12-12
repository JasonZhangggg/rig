// What the person was looking at rides into Ask as Rig's own ids, and shows as chips over their question.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoAi, DemoClient } from "@rig/core/demo";
import { kvChats, memoryKV, type ChatEvent, type ChatMessage, type PC } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** The demo PC with its graphics card at 86°C and nothing else said about it, so its page offers "Ask what to do". */
class HotGpu extends DemoClient {
  sent: ChatMessage[][] = [];
  /** How each answer goes: the first ones listed fail. */
  failFirst = 0;
  constructor() { super(); this.chatStore = kvChats(memoryKV()); }
  override watch(id: string, cb: (pc: PC) => void) {
    return super.watch(id, (pc) => cb({
      ...pc,
      parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, temp: 86, warn: true } },
      issues: (pc.issues ?? []).filter((i) => i.part !== "gpu"),
      alerts: (pc.alerts ?? []).filter((a) => a.part !== "gpu"),
    }));
  }
  override async chat(_id: string, history: ChatMessage[], on: (e: ChatEvent) => void) {
    this.sent.push(history);
    if (this.failFirst-- > 0) { on({ type: "error", message: "Claude isn't answering right now." }); on({ type: "done" }); return; }
    on({ type: "text", text: `Answer to: ${history[history.length - 1].text}` });
    on({ type: "done" });
  }
}

const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });

/** The chips over the newest question. */
const chips = () => [...document.querySelectorAll(".thread .msg.you")].pop()?.querySelectorAll(".about-chip") ?? [];

async function askFromGpu(c: HotGpu) {
  render(<RigApp client={c} />);
  await screen.findByText(/Things to look at/i);
  await go("pc/gpu");
  fireEvent.click(await screen.findByRole("button", { name: "Ask what to do" }));
  await screen.findByText(/^Answer to: My graphics card is at \d+°[CF]/);
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Ask knows what you were looking at", () => {
  it("a part's Ask sends the part as context", async () => {
    const c = new HotGpu();
    await askFromGpu(c);
    expect([...chips()].map((x) => x.textContent)).toEqual(["Graphics card, 86°C"]);
    expect(screen.getByRole("list", { name: "About" })).toBeTruthy();
    const mine = c.sent.at(-1)!.at(-1)!;
    expect(mine.from).toBe("you");
    expect(mine.context).toEqual([{ kind: "part", part: "gpu", temp: 86, label: "Graphics card, 86°C" }]);
  });

  it("shows the chip's temperature in the person's unit", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    const c = new HotGpu();
    await askFromGpu(c);
    await waitFor(() => expect(chips()[0]?.textContent).toBe("Graphics card, 187°F"));
  });

  it("a reopened chat keeps its chips", async () => {
    const c = new HotGpu();
    await askFromGpu(c);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await waitFor(() => expect(chips()).toHaveLength(0));
    fireEvent.click(screen.getByRole("button", { name: "Past chats" }));
    const list = within(screen.getByRole("dialog", { name: "Past chats" }));
    fireEvent.click(list.getAllByRole("button").find((b) => b.classList.contains("past-open") && /graphics card is at 86/i.test(b.textContent ?? ""))!);
    await waitFor(() => expect([...chips()].map((x) => x.textContent)).toEqual(["Graphics card, 86°C"]));
  });

  it("retry sends the context again", async () => {
    const c = new HotGpu();
    c.failFirst = 1;
    render(<RigApp client={c} />);
    await screen.findByText(/Things to look at/i);
    await go("pc/gpu");
    fireEvent.click(await screen.findByRole("button", { name: "Ask what to do" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByText(/^Answer to: My graphics card/);
    expect(c.sent).toHaveLength(2);
    expect(c.sent[1].at(-1)!.context).toEqual([{ kind: "part", part: "gpu", temp: 86, label: "Graphics card, 86°C" }]);
    expect([...chips()].map((x) => x.textContent)).toEqual(["Graphics card, 86°C"]);
  });

  it("a Windows event's Ask names its time and source, and sends the event by its time, source and id", async () => {
    const c = new HotGpu();
    render(<RigApp client={c} />);
    await screen.findByText(/Things to look at/i);
    await go("events");
    const button = (await screen.findAllByRole("button", { name: /^Ask about this event:/ }))[0];
    fireEvent.click(button);
    await screen.findByText(/^Answer to: Windows logged/);
    const [about] = c.sent.at(-1)!.at(-1)!.context!;
    expect(about).toMatchObject({ kind: "event", source: expect.any(String), eventId: expect.any(Number), at: expect.any(Number) });
    expect(chips()[0].textContent).toContain(about.kind === "event" ? about.source : "");
    expect(chips()[0].textContent).toMatch(/\d:\d\d/);
  });

  it("a question held until Rig's AI is set up still goes with what it was about", async () => {
    const c = new HotGpu();
    render(<RigApp client={c} host={{ ai: createDemoAi({ checkMs: 10, connectMs: 60, signInMs: 40 }) }} />);
    const picker = () => screen.findByRole("dialog", { name: "How should Rig's AI run?" });
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await go("pc/gpu");
    fireEvent.click(await screen.findByRole("button", { name: "Ask what to do" }));
    const box = await screen.findByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toMatch(/^My graphics card is at/));
    expect(c.sent).toHaveLength(0);

    fireEvent.click(within(screen.getByRole("region", { name: "Pick how Rig's AI runs, and Rig can answer" })).getByRole("button", { name: "Choose how it runs" }));
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With an API key" }));
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    fireEvent.change(dialog.getByLabelText("Anthropic API key"), { target: { value: "sk-ant-api03-abcdefghijklmnWXYZ" } });
    fireEvent.click(dialog.getByRole("button", { name: "Check key" }));
    fireEvent.click(await dialog.findByRole("button", { name: "Use my API key" }));

    await screen.findByText(/^Answer to: My graphics card/);
    expect(c.sent.at(-1)!.at(-1)!.context).toEqual([{ kind: "part", part: "gpu", temp: 86, label: "Graphics card, 86°C" }]);
    expect([...chips()].map((x) => x.textContent)).toEqual(["Graphics card, 86°C"]);
  });
});
