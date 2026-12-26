// The processor's page: the facts people look for first, the boost it allows by cores in use, its limits, and the rest of
// what's known of it, from its sheet (packages/core/src/sheet/fields/cpu.json). What it does now is on Performance. Its
// sensors only mark which of these applies right now.
import { useMemo } from "react";
import { coresBusy, coresNow, cpuOverclock, slowsAt, formatTemp, isTable, kbWords, limitOf, turboSteps, type FactTable, type FigureId } from "@rig/core";
import { useApp, useTempText } from "../../state";
import { lastOnly } from "../../heatWords";
import { Doors, Figures, HasList, MiniTable, NowKey, PartSheet, SheetCard, Stack, Stacks, useFact, useFigure, useSheet, useSteady, type SheetProps } from "../../components/sheet";
import { Stock } from "../simple/pieces";
import { useCpuNow } from "./useCpuNow";

const number = (v: unknown) => (typeof v === "number" ? v : undefined);
const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
/** The steps it allows by how many cores are busy, as this PC has them set, and the first one's stock value where it's set past that. Empty on the processors without. */
function useSteps() {
  const { unit } = useSheet(), text = useFigure("cpu.turboRatios").text, bus = useFact("cpu.busMhz").num ?? 100;
  return useMemo(() => { const steps = turboSteps(text, bus); return { text, steps, over: cpuOverclock(unit, steps) }; }, [unit, text, bus]);
}
/** The highest clock it's set to, and the facts that says. */
function useBoost(): { mhz?: number; one?: boolean; says: FigureId[] } {
  const { steps, over } = useSteps(), rated = useFigure("cpu.boostMhz").num, top = steps[0]?.mhz;
  return { mhz: top ?? rated, one: top !== undefined, says: rated !== undefined && (rated === (top ?? rated) || rated === over?.stock) ? ["cpu.boostMhz"] : [] };
}
/** Each kind of core has clocks of its own, in a table that says why there's none by cores in use. */
const SAID = ["cpu.turboRatios"], kindsOf = (v: unknown) => (isTable(v) && v.rows.length > 1 ? v.rows : null);

export function CpuSheet(props: SheetProps) {
  const { unit, part } = props, on = useBusy(props), at = useHeld(props);
  return (
    <PartSheet {...props} said={kindsOf(unit.facts["cpu.kinds"]) ? SAID : undefined}>
      <div className="lv-flat">
        <Figs />
        <Boost on={on} />
        <Stacks>
          <Stack><Limits at={at} first={on === undefined} listed={part.limit} /><Clocks /><InWindows /></Stack>
          <Stack><Caches /><SheetCard title="Memory and lanes" of={["cpu.memory", "cpu.pcie"]} /></Stack>
          <Stack><Chip soldered={part.soldered} /><Can /></Stack>
        </Stacks>
      </div>
      <Doors />
    </PartSheet>
  );
}

/** How many of its cores are busy, held steady. Undefined once readings stop. */
function useBusy({ unit }: SheetProps): number | undefined {
  const { pc } = useApp(), busy = useMemo(() => coresBusy(coresNow(unit, (pc.readings ?? []).filter((r) => r.part === "cpu"))), [unit, pc.readings]), on = useSteady(busy, pc.readings);
  return lastOnly(pc) ? undefined : on;
}
/** The limit that holds it back right now, held steady: its heat's, or the lowest its watts stand at. */
function useHeld({ part, unit }: SheetProps): string | undefined {
  const { pc } = useApp(), { now } = useCpuNow(part, unit), watts = now.watts, hold = now.hold?.place;
  const at = useSteady(hold === "heat" ? "cpu.tjmax" : hold === "power" && watts !== undefined ? (["cpu.pl1", "cpu.ppt", "cpu.pl2"] as const).find((id) => { const w = limitOf(unit, id); return w !== undefined && watts <= w * 1.05 && watts >= w * 0.9; }) : undefined, pc.readings);
  return lastOnly(pc) ? undefined : at;
}

