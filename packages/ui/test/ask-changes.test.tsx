// A change from Ask, from the card to Changes and back: what the card says at each step, where focus goes, what a
// screen reader hears, and how Changes reads an undone change.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoAi, DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const go = async (route: string) => { await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); }); };

/** Ask about startup in a fresh chat, and wait for Rig's card. */
async function startupCard(client = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await go("chat");
  fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
  const box = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: "Why is startup slow?" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByRole("button", { name: "Review" }, { timeout: 6000 });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
  return document.querySelector<HTMLElement>(".proposal")!;
}

const sheet = () => screen.findByRole("dialog", { name: "Turn off 5 startup apps?" });

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("A fix card in Ask", { timeout: 20000 }, () => {
  it("names every app it turns off, and the sheet's button says how many changes it makes", async () => {
    const card = await startupCard();
    expect(within(card).getByText("Steam, Discord, Spotify, Epic Games Launcher and Adobe Creative Cloud")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Review" }));
    expect(within(await sheet()).getByRole("button", { name: "Apply 5 changes" })).toBeTruthy();
    // The sheet shows the values now and after and its buttons, with no line restating that Undo exists.
    expect(within(await sheet()).queryByText(/Rig saves the current values first/)).toBeNull();
  });

  it("keeps Review focusable while Rig reads, and hands focus back to it when the sheet is closed", async () => {
    const card = await startupCard();
    const review = within(card).getByRole("button", { name: "Review" }) as HTMLButtonElement;
    review.focus();
    fireEvent.click(review);
    expect(review.disabled).toBe(false);
    await sheet();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(review);
  });

  it("after Apply, lands on the card's own Undo, which puts the old values back and says so", async () => {
    const card = await startupCard();
    fireEvent.click(within(card).getByRole("button", { name: "Review" }));
    fireEvent.click(within(await sheet()).getByRole("button", { name: "Apply 5 changes" }));
    const undo = await within(card).findByRole("button", { name: "Undo" }, { timeout: 3000 });
    expect(within(card).getByText("Applied")).toBeTruthy();
    expect(within(card).queryByText(/old values saved/)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(undo));

    fireEvent.click(undo);
    const again = await within(card).findByRole("button", { name: "Review again" }, { timeout: 3000 });
    expect(within(card).getByText("Undone")).toBeTruthy();
    expect(within(card).getByText("You undid this. The old values are back.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Not now" })).toBeNull();
    expect(document.activeElement).toBe(again);
  });

  it("still says it was undone after an undo in Changes", async () => {
    const card = await startupCard();
    fireEvent.click(within(card).getByRole("button", { name: "Review" }));
    fireEvent.click(within(await sheet()).getByRole("button", { name: "Apply 5 changes" }));
    await within(card).findByRole("button", { name: "Undo" }, { timeout: 3000 });
    await go("changes");
    fireEvent.click(await screen.findByRole("button", { name: "Undo: Turned off 5 startup apps" }));
    await screen.findByRole("button", { name: "Redo: Turned off 5 startup apps" }, { timeout: 3000 });
    await go("chat");
    const back = await waitFor(() => document.querySelector<HTMLElement>(".proposal")!);
    expect(within(back).getByText("Undone")).toBeTruthy();
    expect(within(back).getByRole("button", { name: "Review again" })).toBeTruthy();
  });

  it("after Not now, leaves a way back and gives the keyboard to the message box", async () => {
    const card = await startupCard();
    fireEvent.click(within(card).getByRole("button", { name: "Not now" }));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Message" }));
    expect(within(card).getByText("Nothing here was changed.")).toBeTruthy();
    expect(within(card).queryByText(/undo anytime/)).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Review after all" }));
    expect(await sheet()).toBeTruthy();
  });

  it("shows a tall answer from its question, not scrolled past what the change does", async () => {
    const root = document.documentElement;
    let top = 0;
    Object.defineProperty(root, "scrollHeight", { configurable: true, get: () => 3000 });
    Object.defineProperty(root, "clientHeight", { configurable: true, get: () => 800 });
    Object.defineProperty(root, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = v; } });
    const shown: Element[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { shown.push(this); });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { top: this.matches(".msg.you") ? 200 : 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    try {
      const card = await startupCard();
      expect(card).toBeTruthy();
      expect(top).toBeLessThan(3000 - 800);
      expect(shown.some((el) => el.matches(".msg.you"))).toBe(true);
    } finally {
      for (const k of ["scrollHeight", "clientHeight", "scrollTop"]) delete (root as unknown as Record<string, unknown>)[k];
    }
  });
});

describe("Ask, read aloud", { timeout: 20000 }, () => {
  it("says once that Rig is answering and once that it's done, instead of every word as it comes", async () => {
    const client = new DemoClient();
    let go!: () => void;
    const gate = new Promise<void>((r) => { go = r; });
    const real = client.chat.bind(client);
    client.chat = async (id, history, on, signal) => { await gate; return real(id, history, on, signal); };
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Why is startup slow?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const status = () => [...document.querySelectorAll(".chat-page [role=status]")].map((s) => s.textContent).join("");
    await waitFor(() => expect(status()).toBe("Rig is answering."));
    expect(document.querySelector(".thread")!.hasAttribute("aria-live")).toBe(false);
    await act(async () => go());
    await waitFor(() => expect(status()).toBe("Rig answered and suggests a change. Review it before anything changes."), { timeout: 6000 });
  });

  it("names who said each message", async () => {
    await startupCard();
    const you = document.querySelector(".thread .msg.you")!;
    expect(you.previousElementSibling?.textContent).toBe("You asked:");
    const rig = document.querySelector(".thread .msg.claude")!;
    expect(within(rig as HTMLElement).getByText("Rig said:")).toBeTruthy();
  });

  it("shrinks the message box to one line once the first question is sent", async () => {
    // The box is as tall as its text, at least two lines on the empty page and one line after.
    Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return this.closest(".big") ? 64 : 32; } });
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await go("chat");
      fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
      const box = screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
      fireEvent.change(box, { target: { value: "Why is it loud?" } });
      expect(box.style.height).toBe("64px");
      fireEvent.keyDown(box, { key: "Enter" });
      await screen.findByText("Why is it loud?", { selector: ".bubble" });
      expect(box.style.height).toBe("32px");
    } finally {
      delete (HTMLTextAreaElement.prototype as unknown as Record<string, unknown>).scrollHeight;
    }
  });

  it("says under the box that Rig can be wrong", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await go("chat");
    fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
    expect(await screen.findByText(/Rig can be wrong, so check what it says\. Nothing changes without your yes\./)).toBeTruthy();
  });
});

