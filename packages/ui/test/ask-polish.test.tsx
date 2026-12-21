// How Ask, its change cards, Changes and Safety read and move: values that keep their words whole, paths that wrap
// between folders, and cards that settle in rather than jump.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityStep, Proposal, StepOutcome } from "@rig/core";
import { DemoClient, demoApply, demoCards, demoNativeCards, demoProposal, demoUndo, type AnyDemoCard } from "@rig/core/demo";
import { ChangeCards, type ChangeCardsProps } from "../src/components/change";
import { Activity, Thinking } from "../src/pages/chat/Activity";
import { Answer } from "../src/pages/chat/Answer";
import { Settle } from "../src/components/change/Settle";

const { RigApp } = await import("../src/App");

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
/** Each rule's declarations in one stylesheet, with the at-rules it sits in. */
function rules(file: string) {
  const out: { sel: string; at: string; decls: Record<string, string> }[] = [];
  postcss.parse(readFileSync(join(stylesDir, file), "utf8")).walkRules((r) => {
    if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
    const at: string[] = [];
    for (let p: postcss.Node | undefined = r.parent; p; p = p.parent) if (p.type === "atrule") at.push((p as postcss.AtRule).params);
    out.push({ sel: r.selector, at: at.join(" "), decls: Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [(d as postcss.Declaration).prop, (d as postcss.Declaration).value])) });
  });
  return out;
}
/** The declarations every top-level rule for exactly this selector sets, later ones winning. */
const at = (file: string, sel: string, media = "") => Object.assign({}, ...rules(file).filter((r) => r.sel === sel && r.at === media).map((r) => r.decls)) as Record<string, string>;

const card = (key: string): AnyDemoCard => [...demoCards, ...demoNativeCards].find((c) => c.key === key)!;
function show(p: Proposal, more: Partial<ChangeCardsProps> = {}) {
  render(<ChangeCards proposal={p} previews={p.previews} pcName="Atlas" canApply onReviewFixes={vi.fn()} onDecline={vi.fn()} onCommandStep={vi.fn()} onSteps={vi.fn()} {...more} />);
}

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => cleanup());

describe("a change card's values and paths", () => {
  it("puts a settings file's place over its values in the glance, so True → False reads on one line", () => {
    // In the glance's first column the place took the row and squeezed the values to a letter a line.
    expect(at("components.css", ".cc-glance .cc-edit")["grid-template-columns"]).toBe("minmax(0, 1fr)");
    expect(at("components.css", ".cc-glance .cc-values")["grid-column"]).toBe("1");
    // Elsewhere the values keep room for a word each side of the arrow.
    expect(at("components.css", ".cc-edit")["grid-template-columns"]).toMatch(/minmax\(min\(100%, 10em\), 1fr\)$/);
    expect(at("components.css", ".cc-values")["overflow-wrap"]).not.toBe("anywhere");
  });

  it("wraps a path between its folders, not inside a name", () => {
    show(demoProposal(card("fileEdit")));
    const where = screen.getByText((_, el) => el?.tagName === "CODE" && /^C:\\Users\\Sam/.test(el.textContent ?? ""));
    // The words are all still there, with a place to break after each backslash.
    expect(where.textContent).toBe("C:\\Users\\Sam\\AppData\\Local\\Pal\\Saved\\Config\\Windows\\GameUserSettings.ini");
    expect(where.querySelectorAll("wbr").length).toBe(9);
    const place = within(screen.getByRole("list", { name: "What changes" })).getAllByRole("listitem")[0].querySelector("code")!;
    expect(place.textContent).toBe("/Script/Engine.GameUserSettings › bUseVSync:");
    expect(place.querySelectorAll("wbr").length).toBe(3);
    // Breaks come only where a <wbr> is, so "Windows" isn't split as "Win" and "dows".
    expect(at("components.css", ".cc-claim")["overflow-wrap"]).toBe("break-word");
    expect(at("components.css", ".cc-list code")["overflow-wrap"]).toBe("break-word");
  });
});

describe("a card's buttons on a phone", () => {
  it("keeps Ask's bar to its finger-tall buttons on a phone, so the first message sits higher", () => {
    expect(at("pages/chat.css", ".chat-bar", "(max-width: 760px)").padding).toBe("4px var(--page-pad)");
  });

  it("puts the foot's words on their own line and its buttons side by side on every card, Rig's fixes too", () => {
    // Only command cards had this, so the startup apps card put "Not now" beside its words and Review alone under them.
    expect(at("pages/chat.css", ".proposal-foot .faint", "(max-width: 760px)")["flex-basis"]).toBe("100%");
    expect(at("pages/chat.css", ".proposal-foot .btn", "(max-width: 760px)").flex).toBe("1");
  });
});

