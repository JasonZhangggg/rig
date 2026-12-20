// The app's gate for computer use, over a fake helper: what the person is asked, what runs, and what is saved.
import { describe, expect, it } from "vitest";
import {
  ComputerGate, MemoryStore, PERMISSIONS_KEY,
  type ActingApp, type Classified, type ClassifyReply, type Grant, type HelperActReply, type Prompt, type PromptAnswer, type ScreenAction, type ScreenHelper, type ScreenWindow,
} from "../src";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const DAY = 86_400_000;

const MSI: ActingApp = { image: "c:\\program files\\msi\\msi center\\msi center.exe", signer: "Micro-Star International", listed: true, trusted: true };
const MSI_OTHER_SIGNER: ActingApp = { ...MSI, signer: "Someone Else Ltd" };

const WINDOWS: ScreenWindow[] = [
  { window: "101", title: "MSI Center", image: MSI.image, signer: MSI.signer, known: "MSI Center" },
  { window: "102", title: "MSI Center - Settings", image: MSI.image, signer: MSI.signer, known: "MSI Center" },
  { window: "201", title: "Notes", image: "c:\\program files\\notes\\notes.exe", signer: "Notes Ltd" },
  { window: "301", title: "Passwords", image: "c:\\program files\\keepass\\keepass.exe", signer: null, refused: "Rig doesn't drive password managers." },
];

const tab = { type: "TabItem", kind: "tab", name: "Display", automationId: "display", password: false, inDocument: false, resolved: true };
const menu = { type: "MenuItem", kind: "menu item", name: "File", automationId: "file", password: false, inDocument: false, resolved: true };

const selectTab: ScreenAction = { via: "element", treeId: "t1", node: "4", verb: "select" };
const expandMenu: ScreenAction = { via: "element", treeId: "t1", node: "9", verb: "expand" };
const click: ScreenAction = { via: "pointer", member: "left_click", coordinate: [40, 20], scale: 0.5 };

/** What the fake helper's classify answers for an action: a clean tab choice on the short list unless told otherwise. */
type Judge = (action: ScreenAction) => Omit<Classified, "nonce" | "expiresAt"> | { refused: string };
const judgeDefault: Judge = (a) =>
  a === expandMenu ? { app: MSI, target: menu, via: "element", class: "navigate", clean: true, asks: ["offList"] }
  : a === click ? { app: MSI, target: tab, via: "coordinate", class: "pointer", clean: true, asks: ["offList"] }
  : { app: MSI, target: tab, via: "element", class: "navigate", clean: true, asks: [] };

class FakeHelper implements ScreenHelper {
  acted: string[] = [];
  shots = 0;
  trees = 0;
  opened: string[] = [];
  n = 0;
  constructor(public judge: Judge = judgeDefault, public reply: HelperActReply = { outcome: "acted", front: "same" }) {}
  async windows() { return WINDOWS; }
  async shot(window: string) { this.shots++; return { window, png: "iVBORw0KGgo=", width: 640, height: 400, scale: 0.5, clean: false }; }
  async tree(window: string) { this.trees++; return { window, treeId: "t1", expiresAt: NOW.toISOString(), root: { id: "1", kind: "window", name: "MSI Center", enabled: true, verbs: [] }, more: 0 }; }
  async open(app: string) { this.opened.push(app); return WINDOWS.find((w) => w.known === app) ?? { refused: "Rig doesn't know how to open that app." }; }
  async classify(_window: string, action: ScreenAction): Promise<ClassifyReply> {
    const j = this.judge(action);
    return "refused" in j && typeof j.refused === "string" && !("class" in j) ? j : { ...(j as Omit<Classified, "nonce" | "expiresAt">), nonce: `nonce${++this.n}`, expiresAt: new Date(NOW.getTime() + 60_000).toISOString() };
  }
  async act(nonce: string) { this.acted.push(nonce); return this.reply; }
}

