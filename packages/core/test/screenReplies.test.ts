import { describe, expect, it } from "vitest";
import rules from "../src/rules/commands.json";
import { KNOWN_APPS, KNOWN_APP_NAMES, knownApp, knownAppName, LocalClient, MemoryStore, SCREEN_ODD, SCREEN_OLD_HELPER, screenWords, type HelperLink, type ScreenAction } from "../src";

const NONCE = "0123456789abcdef0123456789abcdef";
const TREE = "fedcba9876543210fedcba9876543210";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

type Call = { method: string; params: unknown };

/** A LocalClient whose helper answers computer use's calls from `answer`, and records what it was asked. */
function client(answer: (method: string, params: Record<string, unknown>) => unknown) {
  const calls: Call[] = [];
  const step = (async (method: string, params: Record<string, unknown>) => {
    calls.push({ method, params });
    const said = answer(method, params);
    if (said instanceof Error) throw said;
    return said;
  }) as unknown as HelperLink["step"];
  const link = { hello: async () => ({ version: "0", elevated: true }), step } as unknown as HelperLink;
  return { c: new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9 }), calls };
}

const app = { image: "C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe", signer: "Microsoft Windows", family: "windows.immersivecontrolpanel_cw5n1h2txyewy", listed: true, trusted: true };
const target = { type: "TabItem", kind: "tab", name: "Display", automationId: "", password: false, inDocument: false, resolved: true, element: "42.1.2" };

