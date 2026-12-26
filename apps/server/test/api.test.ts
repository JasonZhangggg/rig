import { sql } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { desktopClientId, type DataExport, type MachineSync, type PC, type Recording, type RecordingInfo, type SyncReply } from "@rig/core";
import { demoEvents, demoRecording, fixtures } from "@rig/core/demo";
import { Store } from "../src/db";
import { ORIGIN, readEvents, setup, syncPayload } from "./helpers";

afterEach(() => { vi.useRealTimers(); });

describe("accounts", () => {
  it("signs up on the website and reads the account", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("jo@example.com");
    const me = await call("/api/me", { cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ email: "jo@example.com", name: "jo" });
    expect((await call("/api/me")).status).toBe(401);
  });

  it("signs the desktop app in with a code approved on the website", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call, signUp } = await setup();
    const cookie = await signUp("sam@example.com");

    expect((await call("/api/auth/device/code", { method: "POST", json: { client_id: "someone-else" } })).status).toBe(400);
    const start = await (await call("/api/auth/device/code", { method: "POST", json: { client_id: desktopClientId } })).json() as Record<string, string>;
    expect(start.verification_uri_complete).toBe(`${ORIGIN}/app/?user_code=${start.user_code}`);

    const poll = () => call("/api/auth/device/token", { method: "POST", json: { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: start.device_code, client_id: desktopClientId } });
    expect((await (await poll()).json() as { error: string }).error).toBe("authorization_pending");

    expect((await call(`/api/auth/device?user_code=${start.user_code}`, { cookie })).status).toBe(200);
    const ok = await call("/api/auth/device/approve", { method: "POST", json: { userCode: start.user_code }, cookie });
    expect(ok.status).toBe(200);

    vi.setSystemTime(Date.now() + 6000);
    const done = await poll();
    const body = await done.json() as { access_token: string; token_type: string };
    expect(done.status).toBe(200);
    expect(body.token_type).toBe("Bearer");
    const me = await (await call("/api/me", { token: body.access_token })).json() as { email: string };
    expect(me.email).toBe("sam@example.com");
  });

  it("limits sign-in tries per caller, not for everyone at once", async () => {
    const { call } = await setup();
    const tryFrom = (ip: string) => call("/api/auth/sign-in/email", {
      method: "POST", json: { email: "nobody@example.com", password: "wrong password" },
      headers: { origin: ORIGIN, "cf-connecting-ip": ip },
    });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await tryFrom("203.0.113.1")).status);
    expect(statuses).toEqual([401, 401, 401, 429]);
    expect((await tryFrom("203.0.113.2")).status).toBe(401);
  });

  it("lets the desktop app call from its own origin", async () => {
    const { call } = await setup();
    const res = await call("/api/me", { method: "OPTIONS", headers: { origin: "http://tauri.localhost", "access-control-request-method": "GET" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://tauri.localhost");
    const other = await call("/api/me", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "GET" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("PCs", () => {
  it("shows an uploaded PC on the website, with history, and keeps it private", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ana@example.com");
    const s = await syncPayload();
    const id = s.inventory.machine.id;

    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: { nope: 1 }, cookie })).status).toBe(400);
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie })).status).toBe(200);

    const list = await (await call("/api/machines", { cookie })).json() as { id: string; online: boolean; name: string }[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, online: true });

    const hist = await (await call(`/api/machines/${id}/history?range=24h`, { cookie })).json() as unknown[];
    expect(hist).toHaveLength(2);
    expect((await call(`/api/machines/${id}/history?range=1y`, { cookie })).status).toBe(400);
    const ups = await (await call(`/api/machines/${id}/upgrades`, { cookie })).json() as unknown[];
    expect(Array.isArray(ups)).toBe(true);
    const shop = await (await call(`/api/machines/${id}/shop`, { cookie })).json() as { demo: boolean; items: unknown[] } | null;
    expect(shop === null || (shop.demo === true && shop.items.length > 0)).toBe(true);

    const other = await signUp("eve@example.com");
    expect((await call(`/api/machines/${id}`, { cookie: other })).status).toBe(404);
    expect((await call(`/api/machines/${id}/shop`, { cookie: other })).status).toBe(404);
    expect(await (await call("/api/machines", { cookie: other })).json()).toEqual([]);
  });

  it("reads only what each page shows, so the website's refresh every 15 seconds stays small", async () => {
    const { call, signUp, queries } = await setup();
    const cookie = await signUp("lee@example.com");
    const step = { kind: "fix" as const, action: "power-plan", value: "balanced" };
    const changes = Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, title: "Power plan to Balanced", at: new Date(Date.now() - i * 60_000).toISOString(), steps: [step], state: "applied" }));
    const s = await syncPayload({ changes: changes as never });
    const id = s.inventory.machine.id;
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie })).status).toBe(200);

    // Each column of the PC's row that a request reads from the database.
    const read = async (path: string) => {
      queries.length = 0;
      const res = await call(path, { cookie });
      expect(res.status).toBe(200);
      const body = await res.json();
      const cols = queries.filter((q) => /^select\b.*\bfrom "machine"/s.test(q))
        .flatMap((q) => [...q.slice(0, q.indexOf(' from "machine"')).matchAll(/"(\w+)"/g)].map((m) => m[1]));
      return { body, cols: [...new Set(cols)].sort() };
    };
    const pc = await read(`/api/machines/${id}`);
    expect(pc.body).toMatchObject({ id, online: true });
    expect(pc.cols).toEqual(["id", "identity", "identity_at", "synced_at", "view"]);
    expect((await read("/api/machines")).cols).toEqual(["id", "identity", "identity_at", "synced_at", "view"]);
    expect((await read(`/api/machines/${id}/recordings`)).cols).toEqual(["id", "synced_at"]);
    const list = await read(`/api/machines/${id}/changes`);
    expect(list.body).toHaveLength(200);
    expect(list.cols).toEqual(["changes", "id", "synced_at"]);
  });

  it("keeps what the app left out of an upload because it hadn't changed, and asks for all of it for a PC it doesn't have", async () => {
    const { call, signUp, queries } = await setup();
    const cookie = await signUp("kai@example.com");
    const change = { id: "c1", title: "Power plan to Balanced", at: new Date().toISOString(), steps: [{ kind: "fix", action: "power-plan", value: "balanced" }], state: "applied" };
    const s = await syncPayload({ changes: [change] as never, games: [{ name: "Cyberpunk 2077", hours: 3 }] as never, events: [] });
    const id = s.inventory.machine.id;
    const { inventory: _i, facts: _f, changes: _c, games: _g, events: _e, ...slim } = s;
    // Before the PC is on the account there's nothing to keep, so the app is asked for all of it.
    const first = await call(`/api/machines/${id}/sync`, { method: "PUT", json: slim, cookie });
    expect(first.status).toBe(409);
    expect(await (await call("/api/machines", { cookie })).json()).toEqual([]);
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie })).status).toBe(200);
    const upgrades = await (await call(`/api/machines/${id}/upgrades`, { cookie })).json() as unknown[];
    expect(upgrades.length).toBeGreaterThan(0);
    queries.length = 0;
    const later = { ...slim, view: { ...s.view, name: "Atlas, later" }, history: [{ t: Date.now() + 600_000, cpu: 72, gpu: 66, busy: true }] };
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: later, cookie })).status).toBe(200);
    // Only what came is written.
    const write = queries.find((q) => /^update "machine"/.test(q))!;
    expect([...write.slice(0, write.indexOf(" where ")).matchAll(/"(\w+)" =/g)].map((m) => m[1]).sort()).toEqual(["identity", "identity_at", "synced_at", "view"]);
    expect(await (await call(`/api/machines/${id}/changes`, { cookie })).json()).toEqual([expect.objectContaining({ id: "c1" })]);
    expect(await (await call(`/api/machines/${id}/games`, { cookie })).json()).toEqual([expect.objectContaining({ name: "Cyberpunk 2077" })]);
    expect(await (await call(`/api/machines/${id}/upgrades`, { cookie })).json()).toEqual(upgrades);
    expect((await (await call(`/api/machines/${id}/history?range=24h`, { cookie })).json() as unknown[]).length).toBe(3);
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: { ...slim, changes: "nope" }, cookie })).status).toBe(400);
  });

  it("keeps the parts' facts an upload left out because they hadn't changed, and asks for them when it has other ones", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("kai@example.com");
    const s = await syncPayload(), id = s.inventory.machine.id, units = [{ part: "gpu" as const, id: "gpu-1", name: "Card", facts: { "gpu.bios": "94.04" } }];
    const put = (view: object) => call(`/api/machines/${id}/sync`, { method: "PUT", json: { ...s, view: { ...s.view, ...view } }, cookie });
    const got = async () => (await (await call(`/api/machines/${id}`, { cookie })).json()) as { units?: unknown; name: string };
    // Nothing kept yet: the app is asked for all of it.
    expect((await put({ unitsId: "a" })).status).toBe(409);
    const first = await put({ units, unitsId: "a" });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ keepsUnits: true });
    expect((await put({ unitsId: "a", summary: "Later" })).status).toBe(200);
    expect(await got()).toMatchObject({ units, summary: "Later" });
    expect((await put({ unitsId: "b" })).status).toBe(409);
    expect(await got()).toMatchObject({ units });
    // An app from before these facts, or one whose helper has none, takes them away.
    expect((await put({})).status).toBe(200);
    expect((await got()).units).toBeUndefined();
  });

  it("keeps fan speed, game and each part's readings per point, and still takes points from older apps", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("kit@example.com");
    const t = Date.now();
    const s = await syncPayload({
      history: [
        { t: t - 1_200_000, cpu: 48, gpu: 40, busy: false },
        { t: t - 600_000, cpu: 66, gpu: 79, busy: true, fan: 2140, game: "Cyberpunk 2077", cpuLoad: 64, gpuLoad: 97, mem: 41.4, drive: 47, board: 39 },
        { t, cpu: 52, gpu: 44, busy: false, fan: null, game: null },
      ],
    });
    const id = s.inventory.machine.id;
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie })).status).toBe(200);

    const hist = await (await call(`/api/machines/${id}/history?range=24h`, { cookie })).json();
    const none = { cpuLoad: null, gpuLoad: null, mem: null, drive: null, board: null };
    expect(hist).toEqual([
      { t: t - 1_200_000, cpu: 48, gpu: 40, busy: false, fan: null, game: null, ...none },
      { t: t - 600_000, cpu: 66, gpu: 79, busy: true, fan: 2140, game: "Cyberpunk 2077", cpuLoad: 64, gpuLoad: 97, mem: 41, drive: 47, board: 39 },
      { t, cpu: 52, gpu: 44, busy: false, fan: null, game: null, ...none },
    ]);

    const resent = await syncPayload({ history: [{ t: t - 600_000, cpu: 66, gpu: 79, busy: true, fan: 2300, game: "Balatro" }] });
    await call(`/api/machines/${id}/sync`, { method: "PUT", json: resent, cookie });
    const again = await (await call(`/api/machines/${id}/history?range=24h`, { cookie })).json() as { fan: number; game: string }[];
    expect(again[1]).toMatchObject({ fan: 2300, game: "Balatro" });

    const bad = await syncPayload({ history: [{ t, cpu: 50, gpu: 40, busy: false, fan: "fast" as unknown as number }] });
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: bad, cookie })).status).toBe(400);
    const badMem = await syncPayload({ history: [{ t, cpu: 50, gpu: 40, busy: false, mem: "most" as unknown as number }] });
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: badMem, cookie })).status).toBe(400);
  });

  it("shows changes an older app uploaded as fix steps", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("lee@example.com");
    const row = ["Game Mode", "Off", "On"];
    const old = { id: "c1", machineId: "x", at: "2026-11-01T10:00:00.000Z", title: "Turned Game Mode on", by: "you", status: "applied", why: "", result: "", diff: [row],
      applied: [{ call: { kind: "windows.gameMode", enabled: true }, undo: { kind: "windows.gameMode", enabled: false }, row }] };
    const s = { ...(await syncPayload()), changes: [old] } as unknown as Awaited<ReturnType<typeof syncPayload>>;
    const id = s.inventory.machine.id;
    expect((await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie })).status).toBe(200);
    expect(await (await call(`/api/machines/${id}/changes`, { cookie })).json()).toEqual([{ ...old, tier: 1,
      applied: [{ step: { kind: "fix", call: { kind: "windows.gameMode", enabled: true } }, undo: { kind: "fix", call: { kind: "windows.gameMode", enabled: false } }, rows: [row] }] }]);
  });

  it("keeps the newest name, whether it was changed on the website or the PC", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call, signUp } = await setup();
    const cookie = await signUp("lee@example.com");
    const s = await syncPayload({ identity: { name: "Desk" }, identityAt: new Date(Date.now() - 60_000).toISOString() });
    const id = s.inventory.machine.id;
    await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie });

    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { name: "" }, cookie })).status).toBe(400);
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { name: "Big Box", accent: "#ea5a72" }, cookie })).status).toBe(204);

    // The PC still has its older name: the website's wins and comes back in the reply.
    const reply = await (await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie })).json() as { identity: { name: string } };
    expect(reply.identity.name).toBe("Big Box");
    expect((await (await call(`/api/machines/${id}`, { cookie })).json() as { name: string }).name).toBe("Big Box");

    // Renamed on the PC afterwards: the PC's wins.
    vi.setSystemTime(Date.now() + 60_000);
    const newer = { ...s, identity: { name: "Studio" }, identityAt: new Date().toISOString() };
    const r2 = await (await call(`/api/machines/${id}/sync`, { method: "PUT", json: newer, cookie })).json() as { identity: { name: string } };
    expect(r2.identity.name).toBe("Studio");
  });

  it("keeps which graphics card the person picked, and refuses anything but Rig's own part ids", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("kai@example.com");
    const s = await syncPayload();
    const id = s.inventory.machine.id;
    await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie });
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { picks: { gpu: "<b>x</b>" } }, cookie })).status).toBe(400);
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { picks: { psu: "x" } }, cookie })).status).toBe(400);
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { picks: { gpu: "rx6700xt-xfx-qick319" } }, cookie })).status).toBe(204);
    expect((await (await call(`/api/machines/${id}`, { cookie })).json() as { picks: unknown }).picks).toEqual({ gpu: "rx6700xt-xfx-qick319" });
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { picks: { gpu: "unsure:RX 6700 XT" } }, cookie })).status).toBe(204);
  });

  it("keeps the names the person gave parts, shows them on the website and lets them be taken back", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ari@example.com");
    const s = await syncPayload();
    const id = s.inventory.machine.id;
    await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie });
    const get = async () => (await (await call(`/api/machines/${id}`, { cookie })).json()) as PC;
    const before = (await get()).parts!.gpu.name;
    const edits = { gpu: { name: "ASUS DUAL RTX 4070 SUPER" }, "added:fans-arctic": { name: "Arctic P12 PWM", kind: "fans" } };
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { edits }, cookie })).status).toBe(204);
    const pc = await get();
    expect(pc.parts!.gpu).toMatchObject({ name: "ASUS DUAL RTX 4070 SUPER", maker: "ASUS" });
    expect(pc.parts!["added:fans-arctic"]).toMatchObject({ name: "Arctic P12 PWM", type: "Case fans" });
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { edits: {} }, cookie })).status).toBe(204);
    expect((await get()).parts!.gpu.name).toBe(before);
    expect((await get()).parts!["added:fans-arctic"]).toBeUndefined();
    // Nothing but short names and Rig's own kinds of part.
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { edits: { gpu: { name: "x".repeat(81) } } }, cookie })).status).toBe(400);
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { edits: { x: { name: "A", kind: "toaster" } } }, cookie })).status).toBe(400);
    expect((await call(`/api/machines/${id}`, { method: "PATCH", json: { edits: [] }, cookie })).status).toBe(400);
  });

  it("keeps a minimised PC online between its 30-minute uploads, and marks it offline after", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call, signUp } = await setup();
    const cookie = await signUp("kim@example.com");
    const s = await syncPayload();
    await call(`/api/machines/${s.inventory.machine.id}/sync`, { method: "PUT", json: s, cookie });
    const online = async () => ((await (await call("/api/machines", { cookie })).json()) as { online: boolean }[])[0].online;
    const start = Date.now();
    vi.setSystemTime(start + 35 * 60_000);
    expect(await online()).toBe(true);
    vi.setSystemTime(start + 45 * 60_000);
    expect(await online()).toBe(false);
  });
});

