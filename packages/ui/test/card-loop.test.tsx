// What a change card came to goes back to Rig's AI by itself once it has settled, and the answer comes in under it: once
// a card, after the person's own question, and never for a card that had settled before this chat was opened.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient, DemoScreen, demoCards, demoNativeCards, demoProposal } from "@rig/core/demo";
import { ComputerGate, MemoryStore, PERMISSIONS_KEY, fixSteps, kvChats, memoryKV, newPlan, type ApplyReply, type ChatEvent, type ChatMessage, type Plan, type Proposal } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));

const { AppProvider, useActions, useData, useUI } = await import("../src/state");
const { Chat } = await import("../src/pages/Chat");

const PC = "demo-atlas";
const DONE = "Rig told Claude the change is done", ERROR = "Rig sent Claude the error";
const one = (key: string, id = key) => ({ ...demoProposal([...demoCards, ...demoNativeCards].find((c) => c.key === key)!, id), by: "chat" as const });
/** One card whose steps are these demo cards', in order. */
const steps = (...keys: string[]): Proposal => {
  const all = keys.map((k) => one(k));
  return { ...all[0], id: "card", title: "A few changes", steps: all.flatMap((p) => p.steps), previews: all.flatMap((p) => p.previews ?? []) };
};
/** A change that ran into an error, as the helper answers it once it put everything back. */
const broke = (why: string): ApplyReply => ({ outcome: "rolledBack", result: { before: "0", after: "0", touches: [], output: "", alsoChanged: [] }, sentinels: [], error: why });
const gameMode = (enabled: boolean) => fixSteps([{ kind: "windows.gameMode", enabled }])[0];
const withCard = (proposal: Proposal): ChatMessage[] => [
  { id: "q", from: "you", text: "Can you fix it?" },
  { id: "card-msg", from: "rig", text: "This should help.", proposal },
];

type Answer = (say: (e: ChatEvent) => void) => void | Promise<void>;
/** Opens on a chat with one card, and answers each question with the next of `answers`, keeping what it was sent. */
class Loop extends DemoClient {
  sent: ChatMessage[][] = [];
  constructor(private open: ChatMessage[], private answers: Answer[] = []) { super(); }
  override conversation(id: string) { return id === PC ? this.open : []; }
  override async chat(_id: string, history: ChatMessage[], onEvent: (e: ChatEvent) => void) {
    this.sent.push(history);
    await new Promise((r) => setTimeout(r, 5));
    await (this.answers.shift() ?? ((say) => say({ type: "text", text: `Answer ${this.sent.length}.` })))(onEvent);
    onEvent({ type: "done" });
  }
  /** The newest message of each ask: the card's result, or the person's words. */
  get asks() { return this.sent.map((h) => h[h.length - 1]); }
}

let actions!: ReturnType<typeof useActions>;
let chat!: ChatMessage[];
let toast: string | undefined;
function Probe() { actions = useActions(); chat = useData("chat").chat; toast = useUI().toast?.msg; return null; }

async function open(client: DemoClient, host = {}) {
  render(<AppProvider client={client} host={host} fallback={(t) => <p>{t}</p>}><Probe /><Chat /></AppProvider>);
  await screen.findByRole("textbox", { name: "Message" });
}
const press = (index: number, what: "read" | "apply" | "undo", id = "card") => act(() => actions.commandStep(id, index, what));
/** Gives anything that would be sent the time to go. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
/** An answer that waits for the test to let it end. */
const held = (text: string) => { let end!: () => void; const wait = new Promise<void>((r) => { end = r; }); return { end: () => act(async () => { end(); await wait; }), answer: (async (say) => { say({ type: "text", text }); await wait; }) as Answer }; };

beforeEach(() => { location.hash = "#chat"; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = 1; });

