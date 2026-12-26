// How long a boosting Intel processor can go on over its long power limit. It may pass PL1, up to PL2, until a running
// average of its watts over about Tau reaches PL1 (Intel's datasheets, "Package Power Control"). The chip keeps that
// average to itself, so this works it out from the watts Rig read, and gives nothing when they don't bear it out.

export interface BurstLimits { pl1?: number; pl2?: number; /** "28 s", as the sheet has it. */ tau?: string }
export interface Burst {
  /** Seconds until the average reaches PL1: at the watts it uses now, or at PL2 while it isn't over PL1. */
  left: number;
  /** How much of the room under PL1 the average leaves, 0 to 1. */
  share: number;
  /** The watts `left` counts with. */
  at: number;
  /** It's over PL1 now. */
  draining: boolean;
}

/** From here a limit is a board's way of writing "none". */
const NO_LIMIT = 4000;
/** Over PL1 by this much, for this long, with the average there already: something else sets the limit. */
const OVER = 1.03, PATIENCE_MS = 10_000;

/** Whether the limits say there's such a budget at all. */
export function burstLimits({ pl1, pl2, tau }: BurstLimits): { pl1: number; pl2: number; tau: number } | null {
  const t = parseFloat(tau ?? "");
  return pl1 && pl2 && pl2 > pl1 && pl1 < NO_LIMIT && t > 0 ? { pl1, pl2, tau: t } : null;
}

/** `points`: the package's watts, oldest first. `held`: the processor says a power limit holds it back now. */
export function burstNow(limits: BurstLimits, points: readonly { t: number; v: number | null }[], held = false): Burst | null {
  const l = burstLimits(limits), read = points.filter((p): p is { t: number; v: number } => p.v !== null);
  // Before two Tau of readings the average still hangs on the first one.
  if (!l || read.length < 2 || read[read.length - 1].t - read[0].t < l.tau * 2000) return null;
  let average = read[0].v, over = 0;
  for (let i = 1; i < read.length; i++) {
    const ms = read[i].t - read[i - 1].t;
    average += (read[i].v - average) * (1 - Math.exp(-ms / 1000 / l.tau));
    over = average > l.pl1 * OVER ? over + ms : 0;
    if (over >= PATIENCE_MS) return null;
  }
  const watts = read[read.length - 1].v, draining = watts > l.pl1 * OVER, at = draining ? watts : l.pl2;
  const left = average >= l.pl1 - 0.5 ? 0 : l.tau * Math.log((at - average) / (at - l.pl1));
  // Held at the long limit with seconds to spare by this sum: the sum is wrong here.
  if (held && !draining && left > 5) return null;
  return { left: Math.round(left), share: Math.max(0, Math.min(1, (l.pl1 - average) / l.pl1)), at, draining };
}
