import { afterEach, describe, expect, it, vi } from "vitest";
import { deflateRawSync } from "node:zlib";
import { MANUAL_MAX_BYTES, MANUAL_PROBE_BUDGET, asusManualList, msiManualList, probeShare, savedIndexQueries, savedIndexWarmQueries, type FindManualReply, type SavedFile, type Manual, type ManualHit, type ManualPage, type ManualTarget } from "@rig/core";
import {
  RIG_AGENT, SAVED_INDEX_RESERVE, asusFileScore, asusManualFiles, checkManualAddress, checkPages, firstManualThere, probeAsusManual, probeMakerManual,
  probeMsiList, probeSavedManual, sourceKey, trimSnippet, warmSavedIndex, type SavedIndexCopies,
} from "../src/manuals";
import { Store } from "../src/db";
import { daily } from "../src/scheduled";
import type { Fetch } from "../src/manuals";
import type { Env } from "../src/env";
import { setup, syncPayload } from "./helpers";

afterEach(() => { vi.useRealTimers(); });

describe("the manuals cache", () => {
  it("shares one cache entry between ways of writing the same maker and model", () => {
    const a = sourceKey({ kind: "motherboard", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI" });
    expect(sourceKey({ kind: "motherboard", maker: "ASUSTeK COMPUTER INC.", model: "rog strix  b650-a gaming wifi" })).toBe(a);
    expect(sourceKey({ kind: "gpu", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI" })).not.toBe(a);
  });
});

describe("page text from the app", () => {
  it("cuts pages to size, drops NULs and checks the diagrams", () => {
    const r = checkPages({ pages: [{ n: 2, text: "x".repeat(7000) }, { n: 1, text: "a\u0000b" }, { n: 700, text: "late" }], diagrams: [{ page: 2, kind: "front-panel" }, { page: 2, kind: "front-panel", label: "again" }] });
    if (typeof r === "string") throw new Error(r);
    expect(r.pageCount).toBe(700);
    expect(r.pages.map((p) => [p.n, p.text.length])).toEqual([[1, 2], [2, 6000]]);
    expect(r.pages[0].text).toBe("ab");
    expect(r.diagrams).toEqual([{ page: 2, kind: "front-panel", label: "Front panel header" }]);
    expect(checkPages({ pages: [{ n: 1, text: "a" }], diagrams: [{ page: 1, kind: "cat-photos" }] })).toMatch(/kind must be one of/);
    expect(checkPages({ pages: [{ n: 1, text: "a" }], diagrams: [{ page: 5, kind: "specs" }] })).toMatch(/page number from 1 to 1/);
    expect(checkPages({ pages: [{ n: 0, text: "a" }], diagrams: [] })).toMatch(/page number/);
    expect(checkPages({ pages: "nope" })).toMatch(/pages must be/);
  });

  it("keeps snippets short with their marks paired", () => {
    const s = trimSnippet(`${"word ".repeat(60)}«match» end`, 100);
    expect(s.length).toBeLessThanOrEqual(102);
    expect(s.endsWith("…")).toBe(true);
    expect(trimSnippet(`${"w".repeat(90)}«matchingwordthatgoeson»`, 100)).toMatch(/«match\w*»…$/);
  });
});

// ----- The API -----

const PDF = new TextEncoder().encode("%PDF-1.7\n% a tiny pretend manual\n%%EOF\n");
const BOARD_URL = "https://dlcdnets.asus.com/pub/ASUS/mb/E21369_ROG_STRIX_B650-A_GAMING_WIFI_UM.pdf";
const board: ManualTarget = { part: "board", kind: "motherboard", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI", source: "detected" };
/** ASUS's list of the board's manuals, which Rig reads once a week before the AI looks. Not there in most tests. */
const BOARD_LIST = asusManualList(board.model);

/** A pretend internet: each address answers as told, any other with `other` (404). Records every address asked for. */
function fakeWeb(routes: Record<string, () => Response>, other?: (url: string, init?: RequestInit) => Response) {
  const asked: string[] = [];
  const fetch: Fetch = async (url, init) => {
    asked.push(url);
    const r = routes[url];
    return r ? r() : other ? other(url, init) : new Response("not found", { status: 404 });
  };
  return { fetch, asked, routes };
}
const pdfAt = () => new Response(PDF, { headers: { "content-type": "application/pdf", "content-length": String(PDF.length) } });

const TITLE = "ROG STRIX B650-A GAMING WIFI user manual";

async function manualSetup(
  routes: Record<string, () => Response> = { [BOARD_URL]: pdfAt }, env: Partial<Env> = {}, other?: (url: string, init?: RequestInit) => Response,
) {
  const web = fakeWeb(routes, other);
  const t = await setup(env, web.fetch);
  const cookie = await t.signUp("ana@example.com");
  const s = await syncPayload();
  const id = s.inventory.machine.id;
  await t.call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie });
  const base = `/api/machines/${id}/manuals`;
  /** What the person's AI on the device found: an address and title, null for nothing, or left out to ask what's known. */
  type Found = { url: string; title: string } | null | undefined;
  const find = async (target: ManualTarget = board, found?: Found, who = cookie) => t.call(`${base}/find`, { method: "POST", json: { target, ...(found !== undefined ? { found } : {}) }, cookie: who });
  const ask = async (target: ManualTarget = board, found?: Found, who = cookie) => (await (await find(target, found, who)).json()) as FindManualReply;
  const found = async (target: ManualTarget = board, f: Found = { url: BOARD_URL, title: TITLE }) => (await ask(target, f)).manual;
  const list = async () => (await t.call(base, { cookie })).json() as Promise<Manual[]>;
  const save = (mid: string, pages: ManualPage[], diagrams: unknown[] = []) => t.call(`${base}/${mid}/pages`, { method: "PUT", json: { pages, diagrams }, cookie });
  const search = async (q: string, extra = "") => (await t.call(`${base}/search?q=${encodeURIComponent(q)}${extra}`, { cookie })).json() as Promise<ManualHit[]>;
  const addFile = (target: ManualTarget, name = "manual.pdf", bytes = 1_000_000) => t.call(base, { method: "POST", json: { target, name, bytes }, cookie });
  return { ...t, web, cookie, s, id, base, find, ask, found, list, save, search, addFile };
}

/** A few pages that read like a motherboard manual. */
const boardPages: ManualPage[] = [
  { n: 1, text: "ROG STRIX B650-A GAMING WIFI user guide. Contents: specifications, board layout, connectors, BIOS." },
  { n: 12, text: "Motherboard layout. CPU_FAN, CPU_OPT, CHA_FAN1, AIO_PUMP, F_PANEL, JRGB1, ADD_GEN2, M2_1, M2_2, 24-pin EATXPWR, 8-pin EATX12V." },
  { n: 23, text: "System panel header. Connect the front panel switches and LEDs of your case to the F_PANEL header: power switch (PWR_SW), reset switch (RESET_SW), power LED (PLED) and hard disk activity LED (HDD_LED). Check the + and - marks." },
  { n: 30, text: "Recommended memory configuration. With two modules, install them in DIMM_A2 and DIMM_B2 first for the best performance." },
  { n: 41, text: "Fan headers. CPU_FAN supports a CPU fan of up to 1 A (12 W). Connecting the fans: plug each fan cable into a fan header." },
];

describe("finding a manual", () => {
  it("asks the device to look, then checks its address is the maker's PDF and adds the manual unread", async () => {
    const { ask, found, list, web } = await manualSetup();
    expect(await ask()).toEqual({ manual: null, lookup: true });
    const m = await found();
    expect(m).toMatchObject({ part: "board", kind: "motherboard", maker: "ASUS", title: TITLE, url: BOARD_URL, host: "dlcdnets.asus.com", source: "found", indexed: false, diagrams: [], bytes: PDF.length });
    expect(await list()).toEqual([m]);
    expect(web.asked).toEqual([BOARD_LIST, BOARD_URL]);
  });

  it("refuses an address off the maker's site without opening it, and lets the next device look again", async () => {
    const evil = "https://asus.com.evil.net/manual.pdf";
    const { ask, found, list, web } = await manualSetup({ [evil]: pdfAt });
    expect(await found(board, { url: evil, title: "ASUS manual" })).toBeNull();
    // Only ASUS's own list of the model's manuals was read, not the address.
    expect(web.asked).toEqual([BOARD_LIST]);
    expect(await list()).toEqual([]);
    expect(await ask()).toEqual({ manual: null, lookup: true });
  });

  it("refuses a maker page that isn't a PDF, and a redirect that leaves the maker's site", async () => {
    const page = "https://www.asus.com/support/download-center/";
    const hop = "https://dlcdnets.asus.com/redirect/manual.pdf";
    const { found, list, web } = await manualSetup({
      [page]: () => new Response("<!doctype html><html>Downloads</html>", { headers: { "content-type": "text/html" } }),
      [hop]: () => new Response(null, { status: 302, headers: { location: "https://files.evil.net/manual.pdf" } }),
      [BOARD_URL]: pdfAt,
    });
    expect(await found(board, { url: page, title: "Downloads" })).toBeNull();
    expect(await found(board, { url: hop, title: "Manual" })).toBeNull();
    expect(web.asked).toEqual([page, BOARD_LIST, hop]);
    expect(await list()).toEqual([]);
  });

  it("follows a redirect within the maker's site and keeps the final address", async () => {
    const hop = "https://www.asus.com/manual/b650a";
    const { found } = await manualSetup({
      [hop]: () => new Response(null, { status: 301, headers: { location: BOARD_URL } }),
      [BOARD_URL]: pdfAt,
    });
    expect(await found(board, { url: hop, title: "" })).toMatchObject({ url: BOARD_URL, host: "dlcdnets.asus.com", title: "ASUS ROG STRIX B650-A GAMING WIFI user manual" });
  });

  it("remembers what was found for everyone, and what a device couldn't find for a week", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await manualSetup();
    expect((await t.found(board, { url: BOARD_URL, title: "Board manual" }))?.url).toBe(BOARD_URL);

    // Another account with the same board, written differently, gets it without looking.
    const other = await t.signUp("eve@example.com");
    await t.call(`/api/machines/${t.id}/sync`, { method: "PUT", json: t.s, cookie: other });
    expect((await t.ask({ ...board, maker: "ASUSTeK COMPUTER INC.", model: "rog strix b650-a gaming wifi" }, undefined, other)).manual).toMatchObject({ url: BOARD_URL, title: "Board manual" });

    const psu: ManualTarget = { part: "extra:psu", kind: "psu", maker: "Corsair", model: "RM850x", source: "added" };
    expect(await t.ask(psu)).toEqual({ manual: null, lookup: true });
    expect(await t.ask(psu, null)).toEqual({ manual: null });
    expect(await t.ask(psu)).toEqual({ manual: null });
    vi.setSystemTime(Date.now() + 8 * 864e5);
    expect(await t.ask(psu)).toEqual({ manual: null, lookup: true });
  });

  it("says why an address the device found can't be used, so the screen doesn't say there's no manual", async () => {
    const { ask } = await manualSetup();
    expect(await ask(board, { url: "https://manualslib.example.com/asus.pdf", title: "ASUS manual" })).toEqual({ manual: null, problem: expect.stringMatching(/isn't ASUS's own site/) });
  });

  it("adds a manual from a link the person pasted, on the maker's site, for their PC alone", async () => {
    // MSI's manuals download from download-2.msi.com, a part of msi.com. download.msi.com only redirects there, so a
    // link on it is opened there.
    const msi = "https://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.0.pdf";
    const z370: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "MSI", model: "Z370-A PRO", source: "detected" };
    const t = await manualSetup({ [msi]: pdfAt, [BOARD_URL]: pdfAt });
    const paste = async (target: ManualTarget, url: string, who = t.cookie) => (await (await t.call(`${t.base}/find`, { method: "POST", json: { target, found: { url, title: "" }, given: true }, cookie: who })).json()) as FindManualReply;
    expect((await paste(z370, "https://download.msi.com/archive/mnu_exe/mb/E7B48v1.0.pdf")).manual).toMatchObject({ part: "motherboard", url: msi, host: "download-2.msi.com", source: "found", title: "MSI Z370-A PRO user manual" });
    // Not shared: another account with the same board still looks for itself.
    const other = await t.signUp("eve@example.com");
    await t.call(`/api/machines/${t.id}/sync`, { method: "PUT", json: t.s, cookie: other });
    expect(await t.ask(z370, undefined, other)).toEqual({ manual: null, lookup: true });
    // A pasted link wins over the manual known for the model, and one off the maker's site says why.
    await t.found();
    expect((await paste(board, BOARD_URL)).manual?.url).toBe(BOARD_URL);
    expect(await paste(z370, "https://manualslib.example.com/z370.pdf")).toEqual({ manual: null, problem: expect.stringMatching(/isn't MSI's own site/) });
  });

  it("checks the part and the address's shape, and asks an older app to update", async () => {
    const t = await manualSetup();
    expect((await t.find({ ...board, kind: "toaster" as never })).status).toBe(400);
    expect((await t.find({ ...board, model: "  " })).status).toBe(400);
    expect((await t.find({ ...board, part: "../../etc" })).status).toBe(400);
    expect((await t.find(board, { url: 42, title: "x" } as never)).status).toBe(400);
    // Before the person's own AI, the app sent the part alone and Rig's server looked.
    const old = await t.call(`${t.base}/find`, { method: "POST", json: board, cookie: t.cookie });
    expect(old.status).toBe(400);
    expect(((await old.json()) as { message: string }).message).toMatch(/needs an update/);
  });
});

describe("a board's manual on its maker's download hosts", () => {
  const MSI_DL = "https://download-2.msi.com/archive/mnu_exe/mb/";
  const MSI_OLD = "https://download.msi.com/archive/mnu_exe/mb/";
  const GB = "https://download.gigabyte.com/FileList/Manual/";
  const GB1 = "https://download1.gigabyte.com/Files/Manual/";
  const AR = "https://download.asrock.com/Manual/";
  const z370: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "MSI", model: "Z370-A PRO", source: "detected", code: "MS-7B48" };
  const b650m: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "Micro-Star International Co., Ltd.", model: "PRO B650M-P", source: "detected", code: "MS-7E27" };
  const aorus: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "Gigabyte Technology Co., Ltd.", model: "B850I AORUS PRO", source: "detected" };
  const asrock: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "ASRock", model: "B550M Pro RS", source: "detected" };
  const pdfHead = () => new Response(null, { headers: { "content-type": "application/pdf", "content-length": "4096000" } });
  const moved = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });

  /** A maker's download hosts: only the addresses given answer, everything else is 404. Records each request. */
  function hostWeb(routes: Record<string, (init?: RequestInit) => Response>, fallback = (_url: string) => new Response(null, { status: 404 })) {
    const asked: { url: string; method: string; range?: string }[] = [];
    const fetch: Fetch = async (url, init) => {
      asked.push({ url, method: init?.method ?? "GET", range: new Headers(init?.headers).get("range") ?? undefined });
      const r = routes[url];
      return r ? r(init) : fallback(url);
    };
    return { fetch, asked };
  }

  it("finds an MSI board's manual by its marketing name on download-2.msi.com, with HEAD, and stops", async () => {
    const web = hostWeb({ [`${MSI_DL}PROB650M-P.pdf`]: pdfHead });
    expect(await probeMakerManual(web.fetch, b650m)).toBe(`${MSI_DL}PROB650M-P.pdf`);
    expect(web.asked.every((a) => a.method === "HEAD" && a.url.startsWith(MSI_DL))).toBe(true);
    expect(web.asked.length).toBe(4);
  });

  it("falls back to the board code's versions when no marketing name is there", async () => {
    const web = hostWeb({ [`${MSI_DL}E7B48v1.2.pdf`]: pdfHead });
    expect(await probeMakerManual(web.fetch, z370)).toBe(`${MSI_DL}E7B48v1.2.pdf`);
    // Six names, then v1.0 to v1.2, asked four at a time: nothing past the batch it was found in.
    expect(web.asked.length).toBe(12);
    expect(web.asked.some((a) => a.url.includes("v2."))).toBe(false);
    expect(web.asked.some((a) => a.url.startsWith(MSI_OLD))).toBe(false);
  });

  it("follows download.msi.com's redirect to the same file on download-2.msi.com once, and no other redirect", async () => {
    const web = hostWeb({
      [`${MSI_OLD}MAGB550TOMAHAWK.pdf`]: moved(`${MSI_DL}MAGB550TOMAHAWK.pdf`),
      [`${MSI_DL}MAGB550TOMAHAWK.pdf`]: pdfHead,
      // Another file, another host, or a redirect from the host Rig asks: none is taken.
      [`${MSI_OLD}B450GAMINGPLUS.pdf`]: moved(`${MSI_DL}MAGB550TOMAHAWK.pdf`),
      [`${MSI_OLD}X470GAMINGPLUS.pdf`]: moved("https://files.evil.net/archive/mnu_exe/mb/X470GAMINGPLUS.pdf"),
      [`${MSI_DL}B450TOMAHAWKMAX.pdf`]: moved(`${MSI_DL}MAGB550TOMAHAWK.pdf`),
      // A second redirect after the first.
      [`${MSI_OLD}Z390-APRO.pdf`]: moved(`${MSI_DL}Z390-APRO.pdf`),
      [`${MSI_DL}Z390-APRO.pdf`]: moved(`${MSI_DL}MAGB550TOMAHAWK.pdf`),
    });
    expect(await firstManualThere(web.fetch, "MSI", [`${MSI_OLD}MAGB550TOMAHAWK.pdf`])).toBe(`${MSI_DL}MAGB550TOMAHAWK.pdf`);
    expect(web.asked.map((a) => a.url)).toEqual([`${MSI_OLD}MAGB550TOMAHAWK.pdf`, `${MSI_DL}MAGB550TOMAHAWK.pdf`]);
    for (const name of ["B450GAMINGPLUS.pdf", "X470GAMINGPLUS.pdf", "Z390-APRO.pdf"]) {
      web.asked.length = 0;
      expect(await firstManualThere(web.fetch, "MSI", [`${MSI_OLD}${name}`]), name).toBeNull();
      expect(web.asked.every((a) => a.url !== `${MSI_DL}MAGB550TOMAHAWK.pdf` && !a.url.includes("evil")), name).toBe(true);
    }
    web.asked.length = 0;
    expect(await firstManualThere(web.fetch, "MSI", [`${MSI_DL}B450TOMAHAWKMAX.pdf`])).toBeNull();
    expect(web.asked.map((a) => a.url)).toEqual([`${MSI_DL}B450TOMAHAWKMAX.pdf`]);
  });

  /** Gigabyte's hosts as they behave: download.gigabyte.com serves its files and redirects any other name to download1. */
  const gigabyteWeb = (main: string[], only1: string[], other: Record<string, (init?: RequestInit) => Response> = {}) => hostWeb(
    { ...Object.fromEntries([...main.map((n) => [`${GB}${n}`, pdfHead]), ...only1.map((n) => [`${GB1}${n}`, pdfHead])]), ...other },
    (url) => url.startsWith(GB) ? moved(url.replace(GB, GB1))() : new Response(null, { status: 404 }),
  );

  it("finds a Gigabyte board's manual on download.gigabyte.com, asking that host first", async () => {
    const name = "mb_manual_b650-aorus-elite-ax_1204_e.pdf";
    const web = gigabyteWeb([name], []);
    expect(await probeMakerManual(web.fetch, { ...aorus, model: "B650 AORUS ELITE AX" })).toBe(`${GB}${name}`);
    expect(web.asked[0].url.startsWith(GB)).toBe(true);
    // Found on the main host: never asked on download1.
    expect(web.asked.filter((a) => a.url === `${GB}${name}`)).toHaveLength(1);
    expect(web.asked.some((a) => a.url === `${GB1}${name}`)).toBe(false);
  });

  it("follows download.gigabyte.com's redirect to the same name on download1 once, for files only there", async () => {
    const name = "mb_manual_h310m-s2h_e.pdf";
    const web = gigabyteWeb([], [name]);
    expect(await probeMakerManual(web.fetch, { ...aorus, model: "H310M S2H" })).toBe(`${GB1}${name}`);
    const i = web.asked.findIndex((a) => a.url === `${GB}${name}`);
    expect(web.asked.filter((a) => a.url === `${GB1}${name}`)).toHaveLength(1);
    expect(web.asked.findIndex((a) => a.url === `${GB1}${name}`)).toBeGreaterThan(i);

    // Sent on to download1 and not there either: a miss, with no other request for that name.
    web.asked.length = 0;
    expect(await firstManualThere(web.fetch, "Gigabyte", [`${GB}mb_manual_h310m-s2h_e_v1.pdf`])).toBeNull();
    expect(web.asked.map((a) => a.url)).toEqual([`${GB}mb_manual_h310m-s2h_e_v1.pdf`, `${GB1}mb_manual_h310m-s2h_e_v1.pdf`]);
  });

  it("refuses any other redirect from Gigabyte's hosts", async () => {
    const odd = {
      // Another name, another folder, another host, and a redirect from download1 itself.
      [`${GB}mb_manual_a_e.pdf`]: moved(`${GB1}mb_manual_b_e.pdf`),
      [`${GB}mb_manual_c_e.pdf`]: moved("https://download1.gigabyte.com/Other/mb_manual_c_e.pdf"),
      [`${GB}mb_manual_d_e.pdf`]: moved("https://files.evil.net/Files/Manual/mb_manual_d_e.pdf"),
      [`${GB1}mb_manual_e_e.pdf`]: moved(`${GB}mb_manual_e_e.pdf`),
      [`${GB}mb_manual_e_e.pdf`]: pdfHead,
    };
    const web = gigabyteWeb([], ["mb_manual_b_e.pdf"], odd);
    for (const url of [`${GB}mb_manual_a_e.pdf`, `${GB}mb_manual_c_e.pdf`, `${GB}mb_manual_d_e.pdf`, `${GB1}mb_manual_e_e.pdf`]) {
      web.asked.length = 0;
      expect(await firstManualThere(web.fetch, "Gigabyte", [url]), url).toBeNull();
      expect(web.asked.map((a) => a.url), url).toEqual([url]);
    }
  });

  it("finds a Gigabyte board's manual filed under its series", async () => {
    const at = `${GB}mb_manual_b550-aorus-elite-series_1504_e.pdf`;
    const web = gigabyteWeb(["mb_manual_b550-aorus-elite-series_1504_e.pdf"], []);
    expect(await probeMakerManual(web.fetch, { ...aorus, model: "B550 AORUS ELITE V2" }, { deadlineMs: 60_000 })).toBe(at);
    // The board's own likeliest names first.
    expect(web.asked.slice(0, 7).every((a) => a.url.includes("mb_manual_b550-aorus-elite-v2_"))).toBe(true);
    expect(web.asked.length).toBeLessThanOrEqual(probeShare(MANUAL_PROBE_BUDGET));

    const ds3h = gigabyteWeb(["mb_manual_b760m-ds3h-series_1304_e.pdf"], []);
    expect(await probeMakerManual(ds3h.fetch, { ...aorus, model: "B760M DS3H AX" }, { deadlineMs: 60_000 })).toBe(`${GB}mb_manual_b760m-ds3h-series_1304_e.pdf`);
  });

  it("doesn't follow download.gigabyte.com's redirect for a name with a revision and version, so it costs one request", async () => {
    const name = "mb_manual_b650m-ds3h_1304_e.pdf";
    const web = gigabyteWeb([], [name]);
    expect(await firstManualThere(web.fetch, "Gigabyte", [`${GB}${name}`])).toBeNull();
    expect(web.asked.map((a) => a.url)).toEqual([`${GB}${name}`]);
  });

  it("finds an ASRock board's manual under the model as ASRock writes it", async () => {
    const at = `${AR}B550M%20Pro%20RS.pdf`;
    const web = hostWeb({ [at]: pdfHead });
    expect(await probeMakerManual(web.fetch, asrock)).toBe(at);
    expect(web.asked.map((a) => a.url)).toEqual([at, `${AR}B550M-Pro-RS.pdf`]);
  });

  it("stops asking a host that answers 403 or a bot check", async () => {
    const web = hostWeb({ [`${MSI_DL}E7B48v2.0.pdf`]: pdfHead }, () => new Response("Forbidden", { status: 403 }));
    expect(await probeMakerManual(web.fetch, z370)).toBeNull();
    // The first batch reached the host before its 403s came back; after that, never again.
    expect(web.asked.length).toBe(4);

    const check = hostWeb({}, () => new Response("<html>Just a moment...</html>", { status: 503, headers: { "cf-mitigated": "challenge", "content-type": "text/html" } }));
    expect(await probeMakerManual(check.fetch, { ...asrock, model: "B760M-X Gen5" }, { atOnce: 1 })).toBeNull();
    expect(check.asked.length).toBe(1);
  });

  it("doesn't take a web page, a redirect or a file that isn't a PDF", async () => {
    const web = hostWeb({
      [`${MSI_DL}Z370-APRO.pdf`]: () => new Response(null, { headers: { "content-type": "text/html" } }),
      [`${MSI_DL}Z370APRO.pdf`]: () => new Response(null, { status: 302, headers: { location: "https://files.evil.net/E7B48v1.0.pdf", "content-type": "application/pdf" } }),
      [`${MSI_DL}Z370-APRO_English.pdf`]: () => new Response(null, { status: 301, headers: { location: "https://www.msi.com/page-not-found", "content-type": "application/pdf" } }),
      [`${MSI_DL}Z370APRO_English.pdf`]: () => new Response(null, { headers: { "content-type": "application/octet-stream" } }),
    });
    expect(await probeMakerManual(web.fetch, z370)).toBeNull();
    // It never follows those redirects.
    expect(web.asked.some((a) => !a.url.startsWith(MSI_DL))).toBe(false);
  });

  it("asks no more than its limit, and nothing at all for another maker or kind of part", async () => {
    const web = hostWeb({});
    expect(await probeMakerManual(web.fetch, z370)).toBeNull();
    // Six names and eighteen versions, each once.
    expect(web.asked.length).toBe(24);
    const noHead = hostWeb({}, () => new Response(null, { status: 405 }));
    expect(await probeMakerManual(noHead.fetch, aorus)).toBeNull();
    expect(noHead.asked.length).toBe(probeShare(MANUAL_PROBE_BUDGET));
    const few = hostWeb({ [`${MSI_DL}E7B48v3.0.pdf`]: pdfHead });
    expect(await probeMakerManual(few.fetch, z370, { max: 10 })).toBeNull();
    expect(few.asked.length).toBe(10);
    const none = hostWeb({});
    await probeMakerManual(none.fetch, { ...z370, maker: "ASUS" });
    await probeMakerManual(none.fetch, { ...z370, kind: "gpu" });
    expect(none.asked).toEqual([]);
  });

  it("asks for the first byte when a host won't answer HEAD", async () => {
    const at = `${MSI_DL}Z370-APRO.pdf`;
    const web = hostWeb({ [at]: (init) => init?.method === "HEAD" ? new Response(null, { status: 405 }) : new Response(PDF.slice(0, 1), { status: 206, headers: { "content-type": "application/pdf" } }) });
    expect(await probeMakerManual(web.fetch, z370)).toBe(at);
    expect(web.asked.filter((a) => a.url === at).map((a) => [a.method, a.range])).toEqual([["HEAD", undefined], ["GET", "bytes=0-0"]]);
  });

  it("adds the manual from the maker's download host before asking the device's AI, and shares it", async () => {
    const at = `${MSI_DL}E7B48v1.2.pdf`;
    const t = await manualSetup({ [at]: pdfAt });
    // No lookup: the device needs no AI for this.
    expect((await t.ask(z370)).manual).toMatchObject({ part: "motherboard", url: at, host: "download-2.msi.com", source: "found", title: "MSI Z370-A PRO user manual" });
    const asked = t.web.asked.length;
    const other = await t.signUp("eve@example.com");
    await t.call(`/api/machines/${t.id}/sync`, { method: "PUT", json: t.s, cookie: other });
    expect((await t.ask(z370, undefined, other)).manual?.url).toBe(at);
    expect(t.web.asked.length).toBe(asked);

    const gb = `${GB}mb_manual_b850i-aorus-pro_1103_e.pdf`, ar = `${AR}B550M%20Pro%20RS.pdf`;
    const u = await manualSetup({ [gb]: pdfAt, [ar]: pdfAt });
    expect((await u.ask(aorus)).manual).toMatchObject({ url: gb, host: "download.gigabyte.com" });
    expect((await u.ask(asrock)).manual).toMatchObject({ url: ar, host: "download.asrock.com" });
  });

  it("takes a Gigabyte address the AI found on either of Gigabyte's download hosts", async () => {
    const main = `${GB}mb_manual_b850i-aorus-pro_1103_e.pdf`, old = `${GB1}mb_manual_h310m-s2h_e.pdf`;
    const t = await manualSetup({ [main]: pdfAt, [old]: pdfAt });
    // Probes miss for these models (everything else is 404), so the AI's addresses are what's checked.
    expect((await t.ask({ ...aorus, model: "B850I AORUS PRO WIFI" }, { url: main, title: "" })).manual).toMatchObject({ url: main, host: "download.gigabyte.com" });
    expect((await t.ask({ ...aorus, model: "H310M S2H" }, { url: old, title: "" })).manual).toMatchObject({ url: old, host: "download1.gigabyte.com" });
  });

  it("asks the device's AI when the download hosts haven't it, and doesn't ask them again after", async () => {
    const t = await manualSetup({});
    expect(await t.ask(asrock)).toEqual({ manual: null, lookup: true });
    const asked = t.web.asked.length;
    expect(asked).toBeGreaterThan(0);
    expect(t.web.asked.every((u) => u.startsWith(AR))).toBe(true);
    expect(await t.ask(asrock, null)).toEqual({ manual: null });
    expect(await t.ask(asrock, { url: "https://manualslib.example.com/b550m.pdf", title: "" })).toEqual({ manual: null, problem: expect.stringMatching(/isn't ASRock's own site/) });
    expect(await t.ask(asrock)).toEqual({ manual: null });
    expect(t.web.asked.length).toBe(asked);
    // A maker Rig has no hosts for goes straight to the AI.
    expect(await t.ask({ ...board, maker: "Biostar", model: "B550MH" })).toEqual({ manual: null, lookup: true });
    expect(t.web.asked.length).toBe(asked);
  });

  it("uses them when the AI's address can't be used, if they weren't asked yet", async () => {
    const at = `${MSI_DL}E7B48v2.0.pdf`;
    const t = await manualSetup({ [at]: pdfAt });
    expect((await t.ask(z370, { url: "https://manualslib.example.com/z370.pdf", title: "" })).manual?.url).toBe(at);
  });

  /** Hosts at their most costly: HEAD is refused, so every name takes two requests or three, and nothing is there. */
  const costly = (url: string, init?: RequestInit) => {
    if (init?.method === "HEAD") return new Response(null, { status: 405 });
    if (url.startsWith(GB)) return new Response(null, { status: 302, headers: { location: url.replace(GB, GB1) } });
    return new Response(null, { status: 404 });
  };

  it("never sends more requests in one search than its budget, the AI's address and the PDF included", async () => {
    // The AI's address goes round Gigabyte's site four times before it's a 404, then the hosts are asked.
    const hops = [1, 2, 3, 4].map((n) => `https://download.gigabyte.com/FileList/Manual/hop${n}.pdf`);
    const routes = Object.fromEntries(hops.slice(0, 3).map((h, i) => [h, () => new Response(null, { status: 302, headers: { location: hops[i + 1] } })]));
    const t = await manualSetup(routes, {}, costly);
    expect(await t.ask(aorus, { url: hops[0], title: "" })).toMatchObject({ manual: null, problem: expect.any(String) });
    expect(t.web.asked.length).toBeGreaterThan(MANUAL_PROBE_BUDGET - 10);
    expect(t.web.asked.length).toBeLessThanOrEqual(MANUAL_PROBE_BUDGET);

    // A search that finds the PDF late still has the request it keeps for opening it.
    // The maker's names keep a few requests back for the Archive's index of MSI's folder.
    const late = `${MSI_DL}E7B48v3.1.pdf`;
    const u = await manualSetup({ [late]: pdfAt }, {}, (_url, init) => init?.method === "HEAD" ? new Response(null, { status: 405 }) : new Response(null, { status: 404 }));
    expect((await u.ask(z370)).manual?.url).toBe(late);
    // Within the names' share, the last request to open the PDF.
    expect(u.web.asked.length).toBeGreaterThan(MANUAL_PROBE_BUDGET - SAVED_INDEX_RESERVE - 4);
    expect(u.web.asked.length).toBeLessThanOrEqual(MANUAL_PROBE_BUDGET - SAVED_INDEX_RESERVE);
    expect(u.web.asked.at(-1)).toBe(late);
    // Not found by name: the index is read with the requests kept for it, and the search still stays in its budget.
    const miss = await manualSetup({}, {}, (_url, init) => init?.method === "HEAD" ? new Response(null, { status: 405 }) : new Response(null, { status: 404 }));
    await miss.ask(z370);
    // The board's names on both of MSI's hosts and its code's, within the requests kept for the index.
    const index = miss.web.asked.filter((a) => a.startsWith("https://web.archive.org/cdx/"));
    expect(index.length).toBeGreaterThanOrEqual(3);
    expect(index.length).toBeLessThanOrEqual(SAVED_INDEX_RESERVE);
    expect(miss.web.asked.length).toBeLessThanOrEqual(MANUAL_PROBE_BUDGET);
  });

  // Six whole servers, each with its own database and sign-up, each spending a full budget of requests: about 20 s on a
  // quiet machine, so a busy CI runner went past the 30 s default.
  it("takes a bigger budget from the MANUAL_PROBE_BUDGET setting, and ignores one that isn't a sensible number", { timeout: 120_000 }, async () => {
    const big = await manualSetup({}, { MANUAL_PROBE_BUDGET: "120" }, costly);
    await big.ask(aorus);
    expect(big.web.asked.length).toBeGreaterThan(MANUAL_PROBE_BUDGET);
    expect(big.web.asked.length).toBeLessThanOrEqual(120);
    for (const setting of ["lots", "0", "-5", "1e9", "4.5"]) {
      const odd = await manualSetup({}, { MANUAL_PROBE_BUDGET: setting }, costly);
      await odd.ask(aorus);
      expect(odd.web.asked.length, setting).toBeLessThanOrEqual(MANUAL_PROBE_BUDGET);
      expect(odd.web.asked.length, setting).toBeGreaterThan(MANUAL_PROBE_BUDGET - 10);
    }
  });

  it("still asks them for a board whose miss was cached before Rig asked them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const at = `${GB}mb_manual_b850i-aorus-pro_1103_e.pdf`;
    const t = await manualSetup({ [at]: pdfAt });
    await t.db.insertInto("manual_sources").values({ key: sourceKey(aorus), missed_at: new Date() }).execute();
    expect((await t.ask(aorus)).manual?.url).toBe(at);

    // A miss from before, and no file there either: the hosts are asked once, then the week-long miss stands.
    const x870: ManualTarget = { ...aorus, model: "X870E AORUS MASTER" };
    await t.db.insertInto("manual_sources").values({ key: sourceKey(x870), missed_at: new Date() }).execute();
    const before = t.web.asked.length;
    expect(await t.ask(x870)).toEqual({ manual: null });
    const once = t.web.asked.length;
    expect(once).toBeGreaterThan(before);
    expect(await t.ask(x870)).toEqual({ manual: null });
    expect(t.web.asked.length).toBe(once);
    vi.setSystemTime(Date.now() + 8 * 864e5);
    expect(await t.ask(x870)).toEqual({ manual: null, lookup: true });
    expect(t.web.asked.length).toBeGreaterThan(once);
  });
});