const steps = (n: number): ActivityStep[] => Array.from({ length: n }, (_, i) => ({ text: `Step ${i + 1}`, at: 0 }));
describe("what Rig is doing, step by step", () => {
  afterEach(() => { delete document.documentElement.dataset.motion; });
  const wait = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

  it("folds the steps up under What Rig did when the answer starts, instead of dropping them in one frame", async () => {
    const all = steps(3);
    const { rerender, container } = render(<Activity id="a" steps={all} live written={0} />);
    rerender(<Activity id="a" steps={all} live written={12} />);
    expect(screen.getByText("What Rig did: 3 steps")).toBeTruthy();
    const fold = container.querySelector(".activity-fold")!;
    expect(fold.getAttribute("aria-hidden")).toBe("true");
    expect([...fold.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Step 1", "Step 2", "Step 3"]);
    expect(at("pages/chat.css", ".activity-fold").animation).toMatch(/^activity-fold 200ms/);
    await wait(260);
    expect(container.querySelector(".activity-fold")).toBeNull();
  });

  it("drops them at once with motion turned off", () => {
    document.documentElement.dataset.motion = "reduce";
    const all = steps(3);
    const { rerender, container } = render(<Activity id="a" steps={all} live written={0} />);
    rerender(<Activity id="a" steps={all} live written={12} />);
    expect(container.querySelector(".activity-fold")).toBeNull();
  });

  it("fades a step in once as it arrives, not again as it turns done", () => {
    const all = steps(7);
    const { rerender, container } = render(<Activity id="a" steps={all.slice(0, 6)} live written={0} />);
    const rows = () => [...container.querySelectorAll("li")];
    const was = rows();
    expect(was.map((li) => li.textContent)).toEqual(["Step 2", "Step 3", "Step 4", "Step 5", "Step 6"]);
    rerender(<Activity id="a" steps={all} live written={0} />);
    const now = rows();
    expect(now.map((li) => li.textContent)).toEqual(["Step 3", "Step 4", "Step 5", "Step 6", "Step 7"]);
    // The step that was going on keeps its row, so nothing about it fades; only Step 7 is a new row.
    expect(now.slice(0, 4)).toEqual(was.slice(1));
    expect(was).not.toContain(now[4]);
    expect(now[4].className).toBe("now");
    // The fade belongs to a row arriving, whatever its state, not to a row turning done.
    expect(at("pages/chat.css", ".activity.working li").animation).toMatch(/^activity-in .*backwards$/);
    expect(rules("pages/chat.css").some((r) => r.sel.includes(":not(.now)") && r.decls.animation)).toBe(false);
  });
});

describe("an answer as it streams in", () => {
  const words = (c: HTMLElement) => [...c.querySelectorAll(".word")];

  it("fades in only the words that just came, leaving the ones already there as they were", () => {
    const { container, rerender } = render(<div className="msg claude"><div className="body"><Answer live text="Your fans are **quiet" /></div></div>);
    const before = words(container);
    expect(before.map((w) => w.textContent)).toEqual(["Your ", "fans ", "are ", "quiet"]);
    rerender(<div className="msg claude"><div className="body"><Answer live text={"Your fans are **quiet** now.\n\n- Case fan 1"} /></div></div>);
    const after = words(container);
    expect(after.map((w) => w.textContent)).toEqual(["Your ", "fans ", "are ", "quiet", " ", "now.", "Case ", "fan ", "1"]);
    // The same elements, so they don't fade a second time; a half-written word grows in its own span.
    expect(after.slice(0, 4)).toEqual(before);
    expect(container.querySelector("strong")?.textContent).toBe("quiet");
  });

  it("is plain text once the answer is done", () => {
    const { container } = render(<Answer text="Your fans are **quiet** now." />);
    expect(words(container)).toHaveLength(0);
    expect(container.textContent).toBe("Your fans are quiet now.");
  });
});

describe("while Rig thinks", () => {

  it("says Thinking with a light passing over it, not bouncing dots", () => {
    const { container } = render(<Thinking id="t1" />);
    const line = container.querySelector(".thinking")!;
    expect(line.textContent).toBe("Thinking");
    expect(line.querySelector(".shimmer")?.textContent).toBe("Thinking");
    expect(at("components.css", ".shimmer").animation).toBe("shimmer 2.4s linear infinite");
  });

  it("is plain grey words with less motion asked for", () => {
    expect(at("components.css", ".shimmer", "(prefers-reduced-motion: reduce)").animation).toBe("none");
    expect(at("components.css", ':root[data-motion="reduce"] .shimmer').background).toBe("none");
  });

  it("counts the seconds once a wait is long enough to wonder about, and keeps counting through the steps", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const { unmount, container: was } = render(<Thinking id="t2" />);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(was.querySelector(".thinking")!.textContent).toBe("Thinking");
    act(() => { vi.advanceTimersByTime(2000); });
    expect(was.querySelector(".thinking")!.textContent).toBe("Thinking4s");
    // The first step takes over from Thinking, and the clock carries on beside the step that's going on.
    unmount();
    const all = steps(2);
    const { rerender, container } = render(<Activity id="t2" steps={all} live written={0} />);
    act(() => { vi.advanceTimersByTime(1000); });
    const now = container.querySelector("li.now")!;
    expect(now.querySelector(".shimmer")?.textContent).toBe("Step 2");
    expect(now.querySelector(".activity-time")?.textContent).toBe("5s");
    expect(container.querySelector("li:not(.now) .shimmer, li:not(.now) .activity-time")).toBeNull();
    // Once words come, the answer shows Rig is on it: no more clock.
    rerender(<Activity id="t2" steps={all} live written={12} />);
    expect(container.querySelector(".activity-time")).toBeNull();
  });
});

/** Opens Ask on the demo PC, with its example conversation on screen. */
async function openAsk(c = new DemoClient()) {
  location.hash = "";
  render(<RigApp client={c} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("textbox", { name: "Message" });
  return c;
}
async function send(text: string) {
  const box = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
}
const go = (route: string) => act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });

