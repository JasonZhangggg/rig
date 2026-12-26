#!/usr/bin/env node
// Waits for a commit's GitHub runs and stops at the first job that fails, with the end of its log:
//   node tools/ci.mjs              the commit you're on
//   node tools/ci.mjs <run id>     one run, like a Windows run started by hand
// Exits 0 when everything passed, 1 when a job failed, 2 when a newer push or run replaced this one.
import { execFile, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const FAILED = new Set(["failure", "timed_out", "startup_failure", "action_required"]);

/**
 * What a commit's runs come to so far. `runs`: each run with its jobs, as GitHub's API gives them.
 * A failed job counts at once, while the rest still run. `check` only repeats what another job said.
 */
export function verdict(runs) {
  const jobs = runs.flatMap((r) => r.jobs.map((j) => ({ ...j, run: r.name })));
  const failed = jobs.filter((j) => FAILED.has(j.conclusion));
  // A newer push cancels the jobs, and `check` then fails only because they didn't pass.
  const cut = runs.some((r) => r.conclusion === "cancelled") || jobs.some((j) => j.conclusion === "cancelled");
  if (cut && failed.every((j) => j.name === "check")) return { state: "replaced" };
  if (failed.length) return { state: "failed", job: failed.find((j) => j.name !== "check") ?? failed[0] };
  if (runs.some((r) => r.status === "completed" && FAILED.has(r.conclusion))) return { state: "failed", job: null };
  if (runs.length && runs.every((r) => r.status === "completed")) return { state: "passed" };
  return { state: "running", left: jobs.filter((j) => j.status !== "completed").map((j) => j.name) };
}

/**
 * A run started again replaces the one it cancelled, so only the newest of each kind counts. Runs started by hand can
 * check different things on one commit, so those all count unless they were cancelled.
 */
export function newest(runs) {
  const over = (r) => r.event !== "workflow_dispatch" || r.conclusion === "cancelled";
  return runs.filter((r) => !over(r) || !runs.some((o) => o.name === r.name && o.event === r.event && o.created_at > r.created_at));
}

/**
 * The lines of a job's log that say what went wrong, without GitHub's times and colors: each failed test or type error
 * by name, then the lines up to the last error.
 */
export function logEnd(log, lines = 40) {
  const clean = log.split("\n").map((l) => l.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z /, "").replace(/\x1b\[[\d;]*m/g, ""));
  const last = clean.findLastIndex((l) => l.startsWith("##[error]"));
  const end = last < 0 ? clean.length : last + 1;
  const names = [...new Set(clean.filter((l) => /^\s*FAIL |: error TS\d|^not ok |^test .* FAILED$/.test(l)).map((l) => l.trim()))].slice(0, 20);
  return [...names, ...(names.length ? [""] : []), ...clean.slice(Math.max(0, end - lines), end)].join("\n").trim();
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main(arg) {
  const repo = git("remote", "get-url", "origin").match(/([^/:]+\/[^/]+?)(\.git)?$/)[1];
  const text = async (path) => (await run("gh", ["api", `repos/${repo}/${path}`], { maxBuffer: 1 << 28 })).stdout;
  const api = async (path) => JSON.parse(await text(path));
  const sha = arg ? null : git("rev-parse", "HEAD"), branch = arg ? null : git("rev-parse", "--abbrev-ref", "HEAD");
  const find = async () => (arg ? [await api(`actions/runs/${arg}`)] : newest((await api(`actions/runs?head_sha=${sha}&per_page=50`)).workflow_runs));
  const started = Date.now();
  let said = "", misses = 0;
  for (;;) {
    let runs;
    try {
      runs = await find();
      for (const r of runs) r.jobs = (await api(`actions/runs/${r.id}/jobs?per_page=100`)).jobs;
      misses = 0;
    } catch (e) {
      // GitHub's API fails now and then. Give up only when it keeps failing.
      if (++misses >= 5) throw e;
      await sleep(10_000);
      continue;
    }
    if (!runs.length && Date.now() - started > 120_000) { console.log(`GitHub has no runs for ${sha.slice(0, 7)}. Is it pushed, with a pull request open?`); return 1; }
    const v = verdict(runs);
    if (v.state === "passed") { console.log(`Passed: ${runs.map((r) => r.name).join(", ")}.`); return 0; }
    if (v.state === "failed") {
      if (!v.job) { console.log("A run failed before any of its jobs did. Look at it on GitHub."); return 1; }
      const step = v.job.steps?.find((s) => FAILED.has(s.conclusion))?.name;
      console.log(`Failed: ${v.job.run}, ${v.job.name}${step ? `, at "${step}"` : ""}\n${v.job.html_url}\n`);
      console.log(logEnd(await text(`actions/jobs/${v.job.id}/logs`).catch(() => "(GitHub has no log for it yet.)")));
      return 1;
    }
    if (v.state === "replaced" || (branch && branch !== "HEAD" && await moved(api, branch, sha))) { console.log("Replaced by a newer push or run, so this one's result doesn't matter."); return 2; }
    const now = v.left?.length ? `Waiting for ${v.left.length}: ${v.left.join(", ")}` : "Waiting for GitHub to start the runs";
    if (now !== said) console.log(said = now);
    await sleep(10_000);
  }
}

/** Whether the branch on GitHub has gone on past this commit. */
async function moved(api, branch, sha) {
  try {
    const { status } = await api(`compare/${sha}...${encodeURIComponent(branch)}`);
    return status === "ahead" || status === "diverged";
  } catch { return false; }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main(process.argv[2]);
