// Screens, on My PC's Devices tab: the screens drawn to scale where Windows has them, the main one marked, and for the
// one picked its resolution, refresh rate, scale, HDR, whether it's the main screen and where it sits, each as now and
// a choice. Picking another value opens Rig's card for the `display` op (packages/core/src/screens.ts) under the rows:
// it reads first, runs once approved, and then asks "Keep these settings? Going back in 15 s", so a screen that goes
// black comes back by itself. Only in the Rig app on the PC itself: the website can't read or change screens.

import { useEffect, useState } from "react";
import {
  belowBestResolution, bestMode, fastestHere, layoutBoxes, modeWords, placeProblem, resolutionWords, screenNotes, sideOf, SIDE_WORDS, SIDES,
  type DisplayOp, type HelperStep, type ScreenInfo, type ScreensRead, type Side,
} from "@rig/core";
import { RecipeCard } from "../../components/change";
import { useActions, useAppSelector, useData } from "../../state";
import { useHere } from "../logs/Recorder";

type Load = { state: "reading" } | { state: "read"; read: ScreensRead } | { state: "failed" };

const op = (o: Omit<DisplayOp, "name"> & { set: DisplayOp["set"] }): HelperStep => ({ kind: "native", op: { name: "display", ...o } as DisplayOp });

