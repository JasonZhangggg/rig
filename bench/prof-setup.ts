import { Session } from "node:inspector";
import { mkdirSync, writeFileSync } from "node:fs";
import { afterAll } from "vitest";
const s = new Session(); s.connect(); s.post("Profiler.enable"); s.post("Profiler.setSamplingInterval", { interval: 1000 }); s.post("Profiler.start");
afterAll(() => new Promise<void>((done) => s.post("Profiler.stop", (_e, r) => { mkdirSync("/tmp/prof", { recursive: true }); writeFileSync(`/tmp/prof/${process.pid}-${Date.now()}.json`, JSON.stringify(r!.profile)); done(); })));
