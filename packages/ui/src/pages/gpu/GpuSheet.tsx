// The graphics card's page: the facts people look for first, then what GPU-Z's first page has of it (its chip, memory,
// clocks, link and driver), and the rest under that. What the driver says beyond it is a press away at the foot. What it
// does now is on Performance: its sensors only mark the level and the link it runs at right now.
import { useMemo } from "react";
import { builtIn, cardLive, chipBlocks, factOf, genText, gpuOverclock, isTable, linkRate, mhzDigits, parseLink, rebarAdvice, type RebarAdvice, type SheetRow } from "@rig/core";
import { lastOnly } from "../../heatWords";
import { useApp } from "../../state";
import { Amount, Doors, FactRows, Figures, HasList, MiniTable, NowKey, PartSheet, SheetCard, Stack, Stacks, StepList, useFact, useFigure, useSheet, useSteady, type MiniCell, type RowWords, type SheetProps } from "../../components/sheet";
import { openDetail } from "../../components/DetailSheet";
import { CardModel } from "./CardPick";
import { useCard } from "./gpuStage";
import { MAY_NOT, RebarReach, RebarSheet, STATE_WORDS, stepsLeft } from "./RebarSheet";
import { useGpuNow } from "./useGpuNow";
import { Stock } from "../simple/pieces";

