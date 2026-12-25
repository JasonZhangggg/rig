// Tests to run on the screen itself, opened by a press: how smooth each rate is, and patterns that show bands, crushed
// blacks and dead pixels.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { motionRates, screenHere, type UnitFacts } from "@rig/core";
import { useFact, useFigure } from "../../components/sheet";
import { useHere } from "../logs/Recorder";
import { useUnits } from "../sheets";
import { MotionFace } from "./MotionFace";

type Face = "motion" | "shades" | "levels" | "dead";
const FACES: [Face, string, hint: string][] = [
  ["motion", "Motion", "Smaller steps are easier to follow"], ["dead", "Dead pixels", "Press for the next color"],
  ["shades", "Shades", "Bands on top mean lost shades"], ["levels", "Black and white", "Every number should be just visible"],
];

const change = (f: () => void) => { window.addEventListener("resize", f); window.addEventListener("focus", f); return () => { window.removeEventListener("resize", f); window.removeEventListener("focus", f); }; };
/** The screen this window is on, by the browser's word for it. Changes when the window is moved to another. */
const place = () => { const s = window.screen as Screen & { availLeft?: number; availTop?: number }; return [s.width, s.height, s.availLeft ?? "", s.availTop ?? "", window.devicePixelRatio].join(); };
function useScreenHere(): UnitFacts | undefined {
  const { units } = useUnits("screen"), at = useSyncExternalStore(change, place);
  return useMemo(() => { const [w, h, left, top, scale] = at.split(",").map((x) => (x === "" ? undefined : Number(x))); return screenHere(units, { w: w!, h: h!, left, top, scale: scale || 1 }); }, [units, at]);
}

/** On the website a test would be about the screen it's read on, so it isn't there. */
export function ScreenTests({ unit }: { unit: UnitFacts }) {
  const here = useHere(), [open, setOpen] = useState(false);
  if (!here) return null;
  return (
    <section className="mon" aria-label="Test this screen">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close the test" : "Test this screen"}</button>
      {open && <Tests unit={unit} />}
    </section>
  );
}

function Tests({ unit }: { unit: UnitFacts }) {
  const on = useScreenHere(), away = !!on && on.id !== unit.id, now = Math.round(useFact("display.refresh").num ?? 0), rates = useMemo(() => motionRates(unit), [unit]);
  const faces = FACES.filter(([f]) => f !== "motion" || rates.length), [picked, setPicked] = useState<Face>(faces[0][0]), box = useRef<HTMLDivElement>(null);
  return (
    <>
      <div className="mon-bar"><div className="seg" role="group" aria-label="Which test">{faces.map(([f, name]) => <button key={f} type="button" aria-pressed={f === picked} onClick={() => setPicked(f)}>{name}</button>)}</div><p>{faces.find(([f]) => f === picked)![2]}</p></div>
      <div ref={box} className="mon-face">
        {away ? <div className="face-none"><b>Move Rig to the {unit.name}</b><span>This window is on the {on.name}.</span></div>
          : picked === "motion" ? <MotionFace rates={rates} now={now} /> : picked === "shades" ? <Shades /> : picked === "levels" ? <Levels /> : <DeadPixels />}
        {!away && (picked === "dead" || picked === "levels") && <FullScreen box={box} />}
      </div>
    </>
  );
}

function FullScreen({ box }: { box: React.RefObject<HTMLElement> }) {
  const [full, setFull] = useState(false);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);
  if (!document.fullscreenEnabled) return null;
  return <button type="button" className="face-btn" onClick={() => void (full ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch(() => {})}>{full ? "Close" : "Full screen"}</button>;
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