describe("asking from an app before the person's own AI", () => {
  it("tells it to update, because Rig's server no longer answers questions", async () => {
    const t = await setup();
    const cookie = await t.signUp("max@example.com");
    const s = await syncPayload();
    await t.call(`/api/machines/${s.inventory.machine.id}/sync`, { method: "PUT", json: s, cookie });
    const res = await t.call("/api/chat", { method: "POST", json: { machineId: s.inventory.machine.id, messages: [{ from: "you", text: "Why does my game stutter?" }] }, cookie });
    expect(await readEvents(res)).toEqual([
      { type: "error", message: "This version of Rig needs an update to answer questions. Rig now uses your own Claude: update Rig, then pick how its AI runs." },
      { type: "done" },
    ]);
  });
});

describe("recordings and Windows events", () => {
  const NOW = new Date(2026, 10, 17, 21, 0).getTime();
  const demo = () => demoRecording(fixtures.atlas.inv, NOW);

  async function pcSetup() {
    const t = await setup();
    const cookie = await t.signUp("ada@example.com");
    const s = await syncPayload();
    const id = s.inventory.machine.id;
    const sync = async (extra: Partial<MachineSync> = {}) => (await t.call(`/api/machines/${id}/sync`, { method: "PUT", json: { ...s, history: [], ...extra }, cookie })).json() as Promise<SyncReply>;
    await sync();
    const base = `/api/machines/${id}/recordings`;
    const list = async () => (await t.call(base, { cookie })).json() as Promise<RecordingInfo[]>;
    return { ...t, cookie, s, id, sync, base, list };
  }

  it("holds a request made on the web until the PC picks it up, then follows it to the end", async () => {
    const { call, cookie, base, sync, list } = await pcSetup();
    const made = await call(base, { method: "POST", json: { reason: "Catch the black screen", minutes: 45 }, cookie });
    expect(made.status).toBe(200);
    const info = await made.json() as RecordingInfo;
    expect(info).toMatchObject({ state: "pending", by: "you", minutes: 45, sampleCount: 0 });
    expect((await call(base, { method: "POST", json: { reason: "Another", minutes: 5 }, cookie })).status).toBe(409);
    expect((await call(base, { method: "POST", json: { reason: "", minutes: 5 }, cookie })).status).toBe(400);

    const reply = await sync();
    expect(reply.recordings!.start.map((r) => r.id)).toEqual([info.id]);
    expect(reply.recordings!.stop).toEqual([]);

    const running: Recording = { ...demo(), ...reply.recordings!.start[0], state: "recording", startedAt: Date.now(), endsAt: Date.now() + 45 * 60_000, finishedAt: undefined, headline: undefined };
    expect((await call(`${base}/${info.id}`, { method: "PUT", json: running, cookie })).status).toBe(204);
    expect((await sync()).recordings).toEqual({ start: [], stop: [] });
    expect((await list())[0]).toMatchObject({ id: info.id, state: "recording", sampleCount: running.samples.length });

    expect((await call(`${base}/${info.id}/stop`, { method: "POST", json: {}, cookie })).status).toBe(204);
    expect((await sync()).recordings!.stop).toEqual([info.id]);

    await call(`${base}/${info.id}`, { method: "PUT", json: { ...running, state: "cancelled", finishedAt: NOW, headline: "The graphics driver stopped and recovered." }, cookie });
    expect((await sync()).recordings).toEqual({ start: [], stop: [] });
    const full = await (await call(`${base}/${info.id}`, { cookie })).json() as Recording;
    expect(full).toMatchObject({ state: "cancelled", headline: "The graphics driver stopped and recovered.", reason: "Catch the black screen" });
    expect(full.samples.length).toBe(running.samples.length);
    expect(full.events[0]).toMatchObject({ kind: "driver", source: "Display", id: 4101 });
  });

  it("cancels a request that was stopped before the PC saw it", async () => {
    const { call, cookie, base, sync, list } = await pcSetup();
    const info = await (await call(base, { method: "POST", json: { reason: "Catch it", minutes: 10 }, cookie })).json() as RecordingInfo;
    await call(`${base}/${info.id}/stop`, { method: "POST", json: {}, cookie });
    expect((await list())[0].state).toBe("cancelled");
    expect((await sync()).recordings!.start).toEqual([]);
  });

  it("keeps recordings and events private to the account", async () => {
    const { call, signUp, cookie, base, id, sync } = await pcSetup();
    await call(`${base}/${demo().id}`, { method: "PUT", json: demo(), cookie });
    await sync({ events: demoEvents("tower", NOW) as never });
    const mine = await (await call(`/api/machines/${id}/events`, { cookie })).json() as { kind: string }[];
    expect(mine.length).toBeGreaterThan(4);
    expect(mine.every((e) => e.kind)).toBe(true);

    const other = await signUp("eve@example.com");
    expect((await call(base, { cookie: other })).status).toBe(404);
    expect((await call(`${base}/${demo().id}`, { cookie: other })).status).toBe(404);
    expect((await call(`/api/machines/${id}/events`, { cookie: other })).status).toBe(404);
    expect((await call(`${base}/${demo().id}/stop`, { method: "POST", json: {}, cookie: other })).status).toBe(404);
    expect((await call(base, { method: "POST", json: { reason: "Snoop", minutes: 5 }, cookie: other })).status).toBe(404);
    expect((await call(`${base}/${demo().id}`, { method: "PUT", json: demo(), cookie: other })).status).toBe(404);
    expect((await call(base)).status).toBe(401);
  });

  it("cuts uploads to size, refuses junk and keeps the newest twenty", async () => {
    const { call, cookie, base, list } = await pcSetup();
    const r = demo();
    const big = { ...r, samples: Array.from({ length: 900 }, (_, i) => ({ ...r.samples[0], t: r.startedAt! + i * 1000 })), events: Array.from({ length: 500 }, (_, i) => ({ ...r.events[0], t: r.startedAt! + i * 61_000 })) };
    expect((await call(`${base}/${r.id}`, { method: "PUT", json: big, cookie })).status).toBe(204);
    const got = await (await call(`${base}/${r.id}`, { cookie })).json() as Recording;
    expect(got.samples.length).toBe(360);
    expect(got.events.length).toBe(200);
    expect((await call(`${base}/${r.id}`, { method: "PUT", json: { ...r, state: "weird" }, cookie })).status).toBe(400);
    expect((await call(`${base}/other-id`, { method: "PUT", json: r, cookie })).status).toBe(400);

    for (let i = 0; i < 24; i++) {
      const id = `rec-${String(i).padStart(4, "0")}`;
      await call(`${base}/${id}`, { method: "PUT", json: { ...r, id, samples: r.samples.slice(0, 3), createdAt: new Date(Date.now() - (30 - i) * 60_000).toISOString() }, cookie });
    }
    const kept = await list();
    expect(kept).toHaveLength(20);
    expect(kept[0].id).toBe("rec-0023");
    expect(kept.some((x) => x.id === "rec-0000")).toBe(false);
  });

});

