// The Mouse and keyboard group of Windows settings: the keyboards Windows switches between as chips with Remove, the
// keys that switch them, pointer speed and key repeat as sliders, and text and pointer size with a live preview. Each
// change is the `input` op (packages/core/src/inputSettings.ts) on Rig's card in the side sheet: now → after, applied the moment it's approved (no signing out), and undone from the card or Changes. Only
// in the Rig app on the PC itself.

import { useEffect, useState, type ReactNode } from "react";
import { HOTKEY_WORDS, keyboardWords, POINTER_DEFAULT, removeProblem, repeatDelayWords, type HelperStep, type InputOp, type InputRead } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { DetailSheet } from "../../components/DetailSheet";
import { PageSection } from "../../components/PageList";
import { ReadFailed, readValue, useRead } from "../../reads";
import { useActions } from "../../state";
import { useHere } from "../logs/Recorder";
import { Loading } from "../../components/Loading";

type Open = { step: HelperStep; title: string; sub: string } | null;

const WHY = "You chose this on the Windows settings page.";
const WORDS = "keyboard keyboards language languages layout typing wrong characters alt shift switch mouse pointer cursor speed precision acceleration repeat text size bigger easier to see accessibility";
const step = (o: InputOp): HelperStep => ({ kind: "native", op: o });

/** Whether a search finds this section. */
export const keyboardMouseShown = (search: string) => search.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => WORDS.includes(w));

