// What tools/ci.mjs makes of GitHub's answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { logEnd, newest, verdict } from "./ci.mjs";

const job = (name, conclusion = null) => ({ name, conclusion, status: conclusion ? "completed" : "in_progress" });
const run = (jobs, conclusion = null, more = {}) => ({ name: "CI", event: "pull_request", created_at: "2026-12-26T09:00:00Z", status: conclusion ? "completed" : "in_progress", conclusion, jobs, ...more });

test("a failed job counts at once, while the others still run", () => {
  const v = verdict([run([job("types", "success"), job("screens 1/3", "failure"), job("windows")])]);
  assert.equal(v.state, "failed");
  assert.equal(v.job.name, "screens 1/3");
});

test("the job that failed is named, not the gate that repeats it", () => {
  assert.equal(verdict([run([job("check", "failure"), job("types", "failure")], "failure")]).job.name, "types");
});

test("it passes only when every run is done", () => {
  const done = run([job("types", "success"), job("qa", "skipped")], "success");
  assert.equal(verdict([done]).state, "passed");
  assert.deepEqual(verdict([done, run([job("windows")])]), { state: "running", left: ["windows"] });
  assert.equal(verdict([]).state, "running");
});

test("a cancelled run was replaced, unless the same kind was started again on the commit", () => {
  const old = run([job("types", "cancelled")], "cancelled"), again = run([job("types", "success")], "success", { created_at: "2026-12-26T09:05:00Z" });
  assert.equal(verdict(newest([old])).state, "replaced");
  assert.equal(verdict(newest([again, old])).state, "passed");
});

test("the end of the log stops at the last error, without times and colors", () => {
  const log = ["2026-12-26T09:00:00.1Z one", "2026-12-26T09:00:01.1Z \x1b[31m× opens Storage\x1b[0m", "2026-12-26T09:00:02.1Z ##[error]Process completed with exit code 1.", "2026-12-26T09:00:03.1Z Post job cleanup."].join("\n");
  assert.equal(logEnd(log, 2), "× opens Storage\n##[error]Process completed with exit code 1.");
});

test("every failed test is named, however long the log is", () => {
  const log = [" FAIL  test/a.test.tsx > opens", " FAIL  test/b.test.tsx > closes", " FAIL  test/a.test.tsx > opens", ...Array(100).fill("noise"), "##[error]Process completed with exit code 1."].join("\n");
  assert.equal(logEnd(log, 2), "FAIL  test/a.test.tsx > opens\nFAIL  test/b.test.tsx > closes\n\nnoise\n##[error]Process completed with exit code 1.");
});

test("a replaced run isn't called failed because its gate failed", () => {
  assert.equal(verdict([run([job("types", "cancelled"), job("check", "failure")], "cancelled")]).state, "replaced");
  assert.equal(verdict([run([job("types", "failure"), job("screens", "cancelled"), job("check", "failure")], "cancelled")]).job.name, "types");
});

test("two runs started by hand on one commit both count", () => {
  const hand = { event: "workflow_dispatch" };
  const all = run([job("reads")], null, hand), one = run([job("one check", "success")], "success", { ...hand, created_at: "2026-12-26T09:05:00Z" });
  assert.equal(verdict(newest([one, all])).state, "running");
});
