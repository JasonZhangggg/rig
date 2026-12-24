import { availableParallelism, loadavg } from "node:os";

/**
 * How many test files a suite runs at once: what the machine has to spare. Agents often run several suites on one
 * machine, and each used to start as if it had every core, so tests timed out waiting for their turn. CI's machines run
 * one suite each and keep vitest's own choice, as does Windows, which has no load average.
 */
export function testWorkers(): { minWorkers?: number; maxWorkers?: number } {
  const [load] = loadavg(), cores = availableParallelism();
  if (process.env.CI || !load) return {};
  return { minWorkers: 1, maxWorkers: Math.min(Math.max(1, cores - 1), Math.max(1, Math.round(cores - load))) };
}