describe("messages arriving in Ask", () => {
  it("settles in a question just sent and Rig's answer, and leaves what was already there still", async () => {
    const c = new DemoClient();
    c.chat = async (_pc, history, on) => { on({ type: "text", text: `Answer to: ${history[history.length - 1].text}` }); on({ type: "done" }); };
    await openAsk(c);
    // The example conversation was there when Ask opened: nothing in it moves.
    expect(document.querySelectorAll(".thread .msg").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".msg.is-new")).toHaveLength(0);
    await send("Why is it loud?");
    await screen.findByText("Answer to: Why is it loud?");
    const fresh = [...document.querySelectorAll(".msg.is-new")];
    expect(fresh.map((m) => m.classList.contains("you") ? "you" : "rig")).toEqual(["you", "rig"]);
    expect(fresh[0].textContent).toBe("Why is it loud?");
    // Back on Ask later, the same messages are read, not watched arriving.
    await go("overview");
    await go("chat");
    await screen.findByText("Answer to: Why is it loud?");
    expect(document.querySelectorAll(".msg.is-new")).toHaveLength(0);
  });

  it("fades each new paragraph in as Rig writes it, then brings the next questions in one after another", async () => {
    const c = new DemoClient();
    c.chat = async (_pc, history, on) => { on({ type: "text", text: `Answer to: ${history[history.length - 1].text}` }); on({ type: "done" }); };
    await openAsk(c);
    await send("Why is it loud?");
    await screen.findByText("Answer to: Why is it loud?");
    const next = within(screen.getByLabelText("Ask next")).getAllByRole("button");
    expect(next.map((b) => b.style.getPropertyValue("--i"))).toEqual(next.map((_, i) => String(i)));
    expect(at("pages/chat.css", ".followups button").animation).toBe("msg-in 200ms var(--ease-out) calc(var(--i, 0) * 40ms) backwards");
    // Words are read as they come, so a word only fades, out of a slight blur, with no rise.
    expect(at("pages/chat.css", ".msg.claude .body .word").animation).toBe("word-in 240ms var(--ease-out)");
    expect(at("pages/chat.css", ".msg.claude .body .word", "(prefers-reduced-motion: reduce)")["animation-name"]).toBe("card-swap");
  });

  it("rises from below, the question from its corner, and only fades with less motion asked for", () => {
    expect(at("pages/chat.css", ".thread > .msg.is-new").animation).toMatch(/^msg-in \d+ms var\(--ease-out\) backwards$/);
    expect(at("pages/chat.css", ".thread > .msg.you.is-new")["transform-origin"]).toBe("bottom right");
    expect(at("pages/chat.css", ".msg.is-new .body > :is(.proposal, .step-cards, .settle)").animation).toMatch(/^msg-in/);
    const reduce = at("pages/chat.css", ".thread > .msg.is-new, .msg.is-new .body > :is(.proposal, .step-cards, .settle), .followups button", "(prefers-reduced-motion: reduce)");
    expect(reduce["animation-name"]).toBe("card-swap");
  });
});

