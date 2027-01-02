// The motherboard, a drive, the fans, the power supply and the battery now, each in the shape of the processor's page: a few
// figures, one chart that can draw any of its main sensors, and those sensors since Rig opened. All from its sensor rows.
import { batteryWord, FAIR_SIGNAL, formatTemp, sensorWords, WEAK_SIGNAL, type Part, type SensorRow } from "@rig/core";
import { MiniTable, useSensorWords, useTraces, type TableRow } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { lastOnly } from "../../heatWords";
import { RAILS, railWords } from "../board/rails";
import { useFans } from "../fans/useFans";
import { Charts, metricOf } from "../simple/Charts";
import { Figs, type Fig } from "../simple/pieces";
import { byteRate, type Place } from "./places";

/** What a page draws: its figures, and the sensors its chart and table are about, under the names they have here. */
interface Shown { figs: (Fig | false | undefined)[]; charts: { row: SensorRow; name?: string }[]; first?: string }

/** At most this many figures lead a page: one line of them. */
const MOST = 5;

export function OtherNow({ place, part, rows, simple }: { place: Place; part: Part; rows: readonly TableRow[]; simple: boolean }) {
  const Of = place.part === "ssd" ? DriveNow : place.part === "fans" ? FansNow : place.part === "psu" ? SupplyNow : place.part === "battery" ? BatteryNow : place.part === "network" ? NetworkNow : BoardNow;
  return <Of part={part} rows={rows.filter((r) => r.reading?.value != null)} simple={simple} place={place} />;
}
interface Props { part: Part; rows: SensorRow[]; simple: boolean; place: Place }

/** The rows whose id in the parts' table is this one, or starts with it. */
const under = (rows: readonly SensorRow[], id: string) => rows.filter((r) => r.id === id || r.id.startsWith(`${id}:`));

function Page({ place, shown: { figs, charts, first }, simple }: { place: Place; shown: Shown; simple: boolean }) {
  const { pc } = useApp(), kept = useTraces(), degrees = useTempUnit(), { say, unit, stats } = useSensorWords();
  return (
    <>
      <div className="sp" data-view="now">
        <Figs label={lastOnly(pc) ? "At the last reading" : "Now"} of={figs} />
        <Charts part={place.id} first={first} of={charts.map(({ row, name }) => metricOf(row, kept, degrees, name))} />
      </div>
      {/* Full has every sensor with the same figures, so this is Simple's. */}
      {simple && charts.length > 0 && (
        <section className="sp-table" aria-label="Since Rig opened">
          <div className="sp-h"><h2>{kept ? "Since Rig opened" : "Today"}</h2></div>
          <div className="pf-since">
            <MiniTable label={kept ? "Since Rig opened" : "Today"} cols={[{ name: "" }, { name: "Lowest" }, ...(kept ? [{ name: "Average" }] : []), { name: "Highest" }]}
              rows={charts.map(({ row, name }) => { const s = stats(row), u = unit(row), cell = (v: number | null | undefined) => ({ text: v == null ? "–" : <>{say(row, v)} <small>{u}</small></> }); return { key: row.id, cells: [name ?? row.label, cell(s.lo), ...(kept ? [cell(s.av)] : []), cell(s.hi)] }; })} />
          </div>
        </section>
      )}
    </>
  );
}

const useHeat = () => { const degrees = useTempUnit(); return (c: number) => ({ value: formatTemp(c, degrees, { mark: "none" }), unit: degrees === "f" ? "°F" : "°C" }); };
const whole = (v: number) => Math.round(v).toLocaleString("en-US");
const rate = (bytes: number) => ({ value: (bytes / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), unit: "MB/s" });

