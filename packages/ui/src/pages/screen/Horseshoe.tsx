// Every color an eye can see (the CIE 1931 map), with what this screen can show of it lit and a color space held against it.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { colorSpaces, insideOf, pageColor, spectrum, type ColorSpace, type Point } from "@rig/core";
import { APPEARANCE_EVENT, pageZoom } from "../../appearance";
import { useWidth } from "../drives/useWidth";

/** The map runs to 0.8 across and 0.9 up. */
const WIDE = 0.8, TALL = 0.9, FIELD = 320, LEFT = 22, FOOT = 20;
let field: HTMLCanvasElement | null = null;
/** The colors themselves, drawn once for as long as Rig is open. */
function colors(): HTMLCanvasElement | null {
  if (field) return field;
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = c.height = FIELD;
  if (!g) return null;
  const im = g.createImageData(FIELD, FIELD);
  for (let j = 0; j < FIELD; j++) for (let i = 0; i < FIELD; i++) {
    const x = (i / FIELD) * WIDE, y = (1 - j / FIELD) * TALL, k = (j * FIELD + i) * 4;
    if (y < 0.001) continue;
    im.data.set([...pageColor([x, y]), 255], k);
  }
  g.putImageData(im, 0, 0);
  return (field = c);
}

export interface Pointed { at: Point; srgb: boolean; own: boolean }

export function Horseshoe({ own, against, onPoint }: { own: readonly Point[]; against: ColorSpace; onPoint: (p: Pointed | null) => void }) {
  const { ref, px } = useWidth<HTMLDivElement>(), canvas = useRef<HTMLCanvasElement>(null);
  const [dot, setDot] = useState<{ x: number; y: number; color: string } | null>(null), [theme, setTheme] = useState(0);
  const X = (x: number) => LEFT + (x / WIDE) * (px - LEFT - 4), Y = (y: number) => (px - FOOT) * (1 - y / TALL);
  useEffect(() => { const again = () => setTheme((n) => n + 1); window.addEventListener(APPEARANCE_EVENT, again); return () => window.removeEventListener(APPEARANCE_EVENT, again); }, []);
  useEffect(() => {
    const cv = canvas.current, g = px > 0 ? cv?.getContext("2d") : null;
    if (!cv || !g) return;
    const css = getComputedStyle(cv), ink = (v: string) => css.getPropertyValue(v).trim(), dpr = Math.min(2, window.devicePixelRatio || 1), all = colors();
    cv.width = cv.height = Math.round(px * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const path = (p: readonly Point[]) => { g.beginPath(); for (const [x, y] of p) g.lineTo(X(x), Y(y)); g.closePath(); };
    const paint = () => { if (all) g.drawImage(all, X(0), Y(TALL), X(WIDE) - X(0), Y(0) - Y(TALL)); };
    g.strokeStyle = ink("--hair"); g.fillStyle = ink("--text-3"); g.lineWidth = 1; g.font = `11px ${css.fontFamily}`;
    for (let i = 0; i <= 8; i += 2) {
      g.beginPath(); g.moveTo(X(i / 10), Y(0)); g.lineTo(X(i / 10), Y(0.88)); g.moveTo(X(0), Y(i / 10)); g.lineTo(X(WIDE), Y(i / 10)); g.stroke();
      g.textAlign = "center"; if (i && i < 8) g.fillText(`0.${i}`, X(i / 10), Y(0) + 14);
      g.textAlign = "right"; if (i) g.fillText(`0.${i}`, X(0) - 4, Y(i / 10) + 4);
    }
    g.save(); path(spectrum); g.clip(); g.globalAlpha = 0.28; paint(); path(own); g.clip(); g.globalAlpha = 1; paint(); g.restore();
    path(spectrum); g.strokeStyle = ink("--data-quiet"); g.stroke();
    path(colorSpaces[against]); g.strokeStyle = ink("--obj-0"); g.lineWidth = 1.5; g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]);
    path(own); g.strokeStyle = ink("--obj-ink"); g.lineWidth = 4; g.stroke(); g.strokeStyle = ink("--obj-0"); g.lineWidth = 2; g.stroke();
  }, [px, own, against, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const point = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect(), z = pageZoom(), cx = (e.clientX - r.left) / z, cy = (e.clientY - r.top) / z;
    const at: Point = [((cx - LEFT) / (px - LEFT - 4)) * WIDE, (1 - cy / (px - FOOT)) * TALL], on = insideOf(spectrum, at);
    setDot(on ? { x: cx, y: cy, color: `rgb(${pageColor(at).join(" ")})` } : null);
    onPoint(on ? { at, srgb: insideOf(colorSpaces.srgb, at), own: insideOf(own, at) } : null);
  };
  const off = () => { setDot(null); onPoint(null); };
  return (
    <div ref={ref} className="shoe" onPointerMove={point} onPointerDown={point} onPointerLeave={off}>
      <canvas ref={canvas} aria-hidden="true" />
      {dot && <i style={{ transform: `translate(${dot.x}px, ${dot.y}px)`, background: dot.color }} />}
    </div>
  );
}
