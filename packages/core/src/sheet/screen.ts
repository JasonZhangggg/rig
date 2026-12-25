// A screen's sheet beside what Windows says of the screen now. The helper reads the sheet once in a while; the resolution
// and refresh rate come with every inventory, so after a change on Rig's card the two would tell different stories.

import type { DisplayLink } from "../model";
import { isTable, type UnitFacts } from "./model";

const size = (w: number, h: number) => `${w} × ${h}`;

/** The screen's facts with the resolution and rate it runs at now. What followed from the old ones follows the new, or is dropped. */
export function screenNow(unit: UnitFacts, now: Pick<DisplayLink, "width" | "height" | "refreshHz" | "maxRefreshHz"> | undefined): UnitFacts {
  const at = now && size(now.width, now.height);
  if (!now || (unit.facts["display.resolution"] === at && unit.facts["display.refresh"] === now.refreshHz)) return unit;
  const own = unit.facts["display.timings"];
  // Windows rounds 164.96 to 165, and 59.95 to 59 or 60.
  const mode = isTable(own) ? own.rows.map(([res, rate, clock]) => ({ res, hz: parseFloat(String(rate)), mhz: parseFloat(String(clock)) })).filter((m) => m.res === at && Math.abs(m.hz - now.refreshHz) < 1.01).sort((a, b) => Math.abs(a.hz - now.refreshHz) - Math.abs(b.hz - now.refreshHz))[0] : undefined;
  const again = { why: "unsupported", say: "It changed. Rig reads it again soon" } as const;
  return {
    ...unit,
    facts: {
      ...unit.facts,
      "display.resolution": at!, "display.refresh": now.refreshHz, ...(now.maxRefreshHz ? { "display.refreshMax": now.maxRefreshHz } : {}),
      "display.exact": mode?.hz ?? again, "display.pixelClock": mode?.mhz || again, "display.hfreq": again, "display.total": again,
    },
  };
}
