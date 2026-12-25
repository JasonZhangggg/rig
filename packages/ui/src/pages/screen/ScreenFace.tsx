// The screen itself, showing tests on its own face: how smooth each rate is, how a game's frame rate meets it, what colors
// it has, and patterns that show bands, crushed blacks and dead pixels.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { motionRates, rateBand, screenHere, screenPrimaries, type ColorSpace, type UnitFacts } from "@rig/core";
import { useFact, useFigure } from "../../components/sheet";
import { useKept } from "../../nav";
import { useHere } from "../logs/Recorder";
import { useUnits } from "../sheets";
import { Horseshoe, type Pointed } from "./Horseshoe";
import { MotionFace } from "./MotionFace";
import { RateFace } from "./RateFace";

type Face = "motion" | "rate" | "color" | "shades" | "levels" | "dead";
const FACES: [Face, string, hint: string][] = [
  ["motion", "Motion", "Smaller steps are easier to follow"], ["rate", "Frame rate", "Drag your game's frame rate"], ["color", "Color", "Bright is what your screen can show"],
  ["shades", "Shades", "Bands on top mean lost shades"], ["levels", "Black and white", "Every number should be just visible"], ["dead", "Dead pixels", "Press for the next color"],
];
/** Tests of the screen the window is on. The other two are drawings, true anywhere. */
const ON_IT: readonly Face[] = ["motion", "shades", "levels", "dead"];

const change = (f: () => void) => { window.addEventListener("resize", f); window.addEventListener("focus", f); return () => { window.removeEventListener("resize", f); window.removeEventListener("focus", f); }; };
/** The screen this window is on, by the browser's word for it. Changes when the window is moved to another. */
const place = () => { const s = window.screen as Screen & { availLeft?: number; availTop?: number }; return [s.width, s.height, s.availLeft ?? "", s.availTop ?? "", window.devicePixelRatio].join(); };
function useScreenHere(): UnitFacts | undefined {
  const { units } = useUnits("screen"), at = useSyncExternalStore(change, place);
  return useMemo(() => { const [w, h, left, top, scale] = at.split(",").map((x) => (x === "" ? undefined : Number(x))); return screenHere(units, { w: w!, h: h!, left, top, scale: scale || 1 }); }, [units, at]);
}

export function ScreenFace({ unit, laptop }: { unit: UnitFacts; laptop: boolean }) {
  const here = useHere(), on = useScreenHere(), away = !!on && on.id !== unit.id;
  const now = Math.round(useFact("display.refresh").num ?? 0), own = useMemo(() => screenPrimaries(unit), [unit]), band = useMemo(() => rateBand(unit), [unit]), rates = useMemo(() => motionRates(unit), [unit]);
  // On the website every test would be about the screen it's read on, so only the drawings of this one are there.
  const faces = FACES.filter(([f]) => (f === "color" ? own : f === "motion" ? here && rates.length : f === "rate" ? now : here));
  const [picked, setPicked] = useKept<Face | null>("screen.face", null), face = faces.find(([f]) => f === picked) ?? faces[0], box = useRef<HTMLDivElement>(null);
  if (!face) return null;
  const [id, , hint] = face, big = id === "dead" || id === "levels";
  const body = (): ReactNode => {
    if (away && ON_IT.includes(id)) return <div className="face-none"><b>Move Rig to the {unit.name}</b><span>This window is on the {on.name}.</span></div>;
    switch (id) {
      case "motion": return <MotionFace rates={rates} now={now} />;
      case "rate": return <RateFace band={band} hz={now} />;
      case "color": return <ColorFace own={own!} />;
      case "shades": return <Shades />;
      case "levels": return <Levels />;
      case "dead": return <DeadPixels />;
    }
  };
  return (
    <section className="mon" aria-label="Try the screen">
      <div className="mon-bar"><div className="seg" role="group" aria-label="What to show on it">{faces.map(([f, name]) => <button key={f} type="button" aria-pressed={f === id} onClick={() => setPicked(f)}>{name}</button>)}</div>{(id !== "rate" || band) && <p>{hint}</p>}</div>
      <div className={`mon-set${laptop ? " is-laptop" : ""}`}>
        <div ref={box} className="mon-face"><div key={id} className={`mon-in is-${id}`}>{body()}</div>{big && !away && <FullScreen box={box} />}</div>
        <div className="mon-foot" />
      </div>
    </section>
  );
}

