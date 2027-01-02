// Talks to the Rig server. The website signs in with a cookie; the desktop
// app signs in through the browser and keeps a token in the OS keychain.
// Changes are only made from the Rig app on the PC itself, so preview, apply
// and undo aren't available through here.

import { oneEach } from "./oneEach";
import type { Manual, ManualDiagram, ManualHit, ManualPage, ManualTarget } from "./manuals";
import { changeOf, type Step, type StoredChange } from "./change";
import {
  ApiError, DELETE_WORD, desktopClientId, errorText, paths, readJson, unreachableText,
  type AddManualRequest, type GameRequirementsRequest, type GameRequirementsReply, type BoardLayoutReply, type FindManualReply, type FindManualRequest, type ReadLayoutRequest,
  type DeleteAccountRequest, type MachineSync, type SaveLayoutRequest, type SaveManualPagesRequest, type SyncReply,
} from "./api";
import type { RigAi } from "./ai";
import { factsFromManual, type ManualFacts } from "./manualFacts";
import { askAi, chatRequest, lookUp, type AiData } from "./aiData";
import type { DataExport } from "./export";
import type { Identity } from "./view";
import type { Account, Change, ChatEvent, ChatMessage, Log, Range, RigClient } from "./client";
import type { DiffRow, Game, HistoryPoint, PC, Upgrade } from "./model";
import type { Shop } from "./shop";
import type { GameRequirements } from "./canItRun";
import type { PCEvent, Recording, RecordingInfo } from "./recordings";
import type { NetworkCheckReply } from "./network";

const POLL_MS = 15_000;
/** How long a request may wait for the server to start answering. Calls that pass their own signal aren't limited. */
const REQUEST_TIMEOUT_MS = 30_000;
/** The browser page (the website only). */
const page = () => (globalThis as unknown as { location: { href: string } }).location;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Reads now and every POLL_MS while the page shows. A PC only uploads every 5 to 30 minutes, so a tab left in the background
 * stops asking, and reads again the moment it's shown. A failed read is skipped; the next one tries again.
 */
function poll<T>(read: () => Promise<T>, cb: (v: T) => void) {
  const doc = (globalThis as { document?: { visibilityState: string; addEventListener(type: "visibilitychange", f: () => void): void; removeEventListener(type: "visibilitychange", f: () => void): void } }).document;
  const hidden = () => doc?.visibilityState === "hidden";
  let stopped = false;
  let reading = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    timer = undefined;
    if (stopped || hidden()) return;
    reading = true;
    try { const v = await read(); if (!stopped) cb(v); } catch { /* keep showing the last one */ }
    reading = false;
    if (!stopped && !hidden()) timer = setTimeout(tick, POLL_MS);
  };
  const shown = () => { if (!hidden() && !reading && timer === undefined) void tick(); };
  doc?.addEventListener("visibilitychange", shown);
  void tick();
  return () => { stopped = true; clearTimeout(timer); doc?.removeEventListener("visibilitychange", shown); };
}
/** A request's path for the log, with ids and codes left out: "/machines/…/sync". */
const logPath = (path: string) => "/" + path.split("?")[0].split("/").filter(Boolean).map((s, i, all) => (i === 0 || (i === all.length - 1 && /^[a-z-]+$/.test(s)) ? s : "…")).join("/");

export interface CloudOptions {
  /** Where the API lives, like "/api" on the website or "https://…/api" in the desktop app. */
  base: string;
  /** Desktop: the saved sign-in token. Without these, the browser's cookie is used. */
  token?: { get(): Promise<string | null>; set(token: string | null): Promise<void> };
  /** Desktop: opens a page in the person's browser. */
  openUrl?: (url: string) => void;
  /** Website: the server has Google sign-in turned on. */
  google?: boolean;
  /** Debug log: each request with its status and timing, never its contents. */
  log?: Log;
  /** The person's own AI, which answers and looks things up on this device. */
  ai?: RigAi;
}

export class CloudClient implements RigClient {
  readonly kind = "web" as const;
  readonly caps = { local: false, applyChanges: false };

  constructor(private opts: CloudOptions) {
    // Offer only the sign-in that fits: browser code on the desktop, email and Google on the web.
    const self = this as Partial<Record<"signInWithBrowser" | "signInEmail" | "signInGoogle" | "approveDevice", unknown>>;
    if (!(opts.token && opts.openUrl)) self.signInWithBrowser = undefined;
    if (opts.token) { self.signInEmail = undefined; self.signInGoogle = undefined; self.approveDevice = undefined; }
    if (!opts.google) self.signInGoogle = undefined;
  }

  private async headers(json: boolean): Promise<Record<string, string>> {
    const h: Record<string, string> = json ? { "content-type": "application/json" } : {};
    const t = await this.opts.token?.get();
    if (t) h.authorization = `Bearer ${t}`;
    return h;
  }

