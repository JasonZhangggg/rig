// The fans' page: each fan turning as fast as it does, and under them the picked one against the heat it answers.
import { useMemo, useRef, useState } from "react";
import { fanAt, isTable, manualLines, type FanStep } from "@rig/core";
import { Doors, PartSheet, SheetCard, useFact, type SheetProps } from "../../components/sheet";
import { useTip } from "../../components/Tip";
import { lastOnly } from "../../heatWords";
import { FromManual, useManualFacts } from "../../manuals/manualFacts";
import { useLoops } from "../../motion";
import { useKept } from "../../nav";
import { useApp, useTemp } from "../../state";
import { useCard } from "../gpu/gpuStage";
import { PlainRows } from "../plainRows";
import { CardFans, CaseFan } from "./FanArt";
import { HeatChart } from "./HeatChart";
import { CoolerAsk, Dust, TooLoud } from "./Upkeep";
import { useFans, type FanUnit } from "./useFans";

const count = (n: number) => n.toLocaleString("en-US");
const NAMED = /rpm|^stopped$|^no fan speeds reported$/i;

export function FansSheet(props: SheetProps) {
  const facts = useManualFacts();
  // Anything else older Rigs say of the fans.
  const more = props.part.specs.filter(([, v]) => !NAMED.test(v));
  return (
    <PartSheet {...props}>
      <div className="lp">
        <Stage />
        <div className="lv-cols">
          <SheetCard title="What runs them" of={["fans"]} after={more.length > 0 && <PlainRows label="More" rows={more.map(([k, v]) => ({ id: `fans.more.${k}`, label: k, text: v }))} />} />
          <Dust />
          <div className="lp-stack"><TooLoud /><CoolerAsk /></div>
        </div>
        {facts && <FromManual lines={manualLines("fans", facts)} manualId={facts.manualId} />}
        <Doors />
      </div>
    </PartSheet>
  );
}

/** On its own, so a new speed each second redraws the fans and nothing under them. */
function Stage() {
  const { units, named } = useFans();
  return units.length > 0 ? <Turning units={units} named={named} /> : null;
}
function Turning({ units, named }: { units: readonly FanUnit[]; named: boolean }) {
  const { pc } = useApp(), temp = useTemp(), tip = useTip(), card = useCard();
  const row = useRef<HTMLDivElement>(null), loops = useLoops(row);
  const [kept, pick] = useKept<string | null>("fans.pick", null), [at, setAt] = useState<number | null>(null);
  const u = units.find((x) => x.id === kept) ?? units.find((x) => x.trouble) ?? units[0], still = lastOnly(pc);
  const then = at !== null && u.heat ? fanAt(u.heat.line, at) : null;
  const choose = (id: string) => { setAt(null); pick(id); };
  // The card's cooler as Rig knows it. Some cards report one speed for all of their fans.
  const drawn = (x: FanUnit) => { const n = Math.max(x.fans.length, card?.shape.fans ?? 0); return Array.from({ length: n }, (_, i) => x.fans[i]?.rpm ?? x.rpm); };
  const wide = units.length > 5;
  return (
    <section className="fans" aria-label={still ? "Fans at the last reading" : "Fans now"}>
      <div ref={row} className={`fan-row${wide ? " is-many" : ""}${still ? " is-still" : ""}`} role="group" aria-label="Fans" onPointerLeave={tip.hide}>
        {units.map((x) => {
          const held = then && x === u && !x.fastest ? then : null, rpm = held?.rpm ?? x.rpm, duty = held ? held.duty : x.duty;
          return (
            <button key={x.id} type="button" className={`fan${x.kind === "card" ? " is-card" : ""}${x.trouble === "stopped" ? " is-look" : ""}`} aria-pressed={x === u} onClick={() => choose(x.id)}
              onPointerEnter={(e) => { if (e.pointerType !== "touch") tip.show(e.currentTarget, { title: x.name, note: x.kind === "pump" ? "Rig's guess, from how it runs. Drawn 20 times slower." : "Drawn 20 times slower than it turns" }); }} onBlur={tip.hide}>
              {x.kind === "card" ? <CardFans loops={loops} rpms={still ? drawn(x).map(() => 0) : drawn(x)} /> : <CaseFan loops={loops} rpm={still ? 0 : rpm} />}
              <span className="fan-says"><b>{rpm ? <>{count(rpm)}<small>rpm</small></> : "Stopped"}</b><span>{x.kind === "card" && x.fans.length === 1 && (card?.shape.fans ?? 1) === 1 ? "Card's fan" : x.name}</span>{duty !== undefined && (duty > 0 || rpm > 0) && <em>set to {duty}%</em>}</span>
            </button>
          );
        })}
      </div>
      {tip.node}
      <div className="fan-more">
        <div className="lp-head"><h2>{u.heat ? `${u.fastest ? "Fastest fan" : u.name}, as the ${u.kind === "card" ? "card" : "processor"} warms` : u.name}</h2>{then && <b>{count(then.rpm)} rpm at {temp(then.temp)}</b>}</div>
        {u.heat && <HeatChart heat={u.heat} name={u.name} now={u.fastest || still || !u.rpm ? undefined : nowOf(u, pc.parts?.[u.heat.heat]?.temp)} at={at} onAt={setAt}
          says={then ? `${count(then.rpm)} rpm at ${temp(then.temp)}` : `${u.rpm ? `${count(u.rpm)} rpm` : "Stopped"} now`} />}
        <Facts u={u} named={named} />
      </div>
    </section>
  );
}
const nowOf = (u: FanUnit, temp: number | undefined): FanStep | undefined => (temp === undefined ? undefined : { temp, rpm: u.rpm, duty: u.duty });

/** What's known of the picked fan, beside its chart. */
function Facts({ u, named }: { u: FanUnit; named: boolean }) {
  const { value } = useFact("fans.list"), f = u.fans[0];
  const line = useMemo(() => (isTable(value) ? value.rows.find((r) => r[0] === f.name) : undefined), [value, f.name]);
  const chip = typeof line?.[1] === "string" ? line[1] : undefined;
  return (
    <PlainRows label={u.name} rows={[
      ...(u.fans.length > 1 ? u.fans.map((x, i) => ({ id: `fan.${x.id}`, label: `Fan ${i + 1}`, text: x.rpm ? `${count(x.rpm)} rpm` : "Stopped" })) : []),
      u.duty !== undefined && { id: "fan.duty", label: "Set to", text: `${u.duty}%`, what: "How hard it's driven, as a share of full speed." },
      u.heat?.game && !u.fastest && { id: "fan.game", label: "In games", text: `${count(u.heat.game.rpm)} rpm` },
      u.heat && !u.fastest && { id: "fan.most", label: "Highest seen", text: `${count(Math.max(u.heat.most, u.rpm))} rpm`, what: "In the last three days of the log." },
      u.kind !== "card" && (f.header ? { id: "fan.header", label: "Header", text: f.header } : named && { id: "fan.header", label: "Header", text: "Board doesn't say" }),
      chip && { id: "fan.chip", label: "Read by", text: chip },
      typeof line?.[2] === "string" && { id: "fan.power", label: "Power shown", text: line[2] },
    ]} />
  );
}
