// The memory's Specs page: which slot holds what, one table that puts what it runs at beside every profile its sticks
// list, and the sticks themselves, once when they're alike. Facts come from its sheet (packages/core/src/sheet/fields/ram.json).
import { useMemo } from "react";
import { bandwidthAt, freeSlots, memorySlots, memoryTimings, oneKit, stickTable, type MemorySlot, type SheetRow, type StickTable, type TimingTable, type UnitFacts } from "@rig/core";
import { ReadFailed } from "../../reads";
import { useApp } from "../../state";
import { Doors, FactRows, MiniTable, PartSheet, SheetCard, UnitScope, useFact, type SheetProps } from "../../components/sheet";
import { useBoardChecks } from "../board/BoardView";
import { useBoardShape } from "../board/boardStage";
import { partOf, useUpgrades } from "../upgrades/PCUpgrades";
import { SlotStrip } from "./SlotStrip";
import { Timings } from "./Timings";

/** The facts the timings table and the slots draw. */
const TIMED = ["ram.speed", "ram.profile", "ram.fast", "ram.timings", "ram.voltage"];
const FITTED = ["ram.sticks", "ram.slots", "ram.slotMap", "ram.alike"];

export function MemorySheet({ unit: first, units: given, ...rest }: SheetProps) {
  const { pc } = useApp();
  // Before the first answer there's one empty unit: it stands for all of the memory, so its rows keep their places.
  const unit = useMemo((): UnitFacts => (first.kind ? first : { ...first, kind: "all" }), [first]);
  const units = useMemo(() => given.map((u) => (u === first ? unit : u)), [given, first, unit]);
  const slots = useMemo(() => memorySlots(units, pc.readings), [units, pc.readings]);
  const timings = useMemo(() => memoryTimings(units), [units]);
  const table = useMemo(() => stickTable(units), [units]);
  // A matched kit is one unit here: said, found and copied once.
  const kit = useMemo(() => oneKit(units), [units]);
  const shown = useMemo(() => (kit ? [unit, kit] : units), [unit, kit, units]), sticks = shown.filter((u) => u !== unit);
  if (sticks.some((u) => u.kind === "soldered") && !slots) return (
    <PartSheet {...rest} unit={unit} units={shown}>
      <div className="ps-grid">
        <div className="s8 ps-stack"><Sticks table={table!} units={sticks} /><RoomCard slots={null} soldered /></div>
        <div className="s4"><NowCard units={units} timings={null} all /></div>
      </div>
    </PartSheet>
  );
  return (
    <PartSheet {...rest} unit={unit} units={shown}>
      <SlotsCard slots={slots} />
      <div className="ps-grid">
        <div className="s8"><TimingsCard table={timings} /></div>
        <div className="s4 ps-stack"><NowCard units={units} timings={timings} /><RoomCard slots={slots} /></div>
      </div>
      {table && <Sticks table={table} units={sticks} />}
    </PartSheet>
  );
}