/** What people look for first. */
function Figs() {
  const { over } = useSteps(), boost = useBoost(), cores = useFact("cpu.cores").text, threads = useFact("cpu.threads").text, base = useFigure("cpu.baseMhz"), tdp = useFigure("cpu.tdp"), socket = useFigure("cpu.socket");
  return (
    <Figures label="The processor" figures={[
      !!cores && { name: "Cores", value: cores, of: threads && `${threads} threads`, fact: `cpu.cores${threads ? " cpu.threads" : ""}` },
      base.num !== undefined && { name: "Base clock", value: ghz(base.num), unit: "GHz", of: base.said, fact: "cpu.baseMhz" },
      boost.mhz !== undefined && { name: "Boost clock", value: <>{over && <Stock was={ghz(over.stock)} />}{ghz(boost.mhz)}</>, unit: "GHz", of: over ? <>{over.times > over.stockTimes && <Stock was={`${over.stockTimes}x`} />}{over.times}x, overclocked</> : boost.one ? "1 core busy" : "rated", fact: boost.says.join(" ") || undefined },
      !!tdp.text && { name: "Base power", value: tdp.text.replace(/ W$/, ""), unit: / W$/.test(tdp.text) ? "W" : undefined, of: tdp.said, fact: "cpu.tdp" },
      !!socket.text && { name: "Socket", value: socket.text, of: socket.said, fact: "cpu.socket" },
    ]} />
  );
}

/** The clock it allows with each number of cores busy, with the number busy now marked. */
function Boost({ on: busy }: { on?: number }) {
  const { rows, coming } = useSheet();
  const { text, steps, over } = useSteps();
  if (!steps.length) return <ByKind why={coming ? undefined : rows.get("cpu.turboRatios")?.say ?? text} />;
  const on = busy === undefined ? undefined : Math.min(steps.length, busy);
  return (
    <SheetCard title="Boost by cores in use" note={<>{on !== undefined && <NowKey>{`${on} ${Number(on) === 1 ? "core" : "cores"} busy`}</NowKey>}<span>GHz</span></>} of={["cpu.turboRatios"]} drawn={["cpu.turboRatios"]} always>
      <div className="cpu-boost" data-fact="cpu.turboRatios"><span className="sr-only">{text}</span>
        <MiniTable label="Boost by cores in use, GHz" nowWords="busy" cols={[{ name: "Cores in use" }, ...steps.map((s) => ({ name: s.cores, now: s.cores === on }))]}
          rows={[
            { key: "allowed", cells: ["Allowed", ...steps.map((s, i) => ({ text: i === 0 && over ? <><Stock was={ghz(over.stock)} />{ghz(s.mhz)}</> : ghz(s.mhz) }))] },
            { key: "times", cells: ["Multiplier", ...steps.map((s, i) => ({ text: i === 0 && over && over.times > over.stockTimes ? <><Stock was={`${over.stockTimes}x`} />{s.times}x</> : `${s.times}x` }))] },
          ]} />
      </div>
    </SheetCard>
  );
}

/** Where the boost isn't a step for each number of cores: base and boost for each kind of core, and why. */
function ByKind({ why }: { why?: string }) {
  const base = useFigure("cpu.baseMhz").num, boost = useFigure("cpu.boostMhz").num, table = useFact("cpu.kinds").value;
  const kinds = kindsOf(table)?.map(([kind, n, , b, m]) => ({ kind: String(kind), n: number(n), base: number(b), boost: number(m) }));
  const cell = (v: number | undefined) => (v === undefined ? null : ghz(v));
  // One kind of core has its clocks in the figures.
  if (!kinds) return null;
  return (
    <SheetCard title="Boost by kind of core" note="GHz" of={["cpu.turboRatios"]} drawn={["cpu.turboRatios"]} always>
      <div className="cpu-boost">
        <MiniTable label="Boost by kind of core, GHz" cols={[{ name: "" }, { name: "Cores" }, { name: "Base" }, { name: "Boost" }]}
          // The published figures are the fast cores' own, where the chip doesn't give them itself.
          rows={kinds.map((k, i) => ({ key: k.kind, cells: [`${k.kind}s`, k.n === undefined ? null : String(k.n), cell(k.base ?? (i ? undefined : base)), cell(k.boost ?? (i ? undefined : boost))] }))} />
      </div>
      {why && <p className="ps-note" data-fact="cpu.turboRatios">Boost by cores in use: {why.replace(/^(On|This|The)\b/, (w) => w.toLowerCase())}</p>}
    </SheetCard>
  );
}

