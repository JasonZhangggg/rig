// The battery's page: its health, what the weeks and nights took from it, and how to stretch it. Its charge and what it
// gives or takes now are on Performance.
import { hoursMinutes } from "@rig/core";
import { Amount, Doors, Figures, PartSheet, SheetCard, UnitScope, useFact, type SheetProps } from "../../components/sheet";
import { useApp } from "../../state";
import { Piece, PlainRows } from "../plainRows";
import { capacityOf, inWh } from "./capacity";
import { Sleeps } from "./Night";
import { Savers } from "./Savers";
import { Weeks } from "./Weeks";

export function BatterySheet(props: SheetProps) {
  const { pc } = useApp(), { part, units } = props, b = pc.battery;
  const several = units.length > 1;
  return (
    <PartSheet {...props}>
      <div className="lp">
        {units.map((u, i) => <UnitScope key={u.id} unit={u}><Health name={several ? u.name : undefined} says={i === 0} part={part} /></UnitScope>)}
        <div className="batt-two">
          <div className="lp-stack">
            {pc.unitsReading ? <div className="weeks-coming" aria-hidden="true" /> : <UnitScope unit={units[0]}><Weeks /></UnitScope>}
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
          <div className="lp-stack">{b && <Savers battery={b} />}</div>
        </div>
        {units.map((u) => (
          <UnitScope key={u.id} unit={u}>
            {several && <h2 className="ps-unit-h">{u.name}</h2>}
            <div className="lv-cols"><SheetCard title="Battery" of={["battery.wear", "battery"]} /></div>
            <Doors />
          </UnitScope>
        ))}
      </div>
    </PartSheet>
  );
}

/** `name`: one of two batteries. They share one charge limit, so only the first (`says`) has it. */
function Health({ name, says, part }: { name?: string; says: boolean; part: SheetProps["part"] }) {
  const { pc } = useApp(), old = name ? undefined : capacityOf(part), holds = useFact("battery.holds"), cycles = useFact("battery.cycles").text, stops = says ? pc.battery?.charge?.stopsAt : undefined;
  const full = inWh(useFact("battery.full").value) ?? old?.wh, design = inWh(useFact("battery.design").value) ?? old?.design, health = holds.text ?? (old && `${old.share}%`);
  return (
    <>
      {name && <p className="ps-sub">{name}</p>}
      <Figures label={name ?? "The battery"} figures={[
        !!health && { name: "Health", value: health, of: "of what it held new", look: (holds.num ?? old?.share ?? 100) < 80, fact: "battery.holds" },
        full !== undefined && { name: "Holds when full", value: <Amount text={`${full.toFixed(1)} Wh`} />, of: design && `of ${design.toFixed(1)} Wh new`, fact: "battery.full battery.design" },
        !!cycles && { name: "Charge cycles", value: cycles, fact: "battery.cycles" },
        stops != null && stops < 100 && { name: "Charges to", value: `${stops}%`, of: "as it's set" },
      ]} />
    </>
  );
}
