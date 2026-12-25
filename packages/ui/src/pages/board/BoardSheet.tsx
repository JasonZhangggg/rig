// The motherboard's page: its heat and BIOS, then every slot and port with what's in it and what its link runs at, its fans,
// volts and what still fits, and under them everything the board says of itself. The long lists open in the side sheet.
import { useMemo } from "react";
import { formatTemp, isTable, whatFits, type LaneRow } from "@rig/core";
import { dateText } from "../../dateText";
import { heatWords, lastOnly } from "../../heatWords";
import { useDetail } from "../../components/DetailSheet";
import { Doors, Figures, LiveRows, MiniTable, PartSheet, SheetCard, Stack, Stacks, useFact, useRowsOf, type Figure, type SheetProps, type TableRow } from "../../components/sheet";
import { Words } from "../../components/sheet/Words";
import { useManualFacts } from "../../manuals/manualFacts";
import { openManual } from "../../manuals/viewerState";
import { useApp, useTempUnit } from "../../state";
import { useWindowsName } from "../windows/WindowsSheet";
import { useSensorRows } from "../sensorRows";
import { useBoardHeat } from "./BoardView";
import { LaneSheet } from "./LaneSheet";
import { useBoardNow, type BoardNow } from "./useBoardNow";

export function BoardSheet(props: SheetProps) {
  const { pc } = useApp();
  const now = useBoardNow(props.unit), sensors = useSensorRows(props.id, props.part), windows = useWindowsName(), heat = useRowsOf(sensors, HEAT);
  return (
    <PartSheet {...props}>
      <div className={`lv-flat${lastOnly(pc) ? " is-last" : ""}`}>
        <Figs now={now} sensors={sensors} />
        <Slots now={now} />
        <Stacks>
          <Stack><Fans /><LiveRows title="Other temperatures" rows={heat} /></Stack>
          <Stack><Volts sensors={sensors} /></Stack>
          <Stack><Fits now={now} /></Stack>
        </Stacks>
        <Stacks>
          <Stack><SheetCard title="BIOS" of={["bios"]} words={{ "motherboard.biosMaker": { name: "Made by" } }} after={windows && <a className="bp-windows" href="#windows/about"><span>About this Windows</span><b>{windows}</b></a>} /></Stack>
          <Stack><SheetCard title="Board" of={["board"]} words={{ "motherboard.maker": { name: "Maker" }, "motherboard.superIo": { name: "Sensor chip (Super I/O)" }, "motherboard.socket": { name: "Socket" } }} /></Stack>
          <Stack><SheetCard title="What it has" of={["slots"]} words={{ "motherboard.slots": { name: "Every slot" } }} /><SheetCard title="Built in" of={["onboard"]} /></Stack>
        </Stacks>
      </div>
      <Everything />
    </PartSheet>
  );
}

/** The ones the figures don't have. */
const HEAT = ["motherboard.temp.cpu", "motherboard.temp.slots", "motherboard.temp.others"];

function Figs({ now, sensors }: { now: BoardNow; sensors: readonly TableRow[] }) {
  const { pc } = useApp(), unit = useTempUnit(), warm = useBoardHeat(now.board);
  const version = useFact("motherboard.biosVersion").text, date = useFact("motherboard.biosDate").text, day = date === undefined ? NaN : Date.parse(date);
  const heat = (id: string, name: string, spot?: string): Figure | undefined => {
    const v = sensors.find((r) => r.id === id || r.id.startsWith(`${id}:`))?.reading?.value, at = warm.find((h) => h.key === spot), words = at && heatWords(at);
    return v == null ? undefined : { name, value: formatTemp(v, unit, { mark: "none" }), unit: unit === "f" ? "°F" : "°C", ...(words ? { of: words.text, look: words.look } : {}) };
  };
  return (
    <Figures label={lastOnly(pc) ? "At the last reading" : "Now"} figures={[
      heat("motherboard.temp.chipset", "Chipset", "chipset"), heat("motherboard.temp.board", "Board"), heat("motherboard.temp.vrm", "Power stages (VRM)", "power"),
      version !== undefined && { name: "BIOS", value: version, ...(day ? { of: dateText(day, { month: "short", day: "numeric", year: "numeric" }) } : {}) },
    ]} />
  );
}

