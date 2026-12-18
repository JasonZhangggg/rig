// The manuals API (paths and shapes in packages/core/src/api.ts). Every route
// needs an account, and the PC must be on it, like recordings.

import {
  MANUAL_CHECK_RESERVE, MANUAL_MAX_BYTES, savedIndexQueries, boardKey, hasDownloadSite, makerId, readingProblem,
  type AddManualRequest, type BoardLayoutReply, type FindManualReply, type FindManualRequest, type LayoutReading, type Manual, type ManualHit, type ManualTarget,
  type SaveLayoutRequest,
} from "@rig/core";
import { parseReading } from "@rig/ai";
import type { AppHono, C } from "./app";
import type { BoardLayoutRow, MachineParts } from "./db";
import {
  MISS_DAYS, budgeted, checkManualAddress, checkPages, checkTarget, openPdf, pdfStream, probeAsusManual, probeBudget, probeMakerManual, probeMsiList, MSI_LIST_SHARE, probeSavedManual, SAVED_INDEX_RESERVE, sourceKey,
  trimSnippet, type Budgeted, type Fetch, type Found, type SavedIndexCopies,
} from "./manuals";

/** A layout read that started this long ago and never finished is tried again. */
const LAYOUT_STALE_MS = 3 * 60_000;
/** A failed layout read is tried again after this long, like a manual Rig couldn't find. */
const LAYOUT_RETRY_MS = 7 * 864e5;

export interface ManualDeps {
  validId: (id: string) => boolean;
  machine: (c: C) => Promise<MachineParts<never> | null>;
  notFound: (c: C) => Response;
  now: () => Date;
  fetch: Fetch;
}

/** What an app from before the person's own AI gets from a route whose body changed. */
const UPDATE_RIG = "This version of Rig needs an update. Update Rig, then try again.";
/** The largest picture the app renders a layout page at, so no reading's position can be past it. */
const LAYOUT_MAX_PX = 2600;

const SEARCH_LIMIT = 20;
const SEARCH_MAX = 50;

