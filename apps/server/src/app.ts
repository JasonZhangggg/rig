// The Rig API. One Worker serves the website's files and, under /api,
// accounts (Better Auth), the PCs on each account, manuals, and checks of what the person's own AI found on their device.

import { Hono, type Context } from "hono";
import { getCookies } from "better-auth/cookies";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { addedKinds, checkRequest, cleanRecording, DELETE_WORD, exportFileName, rangeMs, shopFor, suggestUpgrades, type AddedKind, type ChatEvent, type DeleteAccountRequest, type HistoryPoint, type Identity, type MachineSync, type Range, type ServerConfig, SYNC_SEND_ALL } from "@rig/core";
import { manualRoutes } from "./routes-manuals";
import { gameRequirementsRoute } from "./requirements";
import { updateRoutes } from "./routes-updates";
import { authOptions, desktopOrigins, makeAuth, type Auth } from "./auth";
import { present, Store, type MachinePart } from "./db";
import type { Env } from "./env";
import { bestBuyFeed, type RetailFeed } from "./retail";
import { withAgent, type Fetch } from "./manuals";
import { connect, type Connection } from "./sql";

type User = { id: string; name: string; email: string };
type Vars = { user: User; store: Store; conn?: Connection; auth?: Auth };
export type C = Context<{ Bindings: Env; Variables: Vars }>;
export type AppHono = Hono<{ Bindings: Env; Variables: Vars }>;

export interface AppDeps {
  /** Opens the database for one request. Tests pass an in-memory Postgres. */
  database?: (env: Env) => Connection;
  /** Fetches maker sites (manual PDFs) and game pages. Tests pass a stand-in. */
  fetch?: Fetch;
  now?: () => Date;
  /** Waits between batches of shop lookups. Tests pass one that doesn't. */
  wait?: (ms: number) => Promise<void>;
}

const validId = (id: string) => /^[\w.-]{1,128}$/.test(id);