describe("going back to the newest message", () => {
  const page = document.scrollingElement ?? document.documentElement;
  let top = 0;
  let tall = 3000;
  beforeEach(() => {
    top = 0;
    tall = 3000;
    Object.defineProperty(page, "scrollHeight", { configurable: true, get: () => tall });
    Object.defineProperty(page, "clientHeight", { configurable: true, get: () => 800 });
    Object.defineProperty(page, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = v; } });
    (page as unknown as { scrollTo: unknown }).scrollTo = vi.fn((o: ScrollToOptions) => { top = o.top ?? top; });
  });
  afterEach(() => {
    for (const k of ["scrollHeight", "clientHeight", "scrollTop"]) delete (page as unknown as Record<string, unknown>)[k];
    delete (page as unknown as { scrollTo?: unknown }).scrollTo;
  });
  const scrollTo = (at: number) => act(() => { top = at; window.dispatchEvent(new Event("scroll")); });
  const jump = () => document.querySelector<HTMLButtonElement>(".chat-jump")!;

  it("offers a button once the person scrolls up, with a dot when Rig writes more, and takes them back down", async () => {
    let go!: () => void;
    const c = new DemoClient();
    c.chat = async (_pc, _h, on) => { on({ type: "text", text: "Your fans " }); await new Promise<void>((r) => { go = r; }); on({ type: "text", text: "are quiet." }); on({ type: "done" }); };
    await openAsk(c);
    await scrollTo(2200);
    expect(jump().getAttribute("aria-hidden")).toBe("true");
    expect(jump().tabIndex).toBe(-1);
    await send("Is it loud?");
    await screen.findByText("Your");
    // Reading higher up while Rig writes.
    await scrollTo(400);
    expect(screen.getByRole("button", { name: "Go to the newest message" })).toBe(jump());
    expect(jump().className).toContain("is-shown");
    tall = 3400;
    await act(async () => go());
    expect(screen.getByRole("button", { name: "Go to the newest message, Rig wrote more" }).className).toContain("has-new");
    fireEvent.click(jump());
    expect(page.scrollTo).toHaveBeenCalledWith({ top: 3400, behavior: "smooth" });
    await scrollTo(2600);
    expect(jump().getAttribute("aria-hidden")).toBe("true");
    expect(jump().className).not.toContain("has-new");
  });

  it("shows the dot when the last of the answer lands as Rig finishes", async () => {
    let go!: () => void;
    const c = new DemoClient();
    c.chat = async (_pc, _h, on) => { on({ type: "text", text: "Clean the filters." }); await new Promise<void>((r) => { go = r; }); on({ type: "done" }); };
    await openAsk(c);
    await send("Why is it loud?");
    await screen.findByText("filters.", { exact: false });
    await scrollTo(400);
    expect(jump().className).not.toContain("has-new");
    tall = 3400;
    await act(async () => go());
    expect(jump().className).toContain("has-new");
  });

  it("stays at the newest words after the button, even when the question is far above", async () => {
    let go!: () => void;
    const c = new DemoClient();
    c.chat = async (_pc, _h, on) => { on({ type: "text", text: "A long answer " }); await new Promise<void>((r) => { go = r; }); on({ type: "text", text: "goes on." }); on({ type: "done" }); };
    await openAsk(c);
    const pin = vi.spyOn(Element.prototype, "scrollIntoView");
    try {
      await send("Tell me everything");
      await screen.findByText("long");
      await scrollTo(400);
      fireEvent.click(jump());
      pin.mockClear();
      // The page glides down, and passes through spots that read like the person scrolling.
      await scrollTo(1200);
      await act(async () => go());
      // The message box can still be brought into view as the question goes out; the question itself isn't.
      expect(pin.mock.contexts.filter((el) => (el as Element).matches(".msg.you"))).toEqual([]);
      expect(top).toBe(3000);
    } finally { pin.mockRestore(); }
  });

  it("hands the keyboard on to the message box once the button has done its job", async () => {
    await openAsk();
    await scrollTo(400);
    jump().focus();
    fireEvent.click(jump(), { detail: 0 });
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
  });

  it("jumps rather than glides with motion turned off", async () => {
    await openAsk();
    document.documentElement.dataset.motion = "reduce";
    try {
      await scrollTo(400);
      fireEvent.click(screen.getByRole("button", { name: "Go to the newest message" }));
      expect(page.scrollTo).toHaveBeenCalledWith({ top: 3000, behavior: "auto" });
    } finally { delete document.documentElement.dataset.motion; }
  });
});

