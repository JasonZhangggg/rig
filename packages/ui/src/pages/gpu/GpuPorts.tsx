import { useEffect, useMemo, useState } from "react";
import { cardLive, fixSteps, outputKindName, powerLimitWords, type CardLive, type CardUse, type GpuPorts as Ports, type OutputState, type ScreenOn, type gpuPowerOptions, pausedLabel } from "@rig/core";
import { gpuStage, useCard, useGpuPointed } from "./gpuStage";
import { CardModel, layoutName } from "./CardPick";
import { useActions, useApp, useMachineWord, useTemp } from "../../state";
import { heatWords, hotNow, lastOnly } from "../../heatWords";
import { useTip } from "../../components/Tip";
import { Fold, revealRow } from "../board/BoardUsage";

/** Which groups are open: each folds on its own, and a click on the card opens the group of what it picked. */
function useOpen(groupOf: (id: string) => string | undefined) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => gpuStage.onPick((id) => {
    const g = groupOf(id);
    if (!g) return;
    setOpen((o) => ({ ...o, [g]: true }));
    revealRow(`gp-${g}`);
  }));
  return { isOpen: (g: string) => !!open[g], toggle: (g: string) => setOpen((o) => ({ ...o, [g]: !o[g] })) };
}

const stateName: Record<OutputState, string> = { used: "in use", free: "free", some: "maybe in use, Windows doesn't say which", unknown: "Rig can't see it" };
const cellState: Record<OutputState, string> = { used: "used", free: "free", some: "some", unknown: "unknown" };

/**
 * The graphics card's outputs and power plugs, with which screen is on which kind of output, from what Windows
 * reports. Pointing at a row lights it on the card; clicking an output or plug zooms the card to it.
 */
export function GpuPorts() {
  const c = useCard();
  const fold = useOpen((id) => (c?.shape.ports?.power.some((x) => x.id === id) ? "power" : c?.use.groups.find((g) => g.outputs.some((o) => o.id === id))?.kind));
  const pointed = useGpuPointed();
  const word = useMachineWord();
  const live = useCardLive(c?.shape.ports?.power);
  if (!c) return <p className="muted">Rig shows the card's outputs once the Rig app on this {word} sends its parts.</p>;
  const p = c.shape.ports;
  const elsewhere = c.use.elsewhere.length > 0 && (
    <ul className="gp-elsewhere" aria-label="Screens not on the card">
      {c.use.elsewhere.map((e) => <li key={e.name}><b>{e.name}</b><span>{e.note}</span></li>)}
    </ul>
  );
  // Once the card is named, its model and Change sit on the Specs tab; until then, picking it is what this tab needs first.
  const model = c.shape.source === "detected" || c.shape.source === "picked" ? null : <CardModel model={c.shape.model} source={c.shape.source} />;
  // A card Rig doesn't know: only what Windows says about the screens, no guess at the card's outputs or plugs.
  if (!p) {
    return (
      <div className="bu">
                {model}
        {elsewhere}
        <ul className="bu-groups" aria-label="Screens on the card">
          <Live live={live} fold={fold} />
          <Screens screens={c.use.screens ?? []} />
          {c.options && c.options.layouts.length > 0 && <PowerOptions o={c.options} fold={fold} />}
        </ul>
        <p className="faint bu-from">Rig shows the card's own outputs and plugs once it knows the model.</p>
      </div>
    );
  }
  // A card Rig knows by name and plugs only: the screens as Windows reports them, and the card's own power plugs.
  if (!p.outputs.length) {
    return (
      <div className="bu">
                {model}
        {elsewhere}
        <ul className="bu-groups" aria-label="Screens and power">
          <Live live={live} fold={fold} />
          <Screens screens={c.use.screens ?? []} />
          {p.power.length > 0 && <Power p={p} pointed={pointed} fold={fold} />}
        </ul>
        <p className="faint bu-from">{p.power.length ? `Power plugs: ${p.from}.${c.shape.likely ? ` They go by Rig's guess that it's the ${c.shape.model}.` : ""} Rig doesn't have this card's outputs yet.` : "Rig doesn't have this card's outputs or power plugs yet."}</p>
      </div>
    );
  }
  return (
    <div className="bu">
            {model}
      {elsewhere}
      <ul className="bu-groups" aria-label="Outputs and power">
        <Live live={live} fold={fold} />
        {c.use.groups.map((g) => <Outputs key={g.kind} g={g} pointed={pointed} fold={fold} />)}
        {p.power.length > 0 && <Power p={p} pointed={pointed} fold={fold} />}
      </ul>
      {c.use.unknown && <p className="bu-note">{c.use.unknown}</p>}
      <p className="faint bu-from">Outputs and plugs: {p.from}</p>
    </div>
  );
}