export function ScreensSection() {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const here = useHere();
  const { changes } = useData("changes");
  const [load, setLoad] = useState<Load>({ state: "reading" });
  const [tries, setTries] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const [open, setOpen] = useState<{ step: HelperStep; title: string } | null>(null);
  const can = here && !!client.screens && !!client.previewStep && !!client.applyStep;
  useEffect(() => {
    if (!can) return;
    let live = true;
    client.screens!(pcId).then((read) => live && setLoad({ state: "read", read })).catch(() => live && setLoad({ state: "failed" }));
    return () => { live = false; };
  }, [can, client, pcId, tries, changes]);
  if (!can) return null;
  if (load.state !== "read" || !load.read.screens.length) {
    return (
      <section className="scr" aria-labelledby="scr-h" aria-busy={load.state === "reading"}>
        <h2 id="scr-h" className="mt-h">Screens</h2>
        <p className="muted">{load.state === "reading" ? "Reading where your screens sit and what they can do…" : load.state === "failed" ? "Rig couldn't read the screens." : "Windows doesn't show a screen right now."}</p>
        {load.state === "failed" && <button type="button" className="btn sm" onClick={() => { setLoad({ state: "reading" }); setTries((n) => n + 1); }}>Try again</button>}
      </section>
    );
  }
  const screens = load.read.screens;
  const main = screens.find((s) => s.primary) ?? screens[0];
  const s = screens.find((d) => d.name === pick) ?? main;
  const choose = (step: HelperStep, title: string) => setOpen({ step, title });
  const many = screens.length > 1;
  return (
    <section className="scr" aria-labelledby="scr-h">
      <div className="scr-top">
        <h2 id="scr-h" className="mt-h">Screens</h2>
        <span className="chip info no-dot">{many ? `${screens.length} screens · main: ${main.name}` : main.name}</span>
      </div>
      <Map screens={screens} picked={s.name} onPick={(n) => { setPick(n); setOpen(null); }} />
      {many && <p className="faint scr-hint">Drawn to scale, where Windows has them. Pick a screen to change it.</p>}
      <div className="scr-panel" role="group" aria-label={`${s.name} settings`}>
        <p className="scr-name">{s.name}{s.primary && <span className="chip info no-dot">Main</span>}{s.internal && <span className="chip quiet no-dot">Built in</span>}</p>
        {screenNotes(s).map((n) => <p key={n.what} className="scr-note">{n.text}</p>)}
        <dl className="scr-rows">
          <Resolution s={s} onChoose={choose} />
          <Rate s={s} onChoose={choose} />
          <Scale s={s} onChoose={choose} />
          <div className="scr-row">
            <dt>HDR</dt>
            <dd>{s.hdr ? <b>{s.hdr === "on" ? "On" : "Off"}</b> : <span className="faint">This screen can't show HDR</span>}</dd>
            <dd className="scr-act">{s.hdr && <button type="button" className={s.hdr === "off" ? "btn primary sm" : "btn sm"} onClick={() => choose(op({ screen: s.name, set: "hdr", hdr: s.hdr === "on" ? "off" : "on" } as DisplayOp), `HDR ${s.hdr === "on" ? "off" : "on"} on ${s.name}`)}>{s.hdr === "on" ? "Turn off" : "Turn on"}</button>}</dd>
          </div>
          {many && (
            <div className="scr-row">
              <dt>Main screen</dt>
              <dd>{s.primary ? <b>Yes</b> : <span>No, {main.name} is</span>}</dd>
              <dd className="scr-act">{!s.primary && <button type="button" className="btn sm" onClick={() => choose(op({ screen: s.name, set: "main" } as DisplayOp), `${s.name} as the main screen`)}>Make main</button>}</dd>
            </div>
          )}
          {many && <Place s={s} screens={screens} onChoose={choose} />}
        </dl>
      </div>
      {open && (
        <div className="scr-card">
          <RecipeCard key={JSON.stringify(open.step)} step={open.step} title={open.title} why="You chose it on the Devices tab's Screens."
            onClose={() => setOpen(null)} onChanged={() => setTries((n) => n + 1)} />
        </div>
      )}
    </section>
  );
}

/** The screens to scale, as boxes you can pick. */
function Map({ screens, picked, onPick }: { screens: ScreenInfo[]; picked: string; onPick: (name: string) => void }) {
  const { boxes, height } = layoutBoxes(screens, 560);
  return (
    <svg className="scr-map" viewBox={`0 0 560 ${height}`} role="group" aria-label="Where your screens sit">
      {boxes.map((b) => {
        const s = screens.find((d) => d.name === b.name)!;
        const on = b.name === picked;
        return (
          <g key={b.name} className={on ? "scr-box is-on" : "scr-box"} role="button" tabIndex={0} aria-pressed={on} aria-label={`${b.name}, ${resolutionWords(s.width, s.height)}${b.primary ? ", main screen" : ""}`}
            onClick={() => onPick(b.name)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(b.name); } }}>
            <rect x={b.x + 2} y={b.y + 2} width={Math.max(8, b.w - 4)} height={Math.max(8, b.h - 4)} rx="6" />
            <text x={b.x + b.w / 2} y={b.y + b.h / 2 - 4} textAnchor="middle" className="scr-box-name">{b.name.length > 22 ? `${b.name.slice(0, 21)}…` : b.name}</text>
            <text x={b.x + b.w / 2} y={b.y + b.h / 2 + 13} textAnchor="middle" className="scr-box-mode">{`${resolutionWords(s.width, s.height)} · ${s.hz} Hz`}</text>
            {b.primary && <text x={b.x + 12} y={b.y + 22} className="scr-box-main">Main</text>}
          </g>
        );
      })}
    </svg>
  );
}

type Choose = (step: HelperStep, title: string) => void;

function Resolution({ s, onChoose }: { s: ScreenInfo; onChoose: Choose }) {
  const best = bestMode(s);
  return (
    <div className="scr-row">
      <dt>Resolution</dt>
      <dd><b>{resolutionWords(s.width, s.height)}</b>{best && !belowBestResolution(s) && <span className="faint"> · its best</span>}</dd>
      <dd className="scr-act">
        {s.modes.length > 1 && (
          <select className="scr-pick" aria-label={`Resolution for ${s.name}`} value={`${s.width}x${s.height}`}
            onChange={(e) => {
              const m = s.modes.find((x) => `${x.width}x${x.height}` === e.target.value);
              if (!m) return;
              const hz = m.rates.includes(s.hz) ? s.hz : m.rates[0];
              onChoose(op({ screen: s.name, set: "mode", width: m.width, height: m.height, hz } as DisplayOp), `${s.name} at ${modeWords(m.width, m.height, hz)}`);
            }}>
            {s.modes.map((m, i) => <option key={`${m.width}x${m.height}`} value={`${m.width}x${m.height}`}>{resolutionWords(m.width, m.height)}{i === 0 ? " (best)" : ""}</option>)}
          </select>
        )}
      </dd>
    </div>
  );
}

