// Keyboard and mouse, and Easier to see, at the head of the Windows settings page: the keyboards Windows switches
// between as chips with Remove, the keys that switch them, pointer speed and key repeat as sliders, and text and pointer
// size with a live preview. Each change is the `input` op (packages/core/src/inputSettings.ts) on Rig's card in a
// dialog: now → after, applied the moment it's approved (no signing out), and undone from the card or Changes. Only
// in the Rig app on the PC itself.

import { useEffect, useState, type ReactNode } from "react";
import { HOTKEY_WORDS, keyboardWords, POINTER_DEFAULT, removeProblem, repeatDelayWords, type HelperStep, type InputOp, type InputRead } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { ChangeDialog } from "../../components/ChangeDialog";
import { useActions, useAppSelector, useData } from "../../state";
import { useHere } from "../logs/Recorder";

type Load = { state: "reading" } | { state: "read"; read: InputRead } | { state: "failed" };
type Open = { step: HelperStep; title: string; sub: string } | null;

const WHY = "You chose this on the Windows settings page.";
const WORDS = "keyboard keyboards language languages layout typing wrong characters alt shift switch mouse pointer cursor speed precision acceleration repeat text size bigger easier to see accessibility";
const step = (o: InputOp): HelperStep => ({ kind: "native", op: o });

/** Whether a search finds this section. */
export const keyboardMouseShown = (search: string) => search.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => WORDS.includes(w));

