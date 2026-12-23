// Show Ask a screenshot or a file: picked with the paper clip, pasted or dropped on the message box. Each rides on the
// question as a chip, the answer reads it, and Sources names it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatEvent, ChatMessage } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const LOG = "12:00:01 Starting game\n12:00:04 Loading textures\n12:00:09 ERROR: Access violation in d3d12core.dll at 0x00007FF6A1B2\n12:00:09 Writing crash dump\n";

class Keeps extends DemoClient {
  sent: ChatMessage[][] = [];
  override async chat(id: string, history: ChatMessage[], on: (e: ChatEvent) => void, signal?: AbortSignal) {
    this.sent.push(history);
    return super.chat(id, history, on, signal);
  }
}

async function openAsk(client = new Keeps()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("textbox", { name: "Message" });
  return client;
}

const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const pick = (files: File[]) => fireEvent.change(picker(), { target: { files } });
const composerChips = () => within(screen.getByRole("list", { name: "Attached to your question" }));

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("show Ask a screenshot or a file", () => {
  it("picks a game's crash log with the paper clip: a chip with its name and size, then Rig quotes the line that matters", async () => {
    const client = await openAsk();
    expect(screen.getByRole("button", { name: "Attach a picture or file" })).toBeTruthy();
    expect(picker().accept).toContain(".log");
    pick([new File([LOG], "crash.log", { type: "" })]);
    const chips = await waitFor(() => composerChips());
    expect(chips.getByText("crash.log")).toBeTruthy();
    expect(chips.getByText("Text · 145 bytes")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Why does my game crash?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    // The question carries it, read once here, and the box is empty again.
    const asked = within(await screen.findByRole("list", { name: "You attached" }));
    expect(asked.getByText("crash.log")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Attached to your question" })).toBeNull();
    expect(client.sent[0].at(-1)).toMatchObject({ from: "you", text: "Why does my game crash?", attachments: [{ name: "crash.log", kind: "text", data: LOG }] });
    expect(await screen.findByText(/ERROR: Access violation in d3d12core\.dll/, {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect([...document.querySelectorAll(".msg.claude .sources")].pop()?.textContent).toBe("Sourcescrash.log"), { timeout: 4000 });
  }, 20_000);

  it("pastes a screenshot into the box: a picture chip with a thumbnail, removable before sending", async () => {
    await openAsk();
    const box = screen.getByRole("textbox", { name: "Message" });
    const file = new File([PNG], "image.png", { type: "image/png" });
    fireEvent.paste(box, { clipboardData: { files: [file], getData: () => "" } });
    const chips = await waitFor(() => composerChips());
    expect(chips.getByText("Picture · 70 bytes")).toBeTruthy();
    expect(document.querySelector<HTMLImageElement>(".composer-files img.attach-thumb")!.src).toMatch(/^data:image\/png;base64,iVBOR/);
    // A picture alone can be sent: the box says so.
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false);
    expect(box.getAttribute("placeholder")).toBe("Ask about it, or just send");
    fireEvent.click(chips.getByRole("button", { name: "Remove image.png" }));
    expect(screen.queryByRole("list", { name: "Attached to your question" })).toBeNull();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  }, 20_000);

  it("drops a picture on the box and sends it alone; the demo says it can't look at pictures rather than make something up", async () => {
    const client = await openAsk();
    const form = document.querySelector("form.chat-composer")!;
    const file = new File([PNG], "bluescreen.png", { type: "image/png" });
    fireEvent.dragOver(form, { dataTransfer: { types: ["Files"], files: [file], dropEffect: "none" } });
    expect(document.querySelector(".chat-page")!.classList.contains("is-over")).toBe(true);
    fireEvent.drop(form, { dataTransfer: { types: ["Files"], files: [file] } });
    await waitFor(() => composerChips());
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/This is the demo, so Rig can't look at your picture/, {}, { timeout: 4000 })).toBeTruthy();
    expect(client.sent[0].at(-1)).toMatchObject({ text: "", attachments: [{ name: "bluescreen.png", kind: "image", type: "image/png" }] });
    // Past chats name a picture-only question by the picture.
    await waitFor(() => expect(screen.getAllByText("bluescreen.png").length).toBeGreaterThan(0));
  }, 20_000);

  it("says plainly why it won't take a program, and takes at most four", async () => {
    await openAsk();
    pick([new File(["MZ"], "setup.exe", { type: "application/x-msdownload" })]);
    expect((await screen.findByRole("alert")).textContent).toBe("Rig can read pictures and text files, like logs and settings files. setup.exe is neither.");
    pick(Array.from({ length: 5 }, (_, i) => new File([`line ${i}`], `log${i}.txt`, { type: "text/plain" })));
    await waitFor(() => expect(composerChips().getAllByRole("listitem")).toHaveLength(4));
    expect(screen.getByRole("alert").textContent).toBe("A question takes up to 4 pictures or files, so Rig took the first 4.");
    expect((screen.getByRole("button", { name: "Attach a picture or file" }) as HTMLButtonElement).disabled).toBe(true);
  }, 20_000);
});
