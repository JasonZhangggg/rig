// Runs the light bake (bake.ts) away from the page's own thread: a rough answer first, then a clean one.
import { bake, type BakeJob } from "./bake";

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: BakeJob; passes: number[] }>) => void) | null; postMessage(m: unknown, t: Transferable[]): void };
scope.onmessage = ({ data: { id, job, passes } }) => {
  for (const rays of passes) {
    const b = bake({ ...job, rays });
    scope.postMessage({ id, rays, ...b }, [b.light.buffer, b.lean.buffer, b.floor.buffer]);
  }
};