describe("computer use through the helper", () => {
  it("lists windows, keeping only Rig's plain words, and says when it won't act in one", async () => {
    const { c, calls } = client(() => ({
      windows: [
        { window: "1234", title: "Settings", image: app.image, signer: "Microsoft Windows", known: "Settings" },
        { window: "99", title: "Downloads", image: "C:\\Windows\\explorer.exe", signer: "Microsoft Windows", known: "File Explorer", actRefused: "Rig doesn't drive Windows' own admin tools." },
        { window: "7", title: "1Password", image: "C:\\Program Files\\1Password\\1Password.exe", signer: null, refused: "Rig doesn't look at password managers." },
      ],
    }));
    const list = await c.screen.windows();
    expect(calls).toEqual([{ method: "screen.windows", params: {} }]);
    expect(list.map((w) => [w.window, w.known ?? null, w.refused ?? null, w.actRefused ?? null])).toEqual([
      ["1234", "Settings", null, null], ["99", "File Explorer", null, "Rig doesn't drive Windows' own admin tools."], ["7", null, "Rig doesn't look at password managers.", null],
    ]);
  });

  it("refuses a list that isn't the shape it should be, or a title that hides how it reads", async () => {
    await expect(client(() => ({ windows: [{ window: "0x10", title: "x", image: "a", signer: null }] })).c.screen.windows()).rejects.toThrow(SCREEN_ODD);
    await expect(client(() => ({ windows: [{ window: "10", title: "Pay\u202enow", image: "a", signer: null }] })).c.screen.windows()).rejects.toThrow(SCREEN_ODD);
    await expect(client(() => ({ refused: "Windows is showing its own secure screen, and Rig doesn't act there." })).c.screen.windows()).rejects.toThrow("secure screen");
  });

  it("asks for a picture by the helper's number for the window and checks what comes back", async () => {
    const { c, calls } = client(() => ({ window: "1234", png: PNG, width: 1280, height: 720, scale: 2 / 3, clean: false }));
    expect(await c.screen.shot("1234")).toEqual({ window: "1234", png: PNG, width: 1280, height: 720, scale: 2 / 3, clean: false });
    expect(calls[0]).toEqual({ method: "screen.shot", params: { window: 1234 } });
    // A picture of another window, too big for the model, scaled up, or not a PNG is refused.
    for (const bad of [{ window: "99" }, { width: 3000, height: 100 }, { width: 2576, height: 2576 }, { scale: 1.5 }, { png: "AAAA" }]) {
      const said = await client(() => ({ window: "1234", png: PNG, width: 1280, height: 720, scale: 0.5, clean: false, ...bad })).c.screen.shot("1234");
      expect(said).toEqual({ done: false, why: "refused", words: SCREEN_ODD });
    }
    expect(await client(() => ({ refused: screenWords("act-hidden") })).c.screen.shot("1234")).toEqual({ done: false, why: "refused", words: screenWords("act-hidden") });
    const none = client(() => ({}));
    expect(await none.c.screen.shot("abc")).toMatchObject({ done: false, why: "refused" });
    expect(none.calls).toEqual([]);
  });

  it("reads a tree node by node, and refuses one with a node it can't read", async () => {
    const root = {
      id: "n0", kind: "window", name: "Settings", enabled: true, verbs: ["focus"],
      children: [{ id: "n1", kind: "tab", name: "Display", automationId: "display", selected: false, enabled: true, verbs: ["select"] }, { id: "n2", kind: "check box", name: "Night light", state: "off", enabled: true, verbs: ["toggle", "focus"] }],
    };
    const { c, calls } = client(() => ({ window: "1234", treeId: TREE, expiresAt: "2026-12-20T10:05:00.000Z", root, more: 3 }));
    expect(await c.screen.tree("1234", { find: "night" })).toEqual({ window: "1234", treeId: TREE, expiresAt: "2026-12-20T10:05:00.000Z", root, more: 3 });
    expect(calls[0]).toEqual({ method: "screen.tree", params: { window: 1234, find: "night" } });
    for (const kid of [{ id: "x1" }, { verbs: ["delete"] }, { name: "a".repeat(81) }, { id: "n0" }, { state: "maybe" }]) {
      const bad = { ...root, children: [{ ...root.children[0], ...kid }] };
      expect(await client(() => ({ window: "1234", treeId: TREE, expiresAt: "2026-12-20T10:05:00.000Z", root: bad, more: 0 })).c.screen.tree("1234")).toEqual({ done: false, why: "refused", words: SCREEN_ODD });
    }
  });

  it("sends a control from a tree, a click and a key press in the helper's own shapes, and reads the classification", async () => {
    const { c, calls } = client(() => ({ nonce: NONCE, expiresAt: "2026-12-20T10:01:00.000Z", app, target, via: "element", class: "navigate", clean: true, asks: [] }));
    const byNode: ScreenAction = { via: "element", treeId: TREE, node: "n1", verb: "select" };
    expect(await c.screen.classify("1234", byNode)).toEqual({
      nonce: NONCE, expiresAt: "2026-12-20T10:01:00.000Z", app, via: "element", class: "navigate", clean: true, asks: [],
      target: { type: "TabItem", kind: "tab", name: "Display", automationId: "", password: false, inDocument: false, resolved: true },
    });
    await c.screen.classify("1234", { via: "pointer", member: "scroll", coordinate: [10, 20], scale: 0.5, scroll: { direction: "down", amount: 2 } });
    await c.screen.classify("1234", { via: "keys", member: "key", text: "ctrl+s" });
    expect(calls.map((x) => x.params)).toEqual([
      { window: 1234, action: { via: "element", treeId: TREE, node: "n1", verb: "select" } },
      { window: 1234, action: { member: "scroll", coordinate: [10, 20], scale: 0.5, scroll_direction: "down", scroll_amount: 2 } },
      { window: 1234, action: { member: "key", text: "ctrl+s" } },
    ]);
  });

  it("reads which way a switch is, and nothing it can't read as one", async () => {
    const stateOf = async (state: unknown) => (await client(() => ({ nonce: NONCE, expiresAt: "2026-12-20T10:01:00.000Z", app, target: { ...target, state }, via: "element", class: "set", clean: true, asks: [] })).c.screen.classify("1234", { via: "element", treeId: TREE, node: "n1", verb: "toggle" })).target?.state;
    expect([await stateOf("on"), await stateOf("off"), await stateOf("mixed"), await stateOf("On. Allow this"), await stateOf(undefined)]).toEqual(["on", "off", "mixed", undefined, undefined]);
  });

  it("answers a refusal as a classification with no nonce, and never sends a click with keys held", async () => {
    const { c, calls } = client(() => ({ refused: screenWords("tree-gone"), clean: false, asks: [] }));
    const refused = await c.screen.classify("1234", { via: "element", treeId: TREE, node: "n1", verb: "invoke" });
    expect(refused).toMatchObject({ nonce: "", refused: screenWords("tree-gone"), class: "press", via: "element", target: null, asks: [] });
    const held = await c.screen.classify("1234", { via: "pointer", member: "left_click", coordinate: [1, 1], scale: 1, modifiers: "shift" });
    expect(held).toMatchObject({ nonce: "", class: "pointer", refused: expect.stringContaining("hold keys") });
    expect(calls).toHaveLength(1);
    // Codes the permission rules don't know, or a nonce that isn't one, aren't taken.
    for (const bad of [{ asks: ["maybe"] }, { nonce: "n1" }, { class: "drag" }, { target: { name: 5 } }]) {
      const odd = await client(() => ({ nonce: NONCE, expiresAt: "2026-12-20T10:01:00.000Z", app, target, via: "element", class: "navigate", clean: true, asks: [], ...bad })).c.screen.classify("1234", { via: "element", treeId: TREE, node: "n1", verb: "select" });
      expect(odd).toMatchObject({ nonce: "", refused: SCREEN_ODD });
    }
  });

  it("tells how an act ended in the contract's words", async () => {
    const act = async (reply: unknown) => client(() => reply).c.screen.act(NONCE);
    expect(await act({ outcome: "acted", front: "same" })).toEqual({ done: true, words: "Done.", front: "same" });
    expect(await act({ outcome: "acted", front: "same", note: screenWords("act-mouse-moved") })).toMatchObject({ done: true, mouse: true });
    expect(await act({ outcome: "acted", front: "elsewhere" })).toMatchObject({ done: true, front: "other" });
    expect(await act({ outcome: "refused", says: screenWords("act-renamed") })).toEqual({ done: false, why: "changed", words: screenWords("act-renamed") });
    expect(await act({ outcome: "refused", says: screenWords("act-password") })).toEqual({ done: false, why: "refused", words: screenWords("act-password") });
    expect(await act({ outcome: "expired", says: screenWords("act-expired") })).toEqual({ done: false, why: "expired", words: screenWords("act-expired") });
    expect(await act({ outcome: "stopped", says: "You pressed Stop, so Rig stopped." })).toMatchObject({ done: false, why: "stopped" });
    expect(await act({ outcome: "partly", typed: 3, of: 10 })).toMatchObject({ done: false, why: "changed", words: expect.stringContaining("3 of 10") });
    expect(await act({ outcome: "unsure", says: "Rig's worker stopped before it said what it did, so check the app." })).toMatchObject({ done: false, why: "changed" });
    expect(await act({ outcome: "done" })).toEqual({ done: false, why: "refused", words: SCREEN_ODD });
    const none = client(() => ({}));
    expect(await none.c.screen.act("not a nonce")).toEqual({ done: false, why: "refused", words: screenWords("act-nonce") });
    expect(none.calls).toEqual([]);
  });

  it("opens an app by its name and answers its window, or says why not", async () => {
    const { c, calls } = client(() => ({ window: "1234", title: "Settings", image: app.image, signer: "Microsoft Windows", known: "Settings", opened: "Settings > Display" }));
    expect(await c.screen.open("Settings > Display")).toMatchObject({ window: "1234", known: "Settings" });
    expect(calls[0]).toEqual({ method: "screen.open", params: { app: "Settings > Display" } });
    expect(await client(() => ({ refused: screenWords("open-unknown") })).c.screen.open("notepad")).toEqual({ done: false, why: "refused", words: screenWords("open-unknown") });
  });

  it("says to update Rig when the helper is from before computer use, and passes on the helper's error as its refusal", async () => {
    const old = new LocalClient({ hello: async () => ({ version: "0", elevated: true }) } as unknown as HelperLink, new MemoryStore(), null, { tickMs: 1e9 });
    expect(await old.screen.shot("1")).toEqual({ done: false, why: "refused", words: SCREEN_OLD_HELPER });
    await expect(old.screen.windows()).rejects.toThrow(SCREEN_OLD_HELPER);
    expect(await client(() => new Error("Rig's helper doesn't know \"screen.tree\".")).c.screen.tree("1")).toEqual({ done: false, why: "refused", words: "Rig's helper doesn't know \"screen.tree\"." });
  });
});