/** A gate whose cards the test answers as they come up, keeping every card it saw. */
function setup(opts: { mode?: "ask" | "auto" | "plan"; grants?: Grant[]; helper?: FakeHelper; answer?: (p: Prompt) => PromptAnswer | null } = {}) {
  const store = new MemoryStore();
  const helper = opts.helper ?? new FakeHelper();
  let now = NOW;
  const gate = new ComputerGate({ helper, store, now: () => now });
  if (opts.mode || opts.grants) void store.set(PERMISSIONS_KEY, { mode: opts.mode ?? "ask", grants: opts.grants ?? [] });
  const seen: Prompt[] = [];
  let answer = opts.answer ?? ((p: Prompt) => (p.kind === "look" ? "allow" : "once"));
  gate.subscribe(() => {
    for (const p of gate.state().prompts) {
      if (seen.includes(p)) continue;
      seen.push(p);
      const a = answer(p);
      if (a) queueMicrotask(() => gate.answer(p.id, a));
    }
  });
  return {
    gate, helper, store, seen,
    acts: () => seen.filter((p): p is Extract<Prompt, { kind: "act" }> => p.kind === "act"),
    looks: () => seen.filter((p) => p.kind === "look"),
    setAnswer: (f: (p: Prompt) => PromptAnswer | null) => { answer = f; },
    later: (days: number) => { now = new Date(now.getTime() + days * DAY); },
    saved: async () => (await store.get<{ mode: string; grants: Grant[] }>(PERMISSIONS_KEY))!,
  };
}

describe("looking", () => {
  it("asks once per app per chat before the first picture or tree", async () => {
    const t = setup();
    const host = t.gate.host({ chatId: "c1" });
    await host.shot("101");
    await host.tree("102");
    await host.shot("101");
    expect(t.looks()).toHaveLength(1);
    expect(t.looks()[0]).toMatchObject({ kind: "look", app: "MSI Center" });
    await host.tree("201");
    expect(t.looks()).toHaveLength(2);
    // Another chat asks again; the next answer in the same chat doesn't.
    await t.gate.host({ chatId: "c2" }).shot("101");
    await t.gate.host({ chatId: "c1" }).shot("101");
    expect(t.looks()).toHaveLength(3);
    expect(t.helper.shots + t.helper.trees).toBe(6);
  });

  it("Don't allow keeps the picture on the PC", async () => {
    const t = setup({ answer: () => "deny" });
    const r = await t.gate.host({ chatId: "c1" }).shot("101");
    expect(r).toMatchObject({ done: false, why: "denied" });
    expect(t.helper.shots).toBe(0);
  });

  it("never asks to look at a window Rig refuses", async () => {
    const t = setup();
    expect(await t.gate.host({ chatId: "c1" }).shot("301")).toMatchObject({ done: false, why: "refused", words: "Rig doesn't drive password managers." });
    expect(t.looks()).toHaveLength(0);
  });

  it("two looks at once share one card", async () => {
    const t = setup();
    const host = t.gate.host({ chatId: "c1" });
    await Promise.all([host.shot("101"), host.tree("102")]);
    expect(t.looks()).toHaveLength(1);
  });

  it("opening a known app asks to open and look at it, then the look doesn't ask again", async () => {
    const t = setup({ mode: "auto" });
    const host = t.gate.host({ chatId: "c1" });
    expect(await host.open("MSI Center")).toMatchObject({ window: "101" });
    await host.shot("101");
    expect(t.looks()).toEqual([expect.objectContaining({ app: "MSI Center", opens: true })]);
  });

  it("Plan only still looks but opens nothing", async () => {
    const t = setup({ mode: "plan" });
    const host = t.gate.host({ chatId: "c1" });
    expect(await host.shot("101")).toMatchObject({ png: expect.any(String) });
    expect(await host.open("MSI Center")).toMatchObject({ done: false, why: "plan" });
    expect(t.helper.opened).toEqual([]);
  });
});