export function createApp(deps: AppDeps = {}) {
  const now = deps.now ?? (() => new Date());
  const database = deps.database ?? connect;
  // Workers can't share a database connection between requests, so each
  // request opens its own (Hyperdrive keeps the real connections warm).
  const dbFor = (c: C) => {
    let conn = c.get("conn");
    if (!conn) { conn = database(c.env); c.set("conn", conn); }
    return conn.db;
  };
  const authFor = (c: C) => {
    let a = c.get("auth");
    if (!a) { a = makeAuth(c.env, dbFor(c)); c.set("auth", a); }
    return a;
  };

  const app: AppHono = new Hono<{ Bindings: Env; Variables: Vars }>();

  // The desktop app calls from its own origin with a bearer token. The website is same-origin.
  app.use("/api/*", cors({
    origin: (o) => (desktopOrigins.includes(o) ? o : null),
    allowHeaders: ["content-type", "authorization"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    exposeHeaders: ["set-auth-token"],
    maxAge: 600,
  }));
  app.use("/api/*", async (c, next) => {
    await next();
    const conn = c.get("conn");
    if (!conn) return;
    let ctx: { waitUntil(p: Promise<unknown>): void } | undefined;
    try { ctx = c.executionCtx; } catch { /* no Workers context, as in tests */ }
    if (ctx) ctx.waitUntil(conn.close()); else await conn.close();
  });
  // A manual's page text can be several megabytes; everything else is small.
  const tooBig = (c: C) => c.json({ message: "That upload is too big." }, 413);
  const smallBody = bodyLimit({ maxSize: SMALL_BODY, onError: tooBig });
  const pagesBody = bodyLimit({ maxSize: 8 * 1024 * 1024, onError: tooBig });
  app.use("/api/*", (c, next) => (c.req.method === "PUT" && /^\/api\/machines\/[^/]+\/manuals\/[^/]+\/pages$/.test(c.req.path) ? pagesBody : smallBody)(c, next));

  app.on(["GET", "POST"], "/api/auth/*", (c) => authFor(c).handler(c.req.raw));

  app.get("/api/config", (c) => c.json<ServerConfig>({
    google: !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
    chat: true,
  }));

  updateRoutes(app);

  // Everything below needs an account.
  const signedIn = async (c: C, next: () => Promise<void>) => {
    const s = await authFor(c).api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ message: "Sign in first." }, 401);
    c.set("user", { id: s.user.id, name: s.user.name, email: s.user.email });
    c.set("store", new Store(dbFor(c)));
    await next();
  };
  for (const p of ["/api/me", "/api/me/*", "/api/machines", "/api/machines/*", "/api/games/*", "/api/chat"]) app.use(p, signedIn);

  app.get("/api/me", (c) => c.json(c.get("user")));

  app.get("/api/me/export", async (c) => {
    const out = await c.get("store").exportAccount(c.get("user").id, now());
    if (!out) return c.json({ message: "Sign in first." }, 401);
    c.header("content-disposition", `attachment; filename="${exportFileName(now())}"`);
    c.header("cache-control", "no-store");
    return c.json(out);
  });

  // Deleting the account takes every PC, all history and chat use with it. The app asks the person to type the word first.
  app.delete("/api/me", async (c) => {
    const body = await c.req.json().catch(() => null) as DeleteAccountRequest | null;
    if (body?.confirm !== DELETE_WORD) return c.json({ message: `Type ${DELETE_WORD} to confirm.` }, 400);
    await c.get("store").deleteAccount(c.get("user").id);
    const cookies = getCookies(authOptions(c.env, undefined));
    for (const { name, attributes: a } of [cookies.sessionToken, cookies.sessionData, cookies.dontRememberToken]) {
      deleteCookie(c, name, { path: a.path, domain: a.domain, secure: a.secure, httpOnly: a.httpOnly, sameSite: "Lax" });
    }
    return c.body(null, 204);
  });

  app.get("/api/machines", async (c) => {
    const rows = await c.get("store").machines(c.get("user").id, ["view", "identity"]);
    return c.json(rows.map((m) => present(m, now().getTime())));
  });

  /** The PC in the address, with only the parts of it the route uses; with none, just whether it's on this account. */
  const machine = async <P extends MachinePart = never>(c: C, parts: readonly P[] = []) => {
    const id = c.req.param("id")!;
    return validId(id) ? c.get("store").machine(c.get("user").id, id, parts) : null;
  };
  const notFound = (c: C) => c.json({ message: "That PC isn't on this account." }, 404);

  app.get("/api/machines/:id", async (c) => {
    const m = await machine(c, ["view", "identity"]);
    return m ? c.json(present(m, now().getTime())) : notFound(c);
  });

  app.patch("/api/machines/:id", async (c) => {
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    const patch = cleanIdentity(body);
    if (!patch) return c.json({ message: "Name must be 1 to 40 characters, color a hex code, the clean date a date, picks Rig's own part ids and part names 80 characters at most." }, 400);
    const ok = await c.get("store").rename(c.get("user").id, c.req.param("id"), patch, now());
    return ok ? c.body(null, 204) : notFound(c);
  });

  app.put("/api/machines/:id/sync", async (c) => {
    const id = c.req.param("id");
    const s = await c.req.json().catch(() => null) as MachineSync | null;
    if (!validId(id) || !isSync(s)) return c.json({ message: "That upload isn't in the shape Rig expects. Update the Rig app." }, 400);
    const reply = await c.get("store").sync(c.get("user").id, id, { ...s, view: { ...s.view, id }, identity: cleanIdentity((s.identity ?? {}) as Record<string, unknown>) ?? {} }, now());
    // The app left out parts it sent before, but the account has no copy of this PC to keep them from: it sends them all again.
    if (!reply) return c.json({ message: "This PC isn't on the account yet. Send all of it." }, SYNC_SEND_ALL);
    return c.json(reply);
  });

  app.get("/api/machines/:id/history", async (c) => {
    const range = (c.req.query("range") ?? "24h") as Range;
    if (!rangeMs[range]) return c.json({ message: "range must be 24h, 7d or 30d" }, 400);
    const m = await machine(c);
    if (!m) return notFound(c);
    return c.json(await c.get("store").history(c.get("user").id, m.id, now().getTime() - rangeMs[range]));
  });

  app.get("/api/machines/:id/changes", async (c) => { const m = await machine(c, ["changes"]); return m ? c.json(m.changes) : notFound(c); });
  app.get("/api/machines/:id/games", async (c) => { const m = await machine(c, ["games"]); return m ? c.json(m.games) : notFound(c); });
  app.get("/api/machines/:id/upgrades", async (c) => {
    const m = await machine(c, ["inventory"]);
    return m ? c.json(m.inventory ? suggestUpgrades(m.inventory) : []) : notFound(c);
  });

  // One feed per Worker instance, so its cache is shared by every request it serves.
  let retail: { key: string; feed: RetailFeed } | null = null;
  const feedFor = (env: Env) => {
    const key = env.BESTBUY_API_KEY;
    if (!key) return null;
    if (retail?.key !== key) retail = { key, feed: bestBuyFeed(key, deps.fetch ?? ((input, init) => fetch(input, init)), deps.wait) };
    return retail.feed;
  };

  app.get("/api/machines/:id/shop", async (c) => {
    const m = await machine(c, ["inventory"]);
    if (!m) return notFound(c);
    if (!m.inventory) return c.json(null);
    const feed = feedFor(c.env);
    if (!feed) return c.json(shopFor(m.inventory));
    let got = feed.get(now());
    if (got.refresh) {
      let ctx: { waitUntil(p: Promise<unknown>): void } | undefined;
      try { ctx = c.executionCtx; } catch { /* no Workers context, as in tests */ }
      // On Workers the lookups finish after the answer; the next visit gets them.
      if (ctx) ctx.waitUntil(got.refresh); else { await got.refresh; got = feed.get(now()); }
    }
    return c.json(shopFor(m.inventory, { from: feed.from, hits: got.hits }));
  });

  app.get("/api/machines/:id/events", async (c) => { const m = await machine(c, ["events"]); return m ? c.json(m.events) : notFound(c); });

  app.get("/api/machines/:id/recordings", async (c) => {
    const m = await machine(c);
    return m ? c.json(await c.get("store").recordings(c.get("user").id, m.id)) : notFound(c);
  });

  // Asked for on the website (or by the app for another PC): it waits for that PC's next sync.
  app.post("/api/machines/:id/recordings", async (c) => {
    const m = await machine(c, ["view", "identity"]);
    if (!m) return notFound(c);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    const req = checkRequest({ reason: body?.reason, minutes: body?.minutes, question: body?.question }, { id: newId(), by: "you", now: now() });
    if (typeof req === "string") return c.json({ message: req }, 400);
    const { info, created } = await c.get("store").requestRecording(c.get("user").id, m.id, req, now());
    return created ? c.json(info) : c.json({ message: `${present(m, now().getTime()).name} is already recording. Stop that one first, or wait for it to finish.` }, 409);
  });

  app.get("/api/machines/:id/recordings/:rid", async (c) => {
    const m = await machine(c);
    const r = m && validId(c.req.param("rid")) ? await c.get("store").recording(c.get("user").id, m.id, c.req.param("rid")) : null;
    return r ? c.json(r) : c.json({ message: "That recording isn't on this PC." }, 404);
  });

  // The desktop app's upload of a recording as it runs and when it finishes.
  app.put("/api/machines/:id/recordings/:rid", async (c) => {
    const m = await machine(c);
    if (!m) return notFound(c);
    const r = cleanRecording(await c.req.json().catch(() => null), m.id);
    if (!r || r.id !== c.req.param("rid")) return c.json({ message: "That recording isn't in the shape Rig expects. Update the Rig app." }, 400);
    await c.get("store").putRecording(c.get("user").id, m.id, r, now());
    return c.body(null, 204);
  });

  app.post("/api/machines/:id/recordings/:rid/stop", async (c) => {
    const m = await machine(c);
    const ok = m && validId(c.req.param("rid")) ? await c.get("store").stopRecording(c.get("user").id, m.id, c.req.param("rid"), now()) : false;
    return ok ? c.body(null, 204) : c.json({ message: "That recording isn't on this PC." }, 404);
  });

  const fetchFn = withAgent(deps.fetch ?? ((input, init) => fetch(input, init)));
  manualRoutes(app, { validId, machine, notFound, now, fetch: fetchFn });
  gameRequirementsRoute(app, { now, fetch: fetchFn });

  // Apps before the person's own AI asked Rig's server here. They show this as the answer's error.
  app.post("/api/chat", (c) => streamSSE(c, async (stream) => {
    const send = (e: ChatEvent) => stream.writeSSE({ data: JSON.stringify(e) });
    await send({ type: "error", message: "This version of Rig needs an update to answer questions. Rig now uses your own Claude: update Rig, then pick how its AI runs." });
    await send({ type: "done" });
  }));

  app.all("/api/*", (c) => c.json({ message: "Not found" }, 404));
  // Anything else is the website's files. The site lives at one address; a page opened at
  // another (the old workers.dev one, or www) moves there, so sign-in cookies stay on one site.
  app.all("*", (c) => {
    const site = new URL(c.env.WEB_ORIGIN);
    const url = new URL(c.req.url);
    if (site.protocol === "https:" && url.host !== site.host) return c.redirect(`${site.origin}${url.pathname}${url.search}`, 301);
    return c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.text("Not found", 404);
  });

  return app;
}