describe("Ask while Rig's AI isn't set up", { timeout: 20000 }, () => {
  it("keeps what the person typed when a starter is pressed", async () => {
    const client = new DemoClient();
    render(<RigApp client={client} host={{ ai: createDemoAi({ checkMs: 10, connectMs: 60, signInMs: 40 }) }} />);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "How should Rig's AI run?" })).getByRole("button", { name: "Choose later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await go("chat");
    await screen.findByRole("region", { name: "Pick how Rig's AI runs, and Rig can answer" });

    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    const box = screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "My fans rattle when I game" } });
    const starter = within(screen.getByRole("list", { name: "Questions to start with" })).getAllByRole("button")[0];
    fireEvent.click(starter);
    await act(async () => {});
    expect(box.value).toBe("My fans rattle when I game");
  });
});

describe("Stopping an answer", { timeout: 20000 }, () => {
  it("stops Rig mid-answer, keeps what it wrote, and lets the next question go", async () => {
    const client = new DemoClient();
    let go!: () => void;
    const gate = new Promise<void>((r) => { go = r; });
    client.chat = async (_id, _h, on, signal) => {
      on({ type: "text", text: "Let me look at your startup apps." });
      await gate;
      if (signal?.aborted) return;
      on({ type: "text", text: " This should never show." });
      on({ type: "done" });
    };
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Why is startup slow?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    // While Rig writes, each word is its own span (it fades in), so the paragraph is matched whole.
    const said = (text: string) => (_: string, el: Element | null) => !!el?.matches(".msg.claude .body > p") && el.textContent === text;
    await screen.findByText(said("Let me look at your startup apps."));
    expect(box.placeholder).toBe("Type your next question");
    fireEvent.click(screen.getByRole("button", { name: "Stop answering" }));
    expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
    expect(document.activeElement).toBe(box);
    await act(async () => go());
    expect(screen.getByText("Let me look at your startup apps.")).toBeTruthy();
    expect(screen.queryByText(/This should never show/)).toBeNull();
    // It says it was stopped, apart from Rig's own words, and offers another try.
    expect(screen.getByText("You stopped this answer.")).toBeTruthy();
    expect(screen.getByText("Try again", { selector: "button" })).toBeTruthy();
    fireEvent.change(box, { target: { value: "And my fans?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("And my fans?", { selector: ".bubble" })).toBeTruthy();
  });
});

describe("Changes, by keyboard", { timeout: 20000 }, () => {
  it("hands focus back to a row's Review when its sheet closes, and to the new change's Undo once it's applied", async () => {
    location.hash = "changes";
    render(<RigApp client={new DemoClient()} />);
    const name = "Review: LG 27GP850 runs at 60 Hz but can do 165 Hz";
    const review = await screen.findByRole("button", { name }) as HTMLButtonElement;
    review.focus();
    fireEvent.click(review);
    expect(review.disabled).toBe(false);
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name })));

    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    const undo = await screen.findByRole("button", { name: "Undo: Set LG 27GP850 to 165 Hz" }, { timeout: 3000 });
    await waitFor(() => expect(document.activeElement).toBe(undo));
  });
});

describe("Changes after an undo", { timeout: 20000 }, () => {
  it("reads what Rig had set, struck, then what the PC has now", async () => {
    location.hash = "changes";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Review: LG 27GP850 runs at 60 Hz but can do 165 Hz" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    await screen.findByRole("button", { name: "Undo: Set LG 27GP850 to 165 Hz" }, { timeout: 3000 });
    const entry = () => screen.getByRole("button", { name: /^(Undo|Redo): Set LG 27GP850/ }).closest("li") as HTMLElement;
    expect(within(entry()).getByText(/By you\.$/)).toBeTruthy();
    // The values are in the change's own sheet, a press on its row.
    const values = async () => {
      fireEvent.click(within(entry()).getByRole("button", { name: /^Set LG 27GP850 to 165 Hz/ }));
      const sheet = await screen.findByRole("dialog");
      const heads = [...sheet.querySelectorAll("th")].map((t) => t.textContent);
      const cells = [...sheet.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => `${td.className}:${td.textContent}`));
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      return { heads, cells };
    };
    const applied = (await values()).cells;
    expect(applied[0]).toEqual([expect.any(String), "before:60 Hz", "arrow:→", "after:165 Hz"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo: Set LG 27GP850 to 165 Hz" }));
    await screen.findByRole("button", { name: "Redo: Set LG 27GP850 to 165 Hz" }, { timeout: 3000 });
    const undone = await values();
    expect(undone.heads).toEqual(["Setting", "Rig had set", "changes to", "Now"]);
    expect(undone.cells[0]).toEqual([applied[0][0], "before:165 Hz", "arrow:→", "after:60 Hz"]);
  });
});
