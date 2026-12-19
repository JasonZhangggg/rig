import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiUnavailable, CloudClient, serverDownText, unreachableText, wrongServerText, type ChatEvent, type ChatRequest, type GameRequirements, type LayoutReading,
  type ManualPage, type ManualTarget, type ReadLayoutRequest, type RigAi,
} from "../src";

const client = () => new CloudClient({ base: "/api" });

describe("CloudClient when the server is in trouble", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says the server isn't answering instead of passing on a bare 500", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 500, statusText: "Internal Server Error" }));
    await expect(client().account()).rejects.toThrow(serverDownText);
    await expect(client().signInEmail("a@b.co", "password1")).rejects.toThrow(serverDownText);
  });

  it("keeps the server's own words when it gives them", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ message: "Invalid email or password" }, { status: 401 }));
    await expect(client().signInEmail("a@b.co", "password1")).rejects.toThrow("Invalid email or password");
  });

  it("says it can't reach the server when the request never got there", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(client().machines()).rejects.toThrow(unreachableText);
  });

  it("gives up on a server that never starts answering", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    const done = expect(client().machines()).rejects.toThrow(unreachableText);
    await vi.advanceTimersByTimeAsync(30_000);
    await done;
    vi.useRealTimers();
  });

  it("logs each request's status and timing without its ids", async () => {
    const lines: string[] = [];
    vi.stubGlobal("fetch", async () => Response.json([]));
    await new CloudClient({ base: "/api", log: (level, msg) => lines.push(`${level} ${msg}`) }).machines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^info server: GET \/machines 200 in \d+ ms$/);
  });

  it("treats a signed-out account as no account, not an error", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ message: "Sign in first." }, { status: 401 }));
    await expect(client().account()).resolves.toBeNull();
  });
});

describe("CloudClient pointed at the wrong address", () => {
  afterEach(() => vi.unstubAllGlobals());
  const page = () => new Response("<!DOCTYPE html><html></html>", { status: 200, headers: { "content-type": "text/html" } });

  it("says so in plain words instead of a JSON parse error", async () => {
    vi.stubGlobal("fetch", async () => page());
    await expect(client().machines()).rejects.toThrow(wrongServerText);
  });

  it("says so when the desktop starts a browser sign-in", async () => {
    vi.stubGlobal("fetch", async () => page());
    const desktop = new CloudClient({ base: "", token: { get: async () => null, set: async () => {} }, openUrl: () => {} });
    await expect(desktop.signInWithBrowser!()).rejects.toThrow(wrongServerText);
  });
});

