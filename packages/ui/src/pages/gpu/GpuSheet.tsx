// The graphics card's page: the card itself, opened up, with its readings beside the parts they belong to (OpenCard.tsx),
// and under it the facts of the place that's picked. Everything GPU-Z's first page says is in a place, and what the driver
// says beyond that is a press away at the foot.
import { useMemo, type CSSProperties } from "react";
import { builtIn, cardLive, chipBlocks, mhzDigits, factOf, rebarAdvice, resolveBuild, type GpuNow, type GpuShape, type RebarAdvice, type SheetRow, type UnitFacts } from "@rig/core";
import { lastOnly } from "../../heatWords";
import { useApp } from "../../state";
import { Cols, Doors, FactRows, HasList, LineEnds, LinkBars, LiveRows, MiniTable, PartSheet, Places, ScaleLine, SheetCard, StepList, useFact, useFigure, usePlace, useRowsOf, useSheet, type LinkBar, type MiniCell, type Place, type RowWords, type SheetProps, type TableRow } from "../../components/sheet";
import { ShimmerLine } from "../../components/sheet/parts";
import { openDetail } from "../../components/DetailSheet";
import { TempRange, rangePart } from "../TempRange";
import { CardModel } from "./CardPick";
import { cardShape, type CardKind } from "./cardShape";
import { useCard } from "./gpuStage";
import { OpenCard, useDegrees, type Callout, type PlaceId } from "./OpenCard";
import { MAY_NOT, RebarSheet, RebarWindow, STATE_WORDS, stepsLeft } from "./RebarSheet";
import { useGpuNow } from "./useGpuNow";