function Rate({ s, onChoose }: { s: ScreenInfo; onChoose: Choose }) {
  const rates = s.modes.find((m) => m.width === s.width && m.height === s.height)?.rates ?? [s.hz];
  const fast = fastestHere(s);
  return (
    <div className="scr-row">
      <dt>Refresh rate</dt>
      <dd><b>{s.hz} Hz</b>{fast > s.hz ? <span className="faint"> of {fast}</span> : <span className="faint"> · its fastest here</span>}</dd>
      <dd className="scr-act">
        {rates.length > 1 && (
          <select className="scr-pick" aria-label={`Refresh rate for ${s.name}`} value={String(s.hz)}
            onChange={(e) => { const hz = Number(e.target.value); onChoose(op({ screen: s.name, set: "mode", width: s.width, height: s.height, hz } as DisplayOp), `${s.name} at ${hz} Hz`); }}>
            {rates.map((r) => <option key={r} value={r}>{r} Hz</option>)}
          </select>
        )}
      </dd>
    </div>
  );
}

function Scale({ s, onChoose }: { s: ScreenInfo; onChoose: Choose }) {
  if (s.scale == null) return null;
  return (
    <div className="scr-row">
      <dt>Scale</dt>
      <dd><b>{s.scale}%</b>{s.recommended != null && <span className="faint">{s.recommended === s.scale ? " · recommended" : ` · Windows suggests ${s.recommended}%`}</span>}</dd>
      <dd className="scr-act">
        {s.scales.length > 1 && (
          <div className="seg sm" role="group" aria-label={`Scale for ${s.name}`}>
            {s.scales.map((p) => (
              <button key={p} type="button" aria-pressed={p === s.scale}
                onClick={() => p !== s.scale && onChoose(op({ screen: s.name, set: "scale", scale: p } as DisplayOp), `${s.name} at ${p}%`)}>{p}%</button>
            ))}
          </div>
        )}
      </dd>
    </div>
  );
}

function Place({ s, screens, onChoose }: { s: ScreenInfo; screens: ScreenInfo[]; onChoose: Choose }) {
  const others = screens.filter((d) => d.name !== s.name);
  const [beside, setBeside] = useState(others.find((d) => d.primary)?.name ?? others[0].name);
  const other = others.find((d) => d.name === beside) ?? others[0];
  const now = sideOf(s, other);
  return (
    <div className="scr-row">
      <dt>Where it sits</dt>
      <dd>
        <b>{SIDE_WORDS[now]}</b>{" "}
        {others.length > 1 ? (
          <select className="scr-pick" aria-label="Beside which screen" value={other.name} onChange={(e) => setBeside(e.target.value)}>
            {others.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
          </select>
        ) : other.name}
      </dd>
      <dd className="scr-act">
        <div className="seg sm" role="group" aria-label={`Move ${s.name}`}>
          {SIDES.map((side: Side) => {
            const no = placeProblem(screens, s.name, other.name, side);
            return (
              <button key={side} type="button" aria-pressed={side === now} disabled={!!no && side !== now} title={no ?? undefined}
                onClick={() => side !== now && onChoose(op({ screen: s.name, set: "place", beside: other.name, side } as DisplayOp), `${s.name} ${SIDE_WORDS[side].toLowerCase()} ${other.name}`)}>
                {side === "left" ? "Left" : side === "right" ? "Right" : side === "above" ? "Above" : "Below"}
              </button>
            );
          })}
        </div>
      </dd>
    </div>
  );
}
