// A PC for the visuals' tests: the demo tower's parts, with only the readings, events and logs a test gives it.
import { buildPC, type HistoryPoint, type Recording, type RecordingSample, type VisualData } from "../../src";
import { SimulatedLink, fixtures } from "../../src/demo";

export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const NOW = Date.parse("2026-11-17T21:00:00Z");
export const at = (iso: string) => Date.parse(`${iso}:00Z`);

export async function pcData(over: Partial<VisualData> & { points?: HistoryPoint[]; logs?: Recording[] } = {}): Promise<VisualData> {
  const { points = [], logs = [], ...rest } = over;
  const { inv, facts } = fixtures.atlas, link = new SimulatedLink(inv, facts, { now: () => NOW });
  const { findings: _f, ...view } = buildPC(inv, await link.snapshot(), facts);
  const back = { "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY };
  return {
    view, facts, inventory: inv, now: NOW, timeZone: "UTC",
    history: async (range) => points.filter((p) => p.t >= NOW - back[range]),
    events: [], changes: [], recordings: logs, recording: async (id) => logs.find((l) => l.id === id) ?? null,
    manuals: [], manualPage: async () => null, board: async () => null, ...rest,
  };
}

/** Ten-minute windows from one time to another, all alike but for what `p` gives each. */
export function windows(from: string, to: string, p: Partial<HistoryPoint> | ((i: number) => Partial<HistoryPoint>) = {}): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  for (let t = at(from), i = 0; t < at(to); t += 10 * MIN, i++) out.push({ t, cpu: 44, gpu: 36, busy: false, ...(typeof p === "function" ? p(i) : p) });
  return out;
}

/** The background recorder's log of one day, one reading every `every` ms. */
export function dayLog(from: string, to: string, every: number, sample: (t: number, i: number) => Partial<RecordingSample>): Recording {
  const samples: RecordingSample[] = [];
  for (let t = at(from), i = 0; t <= at(to); t += every, i++) samples.push({ t, cpu: 44, gpu: 36, hot: 50, cpuLoad: 10, gpuLoad: 5, fan: 900, fans: [], mem: 40, power: null, top: [], ...sample(t, i) } as RecordingSample);
  const day = from.slice(0, 10).replace(/-/g, "");
  return {
    id: `bg-d-${day}`, pcId: "p", state: "done", reason: "Background log", minutes: 1440, createdAt: new Date(at(from)).toISOString(), startedAt: at(from), finishedAt: at(to), intervalMs: every,
    sampleCount: samples.length, eventCount: 0, samples, events: [],
  } as unknown as Recording;
}