describe("acting", () => {
  it("Auto runs a clean tab choice without a card", async () => {
    const t = setup({ mode: "auto" });
    const r = await t.gate.host({ chatId: "c1" }).act("101", selectTab);
    expect(r).toMatchObject({ done: true });
    expect(t.acts()).toHaveLength(0);
    expect(t.helper.acted).toEqual(["nonce1"]);
  });

  it("Ask every time asks for the same step, with no Always allow", async () => {
    const t = setup({ mode: "ask" });
    await t.gate.host({ chatId: "c1" }).act("101", selectTab);
    const card = t.acts()[0];
    expect(card.ask).toMatchObject({ canAlways: false, app: "MSI Center", doing: "Choose a tab in MSI Center" });
    expect(card.ask.why).toMatch(/Ask every time/);
    expect(t.helper.acted).toEqual(["nonce1"]);
  });

  it("asks in Ask every time when nothing is saved yet", async () => {
    const t = setup();
    await t.gate.host({ chatId: "c1" }).act("101", selectTab);
    expect(t.acts()).toHaveLength(1);
  });

  it("Plan only refuses in words and acts on nothing", async () => {
    const t = setup({ mode: "plan" });
    const r = await t.gate.host({ chatId: "c1" }).act("101", selectTab);
    expect(r).toMatchObject({ done: false, why: "plan" });
    expect(r.words).toMatch(/Plan only/);
    expect(t.acts()).toHaveLength(0);
    expect(t.helper.acted).toEqual([]);
  });

  it("a refusal stays one in every mode, with the helper's words", async () => {
    const t = setup({ mode: "auto", helper: new FakeHelper(() => ({ refused: "Rig never presses a control named like that." })) });
    expect(await t.gate.host({ chatId: "c1" }).act("101", selectTab)).toEqual({ done: false, why: "refused", words: "Rig never presses a control named like that." });
  });

  it("Deny does nothing", async () => {
    const t = setup({ mode: "ask", answer: () => "deny" });
    const r = await t.gate.host({ chatId: "c1" }).act("101", selectTab);
    expect(r).toMatchObject({ done: false, why: "denied" });
    expect(t.helper.acted).toEqual([]);
  });

  it("a click card shows the spot from the last picture", async () => {
    const t = setup({ mode: "auto" });
    const host = t.gate.host({ chatId: "c1" });
    await host.shot("101");
    await host.act("101", click);
    expect(t.acts()[0].ask).toMatchObject({ doing: "Click a tab in MSI Center", crop: { png: "iVBORw0KGgo=", width: 640, height: 400, at: [40, 20] } });
  });

  it("typing shows the text, labelled apart from Rig's words", async () => {
    const helper = new FakeHelper(() => ({ app: MSI, target: { ...tab, type: "Edit", kind: "text box", name: "Profile name" }, via: "keys", class: "type", clean: true, asks: ["offList"] }));
    const t = setup({ mode: "auto", helper });
    await t.gate.host({ chatId: "c1" }).act("101", { via: "keys", member: "type", text: "Quiet" });
    expect(t.acts()[0].ask).toMatchObject({ doing: "Type in a text box in MSI Center", text: "Quiet" });
  });

  it("a stale step comes back as changed", async () => {
    const t = setup({ mode: "auto", helper: new FakeHelper(judgeDefault, { outcome: "changed", says: "The control isn't the one you were asked about any more, so Rig stopped. Ask again" }) });
    expect(await t.gate.host({ chatId: "c1" }).act("101", selectTab)).toMatchObject({ done: false, why: "changed" });
  });

  it("reads the mode at act time from the app's store", async () => {
    const t = setup({ mode: "auto" });
    const host = t.gate.host({ chatId: "c1" });
    await t.store.set(PERMISSIONS_KEY, { mode: "plan", grants: [] });
    expect(await host.act("101", selectTab)).toMatchObject({ why: "plan" });
    expect(host.mode()).toBe("plan");
  });
});