function FullScreen({ box }: { box: React.RefObject<HTMLElement> }) {
  const [full, setFull] = useState(false);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);
  if (!document.fullscreenEnabled) return null;
  return <button type="button" className="face-btn" onClick={() => void (full ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch(() => {})}>{full ? "Close" : "Full screen"}</button>;
}

const SPACES: [ColorSpace, string, string][] = [["srgb", "sRGB", "Websites and most games"], ["p3", "DCI-P3", "Films and phones"], ["adobe", "Adobe RGB", "Print and photos"], ["bt2020", "BT.2020", "What HDR is sent in"]];
function ColorFace({ own }: { own: NonNullable<ReturnType<typeof screenPrimaries>> }) {
  const [at, setAt] = useState<ColorSpace>("srgb"), [p, setP] = useState<Pointed | null>(null), [, name, uses] = SPACES.find(([s]) => s === at)!;
  const covers = useFact(`display.${at}`).text, point = useCallback((x: Pointed | null) => setP(x), []);
  return (
    <div className="face-color">
      <Horseshoe own={own} against={at} onPoint={point} />
      <div>
        <b className="num">{covers ?? "?"} <small>of {name}</small></b>
        <div className="seg" role="group" aria-label="Hold it against">{SPACES.map(([s, n]) => <button key={s} type="button" aria-pressed={at === s} onClick={() => setAt(s)}>{n}</button>)}</div>
        <p aria-live="polite">{p ? `${p.srgb ? "In sRGB, on every screen" : p.own ? "Past sRGB, yours has it" : "Past your screen"} (${p.at[0].toFixed(2)}, ${p.at[1].toFixed(2)})` : uses}</p>
      </div>
    </div>
  );
}

const grey = (v: number) => `rgb(${v} ${v} ${v})`;
const BANDS = `linear-gradient(90deg, ${Array.from({ length: 24 }, (_, k) => `${grey(Math.round((k / 23) * 90))} ${(k / 24) * 100}% ${((k + 1) / 24) * 100}%`).join(", ")})`;
const Shades = () => <div className="face-shades"><div style={{ background: `linear-gradient(90deg, ${grey(0)}, ${grey(90)})` }} /><div style={{ background: BANDS }} /><p>Top: smooth. Bottom: what bands look like.</p></div>;

const DARK = [1, 2, 3, 4, 6, 8, 10, 13, 16, 20], LIGHT = [235, 239, 242, 245, 247, 249, 251, 252, 253, 254];
function Levels() {
  const least = useFigure("display.minNits").text, most = useFigure("display.nits").text;
  return (
    <div className="face-levels">
      {[...DARK, ...LIGHT].map((v) => <span key={v} style={{ background: grey(v) }} className={v > 100 ? "is-light" : undefined}>{v}</span>)}
      <p>{least && most ? `${least} to ${most}` : "It doesn't say how bright it gets"}</p>
    </div>
  );
}

const PURE: [string, string][] = [["Red", "rgb(255 0 0)"], ["Green", "rgb(0 255 0)"], ["Blue", "rgb(0 0 255)"], ["White", "rgb(255 255 255)"], ["Black", "rgb(0 0 0)"]];
function DeadPixels() {
  const [k, setK] = useState(0);
  return <button type="button" className="face-pure" style={{ background: PURE[k][1] }} aria-label={`${PURE[k][0]}. Press for the next color`} onClick={() => setK((k + 1) % PURE.length)} />;
}
