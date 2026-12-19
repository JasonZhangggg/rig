// The Worker's hourly job (the cron in wrangler.toml): keeps Rig's copy of the Internet Archive's index of Gigabyte's
// manual folder recent, so a manual search reads that copy and doesn't wait on the Archive.

import { Store } from "./db";
import type { Env } from "./env";
import { warmSavedIndex, withAgent, type Fetch } from "./manuals";
import { connect, type Connection } from "./sql";

export async function hourly(env: Env, deps: { database?: (env: Env) => Connection; fetch?: Fetch; now?: () => number; pause?: (ms: number) => Promise<void> } = {}): Promise<number> {
  const conn = (deps.database ?? connect)(env);
  try {
    const fetchFn = withAgent(deps.fetch ?? ((input, init) => fetch(input, init)));
    return await warmSavedIndex(fetchFn, new Store(conn.db).savedIndexCopies(), { now: deps.now, pause: deps.pause });
  } finally {
    await conn.close();
  }
}
