// "Are my temps OK right now?": each part's temperature against its own limit, the one closest to its limit first.

import { appLink } from "../appLink";
import { HOT_MARGIN } from "../limits";
import { HISTORY_WINDOW_MS, type HistoryKey } from "../model";
import { partByPart } from "../partByPart";
import { none, type Built, type VisualData, type VisualKind } from "./data";
import { readingName } from "./readings";
import type { BarsVisual } from "./types";
import { figure, moment, visualText } from "./words";

const READS: Record<string, HistoryKey> = { gpu: "gpu", cpu: "cpu", ssd: "drive", motherboard: "board", board: "board" };

async function build(_input: unknown, d: VisualData): Promise<Built> {
  const laptop = d.view.kind === "laptop", name = (id: string) => readingName(READS[id], laptop);
  const read = Date.parse(d.view.pausedSince ?? d.view.seenAt ?? ""), at = Number.isFinite(read) ? Math.min(read, d.now) : d.now;
  // Readings from longer ago than one window of history say how the parts were, not how they are.
  if (d.now - at > HISTORY_WINDOW_MS) return none(`Rig's last reading of this ${laptop ? "laptop" : "PC"} is from ${moment(at, d)}, so it can't say how its temperatures are right now.`);
  const parts = partByPart(d.view, await d.history("7d"), d.now).rows.filter((r) => READS[r.id]);
  const hot = parts.flatMap((r) => (r.unit === "temp" && r.now != null ? [{ ...r, now: r.now }] : []));
  const rows = hot.flatMap((r) => (r.limit == null ? [] : [{ ...r, limit: r.limit }])).sort((a, b) => a.limit - a.now - (b.limit - b.now));
  if (!rows.length) return none("Rig has no temperature readings from this PC right now.");
  const missing = parts.filter((r) => (r.id === "cpu" || r.id === "gpu") && r.now == null).map((r) => name(r.id).toLowerCase());
  const asleep = laptop && missing.includes(name("gpu").toLowerCase());
  const visual: BarsVisual = {
    kind: "bars", title: "Temperatures against each part's limit", sub: moment(at, d), unit: "temp",
    rows: rows.map((r, i) => ({
      name: name(r.id), v: r.now, of: r.limit,
      // A drive's limit is the usual one for its kind, not read from the drive.
      ...(r.limitGuess || r.id === "ssd" ? { guess: true as const } : {}),
      ...(r.state === "design" ? { says: "as it's built to run" } : r.now >= r.limit && (r.state === "slowing" || r.state === "hot") ? { look: true as const } : {}),
      ...(i ? {} : { lead: true as const }),
    })),
    ...(missing.length ? { note: `Rig has no reading for the ${missing.join(" or the ")} right now.${asleep ? " The graphics chip sleeps when nothing needs it." : ""}` } : {}),
    open: appLink({ kind: "page", page: "overview" }),
  };
  const [first] = rows, room = first.limit - first.now, bare = hot.filter((r) => r.limit == null);
  const warm = rows.filter((r) => r.state === "hot" || r.state === "slowing").map((r) => name(r.id));
  return { visual, says: `${visualText(visual, d)}\nClosest to its limit: ${name(first.id)}, ${room > 0 ? `${room}° under` : room === 0 ? "at it" : `${-room}° over`}. ${warm.length ? `Running hot, within ${HOT_MARGIN}° of its limit or past it: ${warm.join(", ")}.` : "None is running hot."}${bare.length ? ` Rig has no limit for: ${bare.map((r) => `${name(r.id)} ${figure(r.now, "temp")}`).join(", ")}.` : ""}` };
}

export const partsNow: VisualKind = {
  what: "parts_now",
  answers: "Are my temps OK right now? How hot is everything? (This moment only. For earlier today or last night, use readings.)",
  fields: [],
  takes: "nothing else.",
  build,
};
