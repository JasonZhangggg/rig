// Option A, Live: the last five minutes of its clock, power, heat, memory and fan against their limits, then its clocks and link.
import { Doors, PartSheet, type SheetProps } from "../../components/sheet";
import { Lanes, readingOf, SpecGrid, type LaneDef } from "./cpu-kit";
import { gen, mhz, one, slower, useCard } from "./gpu-now";

export const GpuLive = (props: SheetProps) => <PartSheet {...props}><Live {...props} /></PartSheet>;

function Live(props: SheetProps) {
  const c = useCard(props), { now, rows, num } = c;
  const row = (...ids: string[]) => readingOf(rows, ...ids), clock = row("gpu.clock.core"), watts = row("gpu.power.board", "gpu.power.whole"), heat = row("gpu.temp.core", "gpu.temp.hotspot"), used = row("gpu.memory.used"), fan = row("gpu.fan.duty"), rpm = row("gpu.fan.rpm");
  const top = Math.max(num.boost ?? 0, now.mhz ?? 0, num.most ?? 0), limit = now.limit ?? now.rated, fans = fan ?? rpm;
  const lanes: LaneDef[] = [
    ...(clock && now.mhz !== undefined ? [{ row: clock, name: "GPU clock", value: mhz(now.mhz), unit: "MHz", under: now.load === undefined ? undefined : `${Math.round(now.load)}% load`, height: 148, to: top * 1.04,
      marks: [...(num.most ? [{ at: num.most, words: `${mhz(num.most)} allowed`, limit: true }] : []), ...(num.boost ? [{ at: num.boost, words: `${mhz(num.boost)} boost` }] : []), ...(num.base ? [{ at: num.base, words: `${mhz(num.base)} base` }] : [])] }] : []),
    ...(watts && now.watts !== undefined ? [{ row: watts, name: "Power", value: one(now.watts), unit: "W", height: 76, to: (limit ?? now.watts) * 1.1, marks: limit ? [{ at: limit, words: `${Math.round(limit)} W ${now.limit === undefined ? "rated" : "limit"}`, limit: true }] : [] }] : []),
    ...(heat && now.temp !== undefined ? [{ row: heat, name: now.spot ? "Hot spot" : "Heat", value: c.temp(now.temp), unit: c.deg, look: now.hold?.place === "cooling", under: !now.spot && c.spot !== undefined ? `${c.degrees(c.spot)} hot spot` : undefined, height: 76, from: 20, foot: c.degrees(20), to: (num.target ?? 90) * 1.08, marks: num.target ? [{ at: num.target, words: `${c.degrees(num.target)} target`, limit: true }] : [] }] : []),
    ...(used && now.used !== undefined ? [{ row: used, name: "Memory in use", value: one(now.used / 1024), unit: "GB", height: 64, to: num.size ? (num.size / 1024) * 1.08 : now.used / 1024, marks: num.size ? [{ at: num.size / 1024, words: `${Math.round(num.size / 1024)} GB in all`, limit: true }] : [] }] : []),
    ...(fans ? [{ row: fans, name: now.fans.length > 1 ? "Fans" : "Fan", ...(c.rpm ? { value: c.rpm.toLocaleString("en-US"), unit: "rpm" } : { value: now.duty === undefined || now.fans.length ? "Stopped" : `${Math.round(now.duty)}%` }), height: 64, to: fan ? 108 : c.rpm * 1.2, marks: fan ? [{ at: 100, words: "Full speed", limit: true }, ...(now.duty !== undefined ? [{ at: now.duty, words: `${Math.round(now.duty)}%` }] : [])] : [] }] : []),
  ];
  const cells = [["GPU base", num.wasBase, num.base, undefined], ["GPU boost", num.wasBoost, num.boost, now.mhz], ["Memory", num.wasMemory, num.memory, c.memory]] as const;
  return (
    <div className="oc">
      <Lanes lanes={lanes} held={c.reason} />
      <div className="og-pair">
        <section><div className="oc-h"><h2>Clocks</h2><span>MHz</span></div>
          <table className="og-clocks"><thead><tr><td /><th scope="col">Default</th><th scope="col">Set to</th><th scope="col" className="now">Now</th></tr></thead>
            <tbody>{cells.filter((r) => r[1] ?? r[2]).map(([name, was, set, at]) => <tr key={name}><th scope="row">{name}</th><td>{was && mhz(was)}</td><td>{set && mhz(set)}</td><td className="now">{at && mhz(at)}</td></tr>)}</tbody></table>
        </section>
        {c.card && <section><div className="oc-h"><h2>Link</h2><span>{c.share !== undefined && slower(c.share, c.slot, c.card)}</span></div>
          <table className="og-clocks"><thead><tr><td /><th scope="col">Card</th><th scope="col">Slot</th><th scope="col" className="now">Now</th></tr></thead>
            <tbody><tr><th scope="row">PCIe</th><td>{gen(c.card)}</td><td>{gen(c.slot)}</td><td className="now">{gen(c.link)}</td></tr>
              {c.moves && <tr><th scope="row">Speed</th><td /><td /><td className="now">{c.moves}</td></tr>}
              {c.rebar.known && <tr><th scope="row">Resizable BAR</th><td /><td /><td className={`now${c.rebar.look ? " is-look" : ""}`}>{c.rebar.say}</td></tr>}</tbody></table>
        </section>}
      </div>
      <SpecGrid title="Specs" items={[["gpu.code", "GPU"], ["gpu.arch", "Architecture"], ["gpu.shaders", "Shaders"], ["gpu.rtCores", "RT cores"], ["gpu.tmus", "TMUs"], ["gpu.rops", "ROPs"], ["gpu.memory.type", "Memory type"], ["gpu.memory.bus", "Bus width"], ["gpu.memory.bandwidth", "Bandwidth"], ["gpu.memory.maker", "Memory maker"], ["gpu.driver.version", "Driver"], ["gpu.bios", "VBIOS"]]} />
      <Doors groups={["card", "units", "memory", "limits", "rebar", "driver", "links", "board", "api", "directx", "video", "vulkan"]} />
    </div>
  );
}