const count = (n: number) => n.toLocaleString("en-US");
const watts = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} W`;

export function GpuSheet(props: SheetProps) {
  const { pc } = useApp();
  const { unit, part, main = true } = props;
  const { rows } = useGpuNow(part, unit, main), { level, link, hold } = useMarks(props);
  const readings = useMemo(() => rows.flatMap((r) => (r.reading && !r.under ? [r.reading] : [])), [rows]);
  const board = pc.parts?.motherboard?.name, processor = pc.parts?.cpu?.name;
  const advice = useMemo(() => rebarAdvice(unit, board, processor), [unit, board, processor]);
  const inside = builtIn(unit), slotted = !inside && !(pc.kind === "laptop" && factOf(unit, "gpu.external") !== true);
  // What the chip can't do is dashed in its list, so it isn't said again as not reported.
  const said = useMemo(() => CAN.filter((id) => { const v = unit.facts[id]; return typeof v === "object" && v !== null && "why" in v && v.why === "unsupported"; }), [unit]);
  return (
    <PartSheet {...props} readings={readings} picture={["driver"]} said={said}>
      <div className="lv-flat">
        <Figs held={hold === "power"} />
        <Stacks>
          <Stack><Chip /></Stack>
          <Stack><Memory /><Clocks /><Levels at={level} /></Stack>
          <Stack><Link at={link} first={!level} advice={advice} main={main} inside={inside} /></Stack>
        </Stacks>
        <Stacks>
          <Stack><More /><Ids main={main} /></Stack>
          <Stack><Limits /><Heat held={hold === "cooling"} /></Stack>
          <Stack>{!inside && <Rebar advice={advice} />}{!inside && <SheetCard title={slotted ? "Card and slot" : "Its link"} of={["gpu.bus.card", "gpu.bus.slot", "gpu.bus.interface", "gpu.bus.location"]} words={{ "gpu.bus.location": { name: "Location" } }} />}<Driver /><Can /></Stack>
        </Stacks>
      </div>
      <Doors />
      <RebarSheet advice={advice} />
    </PartSheet>
  );
}

/** Fewer lanes than both ends have, as Windows says it: the one thing about a link that's worth a look. */
function useSlowLink(main: boolean): string | undefined {
  const { pc } = useApp(), l = main ? pc.board?.gpuLink : undefined;
  return l && cardLive([], { link: l }).link?.slow ? `Runs on ${l.lanes} of ${l.maxLanes} lanes` : undefined;
}

/** The level and the PCIe version it runs at right now, held steady. Undefined once readings stop, and while nothing says. */
function useMarks({ part, unit, main = true }: SheetProps): { level?: string; link?: number; hold?: string } {
  const { pc } = useApp(), { now, rows } = useGpuNow(part, unit, main), state = rows.find((r) => r.id === "gpu.pstate")?.reading?.text;
  const level = useSteady(state && /^P\d+/.exec(state)?.[0], pc.readings), link = useSteady(/(\d)\.\d$/.exec(now.link ?? "")?.[1], pc.readings);
  const hold = useSteady(now.hold?.place, pc.readings);
  return lastOnly(pc) ? {} : { level, hold, ...(link ? { link: Number(link) } : {}) };
}

/** Its own memory in whole gigabytes. Graphics built into the processor has a little set aside, which isn't that. */
const hasOwn = (mb: number | undefined): mb is number => mb !== undefined && mb >= 1000;
/** What people look for first. */
function Figs({ held }: { /** Its power limit holds it back now. */ held: boolean }) {
  const { unit } = useSheet(), over = useMemo(() => gpuOverclock(unit), [unit]);
  const size = useFact("gpu.memory.size").num, shaders = useFigure("gpu.shaders"), boost = useFigure("gpu.clock.boost").num, limit = useFigure("gpu.limit.power").text, usual = useFigure("gpu.limit.powerDefault").text, bus = useFigure("gpu.memory.bus");
  return (
    <Figures label="The card" figures={[
      hasOwn(size) && { name: "Memory", value: <Amount text={`${Math.round(size / 1024)} GB`} />, of: `${count(size)} MB`, fact: "gpu.memory.size" },
      !!shaders.text && { name: "Shaders", value: shaders.text, of: shaders.said, fact: "gpu.shaders" },
      !!boost && { name: "Boost clock", value: <>{over && <Stock was={mhzDigits(over.stock)} />}<Amount text={`${mhzDigits(boost)} MHz`} /></>, of: over && "overclocked" },
      !!limit && { name: "Power limit", value: <Amount text={limit} />, of: held ? "holds it back now" : usual && usual !== limit ? `comes with ${usual}` : undefined, fact: "gpu.limit.power" },
      !!bus.text && { name: "Memory bus", value: <Amount text={bus.text} />, of: bus.said, fact: "gpu.memory.bus" },
    ]} />
  );
}

/** What the chip is and how much of it there is. */
function Chip() {
  const s = useSheet();
  const blocks = useMemo(() => chipBlocks(s.unit), [s.unit]), rev = useFact("gpu.revision").text, code = useFigure("gpu.code").text;
  const words: RowWords = {
    ...(rev && code ? { "gpu.code": { note: `rev. ${rev}`, noteId: "gpu.revision" } } : {}),
    ...(blocks ? { "gpu.computeUnits": { note: blocks.on === blocks.most ? "all of them on" : `of ${blocks.most} on ${blocks.chip}` } } : {}),
    "gpu.rtCores": { name: "RT cores" },
  };
  return <SheetCard title="Chip" words={words} drawn={rev && code ? ["gpu.revision"] : []} of={["gpu.code", "gpu.revision", "gpu.arch", "gpu.tmus", "gpu.rops", "gpu.rtCores", "gpu.aiCores", "gpu.computeUnits"]} />;
}

function Memory() {
  const maker = useFact("gpu.memory.maker").text, type = useFigure("gpu.memory.type").text, size = useFact("gpu.memory.size").num;
  return (
    <SheetCard title="Memory" of={["gpu.memory.type", "gpu.memory.maker", ...(hasOwn(size) ? [] : ["gpu.memory.size"]), "gpu.memory.bandwidth"]} drawn={maker && type ? ["gpu.memory.maker"] : []}
      words={{ "gpu.memory.size": { name: "Size" }, "gpu.memory.type": { name: "Type", ...(maker ? { note: maker, noteId: "gpu.memory.maker" } : {}) } }} />
  );
}

/** What it's set to beside what it came with, as GPU-Z lays them out, then what that adds up to. */
function Clocks() {
  const { rows } = useSheet();
  const cols = ([["base", "defaultBase", "Base"], ["game", undefined, "Game"], ["boost", "defaultBoost", "Boost"], ["memory", "defaultMemory", "Memory"]] as const).filter(([id]) => typeof rows.get(`gpu.clock.${id}`)?.value === "number");
  const cell = (id: string | undefined): MiniCell | null => { const r = id === undefined ? undefined : rows.get(`gpu.clock.${id}`); return typeof r?.value === "number" ? { text: mhzDigits(r.value), fact: r.id } : null; };
  // What the driver has set, apart from what's only published for the model.
  const by = (list: boolean) => cols.map(([id]) => ((rows.get(`gpu.clock.${id}`)?.from === "list") === list ? cell(id) : null));
  const lines: [string, (MiniCell | null)[]][] = [
    ["Default", cols.map(([, was]) => cell(was))], ["Set to", by(false)], ["Looked up", by(true)],
  ];
  if (!cols.length) return null;
  return (
    <SheetCard title="Clocks" note="MHz" always of={cols.flatMap(([id, was]) => [`gpu.clock.${id}`, ...(was ? [`gpu.clock.${was}`] : [])])} drawn={cols.flatMap(([id, was]) => [`gpu.clock.${id}`, ...(was ? [`gpu.clock.${was}`] : [])])}>
      <MiniTable label="Clocks, MHz" cols={[{ name: "", width: "27%" }, ...cols.map(([, , name]) => ({ name }))]}
        rows={lines.filter(([, cells]) => cells.some(Boolean)).map(([name, cells]) => ({ key: name, cells: [name, ...cells] }))} />
    </SheetCard>
  );
}

/** The steps it moves between, from full speed down to rest, with the one it's at marked. */
function Levels({ at }: { at?: string }) {
  const t = useFigure("gpu.clock.states").value;
  if (!isTable(t)) return null;
  // Every clock is in MHz, so the table says it once.
  const clock = (v: unknown) => (v == null || v === "" ? null : String(v).replace(/ MHz$/, ""));
  return (
    <SheetCard title="Performance levels" note={<>{at && <NowKey />}<span>MHz</span></>} of={["gpu.clock.states"]} drawn={["gpu.clock.states"]}>
      <div data-fact="gpu.clock.states"><MiniTable label="Performance levels, MHz" cols={[{ name: "", width: "27%" }, { name: "GPU" }, { name: "Memory data" }]} rows={t.rows.map(([level, gpu, memory]) => ({ key: String(level), now: level === at, cells: [String(level), clock(gpu), clock(memory)] }))} /></div>
    </SheetCard>
  );
}

/** What its link can run at, with the version it's at marked, and the software it runs on. */
function Link({ at, first, advice: a, main, inside }: { at?: number; /** No table before it has a mark. */ first: boolean; advice: RebarAdvice; main: boolean; inside: boolean }) {
  const { coming } = useSheet(), slow = useSlowLink(main), read = useFact("gpu.bus.now").text, reach = useFigure("gpu.bus.reach").text;
  const most = parseLink(reach) ?? parseLink(read), rebar = a.state === "unknown" && coming ? [] : ["gpu.rebar.on"];
  // Without a sensor for it there's nothing to mark, and what the driver said when it was asked is a row.
  const drawn = !inside && !!most?.gen && !!at && at <= most.gen;
  const lanes = parseLink(read)?.lanes ?? most?.lanes ?? 0, gens = drawn ? Array.from({ length: most!.gen! }, (_, i) => i + 1) : [];
  return (
    <SheetCard title={inside ? "Driver" : "Link and driver"} note={drawn && first ? <NowKey /> : undefined} of={[...(inside ? [] : ["gpu.bus.now", "gpu.bus.reach", ...rebar]), "gpu.driver.version", "gpu.driver.date", "gpu.bios"]} drawn={drawn ? ["gpu.bus.now"] : []}
      words={{
        "gpu.bus.now": { name: "Link", look: !!slow, note: slow }, "gpu.bus.reach": { name: "Link at most", look: drawn && !!slow, ...(drawn && slow ? { note: slow } : {}) },
        "gpu.rebar.on": { children: STATE_WORDS[a.state], look: a.state === "off" && !a.unlisted }, "gpu.driver.version": { name: "Driver" },
      }}>
      {drawn && <div data-fact="gpu.bus.now"><MiniTable label={`What PCIe moves over ${lanes} lanes, GB/s`} cols={[{ name: "PCIe", width: "27%" }, ...gens.map((g) => ({ name: genText(g), now: g === at }))]} rows={[{ key: "rate", cells: [`GB/s, x${lanes}`, ...gens.map((g) => linkRate({ lanes, gen: g })!.toFixed(1))] }]} /></div>}
    </SheetCard>
  );
}

/** How it's made, and what its clocks and units add up to. */
function More() {
  const fab = useFigure("gpu.fab").text, process = useFigure("gpu.process").text;
  return (
    <SheetCard title="More about the chip" drawn={fab && process ? ["gpu.fab"] : []} words={fab && process ? { "gpu.process": { note: fab, noteId: "gpu.fab" } } : {}}
      of={["gpu.pixelRate", "gpu.texelRate", "gpu.flops", "gpu.process", "gpu.fab", "gpu.die", "gpu.transistors", "gpu.l2", "gpu.l3", "gpu.released", "gpu.announced", "gpu.memory.rate", "gpu.memory.shared", "gpu.memory.ecc"]} />
  );
}

function Limits() {
  const { rows } = useSheet();
  const most = useFigure("gpu.limit.powerMax").num, least = useFigure("gpu.limit.powerMin").num;
  const range = rows.get("gpu.limit.powerRange")?.value !== undefined && least !== undefined && most !== undefined;
  return (
    <SheetCard title="Power and clock limits" of={["gpu.limit.powerDefault", "gpu.limit.powerRange", "gpu.limit.powerMin", "gpu.limit.powerMax", "gpu.clock.overclock", "gpu.clock.max", "gpu.clock.rated", "gpu.clock.shader", "gpu.clock.curve"]} drawn={range ? ["gpu.limit.powerMin", "gpu.limit.powerMax"] : []}
      words={{ "gpu.limit.powerRange": { name: "Can be set to", ...(range ? { note: `${watts(least!)} to ${watts(most!)}`, noteId: "gpu.limit.powerMin gpu.limit.powerMax" } : {}) }, "gpu.limit.powerDefault": { name: "Comes with" }, "gpu.clock.max": { name: "Highest clock allowed" }, "gpu.clock.rated": { name: "Reference clocks" },
        ...(rows.get("gpu.clock.overclock")?.text?.startsWith("None") ? { "gpu.clock.overclock": { children: "None" } } : {}) }} />
  );
}

const HEAT = ["gpu.limit.temp", "gpu.limit.tempRange", "gpu.limit.tempMax", "gpu.limit.tempSlowdown", "gpu.limit.tempShutdown", "gpu.limit.tempMemory", "gpu.limit.fan"];
function Heat({ held }: { held: boolean }) {
  const target = useFigure("gpu.limit.temp").num, range = useFigure("gpu.limit.tempRange").text, noted = target !== undefined && range !== undefined;
  return <SheetCard title="Heat limits" of={HEAT} drawn={noted && !held ? ["gpu.limit.tempRange"] : []} words={{ "gpu.limit.temp": { ...(noted ? { note: range, noteId: "gpu.limit.tempRange" } : {}), ...(held ? { note: "holds it back now" } : {}) } }} />;
}

/** Whether the processor reaches all of the card's memory at once, and what's left to do when it doesn't. */
function Rebar({ advice: a }: { advice: RebarAdvice }) {
  const { coming } = useSheet();
  const cant = a.state === "cant";
  // Still being read isn't "can't tell".
  if (coming && a.state === "unknown") return <SheetCard title="Resizable BAR" of={["gpu.rebar.on"]} />;
  const left = stepsLeft(a, false);
  return (
    <SheetCard title="Resizable BAR" of={cant ? ["rebar"] : ["gpu.rebar.on"]} drawn={["gpu.rebar.on"]} always chip={<span className="ps-state" data-fact="gpu.rebar.on">{STATE_WORDS[a.state]}</span>}>
      {(a.state === "on" || a.state === "off") && <RebarReach on={a.state === "on"} />}
      {a.unlisted && <p className="ps-sub">{MAY_NOT}</p>}
      {left.length > 0 && a.state === "off" && <StepList label="What Resizable BAR still needs" items={left} />}
      {!cant && a.checks.length > 0 && <button type="button" className="btn ghost sm ps-hang" aria-haspopup="dialog" onClick={() => openDetail("rebar", "steps")}>{a.state === "off" ? "See the steps" : "See what it needs"}</button>}
    </SheetCard>
  );
}

function Ids({ main }: { main: boolean }) {
  const { pc } = useApp();
  const card = useCard();
  // A model Rig worked out is said once, as the guess it is.
  const likely = main && pc.kind === "tower" && !!card?.shape.likely;
  // Built into the processor, it has no slot to say these in.
  const inside = builtIn(useSheet().unit) ? ["gpu.bus.location", "gpu.rebar.bar0", "gpu.rebar.bar1", "gpu.rebar.bar2"] : [];
  return (
    <SheetCard title="Name and IDs" drawn={likely ? ["gpu.model"] : []} of={["gpu.name", "gpu.model", "gpu.maker", "gpu.uefi", "gpu.ids", ...inside]}
      words={{ "gpu.name": { name: "Name in Windows" }, "gpu.maker": { name: "Sold by" }, "gpu.uefi": { name: "UEFI in the VBIOS" } }}
      after={main && pc.kind === "tower" && card && (card.shape.source !== "detected" || likely) && <div data-fact={likely ? "gpu.model" : undefined}><CardModel model={card.shape.model} source={card.shape.source} likely={card.shape.likely} /></div>} />
  );
}

/** The rest of the driver as GPU-Z's first page has it, and the screens on the card. */
function Driver() {
  const { pc } = useApp();
  const { rows, coming } = useSheet();
  const signed = useFact("gpu.driver.signature").text;
  const ids = ["gpu.driver.windows", "gpu.driver.kind", "gpu.driver.scheduling", "gpu.sli", "gpu.outputs"];
  const has = ids.flatMap((id) => { const r = rows.get(id); return r && (r.value !== undefined || (coming && r.why === "old")) ? [r] : []; });
  const words: RowWords = { "gpu.driver.kind": { name: "Type", ...(signed ? { note: `${signed} signed`, noteId: "gpu.driver.signature" } : {}) }, "gpu.sli": { name: "SLI or CrossFire" }, "gpu.outputs": { name: "Screens" } };
  if (!has.length) return null;
  const os: SheetRow = { id: "pc.os", label: "Runs on", text: `${pc.os}${rows.get("gpu.rebar.os64")?.value === true ? ", 64-bit" : ""}`, value: pc.os, from: "pc", is: "own" };
  const at = has.filter((r) => r.id.startsWith("gpu.driver.")).length;
  return (
    <section className="ps-card" aria-labelledby="gpu-drv-h">
      <div className="ps-h"><h2 id="gpu-drv-h">Driver and screens</h2></div>
      <FactRows label="Driver and screens" rows={[...has.slice(0, at), os, ...has.slice(at)]} words={words} />
    </section>
  );
}

const CAN = ["gpu.api.directx", "gpu.api.raytracing", "gpu.api.vulkan", "gpu.api.opengl", "gpu.api.opencl", "gpu.api.cuda", "gpu.api.directcompute", "gpu.api.directml", "gpu.api.physx"];
/** What games and apps can use it with: a tick and the version, or a dash for what this chip can't do. */
function Can() {
  const { rows } = useSheet();
  const all = CAN.flatMap((id) => rows.get(id) ?? []);
  // "Can't" is said by the dash. Anything else that kept it from being read is in the page's Not reported list.
  const cant = all.filter((r) => r.value === undefined && r.why === "unsupported"), has = all.filter((r) => r.value !== undefined);
  return (
    <SheetCard title="It can run" of={CAN} drawn={[...has, ...cant].map((r) => r.id)} always={has.length > 0}>
      <HasList label="What it can run" items={[...has, ...cant].map((r) => ({ key: r.id, has: r.value !== undefined, text: r.label, note: r.value === undefined ? undefined : r.text, fact: r.id, why: r.say ?? r.what }))} />
    </SheetCard>
  );
}
