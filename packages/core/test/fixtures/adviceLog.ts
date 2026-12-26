// A week of the background log for the advice rules: rest, games and an odd hot hour. Every reading is invented, in the
// shape the recorder keeps: temperatures and loads beside `all`, which lines up with `sensors`.
import type { RecordingSample, SensorRef } from "../../src";

export const NOW = Date.parse("2026-12-24T18:00:00Z");
const BOARD = "Nuvoton NCT6797D";
type Range = [low: number, high: number];
export interface Play {
  card: string; cpu: string;
  /** °C at rest, in games, and the week's hottest. */
  gpu: { rest: Range; game: Range; peak: number }; cpuHeat: { rest: Range; game: Range; peak: number };
  watts: { card: Range; cpu: Range };
  /** The card's fan duty for its heat. Missing: a card that doesn't give its fans' duty. */
  cardDuty?: (temp: number) => number;
  /** The board's fans: the duty each is set to for the heat, and the speed that gives. */
  fans?: { name: string; duty: (s: { cpu: number; gpu: number }) => number; rpm: (duty: number) => number }[];
  rest?: number; busy?: number;
}
export function week(p: Play): { samples: RecordingSample[]; sensors: SensorRef[] } {
  const ref = (id: string, hw: SensorRef["hw"], hwName: string, type: SensorRef["type"], name: string): SensorRef => ({ id, hw, hwName, type, name }), fans = p.fans ?? [];
  const sensors = [
    ref("/gpu/0/power/0", "gpu", p.card, "power", "GPU Package"), ref("/cpu/0/power/0", "cpu", p.cpu, "power", "CPU Package"),
    ...(p.cardDuty ? [1, 2].flatMap((n) => [ref(`/gpu/0/fan/${n}`, "gpu", p.card, "fan", `GPU Fan ${n}`), ref(`/gpu/0/control/${n}`, "gpu", p.card, "control", `GPU Fan ${n}`)]) : []),
    ...fans.flatMap((f, i) => [ref(`/lpc/0/fan/${i}`, "board", BOARD, "fan", f.name), ref(`/lpc/0/control/${i}`, "board", BOARD, "control", f.name)]),
  ];
  // The processor's heat goes round on its own beat, so a fan that follows it can be told from one that follows the card.
  const mid = ([a, b]: Range, i: number, beat: number) => a + ((b - a) * (i % beat)) / (beat - 1);
  const rows = [
    ...Array.from({ length: p.rest ?? 900 }, (_, i) => ({ busy: false, gpu: mid(p.gpu.rest, i, 6), cpu: mid(p.cpuHeat.rest, i, 9), w: 15, cw: 12 })),
    ...Array.from({ length: p.busy ?? 400 }, (_, i) => ({ busy: true, gpu: mid(p.gpu.game, i, 8), cpu: mid(p.cpuHeat.game, i, 11), w: mid(p.watts.card, i, 7), cw: mid(p.watts.cpu, i, 5) })),
    ...((p.busy ?? 400) >= 10 ? Array.from({ length: 6 }, () => ({ busy: true, gpu: p.gpu.peak, cpu: p.cpuHeat.peak, w: p.watts.card[1], cw: p.watts.cpu[1] })) : []),
  ];
  const samples = rows.map((r, i): RecordingSample => ({
    t: NOW - (rows.length - i) * 30_000, cpu: Math.round(r.cpu), gpu: Math.round(r.gpu), cpuLoad: r.busy ? 45 : 5, gpuLoad: r.busy ? 97 : 4,
    all: [
      r.w, r.cw,
      ...(p.cardDuty ? [1, 2].flatMap(() => { const d = p.cardDuty!(Math.round(r.gpu)); return [d * 30, d]; }) : []),
      ...fans.flatMap((f) => { const d = f.duty({ cpu: Math.round(r.cpu), gpu: Math.round(r.gpu) }); return [f.rpm(d), d]; }),
    ],
  }));
  return { samples, sensors };
}