const SIDE = { cpu: "Processor", chipset: "Chipset", unknown: "Not known" } as const;
/** Every slot, port and built-in chip: what's in it, what its link runs at, the most its slot can, and whose lanes it's on. */
function Slots({ now }: { now: BoardNow }) {
  const [lane, setLane] = useDetail("lane");
  if (!now.lanes?.length) return null;
  const cells = (r: LaneRow) => [
    { text: <>{r.rows.length > 0 || r.kind === "memory" || r.kind === "usb" || r.kind === "network" || r.kind === "sound" ? <button type="button" className="bl-open" aria-haspopup="dialog" onClick={() => setLane(r.key)}>{r.slot}</button> : r.slot}{r.guessed && <small> likely</small>}</> },
    { text: <>{now.short(r)}{r.small && <small> {r.small}</small>}{r.look && <em>{r.look}</em>}</>, quiet: r.kind === "free" },
    r.now ? { text: r.now, look: !!r.look } : r.kind === "free" ? { text: "" } : null, r.most ?? null, { text: SIDE[r.side], quiet: r.side === "unknown" },
  ];
  return (
    <SheetCard title="Slots and ports" note="Links as lanes and PCIe version" of={[]} always className="bl">
      <div><MiniTable label="Slots and ports" cols={[{ name: "Slot" }, { name: "In it", left: true }, { name: "Link now", now: true }, { name: "Slot at most" }, { name: "Lanes from" }]} rows={now.lanes.map((r) => ({ key: r.key, cells: cells(r) }))} /></div>
      {lane && <LaneSheet id={lane} now={now} onClose={() => setLane(null)} />}
    </SheetCard>
  );
}

/** The fans on the board's own headers, with how hard each is driven where the board says. */
function Fans() {
  const { pc } = useApp();
  const readings = pc.readings, fans = pc.board?.fans ?? [];
  if (!fans.length) return null;
  const rows = fans.map((f) => ({ ...f, rpm: readings?.find((r) => r.id === f.id)?.value, set: readings?.find((r) => r.type === "control" && r.name === f.name && r.id.startsWith(f.id.split("/fan/")[0]))?.value }));
  return (
    <SheetCard title="Fan headers" of={[]} always>
      <MiniTable label="Fan headers" cols={[{ name: "" }, { name: "Speed", now: true }, ...(rows.some((r) => r.set != null) ? [{ name: "Set to" }] : [])]}
        rows={rows.map((r) => ({ key: r.id, cells: [r.name, r.rpm ? `${Math.round(r.rpm).toLocaleString("en-US")} rpm` : { text: r.rpm === 0 ? "Not spinning" : "No reading", quiet: true }, ...(rows.some((x) => x.set != null) ? [r.set == null ? null : `${Math.round(r.set)}%`] : [])] }))} />
    </SheetCard>
  );
}

/** ATX holds the power supply's rails to 5%, and a coin cell under 2.8 V is due (readings/motherboard.json). A reading further off than a PC would run with is a misread, not a warning. */
const RAILS: Record<string, [number, number]> = { "motherboard.volt.12": [11.4, 12.6], "motherboard.volt.5": [4.75, 5.25], "motherboard.volt.33": [3.14, 3.47] };
export function railWords(id: string, v: number): string | null {
  if (id === "motherboard.volt.battery") return v < 2.8 && v > 1.5 ? "Low, needs a new CR2032" : null;
  const r = RAILS[id];
  if (!r || (v >= r[0] && v <= r[1]) || v < r[0] * 0.9 || v > r[1] * 1.1) return null;
  return v < r[0] ? `Under ${r[0]} V` : `Over ${r[1]} V`;
}
const VOLTS = ["motherboard.volt.12", "motherboard.volt.5", "motherboard.volt.33", "motherboard.volt.battery", "motherboard.volt.vcore", "motherboard.volt.dram", "motherboard.volt.sa", "motherboard.volt.others"];

/** The board's volts, the power supply's own first, each against what ATX allows it. */
function Volts({ sensors }: { sensors: readonly TableRow[] }) {
  const rows = useRowsOf(sensors, VOLTS).filter((r) => r.reading?.value != null);
  if (!rows.length) return null;
  return (
    <SheetCard title="Volts" of={[]} always className="bl-volts">
      <MiniTable label="Volts" cols={[{ name: "", width: "42%" }, { name: "Now", now: true }, { name: "Allowed" }]}
        rows={rows.map((r) => {
          const id = r.id.split(":")[0], v = r.reading!.value!, bad = railWords(id, v), rail = RAILS[id];
          return { key: r.id, cells: [{ text: <>{r.label}{bad && <em>{bad}</em>}</> }, { text: v.toFixed(2), look: !!bad }, rail ? `${rail[0]} to ${rail[1]}` : id === "motherboard.volt.battery" ? "2.8 or more" : { text: "" }] };
        })} />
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
