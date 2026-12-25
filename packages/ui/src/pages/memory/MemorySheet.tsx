// The memory's page: what it runs at against what it was sold as, then every slot, its timings beside the profiles its sticks
// list, and the rest of what's known. Facts come from its sheet (packages/core/src/sheet/fields/ram.json).
import { useMemo } from "react";
import { bandwidthAt, formatTemp, freeSlots, memorySlots, memorySpeed, memoryTimings, ratingWords, oneKit, stickTable, type MemorySlot, type SheetRow, type StickTable, type TimingTable, type UnitFacts } from "@rig/core";
import { ReadFailed } from "../../reads";
import { useApp, useTempUnit } from "../../state";
import { lastOnly } from "../../heatWords";
import { Cols, DataTable, Doors, FactRows, Figures, LiveRows, MiniTable, PartSheet, SheetCard, Stack, Stacks, UnitScope, useFact, useFigure, useRowsOf, type MiniCell, type SheetProps } from "../../components/sheet";
import { LookMark } from "../../components/sheet/parts";
import { useBoardChecks } from "../board/BoardView";
import { useBoardShape } from "../board/boardStage";
import { partOf, useUpgrades } from "../upgrades/PCUpgrades";
import { useSensorRows } from "../sensorRows";
import { Timings } from "./Timings";

/** The facts the timings table draws, and the ones about how it's fitted. */
const TIMED = ["ram.speed", "ram.voltage"];
const FITTED = ["ram.sticks", "ram.slots", "ram.slotMap", "ram.alike"];
/** What the slots' own table says of each stick. */
const SLOTTED = ["ram.size", "ram.maker", "ram.part", "ram.ratedSpeed", "ram.ratedCas", "ram.now"];
const LIVE = ["ram.used", "ram.available", "ram.committed", "ram.commitLeft", "ram.page.used", "ram.page.total"];

export function MemorySheet({ unit: first, units: given, ...rest }: SheetProps) {
  const { pc } = useApp();
  // Before the first answer there's one empty unit: it stands for all of the memory, so its rows keep their places.
  const unit = useMemo((): UnitFacts => (first.kind ? first : { ...first, kind: "all" }), [first]);
  const units = useMemo(() => given.map((u) => (u === first ? unit : u)), [given, first, unit]);
  const slots = useMemo(() => memorySlots(units, pc.readings), [units, pc.readings]);
  const timings = useMemo(() => memoryTimings(units), [units]), table = useMemo(() => stickTable(units), [units]);
  // A matched kit is one unit here: said, found and copied once.
  const kit = useMemo(() => oneKit(units), [units]);
  const shown = useMemo(() => (kit ? [unit, kit] : units), [unit, kit, units]), sticks = shown.filter((u) => u !== unit);
  const soldered = !slots && sticks.some((u) => u.kind === "soldered");
  const rows = useSensorRows("ram", rest.part), live = useRowsOf(rows, LIVE);
  const used = rows.find((r) => r.id === "ram.used")?.reading?.value ?? undefined;
  return (
    <PartSheet {...rest} unit={unit} units={shown}>
      <div className={`lv-flat${lastOnly(pc) ? " is-last" : ""}`}>
        <Figs units={units} used={used} last={lastOnly(pc)} free={slots?.some((s) => s.free)} slower={!!timings?.slower} best={timings?.best?.name} />
        {slots && <Slots slots={slots} />}
        {slots && <Fitted />}
        {soldered && table && <Sticks table={table} units={sticks} />}
        <div className="lv-two">
          {!soldered && <TimingsCard table={timings} />}
          <Now units={units} timings={timings} soldered={soldered} />
          {soldered && <Room slots={null} soldered />}
        </div>
        <Stacks>
          <Stack>{!soldered && <Room slots={slots} />}</Stack>
          <Stack><LiveRows title="In use now" rows={live} /></Stack>
          <Stack>{!soldered && <Worth />}</Stack>
        </Stacks>
        {!soldered && table && <Sticks table={table} units={sticks} slotted={!!slots} />}
      </div>
      {!table && <Doors />}
    </PartSheet>
  );
}

