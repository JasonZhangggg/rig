// The processor's page: its figures, its floor plan with each core lit by its work (FloorPlan.tsx), what it uses of what it
// may, and under them the facts of the place that's picked. Facts come from its sheet (packages/core/src/sheet/fields/cpu.json),
// what runs now from its sensors.
import { useMemo, useRef, useState } from "react";
import { coresIn, dieOf, formatTemp, isTable, kbWords, type CpuNow, type Die, type DieCore, type FactTable, type SensorRow } from "@rig/core";
import { useApp, useTempUnit } from "../../state";
import { cpuHotFrom, lastOnly } from "../../heatWords";
import { Cols, Doors, Figures, HasList, LiveRows, MiniTable, PartSheet, Places, SheetCard, useFact, usePlace, useRowsOf, useSheet, type MiniCell, type Place, type SheetProps, type TableRow } from "../../components/sheet";
import { TempRange } from "../TempRange";
import { Budget } from "./Budget";
import { FloorPlan, useMoves } from "./FloorPlan";
import { useCpuNow } from "./useCpuNow";

const grouped = (n: number, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const number = (v: unknown) => (typeof v === "number" ? v : undefined);
const PLACES = ["cores", "memory", "power", "chip"];

export function CpuSheet(props: SheetProps) {
  const { pc } = useApp();
  const { unit, part } = props;
  const { now, rows } = useCpuNow(part, unit);
  const readings = useMemo(() => (pc.readings ?? []).filter((r) => r.part === "cpu"), [pc.readings]);
  const die = useMemo(() => dieOf(unit, readings), [unit, readings]);
  const place = usePlace("cpu", PLACES), stage = useRef<HTMLDivElement>(null);
  useMoves(stage);
  // It opens on the core with the most to do, and stays on it: a list that changes under your eyes is worse than one a moment old.
  const [picked, pick] = useState<string>(), all = coresIn(die), first = useRef<string>();
  first.current ??= die?.busiest?.label;
  const core = all.find((c) => c.label === picked) ?? all.find((c) => c.label === first.current) ?? all[0];
  const toCore = useRef((label: string) => { pick(label); place.pick("cores"); }).current;
  const last = lastOnly(pc);
  return (
    <PartSheet {...props}>
      <div ref={stage} className={`cpu${last ? " is-last" : ""}`}>
        <Now now={now} die={die} last={last} hot={cpuHotFrom(pc)} />
        {die && <FloorPlan die={die} hot={cpuHotFrom(pc)} last={last} place={place} core={core?.label} onCore={toCore} />}
        <Budget watts={now.watts} sensor={rows.find((r) => r.id === "cpu.power.package")?.reading?.id} held={now.hold?.place === "power"} last={last} />
      </div>
      <Facts die={die} core={core} rows={rows} place={place} part={part} hold={now.hold} />
      <Doors />
    </PartSheet>
  );
}

function Now({ now, die, last, hot }: { now: CpuNow; die: Die | null; last: boolean; hot: number }) {
  const unit = useTempUnit(), boost = useFact("cpu.boostMhz").num, tdp = useFact("cpu.tdp").text, cores = useFact("cpu.cores").text, threads = useFact("cpu.threads").text;
  return (
    <Figures label={last ? "At the last reading" : "Now"} figures={[
      now.temp !== undefined && { name: "Temperature", value: formatTemp(now.temp, unit, { mark: "none" }), unit: unit === "f" ? "°F" : "°C", look: now.temp >= hot },
      now.mhz !== undefined && { name: "Fastest core", value: (now.mhz / 1000).toFixed(2), unit: "GHz", ...(boost ? { of: `of ${(boost / 1000).toFixed(1)} at most` } : {}) },
      now.load !== undefined && { name: "Load", value: Math.round(now.load), unit: "%" },
      now.watts !== undefined && { name: "Power", value: now.watts.toFixed(1), unit: "W", ...(tdp ? { of: `${tdp} base` } : {}) },
      { name: "Cores", value: cores ?? coresIn(die).length, ...(threads ? { of: `${threads} threads` } : {}) },
    ]} />
  );
}

const LIVE = {
  all: ["cpu.load.total", "cpu.load.utility", "cpu.clock.effective", "cpu.clock.average", "cpu.clock.bus"],
  memory: ["cpu.clock.memory", "cpu.clock.uncore", "cpu.clock.fabric", "cpu.power.memory", "cpu.power.soc", "cpu.volt.soc", "cpu.temp.l3", "cpu.temp.soc"],
  power: ["cpu.temp.package", "cpu.temp.max", "cpu.temp.ccd", "cpu.power.package", "cpu.power.ppt", "cpu.power.cores", "cpu.power.platform", "cpu.limits"],
  volts: ["cpu.volt.core", "cpu.amps.tdc", "cpu.amps.edc", "cpu.amps.soc", "cpu.volt.misc", "cpu.power.rest"],
};

function Facts({ die, core, rows, place, part, hold }: { die: Die | null; core?: DieCore; rows: readonly TableRow[]; place: ReturnType<typeof usePlace>; part: SheetProps["part"]; hold: CpuNow["hold"] }) {
  const all = useRowsOf(rows, LIVE.all), memory = useRowsOf(rows, LIVE.memory), power = useRowsOf(rows, LIVE.power), volts = useRowsOf(rows, LIVE.volts);
  const heat = part.temp !== undefined && part.limit ? { ...part, temp: part.temp, limit: part.limit } : null;
  const places: Place[] = [
    { id: "cores", title: "Cores", body: <Cols>{core && <Core core={core} rows={rows} />}<Clocks die={die} rows={rows} /><div className="ps-stack"><Ladder die={die} /><LiveRows title="All cores" rows={all} /></div></Cols> },
    { id: "memory", title: "Caches and memory", body: <Cols><Caches /><SheetCard title="Memory and lanes" of={["cpu.memory", "cpu.pcie"]} words={{ "cpu.memory": { name: "Memory" } }} /><LiveRows title="Right now" rows={memory} /></Cols> },
    { id: "power", title: "Power and heat", ...(hold?.look ? { look: "Heat holds it back" } : {}), body: <Cols>{heat && <TempRange part={heat} id="cpu" />}<Limits /><LiveRows title="Right now" rows={power} /><LiveRows title="Volts and amps" rows={volts} /></Cols> },
    { id: "chip", title: "Chip", body: <Cols><Chip soldered={part.soldered} /><InWindows /><Can /></Cols> },
  ];
  return <Places label="Places in the processor" place={place} places={places} />;
}

/** The picked core: what it does now, and what it has of its own. */
function Core({ core: c, rows }: { core: DieCore; rows: readonly SensorRow[] }) {
  const kinds = useFact("cpu.kinds").value, s = c.sensors;
  const live = useMemo(() => {
    const row = (id: string | undefined, label: string) => rows.flatMap((r) => (id && r.reading?.id === id ? [{ ...r, label }] : []));
    return [...row(s?.clock, "Clock"), ...(s?.load ?? []).flatMap((id, i, all) => row(id, all.length > 1 ? `Thread ${i + 1} busy` : "Busy")), ...row(s?.temp, "Temperature"), ...row(s?.power, "Power")];
  }, [rows, s?.clock, s?.load?.join(), s?.temp, s?.power]); // eslint-disable-line react-hooks/exhaustive-deps
  const kind = c.label.replace(/ \d+$/, ""), own = isTable(kinds) ? kinds.rows.find((r) => r[0] === kind) ?? (kinds.rows.length === 1 ? kinds.rows[0] : undefined) : undefined;
  const at = (name: string) => { const i = isTable(kinds) ? kinds.cols.indexOf(name) : -1; return own && i >= 0 && own[i] != null ? String(own[i]) : undefined; };
  const has = ([["L1 data", at("L1 data")], ["L1 code", at("L1 instruction")], ["L2", c.l2Kb ? kbWords(c.l2Kb) : undefined], ["Threads", c.threads ? String(c.threads) : undefined]] as const).filter(([, v]) => v);
  return (
    <div className="ps-stack cpu-core">
      <LiveRows title={c.label} rows={live} />
      {has.length > 0 && <section className="ps-card" aria-label={`${c.label}'s own`}>{!live.length && <div className="ps-h"><h2>{c.label}</h2></div>}<dl className="ps-rows">{has.map(([name, v]) => <div key={name} className="ps-row"><dt>{name}</dt><dd>{v}</dd></div>)}</dl></section>}
    </div>
  );
}

/** "47x with 1 core, 46x with 2, 45x with 3 to 4" as the most it allows with each number of cores busy, MHz. */
function ladderOf(text: string | undefined, bus: number): number[] {
  const out: number[] = [];
  for (const m of (text ?? "").matchAll(/(\d+)x with (\d+)(?: to (\d+))?/g)) for (let n = Number(m[2]); n <= Number(m[3] ?? m[2]); n++) out[n - 1] = Number(m[1]) * bus;
  return out.length && Array.from(out).every(Boolean) ? out : [];
}
/** From here a core counts as in use. */
const IN_USE = 25;
function Ladder({ die }: { die: Die | null }) {
  const ratios = useFact("cpu.turboRatios"), bus = useFact("cpu.busMhz").num ?? 100, steps = useMemo(() => ladderOf(ratios.text, bus), [ratios.text, bus]);
  if (!steps.length) return <SheetCard title="Boost by cores in use" of={["cpu.turboRatios"]} />;
  const busy = Math.max(1, coresIn(die).filter((c) => (c.load ?? 0) >= IN_USE).length), on = Math.min(steps.length, busy);
  // The bars start a step under the lowest one: the steps are what's worth seeing.
  const top = Math.max(...steps), foot = Math.min(...steps) - 5 * bus;
  return (
    <SheetCard title="Boost by cores in use" note="GHz" of={["cpu.turboRatios"]} drawn={["cpu.turboRatios"]} always>
      <div className="cpu-ladder" data-fact="cpu.turboRatios"><span className="sr-only">{ratios.text}</span>
        <ol aria-hidden="true">{steps.map((mhz, i) => <li key={i} className={i + 1 === on ? "is-on" : undefined}>{steps.length <= 12 || i === 0 || steps[i - 1] !== mhz ? (mhz / 1000).toFixed(1) : ""}<i style={{ height: `${((mhz - foot) / (top - foot)) * 64}px` }} />{steps.length <= 12 || i % 2 === 0 ? i + 1 : ""}</li>)}</ol>
      </div>
    </SheetCard>
  );
}

/** Base, boost and now for each kind of core, then how it picks them. */
function Clocks({ die, rows: sensors }: { die: Die | null; rows: readonly SensorRow[] }) {
  const base = useFact("cpu.baseMhz").num, boost = useFact("cpu.boostMhz").num, bus = useFact("cpu.busMhz").num;
  const table = useFact("cpu.kinds").value, off = !!useFact("cpu.boostState").text?.startsWith("Off");
  const mhz = (v: number | undefined): string | null => (v === undefined ? null : grouped(v));
  const now = (kind: string) => {
    const on = coresIn(die).flatMap((c) => (c.mhz && (kind === "" || c.label.startsWith(`${kind} `)) ? [c.mhz] : []));
    return on.length ? Math.max(...on) : undefined;
  };
  const kinds = isTable(table) && table.rows.length > 1 ? table.rows.map(([kind, , , b, m]) => ({ kind: String(kind), base: number(b), boost: number(m) })) : [];
  // The published figures are the fast cores' own, where the chip doesn't give them itself.
  const rows = kinds.length ? kinds.map((k, i) => [`${k.kind}s`, mhz(k.base ?? (i ? undefined : base)), mhz(k.boost ?? (i ? undefined : boost)), mhz(now(k.kind))]) : [["Fastest core", mhz(base), mhz(boost), mhz(now(""))]];
  const busNow = sensors.find((r) => r.id === "cpu.clock.bus")?.reading?.value;
  const ids = ["cpu.baseMhz", "cpu.boostMhz"], fact = (i: number) => ({ 1: ids[0], 2: ids[1] })[i];
  return (
    <SheetCard title="Clocks" note="MHz" of={["cpu.baseMhz", "cpu.boostMhz", "cpu.busMhz", "cpu.multiplier", "cpu.boostState", "cpu.speedShift", "cpu.bestCores"]} drawn={[...ids, "cpu.busMhz"]}
      words={{ "cpu.multiplier": { name: "Multiplier" }, "cpu.boostState": { look: off }, "cpu.speedShift": { name: "Picks its own" } }}>
      <MiniTable label="Clocks, MHz" cols={[{ name: "" }, { name: "Base" }, { name: "Boost" }, { name: "Now", now: true }]}
        rows={[
          ...rows.map((r, k) => ({ key: String(r[0]), cells: r.map((c, i): MiniCell | null => (c === null ? null : { text: c, ...(k === 0 && fact(i) ? { fact: fact(i) } : {}) })) })),
          ...(bus !== undefined ? [{ key: "bus", cells: ["Bus", { text: grouped(bus, 1), fact: "cpu.busMhz" }, null, busNow ? grouped(busNow, 1) : null] }] : []),
        ]} />
    </SheetCard>
  );
}

function Limits() {
  const tau = useFact("cpu.tau").text, pl1 = useFact("cpu.pl1").value;
  return (
    <SheetCard title="Limits" of={["cpu.pl1", "cpu.pl2", "cpu.tau", "cpu.powerLock", "cpu.pl4", "cpu.ppt", "cpu.tdc", "cpu.edc", "cpu.tjmax", "cpu.tjOffset"]} drawn={tau && pl1 !== undefined ? ["cpu.tau"] : []}
      words={{
        "cpu.pl1": { name: "Long limit (PL1)", ...(tau ? { note: tau, noteId: "cpu.tau" } : {}) }, "cpu.pl2": { name: "Short limit (PL2)" },
        "cpu.ppt": { name: "Socket limit (PPT)" }, "cpu.tdc": { name: "Long current (TDC)" }, "cpu.edc": { name: "Peak current (EDC)" }, "cpu.tjmax": { name: "Heat limit" },
      }} />
  );
}

const col = (t: FactTable, name: string) => t.cols.indexOf(name);
/** "8 × 48 KB, 12 ways", a row for each cache of each kind of core. */
function Caches() {
  const t = useFact("cpu.caches").value;
  if (!isTable(t)) return <SheetCard title="Caches" of={["cpu.caches"]} />;
  const [name, kind, count, kb, ways, line, share] = ["Cache", "Cores", "Count", "KB", "Ways", "Line bytes", "Shared by"].map((c) => col(t, c));
  const lines = new Set(t.rows.map((r) => r[line]));
  const rows = t.rows.map((r, i) => {
    const whose = r[kind] ? `, ${String(r[kind]).replace(/ ?-?cores?$/i, "").replace("-", "")}` : "", n = number(r[count]) ?? 1;
    return { key: String(i), cells: [`${r[name]}${whose}`, `${n > 1 ? `${n} × ` : ""}${kbWords(Number(r[kb]))}`, String(r[ways] || "Full"), String(r[share])] };
  });
  return (
    <SheetCard title="Caches" note={lines.size === 1 ? `${[...lines][0]} bytes a line` : undefined} of={["cpu.caches"]} drawn={["cpu.caches"]}>
      <div data-fact="cpu.caches"><MiniTable label="Caches" cols={[{ name: "", width: "29%" }, { name: "Size" }, { name: "Ways", width: "16%" }, { name: "Shared by", width: "26%" }]} rows={rows} /></div>
    </SheetCard>
  );
}

/** What it is: the few facts people check it by. The name is the page's own title. */
function Chip({ soldered }: { soldered?: boolean }) {
  const { rows } = useSheet();
  const revision = useFact("cpu.revision").text, turbo = useFact("cpu.maxTurboPower").text, [family, model, stepping] = [useFact("cpu.extFamily").text, useFact("cpu.extModel").text, useFact("cpu.stepping").text];
  const vmin = rows.get("cpu.vminFix");
  // A fix that's missing is a warning, so it's on the page though the rest of its group is behind a press.
  const missing = typeof vmin?.value === "string" && vmin.value.startsWith("Missing");
  return (
    <SheetCard title="Chip" note={soldered ? "Soldered to the board" : undefined} drawn={turbo ? ["cpu.maxTurboPower"] : []}
      of={[...(missing ? ["cpu.vminFix"] : []), "cpu.codeName", "cpu.socket", "cpu.process", "cpu.tdp", "cpu.maxTurboPower", "cpu.released", "cpu.signature", "cpu.microcode", "cpu.unlocked"]}
      words={{
        "cpu.vminFix": { name: "Vmin fix", look: true },
        "cpu.codeName": { note: revision },
        "cpu.tdp": { name: "Base power", ...(turbo ? { note: `${turbo} turbo`, noteId: "cpu.maxTurboPower" } : {}) },
        "cpu.signature": { ...(family && model && stepping ? { note: `${family} / ${model} / ${stepping}` } : {}) },
      }} />
  );
}

/** How Windows sees it: its cores and threads, and what it runs on them. */
function InWindows() {
  const threads = useFact("cpu.threads").text, amd = /\bAMD\b/i.test(useSheet().unit.name);
  return (
    <SheetCard title="In Windows" of={["cpu.cores", "cpu.threads", "cpu.coreKinds", "cpu.smt", "cpu.virtualization", "cpu.npu"]} drawn={threads ? ["cpu.threads"] : []}
      words={{ "cpu.cores": threads ? { note: `${threads} threads`, noteId: "cpu.threads" } : {}, "cpu.smt": { name: amd ? "SMT" : "Hyper-Threading" } }} />
  );
}

/** The kinds of work people look for by name; a feature of the other maker's isn't listed for this one. */
const LOOKED_FOR = ["SSE4.2", "AVX", "AVX2", "FMA3", "AVX-512F", "AVX-VNNI", "AVX10", "AMX-TILE", "AES-NI", "SHA", "BMI2", "APX"];
const SHORT: Record<string, string> = { "AVX-512F": "AVX-512", "AMX-TILE": "AMX", "AES-NI": "AES" };
function Can() {
  const t = useFact("cpu.features").value, level = useFact("cpu.level"), wide = useFact("cpu.avx512");
  const items = isTable(t) ? LOOKED_FOR.flatMap((f) => { const r = t.rows.find((x) => x[col(t, "Feature")] === f); return r ? [{ key: f, has: r[col(t, "Here")] === "Yes", text: SHORT[f] ?? f }] : []; }) : [];
  // A "No" is the dash in the list; the kinds of AVX-512 a processor has are worth a row.
  const drawn = ["cpu.level", ...(items.length ? ["cpu.apx", ...(wide.value === "No" ? ["cpu.avx512"] : [])] : [])];
  return (
    <SheetCard title="It can run" note={level.text && <span data-fact="cpu.level">{level.text}</span>} of={["cpu.level", "cpu.instructions", "cpu.avx512", "cpu.apx"]} drawn={drawn}
      words={{ "cpu.avx512": { name: "AVX-512 kinds" } }}>
      {items.length > 0 && <HasList label="What it can run" items={items.map((i) => ({ ...i, ...(i.key === "APX" ? { fact: "cpu.apx" } : i.key === "AVX-512F" ? { fact: "cpu.avx512" } : {}) }))} />}
    </SheetCard>
  );
}
