// Green change cards in Auto, as the person sees them: a small change from Rig's own chat runs without a press and says
// so; bigger ones, other modes and other AIs' cards still wait for the person.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient, DemoScreen, demoNativeCards, demoProposal } from "@rig/core/demo";
import { ComputerGate, MemoryStore, PERMISSIONS_KEY, type ChatEvent, type ChatMessage, type Mode } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const RAN = "Auto is on, so Rig made this small change without asking. To check each change first, pick Ask every time in the chat box.";
const GREEN = "Turn on low latency mode for Cyberpunk";
const AMBER = "Show seconds on the taskbar clock";
const RED = "Uninstall NVIDIA Broadcast";

/** The demo with the mode the person picked saved. */
class InMode extends DemoClient {
  override readonly computer: ComputerGate;
  constructor(mode: Mode) {
    super();
    const store = new MemoryStore();
    void store.set(PERMISSIONS_KEY, { mode, grants: [] });
    this.computer = new ComputerGate({ helper: new DemoScreen(), store });
  }
}

const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });

async function askIn(client: DemoClient, q: string) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await go("chat");
  const box = await screen.findByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: q } });
  fireEvent.keyDown(box, { key: "Enter" });
}

/** The card is up and waiting for the person, and nothing was applied. */
async function waits(apply: { mock: { calls: unknown[] } }) {
  await screen.findByRole("button", { name: /^(Review|Apply)$/ });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(apply.mock.calls).toHaveLength(0);
  expect(screen.queryByText(RAN)).toBeNull();
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = 1; });

describe("Auto runs a green card from Rig's own chat", () => {
  it("applies it without a press, says why, and keeps Undo", async () => {
    const client = new InMode("auto");
    const apply = vi.spyOn(client, "applyStep");
    await askIn(client, GREEN);
    const note = await screen.findByText(RAN);
    const card = note.closest("section")!;
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][2]).toMatchObject({ by: "rig" });
    expect(within(card).getByText("It worked. Rig checked it afterwards.")).toBeTruthy();
    expect(within(card).getByRole("button", { name: /^Undo/ })).toBeTruthy();
  });
});

describe("the card waits for the person", () => {
  it("for an amber card in Auto", async () => {
    const client = new InMode("auto");
    const apply = vi.spyOn(client, "applyStep");
    await askIn(client, AMBER);
    await waits(apply);
  });

  it("for a red card in Auto", async () => {
    const client = new InMode("auto");
    const apply = vi.spyOn(client, "applyStep");
    await askIn(client, RED);
    await screen.findByText(/to turn on Apply/);
    await waits(apply);
  });

  it.each(["ask", "plan"] as const)("for a green card in %s mode", async (mode) => {
    const client = new InMode(mode);
    const apply = vi.spyOn(client, "applyStep");
    await askIn(client, GREEN);
    await waits(apply);
  });

  it("for a green card from Claude Code in Auto", async () => {
    class FromClaudeCode extends InMode {
      override async chat(_id: string, _h: ChatMessage[], onEvent: (e: ChatEvent) => void) {
        const gpu = demoNativeCards.find((c) => c.key === "gpu")!;
        onEvent({ type: "proposal", proposal: { ...demoProposal(gpu, "cc"), by: "claude-code" } });
        onEvent({ type: "done" });
      }
    }
    const client = new FromClaudeCode("auto");
    const apply = vi.spyOn(client, "applyStep");
    await askIn(client, GREEN);
    await waits(apply);
  });

  it("when the person switched to Ask every time before the card came", async () => {
    class SwitchesFirst extends InMode {
      override async chat(id: string, h: ChatMessage[], onEvent: (e: ChatEvent) => void, signal?: AbortSignal) {
        await this.computer.setMode("ask");
        return super.chat(id, h, onEvent, signal);
      }
    }
    const client = new SwitchesFirst("auto");
    const apply = vi.spyOn(client, "applyStep");
    await askIn(client, GREEN);
    await waits(apply);
    await waitFor(() => expect(client.computer.state().mode).toBe("ask"));
  });
});