describe("CloudClient manuals", () => {
  afterEach(() => vi.unstubAllGlobals());

  const target: ManualTarget = { part: "board", kind: "motherboard", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI", source: "detected" };
  const manual = { id: "m 1", machineId: "pc", part: "board", kind: "motherboard", maker: "ASUS", model: "X", title: "X manual", source: "found", indexed: false, diagrams: [], addedAt: "2026-11-18T00:00:00.000Z" };

  /** Answers every request with `answer` and records method, address and body. */
  function server(answer: (url: string) => Response) {
    const seen: { method: string; url: string; body?: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      seen.push({ method: init.method ?? "GET", url, body: init.body ? JSON.parse(init.body as string) : undefined });
      return answer(url);
    });
    return seen;
  }

  it("calls the paths in the API", async () => {
    const seen = server((url) => (url.endsWith("/find") ? Response.json({ manual }) : url.includes("/search") ? Response.json([]) : url.endsWith("/manuals") ? Response.json([manual]) : new Response(null, { status: 204 })));
    const c = client();
    expect(await c.manuals("pc 1")).toEqual([manual]);
    expect(await c.findManual!("pc 1", target)).toEqual(manual);
    await c.searchManuals("pc 1", "front panel", { manualId: "m 1", limit: 5 });
    await c.searchManuals("pc 1", "F_PANEL");
    await c.removeManual("pc 1", "m 1");
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      "GET /api/machines/pc%201/manuals",
      "POST /api/machines/pc%201/manuals/find",
      "GET /api/machines/pc%201/manuals/search?q=front%20panel&manual=m%201&limit=5",
      "GET /api/machines/pc%201/manuals/search?q=F_PANEL",
      "DELETE /api/machines/pc%201/manuals/m%201",
    ]);
    expect(seen[1].body).toEqual({ target });
  });

  it("sends an added file's details and the pages read, and reads one page back", async () => {
    const seen = server((url) => (url.endsWith("/pages/3") ? Response.json({ message: "That page hasn't been read." }, { status: 404 }) : url.endsWith("/pages/2") ? Response.json({ n: 2, text: "two" }) : Response.json(manual)));
    const c = client();
    await c.addManualFile("pc", target, { name: "board.pdf", bytes: 1234 });
    await c.saveManualPages("pc", "m1", [{ n: 1, text: "one" }], [{ page: 1, kind: "board-layout", label: "Board layout" }]);
    expect(await c.manualPage("pc", "m1", 2)).toEqual({ n: 2, text: "two" });
    expect(await c.manualPage("pc", "m1", 3)).toBeNull();
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      "POST /api/machines/pc/manuals",
      "PUT /api/machines/pc/manuals/m1/pages",
      "GET /api/machines/pc/manuals/m1/pages/2",
      "GET /api/machines/pc/manuals/m1/pages/3",
    ]);
    expect(seen[0].body).toEqual({ target, name: "board.pdf", bytes: 1234 });
    expect(seen[1].body).toEqual({ pages: [{ n: 1, text: "one" }], diagrams: [{ page: 1, kind: "board-layout", label: "Board layout" }] });
  });

  it("downloads the PDF's bytes, and passes on the server's reason when it can't", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7");
    server(() => new Response(pdf, { headers: { "content-type": "application/pdf" } }));
    const buf = await client().manualFile("pc", "m1");
    expect(new Uint8Array(buf)).toEqual(pdf);
    server(() => Response.json({ message: "This manual was added from a file, so only the device it was added on has it." }, { status: 404 }));
    await expect(client().manualFile("pc", "m1")).rejects.toThrow(/added from a file/);
  });
});

/** A pretend AI on this device: records what it was asked and answers with `found`. */
function fakeAi(over: Partial<RigAi> = {}) {
  const asked: { req?: ChatRequest; manual?: ManualTarget; game?: string; layout?: { page: ReadLayoutRequest; board: { maker: string; model: string } }; facts?: { pages: ManualPage[]; board: { maker: string; model: string } } } = {};
  const ai: RigAi = {
    status: async () => ({ mode: "api-key", state: "ready", end: "abcd" }),
    ask: async (req, onEvent) => { asked.req = req; onEvent({ type: "text", text: "Hi." }); onEvent({ type: "done" }); },
    findManual: async (t) => { asked.manual = t; return { url: "https://dlcdnets.asus.com/b650.pdf", title: "B650 manual" }; },
    findRequirements: async (game) => { asked.game = game; return { requirements: requirements(game), url: "https://store.steampowered.com/app/1" }; },
    readBoardLayout: async (page, board) => { asked.layout = { page, board }; return reading; },
    readManualFacts: async (pages, board) => { asked.facts = { pages, board }; return { maxMemoryGb: { value: 192, page: pages[0].n } }; },
    ...over,
  };
  return { ai, asked };
}
const requirements = (game: string): GameRequirements => ({ game, minimum: { memoryGb: 8 }, source: { url: "https://store.steampowered.com/app/1", label: "Steam store page" }, readAt: "2026-12-02T00:00:00.000Z" });
const reading: LayoutReading = { form: "atx", board: [0, 0, 100, 100], items: [["CPU_FAN1", "fan", 1, 1, 5, 5]] };

/** Answers each request with what `answer` gives for it, and records method, address and body. */
function serve(answer: (url: string, body: Record<string, unknown> | undefined) => Response) {
  const seen: { method: string; url: string; body?: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    seen.push({ method: init.method ?? "GET", url, body });
    return answer(url, body);
  });
  return seen;
}

