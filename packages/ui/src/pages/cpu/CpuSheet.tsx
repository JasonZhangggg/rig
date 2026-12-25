// The processor's page: its clock now over the boost it allows by cores in use, then each core, its limits, and the rest of
// what's known of it. Facts come from its sheet (packages/core/src/sheet/fields/cpu.json), what runs now from its sensors.
import { useMemo, type ReactNode } from "react";
import { coresBusy, coresNow, inUse, slowsAt, formatTemp, isTable, kbWords, turboSteps, type CoreNow, type CpuNow, type FactTable } from "@rig/core";
import { useApp, useTempText, useTempUnit } from "../../state";
import { cpuHotFrom, lastOnly } from "../../heatWords";
import { Doors, Figures, HasList, LiveRows, MiniTable, PartSheet, SheetCard, Stack, Stacks, useFact, useFigure, useRowsOf, useSheet, type MiniCell, type SheetProps, type TableRow } from "../../components/sheet";
import { useCpuNow } from "./useCpuNow";

const number = (v: unknown) => (typeof v === "number" ? v : undefined);
const ghz = (mhz: number) => (mhz / 1000).toFixed(2), short = (mhz: number) => Number((mhz / 1000).toFixed(2));
/** The steps it allows by how many cores are busy, as this PC has them set. Empty on the processors without. */
function useSteps() {
  const text = useFigure("cpu.turboRatios").text, bus = useFact("cpu.busMhz").num ?? 100;
  return { text, steps: useMemo(() => turboSteps(text, bus), [text, bus]) };
}
/** Said in place of its table on the processors that have none. */
const SAID = ["cpu.turboRatios"];

export function CpuSheet(props: SheetProps) {
  const { pc } = useApp();
  const { unit, part } = props;
  const { now, rows } = useCpuNow(part, unit);
  const cores = useMemo(() => coresNow(unit, (pc.readings ?? []).filter((r) => r.part === "cpu")), [unit, pc.readings]);
  const live = useRowsOf(rows, LIVE);
  return (
    <PartSheet {...props} said={SAID}>
      <div className={`lv-flat${lastOnly(pc) ? " is-last" : ""}`}>
        <Now now={now} last={lastOnly(pc)} hot={cpuHotFrom(pc)} />
        <Boost cores={cores} now={now.mhz} />
        <div className="lv-two"><Cores cores={cores} hot={cpuHotFrom(pc)} /><Limits now={now} rows={rows} /></div>
        <Stacks>
          <Stack><Clocks /><InWindows /></Stack>
          <Stack><Caches /><SheetCard title="Memory and lanes" of={["cpu.memory", "cpu.pcie"]} /><LiveRows title="Other readings" rows={live} /></Stack>
          <Stack><Chip soldered={part.soldered} /><Can /></Stack>
        </Stacks>
      </div>
      <Doors />
    </PartSheet>
  );
}

const LIVE = ["cpu.temp.ccd", "cpu.volt.core", "cpu.power.cores", "cpu.power.soc", "cpu.clock.bus", "cpu.clock.memory", "cpu.clock.uncore", "cpu.clock.fabric"];

function Now({ now, last, hot }: { now: CpuNow; last: boolean; hot: number }) {
  const unit = useTempUnit(), top = useSteps().steps[0]?.mhz, boost = useFigure("cpu.boostMhz").num, tj = slowsAt(useSheet().unit), pl1 = useFigure("cpu.pl1").num, ppt = useFigure("cpu.ppt").num, tdp = useFigure("cpu.tdp").num;
  const watts = pl1 !== undefined ? `of ${pl1} W long limit` : ppt !== undefined ? `of ${ppt} W limit` : tdp !== undefined ? `${tdp} W base` : undefined;
  return (
    <Figures label={last ? "At the last reading" : "Now"} figures={[
      now.mhz !== undefined && { name: now.average ? "Clock now" : "Fastest core now", value: ghz(now.mhz), unit: "GHz", ...(top ? { of: `of ${short(top)} GHz at most` } : boost ? { of: `${short(boost)} GHz rated boost` } : {}) },
      now.temp !== undefined && { name: "Temperature", value: formatTemp(now.temp, unit, { mark: "none" }), unit: unit === "f" ? "°F" : "°C", look: now.temp >= hot, ...(tj !== undefined ? { of: `of ${formatTemp(tj, unit)} limit` } : {}) },
      now.load !== undefined && { name: "Load", value: Math.round(now.load), unit: "%" },
      now.watts !== undefined && { name: "Power", value: now.watts.toFixed(1), unit: "W", ...(watts ? { of: watts } : {}) },
    ]} />
  );
}

const Col = ({ children, now }: { children: ReactNode; now: boolean }) => (now ? <>{children}<span className="sr-only"> busy now</span></> : <>{children}</>);

