// Runs one "Test my PC" test at a time on the PC itself, for the desktop app and the demo alike. The helper (or the
// demo's stand-in) does the work on its own thread and answers at once; this asks how it's going about once a second,
// keeps the readings that matter from each new sensor snapshot, stops a load test when a part gets too hot, and when
// the test ends turns what it found into a verdict (pcTest.ts) kept on the PC.
import type { PC } from "./model";
import type { PCEvent, RawEvent } from "./recordings";
import { cleanEvents } from "./recordings";
import type { Snapshot } from "./telemetry";
import {
  TESTS_KEPT, cleanResults, diskVerdict, driveOfLetter, helperStart, loadParts, loadSample, partVerdict, tooHot,
  type DiskSpeeds, type HelperTestStart, type HelperTestState, type LoadSample, type LoadTestResult, type RunningTest, type TestRequest, type TestResult, type TestView,
} from "./pcTest";
import { shortDriveName } from "./drivesNow";

/** What the runner needs from the PC it runs on. */
export interface TestSource {
  /** The helper's test calls: start one (it answers at once), how it's going, and stop. */
  start(req: HelperTestStart): Promise<HelperTestState>;
  state(): Promise<HelperTestState>;
  stop(): Promise<HelperTestState>;
  /** The newest sensor snapshot the app read, and the PC view built from it. */
  snapshot(): Snapshot | null;
  pc(): PC;
  /** The graphics card's name, on a PC with two graphics chips. */
  chip?(): string | undefined;
  /** Windows events since a time, to catch driver resets and hardware errors during a load test. */
  events?(sinceMs: number): Promise<RawEvent[]>;
  /** Starts a recording beside a load test, so it's in Logs too. Returns its id. */
  record?(minutes: number, reason: string): Promise<string | undefined>;
  stopRecording?(id: string): Promise<void>;
  now(): number;
  /** Test seconds per second of the clock: the demo runs its tests faster. */
  speed?: number;
  /** How often to ask how it's going. */
  pollMs?: number;
}

const KEY = "pc-tests";
const MAX_LOAD_SAMPLES = 900;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : undefined);

export class TestRunner {
  private results: TestResult[] = [];
  private running: RunningTest | undefined;
  private error: string | undefined;
  private listeners = new Set<(v: TestView) => void>();
  private loaded: Promise<void> | null = null;
  private stopAsked: "you" | "heat" | null = null;
  private recordingId: string | undefined;
  private maxDriveTemp: number | undefined;
  private lastSnap = 0;

  constructor(private src: TestSource, private store: { get<T>(key: string): Promise<T | null>; set(key: string, value: unknown): Promise<void> }) {}

  private load() {
    return this.loaded ??= this.store.get<unknown>(KEY).then((r) => { this.results = cleanResults(r); }, () => {});
  }

  view(): TestView {
    return { ...(this.running ? { running: this.running } : {}), results: this.results, ...(this.error ? { error: this.error } : {}) };
  }

  watch(cb: (v: TestView) => void): () => void {
    this.listeners.add(cb);
    void this.load().then(() => { if (this.listeners.has(cb)) cb(this.view()); });
    return () => { this.listeners.delete(cb); };
  }

  private emit() { const v = this.view(); this.listeners.forEach((cb) => cb(v)); }

  /** Seeds results, for the demo. */
  async seed(results: TestResult[]) {
    await this.load();
    this.results = cleanResults([...results, ...this.results]);
    await this.store.set(KEY, this.results);
    this.emit();
  }