/** The largest request other than a manual's page text. */
const SMALL_BODY = 2 * 1024 * 1024;

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function cleanIdentity(body: Record<string, unknown> | null): Identity | null {
  if (!body || typeof body !== "object") return null;
  const out: Identity = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 40) return null;
    out.name = body.name.trim();
  }
  if (body.accent !== undefined) {
    if (typeof body.accent !== "string" || !/^#[0-9a-f]{6}$/i.test(body.accent)) return null;
    out.accent = body.accent;
  }
  if (body.cleanedAt !== undefined) {
    if (typeof body.cleanedAt !== "string" || Number.isNaN(Date.parse(body.cleanedAt))) return null;
    out.cleanedAt = new Date(body.cleanedAt).toISOString();
  }
  // Picks are short ids from Rig's own lists ("rx6700xt-xfx-qick319", "unsure:RX 6700 XT"), one per kind of part.
  if (body.picks !== undefined) {
    const p = body.picks as Record<string, unknown> | null;
    if (!p || typeof p !== "object" || Array.isArray(p)) return null;
    const picks: NonNullable<Identity["picks"]> = {};
    for (const [k, v] of Object.entries(p)) {
      if (!["case", "cooler", "gpu"].includes(k) || (v != null && (typeof v !== "string" || !/^[\w:+ .-]{1,60}$/.test(v)))) return null;
      if (typeof v === "string") picks[k as keyof typeof picks] = v;
    }
    out.picks = picks;
  }
  // The person's names for parts and the parts they added (partEdits.ts): short words by part, at most 60 parts.
  if (body.edits !== undefined) {
    const e = body.edits as Record<string, unknown> | null;
    if (!e || typeof e !== "object" || Array.isArray(e) || Object.keys(e).length > 60) return null;
    const edits: NonNullable<Identity["edits"]> = {};
    for (const [k, v] of Object.entries(e)) {
      const { name, kind } = (v ?? {}) as Record<string, unknown>;
      if (!/^[^\u0000-\u001f]{1,120}$/.test(k) || !v || typeof v !== "object") return null;
      if (name !== undefined && (typeof name !== "string" || name.trim().length > 80)) return null;
      if (kind !== undefined && !addedKinds.some((a) => a.kind === kind)) return null;
      if (typeof name === "string" && name.trim()) edits[k] = { name: name.replace(/\s+/g, " ").trim(), ...(kind ? { kind: kind as AddedKind } : {}) };
    }
    out.edits = edits;
  }
  return out;
}

function isSync(s: MachineSync | null): s is MachineSync {
  const part = (v: unknown, list: boolean) => v === undefined || (list ? Array.isArray(v) : !!v && typeof v === "object");
  return !!s && typeof s === "object" && !!s.view && typeof s.view === "object" && part(s.inventory, false) && part(s.facts, false)
    && Array.isArray(s.history) && part(s.changes, true) && part(s.games, true) && part(s.events, true)
    && s.history.every(isPoint);
}

const optional = (v: unknown, type: "number" | "string") => v == null || typeof v === type;

function isPoint(p: HistoryPoint | null): boolean {
  return !!p && typeof p.t === "number" && optional(p.fan, "number") && optional(p.game, "string")
    && ([p.cpuLoad, p.gpuLoad, p.mem, p.drive, p.board] as const).every((v) => optional(v, "number"));
}