describe("a change card changing size", () => {
  let watched: (() => void) | null = null;
  let animate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { watched = f; } observe() {} disconnect() {} });
    animate = vi.fn(() => ({ cancel() {}, onfinish: null }));
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
  });
  afterEach(() => { vi.unstubAllGlobals(); delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate; delete document.documentElement.dataset.motion; });

  const grow = (inner: HTMLElement, h: number) => { Object.defineProperty(inner, "offsetHeight", { configurable: true, value: h }); act(() => watched!()); };

  it("eases from its old height to its new one, as Review becomes Applied or the scripts open", () => {
    const { container } = render(<Settle><section>Card</section></Settle>);
    const outer = container.querySelector<HTMLElement>(".settle")!;
    const inner = outer.firstElementChild as HTMLElement;
    grow(inner, 0);
    animate.mockClear();
    grow(inner, 525);
    expect(animate).toHaveBeenCalledWith([{ height: "0px" }, { height: "525px" }], expect.objectContaining({ duration: 260 }));
    expect(outer.classList.contains("is-settling")).toBe(true);
  });

  it("jumps straight there with motion turned off", () => {
    document.documentElement.dataset.motion = "reduce";
    const { container } = render(<Settle><section>Card</section></Settle>);
    grow(container.querySelector<HTMLElement>(".settle > div")!, 400);
    expect(animate).not.toHaveBeenCalled();
  });

  it("keeps each card's place across a fresh read, so it can ease between the two", () => {
    const p = demoProposal(card("registry"));
    const { rerender } = render(<ChangeCards proposal={p} previews={[]} pcName="Atlas" canApply onReviewFixes={vi.fn()} onDecline={vi.fn()} onCommandStep={vi.fn()} onSteps={vi.fn()} />);
    const place = screen.getByRole("region", { name: "Changes a registry value" }).closest(".settle");
    expect(place).toBeTruthy();
    expect(screen.getByRole("button", { name: "Read current settings" })).toBeTruthy();
    rerender(<ChangeCards proposal={p} previews={p.previews} pcName="Atlas" canApply onReviewFixes={vi.fn()} onDecline={vi.fn()} onCommandStep={vi.fn()} onSteps={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Show what runs" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Changes a registry value" }).closest(".settle")).toBe(place);
  });
});

describe("reviewing a change in Ask", () => {
  afterEach(() => { vi.restoreAllMocks(); document.querySelector(".chat-dock")?.remove(); });
  const settled = () => act(() => new Promise<void>((r) => { setTimeout(r, 300); }));

  it("brings Back and Apply up above the message box once the scripts have opened", async () => {
    const dock = document.body.appendChild(Object.assign(document.createElement("div"), { className: "chat-dock" }));
    vi.spyOn(dock, "getBoundingClientRect").mockReturnValue({ top: 760 } as DOMRect);
    const scroll = vi.fn();
    window.scrollBy = scroll as typeof window.scrollBy;
    const p = demoProposal(card("registry"));
    show(p);
    fireEvent.click(screen.getByRole("button", { name: "Show what runs" }));
    const foot = screen.getByRole("group", { name: "Apply this change?" });
    // The card grew under the box: its foot ends 140px below the box's top.
    vi.spyOn(foot, "getBoundingClientRect").mockReturnValue({ bottom: 900 } as DOMRect);
    expect(scroll).not.toHaveBeenCalled();
    await settled();
    expect(scroll).toHaveBeenCalledWith({ top: 156, behavior: "smooth" });
  });

  it("leaves the page where it is when Apply is already in view", async () => {
    const scroll = vi.fn();
    window.scrollBy = scroll as typeof window.scrollBy;
    show(demoProposal(card("registry")));
    fireEvent.click(screen.getByRole("button", { name: "Show what runs" }));
    vi.spyOn(screen.getByRole("group", { name: "Apply this change?" }), "getBoundingClientRect").mockReturnValue({ bottom: 300 } as DOMRect);
    await settled();
    expect(scroll).not.toHaveBeenCalled();
  });
});