describe("an ASUS board's manual from ASUS's list", () => {
  const prime: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "ASUSTeK COMPUTER INC.", model: "PRIME A620-PLUS WIFI6", source: "detected" };
  const LIST = asusManualList(prime.model);
  const DIR = "https://dlcdnets.asus.com/pub/ASUS/mb/SocketAM5/PRIME_A620-PLUS_WIFI6/";
  const ENGLISH = `${DIR}E23064_PRIME_A620-PLUS_WIFI6_UM_WEB.pdf`;
  /** A list in a shape like ASUS's, with its slashes escaped the way some JSON writers do. */
  const asusJson = (files: { title: string; url: string }[]) => JSON.stringify({
    Status: "SUCCESS",
    Result: { Obj: [{ Name: "Manual", Files: files.map((f) => ({ Title: f.title, Version: "WEB", DownloadUrl: { Global: `${f.url}?model=PRIME%20A620-PLUS%20WIFI6`, China: f.url.replace("dlcdnets.asus.com", "dlcdnets.asus.com.cn") } })) }] },
  }).replace(/\//g, "\\/");
  const list = asusJson([
    { title: "PRIME A620-PLUS WIFI6 User's Manual (Simplified Chinese)", url: `${DIR}C23064_PRIME_A620-PLUS_WIFI6_UM_WEB.pdf` },
    { title: "PRIME A620-PLUS WIFI6 Quick Start Guide", url: `${DIR}Q23065_PRIME_A620-PLUS_WIFI6_QSG.pdf` },
    { title: "PRIME A620-PLUS WIFI6 User's Manual (English)", url: ENGLISH },
  ]);
  const json = (text: string) => () => new Response(text, { headers: { "content-type": "application/json" } });
  const pdfHead = () => new Response(null, { headers: { "content-type": "application/pdf" } });
  function web(routes: Record<string, () => Response>) {
    const asked: string[] = [];
    const fetch: Fetch = async (url) => { asked.push(url); return routes[url]?.() ?? new Response(null, { status: 404 }); };
    return { fetch, asked };
  }

  it("reads the model's list and picks the English user's manual, whatever the JSON looks like", () => {
    expect(LIST).toBe("https://www.asus.com/support/api/product.asmx/GetPDManual?website=global&model=PRIME%20A620-PLUS%20WIFI6&pdhashedid=&systemCode=asus");
    const files = asusManualFiles(list);
    // Each file once, without ASUS's query, and nothing off ASUS's file host.
    expect(files.map((f) => f.url)).toEqual([`${DIR}C23064_PRIME_A620-PLUS_WIFI6_UM_WEB.pdf`, `${DIR}Q23065_PRIME_A620-PLUS_WIFI6_QSG.pdf`, ENGLISH]);
    const best = [...files].sort((a, b) => asusFileScore(b) - asusFileScore(a))[0];
    expect(best.url).toBe(ENGLISH);
    // A page rather than JSON still gives its addresses.
    expect(asusManualFiles(`<a href="https:\\/\\/dlcdnets.asus.com\\/pub\\/ASUS\\/mb\\/x\\/E1_X_UM.pdf">User Manual</a>`).map((f) => f.url))
      .toEqual(["https://dlcdnets.asus.com/pub/ASUS/mb/x/E1_X_UM.pdf"]);
    expect(asusManualFiles("{\"a\":\"https://evil.net/pub/E1_UM.pdf\",\"b\":\"https://dlcdnets.asus.com/pub/../x_UM.pdf\"}")).toEqual([]);
  });

  it("finds an ASUS board's manual from the list and checks the file", async () => {
    const w = web({ [LIST]: json(list), [ENGLISH]: pdfHead });
    expect(await probeAsusManual(w.fetch, prime)).toBe(ENGLISH);
    expect(w.asked).toEqual([LIST, ENGLISH]);
    // Only a user's manual counts: a list with a quick start guide alone gives nothing to check.
    const qsg = web({ [LIST]: json(asusJson([{ title: "Quick Start Guide", url: `${DIR}Q23065_PRIME_A620-PLUS_WIFI6_QSG.pdf` }])) });
    expect(await probeAsusManual(qsg.fetch, prime)).toBeNull();
    expect(qsg.asked).toEqual([LIST]);
    // The English file gone: nothing.
    const gone = web({ [LIST]: json(list) });
    expect(await probeAsusManual(gone.fetch, prime)).toBeNull();
  });

  it("picks the English user's manual from a full list with BIOS manuals and other languages", async () => {
    const z790: ManualTarget = { ...prime, model: "PRIME Z790-P WIFI" };
    const list = asusManualList(z790.model);
    expect(list).toContain("model=PRIME%20Z790-P%20WIFI&");
    const dir = "https://dlcdnets.asus.com/pub/ASUS/mb/LGA1700/PRIME_Z790-P_WIFI/";
    const um = `${dir}E20425_PRIME_Z790-P_WIFI_UM_WEB.pdf`;
    const full = asusJson([
      { title: "ASUS Motherboard BIOS Manual (English)", url: "https://dlcdnets.asus.com/pub/ASUS/mb/14Others/E20840_Intel_700_Series_BIOS_EM_WEB.pdf" },
      { title: "PRIME Z790-P WIFI 用戶手冊 (繁體中文)", url: `${dir}T20425_PRIME_Z790-P_WIFI_UM_WEB.pdf` },
      { title: "PRIME Z790-P WIFI 用户手册 (简体中文)", url: `${dir}C20425_PRIME_Z790-P_WIFI_UM_WEB.pdf` },
      { title: "PRIME Z790-P WIFI ユーザーマニュアル (日本語)", url: `${dir}J20425_PRIME_Z790-P_WIFI_UM_WEB.pdf` },
      { title: "PRIME Z790-P WIFI Manuel de l'utilisateur (Français)", url: `${dir}F20425_PRIME_Z790-P_WIFI_UM_WEB.pdf` },
      { title: "ASUS Motherboard BIOS Manual (Simplified Chinese)", url: "https://dlcdnets.asus.com/pub/ASUS/mb/14Others/C20841_Intel_700_Series_BIOS_EM_WEB.pdf" },
      { title: "PRIME Z790-P WIFI User's Manual (English)", url: um },
      { title: "Quick Installation Guide", url: `${dir}Q20426_PRIME_Z790-P_WIFI_QIG.pdf` },
      { title: "Declaration of Conformity", url: `${dir}DoC_PRIME_Z790-P_WIFI.pdf` },
    ]);
    const files = asusManualFiles(full);
    expect([...files].sort((a, b) => asusFileScore(b) - asusFileScore(a))[0].url).toBe(um);
    // Picked on the name alone, too, with no title to go on.
    expect(asusFileScore({ url: um, about: "" })).toBeGreaterThan(asusFileScore({ url: `${dir}T20425_PRIME_Z790-P_WIFI_UM_WEB.pdf`, about: "User Manual" }));
    const w = web({ [list]: json(full), [um]: pdfHead });
    expect(await probeAsusManual(w.fetch, z790)).toBe(um);
    expect(w.asked).toEqual([list, um]);
  });

  it("reads files in folders with spaces, as ASUS's newer boards have, and skips other languages' editions", async () => {
    const x670: ManualTarget = { ...prime, model: "TUF GAMING B650-PLUS WIFI" };
    const list = asusManualList(x670.model);
    const dir = "https://dlcdnets.asus.com/pub/ASUS/mb/Socket AM5/TUF GAMING B650-PLUS WIFI/";
    const um = "https://dlcdnets.asus.com/pub/ASUS/mb/Socket%20AM5/TUF%20GAMING%20B650-PLUS%20WIFI/G21902_TUF_GAMING_B650-PLUS_WIFI_UM_V3_WEB.pdf";
    const full = asusJson([
      { title: "TUF GAMING B650-PLUS WIFI 用戶手冊 (繁體中文)", url: `${dir}T20730_TUF_GAMING_B650-PLUS_WIFI_UM_v2_12P_WEB.pdf` },
      { title: "TUF GAMING B650-PLUS WIFI User's Manual (English)", url: `${dir}G21902_TUF_GAMING_B650-PLUS_WIFI_UM_V3_WEB.pdf` },
    ]);
    const files = asusManualFiles(full);
    expect(files.map((f) => f.url)).toContain(um);
    expect([...files].sort((a, b) => asusFileScore(b) - asusFileScore(a))[0].url).toBe(um);
    const w = web({ [list]: json(full), [um]: pdfHead });
    expect(await probeAsusManual(w.fetch, x670)).toBe(um);
    // With no titles to go on, a Traditional Chinese edition isn't taken for the manual; a G edition still can be.
    expect(asusFileScore({ url: `${dir}T21225_ROG_STRIX_B760-I_GAMING_WIFI_UM_WEB_1219.pdf`, about: "" })).toBeLessThanOrEqual(0);
    expect(asusFileScore({ url: `${dir}G20186_PRIME_X670-P_UM_WEB.pdf`, about: "" })).toBeGreaterThan(0);
  });

  it("passes over a guide ASUS shares across boards, and takes a newer board's _EM_ manual", async () => {
    const strix: ManualTarget = { ...prime, model: "ROG STRIX B760-I GAMING WIFI" };
    const shared = "https://dlcdnets.asus.com/pub/ASUS/mb/13MANUAL/E21331_INTEL_RAID_Configuration_Guide_EM_V3_WEB.pdf";
    const taiwan = "https://dlcdnets.asus.com/pub/ASUS/mb/LGA1700/ROG_STRIX_B760-I_GAMING_WIFI/T21225_ROG_STRIX_B760-I_GAMING_WIFI_UM_WEB_1219.pdf";
    // ASUS's list for this board names a RAID guide every Intel board shares and the Traditional Chinese edition:
    // neither is this board's English manual, so Rig leaves the lookup to the AI rather than add the wrong file.
    const b760 = web({ [asusManualList(strix.model)]: json(asusJson([{ title: "User Manual", url: shared }, { title: "", url: taiwan }])), [shared]: pdfHead, [taiwan]: pdfHead });
    expect(await probeAsusManual(b760.fetch, strix)).toBeNull();
    expect(b760.asked).toEqual([asusManualList(strix.model)]);

    const hero: ManualTarget = { ...prime, model: "ROG STRIX X870E-E GAMING WIFI" };
    const em = "https://dlcdnets.asus.com/pub/ASUS/mb/SocketAM5/ROG_STRIX_X870E-E_GAMING_WIFI/E26676_ROG_STRIX_X870E-E_GAMING_WIFI_EM_V4_WEB.pdf";
    const x870 = web({ [asusManualList(hero.model)]: json(asusJson([{ title: "User Manual", url: shared }, { title: "User Manual", url: em }])), [em]: pdfHead, [shared]: pdfHead });
    expect(await probeAsusManual(x870.fetch, hero)).toBe(em);
  });

  it("takes ASUS's FAIL answer, or an empty list, as no manual", async () => {
    for (const text of [
      JSON.stringify({ Status: "FAIL", Message: "找不到資料表", Result: null }),
      JSON.stringify({ Status: "SUCCESS", Message: "", Result: null }),
      JSON.stringify({ Status: "SUCCESS", Result: { } }),
      JSON.stringify({ Status: "SUCCESS", Result: [] }),
    ]) {
      const w = web({ [LIST]: json(text) });
      expect(await probeAsusManual(w.fetch, prime), text).toBeNull();
      expect(w.asked).toEqual([LIST]);
    }
  });

  it("stops when ASUS turns the request away or sends it off its own site", async () => {
    for (const answer of [
      () => new Response("Forbidden", { status: 403 }),
      () => new Response("slow down", { status: 429 }),
      () => new Response("<html>Just a moment...</html>", { status: 200, headers: { "cf-mitigated": "challenge" } }),
      () => new Response(null, { status: 302, headers: { location: "https://files.evil.net/list.json" } }),
    ]) {
      const w = web({ [LIST]: answer, [ENGLISH]: pdfHead, "https://files.evil.net/list.json": json(list) });
      expect(await probeAsusManual(w.fetch, prime)).toBeNull();
      expect(w.asked).toEqual([LIST]);
    }
    const none = web({});
    expect(await probeAsusManual(none.fetch, { ...prime, kind: "gpu" })).toBeNull();
    // Its limit counts the list: with two requests, the list and one file.
    const tight = web({ [LIST]: json(list) });
    expect(await probeAsusManual(tight.fetch, prime, { max: 2 })).toBeNull();
    expect(tight.asked).toEqual([LIST, ENGLISH]);
    expect(await probeAsusManual(none.fetch, { ...prime, maker: "MSI" })).toBeNull();
    expect(none.asked).toEqual([]);
  });

  it("adds an ASUS board's manual from the list before asking the device's AI", async () => {
    const t = await manualSetup({ [LIST]: json(list), [ENGLISH]: pdfAt });
    expect((await t.ask(prime)).manual).toMatchObject({ url: ENGLISH, host: "dlcdnets.asus.com", source: "found" });
    // A list that's turned away leaves it to the AI, and isn't read again that week.
    const u = await manualSetup({ [BOARD_LIST]: () => new Response("Forbidden", { status: 403 }) });
    expect(await u.ask(board)).toEqual({ manual: null, lookup: true });
    expect(await u.ask(board, null)).toEqual({ manual: null });
    expect(u.web.asked).toEqual([BOARD_LIST]);
  });
});