export function manualRoutes(app: AppHono, d: ManualDeps) {
  const { validId } = d;
  const base = "/api/machines/:id/manuals";
  const noManual = (c: C) => c.json({ message: "That manual isn't on this PC." }, 404);
  /** Whether Rig can look for this part's manual on its maker's own hosts: MSI, Gigabyte, ASRock and ASUS boards. */
  const probeable = (t: ManualTarget) => t.kind === "motherboard" && (hasDownloadSite(t.maker) || makerId(t.maker) === "asus");
  /**
   * A board's manual from its maker's own hosts, by the maker's file names or, for ASUS, its list of the model's
   * manuals, checked like an address the AI found. For MSI and Gigabyte, when no name Rig works out is there, the
   * Internet Archive's index of the maker's folder gives the real name, on the maker's host or as the Archive's copy;
   * Rig reads its own recent copy of that index (the saved_index table) so a search doesn't wait on the Archive.
   * It asks with what's left of the search's budget, keeping one request for opening what it found and a few for the index.
   */
  const fromMakerHosts = async (t: ManualTarget, net: Budgeted, copies: SavedIndexCopies): Promise<Found | null> => {
    const max = net.left() - MANUAL_CHECK_RESERVE;
    if (max <= 0) return null;
    // ASUS and MSI publish a list of each board's manuals. Then the file Rig's kept copy of the Archive's index names,
    // when the maker's host still has it (one or two requests), the names Rig works out (up to dozens), and last the
    // Archive's index read now, or the Archive's copy of the file.
    const now = () => d.now().getTime();
    const url = makerId(t.maker) === "asus" ? await probeAsusManual(net.fetch, t, { max })
      : (await probeMsiList(net.fetch, t, { max: Math.min(max, MSI_LIST_SHARE) }))
        ?? (await probeSavedManual(net.fetch, t, { max: Math.min(net.left() - MANUAL_CHECK_RESERVE, 2), copies, now, keptOnly: true }))
        ?? (await probeMakerManual(net.fetch, t, { max: savedIndexQueries(t.maker, t.model, t.code).length ? net.left() - MANUAL_CHECK_RESERVE - SAVED_INDEX_RESERVE : net.left() - MANUAL_CHECK_RESERVE }))
        ?? (await probeSavedManual(net.fetch, t, { max: net.left() - MANUAL_CHECK_RESERVE, copies, now }));
    if (!url) return null;
    const opened = await checkManualAddress(net.fetch, t.maker, url);
    return typeof opened === "string" ? null : { ...opened, title: "" };
  };
  const manualOf = async (c: C, m: { id: string }) => {
    const mid = c.req.param("mid")!;
    return validId(mid) ? c.get("store").manual(c.get("user").id, m.id, mid) : null;
  };

  app.get(base, async (c) => {
    const m = await d.machine(c);
    return m ? c.json(await c.get("store").manuals(c.get("user").id, m.id)) : d.notFound(c);
  });

  app.get(`${base}/search`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const q = (c.req.query("q") ?? "").trim();
    const manualId = c.req.query("manual");
    if (manualId !== undefined && !validId(manualId)) return noManual(c);
    const asked = Number(c.req.query("limit") ?? SEARCH_LIMIT);
    const limit = Number.isFinite(asked) ? Math.min(SEARCH_MAX, Math.max(1, Math.round(asked))) : SEARCH_LIMIT;
    if (!q) return c.json([]);
    const rows = await c.get("store").searchManuals(c.get("user").id, m.id, q, { manualId, limit });
    return c.json(rows.map((r): ManualHit => ({ manualId: r.manualId, title: r.title, part: r.part, page: r.page, snippet: trimSnippet(r.snippet) })));
  });

  // The person's AI looks the part's manual up on their device; the server keeps the address only when it's the maker's own
  // PDF. What was found is shared between accounts.
  app.post(`${base}/find`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const body = await c.req.json().catch(() => null) as Partial<FindManualRequest> | null;
    if (!body || typeof body !== "object" || body.target === undefined) return c.json({ message: UPDATE_RIG }, 400);
    const t = checkTarget(body.target);
    if (typeof t === "string") return c.json({ message: t }, 400);
    const store = c.get("store");
    const user = c.get("user");
    const key = sourceKey(t);
    // Every request this search sends to makers' sites, within the budget: a Worker may send only so many per request.
    const net = budgeted(d.fetch, probeBudget(c.env.MANUAL_PROBE_BUDGET));
    const given = body.given === true;
    const cached = given ? null : await store.manualSource(key);
    const fresh = (at: Date | null | undefined) => !!at && d.now().getTime() - at.getTime() < MISS_DAYS * 864e5;
    const missed = cached && "missedAt" in cached ? cached : null;
    // The maker's download hosts are asked once a week per board, before the AI or after it, whichever comes first.
    // A miss cached before Rig asked them doesn't stop it asking.
    let probed = fresh(missed?.probedAt);
    const probe = async (): Promise<Found | null> => {
      if (!probeable(t) || probed) return null;
      probed = true;
      const guessed = await fromMakerHosts(t, net, store.savedIndexCopies());
      if (!guessed) await store.markManualProbed(key, d.now());
      return guessed;
    };
    let found: Found | null;
    if (given) {
      // An address the person pasted: checked like a found one, kept for this PC, not shared with every account.
      const f = body.found as { url?: unknown; title?: unknown } | null | undefined;
      if (!f || typeof f !== "object" || typeof f.url !== "string" || f.url.length > 2000) return c.json({ message: "Paste the address of the manual's PDF." }, 400);
      const opened = await checkManualAddress(net.fetch, t.maker, f.url.trim());
      if (typeof opened === "string") return c.json<FindManualReply>({ manual: null, problem: opened });
      found = { ...opened, title: typeof f.title === "string" ? f.title.replace(/\s+/g, " ").trim().slice(0, 200) : "" };
    } else if (cached && "found" in cached) found = cached.found;
    else if (body.found === undefined) {
      // The maker's own hosts first (MSI's, Gigabyte's, ASRock's and ASUS's): quick, and they need no AI on the device.
      const guessed = await probe();
      if (guessed) {
        await store.saveManualSource(key, guessed, d.now());
        found = guessed;
      } else if (fresh(missed?.missedAt)) return c.json<FindManualReply>({ manual: null });
      else return c.json<FindManualReply>({ manual: null, lookup: true });
    } else if (body.found === null) {
      // The AI found nothing. The maker's download hosts may still have it, if they weren't asked already.
      const guessed = await probe();
      await store.saveManualSource(key, guessed, d.now());
      if (!guessed) return c.json<FindManualReply>({ manual: null });
      found = guessed;
    } else {
      const f = body.found as { url?: unknown; title?: unknown };
      if (!f || typeof f !== "object" || typeof f.url !== "string" || f.url.length > 2000 || (f.title !== undefined && typeof f.title !== "string")) {
        return c.json({ message: "found must be the manual's address and title." }, 400);
      }
      const opened = await checkManualAddress(net.fetch, t.maker, f.url);
      // The device's AI picked a wrong address. That isn't a miss for everyone: the next device may find the right one.
      // The reason goes back, so the screen can say what went wrong rather than that there's no manual.
      if (typeof opened === "string") {
        const guessed = await probe();
        if (!guessed) return c.json<FindManualReply>({ manual: null, problem: opened });
        found = guessed;
      } else found = { ...opened, title: (f.title ?? "").replace(/\s+/g, " ").trim().slice(0, 200) };
      await store.saveManualSource(key, found, d.now());
    }
    const manual = await store.putManual(user.id, m.id, {
      id: crypto.randomUUID(), part: t.part, kind: t.kind, maker: t.maker, model: t.model,
      title: found.title || `${t.maker} ${t.model} user manual`, url: found.url, host: found.host, source: "found", bytes: found.bytes,
    }, d.now());
    return c.json<FindManualReply>({ manual });
  });

  // A PDF the person picked on their device. Only its details come here; the file stays there.
  app.post(base, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const body = await c.req.json().catch(() => null) as Partial<AddManualRequest> | null;
    const t = checkTarget(body?.target);
    if (typeof t === "string") return c.json({ message: t }, 400);
    if (typeof body?.name !== "string" || !body.name.trim() || body.name.length > 260) return c.json({ message: "name must be the file's name." }, 400);
    if (typeof body.bytes !== "number" || !Number.isInteger(body.bytes) || body.bytes < 1 || body.bytes > MANUAL_MAX_BYTES) {
      return c.json({ message: `Rig takes manuals up to ${Math.round(MANUAL_MAX_BYTES / 1024 / 1024)} MB.` }, 400);
    }
    const title = t.model.toLowerCase().startsWith(t.maker.toLowerCase()) ? `${t.model} manual` : `${t.maker} ${t.model} manual`;
    const manual: Manual = await c.get("store").putManual(c.get("user").id, m.id, {
      id: crypto.randomUUID(), part: t.part, kind: t.kind, maker: t.maker, model: t.model, title, source: "added", bytes: body.bytes,
    }, d.now());
    return c.json(manual);
  });

  // The maker's PDF, passed through so the app doesn't depend on the maker's
  // site allowing it. The address comes from the database, never the request,
  // and is checked against the maker again before every download.
  app.get(`${base}/:mid/pdf`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const man = await manualOf(c, m);
    if (!man) return noManual(c);
    if (!man.url) return c.json({ message: "This manual was added from a file, so only the device it was added on has it." }, 404);
    const open = await openPdf(d.fetch, man.maker, man.url, c.req.raw.signal);
    if (!open.ok) {
      if (open.stale) await c.get("store").forgetManualSource(sourceKey(man), man.url);
      return c.json({ message: open.tooBig ? "This manual is bigger than Rig downloads." : `Rig couldn't download this manual from ${man.host}. ${open.reason}` }, 502);
    }
    return new Response(pdfStream(open), {
      headers: { "content-type": "application/pdf", "content-disposition": "inline", "cache-control": "private, max-age=86400" },
    });
  });

  app.put(`${base}/:mid/pages`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const read = checkPages(await c.req.json().catch(() => null));
    if (typeof read === "string") return c.json({ message: read }, 400);
    const mid = c.req.param("mid");
    const man = validId(mid) ? await c.get("store").saveManualPages(c.get("user").id, m.id, mid, read) : null;
    return man ? c.json(man) : noManual(c);
  });

  app.get(`${base}/:mid/pages/:n`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const n = Number(c.req.param("n"));
    const mid = c.req.param("mid");
    if (!Number.isInteger(n) || n < 1) return c.json({ message: "The page number must be 1 or more." }, 400);
    const page = validId(mid) ? await c.get("store").manualPage(c.get("user").id, m.id, mid, n) : null;
    return page ? c.json(page) : c.json({ message: "That page hasn't been read." }, 404);
  });

  app.delete(`${base}/:mid`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const mid = c.req.param("mid");
    const ok = validId(mid) && await c.get("store").removeManual(c.get("user").id, m.id, mid);
    return ok ? c.body(null, 204) : noManual(c);
  });

  // ----- Board layouts: each board model's drawing is read once, for everyone -----

  const reply = (row: BoardLayoutRow | null, now: Date): BoardLayoutReply => {
    if (!row) return { status: "none" };
    if (row.status === "done" && row.reading) return { status: "done", layout: { maker: row.maker, model: row.model, page: row.page ?? 1, reading: row.reading as LayoutReading } };
    if (row.status === "reading" && now.getTime() - row.started_at.getTime() < LAYOUT_STALE_MS) return { status: "reading" };
    return row.status === "failed" && now.getTime() - row.updated_at.getTime() < LAYOUT_RETRY_MS ? { status: "failed" } : { status: "none" };
  };

  app.get("/api/machines/:id/board-layout", async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const maker = (c.req.query("maker") ?? "").trim(), model = (c.req.query("model") ?? "").trim();
    if (!maker || !model || maker.length > 80 || model.length > 120) return c.json({ message: "Give the board's maker and model." }, 400);
    return c.json(reply(await c.get("store").boardLayout(boardKey(maker, model)), d.now()));
  });

  // The person's AI reads the manual's layout page on their device. The board is the manual's, not the request's, and only a
  // manual found on the maker's site counts, so what everyone shares comes from the maker's own manual. One device claims
  // the read; only that account's reading is kept, and only when it has the shape of a board.
  app.post(`${base}/:mid/layout`, async (c) => {
    const m = await d.machine(c);
    if (!m) return d.notFound(c);
    const man = await manualOf(c, m);
    if (!man) return noManual(c);
    if (man.kind !== "motherboard" || man.source !== "found") return c.json({ message: "Rig reads layouts from a motherboard manual it found on the maker's site." }, 400);
    const body = await c.req.json().catch(() => null) as (Partial<SaveLayoutRequest> & { image?: unknown }) | null;
    if (body?.image !== undefined) return c.json({ message: UPDATE_RIG }, 400);
    const page = body?.page;
    if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || (man.pageCount && page > man.pageCount)) return c.json({ message: "page must be one of the manual's pages." }, 400);

    const store = c.get("store");
    const user = c.get("user");
    const key = boardKey(man.maker, man.model);
    const now = d.now();

    if (body!.reading === undefined) {
      const had = reply(await store.boardLayout(key), now);
      if (had.status !== "none") return c.json(had, had.status === "reading" ? 202 : 200);
      if (!(await store.claimBoardLayout(key, { maker: man.maker, model: man.model, page, userId: user.id }, now, LAYOUT_STALE_MS, LAYOUT_RETRY_MS))) {
        return c.json(reply(await store.boardLayout(key), d.now()), 202);
      }
      return c.json<BoardLayoutReply>({ status: "reading", read: true });
    }

    const row = await store.boardLayout(key);
    if (row?.status !== "reading" || row.read_by !== user.id) return c.json({ message: "Another PC is reading this board's layout, or it's already read." }, 409);
    if (body!.reading === null) await store.finishBoardLayout(key, { problem: "the device couldn't read it" }, now);
    else {
      const reading = cleanReading(body!.reading);
      const problem = reading ? readingProblem(reading) : "not a layout reading";
      await store.finishBoardLayout(key, problem ? { problem } : { reading }, now);
    }
    return c.json(reply(await store.boardLayout(key), d.now()));
  });
}

/** A reading as Rig keeps one: the reader's own cleaning, with every position on a picture Rig could have rendered. */
function cleanReading(raw: unknown): LayoutReading | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = parseReading(JSON.stringify(raw));
  if (!r) return null;
  const onPicture = (n: number) => n >= 0 && n <= LAYOUT_MAX_PX;
  return r.board.every(onPicture) && r.items.every((it) => it.slice(2).every((n) => onPicture(n as number))) ? r : null;
}