const one = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** What it runs at against what it was sold as, how much is in use, over how many channels, and the board's voltage for it. */
function Figs({ units, used, last, free, slower, best }: { units: UnitFacts[]; used?: number; last: boolean; free?: boolean; slower: boolean; best?: string }) {
  const { pc } = useApp();
  const total = useFact("ram.total"), sticks = useFact("ram.sticks").text, mts = useFact("ram.speed").num, volts = useFact("ram.voltage").num, channels = useFact("ram.channels").text, most = useFigure("ram.bandwidth").text;
  const kit = memorySpeed(units), roads = { Single: 1, Dual: 2, Triple: 3, Quad: 4 }[/^\w+/.exec(channels ?? "")?.[0] ?? ""] ?? Number(/^\d+/.exec(channels ?? "")?.[0]);
  const gb = total.num && total.num % 1024 === 0 ? `${total.num / 1024} GB` : total.text;
  const rated = kit?.rated && `ated ${ratingWords(kit.rated)}, by ${kit.rated.by === "its part number" ? "the part number" : "the sticks' own list"}`;
  return (
    <Figures label={last ? "At the last reading" : "Now"} figures={[
      mts !== undefined && { name: "Speed now", value: mts, unit: "MT/s", look: slower, ...(slower ? { of: best ? `${best} is off` : rated ? `Under its rating. R${rated}` : "Under its kit's speed" } : rated ? { of: kit.overclocked ? `Overclocked, r${rated}` : `R${rated}` } : units.some((u) => u.kind === "stick") ? { of: "Rated speed unknown" } : {}) },
      used !== undefined ? { name: "In use", value: one(used), unit: "GB", look: !!pc.issues?.some((i) => i.id === "mem-full"), ...(gb ? { of: `of ${gb}${total.num ? `, ${Math.round(Math.min(1, (used * 1024) / total.num) * 100)}%` : ""}` } : {}) }
        : gb !== undefined && { name: "Memory", value: gb, ...(sticks ? { of: sticks } : {}) },
      !!roads && { name: "Channels", value: roads, look: roads === 1 && free, ...(most ? { of: `${most} at most` } : {}) },
      volts !== undefined && { name: "Voltage", value: volts.toFixed(2), unit: "V", of: "as the board reports" },
    ]} />
  );
}

/** Every slot in the board's order with the stick in it: what it was sold as beside what it runs at. */
function Slots({ slots }: { slots: MemorySlot[] }) {
  const unit = useTempUnit(), heat = slots.some((s) => s.temp !== undefined);
  const size = (mb: number) => (mb >= 1024 ? `${Number((mb / 1024).toFixed(1))} GB` : `${mb} MB`);
  return (
    <SheetCard title="Slots" note="Speeds in MT/s" of={[]} always className="mem-slots">
      <div data-fact={SLOTTED.join(" ")}>
        <MiniTable stack label="Memory slots" cols={[{ name: "Slot" }, { name: "Size" }, { name: "Maker", left: true }, { name: "Part number", left: true }, { name: "Rated" }, { name: "Runs at", now: true }, ...(heat ? [{ name: unit === "f" ? "°F" : "°C" }] : [])]}
          rows={slots.map((s, i) => ({ key: `${s.name}-${i}`, cells: [s.name || `Slot ${i + 1}`, ...(s.free ? [{ text: "Free", quiet: true }, ...Array<MiniCell>(heat ? 5 : 4).fill({ text: "", quiet: true })]
            : [s.mb ? size(s.mb) : null, s.maker ?? null, s.partNumber ?? null, s.rated ? ratingWords(s.rated) : { text: "Unknown", quiet: true }, s.now ? String(s.now) : null, ...(heat ? [s.temp === undefined ? null : formatTemp(s.temp, unit, { mark: "none" })] : [])])] }))} />
      </div>
    </SheetCard>
  );
}