describe("CloudClient chat", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the person's own AI with the conversation, each answer's mark and the chat's id, and never Rig's server", async () => {
    const seen = serve(() => new Response(null, { status: 500 }));
    const { ai, asked } = fakeAi();
    const events: ChatEvent[] = [];
    await new CloudClient({ base: "/api", ai }).chat("pc", [{ id: "1", from: "you", text: "Hi" }, { id: "2", from: "rig", text: "Hello.", seal: "device:clean", sources: [] }, { id: "3", from: "you", text: "Faster?" }], (e) => events.push(e));
    expect(asked.req?.messages).toEqual([{ from: "you", text: "Hi" }, { from: "rig", text: "Hello.", seal: "device:clean" }, { from: "you", text: "Faster?" }]);
    expect(asked.req?.chatId).toBe("1");
    expect(asked.req?.view).toBeUndefined();
    expect(events).toEqual([{ type: "text", text: "Hi." }, { type: "done" }]);
    expect(seen).toEqual([]);
  });

  it("says plainly what to do when no AI is chosen, or the chosen one can't answer", async () => {
    const none: ChatEvent[] = [];
    await client().chat("pc", [{ id: "1", from: "you", text: "Hi" }], (e) => none.push(e));
    expect(none).toEqual([{ type: "error", message: "Choose how Rig's AI runs in Settings, then try again." }, { type: "done" }]);
    const words = "You picked MCP, so ask Rig in Claude.";
    const { ai } = fakeAi({ ask: async () => { throw new AiUnavailable({ mode: "mcp", state: "waiting" }, words); } });
    const mcp: ChatEvent[] = [];
    await new CloudClient({ base: "/api", ai }).chat("pc", [{ id: "1", from: "you", text: "Hi" }], (e) => mcp.push(e));
    expect(mcp).toEqual([{ type: "error", message: words }, { type: "done" }]);
  });
});

