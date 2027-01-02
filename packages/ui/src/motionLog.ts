// What the 3D PC's movement costs and how even it is, over the last few seconds. Off until it's asked for (?perf on the
// prototype page), so it costs nothing in the app.

interface Frame { at: number; drew: boolean; angle: number; update: number; render: number; labels: number; input: number }

/** The middle one and the worst, in ms. */
export interface Cost { median: number; worst: number }
export interface MotionStats {
  seconds: number;
  /** Frames the screen showed and frames the view drew, a second. */
  frames: number; drawn: number;
  /** Time between the screen's frames. */
  interval: Cost;
  /** How uneven the camera's turning is from frame to frame: the spread of its speed over the speed's average. 0 is even. */
  unevenness: number;
  /** The page's own work for a drawn frame. None of it is the graphics card's: render is the time to hand the frame over. */
  tick: Cost; update: Cost; render: Cost; labels: Cost;
  /** From a move of the mouse to the frame that answers it being handed over. */
  input: Cost;
}

const KEEP = 1200;

export class MotionLog {
  private frames: Frame[] = [];
  add(f: Frame) { this.frames.push(f); if (this.frames.length > KEEP) this.frames.shift(); }
  /** Everything since it was last read. */
  read(): MotionStats {
    const all = this.frames, drawn = all.filter((f) => f.drew);
    this.frames = [];
    const cost = (a: number[]): Cost => { const s = a.sort((x, y) => x - y); return { median: s[s.length >> 1] ?? 0, worst: s[s.length - 1] ?? 0 }; };
    const gaps = all.slice(1).map((f, i) => f.at - all[i].at);
    const seconds = gaps.reduce((a, b) => a + b, 0) / 1000;
    const speed = all.slice(1).map((f, i) => Math.abs(f.angle - all[i].angle) / (f.at - all[i].at)).filter((n) => Number.isFinite(n));
    const mean = speed.reduce((a, b) => a + b, 0) / (speed.length || 1);
    const spread = Math.sqrt(speed.reduce((a, b) => a + (b - mean) ** 2, 0) / (speed.length || 1));
    return {
      seconds, frames: gaps.length / (seconds || 1), drawn: drawn.length / (seconds || 1), interval: cost(gaps), unevenness: mean ? spread / mean : 0,
      tick: cost(drawn.map((f) => f.update + f.render + f.labels)), update: cost(drawn.map((f) => f.update)), render: cost(drawn.map((f) => f.render)), labels: cost(drawn.map((f) => f.labels)),
      input: cost(all.filter((f) => f.input > 0).map((f) => f.input)),
    };
  }
}