/** A zip like MSI's older manuals: the PDF deflated, and a text file beside it. */
function zipOf(files: { name: string; data: Uint8Array; store?: boolean }[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const packed = f.store ? f.data : new Uint8Array(deflateRawSync(f.data));
    const name = new TextEncoder().encode(f.name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(8, f.store ? 0 : 8, true);
    local.setUint32(18, packed.length, true); local.setUint32(22, f.data.length, true); local.setUint16(26, name.length, true);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true); dir.setUint16(10, f.store ? 0 : 8, true);
    dir.setUint32(20, packed.length, true); dir.setUint32(24, f.data.length, true); dir.setUint16(28, name.length, true); dir.setUint32(42, at, true);
    parts.push(new Uint8Array(local.buffer), name, packed);
    central.push(new Uint8Array(dir.buffer), name);
    at += 30 + name.length + packed.length;
  }
  const dirSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true); end.setUint32(16, at, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of all) { out.set(c, o); o += c.length; }
  return out;
}

describe("an MSI board's manual from MSI's own list", () => {
  const z370: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "MSI", model: "Z370-A PRO", source: "detected", code: "MS-7B48" };
  const LIST = msiManualList(z370.model)!;
  const ZIP = "https://download-2.msi.com/archive/mnu_exe/E7B48v1.0.zip";
  // MSI's list for the board, cut to the fields around its files, as MSI's China site answered it on Dec 17 2026.
  const list = JSON.stringify({ status: { code: 200 }, result: { title: "Z370-A PRO", downloads: { Manual: [
    { download_url: "https:\/\/download.msi.cn\/archive\/mnu_exe\/M7B48v1.3_ASIA.zip", language_title: "Asia", download_version: "1.3" },
    { download_url: "https://download.msi.cn/archive/mnu_exe/E7B48v1.0.zip", language_title: "English", download_version: "1.0" },
    { download_url: "https://download.msi.cn/archive/mnu_exe/M7B48v1.0_SC.zip", language_title: "Simplified Chinese", download_version: "1.0" },
  ] } } });
  const MANUAL = new TextEncoder().encode(`%PDF-1.4\n${"Z370-A PRO user guide. JFP1 front panel header. ".repeat(200)}\n%%EOF\n`);
  const zip = zipOf([{ name: "readme.txt", data: new TextEncoder().encode("Thank you for buying MSI.") }, { name: "E7B48v1.0/E7B48v1.0.pdf", data: MANUAL }]);
  const json = (text: string) => () => new Response(text, { headers: { "content-type": "application/json" } });
  const zipAt = () => new Response(zip, { headers: { "content-type": "application/zip", "content-length": String(zip.length) } });
  function web(routes: Record<string, () => Response>) {
    const asked: string[] = [];
    const fetch: Fetch = async (url) => { asked.push(url); return routes[url]?.() ?? new Response(null, { status: 404 }); };
    return { fetch, asked };
  }

  it("reads the board's list on MSI's China site and checks the English manual on MSI's download host", async () => {
    const w = web({ [LIST]: json(list), [ZIP]: zipAt });
    expect(await probeMsiList(w.fetch, z370)).toBe(ZIP);
    expect(w.asked).toEqual([LIST, ZIP]);
    // Turned away, or a board the list hasn't: nothing, after one request.
    for (const answer of [() => new Response(null, { status: 403 }), json(JSON.stringify({ status: { code: 404 }, result: null }))]) {
      const away = web({ [LIST]: answer });
      expect(await probeMsiList(away.fetch, z370)).toBeNull();
      expect(away.asked).toEqual([LIST]);
    }
    expect(await probeMsiList(w.fetch, { ...z370, maker: "ASRock" })).toBeNull();
  });

  it("adds an older MSI board's zipped manual and passes the PDF inside it through", async () => {
    const t = await manualSetup({ [LIST]: json(list), [ZIP]: zipAt });
    const m = (await t.ask(z370)).manual!;
    expect(m).toMatchObject({ url: ZIP, host: "download-2.msi.com", source: "found" });
    const res = await t.call(`${t.base}/${m.id}/pdf`, { cookie: t.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(MANUAL);
  });

  it("opens a zip only for the PDF in it", async () => {
    const stored = zipOf([{ name: "E7B48v1.0.pdf", data: MANUAL, store: true }]);
    const at = (z: Uint8Array) => web({ [ZIP]: () => new Response(z, { headers: { "content-type": "application/zip" } }) });
    expect(await checkManualAddress(at(stored).fetch, "MSI", ZIP)).toEqual({ url: ZIP, host: "download-2.msi.com", bytes: MANUAL.length });
    const noPdf = zipOf([{ name: "E7B48v1.0.exe", data: MANUAL }, { name: "notes.pdf", data: new TextEncoder().encode("not a pdf") }]);
    expect(await checkManualAddress(at(noPdf).fetch, "MSI", ZIP)).toBe("That zip file has no PDF manual in it.");
  });

  it("names Rig in the User-Agent of every request it sends", async () => {
    const agents: (string | null)[] = [];
    const t = await manualSetup({}, {}, (_url, init) => { agents.push(new Headers(init?.headers).get("user-agent")); return new Response(null, { status: 404 }); });
    await t.ask(z370);
    expect(agents.length).toBeGreaterThan(1);
    expect(new Set(agents)).toEqual(new Set([RIG_AGENT]));
  });
});

describe("a board's manual by the Internet Archive's index of the maker's folder", () => {
  const board: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "Gigabyte", model: "B850 AORUS ELITE WIFI7", source: "detected" };
  const [MAIN] = savedIndexQueries(board.maker, board.model);
  const FILE = "https://download.gigabyte.com/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1102_e.pdf";
  const noPause = { pause: async () => {} };
  const COPY = `https://web.archive.org/web/20250101000000id_/${FILE}`;
  const index = [
    "http://download.gigabyte.com:80/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1102_e.pdf 20250101000000",
    "https://download.gigabyte.com/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1102_sc.pdf 20250101000000",
    "https://download.gigabyte.com/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1001_e.pdf 20240101000000",
  ].join("\n");
  const text = (t: string) => () => new Response(t, { headers: { "content-type": "text/plain" } });
  const pdf = () => new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), { headers: { "content-type": "application/pdf" } });
  const pdfHead = () => new Response(null, { headers: { "content-type": "application/pdf" } });
  function web(routes: Record<string, () => Response>) {
    const asked: string[] = [];
    const fetch: Fetch = async (url) => { asked.push(url); return routes[url]?.() ?? new Response(null, { status: 404 }); };
    return { fetch, asked };
  }

  it("takes the file on the maker's host when it's still there", async () => {
    const w = web({ [MAIN]: text(index), [FILE]: pdfHead });
    expect(await probeSavedManual(w.fetch, board)).toBe(FILE);
    expect(w.asked).toEqual([MAIN, FILE]);
  });

  it("takes the Archive's copy when the maker's host has the file no more, and opens it like the maker's own", async () => {
    const w = web({ [MAIN]: text(index) });
    expect(await probeSavedManual(w.fetch, board)).toBe(COPY);
    // The Archive sends a copy to its nearest saved time: still the same file of Gigabyte's, so it's followed.
    const NEAR = `https://web.archive.org/web/20250102030405id_/${FILE}`;
    const open = web({ [COPY]: () => new Response(null, { status: 302, headers: { location: NEAR } }), [NEAR]: pdf });
    expect(await checkManualAddress(open.fetch, board.maker, COPY)).toEqual({ url: NEAR, host: "web.archive.org", bytes: undefined });
    // A redirect to a copy of another site's file isn't.
    const off = web({ [COPY]: () => new Response(null, { status: 302, headers: { location: "https://web.archive.org/web/2025id_/https://evil.example/a.pdf" } }) });
    expect(await checkManualAddress(off.fetch, board.maker, COPY)).toMatch(/isn't Gigabyte's own site/);
  });

  it("asks once more when the Archive turns the request away, since it often answers the next", async () => {
    let tries = 0;
    const pauses: number[] = [];
    const w = web({ [MAIN]: () => (++tries === 1 ? new Response(null, { status: 503 }) : text(index)()), [FILE]: pdfHead });
    expect(await probeSavedManual(w.fetch, board, { pause: async (ms) => { pauses.push(ms); } })).toBe(FILE);
    expect(w.asked).toEqual([MAIN, MAIN, FILE]);
    expect(pauses).toEqual([2000]);
  });

  it("gives nothing when the Archive turns the request away twice or has no file for the board", async () => {
    const away = web({ [MAIN]: () => new Response(null, { status: 503 }) });
    expect(await probeSavedManual(away.fetch, board, noPause)).toBeNull();
    expect(away.asked).toEqual([MAIN, MAIN]);
    const other = web({ [MAIN]: text("https://download.gigabyte.com/FileList/Manual/mb_manual_b850m-ds3h_1001_e.pdf 20250101000000") });
    expect(await probeSavedManual(other.fetch, board)).toBeNull();
    // Only boards, and only makers whose folders the index is read for.
    const none = web({});
    expect(await probeSavedManual(none.fetch, { ...board, kind: "gpu" })).toBeNull();
    expect(await probeSavedManual(none.fetch, { ...board, maker: "ASRock" })).toBeNull();
    expect(none.asked).toEqual([]);
  });
});

