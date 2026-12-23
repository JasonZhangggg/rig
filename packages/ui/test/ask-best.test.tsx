// Ask at its best: past chats to go back to, links that open where they say, answers that say how they ended, and
// nothing typed is lost.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { manualLink, type ChatEvent, type ChatMessage, type Proposal, type StepOutcome } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { answerBlocks, plainAnswer } from "../src/pages/chat/Answer";
import { ChangeCards } from "../src/components/change";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

type Say = (e: ChatEvent) => void;
/** A demo PC whose answers a test writes, and what it was sent. */
class Says extends DemoClient {
  sent: ChatMessage[][] = [];
  constructor(private answer: (on: Say, q: string, signal?: AbortSignal) => void | Promise<void> = (on, q) => on({ type: "text", text: `Answer to: ${q}` })) { super(); }
  override async chat(_id: string, history: ChatMessage[], on: Say, signal?: AbortSignal) {
    this.sent.push(history);
    await this.answer(on, history.at(-1)!.text, signal);
    on({ type: "done" });
  }
}
const says = (...events: ChatEvent[]) => new Says((on) => events.forEach(on));
/** An answer that waits for `go`. */
function held(text = "Done.") {
  let go!: () => void;
  const gate = new Promise<void>((r) => { go = r; });
  return { c: new Says(async (on, q) => { if (q === "Slow one") await gate; on({ type: "text", text: `${text} ${q}` }); }), go: () => act(async () => { go(); }) };
}

const go = (route: string) => act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const send = (text: string) => { type(text); fireEvent.keyDown(box(), { key: "Enter" }); };
const fresh = () => fireEvent.click(screen.getByRole("button", { name: "New chat" }));
async function open(c: DemoClient, host = {}) {
  render(<RigApp client={c} host={host} />);
  await screen.findByText(/Things to look at/i);
  await go("chat");
  await screen.findByRole("textbox", { name: "Message" });
  fresh();
  return c;
}
const answer = () => [...document.querySelectorAll<HTMLElement>(".msg.claude")].pop()!;

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the start screen", { timeout: 20_000 }, () => {
  it("lists the last chats with when each was, opens one in a press, and keeps only what Rig found as questions", async () => {
    await open(new DemoClient());
    const past = within(await screen.findByRole("list", { name: "Past chats" }));
    expect(past.getAllByRole("button").filter((b) => b.classList.contains("past-open")).map((b) => b.querySelector("b")!.textContent)[1]).toBe("Is 85° too hot for my graphics card while gaming?");
    expect(within(screen.getByRole("list", { name: "Questions to start with" })).getAllByRole("button").length).toBeLessThanOrEqual(2);
    fireEvent.click(past.getByRole("button", { name: /^Is 85° too hot/ }));
    expect(await screen.findByText("Is 85° too hot for my graphics card while gaming?", { selector: ".bubble" })).toBeTruthy();
    // It wasn't today, so the chat says which day it was.
    expect(document.querySelector(".chat-line")!.textContent).toMatch(/day/);
  });

  it("finds a past chat by what was said, and keeps a new name for it", async () => {
    await open(new DemoClient());
    fireEvent.click(await screen.findByRole("button", { name: "See all" }));
    const list = within(screen.getByRole("dialog", { name: "Past chats" }));
    fireEvent.change(list.getByRole("searchbox"), { target: { value: "hardware corrected" } });
    await waitFor(() => expect(document.querySelectorAll(".detail .past-open")).toHaveLength(1));
    fireEvent.click(list.getByRole("button", { name: /^Rename “Windows says/ }));
    fireEvent.change(list.getByRole("textbox", { name: "Name of this chat" }), { target: { value: "The WHEA one" } });
    fireEvent.click(list.getByRole("button", { name: "Save" }));
    fireEvent.change(list.getByRole("searchbox"), { target: { value: "" } });
    expect(await list.findByText("The WHEA one")).toBeTruthy();
  });
});

