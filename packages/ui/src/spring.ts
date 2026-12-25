import { reducedMotion } from "./appearance";

/** A value that goes to where it's sent like a spring with no bounce, and can be sent elsewhere halfway. */
export function spring(from: number, paint: (x: number) => void, response = 0.32) {
  let x = from, v = 0, to = from, raf = 0, last = 0;
  const w = (2 * Math.PI) / response, near = 0.0005;
  const step = (t: number) => {
    const dt = Math.min(0.032, (t - last) / 1000 || 0.016) / 4;
    last = t;
    for (let i = 0; i < 4; i++) { v += (-w * w * (x - to) - 2 * w * v) * dt; x += v * dt; }
    const done = Math.abs(x - to) < near && Math.abs(v) < 0.01;
    if (done) { x = to; v = 0; }
    raf = done ? 0 : requestAnimationFrame(step);
    paint(x);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  return {
    get x() { return x; },
    to(y: number) { to = y; if (reducedMotion() || document.hidden) this.jump(y); else if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } },
    jump(y: number) { stop(); x = to = y; v = 0; paint(x); },
    stop,
  };
}