/** What's worth changing about how they're fitted, in the words of the board's Slots tab, which says how. */
function Fitted() {
  const { pc, set } = useApp();
  // Its speed is Home's finding, on the line under the name.
  const checks = useBoardChecks(useBoardShape()).filter((c) => c.group === "memory" && !(c.key === "mem-speed" && pc.issues?.some((i) => i.id === "mem-slow")));
  if (!checks.length) return null;
  return <ul className="mem-checks">{checks.map((c) => <li key={c.key}><LookMark />{c.title}<button type="button" className="btn sm" aria-label={`See what to do: ${c.title}`} onClick={() => set({ selected: "motherboard", tab: "slots" })}>See what to do</button></li>)}</ul>;
}

function TimingsCard({ table }: { table: TimingTable | null }) {
  return (
    <SheetCard title="Timings" note={table && table.cols.length > 1 ? "In ticks unless it says" : undefined} of={TIMED} drawn={table ? TIMED : []} always={!!table}>
      {table && <Timings table={table} />}
    </SheetCard>
  );
}

function Now({ units, timings, soldered }: { units: UnitFacts[]; timings: TimingTable | null; soldered: boolean }) {
  const best = timings?.best, could = bandwidthAt(units, best?.mts), profile = useFigure("ram.profile").text;
  // The timings have it already, unless there's more to say than the rate.
  const rate = useFact("ram.cr").text, said = !!timings && !!rate && !rate.includes(",");
  return (
    <SheetCard title="Right now" of={["ram.profile", "ram.fast", "ram.timings", ...(timings && !soldered ? [] : TIMED), "ram.type", "ram.channels", "ram.clock", "ram.cr", "ram.gear", "ram.uncore", "ram.live", "ram.latency", "ram.bandwidth", "ram.ecc", ...(soldered ? FITTED : [])]} drawn={said ? ["ram.cr"] : []}
      words={{ "ram.profile": { name: "Profile" }, "ram.timings": { name: "Listed timings" }, "ram.clock": { name: "Memory clock" }, "ram.latency": { note: profile ? "as listed" : undefined }, "ram.bandwidth": could ? { note: `${could} with ${best!.name}` } : {} }} />
  );
}

function Room({ slots, soldered }: { slots: MemorySlot[] | null; soldered?: boolean }) {
  const free = freeSlots(slots), usable = useFact("ram.usable").num;
  return (
    <SheetCard title={soldered ? "In Windows" : "Room for more"} of={[...(soldered ? [] : FITTED), "ram.total", "ram.max", "ram.usable", "ram.reserved"]}
      words={{ "ram.max": { name: "Board takes up to" }, "ram.slotMap": { name: "Slot by slot" }, ...(usable && usable >= 1024 ? { "ram.usable": { children: `${(usable / 1024).toFixed(1)} GB`, note: `${usable.toLocaleString("en-US")} MB` } } : {}) }} always={free !== undefined}>
      {free !== undefined && <dl className="ps-rows is-over"><div className="ps-row"><dt>Free slots</dt><dd>{free}</dd></div></dl>}
    </SheetCard>
  );
}

/** Whether more memory is worth buying, with the way to the ideas; or that Rig is still looking, or couldn't. */
function Worth() {
  const { pc, set } = useApp();
  const ups = useUpgrades(), idea = ups.list?.find((u) => partOf(u, pc) === "ram");
  if (ups.read.state === "failed") return <ReadFailed read={ups.read} what="upgrade ideas" />;
  return (
    <section className="ps-card" aria-label="What fits">
      <div className="ps-h"><h2>What fits</h2></div>
      <p className="ps-sub">{idea ? idea.title : ups.list ? "Nothing worth adding now" : "Looking for an upgrade…"}</p>
      {idea && <button type="button" className="btn ghost sm ps-hang" onClick={() => set({ tab: "upgrade" })}>See the upgrade</button>}
    </section>
  );
}