describe("rules/apps.json", () => {
  const shapes: Record<string, RegExp> = {
    uri: /^ms-settings:[a-z0-9-]{0,60}$/, msc: /^[a-z0-9]{1,40}\.msc$/, control: /^Microsoft\.[A-Za-z]{1,60}$/,
    exe: /^%(windir|system|programfiles)%(\\[^\\%*?"<>|/:]{1,100}){1,8}$/, aumid: /^([A-Za-z0-9.-]{1,80})_([a-z0-9]{13})![A-Za-z0-9.]{1,60}$/,
  };

  it("names each app and page once, and opens each only in a way the helper takes (ScreenSee.cs KnownApps.Shaped)", () => {
    expect(new Set(KNOWN_APP_NAMES.map((n) => n.toLowerCase())).size).toBe(KNOWN_APP_NAMES.length);
    expect(new Set(KNOWN_APPS.map((a) => a.id)).size).toBe(KNOWN_APPS.length);
    for (const a of KNOWN_APPS) {
      expect(["act", "look", "person"]).toContain(a.use);
      expect(a.image || a.families?.length).toBeTruthy();
      for (const open of [a.open, ...(a.pages ?? []).map((p) => p.open)].flatMap((o) => (Array.isArray(o) ? o : [o]))) {
        const [key, value] = Object.entries(open)[0];
        expect(Object.keys(open)).toHaveLength(1);
        expect(value).toMatch(shapes[key]);
        if (key === "exe") expect(value).not.toMatch(/\\\.\./);
        if (key === "aumid") { const m = shapes.aumid.exec(value)!; expect(a.families).toContain(`${m[1]}_${m[2]}`.toLowerCase()); }
      }
    }
  });

  it("finds an app by id or name and a page by either way of naming it", () => {
    expect(knownApp("SETTINGS")?.app.id).toBe("settings");
    expect(knownApp("Settings > Night light")?.page?.id).toBe("nightlight");
    expect(knownApp("settings/display")?.page?.name).toBe("Display");
    for (const no of ["notepad", "C:\\Windows\\notepad.exe", "ms-settings:display", "settings/nothing"]) expect(knownApp(no)).toBeNull();
  });

  it("names a window's program as the helper does (the same cases as ScreenSelfTest SeeRules)", () => {
    const settings = "c:\\windows\\immersivecontrolpanel\\systemsettings.exe", mmc = "c:\\windows\\system32\\mmc.exe", explorer = "C:\\Windows\\explorer.exe";
    expect(knownAppName(settings, "Microsoft Windows", "windows.immersivecontrolpanel_cw5n1h2txyewy", "Settings")).toBe("Settings");
    expect(knownAppName(mmc, "Microsoft Windows", undefined, "Device Manager")).toBe("Device Manager");
    expect(knownAppName(mmc, "Microsoft Windows", undefined, "Something else")).toBeNull();
    expect(knownAppName(explorer, "Microsoft Windows", undefined, "Control Panel")).toBe("Control Panel");
    expect(knownAppName(explorer, "Microsoft Windows", undefined, "Power Options")).toBe("Control Panel > Power Options");
    expect(knownAppName(explorer, "Microsoft Windows", undefined, "Downloads")).toBe("File Explorer");
    expect(knownAppName(explorer, "Someone Else", undefined, "Downloads")).toBeNull();
    expect(knownAppName("c:\\program files\\nvidia corporation\\control panel client\\nvcplui.exe", null, "nvidiacorp.nvidiacontrolpanel_56jybvy8sckqj", "NVIDIA Control Panel")).toBe("NVIDIA Control Panel");
  });

  it("keeps Windows' admin tools for the person to look at, with the direct step to use instead", () => {
    for (const id of ["device-manager", "task-manager", "services", "disk-management", "registry-editor"]) {
      const a = KNOWN_APPS.find((x) => x.id === id)!;
      expect(a.use).toBe("person");
      expect(a.instead).toBeTruthy();
    }
    expect(KNOWN_APPS.find((x) => x.id === "explorer")!.use).toBe("look");
  });

  it("never lets Rig look at a program it may not act in", () => {
    const screen = (rules as unknown as { screen: { noLook: { images: string[] }; refuse: { images: string[] }[] } }).screen;
    const refused = new Set(screen.refuse.flatMap((r) => r.images));
    for (const image of screen.noLook.images) expect(refused.has(image)).toBe(true);
  });
});