describe("Rig's own copy of the Archive's index", () => {
  const board: ManualTarget = { part: "motherboard", kind: "motherboard", maker: "Gigabyte", model: "B850 AORUS ELITE WIFI7", source: "detected" };
  const [MAIN] = savedIndexQueries(board.maker, board.model);
  const FILE = "https://download.gigabyte.com/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1102_e.pdf";
  const noPause = { pause: async () => {} };
  const kept: SavedFile[] = [{ original: FILE, timestamp: "20250101000000" }];
  const NOW = Date.parse("2026-12-18T00:00:00Z");
  const DAY = 864e5;
  function copies(start: Record<string, { files: SavedFile[]; at: number }> = {}) {
    const rows = new Map(Object.entries(start).map(([q, r]) => [q, { files: r.files, at: new Date(r.at) }]));
    const c: SavedIndexCopies = {
      get: async (q) => rows.get(q) ?? null,
      put: async (q, files, at) => { rows.set(q, { files, at }); },
      ages: async () => new Map([...rows].map(([q, r]) => [q, r.at])),
    };
    return { c, rows };
  }
  function web(routes: Record<string, () => Response>) {
    const asked: string[] = [];
    const fetch: Fetch = async (url) => { asked.push(url); return routes[url]?.() ?? new Response(null, { status: 404 }); };
    return { fetch, asked };
  }
  const text = (t: string) => () => new Response(t, { headers: { "content-type": "text/plain" } });
  const pdfHead = () => new Response(null, { headers: { "content-type": "application/pdf" } });

  it("reads a recent copy and asks the Archive nothing, so the search doesn't wait on it", async () => {
    const { c } = copies({ [MAIN]: { files: kept, at: NOW - 3 * DAY } });
    const w = web({ [FILE]: pdfHead });
    expect(await probeSavedManual(w.fetch, board, { copies: c, now: () => NOW })).toBe(FILE);
    expect(w.asked).toEqual([FILE]);
  });

  it("for a first quick look, uses only a recent copy and only a file the maker's host still has", async () => {
    const quick = { now: () => NOW, keptOnly: true };
    const recent = copies({ [MAIN]: { files: kept, at: NOW - 3 * DAY } });
    const there = web({ [FILE]: pdfHead });
    expect(await probeSavedManual(there.fetch, board, { copies: recent.c, ...quick })).toBe(FILE);
    expect(there.asked).toEqual([FILE]);
    // The file is gone from the maker's host: no Archive copy yet, so the names Rig works out still get their turn.
    const gone = web({});
    expect(await probeSavedManual(gone.fetch, board, { copies: recent.c, ...quick })).toBeNull();
    expect(gone.asked).toEqual([FILE]);
    // No copy, or only an old one: the Archive isn't asked.
    for (const c of [copies().c, copies({ [MAIN]: { files: kept, at: NOW - 40 * DAY } }).c]) {
      const w = web({ [MAIN]: text(`${FILE} 20250101000000`), [FILE]: pdfHead });
      expect(await probeSavedManual(w.fetch, board, { copies: c, ...quick })).toBeNull();
      expect(w.asked).toEqual([]);
    }
  });

  it("keeps what it reads from the Archive, and uses an older copy when the Archive doesn't answer", async () => {
    const fresh = copies();
    const w = web({ [MAIN]: text(`${FILE} 20250101000000`), [FILE]: pdfHead });
    expect(await probeSavedManual(w.fetch, board, { copies: fresh.c, now: () => NOW })).toBe(FILE);
    expect(fresh.rows.get(MAIN)).toEqual({ files: kept, at: new Date(NOW) });

    // With an older copy to fall back on, the search asks the Archive only once.
    const stale = copies({ [MAIN]: { files: kept, at: NOW - 40 * DAY } });
    const down = web({ [MAIN]: () => new Response(null, { status: 503 }), [FILE]: pdfHead });
    expect(await probeSavedManual(down.fetch, board, { copies: stale.c, now: () => NOW, ...noPause })).toBe(FILE);
    expect(down.asked).toEqual([MAIN, FILE]);
    expect(stale.rows.get(MAIN)!.at).toEqual(new Date(NOW - 40 * DAY));
  });

  it("the daily job reads the answers it has no copy of first, then the oldest, a few per run, a few seconds apart", async () => {
    const all = savedIndexWarmQueries().map((x) => x.query);
    const recent = Object.fromEntries(all.map((q) => [q, { files: [], at: NOW - DAY }]));
    const { c, rows } = copies({ ...recent, [all[5]]: { files: [], at: NOW - 30 * DAY }, [all[9]]: { files: [], at: NOW - 10 * DAY } });
    rows.delete(all[2]);
    // The Archive turns the first request for all[5] away, and answers the one more try.
    let turned = false;
    const routes = Object.fromEntries(all.map((q) => [q, text("")]));
    routes[all[5]] = () => (turned ? text("")() : ((turned = true), new Response(null, { status: 503 })));
    const w = web(routes);
    const pauses: number[] = [];
    expect(await warmSavedIndex(w.fetch, c, { now: () => NOW, max: 3, pause: async (ms) => { pauses.push(ms); } })).toBe(3);
    expect(w.asked).toEqual([all[2], all[5], all[5], all[9]]);
    expect(pauses).toEqual([5000, 5000, 5000]);
    expect([all[2], all[5], all[9]].map((q) => rows.get(q)!.at)).toEqual([new Date(NOW), new Date(NOW), new Date(NOW)]);
    // Nothing is due when every copy is recent, and a copy stays when the Archive doesn't answer.
    const quiet = web({});
    expect(await warmSavedIndex(quiet.fetch, c, { now: () => NOW, max: 3, ...noPause })).toBe(0);
    expect(quiet.asked).toEqual([]);
  });

  it("keeps the copies in the database, shared by every search, and the daily job fills them", async () => {
    const { db } = await setup();
    const store = new Store(db).savedIndexCopies();
    expect(await store.get(MAIN)).toBeNull();
    await store.put(MAIN, kept, new Date(NOW));
    expect(await store.get(MAIN)).toEqual({ files: kept, at: new Date(NOW) });
    const A320 = "https://download.gigabyte.com/FileList/Manual/mb_manual_a320m-s2h_1101_e.pdf";
    const w = web({ [savedIndexWarmQueries()[0].query]: text(`${A320} 20240101000000`) });
    const deps = { database: () => ({ db, close: async () => {} }), fetch: w.fetch, now: () => NOW, pause: async () => {} };
    expect(await daily({ WEB_ORIGIN: "", BETTER_AUTH_SECRET: "" }, deps)).toBe(1);
    // Ten answers due; the nine the Archive turned away were each asked once more.
    expect(w.asked.length).toBe(19);
    expect((await store.ages()).size).toBe(2);
    expect((await store.get(savedIndexWarmQueries()[0].query))!.files).toEqual([{ original: A320, timestamp: "20240101000000" }]);
  });
});

