// The battery's page: what it holds of what it held, what the last nights and weeks took from it, and how to stretch it.
import { hoursMinutes } from "@rig/core";
import { Doors, LiveRows, PartSheet, SheetCard, UnitScope, useFact, useRowsOf, type SheetProps } from "../../components/sheet";
import { useApp } from "../../state";
import { Piece, PlainRows } from "../plainRows";
import { useSensorRows } from "../sensorRows";
import { BatteryBody, inWh } from "./BatteryBody";
import { capacityOf } from "./capacity";
import { Sleeps } from "./Night";
import { Savers } from "./Savers";
import { Weeks } from "./Weeks";

const NOW = ["battery.rate", "battery.amps", "battery.voltage", "battery.temp"];

export function BatterySheet(props: SheetProps) {
  const { pc } = useApp(), { part, units } = props, b = pc.battery;
  const rows = useRowsOf(useSensorRows("battery", part), NOW), several = units.length > 1;
  return (
    <PartSheet {...props}>
      <div className="lp">
        <div className={several ? "cells" : undefined}>{units.map((u, i) => <UnitScope key={u.id} unit={u}><Body name={several ? u.name : undefined} says={i === 0} part={part} /></UnitScope>)}</div>
        <div className="batt-two">
          <div className="lp-stack">
            {b?.sleeps?.length ? <Sleeps sleeps={b.sleeps} /> : null}
            {b?.drain && (
              <Piece title="Today on battery">
                <PlainRows label="Today on battery" rows={[
                  { id: "drain.went", label: `Used in ${hoursMinutes(b.drain.minutes)}`, text: `${b.drain.from}% to ${b.drain.to}%` },
                  b.drain.fastest && { id: "drain.fastest", label: "Fell fastest", text: b.drain.fastest.when },
                  !!b.drain.fastest?.apps.length && { id: "drain.apps", label: "Busy then", text: b.drain.fastest.apps.join(", ") },
                ]} />
              </Piece>
            )}
          </div>
          <div className="lp-stack">{pc.unitsReading ? <div className="weeks-coming" aria-hidden="true" /> : <UnitScope unit={units[0]}><Weeks /></UnitScope>}{b && <Savers battery={b} />}</div>
        </div>
        {units.map((u, i) => (
          <UnitScope key={u.id} unit={u}>
            {several && <h2 className="ps-unit-h">{u.name}</h2>}
            <div className="lv-cols">
              <SheetCard title="Wear" of={["battery.wear", "battery.cycles"]} />
              <SheetCard title="Battery" of={["battery"]} />
              {i === 0 && <LiveRows title={pc.online === false ? "At the last reading" : "Right now"} rows={rows} />}
            </div>
            <Doors />
          </UnitScope>
        ))}
      </div>
    </PartSheet>
  );
}

function Body({ name, says, part }: { name?: string; says: boolean; part: SheetProps["part"] }) {
  const { pc } = useApp(), old = capacityOf(part), holds = useFact("battery.holds").text;
  const full = inWh(useFact("battery.full").value), design = inWh(useFact("battery.design").value);
  return <>{name && <p className="ps-sub">{name}</p>}<BatteryBody battery={pc.battery} full={full ?? (name ? undefined : old?.wh)} design={design ?? (full || name ? undefined : old?.design)} holds={holds} both={!!name} says={says} /></>;
}