function DriveNow({ rows, simple, place }: Props) {
  const heat = useHeat(), one = (id: string) => under(rows, id)[0], at = (id: string) => one(id)?.reading?.value ?? undefined;
  const busy = at("ssd.activity"), read = at("ssd.read"), write = at("ssd.write"), temp = at("ssd.temp") ?? at("ssd.temp.more");
  const charts = ([["ssd.activity", "Activity"], ["ssd.read", "Read"], ["ssd.write", "Write"], ["ssd.temp", "Temperature"]] as const).flatMap(([id, name]) => { const row = one(id); return row ? [{ row, name }] : []; });
  return <Page place={place} simple={simple} shown={{
    figs: [busy !== undefined && { name: "Activity", row: one("ssd.activity"), value: Math.round(busy), unit: "%" }, read !== undefined && { name: "Reading", row: one("ssd.read"), ...rate(read) }, write !== undefined && { name: "Writing", row: one("ssd.write"), ...rate(write) }, temp !== undefined && { name: "Temperature", row: one("ssd.temp") ?? one("ssd.temp.more"), ...heat(temp) }],
    charts: [...charts, ...under(rows, "ssd.temp.more").map((row) => ({ row }))],
  }} />;
}

function FansNow({ simple, place }: Props) {
  const { pc } = useApp(), { units } = useFans(), last = lastOnly(pc);
  const row = (id: string, name: string) => { const reading = pc.readings?.find((r) => r.id === id); return reading ? [{ row: { id, label: name, reading }, name }] : []; };
  return <Page place={place} simple={simple} shown={{
    figs: units.map((u): Fig => ({ name: u.name, row: u.fans.length === 1 ? row(u.fans[0].id, u.name)[0]?.row : undefined, value: u.rpm ? whole(u.rpm) : "Stopped", unit: u.rpm ? "rpm" : undefined, look: !last && !!u.trouble, under: u.duty !== undefined && `set to ${Math.round(u.duty)}%` })),
    charts: units.flatMap((u) => u.fans.flatMap((f) => row(f.id, u.fans.length > 1 ? f.label : u.name))),
    first: place.lead?.id,
  }} />;
}

const HEAT = ["motherboard.temp.vrm", "motherboard.temp.board", "motherboard.temp.chipset", "motherboard.temp.cpu", "motherboard.temp.slots", "motherboard.temp.others"];
const VOLTS: [string, string][] = [["motherboard.volt.12", "+12 V"], ["motherboard.volt.5", "+5 V"], ["motherboard.volt.33", "+3.3 V"], ["motherboard.volt.vcore", "Vcore"], ["motherboard.volt.dram", "Memory voltage"], ["motherboard.volt.battery", "CMOS battery"]];
function BoardNow({ rows, simple, place }: Props) {
  const heat = useHeat(), temps = HEAT.flatMap((id) => under(rows, id)), volts = VOLTS.flatMap(([id, name]) => under(rows, id).slice(0, 1).map((row) => ({ row, name })));
  const digits = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const says = volts.map(({ row, name }): Fig => { const v = row.reading!.value!, id = row.id.split(":")[0], words = railWords(id, v), r = RAILS[id]; return { name, row, value: digits(v), unit: "V", look: !!words, under: words ?? (r && `${r[0]} to ${r[1]} allowed`) }; });
  const off = says.filter((f) => f.look), fine = says.filter((f) => !f.look);
  return <Page place={place} simple={simple} shown={{
    // Volts that are off come first, so the line of figures never leaves them out.
    figs: [...off, ...temps.map((r): Fig => ({ name: r.label, row: r, ...heat(r.reading!.value!) })), ...fine].slice(0, MOST),
    charts: [...temps.map((row) => ({ row })), ...volts],
  }} />;
}

