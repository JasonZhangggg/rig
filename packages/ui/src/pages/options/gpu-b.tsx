// Option B, Sheet: GPU-Z's first page and its sensors as one screen, each group with what it does now beside its specs.
import { useSheet, PartSheet, useFact, type SheetProps } from "../../components/sheet";
import { Bar, Box, Facts, Lead, MoreLine } from "./cpu-kit";
import { gen, mhz, one, slower, useCard } from "./gpu-now";

export const GpuBoxes = (props: SheetProps) => <PartSheet {...props}><Boxes {...props} /></PartSheet>;

function Boxes(props: SheetProps) {
  const c = useCard(props), { now, num, at } = c, { rows } = useSheet(), limit = now.limit ?? now.rated, rev = useFact("gpu.revision").text;
  const text = (id: string) => rows.get(id)?.text, size = num.size, w = (id: string) => { const v = at(id); return v === undefined ? undefined : `${one(v)} W`; }, volts = at("gpu.volt.core");
  const lines = [["Default", num.wasBase, num.wasBoost, num.wasMemory], ["Set to", num.base, num.boost, num.memory], ["Now", undefined, now.mhz, c.memory]] as const;
  const loads = [["GPU", now.load], ["Memory controller", now.busy], ["Memory in use", size && now.used !== undefined ? (now.used / size) * 100 : undefined], ["Fan", now.duty], ["Video engine", at("gpu.load.video")], ["PCIe bus", at("gpu.load.bus")]] as const;
  const reason = c.reason?.reading?.text;
  return (
    <div className="oc-boxes is-gpu">
      <Box title="GPU clock" area="clock">
        {now.mhz !== undefined && <Lead value={mhz(now.mhz)} unit="MHz" of={num.most ? `of ${mhz(num.most)} allowed` : undefined} bar={num.most ? now.mhz / num.most : undefined} />}
        <table className="oc-grid og-set"><colgroup><col className="n" /><col /><col /><col /></colgroup><tbody>
          <tr className="h"><th scope="row">MHz</th><td>Base</td><td>Boost</td><td>Memory</td></tr>
          {lines.map(([name, ...cells]) => <tr key={name} className={name === "Now" ? "is-now" : undefined}><th scope="row">{name}</th>{cells.map((v, i) => <td key={i}>{v === undefined ? "" : mhz(v)}</td>)}</tr>)}
        </tbody></table>
      </Box>
      <Box title="Power" area="power">
        {now.watts !== undefined && <Lead value={one(now.watts)} unit="W" of={limit ? `of ${Math.round(limit)} W ${now.limit === undefined ? "rated" : "limit"}` : undefined} bar={limit ? now.watts / limit : undefined} />}
        <Facts items={[reason !== undefined && { name: "Held back by", value: /^idle$/i.test(reason) ? "Nothing" : reason }, { name: "8-pin plug", value: w("gpu.power.plug") }, { name: "Slot", value: w("gpu.power.slot") }, ["gpu.limit.powerRange", "Can be set to"]]} />
      </Box>
      <Box title="Heat and fan" area="heat">
        {now.temp !== undefined && <Lead value={c.temp(now.temp)} unit={c.deg} look={now.hold?.place === "cooling"} of={num.target ? `of ${c.degrees(num.target)} target` : undefined} bar={num.target ? now.temp / num.target : undefined} />}
        <Facts items={[c.spot !== undefined && { name: "Hot spot", value: c.degrees(c.spot) }, ["gpu.limit.tempSlowdown", "Slows down at"], now.fans.length > 0 && { name: "Fan", value: c.rpm ? `${c.rpm.toLocaleString("en-US")} rpm` : "Stopped" }, volts !== undefined && { name: "Voltage", value: `${volts.toFixed(3)} V` }]} />
      </Box>
      <Box title="Load now" area="load"><div className="og-loads">{loads.filter((l) => l[1] !== undefined).map(([name, v]) => <div key={name}><span>{name}</span><b>{Math.round(v!)}%</b><Bar at={v! / 100} /></div>)}</div></Box>
      <Box title="Chip" area="chip"><Facts items={[{ name: "GPU", value: text("gpu.code"), said: rev && `rev. ${rev}`, id: "gpu.code" }, ["gpu.arch", "Architecture"], ["gpu.process", "Process"], ["gpu.die", "Die size"], ["gpu.transistors", "Transistors"], ["gpu.released", "On sale since"]]} /></Box>
      <Box title="Units" area="units"><Facts items={[["gpu.shaders", "Shaders"], ["gpu.tmus", "TMUs"], ["gpu.rops", "ROPs"], { name: "RT / AI cores", value: [text("gpu.rtCores"), text("gpu.aiCores")].filter(Boolean).join(" / ") || undefined }, ["gpu.texelRate", "Texture fillrate"], ["gpu.flops", "Compute (FP32)"]]} /></Box>
      <Box title="Memory" area="memory"><Facts items={[now.used !== undefined && { name: "In use", value: `${one(now.used / 1024)}${size ? ` of ${Math.round(size / 1024)}` : ""} GB` }, ["gpu.memory.type", "Type"], ["gpu.memory.maker", "Maker"], ["gpu.memory.bus", "Bus width"], ["gpu.memory.bandwidth", "Bandwidth"], ["gpu.memory.rate", "Data rate"]]} /></Box>
      <Box title="Link" area="link"><Facts items={[c.link && { name: "Now", value: `PCIe ${gen(c.link)}`, said: c.moves }, c.card && { name: "Card", value: `PCIe ${gen(c.card)}` }, c.slot && { name: "Slot", value: `PCIe ${gen(c.slot)}` }, c.share !== undefined && { name: "Runs at", value: slower(c.share, undefined, undefined) }]} /></Box>
      <Box title="Driver" area="driver"><Facts items={[["gpu.driver.version", "Version"], ["gpu.driver.date", "Date"], ["gpu.bios", "VBIOS"], ["gpu.ids", "Device ID"]]} /></Box>
      <Box title="Supports" area="api"><Facts items={[c.rebar.known && { name: "Resizable BAR", value: c.rebar.say, look: c.rebar.look }, ["gpu.api.directx", "DirectX"], ["gpu.api.vulkan", "Vulkan"], ["gpu.api.cuda", "CUDA"]]} /></Box>
      <div style={{ gridArea: "more" }}><MoreLine skip={["driver", "card", "units", "memory", "bus", "clocks", "api", "sli", "cuda", "opengl", "opencl", "timings"]} /></div>
    </div>
  );
}
