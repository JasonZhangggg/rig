// Lowers what the 3D PC asks of the graphics card when it can't keep up, and raises it again with care. It only looks at
// how long frames really take while the view moves, so it's the same on any card. What a level means is the view's to say.

/** 2 is everything, 1 a little less, 0 the least. */
export type Quality = 0 | 1 | 2;

/** Frames judged together: about a second's worth. */
const WINDOW = 60;
/** More than this share of them late, and the card isn't keeping up; fewer than that, and it has room. */
const LATE = 0.3, EASY = 0.03;
/** A frame this long is something else on the PC (a page opening, a stalled disk), not the card. */
const STALL_MS = 250;
/** Seconds of easy going before a better level is tried, doubled each time the try fails, up to the last. */
const TRY_AFTER = 12, TRY_MOST = 600;
/** A better level that's late again within this many seconds was a failed try. */
const TRY_FOR = 6;
/** A lower level has to make frames this much shorter to be worth its look. */
const WORTH = 0.9;

/**
 * Feed it the time of each frame while the view moves. onChange is told a new level once, as it's decided; the view
 * takes it on when that can't be seen as a hitch. A change shows in the frames after it, so the count starts again.
 */
export class QualityGovernor {
  level: Quality = 2;
  /** The shortest a frame takes here: the screen's own pace. */
  private pace = Infinity;
  private late = 0; private seen = 0; private total = 0;
  private easy = 0; private wait = TRY_AFTER; private trying = 0;
  /** How long frames took at the best level, when it was first left: what the lower ones have to beat. */
  private was = 0;
  /** Lower levels didn't help, so what's slow isn't what they spare: the best is kept for this long, in seconds. */
  private settled = 0;
  constructor(private readonly onChange: (level: Quality) => void = () => {}) {}

  frame(ms: number) {
    if (!(ms > 0) || ms > STALL_MS) return;
    // Slowly forgotten, for a window dragged to a slower screen.
    this.pace = Math.min(this.pace * 1.0005, ms);
    // Half as long again as the screen's own frame is a missed one. Under 13 ms nobody minds; over 24 anybody does.
    if (ms > Math.min(24, Math.max(13, this.pace * 1.5))) this.late++;
    this.seen++; this.total += ms;
    if (this.seen < WINDOW) return;
    const share = this.late / this.seen, mean = this.total / this.seen, secs = this.total / 1000;
    this.late = this.seen = this.total = 0;
    this.judge(share, mean, secs);
  }

  private judge(share: number, mean: number, secs: number) {
    this.settled = Math.max(0, this.settled - secs);
    if (share > LATE) {
      this.easy = 0;
      if (this.settled) return;
      if (this.level === 2) this.was = mean;
      // All the way down and no faster: the card isn't what's slow, so the picture goes back to its best.
      else if (this.level === 0) {
        if (mean > this.was * WORTH) { this.settled = this.wait = Math.min(this.wait * 2, TRY_MOST); this.to(2); }
        return;
      }
      if (this.trying > 0) this.wait = Math.min(this.wait * 2, TRY_MOST);
      this.trying = 0;
      this.to((this.level - 1) as Quality);
      return;
    }
    if (this.trying > 0) { this.trying -= secs; if (this.trying <= 0) this.wait = TRY_AFTER; }
    this.easy = share <= EASY ? this.easy + secs : 0;
    if (this.level < 2 && this.easy >= this.wait) { this.easy = 0; this.trying = TRY_FOR; this.to((this.level + 1) as Quality); }
  }
  private to(level: Quality) { this.level = level; this.onChange(level); }
}