describe("links in an answer", { timeout: 20_000 }, () => {
  const read = "https://www.nvidia.com/en-us/drivers/";
  it("opens a page Rig read in one press, and shows any other whole before it opens", async () => {
    await open(says({ type: "text", text: `See [NVIDIA's page](${read}) or https://example.com/tool, then the Devices tab.` }, { type: "sources", sources: [{ label: "Drivers", kind: "Maker", url: read }] }));
    send("Driver?");
    const link = await screen.findByRole("link", { name: /^NVIDIA's page/ });
    expect(link.getAttribute("href")).toBe(read);
    fireEvent.click(within(answer()).getByRole("button", { name: "example.com/tool" }));
    const ask = within(screen.getByRole("dialog", { name: "Open example.com?" }));
    expect(ask.getByText("https://example.com/tool")).toBeTruthy();
    expect(ask.getByRole("link", { name: "Open in browser" }).getAttribute("href")).toBe("https://example.com/tool");
    fireEvent.click(ask.getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(answer()).getByRole("button", { name: "Devices tab" }));
    await waitFor(() => expect(location.hash).toBe("#devices"));
  });

  it("never shows one address and opens another, and links nothing that isn't https", async () => {
    await open(says({ type: "text", text: "Get it at [nvidia.com](https://evil.example/x) or [here](javascript:alert(1)) or [this](http://a.com)." }));
    send("Where?");
    expect(await within(document.querySelector<HTMLElement>(".thread")!).findByRole("button", { name: "evil.example/x" })).toBeTruthy();
    expect(within(answer()).queryByText("nvidia.com")).toBeNull();
    expect(answer().querySelectorAll(".body > p a, .body > p button")).toHaveLength(1);
  });

  it("opens the manual at the page the words name", async () => {
    await open(says({ type: "text", text: "It's on page 9 of the manual, not page 4." }, { type: "sources", sources: [{ label: "Board manual, page 9", kind: "Manual", url: manualLink("asrock", 9) }] }));
    send("Where's the header?");
    await waitFor(() => expect(within(answer()).getByRole("button", { name: "page 9" })).toBeTruthy());
    expect(within(answer()).queryByRole("button", { name: "page 4" })).toBeNull();
  });
});

describe("what an answer can hold", () => {
  it("reads tables, code and a list inside a list", () => {
    const b = answerBlocks("| Drive | Free |\n|---|--:|\n| C: | 58 GB |\n\n1. Run this:\n   - as admin\n2. Restart\n\n```powershell\nsfc /scannow\n  DISM\n```");
    expect(b).toEqual([
      { kind: "table", head: ["Drive", "Free"], align: ["left", "right"], rows: [["C:", "58 GB"]] },
      { kind: "ol", start: 1, items: [{ text: "Run this:", sub: { kind: "ul", items: [{ text: "as admin" }] } }, { text: "Restart" }] },
      { kind: "code", text: "sfc /scannow\n  DISM" },
    ]);
    // A table still coming in doesn't flash by as bars.
    expect(answerBlocks("Here:\n\n| Drive | Fr", true)).toEqual([{ kind: "p", text: "Here:" }]);
  });

  it("copies them as they read, with each link's address", () => {
    expect(plainAnswer("| A | B |\n|---|---|\n| 1 | **2** |\n\nSee [MSI](https://msi.com/x).")).toBe("A\tB\n1\t2\n\nSee MSI (https://msi.com/x).");
  });
});

describe("how an answer ends", { timeout: 20_000 }, () => {
  it("keeps what Rig wrote when it breaks off, says why under it, and asks again", async () => {
    let n = 0;
    const c = new Says((on, q) => { if (n++) { on({ type: "text", text: `Answer to: ${q}` }); return; } on({ type: "text", text: "Your fans were" }); on({ type: "error", message: "Anthropic says your API key isn't valid. Check it in Settings, or make a new one at console.anthropic.com." }); });
    await open(c);
    send("Loud?");
    expect(await screen.findByText(/Anthropic says your API key isn't valid/)).toBeTruthy();
    expect(within(answer()).getByText("Your fans were")).toBeTruthy();
    expect(within(answer()).getByRole("link", { name: /console\.anthropic\.com/ })).toBeTruthy();
    expect(within(answer()).getByRole("button", { name: "Settings" })).toBeTruthy();
    fireEvent.click(await screen.findByText("Try again", { selector: "button" }));
    expect(await screen.findByText("Answer to: Loud?")).toBeTruthy();
    expect(screen.queryByText("Your fans were")).toBeNull();
  });

  it("leaves an answer stopped before its first word out of what the AI is told", async () => {
    const { c } = held();
    await open(c);
    send("Slow one");
    fireEvent.click(await screen.findByRole("button", { name: "Stop answering" }));
    expect(await screen.findByText("You stopped this answer.")).toBeTruthy();
    send("Next");
    await screen.findByText("Done. Next");
    expect(c.sent[1].map((m) => m.text)).toEqual(["Slow one", "Next"]);
  });
});

describe("while Rig is answering", { timeout: 20_000 }, () => {
  it("keeps one question to send when the answer is done", async () => {
    const h = held();
    await open(h.c);
    send("Slow one");
    await screen.findByRole("button", { name: "Stop answering" });
    send("And then?");
    expect(screen.getByText("Sends when this answer is done")).toBeTruthy();
    expect(box().value).toBe("");
    expect(h.c.sent).toHaveLength(1);
    // Put back in the box, it isn't sent; Enter lines it up again.
    fireEvent.click(screen.getByRole("button", { name: "Don't send it yet" }));
    expect(box().value).toBe("And then?");
    fireEvent.keyDown(box(), { key: "Enter" });
    await h.go();
    expect(await screen.findByText("Done. And then?")).toBeTruthy();
    expect(h.c.sent).toHaveLength(2);
  });

  it("puts the waiting question back in the box when the person stops Rig, wherever they stop it from", async () => {
    const c = new Says((_on, q, signal) => (q === "Slow one" ? new Promise<void>((r) => signal?.addEventListener("abort", () => r())) : undefined));
    await open(c);
    send("Slow one");
    const stop = await screen.findByRole("button", { name: "Stop answering" });
    send("And then turn on night light");
    fireEvent.click(stop);
    await waitFor(() => expect(box().value).toBe("And then turn on night light"));
    expect(screen.queryByText("Sends when this answer is done")).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(c.sent).toHaveLength(1);
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(c.sent.map((h) => h.at(-1)!.text)).toEqual(["Slow one", "And then turn on night light"]));
  });

  it("doesn't say Rig answered when the answer broke off while the person was elsewhere", async () => {
    let fail = () => {};
    const c = new Says((on, q) => (q === "Slow one" ? new Promise<void>((r) => { fail = () => { on({ type: "error", message: "The line dropped." }); r(); }; }) : undefined));
    await open(c);
    send("Slow one");
    await screen.findByRole("button", { name: "Stop answering" });
    await go("logs");
    await act(async () => fail());
    expect(screen.getByRole("link", { name: "Ask" })).toBeTruthy();
    expect(document.querySelector(".fp-ready")).toBeNull();
  });

  it("opens a past chat to read, says the other is still going, and goes back to it finished", async () => {
    const h = held();
    await open(h.c);
    send("Slow one");
    await screen.findByRole("button", { name: "Stop answering" });
    fireEvent.click(screen.getByRole("button", { name: "Past chats" }));
    fireEvent.click(screen.getByRole("button", { name: /^Is 85° too hot/ }));
    expect(await screen.findByText(/Rig is still answering “Slow one”/)).toBeTruthy();
    expect(screen.queryByText("Slow one", { selector: ".bubble" })).toBeNull();
    await h.go();
    expect(await screen.findByText(/Rig answered “Slow one”/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open it" }));
    expect(await screen.findByText("Done. Slow one")).toBeTruthy();
  });

  it("marks Ask in the sidebar when an answer comes in while the person is elsewhere, until they look", async () => {
    const h = held();
    await open(h.c);
    send("Slow one");
    await screen.findByRole("button", { name: "Stop answering" });
    await go("logs");
    await h.go();
    expect(await screen.findByText("Rig answered", { selector: ".fp-ready span" })).toBeTruthy();
    await go("chat");
    await waitFor(() => expect(document.querySelector(".fp-ready")).toBeNull());
  });
});

describe("the message box", { timeout: 20_000 }, () => {
  const pick = (files: File[]) => fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files } });

  it("keeps what was typed and attached while the person looks at another page", async () => {
    await open(new Says());
    type("My PC froze twice while");
    pick([new File(["one line"], "crash.log")]);
    await screen.findByText("crash.log");
    await go("logs");
    await go("chat");
    expect((await screen.findByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("My PC froze twice while");
    expect(screen.getByText("crash.log")).toBeTruthy();
  });

  it("takes a long paste as a file that keeps its end, and folds a long question", async () => {
    const c = await open(new Says()) as Says;
    const log = `${"a line of the log\n".repeat(400)}FATAL at the end`;
    fireEvent.paste(box(), { clipboardData: { files: [], getData: () => log } });
    expect(await screen.findByText("Pasted text.txt")).toBeTruthy();
    expect(box().value).toBe("");
    send("Why?\n".repeat(20));
    await screen.findByRole("button", { name: "Show more" });
    expect(c.sent[0].at(-1)!.attachments![0].data.endsWith("FATAL at the end")).toBe(true);
  });

  it("names every file it can't take, and offers to read crashes itself", async () => {
    const c = await open(new Says()) as Says;
    pick([new File(["x"], "quote.docx"), new File(["x"], "logs.zip"), new File(["x"], "122325.dmp"), new File(["echo hi"], "start.bat")]);
    expect((await screen.findByRole("alert")).textContent).toBe("Rig can read pictures and text files, like logs and settings files. quote.docx and logs.zip are neither.");
    expect(await screen.findByText("start.bat")).toBeTruthy();
    expect(screen.getByText(/Rig reads this PC's crashes itself, so it doesn't need 122325\.dmp/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask about them" }));
    await waitFor(() => expect(c.sent[0].at(-1)!.text).toMatch(/crash dumps/));
  });

  it("says which page a question is about, once, and lets it be taken off", async () => {
    const c = await open(new Says()) as Says;
    await go("safety");
    await go("chat");
    expect(await screen.findByText("About Safety")).toBeTruthy();
    send("Is this fine?");
    await screen.findByText("Answer to: Is this fine?");
    expect(c.sent[0].at(-1)!.context).toEqual([{ kind: "page", page: "safety", label: "Safety" }]);
    expect(screen.queryByText("About Safety")).toBeNull();
    await go("devices");
    await go("chat");
    fireEvent.click(await screen.findByRole("button", { name: "Don't ask about Devices" }));
    send("And this?");
    await screen.findByText("Answer to: And this?");
    expect(c.sent[1].at(-1)!.context).toBeUndefined();
  });

  it("brings back the last question with Up, and opens beside a page with Ctrl J", async () => {
    await open(new Says());
    send("Why is it loud?");
    await screen.findByText("Answer to: Why is it loud?");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(box().value).toBe("Why is it loud?");
    await go("logs");
    expect(screen.queryByRole("complementary", { name: "Ask" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "j", ctrlKey: true });
    expect(await screen.findByRole("complementary", { name: "Ask" })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "j", ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Ask" })).toBeNull());
  });
});

describe("a question already asked", { timeout: 20_000 }, () => {
  it("can be changed and sent again in place of what followed", async () => {
    const c = await open(new Says()) as Says;
    send("Why is it lod?");
    await screen.findByText("Answer to: Why is it lod?");
    send("Second");
    await screen.findByText("Answer to: Second");
    fireEvent.click(screen.getAllByRole("button", { name: "Change your question" })[0]);
    fireEvent.change(screen.getByRole("textbox", { name: "Your question" }), { target: { value: "Why is it loud?" } });
    expect(screen.getByText(/This replaces what came after it/)).toBeTruthy();
    fireEvent.click(within(document.querySelector<HTMLElement>(".you-edit")!).getByRole("button", { name: "Send" }));
    await screen.findByText("Answer to: Why is it loud?");
    expect(screen.queryByText("Second", { selector: ".bubble" })).toBeNull();
    expect(c.sent[2].map((m) => m.text)).toEqual(["Why is it loud?"]);
  });
});

describe("a finished download", { timeout: 30_000 }, () => {
  const kept = (url: string, what: string, after: string) => {
    const step = { kind: "native", op: { name: "download", url, what } } as const;
    const p = { id: "p", title: what, steps: [step], tier: 2, rows: [], status: "waiting" } as unknown as Proposal;
    render(<ChangeCards proposal={p} previews={[]} outcomes={[{ apply: { outcome: "applied", result: { before: "", after }, undo: { id: "u" } } } as unknown as StepOutcome]} pcName="Atlas" canApply onReviewFixes={() => {}} onDecline={() => {}} onCommandStep={() => {}} onSteps={() => {}} />);
    return within(document.querySelector<HTMLElement>(".dl-foot")!).getAllByRole("button").map((b) => b.textContent);
  };
  it("never offers to run an installer for a BIOS file, or for one with no program in it", () => {
    const by = "by Micro-Star International CO., LTD. SHA-256 5d2c7a9e41b0.";
    expect(kept("https://download.msi.com/bos_exe/mb/7B45vAC.zip", "New version for the Z370-A PRO", `9.1 MB. 2 signed files inside, ${by}`)).toEqual(["Delete the download", "Show me the steps"]);
    cleanup();
    expect(kept("https://dl.dell.com/FOLDER1/1/XPS_1.21.0.exe", "BIOS update for the XPS 15", `21 MB. Signed ${by}`)).toEqual(["Delete the download", "Show me the steps"]);
    cleanup();
    expect(kept("https://download.msi.com/dvr_exe/mb/profile.zip", "Colour profile", "1.2 MB. No signed files. SHA-256 5d2c7a9e41b0.")).toEqual(["Delete the download", "Ask what's in it"]);
    cleanup();
    expect(kept("https://download.msi.com/dvr_exe/mb/lan.exe", "Network driver", `21 MB. Signed ${by}`)).toEqual(["Delete the download", "Run the installer…"]);
  });

  it("opens its folder by the address it came from, and asks for the installer as a card of its own", async () => {
    const openDownload = vi.fn().mockResolvedValue(undefined);
    await open(new DemoClient(), { openDownload });
    send("Download the AMD chipset driver from MSI's page for my board");
    fireEvent.click(await screen.findByRole("button", { name: "Review" }, { timeout: 8000 }));
    const apply = screen.getByRole("button", { name: "Download" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    // The row that says how far it is has a layout of its own: no style of it may reach the rows of a finished card.
    const going = (await screen.findByRole("progressbar", { name: "Download" })).parentElement!.className;
    const rules = readFileSync(join(__dirname, "../src/styles/pages/chat.css"), "utf8");
    expect(rules).not.toMatch(new RegExp(`\\.${going}\\b`));
    fireEvent.click(await screen.findByRole("button", { name: "Open folder" }, { timeout: 8000 }));
    expect(openDownload).toHaveBeenCalledWith("https://download.msi.com/dvr_exe/mb/amd_chipset_am5.zip");
    expect(screen.queryByText(/Did it help/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run the installer…" }));
    expect(await screen.findByText("Runs an installer", { selector: ".chip" }, { timeout: 8000 })).toBeTruthy();
    // It's the red card: nothing runs until the word is typed.
    expect((screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