describe("your data", () => {
  /** Two accounts, each with the same PC uploaded, history and chat use. */
  async function twoAccounts() {
    const t = await setup();
    const jo = await t.signUp("jo@example.com");
    const max = await t.signUp("max@example.com");
    const s = await syncPayload();
    const id = s.inventory.machine.id;
    const rec = demoRecording(fixtures.atlas.inv, Date.now());
    const manualIds: Record<string, string> = {};
    for (const [who, cookie] of [["jo", jo], ["max", max]] as const) {
      expect((await t.call(`/api/machines/${id}/sync`, { method: "PUT", json: { ...s, events: demoEvents("tower", Date.now()) }, cookie })).status).toBe(200);
      expect((await t.call(`/api/machines/${id}/recordings/${rec.id}`, { method: "PUT", json: rec, cookie })).status).toBe(204);
      const target = { part: "extra:case", kind: "case", maker: "Fractal Design", model: "North", source: "added" };
      const manual = await (await t.call(`/api/machines/${id}/manuals`, { method: "POST", json: { target, name: "north.pdf", bytes: 2_000_000 }, cookie })).json() as { id: string };
      manualIds[who] = manual.id;
      const pages = [{ n: 1, text: "Fractal Design North. Secret page text." }, { n: 2, text: "Front I/O: connect the USB-C header." }];
      expect((await t.call(`/api/machines/${id}/manuals/${manual.id}/pages`, { method: "PUT", json: { pages, diagrams: [{ page: 2, kind: "usb-headers" }] }, cookie })).status).toBe(200);
    }
    const uid = async (cookie: string) => ((await (await t.call("/api/me", { cookie })).json()) as { id: string }).id;
    const ids = { jo: await uid(jo), max: await uid(max) };
    // Questions counted while Rig's server answered them, kept as the account's data.
    for (const [u, count] of [[ids.jo, 2], [ids.max, 1]] as const) {
      await sql`insert into chat_usage (user_id, day, count) values (${u}, current_date, ${count})`.execute(t.db);
    }
    for (const u of [ids.jo, ids.max]) {
      await sql`insert into "deviceCode" ("id", "deviceCode", "userCode", "userId", "expiresAt", "status") values (${`dc-${u}`}, ${`code-${u}`}, ${`U-${u}`}, ${u}, now() + interval '5 minutes', 'approved')`.execute(t.db);
    }
    return { ...t, jo, max, id, ids, rec, manualIds };
  }

  /** How many rows each table holds for one account. */
  async function rows(db: Awaited<ReturnType<typeof setup>>["db"], userId: string) {
    const count = async (q: { executeTakeFirstOrThrow(): Promise<{ n: string | number | bigint }> }) => Number((await q.executeTakeFirstOrThrow()).n);
    return {
      user: await count(db.selectFrom("user").select((e) => e.fn.countAll().as("n")).where("id", "=", userId)),
      session: await count(db.selectFrom("session").select((e) => e.fn.countAll().as("n")).where("userId", "=", userId)),
      account: await count(db.selectFrom("account").select((e) => e.fn.countAll().as("n")).where("userId", "=", userId)),
      deviceCode: await count(db.selectFrom("deviceCode").select((e) => e.fn.countAll().as("n")).where("userId", "=", userId)),
      machine: await count(db.selectFrom("machine").select((e) => e.fn.countAll().as("n")).where("user_id", "=", userId)),
      history: await count(db.selectFrom("machine_history").select((e) => e.fn.countAll().as("n")).where("user_id", "=", userId)),
      chat: await count(db.selectFrom("chat_usage").select((e) => e.fn.countAll().as("n")).where("user_id", "=", userId)),
      recording: await count(db.selectFrom("recording").select((e) => e.fn.countAll().as("n")).where("user_id", "=", userId)),
      manual: await count(db.selectFrom("manuals").select((e) => e.fn.countAll().as("n")).where("user_id", "=", userId)),
      manualPage: await count(db.selectFrom("manual_pages").innerJoin("manuals", "manuals.id", "manual_pages.manual_id").select((e) => e.fn.countAll().as("n")).where("manuals.user_id", "=", userId)),
    };
  }

  it("downloads the account's PCs with all their history, events, recordings and manuals, and nobody else's", async () => {
    const { call, jo, id, ids, rec, manualIds } = await twoAccounts();
    expect((await call("/api/me/export")).status).toBe(401);

    const res = await call("/api/me/export", { cookie: jo });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="rig-data-\d{4}-\d{2}-\d{2}\.json"$/);
    const out = await res.json() as DataExport;
    expect(out.format).toBe("rig-export/1");
    expect(out.account).toMatchObject({ id: ids.jo, email: "jo@example.com", name: "jo" });
    expect(out.account?.createdAt).toMatch(/^\d{4}-/);
    expect(out.machines).toHaveLength(1);
    expect(out.machines[0]).toMatchObject({ id, name: "Atlas" });
    expect(out.machines[0].inventory?.machine.id).toBe(id);
    expect(out.machines[0].history.map((p) => p.cpu)).toEqual([61, 70]);
    expect(out.machines[0].events.length).toBeGreaterThan(4);
    expect(out.machines[0].recordings.map((r) => [r.id, r.samples.length])).toEqual([[rec.id, rec.samples.length]]);
    expect(out.chatUsage).toEqual([{ day: new Date().toISOString().slice(0, 10), count: 2 }]);
    // Manuals: what each one is, not its page text.
    expect(out.machines[0].manuals).toEqual([expect.objectContaining({ id: manualIds.jo, title: "Fractal Design North manual", source: "added", pageCount: 2, indexed: true, diagrams: [{ page: 2, kind: "usb-headers", label: "USB headers" }] })]);
    expect(JSON.stringify(out)).not.toContain("Secret page text");
    expect(JSON.stringify(out)).not.toContain(manualIds.max);
    expect(JSON.stringify(out)).not.toContain("max@example.com");
  });

  it("deletes the account with its PCs, history, recordings, manuals, chat use and sign-ins, and leaves other accounts alone", async () => {
    const { call, db, signUp, jo, max, ids } = await twoAccounts();
    const maxBefore = await rows(db, ids.max);
    expect(await rows(db, ids.jo)).toMatchObject({ user: 1, session: 1, account: 1, deviceCode: 1, machine: 1, history: 2, chat: 1, recording: 1, manual: 1, manualPage: 2 });

    expect((await call("/api/me", { method: "DELETE", json: { confirm: "DELETE" } })).status).toBe(401);
    expect((await call("/api/me", { method: "DELETE", json: {}, cookie: jo })).status).toBe(400);
    expect((await call("/api/me", { method: "DELETE", json: { confirm: "delete" }, cookie: jo })).status).toBe(400);
    expect((await rows(db, ids.jo)).user).toBe(1);

    const res = await call("/api/me", { method: "DELETE", json: { confirm: "DELETE" }, cookie: jo });
    expect(res.status).toBe(204);
    const cleared = res.headers.getSetCookie();
    expect(cleared.some((c) => c.startsWith("better-auth.session_token=;") && /Max-Age=0/.test(c))).toBe(true);

    expect(await rows(db, ids.jo)).toEqual({ user: 0, session: 0, account: 0, deviceCode: 0, machine: 0, history: 0, chat: 0, recording: 0, manual: 0, manualPage: 0 });
    expect(await rows(db, ids.max)).toEqual(maxBefore);
    expect((await call("/api/me", { cookie: jo })).status).toBe(401);
    expect((await call("/api/machines", { cookie: max })).status).toBe(200);
    expect(await (await call("/api/machines", { cookie: max })).json()).toHaveLength(1);

    // The same email can make a new, empty account afterwards.
    const again = await signUp("jo@example.com");
    expect(await (await call("/api/machines", { cookie: again })).json()).toEqual([]);
  });

  it("rolls the whole deletion back if any part of it fails", async () => {
    const { db, ids } = await twoAccounts();
    await sql`create function stop_user_delete() returns trigger language plpgsql as $$ begin raise exception 'blocked'; end $$`.execute(db);
    await sql`create trigger stop_user_delete before delete on "user" for each row execute function stop_user_delete()`.execute(db);
    const before = await rows(db, ids.jo);
    await expect(new Store(db).deleteAccount(ids.jo)).rejects.toThrow(/blocked/);
    expect(await rows(db, ids.jo)).toEqual(before);
  });
});


describe("the site's address", () => {
  const site = { WEB_ORIGIN: "https://rigpc.app", ASSETS: { fetch: async () => new Response("the website") } as unknown as Fetcher };

  it("moves a page opened at the old address to the site, keeping where it was going", async () => {
    const { call } = await setup(site);
    const res = await call("https://rig.example.workers.dev/app/?user_code=ABCD1234");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://rigpc.app/app/?user_code=ABCD1234");
  });

  it("serves the website at its own address", async () => {
    const { call } = await setup(site);
    const res = await call("https://rigpc.app/app/");
    expect(await res.text()).toBe("the website");
  });

  it("still answers installed apps that call the old address", async () => {
    const { call } = await setup(site);
    const res = await call("https://rig.example.workers.dev/api/config");
    expect(res.status).toBe(200);
  });
});