export function KeyboardMouse({ search }: { search: string }) {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const here = useHere();
  const { changes } = useData("changes");
  const [load, setLoad] = useState<Load>({ state: "reading" });
  const [tries, setTries] = useState(0);
  const [open, setOpen] = useState<Open>(null);
  // Sliders with a value picked and not yet reviewed, the last one moved first: only that one's Review is the primary.
  const [waiting, setWaiting] = useState<string[]>([]);
  const moved = (label: string) => (on: boolean) => setWaiting((w) => {
    if (on && w[0] === label) return w;
    const rest = w.filter((l) => l !== label);
    return on ? [label, ...rest] : rest.length === w.length ? w : rest;
  });
  const slide = (label: string) => ({ label, primary: waiting[0] === label, onMoved: moved(label) });
  const can = here && !!client.inputSettings && !!client.previewStep && !!client.applyStep;
  useEffect(() => {
    if (!can) return;
    let live = true;
    client.inputSettings!(pcId).then((read) => live && setLoad({ state: "read", read })).catch(() => live && setLoad({ state: "failed" }));
    return () => { live = false; };
  }, [can, client, pcId, tries, changes]);
  if (!can || !keyboardMouseShown(search)) return null;
  const r = load.state === "read" ? load.read : null;
  const many = (r?.keyboards.length ?? 0) > 1;
  const slips = many && r?.hotkey && r.hotkey !== "none";
  // One main action on the card: a slider waiting for Review outranks the switch keys' button.
  const switchPrimary = slips && !waiting.length;
  return (
    <section className="card tn-card km" aria-labelledby="ws-km">
      <div className="card-head"><h2 id="ws-km">Keyboard and mouse <span className="chip ok km-now">Applies at once</span></h2></div>
      {load.state === "reading" && <p className="faint km-line" aria-live="polite">Reading your keyboards and pointer…</p>}
      {load.state === "failed" && <p className="callout warn">Rig couldn't read these. <button type="button" className="f-link" onClick={() => { setLoad({ state: "reading" }); setTries((n) => n + 1); }}>Try again</button></p>}
      {r && (
        <>
          <div className="km-block">
            <p className="label">Keyboards Windows switches between</p>
            <ul className="km-chips">
              {r.keyboards.map((k) => (
                <li key={k.id} className="km-chip">
                  <span>{keyboardWords(k)}</span>
                  {many && !removeProblem(r, k.id) && (
                    <button type="button" className="km-x" aria-label={`Remove ${keyboardWords(k)}`}
                      onClick={() => setOpen({ step: step({ name: "input", set: "removeKeyboard", keyboard: k.id }), title: `Remove ${keyboardWords(k)}`, sub: "Windows stops switching to it, so your keys can't end up typing its letters. Undo adds it back." })}>
                      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {r.hotkey && (
              <div className="km-switch">
                {r.hotkey !== "none"
                  ? <span>Switch with <b>{HOTKEY_WORDS[r.hotkey]}</b><span className="faint">, and Windows key + Space</span></span>
                  : <span>Switch with <b>Windows key + Space</b><span className="faint"> only. No other keys switch.</span></span>}
                {r.hotkey !== "none"
                  ? <button type="button" className={switchPrimary ? "btn primary sm" : "btn sm"} onClick={() => setOpen({ step: step({ name: "input", set: "hotkey", key: "none" }), title: `Stop ${HOTKEY_WORDS[r.hotkey!]} switching the keyboard`, sub: "Windows key + Space still switches, so you can always change keyboards on purpose." })}>Stop {HOTKEY_WORDS[r.hotkey]} switching</button>
                  : <button type="button" className="btn sm" onClick={() => setOpen({ step: step({ name: "input", set: "hotkey", key: "altShift" }), title: "Let Left Alt + Shift switch keyboards", sub: "Windows' own way to switch keyboards from the keys." })}>Use Left Alt + Shift</button>}
              </div>
            )}
            {slips && <p className="km-warn">A slip of {HOTKEY_WORDS[r.hotkey!]} switches to another keyboard, and the keys type other letters. That's the usual reason for "my keyboard types the wrong characters".</p>}
          </div>

          <div className="km-sliders">
            <Slider {...slide("Pointer speed")} min={1} max={20} now={r.pointerSpeed} words={(v) => `${v} of 20${v === POINTER_DEFAULT ? " (Windows' own)" : ""}`}
              onPick={(v) => setOpen({ step: step({ name: "input", set: "pointerSpeed", value: v }), title: `Pointer speed ${v} of 20`, sub: "How far the pointer moves for each move of the mouse." })} />
            {r.precision != null && (
              <div className="km-row">
                <span className="km-label">Enhance pointer precision</span>
                <span className="km-val"><b>{r.precision ? "On" : "Off"}</b><span className="faint"> · {r.precision ? "the pointer goes further when you move fast" : "the same move always goes the same distance"}</span></span>
                <button type="button" className="btn sm" onClick={() => setOpen({ step: step({ name: "input", set: "precision", on: !r.precision }), title: `Turn Enhance pointer precision ${r.precision ? "off" : "on"}`, sub: r.precision ? "Many gamers turn it off, so aiming feels the same at any speed." : "The pointer goes further when you move the mouse fast." })}>{r.precision ? "Turn off" : "Turn on"}</button>
              </div>
            )}
            {r.repeatDelay != null && r.repeatRate != null && (
              <Slider {...slide("Wait before a held key repeats")} min={0} max={3} now={3 - r.repeatDelay} words={(v) => repeatDelayWords(3 - v)} ends={["Long", "Short"]}
                onPick={(v) => setOpen({ step: step({ name: "input", set: "repeat", delay: 3 - v, rate: r.repeatRate! }), title: `Wait ${repeatDelayWords(3 - v)} before a key repeats`, sub: "How long you hold a key before it types again and again." })} />
            )}
          </div>

          <h3 className="km-h">Easier to see</h3>
          <div className="km-sliders">
            <Slider {...slide("Text size")} min={100} max={225} stepBy={5} now={r.textSize} words={(v) => `${v}%`}
              preview={(v) => <span className="km-text" style={{ fontSize: `${(13 * v) / 100}px` }}>Text looks like this</span>}
              onPick={(v) => setOpen({ step: step({ name: "input", set: "textSize", value: v }), title: `Text size ${v}%`, sub: "Text in Windows and apps. Apps that are open may need closing and opening again to show it." })} />
            <Slider {...slide("Pointer size")} min={1} max={15} now={r.cursorSize} words={(v) => `${v} of 15${v === 1 ? " (Windows' own)" : ""}`}
              preview={(v) => (
                <svg className="km-cursor" viewBox="0 0 16 22" width={10 + v * 3} height={(10 + v * 3) * 1.375} aria-hidden="true">
                  <path d="M1 1v17l4.5-4.2 3 6.6 2.6-1.2-3-6.4H14Z" />
                </svg>
              )}
              onPick={(v) => setOpen({ step: step({ name: "input", set: "cursorSize", value: v }), title: `Pointer size ${v} of 15`, sub: "The mouse pointer, everywhere in Windows." })} />
          </div>
        </>
      )}
      {open && (
        <ChangeDialog key={JSON.stringify(open.step)} label="Keyboard and mouse" title={open.title} sub={open.sub} onClose={() => setOpen(null)}>
          <RecipeCard step={open.step} title={open.title} why={WHY} tidy onClose={() => setOpen(null)} onChanged={() => setTries((n) => n + 1)} />
        </ChangeDialog>
      )}
    </section>
  );
}

/** A slider with the value now, the one picked, a preview of it, and Review once it differs (the primary only when
 *  it's the last slider moved, so the card never shows two main actions). */
function Slider({ label, min, max, stepBy = 1, now, words, ends, preview, primary, onMoved, onPick }: {
  label: string; min: number; max: number; stepBy?: number; now: number | null; words: (v: number) => string;
  ends?: [string, string]; preview?: (v: number) => ReactNode; primary: boolean; onMoved: (moved: boolean) => void; onPick: (v: number) => void;
}) {
  const [v, setV] = useState(now ?? min);
  useEffect(() => { if (now != null) setV(now); }, [now]);
  const moved = now != null && v !== now;
  useEffect(() => { onMoved(moved); }, [moved, v]); // eslint-disable-line react-hooks/exhaustive-deps
  if (now == null) return null;
  return (
    <div className="km-row km-slide">
      <span className="km-label">{label}</span>
      <span className="km-val">
        {moved ? <><span className="km-was">{words(now)}</span><span aria-hidden="true" className="km-arrow">→</span><span className="sr-only"> to </span><b>{words(v)}</b></> : <b>{words(now)}</b>}
      </span>
      <span className="km-track">
        {ends && <span className="faint km-end">{ends[0]}</span>}
        <input type="range" className="km-range" min={min} max={max} step={stepBy} value={v} aria-label={label} aria-valuetext={words(v)} onChange={(e) => setV(Number(e.target.value))} />
        {ends && <span className="faint km-end">{ends[1]}</span>}
      </span>
      <span className="km-preview">{preview?.(v)}</span>
      <span className="km-go">{moved && <button type="button" className={primary ? "btn primary sm" : "btn sm"} onClick={() => onPick(v)}>Review</button>}{moved && <button type="button" className="btn sm" onClick={() => setV(now)}>Reset</button>}</span>
    </div>
  );
}