type FoldState = ReturnType<typeof useOpen>;

/** Each screen on the card with the kind of output Windows names, when Rig can't place it on the card's own outputs. */
function Screens({ screens }: { screens: NonNullable<CardUse["screens"]> }) {
  return (
    <Fold id="gp-screens" title="Screens" count={<span className="num bu-count">{screens.length}</span>}
      cells={screens.length > 0
        ? <ScreenList screens={screens} />
        : <p className="bu-note">No screen is on this card.</p>} />
  );
}

function Outputs({ g, pointed, fold }: { g: CardUse["groups"][number]; pointed: string | null; fold: FoldState }) {
  const ids = g.outputs.map((o) => o.id);
  const lit = pointed != null && ids.includes(pointed);
  const used = g.outputs.filter((o) => o.state === "used").length;
  // A screen here that runs below its best rate warms the count, so it shows with the group folded.
  const slow = g.screens.some((s) => s.fix);
  const warm = slow ? " is-warm" : "";
  const count = g.outputs[0].state === "unknown" ? <span className="bu-count faint">Can't see</span>
    : g.outputs[0].state === "some" ? <span className={`num bu-count${warm}`}>{g.screens.length} of {g.outputs.length} in use</span>
    : <span className={`num bu-count${warm}`}>{used} of {g.outputs.length} in use</span>;
  return (
    <Fold id={`gp-${g.kind}`} title={g.title} count={count} open={fold.isOpen(g.kind)} onToggle={() => fold.toggle(g.kind)} lit={lit}
      // A screen that can run faster stays in view with the group folded, with its button; the rest fold away.
      checks={slow ? <ScreenList screens={g.screens.filter((s) => s.fix)} /> : undefined}
      onEnter={() => gpuStage.hover(ids)} onLeave={() => gpuStage.hover([])}
      cells={
        <div className="bu-cells">
          {g.outputs.map((o) => (
            <button key={o.id} type="button" className={`bu-cell is-${cellState[o.state]}${o.screen && g.screens.find((s) => s.name === o.screen)?.fix ? " is-slow" : ""}${pointed === o.id ? " is-lit" : ""}`}
              aria-label={`${o.label}: ${stateName[o.state]}${o.screen ? `, ${o.screen}` : ""}. Show on the card`}
              onPointerEnter={() => gpuStage.hover([o.id])} onPointerLeave={() => gpuStage.hover(ids)}
              onFocus={() => gpuStage.hover([o.id])} onBlur={() => gpuStage.hover([])}
              onClick={() => gpuStage.focus(o.id)}>
              {o.label.replace(outputKindName(o.kind), "").trim() || outputKindName(o.kind)}
            </button>
          ))}
        </div>
      }>
      {g.screens.some((s) => !s.fix) && <ScreenList screens={g.screens.filter((s) => !s.fix)} />}
      {g.note && <p className="bu-note">{g.note}</p>}
    </Fold>
  );
}

/**
 * Each screen with its size and refresh rate, and, when it runs below its best rate, what it can do and a button that
 * opens the change to review. Nothing changes until it's approved, and Undo puts it back.
 */
function ScreenList({ screens }: { screens: ScreenOn[] }) {
  return <ul className="gp-elsewhere gp-screens">{screens.map((s) => <ScreenRow key={s.name} s={s} />)}</ul>;
}

function ScreenRow({ s }: { s: ScreenOn }) {
  const { review } = useActions();
  const [opening, setOpening] = useState(false);
  const run = async () => {
    if (!s.fix || opening) return;
    setOpening(true);
    try { await review(fixSteps([s.fix]), { by: "you", why: `Run ${s.name} at ${s.maxHz} Hz` }); } finally { setOpening(false); }
  };
  const where = s.plug ? `On ${s.plug} output, ` : "";
  return (
    <li className={s.fix ? "is-slow" : undefined}>
      <b>{s.name}</b>
      <span>{where}{s.width} × {s.height} at {s.fix ? <b className="num">{s.hz} Hz</b> : `${s.hz} Hz`}{s.fix ? `. It can run at ${s.maxHz} Hz, which looks smoother in games and when scrolling.` : ""}</span>
      {s.fix && <button type="button" className="btn sm gp-screen-fix" onClick={() => void run()} disabled={opening}>{opening ? "Opening…" : `Run at ${s.maxHz} Hz…`}</button>}
    </li>
  );
}

