// The fans' page: every fan on a line with what it answers and how far it goes, and under them the picked one's curve. How
// fast each turns now is on Performance: here only a dot on the curve says where it stands.
import { useMemo, useState } from "react";
import { fanAt, isTable, manualLines, type FanNow, type FanStep } from "@rig/core";
import { Doors, MiniTable, NowKey, PartSheet, RowPick, SheetCard, useFact, type MiniRow, type SheetProps } from "../../components/sheet";
import { lastOnly } from "../../heatWords";
import { FromManual, useManualFacts } from "../../manuals/manualFacts";
import { useKept } from "../../nav";
import { useApp, useTemp } from "../../state";
import { PlainRows } from "../plainRows";
import { StateWord } from "../drives/lines";
import { HeatChart } from "./HeatChart";
import { CoolerAsk, Dust, TooLoud } from "./Upkeep";
import { useFans, type FanUnit } from "./useFans";

const count = (n: number) => Math.round(n).toLocaleString("en-US");
const NAMED = /rpm|^stopped$|^no fan speeds reported$/i;

export function FansSheet(props: SheetProps) {
  const facts = useManualFacts();
  // Anything else older Rigs say of the fans.
  const more = props.part.specs.filter(([, v]) => !NAMED.test(v));
  return (
    <PartSheet {...props}>
      <div className="lp">
        <Fans />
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

/** How much faster it has to run hot than cool to say it follows the heat, and not that it holds one speed. */
const RISES = 1.1;
/** What its speed was seen to rise with, from the log. Undefined without one of its own. */
function risesWith(u: FanUnit): string | undefined {
  if (!u.heat || u.fastest) return undefined;
  const { line, heat } = u.heat;
  return line[line.length - 1].rpm > line[0].rpm * RISES ? (heat === "gpu" ? "Graphics card" : "Processor") : "Holds its speed";
}

/** On its own, so a new speed each second redraws the fans and nothing under them. */
function Fans() {
  const { units, named } = useFans();
  return units.length > 0 ? <Table units={units} named={named} /> : null;
}
function Table({ units, named }: { units: readonly FanUnit[]; named: boolean }) {
  const { pc } = useApp(), temp = useTemp();
  const [kept, pick] = useKept<string | null>("fans.pick", null), [at, setAt] = useState<number | null>(null);
  const u = units.find((x) => x.id === kept) ?? units.find((x) => x.trouble) ?? units[0], line = u.heat?.line;
  const then = at !== null && line ? fanAt(line, at) : null;
  const row = (x: FanUnit, f: FanNow): MiniRow => {
    // What the log saw of this fan itself: the card's fans share one line, and another fan's stands in only for the curve.
    const own = x.fastest || x.fans.length > 1 ? undefined : x.heat, seen = (rpm: number | undefined) => (rpm === undefined ? null : rpm ? { text: <>{count(rpm)} <small>rpm</small></> } : "Stopped");
    const name = x.kind === "card" ? (x.fans.length > 1 ? `Card's fan ${x.fans.indexOf(f) + 1}` : "Card's fan") : x.name;
    return { key: f.id, on: x === u, cells: [
      { text: <><RowPick on={x === u} aria-label={name} onClick={() => { setAt(null); pick(x.id); }}>{name}</RowPick>{x.trouble ? <StateWord s={{ text: x.trouble === "stopped" ? "Stopped, the others turn" : "Ignores its setting", tone: "look" }} /> : x.kind === "pump" ? <StateWord s={{ text: "Rig's guess, from how it runs" }} /> : f.header && f.header !== name && <StateWord s={{ text: f.header }} />}</> },
      risesWith(x) ?? null, seen(own?.least), seen(own?.most),
    ] };
  };
  const rows = units.flatMap((x) => x.fans.map((f) => row(x, f))), has = [0, 1, 2, 3].map((k) => !k || rows.some((r) => r.cells[k] !== null));
  const ends = line && `${count(line[0].rpm)} rpm at ${temp(line[0].temp)}, ${count(line[line.length - 1].rpm)} rpm at ${temp(line[line.length - 1].temp)}`;
  const now = u.heat && !u.fastest && !lastOnly(pc) && u.rpm ? nowOf(u, pc.parts?.[u.heat.heat]?.temp) : undefined;
  return (
    <section className="fans" aria-label="Fans">
      <MiniTable label="Fans" stack cols={[{ name: "Fan", width: "34%" }, { name: "Speeds up with" }, { name: "Slowest seen" }, { name: "Fastest seen" }].filter((_, k) => has[k])} rows={rows.map((r) => ({ ...r, cells: r.cells.filter((_, k) => has[k]) }))} />
      <div className="fan-more">
        <div className="lp-head"><h2>{u.heat ? `${u.fastest ? "Fastest fan" : u.name}, as the ${u.kind === "card" ? "card" : "processor"} warms` : u.name}</h2>{then ? <b>{count(then.rpm)} rpm at {temp(then.temp)}</b> : now && <NowKey>{`${count(now.rpm)} rpm at ${temp(now.temp)}`}</NowKey>}</div>
        {u.heat && <HeatChart heat={u.heat} name={u.name} now={now} at={at} onAt={setAt} says={then ? `${count(then.rpm)} rpm at ${temp(then.temp)}` : ends!} />}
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
      u.heat?.game && !u.fastest && { id: "fan.game", label: "In games", text: `${count(u.heat.game.rpm)} rpm` },
      u.kind !== "card" && !f.header && named && { id: "fan.header", label: "Header", text: "Board doesn't say" },
      chip && { id: "fan.chip", label: "Read by", text: chip },
      typeof line?.[2] === "string" && { id: "fan.power", label: "Power shown", text: line[2] },
    ]} />
  );
}
