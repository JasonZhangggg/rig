// The processor's Specs page: its cores and caches drawn as they sit, running now, then what CPU-Z and HWiNFO show of it
// in cards. Facts come from its sheet (packages/core/src/sheet/fields/cpu.json), what runs now from its sensors.
import { useMemo } from "react";
import { coresIn, cpuLive, dieOf, isTable, kbWords, type Die, type FactTable, type FactValue, type Reading } from "@rig/core";
import { useApp } from "../../state";
import { cpuHotFrom, lastOnly } from "../../heatWords";
import { Doors, HasList, LineEnds, MiniTable, PartSheet, ScaleLine, SheetCard, Stack, Stacks, useFact, useSheet, type MiniCell, type SheetProps } from "../../components/sheet";
import { DieMap } from "./DieMap";

const grouped = (n: number, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const number = (v: unknown) => (typeof v === "number" ? v : undefined);

export function CpuSheet(props: SheetProps) {
  const { pc } = useApp();
  const readings = useMemo(() => (pc.readings ?? []).filter((r) => r.part === "cpu"), [pc.readings]);
  const die = useMemo(() => dieOf(props.unit, readings), [props.unit, readings]);
  const live = useMemo(() => cpuLive(readings), [readings]);
  return (
    <PartSheet {...props}>
      <div className="ps-grid is-even">
        <div className="s8"><CoresCard die={die} spread={live.spread} /></div>
        <div className="s4"><ChipCard soldered={props.part.soldered} /></div>
      </div>
      <Stacks>
        <Stack><ClocksCard die={die} readings={readings} /><SheetCard title="Memory and lanes" of={["cpu.memory", "cpu.pcie"]} words={{ "cpu.memory": { name: "Memory" } }} /></Stack>
        <Stack><PowerCard readings={readings} /><CanCard /></Stack>
        <Stack><CachesCard /><SheetCard title="In Windows" of={["cpu.virtualization", "cpu.smt", "cpu.npu"]} words={{ "cpu.smt": { name: "Hyper-Threading" } }} /></Stack>
      </Stacks>
      <Doors title="Everything else it says" />
    </PartSheet>
  );
}

function CoresCard({ die, spread }: { die: Die | null; spread?: string }) {
  const { pc } = useApp();
  const last = lastOnly(pc), hot = cpuHotFrom(pc);
  const warm = coresIn(die).filter((c) => c.temp !== undefined && c.temp >= hot);
  const drawn = ["cpu.cores", "cpu.threads", "cpu.coreKinds", "cpu.l3Shared"];
  return (
    <SheetCard title="Cores and caches" of={drawn} drawn={die ? drawn : []} always={!!die}
      note={warm.length ? undefined : die && `${die.says}${last && die.live ? ", at the last reading" : ""}`}
      chip={warm.length ? <span className="chip warn">{warm.length === 1 ? `${warm[0].label} near its limit` : `${warm.length} cores near their limit`}</span> : undefined}>
      {die && <DieMap die={die} hot={hot} last={last} />}
      {spread && <p className="ps-note">{spread}</p>}
    </SheetCard>
  );
}

/** What it is: the few facts people check it by. The name is the page's own title. */
function ChipCard({ soldered }: { soldered?: boolean }) {
  const { rows } = useSheet();
  const revision = useFact("cpu.revision").text, turbo = useFact("cpu.maxTurboPower").text, [family, model, stepping] = [useFact("cpu.extFamily").text, useFact("cpu.extModel").text, useFact("cpu.stepping").text];
  const vmin = rows.get("cpu.vminFix");
  // A fix that's missing is a warning, so it's on the page though the rest of its group is behind a press.
  const missing = typeof vmin?.value === "string" && vmin.value.startsWith("Missing");
  return (
    <SheetCard title="Chip" className="cpu-chip" drawn={["cpu.name", "cpu.maxTurboPower"]}
      of={["cpu.name", ...(missing ? ["cpu.vminFix"] : []), "cpu.codeName", "cpu.socket", "cpu.process", "cpu.tdp", "cpu.maxTurboPower", "cpu.released", "cpu.signature", "cpu.microcode", "cpu.tjmax", "cpu.unlocked"]}
      words={{
        "cpu.vminFix": { name: "Vmin fix", look: true },
        "cpu.codeName": { note: revision },
        "cpu.tdp": { name: "Base power", ...(turbo ? { note: `${turbo} turbo`, noteId: "cpu.maxTurboPower" } : {}) },
        "cpu.signature": { ...(family && model && stepping ? { note: `${family} / ${model} / ${stepping}` } : {}) },
        "cpu.tjmax": { name: "Heat limit" },
      }}
      after={soldered ? <p className="ps-note">Soldered to the board, so it can't be upgraded.</p> : undefined} />
  );
}

/** Base, boost and now for each kind of core, then how it picks them. */
function ClocksCard({ die, readings }: { die: Die | null; readings: readonly Reading[] }) {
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
  const busNow = readings.find((r) => r.type === "clock" && /^bus speed$/i.test(r.name))?.value;
  const ids = ["cpu.baseMhz", "cpu.boostMhz"], fact = (i: number) => ({ 1: ids[0], 2: ids[1] })[i];
  return (
    <SheetCard title="Clocks" note="MHz" of={["cpu.baseMhz", "cpu.boostMhz", "cpu.busMhz", "cpu.multiplier", "cpu.boostState", "cpu.speedShift", "cpu.turboRatios", "cpu.bestCores"]} drawn={[...ids, "cpu.busMhz"]}
      words={{ "cpu.multiplier": { name: "Multiplier" }, "cpu.boostState": { look: off }, "cpu.speedShift": { name: "Picks its own" } }}>
      <MiniTable label="Clocks, MHz" cols={[{ name: "" }, { name: "Base" }, { name: "Boost" }, { name: "Now", now: true }]}
        rows={[
          ...rows.map((r, k) => ({ key: String(r[0]), cells: r.map((c, i): MiniCell | null => (c === null ? null : { text: c, ...(k === 0 && fact(i) ? { fact: fact(i) } : {}) })) })),
          ...(bus !== undefined ? [{ key: "bus", cells: ["Bus", { text: grouped(bus, 1), fact: "cpu.busMhz" }, null, busNow ? grouped(busNow, 1) : null] }] : []),
        ]} />
    </SheetCard>
  );
}

/** What it draws now on the way to the limits it's set to. */
function PowerCard({ readings }: { readings: readonly Reading[] }) {
  const pl1 = useFact("cpu.pl1"), pl2 = useFact("cpu.pl2"), tau = useFact("cpu.tau").text, tdp = useFact("cpu.tdp").num, turbo = useFact("cpu.maxTurboPower").num;
  const now = readings.find((r) => r.type === "power" && /^(cpu )?package$/i.test(r.name))?.value ?? undefined;
  const top = pl2.num ?? pl1.num ?? turbo, name = pl2.num ? "short limit" : pl1.num ? "long limit" : "turbo limit";
  const ticks = [pl1.num, pl2.num].filter((v): v is number => v !== undefined);
  // With no limit read, the published base power is something to hold it against.
  const max = Math.max(top ?? tdp ?? 0, now ?? 0);
  return (
    <SheetCard title="Power and heat limits" always={now !== undefined && max > 0} of={["cpu.pl1", "cpu.pl2", "cpu.tau", "cpu.powerLock", "cpu.pl4", "cpu.ppt", "cpu.tdc", "cpu.edc", "cpu.tjOffset"]} drawn={tau && pl1.value !== undefined ? ["cpu.tau"] : []}
      words={{
        "cpu.pl1": { name: "Long limit (PL1)", ...(tau ? { note: tau, noteId: "cpu.tau" } : {}) }, "cpu.pl2": { name: "Short limit (PL2)" },
        "cpu.ppt": { name: "Socket limit (PPT)" }, "cpu.tdc": { name: "Long current (TDC)" }, "cpu.edc": { name: "Peak current (EDC)" },
      }}>
      {now !== undefined && max > 0 && (
        <>
          <ScaleLine now={now} max={max * 1.04} ticks={ticks.length ? ticks : [top ?? tdp!]} text={`${grouped(now, 1)} W now, ${top ? `with a ${name} of ${grouped(top)} W` : `made for ${tdp} W at its base speed`}`} />
          <LineEnds><span><b>{grouped(now, 1)} W</b> now</span><span><b>{grouped(top ?? tdp!)} W</b> {top ? name : "base power"}</span></LineEnds>
        </>
      )}
    </SheetCard>
  );
}

const col = (t: FactTable, name: string) => t.cols.indexOf(name);
/** "8 × 48 KB, 12 ways", a row for each cache of each kind of core. */
function CachesCard() {
  const t = useFact("cpu.caches").value;
  if (!isTable(t)) return <SheetCard title="Caches" of={["cpu.l1d", "cpu.l1i", "cpu.l2", "cpu.l3", "cpu.caches", "cpu.l4"]} />;
  const [name, kind, count, kb, ways, line, share] = ["Cache", "Cores", "Count", "KB", "Ways", "Line bytes", "Shared by"].map((c) => col(t, c));
  const lines = new Set(t.rows.map((r) => r[line]));
  const ids: Record<string, string> = { "L1 data": "cpu.l1d", "L1 instruction": "cpu.l1i", L2: "cpu.l2", L3: "cpu.l3", L4: "cpu.l4" };
  const seen = new Set<FactValue>();
  const rows = t.rows.map((r, i) => {
    const of = ids[String(r[name])], first = !seen.has(of);
    seen.add(of);
    const whose = r[kind] ? `, ${String(r[kind]).replace(/ ?-?cores?$/i, "").replace("-", "")}` : "", n = number(r[count]) ?? 1;
    return { key: String(i), cells: [`${String(r[name]).replace("instruction", "code")}${whose}`, { text: `${n > 1 ? `${n} × ` : ""}${kbWords(Number(r[kb]))}`, ...(first ? { fact: of } : {}) }, String(r[ways] || "Full"), String(r[share])] };
  });
  return (
    <SheetCard title="Caches" of={["cpu.l1d", "cpu.l1i", "cpu.l2", "cpu.l3", "cpu.l4", "cpu.caches"]} drawn={["cpu.l1d", "cpu.l1i", "cpu.l2", "cpu.l3", "cpu.caches", ...(t.rows.some((r) => r[name] === "L4") ? ["cpu.l4"] : [])]}
      after={lines.size === 1 ? <p className="ps-note" data-fact="cpu.caches">Every line is {[...lines][0]} bytes.</p> : undefined}>
      <MiniTable label="Caches" cols={[{ name: "", width: "34%" }, { name: "Size" }, { name: "Ways", width: "15%" }, { name: "Shared by", width: "24%" }]} rows={rows} />
    </SheetCard>
  );
}

/** The kinds of work people look for by name; a feature of the other maker's isn't listed for this one. */
const LOOKED_FOR = ["SSE4.2", "AVX", "AVX2", "FMA3", "AVX-512F", "AVX-VNNI", "AVX10", "AMX-TILE", "AES-NI", "SHA", "BMI2", "APX"];
const SHORT: Record<string, string> = { "AVX-512F": "AVX-512", "AMX-TILE": "AMX", "AES-NI": "AES" };
function CanCard() {
  const t = useFact("cpu.features").value, level = useFact("cpu.level"), wide = useFact("cpu.avx512");
  const items = isTable(t) ? LOOKED_FOR.flatMap((f) => { const r = t.rows.find((x) => x[col(t, "Feature")] === f); return r ? [{ key: f, has: r[col(t, "Here")] === "Yes", text: SHORT[f] ?? f }] : []; }) : [];
  // A "No" is the dash in the list; the kinds of AVX-512 a processor has are worth a row.
  const drawn = ["cpu.level", ...(items.length ? ["cpu.apx", ...(wide.value === "No" ? ["cpu.avx512"] : [])] : [])];
  return (
    <SheetCard title="It can run" note={level.text} of={["cpu.level", "cpu.instructions", "cpu.avx512", "cpu.apx"]} drawn={drawn}
      words={{ "cpu.avx512": { name: "AVX-512 kinds" } }}>
      {items.length > 0 && <HasList label="What it can run" items={items.map((i) => ({ ...i, ...(i.key === "APX" ? { fact: "cpu.apx" } : i.key === "AVX-512F" ? { fact: "cpu.avx512" } : {}) }))} />}
    </SheetCard>
  );
}