/** The clock it allows with each number of cores busy, with the number busy now marked and what it runs at under it. */
function Boost({ cores, now }: { cores: readonly CoreNow[]; now?: number }) {
  const { rows, coming } = useSheet();
  const { text, steps } = useSteps();
  if (!steps.length) return <ByKind cores={cores} now={now} why={coming ? undefined : rows.get("cpu.turboRatios")?.say ?? text} />;
  const busy = coresBusy(cores), at = cores.filter(inUse).flatMap((c) => c.mhz ?? []), runs = at.length ? at.reduce((a, b) => a + b, 0) / at.length : now, on = busy === undefined ? undefined : Math.min(steps.length, busy);
  const row = (name: string, of: (s: (typeof steps)[number]) => string) => ({ key: name, cells: [name, ...steps.map(of)] });
  return (
    <SheetCard title="Boost by cores in use" note="GHz" of={["cpu.turboRatios"]} drawn={["cpu.turboRatios"]} always>
      <div className="cpu-boost" data-fact="cpu.turboRatios"><span className="sr-only">{text}</span>
        <MiniTable label="Boost by cores in use, GHz" cols={[{ name: "Cores in use" }, ...steps.map((s) => ({ name: <Col now={s.cores === on}>{s.cores}</Col>, now: s.cores === on }))]}
          rows={[row("Allowed", (s) => ghz(s.mhz)), ...(runs !== undefined && on !== undefined ? [row("Busy cores now", (s) => (s.cores === on ? ghz(runs) : ""))] : []), row("Multiplier", (s) => `${s.times}x`)]} />
      </div>
    </SheetCard>
  );
}

/** Where the boost isn't a step for each number of cores: base, boost and now for each kind of core, and why. */
function ByKind({ cores, now, why }: { cores: readonly CoreNow[]; now?: number; why?: string }) {
  const base = useFigure("cpu.baseMhz").num, boost = useFigure("cpu.boostMhz").num, table = useFact("cpu.kinds").value;
  const runs = (kind: string) => { const at = cores.flatMap((c) => (c.kind === kind && c.mhz ? [c.mhz] : [])); return at.length ? at.reduce((a, b) => a + b, 0) / at.length : undefined; };
  const listed = isTable(table) ? table.rows.map(([kind, n, , b, m]) => ({ kind: String(kind), n: number(n), base: number(b), boost: number(m) })) : [];
  const kinds = listed.length ? listed : cores.length ? [{ kind: "Core", n: cores.length, base: undefined, boost: undefined }] : [];
  const cell = (v: number | undefined) => (v === undefined ? null : ghz(v));
  if (!kinds.length) return null;
  return (
    <SheetCard title="Boost" note="GHz" of={["cpu.turboRatios"]} drawn={["cpu.turboRatios"]} always>
      <div className="cpu-boost">
        <MiniTable label="Boost by kind of core, GHz" cols={[{ name: "" }, { name: "Cores" }, { name: "Base" }, { name: "Boost" }, { name: "Now", now: true }]}
          // The published figures are the fast cores' own, where the chip doesn't give them itself.
          rows={kinds.map((k, i) => ({ key: k.kind, cells: [kinds.length > 1 ? `${k.kind}s` : "Every core", k.n === undefined ? null : String(k.n), cell(k.base ?? (i ? undefined : base)), cell(k.boost ?? (i ? undefined : boost)), cell(kinds.length > 1 ? runs(k.kind) : now)] }))} />
      </div>
      {why && <p className="ps-note" data-fact="cpu.turboRatios">Boost by cores in use: {why.replace(/^(On|This|The)\b/, (w) => w.toLowerCase())}</p>}
    </SheetCard>
  );
}

