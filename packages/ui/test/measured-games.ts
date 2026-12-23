import type { Game } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

/** Games with frame rates measured, as an account's PC can have them. The demo has none of its own: it never measured any. */
export const measuredGames: Game[] = [
  { id: "cp2077", name: "Cyberpunk 2077", res: "2560 × 1440", now: { avg: 78, low: 61 }, tuned: { avg: 96, low: 74 }, settings: [["DLSS", "Off", "Quality"], ["Ray tracing", "Ultra", "Medium"], ["Crowd density", "High", "Medium"]], measured: "Measured on this PC" },
];

export function withMeasured(client: DemoClient = new DemoClient()): DemoClient {
  client.games = async () => measuredGames;
  return client;
}
