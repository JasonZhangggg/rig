import { describe, expect, it } from "vitest";
import { decide, grantCovers, grantFrom, scopeFor, type ActingApp, type ActionClass, type ActionVia, type Classified, type Grant, type Mode, type Outcome, type Scope, type Subject, type Verdict } from "../src";
import shared from "../src/rules/act-vectors.json";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const MSI = { image: "c:\\program files\\msi\\msi center\\msi center.exe", signer: "Micro-Star International", listed: true, trusted: true };
const NVIDIA = { image: "c:\\program files\\nvidia corporation\\control panel client\\nvcplui.exe", signer: "NVIDIA Corporation", listed: true, trusted: true };
const UNSIGNED = { image: "c:\\program files\\tool\\tool.exe", signer: null, listed: false, trusted: false };
const NOTEPAD = { image: "c:\\windows\\system32\\notepad.exe", signer: "Microsoft Windows", listed: false, trusted: false };
const OTHER_SIGNER = { ...MSI, signer: "Someone Else Ltd" };

const button = { type: "Button", kind: "button", name: "Fan profile", automationId: "fan", password: false, inDocument: false, resolved: true };
const menuItem = { ...button, type: "MenuItem", kind: "menu item", name: "Word wrap" };

/** A screen action as the helper classifies it: by default a clean, named, element-level navigate in MSI Center. */
const screen = (patch: Partial<Classified> = {}): Subject => ({
  kind: "screen",
  action: { nonce: "n1", expiresAt: "2026-12-20T12:02:00.000Z", app: MSI, target: button, via: "element", class: "navigate", clean: true, asks: [], ...patch },
});
/** Off the helper's short list in a signed app: the one screen action whose card offers Always allow. */
const offList = (patch: Partial<Classified> = {}): Subject => screen({ target: menuItem, asks: ["offList"], ...patch });
const step = (verdict: Verdict): Subject => ({ kind: "step", verdict });
const tier = (t: 0 | 1 | 2 | 3) => step({ status: "allowed", tier: t, admin: false, commands: [], reasons: [], rulesVersion: 1 });

const msiGrant: Grant = { scope: { kind: "app", image: MSI.image, signer: MSI.signer, classes: ["navigate", "set"] }, given: daysAgo(40), lastUsed: daysAgo(2) };

/** What the person sees: it runs, a card with or without Always allow, or a refusal. */
type Seen = "run" | "ask" | "always" | "refuse";
const seen = (o: Outcome): Seen => ("run" in o ? "run" : "refuse" in o ? "refuse" : o.canAlways ? "always" : "ask");

/**
 * Each subject, and what Auto shows in four cases: [no grant, clean chat], [no grant, chat read outside text],
 * [MSI Center grant, clean chat], [MSI Center grant, chat read outside text].
 */