export function KeyboardMouse() {
  const { client } = useActions();
  const here = useHere();
  const from = useRead<InputRead>("inputSettings", here && !!client.previewStep && !!client.applyStep && client.inputSettings && ((id) => client.inputSettings!(id)));
  const [open, setOpen] = useState<Open>(null);
  // Sliders with a value picked and not yet reviewed, the last one moved first: only that one's Review is the primary.
  const [waiting, setWaiting] = useState<string[]>([]);
  const moved = (label: string) => (on: boolean) => setWaiting((w) => {
    if (on && w[0] === label) return w;
    const rest = w.filter((l) => l !== label);
    return on ? [label, ...rest] : rest.length === w.length ? w : rest;
  });
  const slide = (label: string) => ({ label, primary: waiting[0] === label, onMoved: moved(label) });
  if (from.state === "off") return null;
  const r = readValue(from);
  const many = (r?.keyboards.length ?? 0) > 1;
  const slips = many && r?.hotkey && r.hotkey !== "none";
  // One main action on the card: a slider waiting for Review outranks the switch keys' button.
  const switchPrimary = slips && !waiting.length;
  return (
    <div className={from.state === "reading" ? "km is-reading" : "km"} aria-busy={from.checking}>
      <PageSection id="km-keys" title="Keyboards">
        <div className="km-card">
          {from.state === "reading" && <Loading className="km-line">Reading your keyboards and pointer…</Loading>}
          <ReadFailed read={from} what="your keyboards and pointer" />
          {r && (
            <>
              <ul className="km-chips" aria-label="Keyboards Windows switches between">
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
                  <span>
                    {r.hotkey !== "none"
                      ? <>Switch with <b>{HOTKEY_WORDS[r.hotkey]}</b>, or Windows key + Space</>
                      : <>Switch with <b>Windows key + Space</b> only</>}
                    {slips && <span className="km-why">Pressing {HOTKEY_WORDS[r.hotkey]} by accident is the usual reason a keyboard types the wrong characters.</span>}
                  </span>
                  {r.hotkey !== "none"
                    ? <button type="button" className={switchPrimary ? "btn primary sm" : "btn sm"} onClick={() => setOpen({ step: step({ name: "input", set: "hotkey", key: "none" }), title: `Stop ${HOTKEY_WORDS[r.hotkey!]} switching the keyboard`, sub: "Windows key + Space still switches, so you can always change keyboards on purpose." })}>Stop {HOTKEY_WORDS[r.hotkey]} switching…</button>
                    : <button type="button" className="btn sm" onClick={() => setOpen({ step: step({ name: "input", set: "hotkey", key: "altShift" }), title: "Let Left Alt + Shift switch keyboards", sub: "Windows' own way to switch keyboards from the keys." })}>Use Left Alt + Shift…</button>}
                </div>
              )}
            </>
          )}
        </div>
      </PageSection>
      {r && (
        <>
          <PageSection id="km-point" title="Pointer and keys">
            <div className="km-card km-sliders">
              <Slider {...slide("Pointer speed")} min={1} max={20} now={r.pointerSpeed} words={(v) => `${v} of 20`} usual={POINTER_DEFAULT}
                onPick={(v) => setOpen({ step: step({ name: "input", set: "pointerSpeed", value: v }), title: `Pointer speed ${v} of 20`, sub: "How far the pointer moves for each move of the mouse." })} />
              {r.precision != null && (
                <div className="km-row">
                  <span className="km-label">Enhance pointer precision</span>
                  <span className="km-val"><b>{r.precision ? "On" : "Off"}</b><span className="faint">, {r.precision ? "so the pointer goes further when you move fast" : "so the same move always goes the same distance"}</span></span>
                  <button type="button" className="btn sm km-one" onClick={() => setOpen({ step: step({ name: "input", set: "precision", on: !r.precision }), title: `Turn Enhance pointer precision ${r.precision ? "off" : "on"}`, sub: r.precision ? "Many gamers turn it off, so aiming feels the same at any speed." : "The pointer goes further when you move the mouse fast." })}>{r.precision ? "Turn off…" : "Turn on…"}</button>
                </div>
              )}
              {r.repeatDelay != null && r.repeatRate != null && (
                <Slider {...slide("Wait before a held key repeats")} min={0} max={3} now={3 - r.repeatDelay} words={(v) => repeatDelayWords(3 - v)} ends={["Long", "Short"]}
                  onPick={(v) => setOpen({ step: step({ name: "input", set: "repeat", delay: 3 - v, rate: r.repeatRate! }), title: `Wait ${repeatDelayWords(3 - v)} before a key repeats`, sub: "How long you hold a key before it types again and again." })} />
              )}
            </div>
          </PageSection>

          <PageSection id="km-see" title="Easier to see">
            <div className="km-card km-sliders">
              <Slider {...slide("Text size")} min={100} max={225} stepBy={5} now={r.textSize} words={(v) => `${v}%`}
                preview={(v) => <span className="km-text" style={{ fontSize: `${(13 * v) / 100}px` }}>Text looks like this</span>}
                onPick={(v) => setOpen({ step: step({ name: "input", set: "textSize", value: v }), title: `Text size ${v}%`, sub: "Text in Windows and apps. Apps that are open may need closing and opening again to show it." })} />
              <Slider {...slide("Pointer size")} min={1} max={15} now={r.cursorSize} words={(v) => `${v} of 15`} usual={1}
                preview={(v) => (
                  <svg className="km-cursor" viewBox="0 0 16 22" width={10 + v * 3} height={(10 + v * 3) * 1.375} aria-hidden="true">
                    <path d="M1 1v17l4.5-4.2 3 6.6 2.6-1.2-3-6.4H14Z" />
                  </svg>
                )}
                onPick={(v) => setOpen({ step: step({ name: "input", set: "cursorSize", value: v }), title: `Pointer size ${v} of 15`, sub: "The mouse pointer, everywhere in Windows." })} />
            </div>
          </PageSection>
        </>
      )}
      {open && (
        <DetailSheet key={JSON.stringify(open.step)} title={open.title} line={open.sub} onClose={() => setOpen(null)}>
          <RecipeCard step={open.step} title={open.title} why={WHY} tidy onClose={() => setOpen(null)} onChanged={from.again} />
        </DetailSheet>
      )}
    </div>
  );
}

/** A slider with the value now, the one picked, a preview of it, and Review once it differs (the primary only when
 *  it's the last slider moved, so the card never shows two main actions). */
function Slider({ label, min, max, stepBy = 1, now, words, usual, ends, preview, primary, onMoved, onPick }: {
  label: string; min: number; max: number; stepBy?: number; now: number | null; words: (v: number) => string; /** The value Windows comes with, marked "usual". */ usual?: number;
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
        {(moved ? v : now) === usual && <span className="faint">, usual</span>}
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