function NetworkNow({ rows, simple, place }: Props) {
  const one = (id: string) => under(rows, `network.now.${id}`)[0], at = (id: string) => one(id)?.reading?.value ?? undefined, signal = at("signal");
  // Internet plans are sold in megabits, so a speed says that too.
  const speed = (name: string, id: string, v = at(id)): Fig | false => v !== undefined && { name, row: one(id), ...byteRate(v), under: `${(v * 8 / 1e6).toLocaleString("en-US", { maximumFractionDigits: v < 1.25e6 ? 1 : 0 })} Mb/s` };
  const total = (name: string, id: string): Fig | false => { const r = one(id)?.reading, [value, unit] = r ? sensorWords(r).split(" ") : []; return !!value && { name, row: one(id), value, unit, under: "since startup" }; };
  return <Page place={place} simple={simple} shown={{
    // Windows' percent is the signal's dBm on a scale from -100 to -50.
    figs: [speed("Download", "down"), speed("Upload", "up"), signal !== undefined && { name: "Signal", row: one("signal"), value: Math.round(signal), unit: "%", look: signal < WEAK_SIGNAL, under: `${signal < WEAK_SIGNAL ? "Weak" : signal < FAIR_SIGNAL ? "Fair" : "Strong"}${signal > 0 && signal < 100 ? `, ${Math.round(signal / 2 - 100)} dBm` : ""}` }, total("Downloaded", "received"), total("Uploaded", "sent")],
    charts: ["down", "up", "signal"].flatMap((id) => { const row = one(id); return row ? [{ row }] : []; }),
  }} />;
}

function SupplyNow({ rows, simple, place }: Props) {
  const heat = useHeat(), out = under(rows, "psu.out")[0] ?? under(rows, "psu.in")[0], good = under(rows, "psu.efficiency")[0], fan = under(rows, "psu.fan")[0], temps = under(rows, "psu.temp"), rpm = fan?.reading?.value;
  return <Page place={place} simple={simple} shown={{
    figs: [out && { name: "Gives", row: out, value: whole(out.reading!.value!), unit: "W" }, good && { name: "Efficiency", row: good, value: whole(good.reading!.value!), unit: "%" }, ...temps.slice(0, 2).map((r): Fig => ({ name: r.label, row: r, ...heat(r.reading!.value!) })), fan && { name: "Fan", row: fan, value: rpm ? whole(rpm) : "Stopped", unit: rpm ? "rpm" : undefined }],
    charts: [...(out ? [{ row: out, name: "Power" }] : []), ...(good ? [{ row: good }] : []), ...temps.map((row) => ({ row })), ...(fan ? [{ row: fan, name: "Fan speed" }] : []), ...[...under(rows, "psu.volt"), ...under(rows, "psu.power")].map((row) => ({ row }))],
  }} />;
}

function BatteryNow({ rows, simple, place }: Props) {
  const { pc } = useApp(), heat = useHeat(), b = pc.battery, one = (id: string) => under(rows, id)[0];
  const level = b?.level ?? one("battery.level")?.reading?.value, flow = one("battery.rate"), watts = b?.watts ?? flow?.reading?.value, left = one("battery.time"), temp = one("battery.temp")?.reading?.value, volts = one("battery.voltage")?.reading?.value;
  return <Page place={place} simple={simple} shown={{
    figs: [
      level != null && { name: "Charge", row: one("battery.level"), value: Math.round(level), unit: "%", under: b?.state && batteryWord[b.state] },
      watts != null && watts > 0 && { name: b?.state === "discharging" ? "Drawing" : "Charging at", row: flow, value: watts.toFixed(1), unit: "W" },
      b?.time?.figure ? { name: b.time.label ?? "Time left", value: b.time.figure, under: b.time.basis } : !!left && { name: "Time left", value: sensorWords(left.reading!), under: "at this drain" },
      temp != null && { name: "Temperature", row: one("battery.temp"), ...heat(temp) }, volts != null && { name: "Voltage", row: one("battery.voltage"), value: volts.toFixed(2), unit: "V" },
    ],
    charts: ["battery.level", "battery.rate", "battery.temp", "battery.voltage"].flatMap((id) => { const row = one(id); return row ? [{ row }] : []; }),
  }} />;
}