const AUTO: [string, Subject, [Seen, Seen, Seen, Seen]][] = [
  ["navigate on the short list", screen(), ["run", "run", "run", "run"]],
  ["set on the short list", screen({ class: "set" }), ["run", "run", "run", "run"]],
  ["navigate off the short list in a signed app", screen({ target: menuItem, asks: ["offList"] }), ["always", "always", "run", "run"]],
  ["set off the short list in a signed app", screen({ class: "set", target: menuItem, asks: ["offList"] }), ["always", "always", "run", "run"]],
  ["press a button", screen({ class: "press", asks: ["offList"] }), ["ask", "ask", "ask", "ask"]],
  ["scroll by coordinate in a clean window", screen({ via: "coordinate" }), ["run", "run", "run", "run"]],
  ["scroll by coordinate off the short list", screen({ via: "coordinate", asks: ["offList"] }), ["ask", "ask", "ask", "ask"]],
  ["scroll by coordinate in an unclean window", screen({ via: "coordinate", app: NOTEPAD, clean: false }), ["ask", "ask", "ask", "ask"]],
  ["click by coordinate", screen({ via: "coordinate", class: "pointer", asks: ["offList"] }), ["ask", "ask", "ask", "ask"]],
  ["type text", screen({ via: "keys", class: "type", asks: ["offList"] }), ["ask", "ask", "ask", "ask"]],
  ["press a key", screen({ via: "keys", class: "key", asks: ["offList"] }), ["ask", "ask", "ask", "ask"]],
  ["press Send", screen({ class: "press", asks: ["send", "offList"] }), ["ask", "ask", "ask", "ask"]],
  ["set something that pays", screen({ class: "set", asks: ["pay"] }), ["ask", "ask", "ask", "ask"]],
  ["navigate in a file dialog", screen({ asks: ["fileDialog"] }), ["ask", "ask", "ask", "ask"]],
  ["navigate with an unnamed target", screen({ target: { ...button, name: "" }, asks: ["unnamed"] }), ["ask", "ask", "ask", "ask"]],
  ["navigate with an unnamed target off the short list", screen({ target: { ...button, name: "" }, asks: ["unnamed", "offList"] }), ["ask", "ask", "ask", "ask"]],
  ["navigate with no target found", screen({ target: null, asks: ["unnamed"] }), ["ask", "ask", "ask", "ask"]],
  ["navigate with an unresolved target", screen({ target: { ...button, resolved: false }, asks: ["unnamed"] }), ["ask", "ask", "ask", "ask"]],
  ["navigate in web content", screen({ clean: false, target: { ...button, inDocument: true }, asks: ["offList"] }), ["ask", "ask", "ask", "ask"]],
  ["click into a password box", screen({ via: "coordinate", class: "pointer", target: { ...button, password: true }, asks: ["password", "offList"] }), ["ask", "ask", "ask", "ask"]],
  ["type into a password box", screen({ via: "keys", class: "type", target: { ...button, password: true } }), ["refuse", "refuse", "refuse", "refuse"]],
  ["press a key in a password box", screen({ via: "keys", class: "key", target: { ...button, password: true } }), ["refuse", "refuse", "refuse", "refuse"]],
  ["navigate off the short list in another app", screen({ app: NVIDIA, target: menuItem, asks: ["offList"] }), ["always", "always", "always", "always"]],
  ["navigate off the short list in the same program signed by someone else", screen({ app: OTHER_SIGNER, target: menuItem, asks: ["offList"] }), ["always", "always", "always", "always"]],
  ["navigate in an unsigned app", screen({ app: UNSIGNED, clean: false }), ["ask", "ask", "ask", "ask"]],
  ["navigate in a document app", screen({ app: NOTEPAD, clean: false }), ["ask", "ask", "ask", "ask"]],
  ["a refused window", screen({ refused: "Rig doesn't drive password managers." }), ["refuse", "refuse", "refuse", "refuse"]],
  ["a tier 0 change", tier(0), ["ask", "ask", "ask", "ask"]],
  ["a tier 1 change", tier(1), ["ask", "ask", "ask", "ask"]],
  ["a tier 2 change", tier(2), ["ask", "ask", "ask", "ask"]],
  ["a tier 3 change", tier(3), ["ask", "refuse", "ask", "refuse"]],
  ["a refused change", step({ status: "refused", why: "never", refused: "This is on Rig's never list.", commands: [], rulesVersion: 1 }), ["refuse", "refuse", "refuse", "refuse"]],
];

const CASES = [
  { grants: [], tainted: false },
  { grants: [], tainted: true },
  { grants: [msiGrant], tainted: false },
  { grants: [msiGrant], tainted: true },
] as const;
const MODES: Mode[] = ["plan", "ask", "auto"];

