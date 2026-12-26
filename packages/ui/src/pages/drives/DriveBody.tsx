// A drive drawn as it is in the hand, filled from its foot by what's on it.
import { useEffect, useId, useRef } from "react";
import type { DriveShape } from "@rig/core";
import { reducedMotion } from "../../appearance";

const chip = (x: number, y: number, w: number, h: number) => <rect key={`${x},${y}`} className="db-chip" x={x} y={y} width={w} height={h} rx={2} />;
const pins = (d: string) => <path className="db-pins" d={d} />;
const line = (d: string) => <path className="db-line" d={d} />;

/** Each body to scale by its own standard, 240 units tall: 80 mm for M.2, 100 mm for 2.5 inch, 147 mm for 3.5 inch. */
const BODY: Record<DriveShape, { w: number; path: string; /** Where it fills between. */ top: number; foot: number; parts: React.ReactNode }> = {
  m2: { w: 66, top: 0, foot: 240, path: "M5 0H26A7 7 0 0 0 40 0H61A5 5 0 0 1 66 5V228H60V240H18V228H12V240H6V228H0V5A5 5 0 0 1 5 0Z", parts: <>{chip(10, 26, 46, 52)}{chip(10, 86, 46, 52)}{chip(16, 150, 34, 34)}{chip(20, 194, 26, 22)}{pins("M18 230h42M6 230h6")}</> },
  short: { w: 66, top: 60, foot: 240, path: "M5 60H26A7 7 0 0 0 40 60H61A5 5 0 0 1 66 65V228H60V240H18V228H12V240H6V228H0V65A5 5 0 0 1 5 60Z", parts: <>{chip(10, 86, 46, 44)}{chip(18, 146, 30, 30)}{pins("M18 230h42M6 230h6")}</> },
  s25: { w: 168, top: 0, foot: 240, path: "M8 0H160A8 8 0 0 1 168 8V232A8 8 0 0 1 160 240H8A8 8 0 0 1 0 232V8A8 8 0 0 1 8 0Z", parts: <><rect className="db-label" x={16} y={18} width={136} height={120} rx={4} />{pins("M44 234h60M112 234h18")}</> },
  s35: { w: 168, top: 0, foot: 240, path: "M6 0H162A6 6 0 0 1 168 6V234A6 6 0 0 1 162 240H6A6 6 0 0 1 0 234V6A6 6 0 0 1 6 0Z", parts: <><circle className="db-line" cx={84} cy={88} r={68} /><circle className="db-line" cx={84} cy={88} r={20} />{line("M144 200L98 112M12 200a18 18 0 0 1 18-18")}{[[12, 12], [156, 12], [12, 228], [156, 228]].map(([x, y]) => <circle key={`${x},${y}`} className="db-line" cx={x} cy={y} r={4} />)}</> },
  usb: { w: 140, top: 30, foot: 214, path: "M22 30H118A20 20 0 0 1 138 50V194A20 20 0 0 1 118 214H22A20 20 0 0 1 2 194V50A20 20 0 0 1 22 30Z", parts: <path className="db-line is-cable" d="M70 214v26" /> },
  stick: { w: 54, top: 60, foot: 240, path: "M8 60H46A8 8 0 0 1 54 68V190H44V228H10V190H0V68A8 8 0 0 1 8 60Z", parts: line("M18 202v14M36 202v14") },
};

export function DriveBody({ shape, fill, tight, empty }: { shape: DriveShape; /** 0 to 1. Missing for a drive that holds no files. */ fill?: number; tight?: boolean; /** A new drive, not set up: its outline alone. */ empty?: boolean }) {
  const id = useId(), b = BODY[shape], tall = b.foot - b.top, level = useRef<SVGRectElement>(null);
  const at = `translateY(${((1 - (fill ?? 0)) * tall).toFixed(1)}px)`;
  // It fills once, as the page opens.
  useEffect(() => {
    if (!fill || reducedMotion() || !level.current?.animate) return;
    const a = level.current.animate([{ transform: `translateY(${tall}px)` }, { transform: at }], { duration: 500, easing: "cubic-bezier(.23, 1, .32, 1)" });
    return () => a.cancel();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg className={`db${tight ? " is-tight" : ""}${empty ? " is-empty" : ""}`} viewBox={`-1 -1 ${b.w + 2} 242`} preserveAspectRatio="xMidYMax meet" style={{ aspectRatio: `${b.w + 2} / 242` }} aria-hidden="true">
      <defs><clipPath id={id}><path d={b.path} /></clipPath></defs>
      <path className="db-body" d={b.path} />
      {fill !== undefined && <g clipPath={`url(#${id})`}><rect ref={level} className="db-fill" x={0} y={b.top} width={b.w} height={tall} style={{ transform: at }} /></g>}
      {!empty && b.parts}
      <path className="db-edge" d={b.path} />
    </svg>
  );
}
