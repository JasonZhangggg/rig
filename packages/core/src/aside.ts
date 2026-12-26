// The slow reads, kept out of the sensors' way (helper/RigHelper/Aside.cs). The app and its helper talk one call at a time, so
// a read of Windows' event log used to hold up the sensors for as long as it took. These are started with one short call and
// asked for with others, and the sensors are read in between.

/** The reads that run aside. Kept in step with Slow in Aside.cs. */
export const ASIDE: ReadonlySet<string> = new Set([
  "inventory", "facts", "events", "processes", "running", "storage", "partFacts", "fix.read", "devices", "drivers", "cleanup.sizes",
  "apps.look", "apps.services", "apps.startup", "apps.users",
]);

/** How long the first look for an answer waits, how long the later ones do at most, and when the app stops waiting. */
const FIRST_MS = 15, MOST_MS = 250, LIMIT_MS = 60_000;

type Call = (method: string, params: unknown) => Promise<unknown>;

/** Runs one read aside and gives its answer, or throws what it threw. */
export async function readAside<T>(call: Call, method: string, params: unknown, now: () => number = () => performance.now()): Promise<T> {
  const { job } = await call("aside.start", { method, params: params ?? null }) as { job: number };
  const began = now();
  for (let wait = FIRST_MS; ; wait = Math.min(MOST_MS, wait * 2)) {
    await new Promise((ok) => setTimeout(ok, wait));
    const s = await call("aside.state", { job }) as { done: boolean; result?: T };
    if (s.done) return s.result as T;
    if (now() - began > LIMIT_MS) throw new Error("Rig's helper didn't answer in time.");
  }
}