describe("decide: what the person sees in each mode", () => {
  describe.each(AUTO)("%s", (_name, subject, auto) => {
    it.each(CASES.map((c, i) => [i, c] as const))("case %i", (i, { grants, tainted }) => {
      const ctx = { tainted, now: NOW };
      const refusedAnyway = auto[i] === "refuse";
      // Plan never runs: it refuses, with the refusal's own words when there is one.
      expect(seen(decide(subject, "plan", [...grants], ctx))).toBe("refuse");
      // Ask asks for every acting subject, and its card has no Always allow, since a grant would never apply there.
      expect(seen(decide(subject, "ask", [...grants], ctx))).toBe(refusedAnyway ? "refuse" : "ask");
      expect(seen(decide(subject, "auto", [...grants], ctx))).toBe(auto[i]);
    });
  });

  it("every reason is a short plain sentence", () => {
    for (const [, subject] of AUTO) for (const mode of MODES) for (const { grants, tainted } of CASES) {
      const o = decide(subject, mode, [...grants], { tainted, now: NOW });
      if ("run" in o) continue;
      expect(o.why).toMatch(/^[A-Z].{10,160}\.$/);
    }
  });

  it("says why in words that fit the step", () => {
    const why = (s: Subject, mode: Mode = "auto", tainted = false) => {
      const o = decide(s, mode, [], { tainted, now: NOW });
      return "run" in o ? "" : o.why;
    };
    expect(why(screen(), "plan")).toBe("Plan only is on, so Rig only looks and suggests. Switch to Ask every time or Auto to let it act.");
    expect(why(screen(), "ask")).toBe("Ask every time is on, so Rig checks with you before each step.");
    expect(why(screen({ class: "press", asks: ["send"] }))).toBe("This sends a message, so Rig asks every time.");
    expect(why(screen({ class: "press", asks: ["send"] }), "ask")).toBe("This sends a message, so Rig asks every time.");
    expect(why(screen({ via: "coordinate", class: "pointer", app: NOTEPAD, clean: false, asks: ["offList"] }))).toBe("Rig has read text from outside in this chat, so it asks before it clicks or types.");
    expect(why(screen({ via: "keys", class: "type", asks: ["offList"] }), "auto", true)).toBe("Rig has read text from outside in this chat, so it asks before it clicks or types.");
    expect(why(screen({ via: "keys", class: "type", asks: ["offList"] }))).toBe("Rig asks before it presses, clicks or types in an app.");
    expect(why(screen({ app: NOTEPAD, clean: false }))).toBe("This window shows text that isn't the app's own, so Rig asks first.");
    expect(why(screen({ app: UNSIGNED, clean: false }))).toBe("Rig can't confirm who made this app, so it asks first.");
    expect(why(offList())).toBe("Rig only acts on its own for a short list of safe steps, and this isn't one.");
    expect(why(screen({ target: { ...button, name: "" }, asks: ["unnamed", "offList"] }))).toBe("Rig can't read a name for what this would touch, so it asks first.");
    expect(why(screen({ target: null, asks: ["unnamed"] }))).toBe("Rig couldn't tell what this would touch, so it asks first.");
    expect(why(screen({ asks: ["fileDialog", "offList"] }))).toBe("This is a window for opening or saving files, so Rig asks every time.");
    expect(why(screen({ via: "coordinate", class: "pointer", target: { ...button, password: true }, asks: ["password", "offList"] }))).toBe("This is a password box, so Rig asks every time.");
    expect(why(screen({ via: "keys", class: "type", target: { ...button, password: true } }))).toBe("Rig never types into a password box. Type it yourself.");
    expect(why(screen({ refused: "Rig doesn't drive password managers." }), "plan")).toBe("Rig doesn't drive password managers.");
    expect(why(tier(2))).toBe("This is a bigger change, so Rig asks every time.");
    expect(why(tier(3))).toBe("This can't be undone, so Rig asks every time.");
    expect(why(tier(3), "auto", true)).toBe("This can't be undone, and Rig has read text from outside in this chat, so it won't offer it.");
  });

  it("tells the app which grant let a step run, so it can mark it used", () => {
    expect(decide(offList(), "auto", [msiGrant], { tainted: false, now: NOW })).toEqual({ run: true, grant: msiGrant });
    expect(decide(screen(), "auto", [msiGrant], { tainted: false, now: NOW })).toEqual({ run: true });
  });
});

// AUTO_GREEN: whether a green change card runs unasked in Auto changes CLAUDE.md's "approved in the app" rule, so it
// stays behind `autoGreen`, off by default, until Jason says yes.
describe("decide: green change cards in Auto (needs Jason's yes, off by default)", () => {
  const ctx = (tainted: boolean) => ({ tainted, now: NOW, autoGreen: true });
  it.each([
    [0, "run"],
    [1, "run"],
    [2, "ask"],
    [3, "ask"],
  ] as const)("tier %i with autoGreen on: %s", (t, want) => {
    expect(seen(decide(tier(t), "auto", [], ctx(false)))).toBe(want);
    expect(seen(decide(tier(t), "ask", [], ctx(false)))).toBe("ask");
    expect(seen(decide(tier(t), "plan", [], ctx(false)))).toBe("refuse");
  });
  it("is off unless asked for", () => {
    expect(seen(decide(tier(0), "auto", [], { tainted: false, now: NOW }))).toBe("ask");
  });
});