const count = (n: number) => n.toLocaleString("en-US");
const whole = (n: number) => count(Math.round(n));
const watts = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} W`;
const oneMore = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const PLACES: PlaceId[] = ["chip", "memory", "power", "cooling", "slot", "driver"];

/** The card as Rig knows it: the PC's own from its build, another chip from what Windows calls it. */
function useShape(unit: UnitFacts, main: boolean): GpuShape | undefined {
  const card = useCard();
  return useMemo(() => {
    if (main) return card?.shape;
    const ids = /- ([0-9A-F]{4}) ([0-9A-F]{4})$/i.exec(String(factOf(unit, "gpu.ids") ?? ""));
    return resolveBuild({ gpu: { name: unit.name, ...(ids ? { subsysVendor: ids[1], subsysId: ids[2] } : {}) } }).gpu;
  }, [unit, main, card]);
}

export function GpuSheet(props: SheetProps) {
  const { pc } = useApp();
  const { unit, part, main = true } = props;
  const { now, rows } = useGpuNow(part, unit, main);
  const readings = useMemo(() => rows.flatMap((r) => (r.reading && !r.under ? [r.reading] : [])), [rows]);
  const board = pc.parts?.motherboard?.name, processor = pc.parts?.cpu?.name;
  const advice = useMemo(() => rebarAdvice(unit, board, processor), [unit, board, processor]);
  const inside = builtIn(unit), shape = useShape(unit, main);
  const kind: CardKind = inside || (pc.kind === "laptop" && factOf(unit, "gpu.external") !== true) ? "chip" : "card";
  const plugged = now.plugs.length, fans = now.fans.length;
  const drawn = useMemo(() => cardShape(unit, shape, kind, plugged, fans), [unit, shape, kind, plugged, fans]);
  // What the chip can't do is dashed in its place, so it isn't said again as not reported.
  const said = useMemo(() => CAN.filter((id) => { const v = unit.facts[id]; return typeof v === "object" && v !== null && "why" in v && v.why === "unsupported"; }), [unit]);
  const ids = useMemo(() => PLACES.filter((id) => (id === "slot" ? !inside : id === "power" ? !inside || now.watts !== undefined : id === "cooling" ? !inside || now.temp !== undefined : true)), [inside, now.watts === undefined, now.temp === undefined]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = usePlace("gpu", ids);
  return (
    <PartSheet {...props} readings={readings} noLive={main && part.asleep ? "Asleep" : undefined} picture={["driver"]} said={said}>
      <Stage now={now} drawn={drawn} ids={ids} advice={advice} place={place} main={main} inside={inside} />
      <Facts now={now} rows={rows} ids={ids} advice={advice} place={place} main={main} part={part} kind={kind} />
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

function Stage({ now, drawn, ids, advice, place, main, inside }: { now: GpuNow; drawn: ReturnType<typeof cardShape>; ids: readonly PlaceId[]; advice: RebarAdvice; place: ReturnType<typeof usePlace>; main: boolean; inside: boolean }) {
  const { pc } = useApp();
  const degrees = useDegrees(), card = useCard(), slow = useSlowLink(main);
  const size = useFact("gpu.memory.size"), type = useFigure("gpu.memory.type").text, code = useFigure("gpu.code").text, link = useFact("gpu.bus.now").text, reach = useFigure("gpu.bus.reach").text, shared = useFigure("gpu.memory.shared").num, screens = useFact("gpu.outputs").value;
  const gb = (mb: number) => oneMore(mb / 1024), on = (text: string | undefined) => /x\d+/.exec(text ?? "")?.[0];
  const runs = now.link ?? (/PCIe (\S+) (x\d+)/.exec(link ?? "")?.slice(1).reverse().join(" ") || undefined);
  const outputs = main && card?.shape.ports?.outputs.length, used = main ? (card?.use.groups.reduce((n, g) => n + g.screens.length, 0) ?? 0) + (card?.use.screens?.length ?? 0) : 0;
  const listed = Array.isArray(screens) ? screens.filter((s) => !/^none$/i.test(s)).length : 0;
  const fast = Math.max(0, ...now.fans);
  const all: Record<PlaceId, Omit<Callout, "id">> = {
    chip: { name: "Chip", big: now.temp !== undefined, ...(now.temp !== undefined ? degrees(Math.round(now.temp)) : { value: now.says === "Asleep" ? "Asleep" : code }),
      under: [now.spot && "hot spot", now.load !== undefined && <><i>{Math.round(now.load)}</i>% busy</>, now.mhz !== undefined && <><i>{mhzDigits(now.mhz)}</i> MHz</>].filter(Boolean) },
    cooling: { name: drawn.cooler?.fans.length || now.fans.length ? "Fans" : "Cooler",
      ...(now.fans.length ? (fast ? { value: count(fast), unit: "rpm" } : { value: "Stopped" }) : {}),
      under: [now.duty !== undefined && fast > 0 && <><i>{Math.round(now.duty)}</i>% of full speed</>].filter(Boolean) },
    power: { name: "Power", ...(now.watts !== undefined ? { value: oneMore(now.watts), unit: "W" } : now.limit !== undefined ? { value: whole(now.limit), unit: "W" } : {}), under: [now.limit !== undefined && (now.watts !== undefined ? `of ${whole(now.limit)} W allowed` : "allowed")].filter(Boolean) },
    memory: { name: "Memory", ...(now.used !== undefined && size.num && size.num >= 1000 ? { value: gb(now.used), unit: `of ${whole(size.num / 1024)} GB` } : size.num ? { value: size.num >= 1000 ? whole(size.num / 1024) : count(size.num), unit: size.num >= 1000 ? "GB" : "MB" } : shared ? { value: gb(shared), unit: "GB from the PC" } : {}),
      under: [[now.busy !== undefined && `${Math.round(now.busy)}% busy`, type].filter(Boolean).join(", "), inside && size.num && shared && `up to ${gb(shared)} GB from the PC`].filter(Boolean) },
    slot: { name: drawn.kind === "chip" ? "Link" : "Slot", value: runs ?? on(reach), under: [now.slot !== undefined && <><i>{oneMore(now.slot)}</i> W from the board</>].filter(Boolean),
      ...(slow ? { warn: { text: slow } } : advice.state === "off" ? { warn: { text: "Resizable BAR off", quiet: advice.unlisted } } : {}) },
    driver: { name: "Screens", under: [outputs ? <><i>{Math.min(used, outputs)}</i> of {outputs} outputs in use</> : used || listed ? `${used || listed} connected` : "None on it"] },
  };
  return <OpenCard shape={drawn} now={now} place={place} still={lastOnly(pc)} callouts={ids.map((id) => ({ id, ...all[id] })).filter((c) => c.value !== undefined || c.under?.length)} />;
}

const NOW: Record<Exclude<PlaceId, "driver">, string[]> = {
  chip: ["gpu.clock.core", "gpu.clock.effective", "gpu.clock.video", "gpu.clock.shader", "gpu.clock.soc", "gpu.clock.fabric", "gpu.load.core", "gpu.load.engines", "gpu.load.video", "gpu.load.encoder", "gpu.load.decoder", "gpu.power.chip", "gpu.volt.core", "gpu.pstate", "gpu.fps"],
  memory: ["gpu.memory.used", "gpu.memory.free", "gpu.load.memory", "gpu.memory.dedicated", "gpu.memory.shared"],
  power: ["gpu.power.board", "gpu.power.whole", "gpu.power.plug", "gpu.power.pins", "gpu.power.src", "gpu.power.memory", "gpu.power.asic", "gpu.power.ppt", "gpu.power.soc", "gpu.power.shared", "gpu.power.rails", "gpu.power.tdp", "gpu.power.tdpBoard", "gpu.perfcap"],
  cooling: ["gpu.temp.core", "gpu.temp.hotspot", "gpu.temp.memory", "gpu.fan.rpm", "gpu.fan.duty", "gpu.temp.vrm", "gpu.temp.blocks", "gpu.temp.liquid", "gpu.temp.intake"],
  slot: ["gpu.link", "gpu.bus.rx", "gpu.bus.tx", "gpu.load.bus", "gpu.power.slot", "gpu.volt.slot", "gpu.replays"],
};
const SPEED = ["gpu.clock.memory", "gpu.clock.memoryData", "gpu.load.controller", "gpu.temp.memory", "gpu.volt.memory", "gpu.memory.read", "gpu.memory.write"];
const VOLTS = ["gpu.volt.src", "gpu.volt.plug", "gpu.amps.plug", "gpu.volt.pins", "gpu.amps.pins", "gpu.volt.rails", "gpu.amps.rails", "gpu.volt.soc", "gpu.amps.core", "gpu.amps.soc"];

function Facts({ now, rows, ids, advice, place, main, part, kind }: { now: GpuNow; rows: readonly TableRow[]; ids: readonly PlaceId[]; advice: RebarAdvice; place: ReturnType<typeof usePlace>; main: boolean; part: SheetProps["part"]; kind: CardKind }) {
  const slow = useSlowLink(main);
  const own = useMemo(() => rows.filter((r) => !r.under), [rows]);
  const chip = useRowsOf(own, NOW.chip), memory = useRowsOf(own, NOW.memory), speed = useRowsOf(own, SPEED), power = useRowsOf(own, NOW.power), volts = useRowsOf(own, VOLTS), heat = useRowsOf(own, NOW.cooling), slot = useRowsOf(own, NOW.slot);
  const heatOf = main && part.temp !== undefined && part.limit && rangePart("gpu") ? { ...part, temp: part.temp, limit: part.limit } : null;
  const bodies: Record<PlaceId, Omit<Place, "id">> = {
    chip: { title: "Chip", body: <Cols><Chip /><Clocks /><LiveRows title="Right now" rows={chip} /></Cols> },
    memory: { title: "Memory", body: <Cols><Memory now={now} /><LiveRows title="Right now" rows={memory} /><LiveRows title="Speed now" rows={speed} /></Cols> },
    power: { title: "Power", body: <Cols><Power now={now} /><LiveRows title="Right now" rows={power} /><LiveRows title="Volts and amps" rows={volts} /></Cols> },
    cooling: { title: now.fans.length || kind === "card" ? "Fans and heat" : "Heat", ...(now.hold?.place === "cooling" ? { look: "Heat holds it back" } : {}),
      body: <Cols>{heatOf && <TempRange part={heatOf} id="gpu" />}<Heat /><LiveRows title="Right now" rows={heat} /></Cols> },
    slot: { title: kind === "card" ? "Slot" : "Link", ...(slow ? { look: slow } : advice.state === "off" && !advice.unlisted ? { look: "Resizable BAR is off" } : {}),
      body: <Cols><SlotLink slow={slow} live={now.link} /><Rebar advice={advice} /><LiveRows title="Right now" rows={slot} /></Cols> },
    driver: { title: "Driver and IDs", body: <Cols><Ids main={main} /><Driver /><Can /></Cols> },
  };
  return <Places label="Places on the card" place={place} places={ids.map((id) => ({ id, ...bodies[id] }))} />;
}

const HEAT = ["gpu.limit.temp", "gpu.limit.tempRange", "gpu.limit.tempMax", "gpu.limit.tempSlowdown", "gpu.limit.tempShutdown", "gpu.limit.tempMemory", "gpu.limit.fan"];
function Heat() {
  const target = useFigure("gpu.limit.temp").num, range = useFigure("gpu.limit.tempRange").text, noted = target !== undefined && range !== undefined;
  return <SheetCard title="Heat limits" of={HEAT} drawn={noted ? ["gpu.limit.tempRange"] : []} words={noted ? { "gpu.limit.temp": { note: range, noteId: "gpu.limit.tempRange" } } : {}} />;
}

const COUNTS: [id: string, name: string][] = [["gpu.shaders", "Shaders"], ["gpu.tmus", "TMUs"], ["gpu.rops", "ROPs"], ["gpu.rtCores", "RT cores"], ["gpu.aiCores", "AI cores"]];

/** The chip: its counts big, one mark for each of its blocks, then what it is. */
function Chip() {
  const s = useSheet();
  const blocks = useMemo(() => chipBlocks(s.unit), [s.unit]);
  const rev = useFact("gpu.revision").text, fab = useFigure("gpu.fab").text, units = useFact("gpu.computeUnits").text;
  const counts = COUNTS.filter(([id]) => { const r = s.rows.get(id); return r?.value !== undefined || (s.coming && r?.why === "old"); });
  const drawn = [...counts.map(([id]) => id), ...(rev ? ["gpu.revision"] : []), ...(fab ? ["gpu.fab"] : []), ...(blocks && units ? ["gpu.computeUnits"] : [])];
  const words: RowWords = {
    ...(rev ? { "gpu.code": { note: `rev. ${rev}`, noteId: "gpu.revision" } } : {}),
    ...(fab ? { "gpu.process": { note: fab, noteId: "gpu.fab" } } : {}) };
  // Without the row a note would sit on, the note is a fact of its own again.
  const kept = drawn.filter((id) => !(id === "gpu.revision" && s.rows.get("gpu.code")?.value === undefined) && !(id === "gpu.fab" && s.rows.get("gpu.process")?.value === undefined));
  return (
    <SheetCard title="Graphics chip" words={words} drawn={kept}
      of={["gpu.shaders", "gpu.tmus", "gpu.rops", "gpu.rtCores", "gpu.aiCores", "gpu.code", "gpu.revision", "gpu.arch", "gpu.process", "gpu.fab", "gpu.die", "gpu.transistors", "gpu.computeUnits", "gpu.l2", "gpu.l3", "gpu.released", "gpu.announced"]}>
      {counts.length > 0 && <ul className="ps-counts">{counts.map(([id, name]) => <li key={id} data-fact={id}><b>{s.rows.get(id)!.text ?? <ShimmerLine id={id} />}</b><span>{name}</span></li>)}</ul>}
      {blocks && <Blocks {...blocks} />}
    </SheetCard>
  );
}

/**
 * A mark for each block the chip's fullest card has, hollow for the ones this card has off. Only what's published is
 * said: that another card has more on, not how many the bare chip holds.
 */
function Blocks({ on, most, name, chip }: NonNullable<ReturnType<typeof chipBlocks>>) {
  return (
    <>
      <div className={`ps-cells${most > 60 ? " is-two" : ""}`} style={{ "--n": most > 60 ? Math.ceil(most / 2) : most } as CSSProperties} aria-hidden="true">{Array.from({ length: most }, (_, i) => <i key={i} className={i < on ? undefined : "off"} />)}</div>
      <p className="ps-note" data-fact="gpu.computeUnits" title={on === most ? `No card with the ${chip} chip has more` : `The ${name.replace(/^(GeForce|Radeon) /, "")} has the most on this chip`}>{on === most ? `All ${on}` : `${on} of ${most}`} compute units on</p>
    </>
  );
}

/** What it's set to beside what it came with, as GPU-Z lays them out, then what that adds up to. */
function Clocks() {
  const { rows } = useSheet();
  const cols = ([["base", "defaultBase", "Base"], ["game", undefined, "Game"], ["boost", "defaultBoost", "Boost"], ["memory", "defaultMemory", "Memory"]] as const).filter(([id]) => typeof rows.get(`gpu.clock.${id}`)?.value === "number");
  const cell = (id: string | undefined): MiniCell | null => { const r = id === undefined ? undefined : rows.get(`gpu.clock.${id}`); return typeof r?.value === "number" ? { text: mhzDigits(r.value), fact: r.id } : null; };
  const usual = cols.some(([, was]) => was && cell(was)), over = rows.get("gpu.clock.overclock")?.text;
  // What the driver has set, apart from what's only published for the model.
  const by = (list: boolean) => cols.map(([id]) => ((rows.get(`gpu.clock.${id}`)?.from === "list") === list ? cell(`${id}`) : null));
  const set = ([["set", "Set to", by(false)], ["listed", "Looked up", by(true)]] as const).filter(([, , cells]) => cells.some(Boolean)).map(([key, name, cells]) => ({ key, cells: [name, ...cells] }));
  const drawn = cols.flatMap(([id, was]) => [`gpu.clock.${id}`, ...(was && cell(was) ? [`gpu.clock.${was}`] : [])]);
  return (
    <SheetCard title="Clocks" note="MHz" always={cols.length > 0} drawn={drawn}
      words={{ "gpu.clock.max": { name: "Highest allowed" }, "gpu.clock.rated": { name: "Reference" }, ...(over?.startsWith("None") ? { "gpu.clock.overclock": { children: "None" } } : {}) }}
      of={["gpu.clock.base", "gpu.clock.game", "gpu.clock.boost", "gpu.clock.memory", "gpu.clock.defaultBase", "gpu.clock.defaultBoost", "gpu.clock.defaultMemory", "gpu.clock.overclock", "gpu.clock.max", "gpu.clock.rated", "gpu.clock.shader", "gpu.pixelRate", "gpu.texelRate", "gpu.flops", "gpu.clock.states", "gpu.clock.curve"]}>
      {cols.length > 0 && <MiniTable label="Clocks, MHz" cols={[{ name: "", width: "27%" }, ...cols.map(([, , name]) => ({ name }))]}
        rows={[...set, ...(usual ? [{ key: "was", cells: ["Default", ...cols.map(([, was]) => { const c = cell(was); return c && { ...c, quiet: true }; })] }] : [])]} />}
    </SheetCard>
  );
}

function Memory({ now }: { now: GpuNow }) {
  const { rows } = useSheet();
  const size = useFact("gpu.memory.size").num, maker = useFact("gpu.memory.maker").text;
  const typed = rows.get("gpu.memory.type")?.value !== undefined;
  return (
    <SheetCard title="Video memory" of={["memory"]} drawn={maker && typed ? ["gpu.memory.maker"] : []}
      words={{ "gpu.memory.size": { name: "Size", ...(size !== undefined && size >= 1024 && size % 1024 === 0 ? { note: `${count(size)} MB` } : {}) }, "gpu.memory.type": { name: "Type", ...(maker ? { note: maker, noteId: "gpu.memory.maker" } : {}) }, "gpu.memory.rate": { name: "Full data rate" } }}>
      {size !== undefined && now.used !== undefined && now.used <= size && (
        <>
          <ScaleLine fill={now.used} max={size} text={`${whole(now.used)} of ${count(size)} MB in use`} />
          <LineEnds><span><b>{whole(now.used)} MB</b> in use</span><span>{whole(size - now.used)} MB free</span></LineEnds>
        </>
      )}
    </SheetCard>
  );
}

function Power({ now }: { now: GpuNow }) {
  const { rows, noLive } = useSheet();
  const limit = useFigure("gpu.limit.power").num, most = useFigure("gpu.limit.powerMax").num, least = useFigure("gpu.limit.powerMin").num, usual = useFigure("gpu.limit.powerDefault").num;
  const top = most ?? limit ?? usual, set = limit ?? usual;
  const range = rows.get("gpu.limit.powerRange")?.value !== undefined && least !== undefined && most !== undefined;
  const drawn = [...(top !== undefined && limit !== undefined ? ["gpu.limit.power"] : []), ...(range ? ["gpu.limit.powerMin", "gpu.limit.powerMax"] : [])];
  return (
    <SheetCard title="Limits" of={["gpu.limit.power", "gpu.limit.powerDefault", "gpu.limit.powerRange", "gpu.limit.powerMin", "gpu.limit.powerMax"]} drawn={drawn} always={top !== undefined}
      words={{ "gpu.limit.powerRange": { name: "Can be set to", ...(range ? { note: `${watts(least!)} to ${watts(most!)}`, noteId: "gpu.limit.powerMin gpu.limit.powerMax" } : {}) }, "gpu.limit.powerDefault": { name: "Comes with" } }}>
      {top !== undefined && set !== undefined && (
        <>
          <ScaleLine now={now.watts} ticks={[set]} max={top} text={`${now.watts === undefined ? "" : `${watts(now.watts)} now, on a line to `}${watts(top)}. The limit is set to ${watts(set)}.`} />
          <LineEnds><span>{now.watts === undefined ? noLive ?? "No reading now" : <><b>{watts(now.watts)}</b> now</>}</span><span data-fact="gpu.limit.power"><b>{watts(set)}</b> limit</span></LineEnds>
        </>
      )}
    </SheetCard>
  );
}

/** GB/s each lane moves, by the PCI Express specs' own rates and coding. */
const LANE: Record<string, number> = { "1": 0.25, "2": 0.5, "3": 0.985, "4": 1.969, "5": 3.938, "6": 7.563 };
/** "PCIe 4.0 x16" or a sensor's "x16 1.1", as what it moves. */
function linkOf(text: string | undefined): { gen: string; lanes: number; rate: number } | null {
  const m = /PCIe (\d)(\.\d)? x(\d+)/.exec(text ?? ""), n = /x(\d+) (\d)(\.\d)/.exec(text ?? "");
  const [g, dot, l] = m ? [m[1], m[2] ?? ".0", m[3]] : n ? [n[2], n[3], n[1]] : [];
  const lane = g && LANE[g];
  return lane ? { gen: `${g}${dot}`, lanes: Number(l), rate: lane * Number(l) } : null;
}

/** What the card can move, what its slot can, and what runs now. */
function SlotLink({ slow, live }: { slow?: string; live?: string }) {
  const card = linkOf(useFigure("gpu.bus.card").text), slot = linkOf(useFigure("gpu.bus.slot").text), read = useFact("gpu.bus.now").text, now = linkOf(live) ?? linkOf(read);
  const bar = (name: string, l: ReturnType<typeof linkOf>, fact: string, more: Partial<LinkBar> = {}): LinkBar[] => (l ? [{ name, text: `x${l.lanes} ${l.gen}`, rate: l.rate, says: `${l.rate.toFixed(1)} GB/s`, fact, ...more }] : []);
  const bars = [...bar("Card", card, "gpu.bus.card"), ...bar("Slot", slot, "gpu.bus.slot"), ...bar("Now", now, "gpu.bus.now", { now: true, look: !!slow })];
  return (
    <SheetCard title="Link" drawn={bars.map((b) => b.fact!)} note={!slow && /rest/.test(read ?? "") && now && card && now.gen !== card.gen && now.rate < (slot?.rate ?? card.rate) ? "Slower at rest" : undefined}
      of={["gpu.bus.card", "gpu.bus.slot", "gpu.bus.now", "gpu.bus.interface", "gpu.bus.reach", "gpu.bus.location"]} words={{ "gpu.bus.reach": { name: "Fastest in this PC" }, "gpu.bus.location": { name: "Location" } }}>
      {bars.length > 0 && <LinkBars label="Link" bars={bars} />}
      {slow && <p className="ps-note is-look">{slow}</p>}
    </SheetCard>
  );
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
      {(a.state === "on" || a.state === "off") && <RebarWindow on={a.state === "on"} />}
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
    <SheetCard title="BIOS and IDs" drawn={likely ? ["gpu.model"] : []} of={["gpu.name", "gpu.model", "gpu.maker", "gpu.bios", "gpu.uefi", "gpu.ids", ...inside]}
      words={{ "gpu.name": { name: "Name in Windows" }, "gpu.maker": { name: "Sold by" }, "gpu.uefi": { name: "UEFI in the VBIOS" } }}
      after={main && pc.kind === "tower" && card && (card.shape.source !== "detected" || likely) && <div data-fact={likely ? "gpu.model" : undefined}><CardModel model={card.shape.model} source={card.shape.source} likely={card.shape.likely} /></div>} />
  );
}

/** The driver as GPU-Z's first page has it, and the screens on the card. The rest of what Windows says of it is behind its door, and its older versions on the Driver tab. */
function Driver() {
  const { pc } = useApp();
  const { rows, coming } = useSheet();
  const signed = useFact("gpu.driver.signature").text;
  const ids = ["gpu.driver.version", "gpu.driver.windows", "gpu.driver.date", "gpu.driver.kind", "gpu.driver.scheduling", "gpu.sli", "gpu.outputs"];
  const has = ids.flatMap((id) => { const r = rows.get(id); return r && (r.value !== undefined || (coming && r.why === "old")) ? [r] : []; });
  const words: RowWords = { "gpu.driver.version": { name: "Version" }, "gpu.driver.date": { name: "Date" }, "gpu.driver.kind": { name: "Type", ...(signed ? { note: `${signed} signed`, noteId: "gpu.driver.signature" } : {}) }, "gpu.sli": { name: "SLI or CrossFire" }, "gpu.outputs": { name: "Screens" } };
  if (!has.length) return null;
  const os: SheetRow = { id: "pc.os", label: "Runs on", text: `${pc.os}${rows.get("gpu.rebar.os64")?.value === true ? ", 64-bit" : ""}`, value: pc.os, from: "pc", is: "own" };
  const at = has.filter((r) => r.id.startsWith("gpu.driver.")).length;
  return (
    <section className="ps-card" aria-labelledby="gpu-drv-h">
      <div className="ps-h"><h2 id="gpu-drv-h">Driver</h2></div>
      <FactRows label="Driver" rows={[...has.slice(0, at), os, ...has.slice(at)]} words={words} />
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
