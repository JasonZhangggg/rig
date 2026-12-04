import { useEffect, useState } from "react";
import { chromes, cornerSets, densities, isDefaultAppearance, motions, pageTones, textSizes, themeOf, themes } from "../../appearance";
import { resetAppearance, setAppearance, useActions, useAppearance, useMachineWord } from "../../state";
import { MoreToggle, SettingRow, SettingsGroup } from "./parts";
import { onFocusSection, peekFocusSection } from "./focus";

/** Rig's colors, named: what each status and each part is drawn in on every screen. */
const statusKey: [string, string][] = [["good", "Running well"], ["look", "Needs a look"], ["problem", "Problem"]];
const partKey: [string, string][] = [["cpu", "Processor"], ["gpu", "Graphics card"], ["ram", "Memory"], ["ssd", "Storage"], ["fans", "Fans"], ["psu", "Power"]];

export function AppearanceSection() {
  const word = useMachineWord();
  const look = useAppearance();
  const { toast } = useActions();
  const [more, setMore] = useState(() => peekFocusSection() === "appearance");
  useEffect(() => onFocusSection((id) => { if (id === "appearance") setMore(true); }), []);
  const named = <T extends { id: string; name: string }>(list: readonly T[], id: string) => list.find((x) => x.id === id)?.name ?? "";
  const summary = `${named(chromes, look.chrome)} menu, ${named(pageTones, look.page).toLowerCase()} page, ${named(cornerSets, look.corners).toLowerCase()} corners, ${named(densities, look.density).toLowerCase()} spacing`;
  const dark = themeOf(look) === "dark";
  return (
    <>
      <SettingsGroup>
        <Choice id="look-theme" title="Theme" body="Dark is easier on the eyes at night." options={themes} value={look.theme} onPick={(theme) => setAppearance({ theme })} />
        <div className="set-block">
          <div className="set-text"><b id="look-colors">Colors</b><p className="muted">Each status and each part keeps its color on every screen.</p></div>
          <div className="look-key" role="group" aria-labelledby="look-colors">
            <ul>{statusKey.map(([k, name]) => <li key={k}><i data-c={k} aria-hidden="true" />{name}</li>)}</ul>
            <ul>{partKey.map(([k, name]) => <li key={k}><i data-c={k} aria-hidden="true" />{name}</li>)}</ul>
          </div>
        </div>
        <SettingRow id="look-apart" title="Easier to tell apart" body="For color blindness: blue for running well, yellow for needs a look and a darker red for a problem.">
          <button type="button" className="switch set-toggle" role="switch" aria-checked={look.colors === "apart"} aria-labelledby="look-apart" onClick={() => setAppearance({ colors: look.colors === "apart" ? "standard" : "apart" })}><i /></button>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup>
        <Choice id="look-text" title="Text size" body={`Makes every screen a little bigger, the 3D ${word} included.`} options={textSizes} value={look.text} onPick={(text) => setAppearance({ text })} />
        <Choice id="look-motion" title="Motion" body={`Reduce keeps the 3D ${word} and the sign-in art still and turns off animations.`} options={motions} value={look.motion} onPick={(motion) => setAppearance({ motion })} />
        <MoreToggle id="look-more" title="More appearance options" summary={summary} open={more} onToggle={() => setMore(!more)} />
        {more && (
          <div className="look-more" id="look-more">
            <Sample />
            <div className="set-block">
              <div className="set-text"><b id="look-chrome">Dark color</b><p className="muted">{dark ? "The color of dark tiles on Home." : "The dark color of the menu, buttons and dark tiles."}</p></div>
              <div className="look-swatches" role="group" aria-labelledby="look-chrome">
                {chromes.map((c) => <Swatch key={c.id} name={c.name} color={c.graphite} on={look.chrome === c.id} onPick={() => setAppearance({ chrome: c.id })} />)}
              </div>
            </div>
            <div className="set-block">
              <div className="set-text"><b id="look-page">Page</b><p className="muted">The tone behind the cards.</p></div>
              <div className="look-swatches" role="group" aria-labelledby="look-page">
                {pageTones.map((p) => <Swatch key={p.id} name={p.name} color={dark ? p.dark.bg : p.ground} on={look.page === p.id} onPick={() => setAppearance({ page: p.id })} />)}
              </div>
            </div>
            <Choice id="look-corners" title="Corners" body="How round cards, buttons and tiles are." options={cornerSets} value={look.corners} onPick={(corners) => setAppearance({ corners })} />
            <Choice id="look-density" title="Density" body="Compact puts cards closer together and the text a size smaller." options={densities} value={look.density} onPick={(density) => setAppearance({ density })} />
          </div>
        )}
        <SettingRow title="Reset appearance" body="Back to how Rig ships.">
          <button className="btn ghost sm" type="button" disabled={isDefaultAppearance(look)} onClick={() => { resetAppearance(); toast("Appearance is back to how Rig ships."); }}>Reset appearance</button>
        </SettingRow>
      </SettingsGroup>
    </>
  );
}

/** A small live sample in the current look: a light card and a dark tile, as Home has them. */
function Sample() {
  const bars = [62, 74, 58, 92, 70, 66, 48];
  return (
    <div className="look-sample" aria-hidden="true">
      <div className="look-sample-light">
        <div className="look-sample-chips"><span className="chip ok">Settled</span><span className="chip warn">Needs a look</span></div>
        <div className="look-sample-bars">{bars.map((h, i) => <i key={i} className={i === 3 ? "look" : i === 6 ? "exp" : undefined} style={{ height: `${h}%` }} />)}</div>
        <p><b className="look-sample-good">42°</b> processor, <b className="look-sample-look">88°</b> graphics card</p>
      </div>
      <div className="look-sample-dark tone-dark"><div><b>96</b><small>Health</small></div></div>
    </div>
  );
}

function Swatch({ name, color, on, onPick }: { name: string; color: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className="look-swatch" aria-pressed={on} onClick={onPick}>
      <i style={{ background: color }} aria-hidden="true" />{name}
    </button>
  );
}

function Choice<T extends string>({ id, title, body, options, value, onPick }: { id: string; title: string; body: string; options: readonly { id: T; name: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <SettingRow id={id} title={title} body={body}>
      <div className="seg" role="group" aria-labelledby={id}>
        {options.map((o) => <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onPick(o.id)}>{o.name}</button>)}
      </div>
    </SettingRow>
  );
}