describe("scopeFor: the narrowest Always allow", () => {
  it("covers one class in one signed app", () => {
    expect(scopeFor(offList())).toEqual({ kind: "app", image: MSI.image, signer: MSI.signer, classes: ["navigate"] });
    expect(scopeFor(offList({ class: "set" }))).toEqual({ kind: "app", image: MSI.image, signer: MSI.signer, classes: ["set"] });
  });
  it.each([
    ["a button press", offList({ class: "press" })],
    ["a coordinate click", offList({ via: "coordinate", class: "pointer" })],
    ["a coordinate scroll", offList({ via: "coordinate" })],
    ["typing", offList({ via: "keys", class: "type" })],
    ["a key", offList({ via: "keys", class: "key" })],
    ["an unsigned app", offList({ app: UNSIGNED, clean: false })],
    ["a document app", offList({ app: NOTEPAD, clean: false })],
    ["web content", offList({ clean: false, target: { ...menuItem, inDocument: true } })],
    ["a password box", offList({ target: { ...menuItem, password: true }, asks: ["password", "offList"] })],
    ["an unresolved target", offList({ target: null, asks: ["unnamed", "offList"] })],
    ["an unnamed target", offList({ target: { ...menuItem, name: "" }, asks: ["unnamed", "offList"] })],
    ["a file dialog", offList({ asks: ["fileDialog", "offList"] })],
    ["a step that always asks", offList({ class: "set", asks: ["delete", "offList"] })],
    ["a refused window", offList({ refused: "No." })],
    ["a change card", tier(1)],
  ])("gives none for %s", (_name, s) => {
    expect(scopeFor(s)).toBeNull();
  });
});

describe("grantCovers: exact matches only", () => {
  const live = (scope: Scope, lastUsed = daysAgo(1)): Grant => ({ scope, given: daysAgo(100), lastUsed });
  const app = (patch: Partial<Extract<Scope, { kind: "app" }>> = {}): Scope => ({ kind: "app", image: MSI.image, signer: MSI.signer, classes: ["navigate"], ...patch });

  it("matches the same program by path and signer", () => {
    expect(grantCovers(live(app()), app(), NOW)).toBe(true);
    expect(grantCovers(live(app()), app({ image: MSI.image.toUpperCase() }), NOW)).toBe(true);
    expect(grantCovers(live(app({ classes: ["navigate", "set"] })), app({ classes: ["set"] }), NOW)).toBe(true);
  });
  it("never covers another app, another signer, or another class", () => {
    expect(grantCovers(live(app()), app({ image: NVIDIA.image }), NOW)).toBe(false);
    expect(grantCovers(live(app()), app({ signer: "Someone Else Ltd" }), NOW)).toBe(false);
    expect(grantCovers(live(app()), app({ image: "c:\\users\\me\\downloads\\msi center.exe" }), NOW)).toBe(false);
    expect(grantCovers(live(app()), app({ classes: ["set"] }), NOW)).toBe(false);
  });
  it("matches a command by its entry and exact fixed arguments", () => {
    const cmd: Scope = { kind: "command", entry: "powercfg", fixedArgs: ["/setactive"] };
    expect(grantCovers(live(cmd), { kind: "command", entry: "PowerCfg", fixedArgs: ["/setactive"] }, NOW)).toBe(true);
    expect(grantCovers(live(cmd), { kind: "command", entry: "powercfg", fixedArgs: ["/setactive", "x"] }, NOW)).toBe(false);
    expect(grantCovers(live(cmd), { kind: "command", entry: "powercfg", fixedArgs: [] }, NOW)).toBe(false);
    expect(grantCovers(live(cmd), { kind: "command", entry: "bcdedit", fixedArgs: ["/setactive"] }, NOW)).toBe(false);
  });
  it("matches a recipe by id and a download by host", () => {
    expect(grantCovers(live({ kind: "recipe", id: "power-plan" }), { kind: "recipe", id: "power-plan" }, NOW)).toBe(true);
    expect(grantCovers(live({ kind: "recipe", id: "power-plan" }), { kind: "recipe", id: "power-plan-2" }, NOW)).toBe(false);
    expect(grantCovers(live({ kind: "host", host: "download.nvidia.com" }), { kind: "host", host: "Download.NVIDIA.com" }, NOW)).toBe(true);
    expect(grantCovers(live({ kind: "host", host: "download.nvidia.com" }), { kind: "host", host: "nvidia.com" }, NOW)).toBe(false);
    expect(grantCovers(live({ kind: "recipe", id: "powercfg" }), { kind: "command", entry: "powercfg", fixedArgs: [] }, NOW)).toBe(false);
  });
  it("expires after 30 days unused, however long ago it was given", () => {
    expect(grantCovers(live(app(), daysAgo(29)), app(), NOW)).toBe(true);
    expect(grantCovers(live(app(), daysAgo(30)), app(), NOW)).toBe(false);
    expect(grantCovers(live(app(), "not a date"), app(), NOW)).toBe(false);
    const old = { ...msiGrant, lastUsed: daysAgo(31) };
    expect(seen(decide(offList(), "auto", [old], { tainted: false, now: NOW }))).toBe("always");
  });
});