describe("CloudClient lookups with the person's own AI", () => {
  afterEach(() => vi.unstubAllGlobals());
  const target: ManualTarget = { part: "board", kind: "motherboard", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI", source: "detected" };
  const manual = { id: "m1", machineId: "pc", part: "board", kind: "motherboard", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI", title: "B650 manual", source: "found", indexed: true, diagrams: [], addedAt: "2026-11-18T00:00:00.000Z" };

  it("finds a manual the account doesn't know with the AI, and gives what the server kept after checking it", async () => {
    const seen = serve((_url, body) => Response.json(body?.found ? { manual } : { manual: null, lookup: true }));
    const { ai, asked } = fakeAi();
    expect(await new CloudClient({ base: "/api", ai }).findManual("pc", target)).toEqual(manual);
    expect(asked.manual).toEqual(target);
    expect(seen.map((s) => s.body)).toEqual([{ target }, { target, found: { url: "https://dlcdnets.asus.com/b650.pdf", title: "B650 manual" } }]);
  });

  it("doesn't ask the AI for a manual the account already has", async () => {
    serve(() => Response.json({ manual }));
    const { ai, asked } = fakeAi();
    expect(await new CloudClient({ base: "/api", ai }).findManual("pc", target)).toEqual(manual);
    expect(asked.manual).toBeUndefined();
  });

  it("tells the server when the AI found nothing, and says what to do when no AI is chosen", async () => {
    const seen = serve((_url, body) => Response.json(body && "found" in body ? { manual: null } : { manual: null, lookup: true }));
    const { ai } = fakeAi({ findManual: async () => null });
    expect(await new CloudClient({ base: "/api", ai }).findManual("pc", target)).toBeNull();
    expect(seen[1].body).toEqual({ target, found: null });
    await expect(client().findManual("pc", target)).rejects.toThrow("Choose how Rig's AI runs in Settings, then try again.");
  });

  it("says why the server couldn't use the address the AI found, rather than that there's no manual", async () => {
    serve((_url, body) => Response.json(body?.found ? { manual: null, problem: "files.example.com isn't ASUS's own site (asus.com)." } : { manual: null, lookup: true }));
    const { ai } = fakeAi();
    await expect(new CloudClient({ base: "/api", ai }).findManual("pc", target)).rejects.toThrow("Rig found an address, but couldn't use it: files.example.com isn't ASUS's own site (asus.com).");
  });

  it("adds a manual from a link the person pasted, and passes on why the server couldn't use one", async () => {
    const seen = serve((_url, body) => Response.json((body?.found as { url: string }).url.includes("asus.com") ? { manual } : { manual: null, problem: "files.example.com isn't ASUS's own site (asus.com)." }));
    const c = new CloudClient({ base: "/api" });
    expect(await c.addManualLink("pc", target, "https://dlcdnets.asus.com/b650.pdf")).toEqual(manual);
    expect(seen[0].body).toEqual({ target, found: { url: "https://dlcdnets.asus.com/b650.pdf", title: "" }, given: true });
    await expect(c.addManualLink("pc", target, "https://files.example.com/b650.pdf")).rejects.toThrow(/isn't ASUS's own site/);
  });

  it("looks up a game's requirements with the AI and keeps what the server checked", async () => {
    const seen = serve((_url, body) => Response.json(body?.found ? { requirements: requirements("Hades II") } : { requirements: null, lookup: true }));
    const { ai, asked } = fakeAi();
    expect(await new CloudClient({ base: "/api", ai }).gameRequirements("Hades II")).toEqual(requirements("Hades II"));
    expect(asked.game).toBe("Hades II");
    expect(seen.map((s) => s.url)).toEqual(["/api/games/requirements", "/api/games/requirements"]);
    expect(seen[1].body).toEqual({ game: "Hades II", found: { requirements: requirements("Hades II"), url: "https://store.steampowered.com/app/1" } });
  });

  it("reads a board's layout drawing with the AI when the server gives this PC the read", async () => {
    const seen = serve((url, body) => (url.endsWith("/manuals") ? Response.json([manual]) : body?.reading ? Response.json({ status: "done" }) : Response.json({ status: "none", read: true })));
    const { ai, asked } = fakeAi();
    const page: ReadLayoutRequest = { page: 12, image: "aGk=", mediaType: "image/png", width: 800, height: 600 };
    expect(await new CloudClient({ base: "/api", ai }).readBoardLayout("pc", "m1", page)).toEqual({ status: "done" });
    expect(asked.layout).toEqual({ page, board: { maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI" } });
    expect(seen.filter((s) => s.method === "POST").map((s) => s.body)).toEqual([{ page: 12 }, { page: 12, reading }]);
  });

  it("reads a board manual's facts from the account's spec and slot pages with the AI, tied to that manual", async () => {
    const diagrams = [{ page: 3, kind: "specs", label: "Specifications" }, { page: 7, kind: "memory-slots", label: "Memory slot order" }, { page: 12, kind: "board-layout", label: "Board layout" }];
    serve((url) => (url.endsWith("/manuals") ? Response.json([{ ...manual, indexed: true, diagrams }]) : Response.json({ n: Number(/pages\/(\d+)/.exec(url)?.[1]), text: "4 DDR5 slots, up to 192 GB" })));
    const { ai, asked } = fakeAi();
    expect(await new CloudClient({ base: "/api", ai }).manualFacts("pc", "m1")).toEqual({ manualId: "m1", maxMemoryGb: { value: 192, page: 3 } });
    expect(asked.facts?.pages.map((p) => p.n)).toEqual([3, 7]);
    expect(asked.facts?.board).toEqual({ maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI" });
    // With no AI it fails rather than answering "none", so the screens don't keep the manual as having no facts.
    await expect(client().manualFacts("pc", "m1")).rejects.toThrow();
  });

  it("leaves a board's read to another PC when this one has it or can't read it", async () => {
    const seen = serve((url) => (url.endsWith("/manuals") ? Response.json([manual]) : Response.json({ status: "reading" })));
    const { ai, asked } = fakeAi();
    const page: ReadLayoutRequest = { page: 12, image: "aGk=", mediaType: "image/png", width: 800, height: 600 };
    expect(await new CloudClient({ base: "/api", ai }).readBoardLayout("pc", "m1", page)).toEqual({ status: "reading" });
    expect(asked.layout).toBeUndefined();
    expect(await client().readBoardLayout("pc", "m1", page)).toEqual({ status: "none" });
    expect(seen.filter((s) => s.method === "POST")).toHaveLength(1);
  });
});

describe("CloudClient on a website tab", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("stops asking for a PC while the tab is in the background, and catches up when it's shown", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { asked.push(url); return Response.json(url.endsWith("/recordings") ? [] : { id: "pc1" }); });
    const page = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
    page.visibilityState = "visible";
    vi.stubGlobal("document", page);
    const views: unknown[] = [];
    const stop = client().watch("pc1", (pc) => views.push(pc));
    const stopRecs = client().watchRecordings("pc1", () => {});
    await vi.advanceTimersByTimeAsync(31_000);
    expect(asked).toHaveLength(6);

    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(asked).toHaveLength(6);

    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveLength(8);
    expect(views).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(asked).toHaveLength(10);

    stop(); stopRecs();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveLength(10);
  });
});