  private async send(path: string, init: RequestInit = {}): Promise<Response> {
    // `credentials` is a browser option; written this way so the server can share this file's types.
    const credentials = { credentials: this.opts.token ? "omit" : "include" } as RequestInit;
    const headers = { ...(await this.headers(init.body != null)), ...init.headers };
    // A request the server never starts answering (a stalled connection, a filter holding it) gives up rather than holding Rig up.
    const stall = "signal" in init ? null : new AbortController();
    const timer = stall && setTimeout(() => stall.abort(), REQUEST_TIMEOUT_MS);
    const t = performance.now();
    const what = `server: ${init.method ?? "GET"} ${logPath(path)}`;
    try {
      const res = await fetch(this.opts.base + path, { ...credentials, ...(stall && { signal: stall.signal }), ...init, headers });
      this.opts.log?.(res.ok ? "info" : "warn", `${what} ${res.status} in ${Math.round(performance.now() - t)} ms`);
      return res;
    } catch (e) {
      const ms = Math.round(performance.now() - t);
      if (init.signal?.aborted) throw e;
      this.opts.log?.("warn", `${what} ${stall?.signal.aborted ? "gave up waiting" : "couldn't connect"} after ${ms} ms${e instanceof Error ? `: ${e.message}` : ""}`);
      throw new ApiError(0, unreachableText);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.send(path, init);
    if (!res.ok) throw new ApiError(res.status, await errorText(res));
    return res.status === 204 ? (undefined as T) : readJson<T>(res);
  }

  async signedIn() { return this.opts.token ? (await this.opts.token.get()) != null : true; }

  async account(): Promise<Account | null> {
    if (!(await this.signedIn())) return null;
    try { return await this.req<Account>(paths.me); } catch (e) {
      if (e instanceof ApiError && e.status === 401) { await this.opts.token?.set(null); return null; }
      throw e;
    }
  }

  async signOut() {
    try { await this.req(paths.signOut, { method: "POST", body: "{}" }); } finally { await this.opts.token?.set(null); }
  }

  async deleteAccount() {
    const body: DeleteAccountRequest = { confirm: DELETE_WORD };
    await this.req(paths.me, { method: "DELETE", body: JSON.stringify(body) });
    await this.opts.token?.set(null);
  }

  exportData() { return this.req<DataExport>(paths.exportData); }

  async signInEmail(email: string, password: string, create?: { name: string }): Promise<Account> {
    const r = await this.req<{ user: Account }>(create ? paths.signUpEmail : paths.signInEmail, {
      method: "POST",
      body: JSON.stringify(create ? { email, password, name: create.name } : { email, password }),
    });
    return { id: r.user.id, name: r.user.name, email: r.user.email };
  }

  async signInGoogle() {
    const r = await this.req<{ url: string }>(paths.signInSocial, {
      method: "POST",
      body: JSON.stringify({ provider: "google", callbackURL: page().href.split("#")[0] }),
    });
    page().href = r.url;
  }

  /** Desktop: shows a code, opens the website to approve it, and saves the token once approved. */
  async signInWithBrowser(): Promise<{ code: string; url: string; done: Promise<Account> }> {
    const { token, openUrl } = this.opts;
    const start = await this.req<{ device_code: string; user_code: string; verification_uri_complete?: string; verification_uri: string; interval?: number; expires_in: number }>(
      paths.deviceCode, { method: "POST", body: JSON.stringify({ client_id: desktopClientId }) });
    const url = start.verification_uri_complete ?? start.verification_uri;
    openUrl!(url);
    const done = (async () => {
      let wait = (start.interval ?? 5) * 1000;
      const until = Date.now() + start.expires_in * 1000;
      while (Date.now() < until) {
        await sleep(wait);
        const res = await fetch(this.opts.base + paths.deviceToken, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: start.device_code, client_id: desktopClientId }),
        });
        if (res.status >= 500) continue;
        const body = await readJson<{ access_token?: string; error?: string; error_description?: string }>(res);
        if (res.ok && body.access_token) {
          await token!.set(body.access_token);
          const me = await this.account();
          if (me) return me;
          throw new Error("Signed in, but Rig couldn't read the account.");
        }
        if (body.error === "slow_down") wait += 5000;
        else if (body.error !== "authorization_pending") throw new Error(body.error === "access_denied" ? "Sign-in was cancelled in the browser." : body.error_description ?? "Sign-in didn't finish.");
      }
      throw new Error("The sign-in code ran out. Try again.");
    })();
    return { code: start.user_code, url, done };
  }

  /** Website: checks the code from the desktop's link, then approves or refuses it. */
  async approveDevice(userCode: string, approve: boolean) {
    const code = userCode.trim().toUpperCase();
    const check = await this.send(paths.deviceCheck(code));
    if (!check.ok) throw new Error("That sign-in code isn't valid or has run out. Start again from the Rig app.");
    await this.req(approve ? paths.deviceApprove : paths.deviceDeny, { method: "POST", body: JSON.stringify({ userCode: code }) });
  }

  machines() { return this.req<PC[]>(paths.machines); }

  // A failed read keeps showing the last view.
  watch(id: string, cb: (pc: PC) => void) { return poll(() => this.req<PC>(paths.machine(id)), cb); }

  /** The check pings from the PC itself, so it runs only in the Rig app on that PC. */
  async checkNetwork(_id: string): Promise<NetworkCheckReply> { return { kind: "unsupported", reason: "elsewhere" }; }

  async rename(id: string, patch: Identity) {
    await this.req(paths.machine(id), { method: "PATCH", body: JSON.stringify(patch) });
  }

  history(id: string, range: Range) { return this.req<HistoryPoint[]>(paths.history(id, range)); }
  upgrades(id: string) { return this.req<Upgrade[]>(paths.upgrades(id)); }
  shop(id: string) { return this.req<Shop | null>(paths.shop(id)); }
  games(id: string) { return this.req<Game[]>(paths.games(id)); }
  /** What the account keeps for the game, or the person's AI looks it up and the server checks it against the page. */
  async gameRequirements(game: string): Promise<GameRequirements | null> {
    const ask = (body: GameRequirementsRequest) => this.req<GameRequirementsReply>(paths.gameRequirements, { method: "POST", body: JSON.stringify(body) });
    const kept = await ask({ game });
    if (!kept.lookup) return kept.requirements;
    const found = await lookUp(this.opts.ai, (ai) => ai.findRequirements(game));
    return (await ask({ game, found })).requirements;
  }
  async changes(id: string): Promise<Change[]> { return (await this.req<StoredChange[]>(paths.changes(id))).map(changeOf); }

  /** The busiest apps are read on the PC itself and never synced, so the website can't list them. */
  async processes(_id: string): Promise<null> { return null; }
  async events(id: string) { return oneEach(await this.req<PCEvent[]>(paths.events(id))); }
  recording(id: string, rid: string) { return this.req<Recording | null>(paths.recording(id, rid)).catch(() => null); }

  watchRecordings(id: string, cb: (list: RecordingInfo[]) => void) { return poll(() => this.req<RecordingInfo[]>(paths.recordings(id)), cb); }

  startRecording(id: string, req: { reason: string; minutes: number; question?: string }) {
    return this.req<RecordingInfo>(paths.recordings(id), { method: "POST", body: JSON.stringify(req) });
  }

  async stopRecording(id: string, rid: string) { await this.req(paths.recordingStop(id, rid), { method: "POST", body: "{}" }); }

  /** Desktop: uploads a recording as it starts, grows and finishes. */
  async putRecording(id: string, r: Recording) { await this.req(paths.recording(id, r.id), { method: "PUT", body: JSON.stringify(r) }); }

  private local(): never { throw new Error("Changes are made from the Rig app on the PC itself."); }
  preview(_id: string, _steps: Step[]): Promise<DiffRow[]> { return this.local(); }
  apply(): Promise<Change> { return this.local(); }
  undo(): Promise<Change> { return this.local(); }
  redo(): Promise<Change> { return this.local(); }

  /** Desktop: uploads this PC's latest view so the website shows it. */
  sync(id: string, payload: MachineSync) {
    return this.req<SyncReply>(paths.sync(id), { method: "PUT", body: JSON.stringify(payload) });
  }

  manuals(id: string) { return this.req<Manual[]>(paths.manuals(id)); }

  /** A manual the account already knows for the part, or the person's AI finds one and the server checks it's the maker's PDF. */
  async findManual(id: string, target: ManualTarget): Promise<Manual | null> {
    const ask = (body: FindManualRequest) => this.req<FindManualReply>(paths.manualFind(id), { method: "POST", body: JSON.stringify(body) });
    const known = await ask({ target });
    if (!known.lookup) return known.manual;
    const found = await lookUp(this.opts.ai, (ai) => ai.findManual(target));
    const reply = await ask({ target, found });
    // Rig's AI found an address the server couldn't use: that's worth saying, not "no manual".
    if (!reply.manual && reply.problem) throw new Error(`Rig found an address, but couldn't use it: ${reply.problem}`);
    return reply.manual;
  }

  /** A manual at an address the person pasted, kept once the server has checked it's the maker's own PDF. */
  async addManualLink(id: string, target: ManualTarget, url: string): Promise<Manual> {
    const body: FindManualRequest = { target, found: { url, title: "" }, given: true };
    const reply = await this.req<FindManualReply>(paths.manualFind(id), { method: "POST", body: JSON.stringify(body) });
    if (!reply.manual) throw new Error(reply.problem ?? "Rig couldn't use that address.");
    return reply.manual;
  }

  addManualFile(id: string, target: ManualTarget, file: { name: string; bytes: number }) {
    const body: AddManualRequest = { target, name: file.name, bytes: file.bytes };
    return this.req<Manual>(paths.manuals(id), { method: "POST", body: JSON.stringify(body) });
  }

  /** The maker's PDF, downloaded through Rig's server. */
  async manualFile(id: string, mid: string): Promise<ArrayBuffer> {
    const res = await this.send(paths.manualPdf(id, mid));
    if (!res.ok) throw new ApiError(res.status, await errorText(res));
    return res.arrayBuffer();
  }

  saveManualPages(id: string, mid: string, pages: ManualPage[], diagrams: ManualDiagram[]) {
    const body: SaveManualPagesRequest = { pages, diagrams };
    return this.req<Manual>(paths.manualPages(id, mid), { method: "PUT", body: JSON.stringify(body) });
  }

  searchManuals(id: string, query: string, opts: { manualId?: string; limit?: number } = {}) {
    return this.req<ManualHit[]>(paths.manualSearch(id, query, opts.manualId, opts.limit));
  }

  async manualPage(id: string, mid: string, n: number): Promise<ManualPage | null> {
    try { return await this.req<ManualPage>(paths.manualPage(id, mid, n)); } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }

  async removeManual(id: string, mid: string) { await this.req(paths.manual(id, mid), { method: "DELETE" }); }

  boardLayout(id: string, maker: string, model: string) { return this.req<BoardLayoutReply>(paths.boardLayout(id, maker, model)); }
  /**
   * Claims the board's layout read on the server. When this device gets it, the person's AI reads the drawing and the
   * server checks the reading's shape. A read the AI can't make here is left for the claim to run out, so another PC can.
   */
  async readBoardLayout(id: string, mid: string, page: ReadLayoutRequest): Promise<BoardLayoutReply> {
    const save = (body: SaveLayoutRequest) => this.req<BoardLayoutReply>(paths.manualLayout(id, mid), { method: "POST", body: JSON.stringify(body) });
    const ai = this.opts.ai;
    const manual = ai && (await this.manuals(id)).find((m) => m.id === mid);
    if (!ai || !manual) return { status: "none" };
    const claim = await save({ page: page.page });
    if (!claim.read) return claim;
    let reading;
    try { reading = await ai.readBoardLayout(page, { maker: manual.maker, model: manual.model }); } catch (e) {
      this.opts.log?.("warn", `ai: couldn't read the board's layout: ${e instanceof Error ? e.message : String(e)}`);
      return { status: "none" };
    }
    return save({ page: page.page, reading });
  }

  /** The person's AI reads a board manual's facts on this device, from the page text the account keeps. Throws with no AI. */
  manualFacts(id: string, mid: string): Promise<ManualFacts | null> {
    return lookUp(this.opts.ai, async (ai) => {
      const m = (await this.manuals(id)).find((x) => x.id === mid);
      return m?.indexed ? factsFromManual(ai, m, (n) => this.manualPage(id, mid, n)) : null;
    });
  }

  /** Asks Rig, with the person's own AI on this device. */
  chat(machineId: string, history: ChatMessage[], onEvent: (e: ChatEvent) => void, signal?: AbortSignal) {
    return askAi(this.opts.ai, chatRequest(machineId, history), onEvent, signal);
  }

  /** What the person's AI reads from the account while it answers. */
  readonly aiData: AiData = {
    machine: async (id) => {
      const view = await this.req<PC>(paths.machine(id)).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
      // The account keeps a PC's settings and parts, but the website can't read them yet: the answer uses its view.
      return view && { view, facts: null, inventory: null };
    },
    events: (id) => this.events(id),
    history: (id, range = "7d") => this.history(id, range),
    boardLayout: (id, maker, model) => this.boardLayout(id, maker, model),
    recordings: (id) => this.req<RecordingInfo[]>(paths.recordings(id)),
    recording: (id, rid) => this.recording(id, rid),
    record: async (id, req) => {
      try {
        return { info: await this.startRecording(id, { reason: req.reason, minutes: req.minutes, ...(req.question ? { question: req.question } : {}) }), created: true };
      } catch (e) {
        const busy = e instanceof ApiError && e.status === 409 && (await this.aiData.recordings(id)).find((r) => r.state === "pending" || r.state === "recording");
        if (busy) return { info: busy, created: false };
        throw e;
      }
    },
    manuals: (id) => this.manuals(id),
    changes: (id) => this.changes(id),
    searchManuals: (id, q, o) => this.searchManuals(id, q, o),
    manualPage: (id, mid, n) => this.manualPage(id, mid, n),
  };
}
