// The motherboard's Specs page: where everything plugs in and whose lanes it runs on, what the board and its BIOS are,
// how warm it runs, what's built in, and the fans on it. The long lists open in the side sheet.
import { isTable, sensorRows, type SensorRow } from "@rig/core";
import { Doors, MiniTable, PartSheet, SheetCard, Stack, useFact, useSheet, type SheetProps } from "../../components/sheet";
import { useActions, useAppSelector, useTemp } from "../../state";
import { lastOnly } from "../../heatWords";
import { useWindowsName } from "../windows/WindowsSheet";
import { LaneMap } from "./LaneMap";
import { useLanes } from "./BoardView";

const LANES = ["motherboard.slots", "motherboard.direct", "motherboard.chipsetLink", "motherboard.gpuLink", "motherboard.gpuLinkMax"];
const MEMORY = ["motherboard.memSlots", "motherboard.memMax", "motherboard.memEcc"];

export function BoardSheet(props: SheetProps) {
  const windows = useWindowsName();
  return (
    <PartSheet {...props}>
      <div className="ps-grid">
        <div className="s8 ps-stack">
          <Lanes />
          <div className="dv-pairs">
            <Stack><HeatAndVolts /></Stack>
            <Stack>
              <SheetCard title="Built in" of={["onboard"]} />
              <SheetCard title="Memory slots" of={MEMORY} words={{ "motherboard.memSlots": { name: "Slots" } }} />
            </Stack>
          </div>
        </div>
        <div className="s4 ps-stack">
          <SheetCard title="Board" of={["board"]} words={{ "motherboard.maker": { name: "Maker" }, "motherboard.superIo": { name: "Sensor chip (Super I/O)" }, "motherboard.socket": { name: "Socket" } }} />
          <SheetCard title="BIOS" of={["bios"]} words={{ "motherboard.biosMaker": { name: "Made by" } }} after={windows && <p className="ps-note">Starts {windows}. <a className="f-link" href="#windows/about">About this Windows</a></p>} />
          <FanHeaders />
        </div>
      </div>
      <Everything />
    </PartSheet>
  );
}

/** The long lists, each with how many are in it. */
function Everything() {
  const count = (v: unknown, one: string, more: string) => (isTable(v) ? `${v.rows.length} ${v.rows.length === 1 ? one : more}` : undefined);
  return <Doors title="Everything on the board" says={{ usb: count(useFact("motherboard.usbPorts").value, "port", "ports"), pci: count(useFact("motherboard.pci").value, "device", "devices") }} />;
}

function Lanes() {
  const map = useLanes();
  return (
    <SheetCard title="Where everything plugs in" of={LANES} drawn={LANES} note="Now, and what the slot can do">
      {map && <LaneMap groups={map} facts={LANES.join(" ")} />}
    </SheetCard>
  );
}

/** At most this many of a kind on the page: some boards name twenty voltages, and the Sensors tab has them all. */
const SHOWN = 6;

/** The board's own sensors, now and at their highest since Rig opened. */
function HeatAndVolts() {
  const { unit, readings } = useSheet();
  const { set } = useActions();
  const temp = useTemp();
  const last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  const rows = sensorRows("motherboard", unit.name, readings).filter((r): r is SensorRow & { reading: { value: number } } => r.reading?.value != null);
  const of = (type: string) => rows.filter((r) => r.reading.type === type);
  const shown = [...of("temperature").slice(0, SHOWN), ...of("voltage").slice(0, SHOWN)];
  const left = rows.length - shown.length;
  if (!shown.length) return null;
  const say = (v: number | null | undefined, type: string) => (v == null ? null : type === "voltage" ? `${v.toFixed(2)} V` : temp(v));
  return (
    <section className="ps-card" aria-labelledby="mb-heat">
      <div className="ps-h"><h2 id="mb-heat">Heat and volts</h2></div>
      <MiniTable label="Heat and volts" cols={[{ name: "" }, { name: last ? "Last" : "Now", now: !last }, { name: "Highest" }]}
        rows={shown.map((r) => ({ key: r.reading.id, cells: [r.label, say(r.reading.value, r.reading.type), say(r.reading.max, r.reading.type)] }))} />
      {left > 0 && <button type="button" className="ps-more" onClick={() => set({ tab: "sensors" })}>{left} more in Sensors</button>}
    </section>
  );
}

/** The fans on the board's own headers, with how hard each is driven where the board says. */
function FanHeaders() {
  const fans = useAppSelector((c) => c.pc.board?.fans, Object.is), readings = useAppSelector((c) => c.pc.readings, Object.is);
  const rows = (fans ?? []).map((f) => ({ ...f, rpm: readings?.find((r) => r.id === f.id)?.value, set: readings?.find((r) => r.type === "control" && r.name === f.name && r.id.startsWith(f.id.split("/fan/")[0]))?.value }));
  if (!rows.length) return null;
  const drives = rows.some((r) => r.set != null);
  return (
    <section className="ps-card" aria-labelledby="mb-fans">
      <div className="ps-h"><h2 id="mb-fans">Fan headers</h2></div>
      <MiniTable label="Fan headers" cols={[{ name: "" }, { name: "Now", now: true }, ...(drives ? [{ name: "Setting" }] : [])]}
        rows={rows.map((r) => ({ key: r.id, cells: [r.name, r.rpm ? `${Math.round(r.rpm).toLocaleString("en-US")} rpm` : { text: "Not spinning", quiet: true }, ...(drives ? [r.set == null ? null : `${Math.round(r.set)}%`] : [])] }))} />
    </section>
  );
}
