// One part now: its figures and one large chart, then its cores or its main sensors. Full goes on with every sensor it has.
import { useCallback, useEffect, useMemo, useState } from "react";
import { slowsAt, unitSensorRows, type UnitFacts } from "@rig/core";
import { useAsked } from "../../components/DetailSheet";
import { SensorTable, UnitSwitch, type TableRow } from "../../components/sheet";
import { useKept } from "../../nav";
import { useApp } from "../../state";
import { useSensorRows } from "../sensorRows";
import { useUnits } from "../sheets";
import { ChartCtx, type ChartAt } from "../simple/pick";
import { SimplePage } from "../simple/SimplePage";
import { setView, useView, ViewSwitch, type View } from "../simple/view";
import { rangePart, WeekTemps } from "../TempRange";
import { Cores, EveryCore, useCoreSensors } from "./Cores";
import { OtherNow } from "./OtherNow";
import { PartHead } from "./PartHead";
import { netUnits, partOfPlace, type Place } from "./places";

/** The parts with figures and a chart of their own. */
const OWN = new Set(["cpu", "gpu", "ram"]);

export function PartNow({ place }: { place: Place }) {
  const { pc } = useApp(), part = partOfPlace(pc, place), read = useUnits(place.part), def = read.def, view = useView(), net = place.part === "network";
  // Only an adapter that's connected has anything to show here.
  const sheet = useMemo(() => { if (!net) return read; const units = netUnits(pc); return { ...read, units, unit: units.find((u) => u.id === read.unit?.id) ?? units[0] }; }, [net, read, pc]);
  // The part as the rest of Rig has it is its main unit; another graphics chip picked over the name has its own sensors.
  const main = !def?.turns || !sheet.unit || (!net && sheet.unit === sheet.units[0]);
  const all = useSensorRows(place.part, part, main ? undefined : sheet.unit), { drive } = place;
  const rows = useMemo((): TableRow[] => (drive ? unitSensorRows(pc, drive) : all), [pc, drive, all]), live = rows.some((r) => r.reading?.value != null);
  // Before the helper's first answers, or with an older one, a part has its sensors and no facts.
  const unit = useMemo((): UnitFacts => sheet.unit ?? { part: def!.sheet, id: "", name: part.name, main: true, facts: {} }, [sheet.unit, def, part.name]);
  const cores = useCoreSensors(place.id === "cpu" ? unit : undefined);
  // A sensor that was searched for is in Full's list, so finding one shows Full here without changing what the person picked.
  const [found, setFound] = useState(false), simple = view === "simple" && !found, pick = (v: View) => { setFound(false); setView(v); };
  useAsked(simple ? [`sensor-${place.part}`] : [], () => setFound(true));
  useEffect(() => setFound(false), [place.id]);
  // A reading near its limit is amber in the list too, while the part's page says so.
  const hot = useMemo(() => new Set(part.warn && main && !drive ? rows.flatMap((r) => (r.reading?.type === "temperature" && Math.round(r.reading.value ?? 0) === part.temp ? [r.reading.id] : [])) : []), [rows, part.warn, part.temp, main, drive]);
  // What the figures say isn't said again in the list under them, but for a search.
  const [picked, pickChart] = useKept<string | null>(`chart:${place.id}`, null), [said, setSaid] = useState<readonly string[]>([]);
  const [drawn, setDrawn] = useState<string | null>(null), told = useCallback((ids: readonly string[]) => setSaid(ids), []);
  const chart = useMemo((): ChartAt => ({ place: place.nowOnly ? undefined : place.id, picked, pick: pickChart, drawn, drew: setDrawn, full: !simple, said: told }), [place.nowOnly, place.id, picked, pickChart, drawn, simple, told]);
  const apart = useMemo(() => new Set([...said, ...(place.id === "cpu" ? cores.drawn : [])]), [said, place.id, cores.drawn]);
  const range = main && part.temp !== undefined && part.limit ? rangePart(place.part) : null;
  return (
    <>
      <PartHead place={place} name={main ? undefined : sheet.unit!.name} right={live && <ViewSwitch at={simple ? "simple" : "full"} onPick={pick} />}>
        {def?.turns && sheet.unit && <UnitSwitch units={sheet.units} at={sheet.unit.id} onPick={sheet.pick} label={`Which ${place.name.toLowerCase()}`} />}
      </PartHead>
      {!live ? <p className="muted pf-none">{part.asleep ? "Asleep to save power, so there's nothing to read." : pc.unitsReading ? `Reading the ${place.name.toLowerCase()}…` : "No readings come from it right now."}</p> : (
        <ChartCtx.Provider value={chart}>
          {OWN.has(place.part) ? <SimplePage id={place.part} part={part} sheet={def!.sheet} unit={unit} units={def!.turns || !sheet.units.length ? [unit] : sheet.units} main={main} /> : <OtherNow place={place} part={part} rows={rows} simple={simple} />}
          {place.id === "cpu" && (simple ? <Cores unit={unit} /> : <EveryCore cores={cores} sensors={rows} />)}
          {!simple && range && <WeekTemps part={{ ...part, temp: part.temp!, limit: (place.id === "cpu" && slowsAt(unit)) || part.limit! }} id={range} />}
          {!simple && rows.some((r) => r.reading && !apart.has(r.reading.id)) && <SensorTable id={place.part} place={place.id} title="Other sensors" rows={rows} apart={apart} hot={hot} />}
        </ChartCtx.Provider>
      )}
    </>
  );
}