describe("Always allow", () => {
  it("is saved for exactly the offered scope, then covers the next identical step", async () => {
    const t = setup({ mode: "auto", answer: (p) => (p.kind === "act" ? "always" : "allow") });
    const host = t.gate.host({ chatId: "c1" });
    await host.act("101", expandMenu);
    expect(t.acts()[0].ask.canAlways).toBe(true);
    const { grants } = await t.saved();
    expect(grants).toEqual([{ scope: { kind: "app", image: MSI.image, signer: MSI.signer, classes: ["navigate"] }, given: NOW.toISOString(), lastUsed: NOW.toISOString() }]);
    t.later(3);
    expect(await host.act("101", expandMenu)).toMatchObject({ done: true });
    expect(t.acts()).toHaveLength(1);
    expect((await t.saved()).grants[0].lastUsed).toBe(new Date(NOW.getTime() + 3 * DAY).toISOString());
    expect(t.gate.state().grants).toHaveLength(1);
  });

  it("is never saved from a card that didn't offer it", async () => {
    const t = setup({ mode: "ask", answer: (p) => (p.kind === "act" ? "always" : "allow") });
    const r = await t.gate.host({ chatId: "c1" }).act("101", expandMenu);
    expect(r).toMatchObject({ done: true });
    expect((await t.saved()).grants).toEqual([]);
  });

  it("never covers the same program signed by someone else", async () => {
    const grant: Grant = { scope: { kind: "app", image: MSI.image, signer: MSI.signer!, classes: ["navigate"] }, given: NOW.toISOString(), lastUsed: NOW.toISOString() };
    const helper = new FakeHelper(() => ({ app: MSI_OTHER_SIGNER, target: menu, via: "element", class: "navigate", clean: true, asks: ["offList"] }));
    const t = setup({ mode: "auto", grants: [grant], helper });
    await t.gate.host({ chatId: "c1" }).act("101", expandMenu);
    expect(t.acts()).toHaveLength(1);
  });

  it("lapses after 30 days unused and leaves the list", async () => {
    const old: Grant = { scope: { kind: "app", image: MSI.image, signer: MSI.signer!, classes: ["navigate"] }, given: "2026-10-01T00:00:00.000Z", lastUsed: new Date(NOW.getTime() - 31 * DAY).toISOString() };
    const t = setup({ mode: "auto", grants: [old] });
    await t.gate.host({ chatId: "c1" }).act("101", expandMenu);
    expect(t.acts()).toHaveLength(1);
    expect((await t.saved()).grants).toEqual([]);
  });

  it("Revoke takes it away", async () => {
    const grant: Grant = { scope: { kind: "app", image: MSI.image, signer: MSI.signer!, classes: ["navigate"] }, given: NOW.toISOString(), lastUsed: NOW.toISOString() };
    const t = setup({ mode: "auto", grants: [grant] });
    await t.gate.load();
    await t.gate.revoke(grant.scope);
    expect(t.gate.state().grants).toEqual([]);
    await t.gate.host({ chatId: "c1" }).act("101", expandMenu);
    expect(t.acts()).toHaveLength(1);
  });
});

describe("Claude Code and the Claude app", () => {
  it("always ask, even in Auto with an Always allow, and never offer one", async () => {
    const grant: Grant = { scope: { kind: "app", image: MSI.image, signer: MSI.signer!, classes: ["navigate"] }, given: NOW.toISOString(), lastUsed: NOW.toISOString() };
    const t = setup({ mode: "auto", grants: [grant], answer: (p) => (p.kind === "act" ? "always" : "allow") });
    const host = t.gate.host({ chatId: "c1", peer: "mcp" });
    await host.act("101", selectTab);
    await host.act("101", expandMenu);
    expect(t.acts().map((p) => p.ask.canAlways)).toEqual([false, false]);
    expect((await t.saved()).grants).toEqual([grant]);
  });
});

describe("Stop", () => {
  it("answers the open card and stops what's left", async () => {
    const t = setup({ mode: "ask", answer: () => null });
    const host = t.gate.host({ chatId: "c1" });
    const going = host.act("101", selectTab);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.gate.state().driving).toBe("MSI Center");
    t.gate.stop();
    expect(await going).toMatchObject({ done: false, why: "stopped" });
    expect(await host.act("101", selectTab)).toMatchObject({ done: false, why: "stopped" });
    expect(t.helper.acted).toEqual([]);
    expect(t.gate.state().prompts).toEqual([]);
    host.done();
    expect(t.gate.state().driving).toBeNull();
  });
});

describe("Settings", () => {
  it("keeps the mode the person picks, and nothing the AI holds can change it", async () => {
    const t = setup();
    await t.gate.load();
    expect(t.gate.state().mode).toBe("ask");
    await t.gate.setMode("auto");
    expect((await t.saved()).mode).toBe("auto");
    const host = t.gate.host({ chatId: "c1" });
    expect(Object.keys(host)).not.toContain("setMode");
    expect(host.mode()).toBe("auto");
  });

  it("reads a damaged store as Ask every time with no Always allows", async () => {
    const t = setup();
    await t.store.set(PERMISSIONS_KEY, { mode: "yolo", grants: [{ scope: { kind: "app", image: "x" } }, "junk"] });
    await t.gate.load();
    expect(t.gate.state()).toMatchObject({ mode: "ask", grants: [] });
  });
});