describe("a card that settled", () => {
  it("tells Claude it's done, in one line that isn't the person's, and the answer comes in under it", async () => {
    const client = new Loop(withCard(steps("registry")));
    await open(client);
    await press(0, "apply");
    const line = await screen.findByText(DONE);
    const answer = await screen.findByText("Answer 1.");
    expect(line.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.closest(".msg")).toBeNull();
    expect(screen.getAllByText("You asked:")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Change your question" })).toHaveLength(1);
    await settle();
    expect(client.sent).toHaveLength(1);
    expect(client.asks[0].report).toMatchObject({ messageId: "card-msg", end: "done" });
  });

  it("sends Claude the error, and the card it answers with waits for a press in Auto too", async () => {
    const store = new MemoryStore();
    await store.set(PERMISSIONS_KEY, { mode: "auto", grants: [] });
    class Auto extends Loop { override readonly computer = new ComputerGate({ helper: new DemoScreen(), store }); }
    const client = new Auto(withCard(steps("registry")), [(say) => { say({ type: "text", text: "Here's another way." }); say({ type: "proposal", proposal: one("gpu", "again") }); }]);
    const apply = vi.spyOn(client, "applyStep").mockResolvedValueOnce(broke("Set-ItemProperty : Access is denied."));
    await open(client);
    await press(0, "apply");
    await screen.findByText(ERROR);
    await screen.findByText("Here's another way.");
    await settle();
    expect(client.asks[0].report).toMatchObject({ end: "failed" });
    expect(client.asks[0].report!.text).toContain("Access is denied.");
    expect(apply).toHaveBeenCalledTimes(1);
    await press(0, "apply", "again");
    await screen.findByText("Answer 2.");
    expect(client.asks[1].report).toMatchObject({ end: "done" });
  });

  it("waits until every step has settled", async () => {
    const client = new Loop(withCard(steps("registry", "firewall")));
    await open(client);
    await press(0, "apply");
    await settle();
    expect(client.sent).toHaveLength(0);
    await press(1, "apply");
    await screen.findByText(DONE);
    await settle();
    expect(client.sent).toHaveLength(1);
  });

  it("is sent at once when the first step fails", async () => {
    const client = new Loop(withCard(steps("rollback", "registry")));
    await open(client);
    await press(0, "apply");
    await screen.findByText(ERROR);
    expect(client.asks[0].report!.text).toMatch(/stopped at step 1 of 2; nothing after it ran/);
  });

  it("is sent when Rig refuses the step on reading it", async () => {
    const client = new Loop(withCard({ ...steps("registry"), previews: [null] }));
    client.previewStep = async () => one("refused").previews![0]!;
    await open(client);
    await press(0, "read");
    await screen.findByText("Rig told Claude why it said no");
    expect(client.asks[0].report).toMatchObject({ end: "refused", last: true });
  });

  it("counts a step the person skipped as settled, and lets the next one run", async () => {
    const client = new Loop(withCard(steps("registry", "firewall")));
    await open(client);
    act(() => actions.skipStep("card", 1));
    act(() => actions.skipStep("card", 0));
    await settle();
    expect(client.sent).toHaveLength(0);
    await press(1, "apply");
    await screen.findByText(DONE);
    expect(client.asks[0].report!.text).toMatch(/the person skipped it/);
    // Skipped is settled: it can't run any more.
    await press(0, "apply");
    expect(chat.find((m) => m.proposal)!.proposal!.outcomes![0]).toBeNull();
  });

  it("is sent when the rest was turned down after a step ran", async () => {
    const client = new Loop(withCard(steps("registry", "firewall")));
    await open(client);
    await press(0, "apply");
    act(() => actions.declineProposal("card"));
    await screen.findByText(DONE);
  });

  it("is sent once Rig's own fixes went through the review sheet", async () => {
    const fix = gameMode(true);
    const client = new Loop(withCard({ id: "card", title: "Turn Game Mode on", steps: [fix], tier: 1, rows: [], status: "waiting", by: "chat" }));
    await open(client);
    await act(() => actions.review([fix], { by: "rig", proposalId: "card" }));
    await settle();
    expect(client.sent).toHaveLength(0);
    await act(() => actions.confirmReview());
    await screen.findByText(DONE);
  });

  it("is sent when Auto made the change by itself", async () => {
    const store = new MemoryStore();
    await store.set(PERMISSIONS_KEY, { mode: "auto", grants: [] });
    class Auto extends Loop { override readonly computer = new ComputerGate({ helper: new DemoScreen(), store }); }
    const client = new Auto([], [(say) => say({ type: "proposal", proposal: one("gpu", "auto") })]);
    await open(client);
    act(() => actions.ask("Less input lag?"));
    await screen.findByText(DONE);
    await screen.findByText("Answer 2.");
  });
});

describe("a plan", () => {
  const made = (...parts: Parameters<typeof newPlan>[3]) => newPlan("plan", "Two settings", "", parts) as Plan;
  const withPlan = (plan: Plan): ChatMessage[] => [{ id: "q", from: "you", text: "Can you fix it?" }, { id: "plan-msg", from: "rig", text: "In two steps.", plan }];

  it("is told of once, when its last step is done", async () => {
    const client = new Loop(withPlan(made({ step: gameMode(false), rows: [] }, { step: gameMode(true), rows: [] })));
    await open(client);
    await act(() => actions.plan("plan-msg", { kind: "apply", index: 0 }));
    await settle();
    expect(client.sent).toHaveLength(0);
    await act(() => actions.plan("plan-msg", { kind: "apply", index: 1 }));
    await screen.findByText(DONE);
    await settle();
    expect(client.sent).toHaveLength(1);
  });

  it("stops and is told of when Rig refuses a step on reading it", async () => {
    const client = new Loop(withPlan(made({ step: steps("registry").steps[0], rows: [] }, { step: gameMode(true), rows: [] })));
    client.previewStep = async () => one("refused").previews![0]!;
    await open(client);
    await act(() => actions.plan("plan-msg", { kind: "read", index: 0 }));
    await screen.findByText("Rig told Claude why it said no");
  });

  it("is told of after a restart, once Rig went on and checked", async () => {
    const p = made({ step: gameMode(true), rows: [] }, { restart: true }, { check: [{ label: "Game Mode", read: { kind: "registry", key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled" } }] });
    const undo = { kind: "native" as const, id: "undo-restart", outside: [], fingerprint: "r" };
    const [fix, restart, check] = p.items as [object, object, object];
    const waiting = { ...p, status: "restarting", restartAt: new Date(Date.now() - 36e5).toISOString(), items: [{ ...fix, changeId: "c1" }, { ...restart, outcome: { apply: { outcome: "applied", undo, result: { before: "", after: "", touches: [], output: "", alsoChanged: [] } } } }, check] } as Plan;
    const client = new Loop([]);
    client.chatStore = kvChats(memoryKV());
    await client.chatStore.save({ id: "q", machineId: PC, title: "Plan", startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: withPlan(waiting) });
    client.bootedAt = async () => Date.now();
    await open(client);
    await screen.findByText(DONE);
    await settle();
    expect(client.sent).toHaveLength(1);
  });
});

describe("nothing is sent", () => {
  it("for Not now", async () => {
    const client = new Loop(withCard(steps("registry")));
    await open(client);
    act(() => actions.declineProposal("card"));
    await settle();
    expect(client.sent).toHaveLength(0);
  });

  it("for a card that had settled when its saved chat was opened", async () => {
    const p = steps("registry");
    const past = new Loop(withCard(p));
    await open(past);
    await press(0, "apply");
    await screen.findByText("Answer 1.");
    const settled = chat.find((m) => m.proposal)!.proposal!;
    cleanup();

    const client = new Loop([]);
    client.chatStore = kvChats(memoryKV());
    await client.chatStore.save({ id: "old", machineId: PC, title: "Old", startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: withCard(settled) });
    await open(client);
    await act(() => actions.openChat("old"));
    await screen.findByText("This should help.");
    await settle();
    expect(client.sent).toHaveLength(0);
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it("when the person left the chat before the change came back, not even once they return", async () => {
    const client = new Loop(withCard(steps("registry")));
    client.chatStore = kvChats(memoryKV());
    const real = client.applyStep.bind(client);
    let go!: () => void;
    const wait = new Promise<void>((r) => { go = r; });
    client.applyStep = async (...a) => { await wait; return real(...a); };
    await open(client);
    await settle();
    let made!: Promise<void>;
    act(() => { made = actions.commandStep("card", 0, "apply"); });
    act(() => actions.clearChat());
    await act(async () => { go(); await made; });
    await settle();
    await act(() => actions.openChat("q"));
    await screen.findByText("This should help.");
    await settle();
    expect(chat.find((m) => m.proposal)!.proposal!.outcomes![0]!.apply.outcome).toBe("applied");
    expect(client.sent).toHaveLength(0);
  });

  it("for Undo", async () => {
    const client = new Loop(withCard(steps("registry", "fileEdit")));
    await open(client);
    await press(0, "apply");
    await press(1, "apply");
    await screen.findByText("Answer 1.");
    await act(() => actions.undoCard("card"));
    await settle();
    expect(chat.find((m) => m.proposal)!.proposal!.outcomes!.map((o) => o!.undo?.outcome)).toEqual(["undone", "undone"]);
    expect(client.sent).toHaveLength(1);
  });

  it("and no error shows, while Rig's AI isn't set up", async () => {
    const { createDemoAi } = await import("@rig/core/demo");
    const client = new Loop(withCard(steps("registry")));
    await open(client, { ai: createDemoAi({ checkMs: 1 }) });
    await settle();
    await press(0, "apply");
    await settle();
    expect(client.sent).toHaveLength(0);
    expect(screen.queryByText(DONE)).toBeNull();
    expect(document.querySelector(".msg-failed")).toBeNull();
  });
});

describe("one thing at a time", () => {
  it("lets the person's waiting question go first, with the result in its card's note and no turn of its own", async () => {
    const first = held("Looking…");
    const client = new Loop(withCard(steps("registry")), [first.answer]);
    await open(client);
    act(() => actions.ask("What else?"));
    await press(0, "apply");
    act(() => actions.askNext("And the fans?"));
    await first.end();
    await screen.findByText("Answer 2.");
    await settle();
    expect(client.asks.map((m) => m.text)).toEqual(["What else?", "And the fans?"]);
  });

  it("waits for an answer that's still coming", async () => {
    const first = held("Looking…");
    const client = new Loop(withCard(steps("registry")), [first.answer]);
    await open(client);
    act(() => actions.ask("What else?"));
    await press(0, "apply");
    await settle();
    expect(client.sent).toHaveLength(1);
    await first.end();
    await screen.findByText(DONE);
    await waitFor(() => expect(client.asks[1].report).toBeTruthy());
  });

  it("stops with Stop, and isn't sent again by itself", async () => {
    const first = held("It should be");
    const client = new Loop(withCard(steps("registry")), [first.answer]);
    await open(client);
    await press(0, "apply");
    await screen.findByText(DONE);
    act(() => actions.stopAnswer());
    await first.end();
    await settle();
    expect(screen.getByText("You stopped this answer.")).toBeTruthy();
    expect(client.sent).toHaveLength(1);
  });

  it("holds a card's own question while Rig answers, then sends it", async () => {
    const first = held("Looking…");
    const client = new Loop(withCard(steps("registry")), [first.answer]);
    await open(client);
    await press(0, "apply");
    await screen.findByText(DONE);
    act(() => actions.ask("Show me the steps to do this myself."));
    await first.end();
    await screen.findByText("Answer 2.");
    expect(client.asks[1].text).toBe("Show me the steps to do this myself.");
  });
});

describe("an answer to a result that failed", () => {
  it("sends the same result again with Try again", async () => {
    const client = new Loop(withCard(steps("registry")), [(say) => say({ type: "error", message: "Claude isn't answering right now." })]);
    await open(client);
    await press(0, "apply");
    const again = await screen.findByRole("button", { name: "Try again" });
    await act(async () => again.click());
    await screen.findByText("Answer 2.");
    expect(client.asks[1].report).toEqual(client.asks[0].report);
    expect(screen.getAllByText(DONE)).toHaveLength(1);
  });
});

describe("where the chat is scrolled to", () => {
  /** A window 800 px tall over a chat 3000 px tall, with the result's line `top` px down the window. */
  const at = (top: number) => {
    const el = document.scrollingElement ?? document.documentElement;
    Object.defineProperties(el, { scrollHeight: { configurable: true, value: 3000 }, clientHeight: { configurable: true, value: 800 }, scrollTop: { configurable: true, writable: true, value: 100 } });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) { return { top: this.classList.contains("report-line") ? top : 0 } as DOMRect; });
    return { el, put: () => { vi.restoreAllMocks(); for (const k of ["scrollHeight", "clientHeight", "scrollTop"]) delete (el as unknown as Record<string, unknown>)[k]; } };
  };
  // The line's own scroll margin leaves it half way down the window, with the card in sight over it.
  const run = async (top: number) => {
    let into = 0;
    await open(new Loop(withCard(steps("registry"))));
    const { el, put } = at(top);
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) { if (this.classList.contains("report-line")) into++; });
    await press(0, "apply");
    await screen.findByText("Answer 1.");
    const end = el.scrollTop;
    put();
    return { into, end };
  };

  it("keeps the card in sight over the answer when the card is on screen", async () => {
    const { into } = await run(600);
    expect(into).toBe(1);
  });

  it("stays where it is for a card far above the end of the chat", async () => {
    const { into, end } = await run(2400);
    expect(into).toBe(0);
    expect(end).toBe(100);
  });
});

describe("undoing a whole card", () => {
  it("goes newest first, and stops at the first step it can't put back", async () => {
    const client = new Loop(withCard(steps("registry", "firewall", "fileEdit")));
    await open(client);
    for (const i of [0, 1, 2]) await press(i, "apply");
    await screen.findByText("Answer 1.");
    const real = client.undoStep.bind(client);
    const undo = vi.spyOn(client, "undoStep").mockImplementation(async (id, undoId, force) => (undoId === "undo-firewall" ? { outcome: "drifted", changed: ["the rule"] } : real(id, undoId, force)));
    await act(() => actions.undoCard("card"));
    expect(undo.mock.calls.map((c) => c[1])).toEqual(["undo-fileEdit", "undo-firewall"]);
    expect(toast).toBe("Rig stopped undoing at a step it couldn't put back. The steps after it are back as they were.");
  });
});
