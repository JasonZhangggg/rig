import { createServer, type Server } from "node:net";
import type { GlobalSetupContext } from "vitest/node";

/** Held by the suite that's running. The system lets go of a port when its process ends, however it ends. */
const PORT = 47_613;

const hold = () => new Promise<Server | null>((done, fail) => {
  const s = createServer().unref();
  s.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? done(null) : fail(e)));
  s.listen(PORT, "127.0.0.1", () => done(s));
});

/**
 * The whole suite keeps every core busy for minutes. Agents often start several on one machine, and then each is slower
 * than waiting would be and its tests time out. So whole suites and shards run one at a time on a machine. Test files
 * named on the command line, watch mode and CI's own machines don't wait.
 */
export default async function turn({ config }: GlobalSetupContext) {
  const named = process.argv.slice(2).some((a) => /\.test\b|^test\//.test(a));
  if (process.env.CI || config.watch || named) return;
  let held = await hold();
  if (!held) console.log("Another run of the screens' tests is using this machine. This one starts when it ends. To run now, name the test files you need.");
  while (!held) {
    await new Promise((r) => setTimeout(r, 1000));
    held = await hold();
  }
  const mine = held;
  return () => { mine.close(); };
}
