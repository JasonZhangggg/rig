// What fits down the cable: each picture this screen could be sent, against what the link carries. The one it has now is marked.
import { useMemo } from "react";
import { cableTry, pictureTakes, type UnitFacts } from "@rig/core";
import { MiniTable, NowKey, type MiniCell } from "../../components/sheet";

const gb = (n: number) => String(Number(n.toFixed(1)));

export function CableTable({ unit, laptop }: { unit: UnitFacts; laptop: boolean }) {
  const t = useMemo(() => cableTry(unit), [unit]);
  if (!t) return null;
  const { now, room } = t, title = laptop ? "Link" : "The cable";
  let over = false;
  const cell = (w: number, h: number, bits: number, hz: number): MiniCell => {
    const takes = pictureTakes(unit, { w, h, bits, hz }), no = takes > room;
    over ||= no;
    return { quiet: no, text: <>{no ? "No" : "Yes"} <small>{gb(takes)}</small></> };
  };
  const rows = t.sizes.flatMap((s) => t.bits.map((bits) => { const on = s.w === now.w && s.h === now.h && bits === now.bits; return { key: `${s.name} ${bits}`, now: on, cells: [`${s.name}, ${bits}-bit`, ...t.rates.map((hz) => cell(s.w, s.h, bits, hz))] }; }));
  return (
    <section className="cable" aria-label={title}>
      <div className="drv-h"><h3>{title}</h3><p data-fact="display.carries display.needs"><b className="num">{gb(pictureTakes(unit, now))} of {gb(room)} Gb/s</b> used <NowKey /></p></div>
      <MiniTable label="What fits, in Gb/s" nowWords="in use now" cols={[{ name: "Fits, Gb/s" }, ...t.rates.map((hz) => ({ name: `${hz} Hz`, now: hz === now.hz }))]} rows={rows} />
      {over && <p className="ps-note">No: only compressed (DSC)</p>}
    </section>
  );
}