  /** Starts a test. Throws, in plain words, when one is running or the helper refused it. */
  async start(req: TestRequest): Promise<void> {
    await this.load();
    if (this.running) throw new Error("A test is already running. Stop it first, or wait for it to finish.");
    this.error = undefined;
    this.stopAsked = null;
    this.recordingId = undefined;
    this.maxDriveTemp = undefined;
    this.lastSnap = 0;
    const startedAt = this.src.now();
    const freePct = req.kind === "disk" ? this.freePct(req.drive) : undefined;
    this.running = { req, startedAt, s: 0, ...(req.kind === "load" ? { total: req.minutes * 60 } : {}), progress: 0, samples: [] };
    this.emit();
    let st: HelperTestState;
    try {
      st = await this.src.start(helperStart(req));
    } catch (e) {
      return this.fail(e instanceof Error ? e.message : String(e));
    }
    if (!st.running && st.error) return this.fail(st.error);
    if (req.kind === "load" && this.src.record) {
      this.recordingId = await this.src.record(req.minutes, "Load test: watching temperatures, clocks and fans while Rig works the PC hard.").catch(() => undefined);
    }
    this.take(st);
    void this.loop(req, startedAt, freePct);
  }

  /** Asks the running test to stop. What it measured so far is kept. */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.stopAsked ??= "you";
    this.running = { ...this.running, stopping: true };
    this.emit();
    await this.src.stop().catch(() => {});
  }

  private fail(error: string) {
    this.running = undefined;
    this.error = error;
    this.emit();
  }

  private freePct(letter: string): number | undefined {
    const d = driveOfLetter(this.src.pc(), letter);
    return d?.freeGb != null && d.sizeGb ? (d.freeGb / d.sizeGb) * 100 : undefined;
  }

  /** What the helper said, onto the running test. */
  private take(st: HelperTestState) {
    if (!this.running) return;
    const d = st.disk;
    this.running = {
      ...this.running,
      ...(st.phase ? { phase: st.phase } : {}),
      ...(typeof st.progress === "number" ? { progress: Math.max(this.running.progress, Math.min(1, st.progress)) } : {}),
      ...(st.gpu ? { gpu: st.gpu } : {}),
      ...(d ? { disk: { ...(n(d.seqWrite) != null ? { seqWrite: n(d.seqWrite) } : {}), ...(n(d.seqRead) != null ? { seqRead: n(d.seqRead) } : {}), ...(n(d.rndRead) != null ? { rndRead: n(d.rndRead) } : {}), ...(n(d.rndWrite) != null ? { rndWrite: n(d.rndWrite) } : {}) } } : {}),
    };
  }

  /** The readings from the newest snapshot, once each. */
  private sample(s: number) {
    const snap = this.src.snapshot();
    if (!snap || snap.at === this.lastSnap || !this.running) return;
    this.lastSnap = snap.at;
    if (this.running.req.kind === "disk") {
      const d = driveOfLetter(this.src.pc(), this.running.req.drive);
      if (d?.temp != null) this.maxDriveTemp = Math.max(this.maxDriveTemp ?? 0, d.temp);
      return;
    }
    const x: LoadSample = { s: Math.round(s * 10) / 10, ...loadSample(snap, this.src.chip?.()) };
    const samples = [...this.running.samples, x].slice(-MAX_LOAD_SAMPLES);
    this.running = { ...this.running, samples };
  }

  private async loop(req: TestRequest, startedAt: number, freePct: number | undefined) {
    const speed = this.src.speed ?? 1;
    const poll = this.src.pollMs ?? 1000;
    let st: HelperTestState = { running: true };
    let misses = 0;
    while (this.running) {
      await sleep(poll);
      const s = ((this.src.now() - startedAt) / 1000) * speed;
      try {
        st = await this.src.state();
        misses = 0;
      } catch (e) {
        // The helper may be busy with a slow call; a test that can't be asked about for a while has stopped.
        if (++misses < 10) continue;
        st = { running: false, error: e instanceof Error ? e.message : String(e) };
      }
      this.running = { ...this.running, s: req.kind === "load" ? Math.min(s, req.minutes * 60) : s };
      this.take(st);
      this.sample(s);
      if (req.kind === "load" && !this.stopAsked) {
        const hot = tooHot(this.running.samples, this.limits());
        if (hot) { this.stopAsked = "heat"; void this.src.stop().catch(() => {}); }
      }
      this.emit();
      if (!st.running) break;
    }
    if (!this.running) return;
    const run = this.running;
    const result = run.req.kind === "disk" ? this.diskResult(run, st, freePct) : await this.loadResult(run, st);
    this.running = undefined;
    if (!result) { this.error = st.error ?? (this.stopAsked === "you" ? undefined : "The test stopped before it measured anything."); this.emit(); return; }
    this.results = cleanResults([result, ...this.results]).slice(0, TESTS_KEPT);
    this.emit();
    await this.store.set(KEY, this.results).catch(() => {});
  }

  private limits() {
    const p = this.src.pc().parts;
    return { cpu: p?.cpu?.limit, gpu: p?.gpu?.limit };
  }

  private diskResult(run: RunningTest, st: HelperTestState, freePct: number | undefined): TestResult | null {
    if (run.req.kind !== "disk") return null;
    const d = st.disk ?? {};
    const speeds = { seqRead: n(d.seqRead), seqWrite: n(d.seqWrite), rndRead: n(d.rndRead), rndWrite: n(d.rndWrite) };
    if (speeds.seqRead == null || speeds.seqWrite == null) return null;
    const drive = driveOfLetter(this.src.pc(), run.req.drive);
    if (!drive) return null;
    const full: DiskSpeeds = { seqRead: speeds.seqRead, seqWrite: speeds.seqWrite, rndRead: speeds.rndRead ?? 0, rndWrite: speeds.rndWrite ?? 0 };
    const { expect, verdict } = diskVerdict(drive, full, { maxTemp: this.maxDriveTemp, freePct });
    return {
      kind: "disk", id: uid(), at: run.startedAt, drive: run.req.drive, model: drive.model, short: shortDriveName(drive), media: drive.media,
      ...(drive.link ? { link: drive.link } : {}), speeds: full, expect, verdict,
      ...(this.maxDriveTemp != null ? { maxTemp: this.maxDriveTemp } : {}), ...(freePct != null ? { freePct: Math.round(freePct) } : {}),
    };
  }

  private async loadResult(run: RunningTest, st: HelperTestState): Promise<LoadTestResult | null> {
    if (run.req.kind !== "load") return null;
    const req = run.req;
    const ranFor = Math.round(run.s);
    if (this.recordingId && this.src.stopRecording) await this.src.stopRecording(this.recordingId).catch(() => {});
    if (ranFor < 5 && !run.samples.length) return null;
    const events: PCEvent[] = this.src.events
      ? cleanEvents(await this.src.events(run.startedAt).catch(() => [])).filter((e) => e.t >= run.startedAt && (e.kind === "driver" || e.kind === "hardware" || e.kind === "crash" || e.kind === "shutdown"))
      : [];
    const hot = this.stopAsked === "heat" ? tooHot(run.samples, this.limits()) : undefined;
    const parts = loadParts(this.src.pc(), req.target).map((p) => partVerdict(run.samples, {
      ...p, events, ...(hot === p.part ? { heatStop: true } : {}),
      ...(p.part === "gpu" && (st.gpuError ?? (!run.gpu && st.error)) ? { error: st.gpuError ?? "Rig couldn't put load on the graphics chip." } : {}),
    }));
    const stopped = this.stopAsked ?? (st.error ? "error" : run.s < req.minutes * 60 - 5 ? "error" : undefined);
    return {
      kind: "load", id: uid(), at: run.startedAt, target: req.target, minutes: req.minutes, ranFor,
      ...(stopped ? { stopped } : {}), ...(st.error && stopped === "error" ? { error: st.error } : {}), ...(run.gpu ? { gpu: run.gpu } : {}),
      samples: run.samples, parts, events: events.slice(0, 10), ...(this.recordingId ? { recordingId: this.recordingId } : {}),
    };
  }
}
