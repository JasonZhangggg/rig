// The demo PC with its hottest moment this week a degree warmer than the demo holds it, right at the graphics card's
// 90°C limit, for the words and colors Rig keeps for a part at or past its limit.
import { DemoClient } from "@rig/core/demo";
import type { HistoryPoint, Range } from "@rig/core";

export class AtTheLimit extends DemoClient {
  override async history(id: string, range: Range): Promise<HistoryPoint[]> {
    const h = await super.history(id, range);
    const top = h.reduce<HistoryPoint | null>((a, p) => (p.gpu != null && (!a || p.gpu > a.gpu!) ? p : a), null);
    return h.map((p) => (p === top ? { ...p, gpu: p.gpu! + 1 } : p));
  }
}