/** What it may use and how hot it may get, with the one that holds it back now marked. */
function Limits({ at, first, listed }: { at?: string; /** No table over it has a mark. */ first: boolean; /** The heat limit published for its model, for one that doesn't say its own. */ listed?: number }) {
  const inUnit = useTempText(), tau = useFigure("cpu.tau").text;
  const [pl1, pl2, ppt, tdc, edc, tj] = [useFigure("cpu.pl1"), useFigure("cpu.pl2"), useFigure("cpu.ppt"), useFigure("cpu.tdc"), useFigure("cpu.edc"), useFigure("cpu.tjmax")];
  const slows = slowsAt(useSheet().unit), lower = slows !== undefined && slows < (tj.num ?? 0) ? { ...tj, text: formatTemp(slows, "c"), said: `from ${inUnit(tj.text!)}` } : tj.text === undefined && listed ? { ...tj, text: formatTemp(listed, "c"), said: "looked up" } : tj;
  const lines = ([
    ["cpu.pl1", tau ? `Long (PL1), ${tau}` : "Long (PL1)", pl1], ["cpu.pl2", "Short (PL2)", pl2], ["cpu.ppt", "Socket (PPT)", ppt],
    ["cpu.tdc", "Long current (TDC)", tdc], ["cpu.edc", "Peak current (EDC)", edc], ["cpu.tjmax", "Heat", lower],
  ] as const).filter(([, , limit]) => limit.text !== undefined);
  const withTau = !!tau && pl1.text !== undefined;
  return (
    <SheetCard title="Limits" always={lines.length > 0} note={at && first ? <NowKey>Holding it back</NowKey> : undefined} of={["cpu.pl1", "cpu.pl2", "cpu.tau", "cpu.ppt", "cpu.tdc", "cpu.edc", "cpu.tjmax", "cpu.tjOffset", "cpu.pl4", "cpu.powerLock"]} drawn={[...lines.map(([id]) => id), ...(withTau ? ["cpu.tau"] : [])]}>
      {lines.length > 0 && <MiniTable label="Limits" nowWords="holding it back" cols={[{ name: "", width: "60%" }, { name: "Limit" }]}
        rows={lines.map(([id, name, limit]) => ({ key: id, now: id === at, cells: [{ text: name, ...(id === "cpu.pl1" && withTau ? { fact: "cpu.tau" } : {}) }, { text: <>{inUnit(limit.text!)}{limit.said && <small> {limit.said}</small>}</>, fact: id }] }))} />}
    </SheetCard>
  );
}

/** How it picks its clock. What it's made to run at is in the figures. */
function Clocks() {
  const off = !!useFact("cpu.boostState").text?.startsWith("Off"), { says } = useBoost();
  return <SheetCard title="Clocks" of={["cpu.baseMhz", "cpu.boostMhz", "cpu.multiplier", "cpu.busMhz", "cpu.boostState", "cpu.speedShift", "cpu.bestCores"]} drawn={["cpu.baseMhz", ...says]} words={{ "cpu.boostState": { look: off }, "cpu.speedShift": { name: "Picks its own" } }} />;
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
  const revision = useFigure("cpu.revision").text, [family, model, stepping] = [useFact("cpu.extFamily").text, useFact("cpu.extModel").text, useFact("cpu.stepping").text];
  const vmin = rows.get("cpu.vminFix");
  // A fix that's missing is a warning, so it's on the page though the rest of its group is behind a press.
  const missing = typeof vmin?.value === "string" && vmin.value.startsWith("Missing");
  return (
    <SheetCard title="Chip" note={soldered ? "Soldered to the board" : undefined}
      of={[...(missing ? ["cpu.vminFix"] : []), "cpu.codeName", "cpu.process", "cpu.maxTurboPower", "cpu.released", "cpu.signature", "cpu.microcode", "cpu.unlocked"]}
      words={{
        "cpu.vminFix": { name: "Vmin fix", look: true },
        "cpu.codeName": { note: revision },
        "cpu.signature": { ...(family && model && stepping ? { note: `${family} / ${model} / ${stepping}` } : {}) },
      }} />
  );
}

/** What Windows can run on it. Its cores and threads are in the figures. */
function InWindows() {
  const amd = /\bAMD\b/i.test(useSheet().unit.name);
  return (
    <SheetCard title="In Windows" of={["cpu.coreKinds", "cpu.smt", "cpu.virtualization", "cpu.npu"]}
      words={{ "cpu.smt": { name: amd ? "SMT" : "Hyper-Threading" } }} />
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