describe("a manual's PDF", () => {
  it("passes the maker's PDF through", async () => {
    const t = await manualSetup();
    const m = (await t.found())!;
    const res = await t.call(`${t.base}/${m.id}/pdf`, { cookie: t.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
  });

  it("refuses what isn't a PDF, or is too big, when it's downloaded later", async () => {
    const t = await manualSetup();
    let m = (await t.found())!;
    const pdf = () => t.call(`${t.base}/${m.id}/pdf`, { cookie: t.cookie });

    t.web.routes[BOARD_URL] = () => new Response("<html>moved</html>", { headers: { "content-type": "text/html" } });
    const html = await pdf();
    expect(html.status).toBe(502);
    expect(((await html.json()) as { message: string }).message).toMatch(/isn't a PDF/);
    // The shared cache forgets that address, so the next device looks again.
    t.web.routes[BOARD_URL] = pdfAt;
    expect(await t.ask()).toEqual({ manual: null, lookup: true });
    m = (await t.found())!;

    t.web.routes[BOARD_URL] = () => new Response(PDF, { headers: { "content-length": String(MANUAL_MAX_BYTES + 1) } });
    const big = await pdf();
    expect(big.status).toBe(502);
    expect(((await big.json()) as { message: string }).message).toMatch(/bigger than Rig downloads/);

    // No content-length: it stops once the download passes the limit.
    const chunk = new Uint8Array(8 * 1024 * 1024);
    t.web.routes[BOARD_URL] = () => {
      let sent = 0;
      return new Response(new ReadableStream<Uint8Array>({
        pull(c) {
          if (sent === 0) { c.enqueue(PDF); sent += PDF.length; return; }
          if (sent > MANUAL_MAX_BYTES * 2) { c.close(); return; }
          c.enqueue(chunk); sent += chunk.length;
        },
      }));
    };
    const endless = await pdf();
    expect(endless.status).toBe(200);
    await expect(endless.arrayBuffer()).rejects.toThrow();
  });

  it("re-checks the stored address against the maker before downloading", async () => {
    const t = await manualSetup();
    const m = (await t.found())!;
    // As if the row had been changed to point elsewhere.
    await t.db.updateTable("manuals").set({ url: "https://evil.net/manual.pdf" }).where("id", "=", m.id).execute();
    t.web.asked.length = 0;
    const res = await t.call(`${t.base}/${m.id}/pdf`, { cookie: t.cookie });
    expect(res.status).toBe(502);
    expect(t.web.asked).toEqual([]);
  });

  it("has no PDF for a file the person added", async () => {
    const t = await manualSetup();
    const m = await (await t.addFile({ part: "extra:case", kind: "case", maker: "Fractal Design", model: "North", source: "added" }, "North-manual.pdf", 4_000_000)).json() as Manual;
    expect(m).toMatchObject({ source: "added", title: "Fractal Design North manual", bytes: 4_000_000, indexed: false });
    expect(m.url).toBeUndefined();
    const res = await t.call(`${t.base}/${m.id}/pdf`, { cookie: t.cookie });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { message: string }).message).toMatch(/added from a file/);
    expect((await t.addFile({ ...board }, "x.pdf", MANUAL_MAX_BYTES + 1)).status).toBe(400);
    expect((await t.addFile({ ...board }, "", 10)).status).toBe(400);
  });
});

describe("reading and searching manuals", () => {
  async function withPages() {
    const t = await manualSetup();
    const m = (await t.found())!;
    const res = await t.save(m.id, boardPages, [{ page: 12, kind: "board-layout", label: "Board layout" }, { page: 23, kind: "front-panel" }, { page: 41, kind: "fan-headers" }]);
    expect(res.status).toBe(200);
    return { ...t, m: await res.json() as Manual };
  }

  it("saves the pages, marks the manual read and lists its diagram pages", async () => {
    const { m, list, call, base, cookie } = await withPages();
    expect(m).toMatchObject({ indexed: true, pageCount: 41, diagrams: [{ page: 12, kind: "board-layout" }, { page: 23, kind: "front-panel", label: "Front panel header" }, { page: 41, kind: "fan-headers" }] });
    expect((await list())[0]).toEqual(m);
    expect(await (await call(`${base}/${m.id}/pages/23`, { cookie })).json()).toEqual(boardPages[2]);
    expect((await call(`${base}/${m.id}/pages/2`, { cookie })).status).toBe(404);
    expect((await call(`${base}/${m.id}/pages/zero`, { cookie })).status).toBe(400);
  });

  it("finds pages from a plain question and from header names, best first", async () => {
    const { search, m } = await withPages();
    const prose = await search("how do I connect the front panel");
    expect(prose[0]).toMatchObject({ manualId: m.id, page: 23, part: "board", title: "ROG STRIX B650-A GAMING WIFI user manual" });
    expect(prose[0].snippet).toMatch(/«front» «panel»/);
    expect(prose[0].snippet.length).toBeLessThanOrEqual(225);

    expect((await search("F_PANEL")).map((h) => h.page).sort()).toEqual([12, 23]);
    expect((await search("CPU_FAN")).map((h) => h.page).sort()).toEqual([12, 41]);
    expect((await search("JRGB1")).map((h) => h.page)).toEqual([12]);
    expect((await search("M2_1")).map((h) => h.page)).toEqual([12]);
    expect((await search("connecting fans"))[0].page).toBe(41);
    expect((await search("DIMM_A2"))[0].page).toBe(30);
    expect(await search("the of and")).toEqual([]);
    expect(await search("   ")).toEqual([]);
    expect(await search("dishwasher")).toEqual([]);
    expect(await search("fan", "&limit=1")).toHaveLength(1);
    expect(await search("F_PANEL", "&manual=someone-elses")).toEqual([]);
    expect(await search("F_PANEL", `&manual=${m.id}`)).toHaveLength(2);
  });

  it("checks page text and diagrams, and takes several megabytes for a long manual", async () => {
    const { save, m, call, base, cookie } = await withPages();
    expect((await save(m.id, boardPages, [{ page: 99, kind: "specs" }])).status).toBe(400);
    expect((await save(m.id, boardPages, [{ page: 1, kind: "selfie" }])).status).toBe(400);
    expect((await save(m.id, [{ n: -1, text: "x" }] as ManualPage[])).status).toBe(400);
    expect((await save("not-a-manual", boardPages)).status).toBe(404);

    const long = Array.from({ length: 650 }, (_, i) => ({ n: i + 1, text: `Page ${i + 1}. ${"Lorem ipsum dolor sit amet. ".repeat(250)}` }));
    const res = await save(m.id, long);
    expect(res.status).toBe(200);
    // Only this route takes that much.
    expect((await call(base, { method: "POST", json: { target: board, name: "x".repeat(3_000_000), bytes: 10 }, cookie })).status).toBe(413);
    expect(await res.json()).toMatchObject({ pageCount: 650, diagrams: [] });
    const p600 = await (await call(`${base}/${m.id}/pages/600`, { cookie })).json() as ManualPage;
    expect(p600.text.length).toBe(6000);
    expect((await call(`${base}/${m.id}/pages/601`, { cookie })).status).toBe(404);
    // The old pages are gone.
    expect(((await (await call(`${base}/${m.id}/pages/23`, { cookie })).json()) as ManualPage).text).toMatch(/^Page 23\. Lorem/);
  });

  it("keeps one manual per part: adding again replaces the old one and its pages", async () => {
    const { addFile, list, search, m } = await withPages();
    const again = await (await addFile({ ...board, source: "added" }, "my-copy.pdf")).json() as Manual;
    const now = await list();
    expect(now.map((x) => x.id)).toEqual([again.id]);
    expect(now[0].id).not.toBe(m.id);
    expect(await search("F_PANEL")).toEqual([]);
  });

  it("removes a manual with its pages", async () => {
    const { call, base, cookie, m, list, search } = await withPages();
    expect((await call(`${base}/${m.id}`, { method: "DELETE", cookie })).status).toBe(204);
    expect(await list()).toEqual([]);
    expect(await search("F_PANEL")).toEqual([]);
    expect((await call(`${base}/${m.id}`, { method: "DELETE", cookie })).status).toBe(404);
    expect((await call(`${base}/${m.id}/pages/23`, { cookie })).status).toBe(404);
  });

  it("keeps manuals private to the account", async () => {
    const { call, signUp, base, m, id, s } = await withPages();
    const eve = await signUp("eve@example.com");
    expect((await call(base, { cookie: eve })).status).toBe(404);
    // Even with the same PC on her account, Ana's manuals aren't hers.
    await call(`/api/machines/${id}/sync`, { method: "PUT", json: s, cookie: eve });
    expect(await (await call(base, { cookie: eve })).json()).toEqual([]);
    expect(await (await call(`${base}/search?q=F_PANEL`, { cookie: eve })).json()).toEqual([]);
    expect((await call(`${base}/${m.id}/pages/23`, { cookie: eve })).status).toBe(404);
    expect((await call(`${base}/${m.id}/pdf`, { cookie: eve })).status).toBe(404);
    expect((await call(`${base}/${m.id}/pages`, { method: "PUT", json: { pages: [{ n: 1, text: "mine now" }], diagrams: [] }, cookie: eve })).status).toBe(404);
    expect((await call(`${base}/${m.id}`, { method: "DELETE", cookie: eve })).status).toBe(404);
    expect((await call(base)).status).toBe(401);
    expect((await call(`/api/machines/someone-elses/manuals/find`, { method: "POST", json: { target: board }, cookie: eve })).status).toBe(404);
  });
});
