// The graphics card's Specs: everything GPU-Z's first page says, in cards that each draw their one idea (layout A in
// docs/architecture.md, Part sheets). What the driver says beyond that is a press away, by its subject.
import { useMemo } from "react";
import { builtIn, cardLive, chipBlocks, memoryClockNow, rebarAdvice, type Reading, type RebarAdvice, type SheetRow } from "@rig/core";
import { useApp } from "../../state";
import { Doors, FactRows, HasList, LineEnds, LinkBars, MiniTable, PartSheet, ScaleLine, SheetCard, Stack, Stacks, StepList, useFact, useSheet, type LinkBar, type MiniCell, type RowWords, type SheetProps } from "../../components/sheet";
import { ShimmerLine } from "../../components/sheet/parts";
import { openDetail } from "../../components/DetailSheet";
import { CardModel } from "./CardPick";
import { useCard } from "./gpuStage";
import { HEADS, RebarSheet } from "./RebarSheet";

const count = (n: number) => n.toLocaleString("en-US");
const whole = (n: number) => count(Math.round(n));
const watts = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} W`;

/** The first of the chip's sensors of a kind whose name fits, while it reads something. */
const reads = (readings: readonly Reading[], type: Reading["type"], name: RegExp) => readings.find((r) => r.type === type && r.value != null && name.test(r.name))?.value ?? undefined;

export function GpuSheet(props: SheetProps) {
  const { pc } = useApp();
  const main = props.unit === props.units[0] || !!props.unit.main;
  const readings = useMemo(() => (main ? (pc.readings ?? []).filter((r) => r.part === "gpu") : (pc.otherReadings ?? []).filter((r) => r.unit === props.unit.name)), [main, pc.readings, pc.otherReadings, props.unit.name]);
  const board = pc.parts?.motherboard?.name;
  const advice = useMemo(() => rebarAdvice(props.unit, board), [props.unit, board]);
  const inside = builtIn(props.unit);
  // Three to a stack, picked so they end level: a card's three are within a row or two of each other. A chip inside the
  // processor has no power of its own to show, so what it can run fills that place.
  return (
    <PartSheet {...props} what={inside ? "this chip" : props.what} readings={readings} noLive={main && props.part.asleep ? "Asleep" : undefined} picture={["driver"]}>
      <Stacks>
        <Stack><Chip /><Ids main={main} />{!inside && <Can />}</Stack>
        <Stack><Clocks /><Memory /><Rebar advice={advice} /></Stack>
        <Stack><SlotLink main={main} /><Power />{inside && <Can />}<Driver /></Stack>
      </Stacks>
      <Doors title="Everything the driver says" />
      <RebarSheet advice={advice} />
    </PartSheet>
  );
}

const COUNTS: [id: string, name: string][] = [["gpu.shaders", "Shaders"], ["gpu.tmus", "TMUs"], ["gpu.rops", "ROPs"], ["gpu.rtCores", "RT cores"], ["gpu.aiCores", "AI cores"]];
const CHIP_WORDS: RowWords = { "gpu.code": { name: "Chip" }, "gpu.released": { name: "On sale since" } };

/** The chip: its counts big, one mark for each of its blocks, then what it is. */
function Chip() {
  const s = useSheet();
  const blocks = useMemo(() => chipBlocks(s.unit), [s.unit]);
  const rev = useFact("gpu.revision").text, fab = useFact("gpu.fab").text, units = useFact("gpu.computeUnits").text;
  const counts = COUNTS.filter(([id]) => { const r = s.rows.get(id); return r?.value !== undefined || (s.coming && r?.why === "old"); });
  const drawn = [...counts.map(([id]) => id), ...(rev ? ["gpu.revision"] : []), ...(fab ? ["gpu.fab"] : []), ...(blocks && units ? ["gpu.computeUnits"] : [])];
  const words: RowWords = { ...CHIP_WORDS,
    ...(rev ? { "gpu.code": { name: "Chip", note: `rev. ${rev}`, noteId: "gpu.revision" } } : {}),
    ...(fab ? { "gpu.process": { note: fab, noteId: "gpu.fab" } } : {}) };
  // Without the row a note would sit on, the note is a fact of its own again.
  const kept = drawn.filter((id) => !(id === "gpu.revision" && s.rows.get("gpu.code")?.value === undefined) && !(id === "gpu.fab" && s.rows.get("gpu.process")?.value === undefined));
  return (
    <SheetCard title="Chip" words={words} drawn={kept}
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
  const words = on === most ? `All ${on} compute units on: no card with the ${chip} chip has more` : `${on} compute units on. The most on this chip is ${most}, on the ${name.replace(/^(GeForce|Radeon) /, "")}`;
  return (
    <>
      <div className={`ps-cells${most > 60 ? " is-two" : ""}`} style={{ "--n": most > 60 ? Math.ceil(most / 2) : most } as React.CSSProperties} aria-hidden="true">{Array.from({ length: most }, (_, i) => <i key={i} className={i < on ? undefined : "off"} />)}</div>
      <p className="ps-note" data-fact="gpu.computeUnits">{words}</p>
    </>
  );
}

function Ids({ main }: { main: boolean }) {
  const { pc } = useApp();
  const card = useCard();
  // A model Rig worked out is said once, as the guess it is.
  const likely = main && pc.kind === "tower" && !!card?.shape.likely;
  return (
    <SheetCard title="BIOS and IDs" drawn={likely ? ["gpu.model"] : []} of={["gpu.name", "gpu.model", "gpu.maker", "gpu.bios", "gpu.uefi", "gpu.ids"]}
      words={{ "gpu.name": { name: "Name in Windows" }, "gpu.maker": { name: "Sold by" }, "gpu.uefi": { name: "UEFI in the VBIOS" } }}
      after={main && pc.kind === "tower" && card && (card.shape.source !== "detected" || likely) && <div data-fact={likely ? "gpu.model" : undefined}><CardModel model={card.shape.model} source={card.shape.source} likely={card.shape.likely} /></div>} />
  );
}

/** What it's set to against what it runs at now. */
function Clocks() {
  const { readings, unit, rows, noLive } = useSheet();
  const base = useFact("gpu.clock.base"), boost = useFact("gpu.clock.boost"), game = useFact("gpu.clock.game"), memory = useFact("gpu.clock.memory");
  const usual = ["gpu.clock.defaultBase", "gpu.clock.defaultBoost", "gpu.clock.defaultMemory"].map((id) => rows.get(id)).filter((r): r is SheetRow => typeof r?.value === "number");
  const over = useFact("gpu.clock.overclock").text;
  const now = reads(readings, "clock", /^gpu core$|^gpu$|graphics/i), raw = reads(readings, "clock", /^gpu memory$/i);
  // The helper counts it GPU-Z's way under a name of its own. An older one gives only the driver's count.
  const mem = reads(readings, "clock", /^gpu memory clock$/i) ?? (raw === undefined ? undefined : memoryClockNow(unit, raw));
  const cell = (f: { num?: number }, fact: string): MiniCell | null => (f.num === undefined ? null : { text: count(f.num), fact });
  const live = (v: number | undefined): MiniCell | null => (v === undefined ? (noLive ? { text: noLive, quiet: true } : null) : { text: whole(v) });
  const nows = now !== undefined || mem !== undefined || !!noLive;
  const cols = [{ name: "" }, ...(base.num !== undefined || memory.num !== undefined ? [{ name: "Base" }] : []), ...(game.num !== undefined ? [{ name: "Game" }] : []), ...(boost.num !== undefined ? [{ name: "Boost" }] : []), ...(nows ? [{ name: "Now", now: true }] : [])];
  const row = (key: string, name: string, b: MiniCell | null, g: MiniCell | null, t: MiniCell | null, n: MiniCell | null) => ({
    key, cells: [name, ...(cols.some((c) => c.name === "Base") ? [b] : []), ...(game.num !== undefined ? [g] : []), ...(boost.num !== undefined ? [t] : []), ...(nows ? [n] : [])],
  });
  const table = [
    ...(base.num !== undefined || boost.num !== undefined || now !== undefined ? [row("gpu", "GPU", cell(base, "gpu.clock.base"), cell(game, "gpu.clock.game"), cell(boost, "gpu.clock.boost"), live(now))] : []),
    ...(memory.num !== undefined || mem !== undefined ? [row("mem", "Memory", cell(memory, "gpu.clock.memory"), null, null, live(mem))] : []),
  ];
  const same = !!over && /^None/.test(over), defaults = usual.map((r) => count(r.value as number));
  const list = defaults.length > 1 ? `${defaults.slice(0, -1).join(", ")} and ${defaults[defaults.length - 1]}` : defaults[0];
  const drawn = [...(["base", "boost", "game", "memory"] as const).map((x) => `gpu.clock.${x}`), ...usual.map((r) => r.id), ...(over && usual.length ? ["gpu.clock.overclock"] : [])];
  return (
    <SheetCard title="Clocks" note="MHz" always={table.length > 0} drawn={drawn} words={{ "gpu.clock.max": { name: "Highest allowed" }, "gpu.clock.rated": { name: "The chip maker's own" } }}
      of={["gpu.clock.base", "gpu.clock.game", "gpu.clock.boost", "gpu.clock.memory", "gpu.clock.defaultBase", "gpu.clock.defaultBoost", "gpu.clock.defaultMemory", "gpu.clock.overclock", "gpu.clock.rated", "gpu.clock.max", "gpu.clock.shader", "gpu.pixelRate", "gpu.texelRate", "gpu.flops", "gpu.clock.states", "gpu.clock.curve"]}>
      {table.length > 0 && <MiniTable label="Clocks, MHz" cols={cols} rows={table} />}
      {usual.length > 0 && (
        <p className="ps-note" data-fact={[...usual.map((r) => r.id), "gpu.clock.overclock"].join(" ")}>
          {over && !same && <b className="ps-strong">Overclocked: {over.charAt(0) === "G" ? over : over.charAt(0).toLowerCase() + over.slice(1)}. </b>}
          Its defaults are {list}{same && ", so it isn't overclocked"}
        </p>
      )}
    </SheetCard>
  );
}

function Memory() {
  const { readings, rows } = useSheet();
  const size = useFact("gpu.memory.size").num, maker = useFact("gpu.memory.maker").text;
  const used = reads(readings, "data", /^gpu memory used$/i), usedMb = used === undefined ? undefined : used * 1024;
  const typed = rows.get("gpu.memory.type")?.value !== undefined;
  return (
    <SheetCard title="Memory" of={["memory"]} drawn={maker && typed ? ["gpu.memory.maker"] : []}
      words={{ "gpu.memory.size": { name: "Size", ...(size !== undefined && size >= 1024 && size % 1024 === 0 ? { note: `${count(size)} MB` } : {}) }, "gpu.memory.type": { name: "Type", ...(maker ? { note: maker, noteId: "gpu.memory.maker" } : {}) }, "gpu.memory.rate": { name: "Data rate" } }}>
      {size !== undefined && usedMb !== undefined && usedMb <= size && (
        <>
          <ScaleLine fill={usedMb} max={size} text={`${whole(usedMb)} of ${count(size)} MB in use`} />
          <LineEnds><span><b>{whole(usedMb)} MB</b> in use</span><span>{whole(size - usedMb)} MB free</span></LineEnds>
        </>
      )}
    </SheetCard>
  );
}

const CAN = ["gpu.api.directx", "gpu.api.raytracing", "gpu.api.vulkan", "gpu.api.opengl", "gpu.api.opencl", "gpu.api.cuda", "gpu.api.directcompute", "gpu.api.directml", "gpu.api.physx"];
/** What games and apps can use it with: a tick and the version, or a dash for what this chip can't do. */
function Can() {
  const { rows } = useSheet();
  const all = CAN.flatMap((id) => rows.get(id) ?? []);
  // "Can't" is said by the dash; anything else that kept it from being read goes to the card's last line with its reason.
  const cant = all.filter((r) => r.value === undefined && r.why === "unsupported"), has = all.filter((r) => r.value !== undefined);
  return (
    <SheetCard title="It can run" of={CAN} drawn={has.map((r) => r.id)} said={cant.map((r) => r.id)}>
      <HasList label="What it can run" items={[...has, ...cant].map((r) => ({ key: r.id, has: r.value !== undefined, text: r.label, note: r.value === undefined ? undefined : r.text, fact: r.id, why: r.say ?? r.what }))} />
    </SheetCard>
  );
}

/** GB/s each lane moves, by the PCI Express specs' own rates and coding. */
const LANE: Record<string, number> = { "1": 0.25, "2": 0.5, "3": 0.985, "4": 1.969, "5": 3.938, "6": 7.563 };
/** "PCIe 4.0 x16", or "PCIe 1.1 x16, resting", as what it moves. */
function linkOf(text: string | undefined): { gen: string; lanes: number; rate: number; resting: boolean } | null {
  const m = /PCIe (\d)(\.\d)? x(\d+)(.*)/.exec(text ?? "");
  const lane = m && LANE[m[1]];
  return m && lane ? { gen: `${m[1]}${m[2] ?? ".0"}`, lanes: Number(m[3]), rate: lane * Number(m[3]), resting: /rest/.test(m[4]) } : null;
}

/** What the card can move, what its slot can, and what runs now. */
function SlotLink({ main }: { main: boolean }) {
  const { pc } = useApp();
  const card = linkOf(useFact("gpu.bus.card").text), slot = linkOf(useFact("gpu.bus.slot").text), now = linkOf(useFact("gpu.bus.now").text);
  // On fewer lanes than both ends have, as Windows says it: the one thing about a link that's worth a look.
  const slow = main && pc.board?.gpuLink ? cardLive([], { link: pc.board.gpuLink }).link : undefined;
  const bar = (name: string, l: ReturnType<typeof linkOf>, fact: string, more: Partial<LinkBar> = {}): LinkBar[] => (l ? [{ name, text: `x${l.lanes} ${l.gen}`, rate: l.rate, says: `${l.rate.toFixed(1)} GB/s`, fact, ...more }] : []);
  const bars = [...bar("Card", card, "gpu.bus.card"), ...bar("Slot", slot, "gpu.bus.slot"), ...bar("Now", now, "gpu.bus.now", { now: true, look: slow?.slow })];
  return (
    <SheetCard title="Slot link" drawn={bars.map((b) => b.fact!)}
      of={["gpu.bus.card", "gpu.bus.slot", "gpu.bus.now", "gpu.bus.interface", "gpu.bus.reach", "gpu.bus.limit", "gpu.bus.location"]} words={{ "gpu.bus.reach": { name: "Fastest in this PC" }, "gpu.bus.location": { name: "Location" } }}>
      {bars.length > 0 && <LinkBars label="Slot link" bars={bars} />}
      {slow?.slow ? <p className="ps-note is-look">{slow.says}</p> : now?.resting && <p className="ps-note">It slows at rest to save power.</p>}
    </SheetCard>
  );
}

const STATE_WORDS = { on: "On", off: "Off", cant: "Not for this card", unknown: "Not known" } as const;
/** Whether the processor reaches all of the card's memory at once, and the one thing to change when it doesn't. */
function Rebar({ advice: a }: { advice: RebarAdvice }) {
  const { rows, unit, coming } = useSheet();
  const on = rows.get("gpu.rebar.on"), bar1 = useFact("gpu.rebar.bar1"), size = useFact("gpu.memory.size");
  const left = a.checks.filter((c) => c.ok === false), right = a.checks.filter((c) => c.ok).length;
  const cant = a.state === "cant";
  // Still being read isn't "can't tell".
  if (coming && a.state === "unknown") return <SheetCard title="Resizable BAR" of={["gpu.rebar.on"]} />;
  // The window only comes in powers of two, so a 12 GB card opens one of 16.
  const reach = size.num && size.num >= 1024 && (bar1.num === undefined || bar1.num >= size.num) ? `all ${Math.round(size.num / 1024)} GB of the card's memory` : bar1.text ? `${bar1.text} of the card's memory` : "all of the card's memory";
  // Its other facts are the steps' own, in the sheet, so the card answers for the one that matters and points there. A
  // chip with no use for it has no steps, so what there is stands on the card.
  return (
    <SheetCard title="Resizable BAR" of={cant ? ["rebar"] : ["gpu.rebar.on"]} drawn={["gpu.rebar.on"]} said={cant ? [] : ["gpu.rebar.on"]} always={on?.value !== undefined}
      chip={<span className="ps-state" data-fact="gpu.rebar.on">{cant && builtIn(unit) ? "Not needed" : STATE_WORDS[a.state]}</span>}>
      {a.state === "on" ? <p className="ps-sub">The processor reaches {reach} at once.</p>
        : a.state === "off" && left.length ? (
          <StepList label="What Resizable BAR still needs" items={[
            { key: left[0].id, state: "todo", text: HEADS[left[0].id], more: MORE[left[0].id] },
            ...left.slice(1).map((c) => ({ key: c.id, state: "todo" as const, text: HEADS[c.id] })),
            ...(right ? [{ key: "right", state: "ok" as const, text: right === 1 ? "1 other step is right" : `The ${right} other steps are right` }] : []),
          ]} />
        ) : <p className="ps-sub">{a.next}</p>}
      {!cant && a.checks.length > 0 && <button type="button" className="btn ghost sm ps-hang" aria-haspopup="dialog" onClick={() => openDetail("rebar", "steps")}>{a.state === "off" ? "See the steps" : "See what it needs"}</button>}
    </SheetCard>
  );
}
const MORE: Partial<Record<RebarAdvice["checks"][number]["id"], string>> = { bios: "Worth a look if your board has the setting. Many from before 2021 got it only in an update, and some never did." };

function Power() {
  const { readings, rows, noLive } = useSheet();
  const limit = useFact("gpu.limit.power").num, most = useFact("gpu.limit.powerMax").num, least = useFact("gpu.limit.powerMin").num, usual = useFact("gpu.limit.powerDefault").num;
  const now = reads(readings, "power", /package|board|^gpu power$|^gpu$/i);
  const top = most ?? limit ?? usual, set = limit ?? usual;
  const range = rows.get("gpu.limit.powerRange")?.value !== undefined && least !== undefined && most !== undefined;
  const target = useFact("gpu.limit.temp").num, targets = useFact("gpu.limit.tempRange").text;
  const drawn = [...(top !== undefined && limit !== undefined ? ["gpu.limit.power"] : []), ...(range ? ["gpu.limit.powerMin", "gpu.limit.powerMax"] : []), ...(target !== undefined && targets ? ["gpu.limit.tempRange"] : [])];
  return (
    <SheetCard title="Power and heat" of={["limits"]} drawn={drawn} always={top !== undefined}
      words={{ "gpu.limit.powerRange": { name: "Can be set to", ...(range ? { note: `${watts(least!)} to ${watts(most!)}`, noteId: "gpu.limit.powerMin gpu.limit.powerMax" } : {}) }, "gpu.limit.powerDefault": { name: "Comes with" }, "gpu.limit.temp": { ...(targets ? { note: targets, noteId: "gpu.limit.tempRange" } : {}) } }}>
      {top !== undefined && set !== undefined && (
        <>
          <ScaleLine now={now} ticks={[set]} max={top} text={`${now === undefined ? "" : `${watts(now)} now, on a line to `}${watts(top)}. The limit is set to ${watts(set)}.`} />
          <LineEnds><span>{now === undefined ? noLive ?? "No reading now" : <><b>{watts(now)}</b> now</>}</span><span data-fact="gpu.limit.power"><b>{watts(set)}</b> limit</span></LineEnds>
        </>
      )}
    </SheetCard>
  );
}

/** The driver as GPU-Z's first page has it. The rest of what Windows says of it is behind its door, and its older versions on the Driver tab. */
function Driver() {
  const { pc } = useApp();
  const { rows, coming } = useSheet();
  const signed = useFact("gpu.driver.signature").text;
  const ids = ["gpu.driver.version", "gpu.driver.windows", "gpu.driver.date", "gpu.driver.kind", "gpu.driver.scheduling", "gpu.sli"];
  const has = ids.flatMap((id) => { const r = rows.get(id); return r && (r.value !== undefined || (coming && r.why === "old")) ? [r] : []; });
  const words: RowWords = { "gpu.driver.version": { name: "Version" }, "gpu.driver.date": { name: "Date" }, "gpu.driver.kind": { name: "Type", ...(signed ? { note: `${signed} signed`, noteId: "gpu.driver.signature" } : {}) }, "gpu.sli": { name: "SLI or CrossFire" } };
  if (!has.length) return null;
  const os: SheetRow = { id: "pc.os", label: "Runs on", text: `${pc.os}${rows.get("gpu.rebar.os64")?.value === true ? ", 64-bit" : ""}`, value: pc.os, from: "pc" };
  return (
    <section className="ps-card" aria-labelledby="gpu-drv-h">
      <div className="ps-h"><h2 id="gpu-drv-h">Driver</h2></div>
      <FactRows label="Driver" rows={[...has.slice(0, -1), os, has[has.length - 1]]} words={words} />
    </section>
  );
}