describe("from the empty page to a conversation", () => {
  const wait = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
  async function emptyAsk() {
    const c = new DemoClient();
    const asked: string[] = [];
    c.chat = async (_pc, history, on) => { asked.push(history[history.length - 1].text); on({ type: "text", text: "Here's why." }); on({ type: "done" }); };
    await openAsk(c);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    const starter = within(screen.getByRole("list", { name: "Questions to start with" })).getByRole("button", { name: /Why is Atlas loud\?/ });
    return { asked, starter };
  }

  it("lets the greeting fade before a pressed starter's question goes out", async () => {
    const { asked, starter } = await emptyAsk();
    fireEvent.click(starter, { detail: 1 });
    expect(document.querySelector(".chat-page")!.classList.contains("is-leaving")).toBe(true);
    expect(screen.getByRole("heading", { name: /What's going on with Atlas\?/ })).toBeTruthy();
    expect(asked).toEqual([]);
    await wait(160);
    await screen.findByText("Here's why.");
    expect(asked).toEqual(["Why is Atlas loud?"]);
    expect(document.querySelector(".chat-page")!.classList.contains("is-leaving")).toBe(false);
    expect(at("pages/chat.css", ".chat-page.is-leaving :is(.chat-hello, .starters)").opacity).toBe("0");
  });

  it("asks at once from the keyboard", async () => {
    const { asked, starter } = await emptyAsk();
    fireEvent.click(starter, { detail: 0 });
    await screen.findByText("Here's why.");
    expect(asked).toEqual(["Why is Atlas loud?"]);
  });

  it("gives under the press", () => {
    expect(at("pages/chat.css", ".starter:not(:disabled):active").transform).toBe("scale(.985)");
  });
});

describe("Past chats from the keyboard", () => {
  it("moves between chats with the arrow keys, reaches a chat's bin with Right, and asks before deleting with Delete", async () => {
    await openAsk();
    fireEvent.click(screen.getByRole("button", { name: "Past chats" }));
    const list = within(screen.getByRole("dialog", { name: "Past chats" }));
    const rows = () => list.getAllByRole("button").filter((b) => b.classList.contains("past-open"));
    expect(document.activeElement).toBe(rows()[0]);
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    press("ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    press("End");
    expect(document.activeElement).toBe(rows()[3]);
    press("ArrowDown");
    expect(document.activeElement).toBe(rows()[0]);
    press("ArrowUp");
    expect(document.activeElement).toBe(rows()[3]);
    // Tab reaches only the chat in focus and its bin, not every bin in the list.
    const tabbable = list.getAllByRole("button").filter((b) => b.tabIndex === 0);
    expect(tabbable).toEqual([rows()[3], rows()[3].nextElementSibling]);
    press("ArrowRight");
    expect(document.activeElement).toBe(list.getByRole("button", { name: "Delete “Windows says a hardware error was corrected. Should I worry?”" }));
    press("ArrowLeft");
    expect(document.activeElement).toBe(rows()[3]);
    press("Delete");
    expect(list.getByRole("group", { name: "Delete “Windows says a hardware error was corrected. Should I worry?”?" })).toBeTruthy();
    expect(document.activeElement).toBe(list.getByRole("button", { name: "Keep" }));
  });
});

describe("Changes as a change comes in", { timeout: 20000 }, () => {
  it("lights up a change just approved, and none of the ones already there", async () => {
    location.hash = "changes";
    render(<RigApp client={new DemoClient()} />);
    const name = "Review: LG 27GP850 runs at 60 Hz but can do 165 Hz";
    await screen.findByRole("button", { name });
    expect(document.querySelectorAll(".ch-log .row").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".ch-log .row-new")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    const undo = await screen.findByRole("button", { name: "Undo: Set LG 27GP850 to 165 Hz" }, { timeout: 3000 });
    expect([...document.querySelectorAll(".ch-log .row-new")]).toEqual([undo.closest(".row")]);
  });

  it("eases Details open and shut, and fills or empties a row's dot on Undo and Redo", () => {
    expect(at("rows.css", ".row-more").transition).toMatch(/^height 220ms/);
    expect(at("rows.css", ".row-more")["interpolate-size"]).toBe("allow-keywords");
    expect(at("rows.css", ".row-more[hidden]").height).toBe("0");
    expect(at("rows.css", ".rows.timeline > .row::before").transition).toMatch(/^background-color 160ms/);
  });
});

describe("an applied change card", () => {
  const done = (key: string, undo = false): StepOutcome => ({ apply: demoApply(card(key)), undo: undo ? demoUndo(card(key)) : undefined });
  const readBack = () => document.querySelector(".cc-readback");

  it("leads with what Rig read back: the value that changed, before and after", () => {
    show(demoProposal(card("registry")), { outcomes: [done("registry")] });
    expect(readBack()!.textContent).toBe("Rig read it backShowSecondsInSystemClock0→ changed to 1");
    // It comes before Claude's sentence, right under the title.
    expect(readBack()!.previousElementSibling!.className).toBe("proposal-head");
    expect(at("pages/chat.css", ".msg.is-new .cc-check path").animation).toMatch(/^tick-draw 260ms/);
  });

  it("names a settings file's value by its own name, and says how many changed", () => {
    show(demoProposal(card("fileEdit")), { outcomes: [done("fileEdit")] });
    expect(readBack()!.textContent).toBe("Rig read it back (1 of 2)bUseVSyncTrue→ changed to False");
  });

  it("offers Undo in ink as the card's action, and marks Undone with a grey dot, not Applied's green", () => {
    show(demoProposal(card("registry")), { outcomes: [done("registry")] });
    // A grey ghost Undo read as a bare word; ink says it's the thing to press here.
    expect(screen.getByRole("button", { name: "Undo" }).className).toBe("btn sm");
    cleanup();
    show(demoProposal(card("registry")), { outcomes: [done("registry", true)] });
    expect(screen.getByText("Undone").className).toBe("chip quiet");
    expect(at("components.css", ".chip.quiet::before").background).toBe("var(--text-3)");
  });

  it("says nothing of it once the change is undone", () => {
    show(demoProposal(card("registry")), { outcomes: [done("registry", true)] });
    expect(screen.getByText("Undone")).toBeTruthy();
    expect(readBack()).toBeNull();
  });
});

describe("My PC's Safety tab", () => {
  it("marks each row with its state's dot, and asks about all four with the chat's mark, in ink", async () => {
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    const rows = within(await screen.findByRole("list", { name: "Safe and up to date" })).getAllByRole("listitem");
    // Atlas backs nothing up: the Backup row was read and has nothing set up, so its dot is a ring.
    expect(rows.map((r) => r.className)).toEqual(["row", "row", "row", "row mark-hollow"]);
    expect(within(rows[3]).getByText("Nothing set up:")).toBeTruthy();
    // Every row looked the same: now each draws a dot, green when fine, terracotta for a look, a ring when not read.
    expect(at("pages/manuals.css", ".safety .rows > .row::before").background).toBe("var(--good-mark)");
    expect(at("pages/manuals.css", ".safety .rows > .row.mark-look::before").background).toBe("var(--look)");
    expect(at("pages/manuals.css", ".safety .rows > .row.mark-hollow::before").border).toBe("1.5px solid var(--text-3)");
    const ask = screen.getByRole("button", { name: "Ask Rig about these" });
    expect(ask.className).toBe("btn sm safety-ask");
    expect(ask.querySelector("svg")).toBeTruthy();
  });
});

describe("copying an answer", () => {
  let writeText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });
  afterEach(() => { Reflect.deleteProperty(navigator, "clipboard"); });

  it("puts a quiet Copy under a finished answer that copies its plain words, then shows a tick for a moment", async () => {
    let go!: () => void;
    const gate = new Promise<void>((r) => { go = r; });
    const c = new DemoClient();
    c.chat = async (_pc, _h, on) => {
      on({ type: "text", text: "Your fans are **quiet**.\n\n- Check `CPU_FAN`\n- Clean the *front* filter" });
      await gate;
      on({ type: "done" });
    };
    await openAsk(c);
    const copies = () => document.querySelectorAll(".thread .msg-copy").length;
    const before = copies();
    await send("Is it loud?");
    await waitFor(() => expect([...document.querySelectorAll(".thread .msg.claude")].pop()!.textContent).toMatch(/Your fans are quiet/));
    // Not while Rig is still writing it.
    expect(copies()).toBe(before);
    await act(async () => go());
    await waitFor(() => expect(copies()).toBe(before + 1));
    const last = [...document.querySelectorAll<HTMLElement>(".thread .msg.claude")].pop()!;
    expect(last.classList.contains("is-last")).toBe(true);
    const copy = within(last).getByRole("button", { name: "Copy Rig's answer" });
    await act(async () => { fireEvent.click(copy); });
    expect(writeText).toHaveBeenCalledWith("Your fans are quiet.\n\n- Check CPU_FAN\n- Clean the front filter");
    expect(copy.dataset.said).toBe("copied");
    expect(copy.getAttribute("aria-label")).toBeNull();
    expect(copy.textContent).toBe("Copied");
    expect(copy.querySelector(".copy-tick")).toBeTruthy();
  });

  it("copies the steps and each maker's link with its address, and shows the maker's site beside each link", async () => {
    const support = "https://www.msi.com/Motherboard/Z370-A-PRO/support";
    const c = new DemoClient();
    c.chat = async (_pc, _h, on) => {
      on({ type: "text", text: "MSI lists the driver on its support page." });
      on({ type: "steps", steps: ["Open MSI's page.", "Download the Intel RST driver."], links: [{ label: "Z370-A PRO drivers", url: support }, { label: "Elsewhere", url: "https://evil.example/x.zip" }] });
      on({ type: "done" });
    };
    await openAsk(c);
    await send("Where's the RST driver?");
    const link = await screen.findByRole("link", { name: /Z370-A PRO drivers/ });
    expect(link.closest("li")!.textContent).toContain("www.msi.com");
    expect(screen.queryByRole("link", { name: /Elsewhere/ })).toBeNull();
    const last = [...document.querySelectorAll<HTMLElement>(".thread .msg.claude")].pop()!;
    await act(async () => { fireEvent.click(within(last).getByRole("button", { name: "Copy Rig's answer" })); });
    expect(writeText).toHaveBeenCalledWith(`MSI lists the driver on its support page.\n\n1. Open MSI's page.\n2. Download the Intel RST driver.\n\nZ370-A PRO drivers: ${support}`);
  });

  it("is faint until the answer is pointed at, only where there's a pointer, and never on the newest", () => {
    const hover = "(hover: hover) and (pointer: fine)";
    expect(at("pages/chat.css", ".msg.claude:not(.is-last, :hover, :focus-within) .msg-copy:not([data-said])", hover).opacity).toBe(".4");
    expect(rules("pages/chat.css").some((r) => r.sel.includes(".msg-copy") && r.decls.opacity && r.at !== hover)).toBe(false);
    // The tick cross-fades with the copy icon, without the scale with less motion asked for.
    expect(at("pages/ai.css", '.copy-icon[data-said="copied"] .copy-icons > .copy-tick').opacity).toBe("1");
    expect(at("pages/ai.css", ".copy-icons > svg, .copy-icon .copy-icons > svg", "(prefers-reduced-motion: reduce)").scale).toBe("1");
  });
});

describe("how long Rig worked", () => {
  const kept = (n: number) => steps(n);
  const summary = (worked?: number, n = 5) => {
    const { container, unmount } = render(<Activity id="w" steps={kept(n)} live={false} written={10} worked={worked} />);
    const text = container.querySelector("summary")!.textContent;
    unmount();
    return text;
  };

  it("says how long Rig worked and how many steps it took, once the answer is done", () => {
    expect(summary(12_000)).toBe("Worked for 12s, 5 steps");
    expect(summary(65_000, 1)).toBe("Worked for 1m 5s, 1 step");
    expect(summary(120_000, 2)).toBe("Worked for 2m, 2 steps");
    expect(summary(300, 2)).toBe("Worked for under a second, 2 steps");
  });

  it("gives only the steps for an answer from before Rig kept the time", () => {
    expect(summary(undefined, 2)).toBe("What Rig did: 2 steps");
  });

  it("keeps the time from the question going out to the answer's end", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const c = new DemoClient();
      c.chat = async (_pc, _h, on) => {
        on({ type: "activity", text: "Reading your fan curve" });
        vi.setSystemTime(Date.now() + 12_400);
        on({ type: "text", text: "It's fine." });
        on({ type: "done" });
      };
      await openAsk(c);
      await send("Is it loud?");
      expect(await screen.findByText("Worked for 12s, 1 step")).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });
});

describe("Escape while Rig answers", () => {
  async function answering() {
    const c = new DemoClient();
    c.chat = (_pc, _h, on, signal) => new Promise<void>((done) => {
      on({ type: "text", text: "Looking into it" });
      signal?.addEventListener("abort", () => done());
    });
    await openAsk(c);
    await send("Why is it loud?");
    await screen.findByRole("button", { name: "Stop answering" });
  }

  it("stops Rig from the message box, as Stop does", async () => {
    await answering();
    expect(screen.getByRole("button", { name: "Stop answering" }).title).toBe("Stop answering (Esc)");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Escape" });
    await screen.findByRole("button", { name: "Send" });
    expect(screen.getByText("Looking into it")).toBeTruthy();
  });

  it("stops Rig with the keyboard on nothing in particular", async () => {
    await answering();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await screen.findByRole("button", { name: "Send" });
  });

  it("leaves Rig answering when Escape is for a dialog that's open, or was already used", async () => {
    await answering();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Stop answering" })).toBeTruthy();
    // Escape used by something else on the page doesn't stop Rig either.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    (document.activeElement as HTMLElement | null)?.blur();
    const used = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    used.preventDefault();
    document.body.dispatchEvent(used);
    expect(screen.getByRole("button", { name: "Stop answering" })).toBeTruthy();
  });
});

describe("the line joining Rig's steps", () => {
  it("joins each step's mark to the next with a faint hairline", () => {
    const line = at("pages/chat.css", ".activity-list li:not(:last-child)::after");
    expect(line.width).toBe("1px");
    expect(line.background).toBe("var(--line)");
    expect(line["transform-origin"]).toBe("top");
    expect(at("pages/chat.css", ".activity-list li").position).toBe("relative");
  });

  it("draws down to a new step while Rig works, and just shows on a finished record or with less motion", () => {
    const all = steps(3);
    const { container, rerender } = render(<Activity id="l" steps={all} live written={0} />);
    expect(container.querySelector(".activity-list")!.classList.contains("live")).toBe(true);
    rerender(<Activity id="l" steps={all} live={false} written={12} worked={4000} />);
    expect(container.querySelector("details .activity-list")!.classList.contains("live")).toBe(false);
    expect(at("pages/chat.css", ".activity-list.live li:not(:last-child)::after").animation).toMatch(/^activity-line 240ms var\(--ease-out\)$/);
    const reduce = rules("pages/chat.css").find((r) => r.at === "(prefers-reduced-motion: reduce)" && r.sel.includes(".activity-list.live li:not(:last-child)::after"));
    expect(reduce?.decls.animation).toBe("none");
  });
});
