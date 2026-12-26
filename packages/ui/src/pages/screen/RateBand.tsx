// The band the screen's refresh rate can follow a game's in. The handle is the game's rate: the one running, or any you try.
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { inBand, type RateBand as Band } from "@rig/core";
import { pageZoom } from "../../appearance";

const LEAST = 20;
export function bandWords(b: Band, fps: number | null): [title: string, says: string] {
  if (fps === null) return ["No game running", "Drag to try a frame rate"];
  const at = inBand(b, fps);
  if (at.at === "past") return ["Past the band", `Tears. Cap it at ${b.high - 3}`];
  if (at.at === "in") return ["In the band", `The screen follows at ${Math.round(at.hz)} Hz`];
  return ["Under the band", b.below ? `Each frame shown ${at.times} times, ${Math.round(at.hz)} Hz` : "Tears or waits"];
}

export function RateBand({ band, fps, live, onTry }: { band: Band; /** The frame rate it stands at. */ fps: number; /** It follows a running game, so it glides. */ live: boolean; onTry: (fps: number) => void }) {
  const ref = useRef<HTMLDivElement>(null), grab = useRef<number | null>(null), most = Math.ceil((band.high * 1.2) / 10) * 10;
  const at = (v: number) => `${(v / most) * 100}%`, clamp = (v: number) => Math.min(most, Math.max(LEAST, v));
  const x = (e: PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { px: (e.clientX - r.left) / pageZoom(), w: r.width / pageZoom() }; };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (!by) return;
    e.preventDefault();
    onTry(clamp(fps + by));
  };
  return (
    <div ref={ref} className="band">
      <div className="band-track"><span className="band-in" style={{ left: at(band.low), width: at(band.high - band.low) }} />{band.below && <span className="band-under" style={{ width: at(band.low) }} />}</div>
      {[0, band.low, band.high].map((v) => <em key={v} style={{ left: at(v) }}>{v}</em>)}
      <div className={`band-run${live ? " is-live" : ""}`} style={{ transform: `translateX(${at(fps)})` }}>
        <button type="button" className="band-dot" role="slider" aria-label="A game's frame rate" aria-valuemin={LEAST} aria-valuemax={most} aria-valuenow={Math.round(fps)} aria-valuetext={`${Math.round(fps)} frames a second. ${bandWords(band, fps).join(". ")}`} onKeyDown={key}
          onPointerDown={(e) => { const p = x(e); grab.current = p.px - (fps / most) * p.w; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (grab.current === null) return; const p = x(e); onTry(clamp(((p.px - grab.current) / p.w) * most)); }}
          onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}><b className="num">{Math.round(fps)}</b><i /></button>
      </div>
    </div>
  );
}
