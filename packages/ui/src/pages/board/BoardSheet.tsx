// The motherboard's page: what it takes and its BIOS, then every slot and port with what's in it and what its link runs at,
// what still fits, and under them everything the board says of itself. The long lists open in the side sheet. Its heat,
// volts and fan speeds are on Performance.
import { useMemo } from "react";
import { isTable, whatFits, type LaneRow } from "@rig/core";
import { dateText } from "../../dateText";
import { useDetail } from "../../components/DetailSheet";
import { Amount, Doors, Figures, MiniTable, PartSheet, SheetCard, Stack, Stacks, useFact, useFigure, type SheetProps } from "../../components/sheet";
import { Words } from "../../components/sheet/Words";
import { useManualFacts } from "../../manuals/manualFacts";
import { openManual } from "../../manuals/viewerState";
import { useApp } from "../../state";
import { useWindowsName } from "../windows/WindowsSheet";
import { LaneSheet } from "./LaneSheet";
import { useBoardNow, type BoardNow } from "./useBoardNow";

export function BoardSheet(props: SheetProps) {
  const now = useBoardNow(props.unit), windows = useWindowsName();
  return (
    <PartSheet {...props}>
      <div className="lv-flat">
        <Figs />
        <Slots now={now} />
        <Stacks>
          <Stack><SheetCard title="BIOS" of={["bios"]} drawn={["motherboard.biosVersion", "motherboard.biosDate"]} words={{ "motherboard.biosMaker": { name: "Made by" } }} after={windows && <a className="bp-windows" href="#windows/about"><span>About this Windows</span><b>{windows}</b></a>} /></Stack>
          <Stack><SheetCard title="Board" of={["board"]} drawn={["motherboard.socket"]} words={{ "motherboard.maker": { name: "Maker" }, "motherboard.superIo": { name: "Sensor chip (Super I/O)" } }} /><Fits now={now} /></Stack>
          <Stack><SheetCard title="What it has" of={["slots"]} drawn={AT} words={{ "motherboard.slots": { name: "Every slot" } }} /><SheetCard title="Built in" of={["onboard"]} /></Stack>
        </Stacks>
      </div>
      <Everything />
    </PartSheet>
  );
}

/** "Z370" of "Intel Z370 (rev. 00)". */
const brief = (chipset: string) => chipset.replace(/ \(.*\)$/, "").replace(/^(Intel|AMD) /, "");
/** What people look for first: which processors and how much memory it takes, and its BIOS. */
function Figs() {
  const chipset = useFact("motherboard.chipset").text, socket = useFact("motherboard.socket").text, most = useFigure("motherboard.memMax").text, slots = /^\d+/.exec(useFact("motherboard.memSlots").text ?? "")?.[0];
  const version = useFact("motherboard.biosVersion").text, date = useFact("motherboard.biosDate").text, day = date === undefined ? NaN : Date.parse(date);
  return (
    <Figures label="The board" figures={[
      !!chipset && { name: "Chipset", value: brief(chipset) },
      !!socket && { name: "Socket", value: socket, fact: "motherboard.socket" },
      !!most && { name: "Memory", value: <Amount text={most} />, of: `at most${slots ? `, ${slots} slots` : ""}`, fact: "motherboard.memMax" },
      version !== undefined && { name: "BIOS", value: version, ...(day ? { of: dateText(day, { month: "short", day: "numeric", year: "numeric" }) } : date ? { of: date } : {}), fact: "motherboard.biosVersion motherboard.biosDate" },
    ]} />
  );
}

/** In the figures, and the card's link this moment, which rests at a slower one: its page marks that. */
const AT = ["motherboard.memMax", "motherboard.gpuLink"];
const SIDE = { cpu: "Processor", chipset: "Chipset", unknown: "Not known" } as const;
/** Every slot, port and built-in chip: what's in it, what its link runs at when it works, the most its slot can, and whose lanes it's on. */
function Slots({ now }: { now: BoardNow }) {
  const [lane, setLane] = useDetail("lane");
  if (!now.lanes?.length) return null;
  const cells = (r: LaneRow) => [
    { text: <>{r.rows.length > 0 || r.kind === "memory" || r.kind === "usb" || r.kind === "network" || r.kind === "sound" ? <button type="button" className="bl-open" aria-haspopup="dialog" onClick={() => setLane(r.key)}>{r.slot}</button> : r.slot}{r.guessed && <small> likely</small>}</> },
    { text: <>{now.short(r)}{r.small && <small> {r.small}</small>}{r.look && <em>{r.look}</em>}</>, quiet: r.kind === "free" },
    r.now ? { text: r.now.endsWith(", at rest") ? r.most ?? r.now.replace(", at rest", "") : r.now, look: !!r.look } : r.kind === "free" ? { text: "" } : null, r.most ?? null, { text: SIDE[r.side], quiet: r.side === "unknown" },
  ];
  return (
    <SheetCard title="Slots and ports" note="Links as lanes and PCIe version" of={[]} always className="bl">
      <div><MiniTable label="Slots and ports" cols={[{ name: "Slot" }, { name: "In it", left: true }, { name: "Runs at" }, { name: "Slot at most" }, { name: "Lanes from" }]} rows={now.lanes.map((r) => ({ key: r.key, cells: cells(r) }))} /></div>
      {lane && <LaneSheet id={lane} now={now} onClose={() => setLane(null)} />}
    </SheetCard>
  );
}

/** What there's room for, and what it would run at there. */
function Fits({ now }: { now: BoardNow }) {
  const { pc, set } = useApp(), manual = useManualFacts(), { board, usage, map, laptop } = now;
  const adds = useMemo(() => whatFits({ board, usage, lanes: map, units: pc.units, manual, laptop }), [board, usage, map, pc.units, manual, laptop]).filter((a) => !laptop || /free/.test(a.short));
  if (!adds.length) return null;
  return (
    <SheetCard title="What still fits" of={[]} always>
      <dl className="ps-rows bl-fits">
        {adds.map((a) => (
          <div key={a.kind} className="ps-row"><dt>{a.label}</dt><dd>{a.short}</dd>
            {!a.ask && <dd><Words text={a.kind === "usb" ? a.lines.join(", ") : [a.title, ...a.lines].join(". ")} />{a.page && manual && <button type="button" className="f-link" onClick={() => openManual(manual.manualId, a.page!)}>Manual, page {a.page}</button>}</dd>}
          </div>
        ))}
      </dl>
      {adds.some((a) => a.ask) && <button type="button" className="btn ghost sm ps-hang" onClick={() => set({ tab: "manual" })}>Look in the manual</button>}
    </SheetCard>
  );
}

/** The long lists, each with how many are in it. */
function Everything() {
  const count = (v: unknown, one: string, more: string) => (isTable(v) ? `${v.rows.length} ${v.rows.length === 1 ? one : more}` : undefined);
  return <Doors says={{ usb: count(useFact("motherboard.usbPorts").value, "port", "ports"), pci: count(useFact("motherboard.pci").value, "device", "devices") }} />;
}
