// The time inside one drawn read (OneRead.tsx). It's made of the browser's own animations, held at a moment or running, so
// playing it costs the page's thread nothing and a hand on it can take over at any point.
import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { whileSeen } from "../../motion";

/** How many ms on screen a nanosecond of the read takes: a hundred million times slower. */
const SLOW = 100;

export class ReadClock {
  /** Nanoseconds from the read's start to the end of its longest row. */
  length = 0;
  playing = false;
  private at = Infinity;
  private readonly all = new Set<Animation>();
  private readonly told = new Set<() => void>();

  /** The moment it's at, ns. */
  get now() {
    const t = this.playing ? [...this.all][0]?.currentTime : null;
    return typeof t === "number" ? Math.min(this.length, t / SLOW) : Math.min(this.length, this.at);
  }
  get ended() { return this.now >= this.length; }

  subscribe = (fn: () => void) => { this.told.add(fn); return () => { this.told.delete(fn); }; };
  private tell() { this.told.forEach((fn) => fn()); }

  /** Another speed or kind of read has another length. A read that stood finished stays finished. */
  fit(length: number) {
    if (length === this.length) return;
    const now = this.ended ? Infinity : this.now;
    this.length = length;
    this.all.forEach((a) => a.effect?.updateTiming({ duration: length * SLOW }));
    this.seek(now);
  }

  /** Moves `el` with the read. A frame's offset is a share of its whole length. Returns the stop. */
  add(el: Element, frames: Keyframe[]): () => void {
    if (typeof el.animate !== "function") return () => {};
    const a = el.animate(frames, { duration: Math.max(1, this.length * SLOW), fill: "both", easing: "linear" });
    a.pause();
    a.currentTime = this.now * SLOW;
    a.onfinish = () => { if (this.playing) this.seek(Infinity); };
    if (this.playing) a.play();
    this.all.add(a);
    return () => { a.cancel(); this.all.delete(a); };
  }

  /** Holds it at a moment. */
  seek(ns: number) {
    this.playing = false;
    this.at = ns >= this.length ? Infinity : Math.max(0, ns);
    this.all.forEach((a) => { a.pause(); a.currentTime = this.now * SLOW; });
    this.tell();
  }
  pause() { if (this.playing) this.seek(this.now); }
  play(from = this.ended ? 0 : this.now) {
    this.seek(from);
    if (!this.all.size) { this.seek(Infinity); return; }
    this.playing = true;
    this.all.forEach((a) => a.play());
    this.tell();
  }
}

/** It plays by itself the first time one is on screen since Rig opened. After that only when asked. */
let shown = false;

/** The clock of the read in `host`. It stops when that's off screen, in a hidden window or gone, and never starts with reduced motion. */
export function useReadClock(host: RefObject<Element>): ReadClock {
  const [clock] = useState(() => new ReadClock());
  useEffect(() => {
    if (!host.current) return;
    return whileSeen(host.current, (on) => { if (!on) clock.pause(); else if (!shown) { shown = true; clock.play(0); } });
  }, [clock, host]);
  return clock;
}

/** What a button and a slider say of it: drawn again when it starts, stops or is moved by hand, not while it runs. */
export function useReadAt(clock: ReadClock): { playing: boolean; now: number; ended: boolean } {
  const get = useCallback(() => (clock.playing ? "on" : `${clock.now} ${clock.length}`), [clock]);
  useSyncExternalStore(clock.subscribe, get);
  return { playing: clock.playing, now: clock.now, ended: clock.ended };
}
