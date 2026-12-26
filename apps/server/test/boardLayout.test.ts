import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { BoardLayoutReply, LayoutReading, Manual, ManualTarget } from "@rig/core";
import type { Fetch } from "../src/manuals";
import { setup, syncPayload } from "./helpers";

afterEach(() => { vi.useRealTimers(); });

const PDF = new TextEncoder().encode("%PDF-1.7\n% a tiny pretend manual\n%%EOF\n");
const BOARD_URL = "https://download-2.msi.com/archive/mnu_exe/mb/PROB650-AWIFI_EN.pdf";
const board: ManualTarget = { part: "board", kind: "motherboard", maker: "MSI", model: "PRO B650-A WIFI", source: "detected" };
/** A real reading of the PRO B650-A WIFI's drawing, as the reader writes it. */
const READ = JSON.parse(readFileSync(new URL("../../../packages/core/test/fixtures/layout-msi-pro-b650-a.json", import.meta.url), "utf8")) as LayoutReading;
const web: Fetch = async (url) => (url === BOARD_URL ? new Response(PDF, { headers: { "content-type": "application/pdf", "content-length": String(PDF.length) } }) : new Response("no", { status: 404 }));

async function twoPCs() {
  const t = await setup({}, web);
  const pc = async (email: string) => {
    const cookie = await t.signUp(email);
    const s = await syncPayload();
    const id = s.inventory.machine.id;
    await t.call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie });
    const find = await t.call(`/api/machines/${id}/manuals/find`, { method: "POST", json: { target: board, found: { url: BOARD_URL, title: "PRO B650-A WIFI user guide" } }, cookie });
    const manual = ((await find.json()) as { manual: Manual }).manual;
    const get = async (maker = "MSI", model = "PRO B650-A WIFI") => (await t.call(`/api/machines/${id}/board-layout?maker=${encodeURIComponent(maker)}&model=${encodeURIComponent(model)}`, { cookie })).json() as Promise<BoardLayoutReply>;
    const post = (body: unknown) => t.call(`/api/machines/${id}/manuals/${manual.id}/layout`, { method: "POST", json: body, cookie });
    const claim = async () => (await post({ page: 27 })).json() as Promise<BoardLayoutReply>;
    const save = (reading: unknown) => post({ page: 27, reading });
    return { cookie, id, manual, get, post, claim, save };
  };
  return { ...t, ana: await pc("ana@example.com"), eve: await pc("eve@example.com") };
}

describe("reading a board's layout from its manual", () => {
  it("has one device read the drawing and shares the reading with every PC that has the board", async () => {
    const t = await twoPCs();
    expect(await t.ana.get()).toEqual({ status: "none" });
    expect(await t.ana.claim()).toEqual({ status: "reading", read: true });

    const res = await t.ana.save(READ);
    expect(res.status).toBe(200);
    const got = (await res.json()) as BoardLayoutReply;
    expect(got.status).toBe("done");
    expect(got.layout).toMatchObject({ maker: "MSI", model: "PRO B650-A WIFI", page: 27 });
    expect(got.layout?.reading.items.find((i) => i[0] === "JFP1")).toBeDefined();

    // However Windows writes the board, the next PC gets what was read and reads nothing.
    expect(await t.eve.get("Micro-Star International Co., Ltd.", "PRO B650-A WIFI (MS-7D78)")).toEqual(got);
    expect(await t.eve.claim()).toEqual(got);
  });

  it("makes a second PC wait for a read already running instead of reading again", async () => {
    const t = await twoPCs();
    await t.ana.claim();
    const second = await t.eve.post({ page: 27 });
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual({ status: "reading" });
  });

  it("keeps a reading only from the account that claimed it", async () => {
    const t = await twoPCs();
    // Nobody claimed it yet.
    expect((await t.eve.save(READ)).status).toBe(409);
    await t.ana.claim();
    const res = await t.eve.save(READ);
    expect(res.status).toBe(409);
    expect(await t.eve.get()).toEqual({ status: "reading" });
    expect(((await (await t.ana.save(READ)).json()) as BoardLayoutReply).status).toBe("done");
    // Once read, nobody can replace it.
    expect((await t.ana.save({ ...READ, items: READ.items.slice(0, 9) })).status).toBe(409);
  });

  it.each<[string, unknown]>([
    ["isn't a reading", "not a reading"],
    ["has no socket", { ...READ, items: READ.items.filter((i) => i[1] !== "socket") }],
    ["has a board bigger than the picture", { ...READ, board: [0, 0, 9000, 9000] }],
    ["has a part off the picture", { ...READ, items: [...READ.items, ["JUNK", "fan", -50, 0, 10, 10]] }],
  ])("counts a reading that %s as a failed read", async (_why, bad) => {
    const t = await twoPCs();
    await t.ana.claim();
    expect(await (await t.ana.save(bad)).json()).toEqual({ status: "failed" });
  });

  it("remembers a drawing the device couldn't read for a week", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await twoPCs();
    await t.ana.claim();
    expect(await (await t.ana.save(null)).json()).toEqual({ status: "failed" });
    expect(await t.eve.claim()).toEqual({ status: "failed" });
    vi.setSystemTime(Date.now() + 8 * 864e5);
    expect(await t.eve.claim()).toEqual({ status: "reading", read: true });
    expect(((await (await t.eve.save(READ)).json()) as BoardLayoutReply).status).toBe("done");
  });

  it("lets another PC read when a claimed read never comes back", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await twoPCs();
    await t.ana.claim();
    vi.setSystemTime(Date.now() + 4 * 60_000);
    expect(await t.eve.claim()).toEqual({ status: "reading", read: true });
    expect((await t.ana.save(READ)).status).toBe(409);
  });

  it("only reads a motherboard manual found on the maker's site, and asks an older app to update", async () => {
    const t = await twoPCs();
    expect((await t.ana.post({ page: 0 })).status).toBe(400);
    // Before the person's own AI, the app sent the page as a picture for Rig's server to read.
    const old = await t.ana.post({ page: 27, image: "iVBORw0KGgo" + "A".repeat(400), mediaType: "image/png", width: 1304, height: 924 });
    expect(old.status).toBe(400);
    expect(((await old.json()) as { message: string }).message).toMatch(/needs an update/);
    const added = await t.call(`/api/machines/${t.ana.id}/manuals`, { method: "POST", json: { target: { ...board, part: "extra:board" }, name: "board.pdf", bytes: 1000 }, cookie: t.ana.cookie });
    const mid = ((await added.json()) as Manual).id;
    expect((await t.call(`/api/machines/${t.ana.id}/manuals/${mid}/layout`, { method: "POST", json: { page: 27 }, cookie: t.ana.cookie })).status).toBe(400);
  });
});
