// The battery's page: its health and what it does now, what the weeks and nights took from it, and how to stretch it.
import { hoursMinutes, type BatteryView } from "@rig/core";
import { Amount, Doors, Figures, LiveRows, PartSheet, SheetCard, UnitScope, useFact, useRowsOf, type SheetProps } from "../../components/sheet";
import { useApp } from "../../state";
import { Piece, PlainRows } from "../plainRows";
import { useSensorRows } from "../sensorRows";
import { capacityOf, inWh } from "./capacity";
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
        {units.map((u, i) => <UnitScope key={u.id} unit={u}><Now name={several ? u.name : undefined} says={i === 0} part={part} /></UnitScope>)}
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
        {units.map((u, i) => (
          <UnitScope key={u.id} unit={u}>
            {several && <h2 className="ps-unit-h">{u.name}</h2>}
            <div className="lv-cols">
              <SheetCard title="Battery" of={["battery.wear", "battery"]} />
              {i === 0 && <LiveRows title={pc.online === false ? "At the last reading" : "Right now"} rows={rows} />}
            </div>
            <Doors />
          </UnitScope>
        ))}
      </div>
    </PartSheet>
  );
}

/** What it's doing beside its charge, in a few words. */
const doing = (b: BatteryView) => { const stops = b.charge?.stopsAt; return b.state === "discharging" ? "on battery" : b.state === "charging" ? "charging" : b.state !== "plugged" ? undefined : (b.level ?? 0) >= 99 ? "plugged in, full" : stops != null && stops < 100 ? `plugged in, stops at ${stops}%` : "plugged in, not charging"; };

/** `name`: one of two batteries. They share one charge, so only the first (`says`) has it. */
function Now({ name, says, part }: { name?: string; says: boolean; part: SheetProps["part"] }) {
  const { pc } = useApp(), old = name ? undefined : capacityOf(part), holds = useFact("battery.holds"), cycles = useFact("battery.cycles").text, b = says ? pc.battery : undefined;
  const full = inWh(useFact("battery.full").value) ?? old?.wh, design = inWh(useFact("battery.design").value) ?? old?.design, health = holds.text ?? (old && `${old.share}%`), level = b?.level, charging = b?.state === "charging";
  return (
    <>
      {name && <p className="ps-sub">{name}</p>}
      <Figures label={name ?? "Battery now"} figures={[
        !!health && { name: "Health", value: health, of: "of what it held new", look: (holds.num ?? old?.share ?? 100) < 80, fact: "battery.holds" },
        full !== undefined && { name: "Holds when full", value: <Amount text={`${full.toFixed(1)} Wh`} />, of: design && `of ${design.toFixed(1)} Wh new`, fact: "battery.full battery.design" },
        !!cycles && { name: "Charge cycles", value: cycles, fact: "battery.cycles" },
        b != null && level != null && { name: "Charge", value: `${level}%`, of: [doing(b), name && "both together"].filter(Boolean).join(", "), look: level <= 15 && !charging },
        !!b?.watts && b.state !== "plugged" && { name: charging ? "Charging at" : "Using now", value: <Amount text={`${b.watts} W`} /> },
        !!b?.time?.figure && b.state !== "plugged" && { name: charging ? "Full in" : "Time left", value: b.time.figure },
      ]} />
    </>
  );
}