/** Every slot with its stick, and what's worth knowing about how they're fitted, as the board's Slots tab says it. */
function SlotsCard({ slots }: { slots: MemorySlot[] | null }) {
  const used = useFact("ram.slots").text, sticks = useFact("ram.sticks").text, channels = useFact("ram.channels").text;
  return (
    <SheetCard title="Slots" of={FITTED} drawn={slots ? FITTED : []} always={!!slots}
      note={slots && <span data-fact="ram.slots ram.sticks">{[sticks, used && `${used} in use`, channels?.replace(/ \(.*/, "").toLowerCase()].filter(Boolean).join(", ")}</span>}
      after={slots ? <Fitted /> : undefined}>
      {slots && <SlotStrip slots={slots} />}
    </SheetCard>
  );
}
function Fitted() {
  const checks = useBoardChecks(useBoardShape()).filter((c) => c.group === "memory");
  if (!checks.length) return null;
  return <ul className="slot-checks">{checks.map((c) => <li key={c.key}><b>{c.title}.</b> {c.says}</li>)}</ul>;
}

function TimingsCard({ table }: { table: TimingTable | null }) {
  return (
    <SheetCard title="Timings" note={table && table.cols.length > 1 ? "In ticks unless it says" : undefined} of={TIMED} drawn={table ? TIMED : []} always={!!table}>
      {table && <Timings table={table} />}
    </SheetCard>
  );
}

/** `all`: soldered memory has no slots and no profiles to draw, so their facts are rows here too. */
function NowCard({ units, timings, all }: { units: UnitFacts[]; timings: TimingTable | null; all?: boolean }) {
  const best = timings?.best, could = bandwidthAt(units, best?.mts);
  const on = useFact("ram.profile").text, profile = on?.startsWith("Standard speed") ? "JEDEC" : on?.split(",")[0];
  // The timings have it already, unless there's more to say than the rate.
  const rate = useFact("ram.cr").text, said = !!timings && !!rate && !rate.includes(",");
  return (
    <SheetCard title="Right now" of={[...(all ? [...FITTED, ...TIMED] : []), "ram.type", "ram.channels", "ram.clock", "ram.cr", "ram.gear", "ram.uncore", "ram.live", "ram.latency", "ram.bandwidth", "ram.ecc"]} drawn={said ? ["ram.cr"] : []}
      words={{ "ram.clock": { name: "Memory clock" }, ...(profile ? { "ram.latency": { note: `as ${profile} lists` } } : {}), "ram.bandwidth": { name: "Bandwidth", ...(could ? { note: `${could} with ${best!.name}` } : {}) } }} />
  );
}

function RoomCard({ slots, soldered }: { slots: MemorySlot[] | null; soldered?: boolean }) {
  const free = freeSlots(slots), usable = useFact("ram.usable").num;
  return (
    <SheetCard title={soldered ? "In Windows" : "Room for more"} of={["ram.total", "ram.max", "ram.usable", "ram.reserved"]} words={{ "ram.max": { name: "Board takes up to" }, ...(usable && usable >= 1024 ? { "ram.usable": { children: `${(usable / 1024).toFixed(1)} GB`, note: `${usable.toLocaleString("en-US")} MB` } } : {}) }} always={free !== undefined} after={soldered ? undefined : <WorthAdding />}>
      {free !== undefined && <dl className="ps-rows is-over"><div className="ps-row"><dt>Free slots</dt><dd>{free}</dd></div></dl>}
    </SheetCard>
  );
}

/** Whether more memory is worth buying, with the way to the ideas; or that Rig is still looking, or couldn't. */
function WorthAdding() {
  const { pc, set } = useApp();
  const ups = useUpgrades(), idea = ups.list?.find((u) => partOf(u, pc) === "ram");
  if (ups.read.state === "failed") return <ReadFailed read={ups.read} what="upgrade ideas" />;
  if (idea) return <p className="ps-note">{idea.title}. <button type="button" className="f-link" onClick={() => set({ tab: "upgrade" })}>See the upgrade</button></p>;
  return <p className="ps-note">{ups.list ? "Nothing worth adding for what you run now." : "Looking for an upgrade worth making…"}</p>;
}

/** Matching sticks share one list; unlike ones get a column each, with what differs first. */
function Sticks({ table, units }: { table: StickTable; units: UnitFacts[] }) {
  const front = table.groups.filter((g) => !g.deep).flatMap((g) => g.rows);
  const ids = front.map((r) => r.row.id);
  const soldered = units[0].kind === "soldered";
  const doors = (u: UnitFacts, title: string) => <UnitScope key={u.id} unit={u}><Doors title={title} /></UnitScope>;
  // What each stick has of its own gets a row for each.
  const own = (r: (typeof front)[number]) => r.cells.map((c, i): SheetRow => ({ ...c, id: `${c.id}@${table.slots[i]}`, label: `${c.label}, ${table.slots[i]}` }));
  const words = Object.fromEntries(front.filter((r) => r.differs).flatMap(own).map((r) => [r.id, { noteId: r.id.replace(/@.*/, "") }]));
  if (table.same) {
    // The slot is in the picture above.
    const rows = front.filter((r) => r.row.id !== "ram.slot" || soldered).flatMap((r): SheetRow[] =>
      !r.differs ? [r.row] : own(r));
    const has = rows.filter((r) => r.value !== undefined), half = Math.ceil(has.length / 2);
    return (
      <UnitScope unit={units[0]} what={table.slots.length > 1 ? "this kit" : soldered ? "soldered memory" : "this stick"}>
        <SheetCard title={soldered ? "Soldered memory" : table.slots.length > 1 ? "Sticks" : "Stick"} note={table.says ? <span data-fact="ram.alike">{table.says}</span> : undefined} of={ids} drawn={ids}
          after={soldered ? <p className="ps-note">Soldered to the board, so it can't be upgraded.</p> : undefined}>
          <div className="ps-cols2"><FactRows rows={has.slice(0, half)} label="Sticks" words={words} /><FactRows rows={has.slice(half)} label="More about the sticks" words={words} /></div>
        </SheetCard>
        {!soldered && <Doors title={table.slots.length > 1 ? "Everything the sticks say" : "Everything the stick says"} />}
      </UnitScope>
    );
  }
  const rows = [...front].filter((r) => !r.row.serial && r.row.id !== "ram.slot").sort((a, b) => Number(b.differs) - Number(a.differs)).filter((r) => r.cells.some((c) => c.value !== undefined));
  return (
    <>
      <UnitScope unit={units[0]} what="this kit">
        <SheetCard title="Sticks" note={<span data-fact="ram.alike">{table.says}</span>} of={ids} drawn={ids}>
          <div className="stick-table">
            <MiniTable label="Sticks" cols={[{ name: "", width: "28%" }, ...table.slots.map((s) => ({ name: s }))]}
              rows={rows.map((r) => ({ key: r.row.id, cells: [{ text: r.row.label, fact: r.row.id }, ...r.cells.map((c) => (c.text ?? null))] }))} />
          </div>
          <FactRows rows={front.filter((r) => r.row.serial).flatMap(own)} label="Serial numbers" words={words} />
        </SheetCard>
      </UnitScope>
      {units.map((u, i) => doors(u, `Everything ${table.slots[i]} says`))}
    </>
  );
}
