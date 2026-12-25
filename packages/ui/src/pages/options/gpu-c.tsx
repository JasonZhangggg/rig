// Option C, Compare: what the card came with, what it's set to, what it does now and the most it has done, a row for each.
import { Doors, PartSheet, useFact, useFigure, type SheetProps } from "../../components/sheet";
import { U, useSeen, VsTable } from "./cpu-kit";
import { gen, mhz, one, slower, useCard } from "./gpu-now";

export const GpuCompare = (props: SheetProps) => <PartSheet {...props}><Compare {...props} /></PartSheet>;

const pct = (n: number) => `${Math.round(n * 100)}%`;
const apart = (v: number, of: number) => (Math.abs(v - of) < 1 ? "As rated" : `${Math.round(Math.abs(v - of))} ${v > of ? "over" : "under"}`);

function Compare(props: SheetProps) {
  const c = useCard(props), { now, num, rows } = c, seen = useSeen(rows), limit = now.limit ?? now.rated, fanRange = useFigure("gpu.limit.fan").text, reach = useFact("gpu.rebar.bar1").text;
  const hi = { mhz: seen("gpu.clock.core"), memory: seen("gpu.clock.memory"), watts: seen("gpu.power.board", "gpu.power.whole"), temp: seen("gpu.temp.core"), spot: seen("gpu.temp.hotspot"), used: seen("gpu.memory.used"), rpm: seen("gpu.fan.rpm") };
  const T = (v: number | undefined) => (v === undefined ? null : <U v={c.temp(v)} u={c.deg} />), W = (v: number | undefined, d = 0) => (v === undefined ? null : <U v={v.toFixed(d)} u="W" />), M = (v: number | undefined) => (v === undefined ? null : mhz(v)), G = (v: number | undefined, d = 1) => (v === undefined ? null : <U v={v.toFixed(d)} u="GB" />);
  const reason = c.reason?.reading?.text, held = now.load !== undefined && reason && !/^(idle|none)$/i.test(reason) ? reason : undefined, was = num.wasBoost ?? num.boost, size = num.size && num.size / 1024;
  return (
    <div className="oc">
      {now.mhz !== undefined && (
        <section className="oc-gap" aria-label="Clock now against its rating">
          <div className="is-now"><h2>GPU clock now</h2><b>{mhz(now.mhz)}<small>MHz</small></b></div>
          {was && <div><h2>Rated boost</h2><b>{mhz(was)}<small>MHz</small></b></div>}
          <div className="is-why"><h2>Held back by</h2><b>{held ?? "Nothing"}</b>{held && /power/i.test(held) && now.limit && now.watts !== undefined && <span>{Math.round(now.watts)} of {Math.round(now.limit)} W</span>}</div>
        </section>
      )}
      <VsTable label="Graphics card, rated against now" cols={["Rated", "Set to", "Now", <>Highest<small>since opened</small></>]} groups={[
        { title: "Clocks, MHz", rows: [
          num.base !== undefined && { key: "base", name: "Base", cells: [M(num.wasBase), M(num.base), null, null], say: num.wasBase ? (num.base === num.wasBase && num.boost === num.wasBoost ? "Not overclocked" : apart(num.base, num.wasBase)) : undefined },
          now.mhz !== undefined && { key: "boost", name: "Boost", on: true, cells: [M(num.wasBoost), M(num.boost), M(now.mhz), M(hi.mhz)], say: was ? apart(now.mhz, was) : undefined },
          c.memory !== undefined && { key: "memory", name: "Memory", cells: [M(num.wasMemory), M(num.memory), M(c.memory), M(hi.memory)], say: num.wasMemory ? apart(c.memory, num.wasMemory) : undefined },
        ] },
        { title: "Power and heat", rows: [
          now.watts !== undefined && { key: "power", name: "Power", cells: [W(num.comes), W(now.limit), W(now.watts, 1), W(hi.watts, 1)], say: limit ? (now.hold?.place === "power" ? `${pct(now.watts / limit)}, at its limit` : `${pct(now.watts / limit)} of its limit`) : undefined, ...(limit ? { share: now.watts / limit } : {}) },
          now.temp !== undefined && { key: "heat", name: "Heat", cells: [T(num.madeFor), T(num.target), T(now.temp), T(hi.temp)], say: num.target ? `${Math.round(num.target - now.temp)}° to spare` : undefined, look: now.hold?.place === "cooling", ...(num.target ? { share: now.temp / num.target } : {}) },
          c.spot !== undefined && { key: "spot", name: "Hot spot", cells: [null, null, T(c.spot), T(hi.spot)], say: now.temp !== undefined ? `${Math.round(c.spot - now.temp)}° over the chip` : undefined },
          now.fans.length > 0 && { key: "fan", name: "Fan", cells: [fanRange ? /\d+% to \d+%/.exec(fanRange)?.[0] ?? null : null, null, <U key="n" v={c.rpm.toLocaleString("en-US")} u="rpm" />, hi.rpm ? <U key="h" v={hi.rpm.toLocaleString("en-US", { maximumFractionDigits: 0 })} u="rpm" /> : null], ...(now.duty !== undefined ? { say: `${Math.round(now.duty)}% of full speed`, share: now.duty / 100 } : {}) },
        ] },
        { title: "Memory and link", notes: ["card", "slot", "", ""], rows: [
          c.link && { key: "link", name: "PCIe link", cells: [gen(c.card), gen(c.slot), gen(c.link), null], ...(c.share !== undefined ? { say: slower(c.share, c.slot, c.card), share: c.share } : {}) },
          c.rebar.known && { key: "rebar", name: "Resizable BAR", cells: [null, null, c.rebar.say, null], say: c.rebar.off && reach ? `${reach} at a time` : undefined, look: c.rebar.look },
          size !== undefined && now.used !== undefined && { key: "used", name: "Memory in use", cells: [G(size, 0), null, G(now.used / 1024), G(hi.used)], say: `${one(size - now.used / 1024)} GB free`, share: now.used / 1024 / size },
        ] },
      ]} />
      <Doors groups={["card", "units", "memory", "clocks", "limits", "rebar", "api", "driver", "links", "board", "directx", "video", "vulkan"]} />
    </div>
  );
}