/** The one word that says where all these values came from ("by its part number"), when it's the same for each. */
const sameSource = (cells: { said?: string }[]) => (cells.every((c) => c.said === cells[0].said) ? cells[0].said : undefined);

/** Matching sticks share one list; unlike ones get a column each, with what differs first. */
function Sticks({ table, units, slotted }: { table: StickTable; units: UnitFacts[]; /** The slots' table has their size, speed and part numbers. */ slotted?: boolean }) {
  const front = table.groups.filter((g) => !g.deep).flatMap((g) => g.rows).filter((r) => !slotted || !SLOTTED.includes(r.row.id));
  const ids = front.map((r) => r.row.id);
  const soldered = units[0].kind === "soldered";
  // What each stick has of its own gets a row for each.
  const own = (r: (typeof front)[number]) => r.cells.map((c, i): SheetRow => ({ ...c, id: `${c.id}@${table.slots[i]}`, label: `${c.label}, ${table.slots[i]}` }));
  const words = Object.fromEntries(front.filter((r) => r.differs).flatMap(own).map((r) => [r.id, { noteId: r.id.replace(/@.*/, "") }]));
  if (table.same) {
    const has = front.flatMap((r): SheetRow[] => (!r.differs ? [r.row] : own(r))).filter((r) => r.value !== undefined), third = Math.ceil(has.length / 3);
    return (
      <UnitScope unit={units[0]}>
        <SheetCard title={soldered ? "Soldered memory" : table.slots.length > 1 ? "More about the sticks" : "More about the stick"} note={table.says ? <span data-fact="ram.alike">{table.says}</span> : soldered ? "Can't be upgraded" : undefined} of={ids} drawn={ids}>
          <Cols>{[0, 1, 2].map((i) => <FactRows key={i} rows={has.slice(i * third, (i + 1) * third)} label={["Sticks", "More about the sticks", "The rest about the sticks"][i]} words={words} />)}</Cols>
        </SheetCard>
        {!soldered && <Doors />}
      </UnitScope>
    );
  }
  const shared = front.filter((r) => !r.differs && !r.row.serial && r.row.id !== "ram.slot" && r.row.value !== undefined).map((r) => r.row), third = Math.ceil(shared.length / 3);
  const unlike = front.filter((r) => r.differs && !r.row.serial && r.row.id !== "ram.slot");
  return (
    <div className="ps-stack">
      <UnitScope unit={units[0]}>
        <SheetCard title="More about the sticks" note={<span data-fact="ram.alike">{table.says}</span>} of={ids} drawn={ids}>
          {unlike.length > 0 && <div className="stick-table" data-fact={unlike.map((r) => r.row.id).join(" ")}>
            <DataTable label="Sticks" table={{
              cols: ["Slot", ...unlike.map((r) => { const by = sameSource(r.cells); return by ? `${r.row.label}, ${by}` : r.row.label; })],
              rows: table.slots.map((s, i) => [s, ...unlike.map((r) => { const c = r.cells[i]; return c.text === undefined ? null : c.said && !sameSource(r.cells) ? `${c.text}, ${c.said}` : c.text; })]),
            }} />
          </div>}
          <p className="ps-note">The same on every stick</p>
          <Cols>{[0, 1, 2].map((i) => <FactRows key={i} rows={shared.slice(i * third, (i + 1) * third)} label={["The same on every stick", "More that's the same", "The rest that's the same"][i]} />)}</Cols>
          <FactRows rows={front.filter((r) => r.row.serial || r.row.id === "ram.slot").flatMap(own)} label="Slots and serial numbers" words={words} />
        </SheetCard>
      </UnitScope>
      <Cols>{units.map((u, i) => <UnitScope key={u.id} unit={u}><section className="mem-each" aria-label={`Everything ${table.slots[i]} says`}><h3>{table.slots[i]}</h3><Doors /></section></UnitScope>)}</Cols>
    </div>
  );
}