function Power({ p, pointed, fold }: { p: Ports; pointed: string | null; fold: FoldState }) {
  const ids = p.power.map((x) => x.id);
  const lit = pointed != null && ids.includes(pointed);
  const sixteen = p.power.some((x) => x.kind === "16-pin"), twelve = p.power.some((x) => x.kind === "12-pin");
  const many = p.power.length > 1;
  return (
    <Fold id="gp-power" title="Power" count={<span className="num bu-count">{many ? `${p.power.length} plugs` : "1 plug"}</span>} open={fold.isOpen("power")} onToggle={() => fold.toggle("power")} lit={lit}
      onEnter={() => gpuStage.hover(ids)} onLeave={() => gpuStage.hover([])}
      cells={
        <div className="bu-cells">
          {p.power.map((x) => (
            <button key={x.id} type="button" className={`bu-cell is-plug${pointed === x.id ? " is-lit" : ""}`}
              aria-label={`${x.label}. Show on the card`}
              onPointerEnter={() => gpuStage.hover([x.id])} onPointerLeave={() => gpuStage.hover(ids)}
              onFocus={() => gpuStage.hover([x.id])} onBlur={() => gpuStage.hover([])}
              onClick={() => gpuStage.focus(x.id)}>
              {x.label.replace(/ power( \d)?$/, "")}
            </button>
          ))}
        </div>
      }>
      <p className="bu-note">
        {`From the power supply. The card won't start without ${many ? "both" : "it"}.`}
        {sixteen ? " Push the 16-pin plug in until it clicks and no gap shows." : twelve ? " Use the adapter that came with the card, or a 12-pin cable made for it." : many ? " Use a separate cable for each plug where you can." : ""}
      </p>
    </Fold>
  );
}

/** The power plug layouts the card could have, each with the cards Rig knows that use it, when it can't name the card. */
function PowerOptions({ o, fold }: { o: ReturnType<typeof gpuPowerOptions>; fold: FoldState }) {
  const of = `${o.maker ? `${o.maker} ` : ""}${o.chip} cards`;
  const one = o.layouts.length === 1;
  return (
    <Fold id="gp-power" title="Power" count={<span className="bu-count faint">{one ? "From the maker" : "Depends on the model"}</span>} open={fold.isOpen("power")} onToggle={() => fold.toggle("power")}
      cells={<ul className="gp-elsewhere">{o.layouts.map((l) => <li key={l.power.join()}><b>{layoutName(l.power)}</b><span>{l.models.join(", ")}</span></li>)}</ul>}>
      <p className="bu-note">
        {one ? `Every ${of.replace(" cards", " card")} Rig knows takes this. Check the card's top edge to be sure.`
          : `${of[0].toUpperCase()}${of.slice(1)} come with ${o.layouts.length === 2 ? "either" : "any of these"}. The card's top edge shows which yours has.`}
      </p>
    </Fold>
  );
}

/** The findings about each of the card's temperatures (health.ts, diagnose.ts). */
const FINDINGS = { core: ["gpu-warm", "gpu-hot"], hotspot: ["gpu-hotspot-hot"], memory: ["gpu-vram-hot"] };

/** The card as it runs now: temperatures, fans, power and its link, from the PC's readings. The fans spin to match on the card. */
function useCardLive(plugs: Ports["power"] | undefined): CardLive {
  const { pc } = useApp();
  const limit = pc.parts?.gpu?.limit, guess = pc.parts?.gpu?.limitGuess;
  const maker = pc.graphics?.find((g) => !g.integrated)?.maker;
  const live = useMemo(() => cardLive(pc.readings ?? [], { coreLimit: limit, coreGuess: guess, maker, plugs, link: pc.board?.gpuLink }), [pc.readings, limit, guess, maker, plugs, pc.board?.gpuLink]);
  const fanKey = live.fans.join(",");
  useEffect(() => { gpuStage.fans(fanKey ? fanKey.split(",").map(Number) : []); }, [fanKey]);
  useEffect(() => () => { gpuStage.fans([]); }, []);
  return live;
}

const rpm = (n: number) => n.toLocaleString("en-US");