/** Past this many cores the list stands in two columns, then in three over the whole page. */
const TWO = 10, MANY = 32;
/** Every core now: its clock, how busy it is, its heat and its watts, each where the processor reads it. */
function Cores({ cores, hot }: { cores: readonly CoreNow[]; hot: number }) {
  const unit = useTempUnit(), has = (f: "mhz" | "load" | "temp" | "watts") => cores.some((c) => c[f] !== undefined);
  const cols: { name: string; cell: (c: CoreNow) => MiniCell | null }[] = [
    ...(has("mhz") ? [{ name: "GHz", cell: (c: CoreNow) => (c.mhz === undefined ? null : { text: ghz(c.mhz) }) }] : []),
    ...(has("load") ? [{ name: "Load", cell: (c: CoreNow) => (c.load === undefined ? null : { text: <span className="cpu-load"><i><i style={{ width: `${c.load}%` }} /></i>{c.load}%</span> }) }] : []),
    ...(has("temp") ? [{ name: unit === "f" ? "°F" : "°C", cell: (c: CoreNow) => (c.temp === undefined ? null : { text: formatTemp(c.temp, unit, { mark: "none" }), look: c.temp >= hot }) }] : []),
    ...(has("watts") ? [{ name: "W", cell: (c: CoreNow) => (c.watts === undefined ? null : { text: c.watts.toFixed(1) }) }] : []),
  ];
  if (!cols.length) return null;
  const n = cores.length > MANY ? 3 : cores.length > TWO ? 2 : 1, tall = Math.ceil(cores.length / n);
  return (
    <SheetCard title="Cores now" of={[]} always className={`cpu-cores${n > 2 ? " is-many" : n > 1 ? " is-two" : ""}`}>
      <div style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {Array.from({ length: n }, (_, k) => <MiniTable key={k} label={n > 1 ? `Cores now, ${k + 1} of ${n}` : "Cores now"} cols={[{ name: "" }, ...cols.map(({ name }) => ({ name }))]} rows={cores.slice(k * tall, (k + 1) * tall).map((c) => ({ key: c.label, cells: [c.label, ...cols.map((x) => x.cell(c))] }))} />)}
      </div>
    </SheetCard>
  );
}

/** What it may use and how hot it may get, against what it uses now. */
function Limits({ now, rows }: { now: CpuNow; rows: readonly TableRow[] }) {
  const inUnit = useTempText(), temp = useTempUnit(), tau = useFigure("cpu.tau").text;
  const [pl1, pl2, ppt, tdc, edc, tj] = [useFigure("cpu.pl1"), useFigure("cpu.pl2"), useFigure("cpu.ppt"), useFigure("cpu.tdc"), useFigure("cpu.edc"), useFigure("cpu.tjmax")];
  const read = (id: string, unit: string) => { const v = rows.find((r) => r.id === id)?.reading?.value; return v == null ? undefined : `${v.toFixed(1)} ${unit}`; };
  const watts = now.watts === undefined ? undefined : `${now.watts.toFixed(1)} W`;
  const slows = slowsAt(useSheet().unit), lower = slows !== undefined && slows < (tj.num ?? 0) ? { ...tj, text: formatTemp(slows, "c"), said: `from ${inUnit(tj.text!)}` } : tj;
  const lines = ([
    ["cpu.pl1", tau ? `Long (PL1), ${tau}` : "Long (PL1)", pl1, watts], ["cpu.pl2", "Short (PL2)", pl2, watts], ["cpu.ppt", "Socket (PPT)", ppt, read("cpu.power.ppt", "W") ?? watts],
    ["cpu.tdc", "Long current (TDC)", tdc, read("cpu.amps.tdc", "A")], ["cpu.edc", "Peak current (EDC)", edc, read("cpu.amps.edc", "A")],
    ["cpu.tjmax", "Heat", lower, now.temp === undefined ? undefined : formatTemp(now.temp, temp)],
  ] as const).filter(([, , limit]) => limit.text !== undefined);
  const withTau = !!tau && pl1.text !== undefined;
  return (
    <SheetCard title="Limits" of={["cpu.pl1", "cpu.pl2", "cpu.tau", "cpu.ppt", "cpu.tdc", "cpu.edc", "cpu.tjmax", "cpu.tjOffset", "cpu.pl4", "cpu.powerLock"]} drawn={[...lines.map(([id]) => id), ...(withTau ? ["cpu.tau"] : [])]}>
      {lines.length > 0 && <MiniTable label="Limits" cols={[{ name: "", width: "50%" }, { name: "Now", now: true }, { name: "Limit" }]}
        rows={lines.map(([id, name, limit, at]) => ({ key: id, cells: [{ text: name, ...(id === "cpu.pl1" && withTau ? { fact: "cpu.tau" } : {}) }, at ?? null, { text: <>{inUnit(limit.text!)}{limit.said && <small> {limit.said}</small>}</>, fact: id }] }))} />}
    </SheetCard>
  );
}

/** What it's made to run at, and how it picks. */
function Clocks() {
  const off = !!useFact("cpu.boostState").text?.startsWith("Off");
  return <SheetCard title="Clocks" of={["cpu.baseMhz", "cpu.boostMhz", "cpu.multiplier", "cpu.busMhz", "cpu.boostState", "cpu.speedShift", "cpu.bestCores"]} words={{ "cpu.boostState": { look: off }, "cpu.speedShift": { name: "Picks its own" } }} />;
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
  const revision = useFigure("cpu.revision").text, turbo = useFigure("cpu.maxTurboPower").text, [family, model, stepping] = [useFact("cpu.extFamily").text, useFact("cpu.extModel").text, useFact("cpu.stepping").text];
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
