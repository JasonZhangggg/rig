// The battery's Specs tab: what a full charge holds against new and how that went, the battery itself, and what it's
// doing now, from the same readings as the sentence over it.
import { isTable, type SheetRow } from "@rig/core";
import { Doors, FactRow, LineEnds, PartSheet, RowList, ScaleLine, SheetCard, Stack, Stacks, UnitScope, useFact, type SheetProps } from "../../components/sheet";
import { useApp } from "../../state";

const wh = (t?: string | number | null) => (t == null ? NaN : parseFloat(String(t).replace(/,/g, "")));

/** What it holds full as a share of what it held new, with how it got there. */
function Holds() {
  const full = useFact("battery.full").text, design = useFact("battery.design").text, holds = useFact("battery.holds").text;
  if (!full || !design) return null;
  return (
    <>
      <ScaleLine fill={wh(full)} max={wh(design)} text={`Holds ${full} of the ${design} it held new${holds ? `, ${holds}` : ""}`} />
      <LineEnds><span data-fact="battery.full"><b>{full}</b> full now</span><span data-fact="battery.design"><b>{design}</b> new</span></LineEnds>
    </>
  );
}

const W = 260, H = 36;
/** What a full charge held, week by week, against new: from Windows' battery report, newest at the right. */
function Weeks() {
  const table = useFact("battery.history").value, design = wh(useFact("battery.design").text);
  if (!isTable(table) || !design) return null;
  const weeks = table.rows.map(([from, held]) => ({ from: String(from), held: wh(held) })).filter((w) => w.held > 0).reverse();
  if (weeks.length < 4) return null;
  // From half of new, or lower where it went lower, so a few percent of wear doesn't look like a cliff.
  const low = Math.min(design / 2, ...weeks.map((w) => w.held)) * 0.96, high = Math.max(design, ...weeks.map((w) => w.held));
  const at = weeks.map((w, i) => `${((i / (weeks.length - 1)) * W).toFixed(1)},${(H - 2 - ((w.held - low) / (high - low)) * (H - 4)).toFixed(1)}`).join(" ");
  const first = weeks[0], last = weeks[weeks.length - 1];
  return (
    <div className="batt-weeks">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Held ${first.held} Wh ${weeks.length} weeks ago and ${last.held} Wh in the last one`}>
        <polygon points={`0,${H} ${at} ${W},${H}`} fill="var(--data-soft)" />
        <polyline points={at} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <LineEnds><span>{weeks.length} weeks ago, <b>{first.held} Wh</b></span><span>Now</span></LineEnds>
    </div>
  );
}

/** What the battery is doing now. Not among its facts, as it changes with every reading. */
function Now({ full }: { full: number }) {
  const { pc } = useApp();
  const b = pc.battery;
  if (!b) return null;
  const volts = pc.readings?.find((r) => r.part === "battery" && r.type === "voltage" && r.value != null)?.value;
  const row = (id: string, label: string, text: string | false | undefined, what?: string): SheetRow[] => (text ? [{ id: `now.${id}`, label, text, value: text, from: "pc", ...(what ? { what } : {}) }] : []);
  const rows = [
    ...row("level", "Charge", b.level != null && (full > 0 ? `${b.level}%, ${((full * b.level) / 100).toFixed(1)} Wh` : `${b.level}%`)),
    ...row("state", "Doing", b.state === "discharging" ? "Running the laptop" : b.state === "charging" ? "Charging" : b.state === "plugged" ? "Plugged in, not charging" : undefined),
    ...row("watts", b.state === "charging" ? "Charging at" : "Using", b.watts != null && b.state !== "plugged" && `${b.watts} W`),
    ...row("volts", "Voltage", volts != null && `${volts.toFixed(2)} V`),
    ...row("time", b.state === "charging" ? "Full in" : "Lasts another", b.time?.figure),
    ...row("stops", "Stops charging at", b.charge?.stopsAt != null && `${b.charge.stopsAt}%`),
  ];
  if (!rows.length) return null;
  return (
    <section className="ps-card" aria-labelledby="batt-now-h">
      <div className="ps-h"><h2 id="batt-now-h">{pc.online ? "Right now" : "At the last reading"}</h2></div>
      <RowList label="Right now">{rows.map((r) => <FactRow key={r.id} row={r} />)}</RowList>
    </section>
  );
}

export function BatterySheet(props: SheetProps) {
  // Two batteries in one laptop share its charge, so what it's doing now is said once, for both.
  const full = props.units.reduce((n, u) => n + (wh(typeof u.facts["battery.full"] === "string" ? u.facts["battery.full"] : null) || 0), 0);
  return (
    <PartSheet {...props}>
      {props.units.map((u, i) => (
        <UnitScope key={u.id} unit={u}>
          {props.units.length > 1 && <h2 className="ps-unit-h">{u.name}</h2>}
          <Stacks>
            <Stack><SheetCard title="Health" of={["health"]} drawn={["battery.full", "battery.design"]} after={<Weeks />}><Holds /></SheetCard></Stack>
            <Stack><SheetCard title="Battery" of={["battery"]} /></Stack>
            {i === 0 && <Stack><Now full={full} /></Stack>}
          </Stacks>
          <Doors title="More" />
        </UnitScope>
      ))}
    </PartSheet>
  );
}