/**
 * The card's live row, first in the tab: its three temperatures, its fans and what it draws, one cell each, quiet
 * until something runs near its limit. Under it, a sentence each on power against what the plugs can give, and the slot's speed.
 */
function Live({ live, fold }: { live: CardLive; fold: FoldState }) {
  const t = useTip();
  const temp = useTemp();
  const { pc } = useApp();
  const { fans, power, link } = live, last = lastOnly(pc), cap = pc.parts?.gpu?.powerLimit;
  const temps = live.temps.map((x) => ({ ...x, hot: hotNow(pc, x.hot, ...FINDINGS[x.key]) }));
  if (!temps.length && !fans.length && !power && !link) return null;
  const words = temps.map(heatWords);
  const warm = temps.filter((_, i) => words[i].look);
  const count = warm.length
    ? <span className="bu-count is-warm">{warm.map((x) => x.short).join(", ")} near {warm.length > 1 ? "their limits" : "its limit"}</span>
    : <span className="bu-count faint">{last ? pausedLabel(pc) : "Normal"}</span>;
  const turning = fans.filter((f) => f > 0);
  const share = power?.limit ? power.watts / power.limit : undefined;
  return (
    <Fold id="gp-live" title={last ? "Last reading" : "Now"} count={count} open={fold.isOpen("live")} onToggle={() => fold.toggle("live")}
      cells={
        <div className="bu-cells">
          {temps.map((x, i) => {
            const tip = t.on({ title: x.label, note: words[i].text });
            return (
              <span key={x.key} tabIndex={0} className={`bu-cell is-heat is-static${words[i].look ? " is-warm" : ""}`}
                aria-label={`${x.label}: ${temp(x.temp)}, ${words[i].text.toLowerCase()}`}
                onPointerEnter={tip.onPointerEnter} onPointerLeave={tip.onPointerLeave} onPointerDown={tip.onPointerDown} onFocus={tip.onFocus} onBlur={tip.onBlur}>
                {x.short} <span className="num">{temp(x.temp, { mark: "degree" })}</span>
              </span>
            );
          })}
          {fans.length > 0 && (
            <span className="bu-cell is-static" aria-label={turning.length ? `Fans: ${fans.map(rpm).join(" and ")} rpm` : "Fans: stopped"}>
              Fans <span className="num">{turning.length ? `${rpm(Math.max(...fans))} rpm` : "off"}</span>
            </span>
          )}
          {power && (
            <button type="button" className="bu-cell" aria-label={`Drawing ${power.watts} W${power.limit ? ` of ${power.limit} W` : ""}.${power.plugs.length ? " Show the power plugs" : ""}`}
              onPointerEnter={() => gpuStage.hover(power.plugs)} onPointerLeave={() => gpuStage.hover([])}
              onFocus={() => gpuStage.hover(power.plugs)} onBlur={() => gpuStage.hover([])}
              onClick={() => { if (power.plugs[0]) gpuStage.focus(power.plugs[0]); }}>
              Power <span className="num">{power.watts} W</span>
            </button>
          )}
          {t.node}
        </div>
      }>
      {power?.limit && (
        <div className="gp-meter" role="img" aria-label={`${power.watts} W of ${power.limit} W`}>
          <span style={{ width: `${Math.min(100, Math.round(share! * 100))}%` }} className={share! >= 0.9 ? "is-warm" : ""} />
        </div>
      )}
      {power && <p className="bu-note">{power.limit ? `${last ? "It was drawing" : "Drawing"} ${power.watts} W. Its power plugs and the slot can give ${power.limit} W together.` : `${last ? "It was drawing" : "Drawing"} ${power.watts} W.`}</p>}
      {cap && <p className="bu-note"><b>Power limit {powerLimitWords(cap)}.</b> {cap.usual == null ? "It's the most the card lets itself draw, and what it comes with." : cap.watts > cap.usual ? "Someone set it higher than the card comes with, in a tool like MSI Afterburner. The card runs a little faster, hotter and draws more from the power supply." : "Someone set it lower than the card comes with, in a tool like MSI Afterburner. The card runs a little slower, cooler and quieter."}</p>}
      {fans.length > 0 && !turning.length && <p className="bu-note">The fans are stopped. Most cards keep them off until the card warms up.</p>}
      {link && <p className={`bu-note${link.slow ? " is-warm" : ""}`}><b>Slot speed {link.words}.</b> {link.says}</p>}
    </Fold>
  );
}