describe("grantFrom: only the Always allow the card offered is kept", () => {
  const ctx = { tainted: false, now: NOW };
  const offered = scopeFor(offList())!;
  it("keeps the exact scope, given and last used now", () => {
    expect(grantFrom(offList(), { kind: "always", scope: offered, nonce: "n1" }, "auto", [], ctx)).toEqual({ scope: offered, given: NOW.toISOString(), lastUsed: NOW.toISOString() });
  });
  it("keeps nothing broader, nothing for once or deny, and nothing the card didn't offer", () => {
    const broader: Scope = { ...(offered as Extract<Scope, { kind: "app" }>), classes: ["navigate", "set"] };
    expect(grantFrom(offList(), { kind: "always", scope: broader, nonce: "n1" }, "auto", [], ctx)).toBeNull();
    expect(grantFrom(offList(), { kind: "once", nonce: "n1" }, "auto", [], ctx)).toBeNull();
    expect(grantFrom(offList(), { kind: "deny" }, "auto", [], ctx)).toBeNull();
    expect(grantFrom(offList(), { kind: "always", scope: offered, nonce: "n1" }, "ask", [], ctx)).toBeNull();
    expect(grantFrom(offList({ asks: ["send", "offList"] }), { kind: "always", scope: offered, nonce: "n1" }, "auto", [], ctx)).toBeNull();
    expect(grantFrom(offList({ via: "keys", class: "type" }), { kind: "always", scope: offered, nonce: "n1" }, "auto", [], ctx)).toBeNull();
  });
});

/** rules/act-vectors.json: the helper's self-test checks it judges each case this way, and here Auto decides it. */
describe("decide: the cases the helper's self-test shares", () => {
  type Vector = (typeof shared.vectors)[number];
  const apps = shared.apps as Record<string, ActingApp>;
  const via = (a: Vector["action"]): ActionVia => ("verb" in a ? "element" : a.member === "type" || a.member === "key" ? "keys" : "coordinate");
  const kinds: Record<string, string> = { TabItem: "tab", TreeItem: "tree row", MenuItem: "menu item", CheckBox: "check box", RadioButton: "radio button", Slider: "slider", Edit: "text box", Button: "button", Pane: "pane", Document: "document", ComboBox: "drop-down" };
  const classified = (v: Vector): Classified => {
    const t = v.target as { type: string; name: string; resolved?: boolean; password?: boolean; inDocument?: boolean } | null;
    return {
      nonce: "n1",
      expiresAt: "2026-12-20T12:01:00.000Z",
      app: apps[v.app],
      target: t && { type: t.type, kind: kinds[t.type] ?? "control", name: t.name, automationId: "", password: t.password ?? false, inDocument: t.inDocument ?? false, resolved: t.resolved ?? true },
      via: via(v.action),
      class: v.class as ActionClass,
      clean: v.clean,
      ...("refused" in v ? { refused: v.refused } : {}),
      asks: v.asks as Classified["asks"],
    };
  };

  it("has the cases", () => expect(shared.vectors.length).toBeGreaterThan(40));
  it.each(shared.vectors.map((v) => [v.what, v] as const))("%s", (_what, v) => {
    const subject: Subject = { kind: "screen", action: classified(v) };
    const app = apps[v.app];
    const grant: Grant = { scope: { kind: "app", image: app.image, signer: app.signer ?? "", classes: ["navigate", "set"] }, given: daysAgo(3), lastUsed: daysAgo(1) };
    const got = CASES.map(({ grants, tainted }) => seen(decide(subject, "auto", grants.length ? [grant] : [], { tainted, now: NOW })));
    expect(got).toEqual(v.auto);
    for (const { tainted } of CASES) {
      expect(seen(decide(subject, "plan", [grant], { tainted, now: NOW }))).toBe("refuse");
      expect(seen(decide(subject, "ask", [grant], { tainted, now: NOW }))).toBe(v.auto[0] === "refuse" ? "refuse" : "ask");
    }
  });
});
