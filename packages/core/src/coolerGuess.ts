// Liquid or air: Rig's guess at a desktop's processor cooler from what it already reads, for the 3D view to draw until
// the person picks one under Customize. Windows never names most coolers, so this only says liquid on evidence, and
// says what that evidence was; with none it keeps the typical air cooler.
import { coolerFromName, coolerSeen, type CoolerSeen } from "./build";
import { controlOf, runsLikePump, STEADY } from "./fanRole";
import { fanCurve } from "./fansNow";
import type { HistoryPoint } from "./model";
import type { Sensor } from "./telemetry";

export interface CoolerEvidence {
  /**
   * The helper's sensors (a liquid cooler's own controller, the board's fan inputs, their controls and temperatures).
   * `min` and `max` are each one's lowest and highest since the helper started, which say whether a fan holds one speed.
   */
  sensors?: readonly (Pick<Sensor, "hw" | "hwName" | "type" | "name" | "value"> & Partial<Pick<Sensor, "id" | "min" | "max">>)[];
  /** Devices Windows lists (devices.ts), when Rig has read them: name and instance id ("USB\\VID_2433&PID_B200\\..."). */
  devices?: readonly { name: string; id?: string }[];
  /** Part names the person gave Rig, such as a cooler's model typed in for its manual. */
  names?: readonly string[];
  /** The apps that start with Windows (SystemFacts.startupApps): their names and commands. */
  apps?: readonly { name: string; command?: string }[];
  /** Recorded readings, for whether the board's fastest fan held one speed while the processor's heat moved (fanCurve). */
  history?: readonly HistoryPoint[];
}

// A USB controller that only liquid coolers carry, by the name Windows or the maker's driver gives it: the cooler's own
// name (coolerFromName), or the pump controllers that come in liquid coolers' boxes. Corsair's Commander Core comes with
// its liquid coolers; the Commander Core XT and Commander Pro are fan hubs sold alone, so they're left out.
const pumpControllers = /\bcommander core\b(?! xt)|\basetek\b|\bd5 ?next\b|\bhydro series\b/i;
// USB makers whose every product is a liquid cooler's controller: Asetek, which makes the pumps in many makers' coolers.
// NZXT, Corsair, Lian Li, Deepcool and Arctic also sell keyboards, mice and fan hubs on the same vendor id, so they go by name.
const liquidVendors = new Set(["2433"]);

/**
 * A pump on a board's fan input, by the name LibreHardwareMonitor or the board gives it: ASUS's "AIO Pump" and "W_PUMP+",
 * MSI's "Pump Fan", "PUMP_FAN1" and "PUMP_SYS1", Gigabyte's "SYS_FAN5_PUMP" or "System Fan #5 / Pump", "Water Pump".
 * ASRock's "CHA_FAN1/WP" is a fan header that can also run a pump, so it isn't one.
 */
const pumpInput = /(?<![a-z])(w_?)?pump(?![a-z])|(?<![a-z])aio(?![a-z])/i;
/**
 * A board's coolant sensors ("Water In", "Water Out", "W_IN", "W_OUT", "Coolant", "Water Flow"), which read only with a
 * loop wired to them. A plain thermistor input ("T_Sensor", Gigabyte's "EC_TEMP1") takes any probe, or none, so it isn't one.
 */
const coolantInput = /\bwater\b|\bcoolant\b|\bliquid\b|(?<![a-z])w[_ ](in|out|flow)(?![a-z])/i;
/** An input the board names for the processor's fan: it holds the cooler's fan as often as a pump, so its speed says neither. */
const cpuInput = /(?<![a-z])cpu(?![a-z])/i;
/**
 * Software that runs only liquid coolers and water loops, by the name or command it starts with: Asetek's (the pumps in
 * many makers' coolers) and EK's EK-Connect, for its loop controller. NZXT CAM, Corsair iCUE, Lian Li L-Connect, Armoury
 * Crate, MSI Center, Deepcool's and Arctic's apps, and Aqua Computer's aquasuite, also run fans, cases, keyboards, lights
 * or the board itself, so they say nothing. A cooler those apps run that reports itself is found by its controller (rule 1).
 */
const liquidApps: [RegExp, string][] = [[/\basetek\b/i, "Asetek's cooler software"], [/\bek-?connect\b/i, "EK-Connect"]];
/** A coolant temperature a loop could have, in °C: an empty sensor input reads nothing, 0 or a fixed nonsense figure. */
const coolantTemp = (v: number) => v >= 10 && v <= 70;
/** Below this a fan input's reading is noise, not something turning. */
const TURNING_RPM = 100;

/** Whether a device says what cooler is fitted: a liquid cooler's own controller. The only devices Rig remembers for the drawing. */
export const coolerDevice = (d: { name: string; id?: string }) =>
  coolerFromName(d.name.trim())?.kind === "aio" || pumpControllers.test(d.name) || liquidVendors.has(vendorOf(d.id) ?? "");

const vendorOf = (id = "") => /VID[_&](?:02)?([0-9A-F]{4})(?![0-9A-F])/i.exec(id)?.[1]?.toUpperCase();

/**
 * Liquid or air, and why. In order, the first that holds:
 * 1. A liquid cooler's own controller that reports a pump or coolant, or names a liquid cooler (coolerSeen).
 * 2. A part name the person gave that names a liquid or an air cooler.
 * 3. A USB device that is a liquid cooler's controller, by its name or by a maker that only makes those.
 * 4. A coolant temperature or flow the board reads (only a loop wired to its sensor gives one).
 * 5. Something turning on a board input named for a pump.
 * 6. A board fan input that runs like a pump (fanRole.ts runsLikePump): 2,000 rpm or more while set to a low duty, and
 *    steady across every reading since the helper started, or held there in the recorded history while the processor's
 *    heat moved. Not an input named for the processor's fan, which as often
 *    holds an air cooler's fan on a header that gives it full power.
 * 7. Software that only runs liquid coolers starts with Windows.
 * Otherwise nothing is returned and the view keeps its typical air cooler. Only for a desktop: a laptop's fans run fast
 * and steady as fans, so the caller leaves a laptop out.
 *
 * The pump input is the weakest: a board's PUMP_FAN or AIO_PUMP header runs a fan just as well, and some people plug one
 * in there. It still counts, since that header is meant for a pump and most people use it for one, but only while it
 * reads a speed now: a pump runs whenever the PC is on, so an input at 0 (empty, or a fan stopped at rest) isn't one.
 * Its reason says "something is plugged into" the header rather than "a pump", so the screen claims no more than that.
 * The fan input taken for a pump (5 and 6) is named in `pump`, so the Cooling page can say which fan it was.
 */
export function guessCooler(e: CoolerEvidence): CoolerSeen | undefined {
  const sensors = e.sensors ?? [];
  const own = coolerSeen(sensors);
  if (own?.liquid) return { ...own, because: own.name ? `it reports itself as ${own.name}` : "its controller reports a pump" };
  const ownShape = own?.name ? coolerFromName(own.name) : undefined;
  if (own && ownShape) return { ...own, because: `it reports itself as ${own.name}` };

  for (const n of e.names ?? []) {
    const shape = coolerFromName(n);
    if (shape) return { name: n.trim(), ...(shape.kind === "aio" ? { liquid: true } : {}), because: `you named it ${n.trim()}` };
  }

  for (const d of e.devices ?? []) {
    const name = d.name.trim();
    const shape = coolerFromName(name);
    if (shape?.kind === "aio") return { name, liquid: true, because: `${name} is plugged in by USB` };
    if (pumpControllers.test(name) || liquidVendors.has(vendorOf(d.id) ?? "")) return { liquid: true, because: `a liquid cooler's controller is plugged in by USB (${name})` };
  }

  const board = sensors.filter((s) => s.hw === "board");
  const coolant = board.find((s) => coolantInput.test(s.name) && !pumpInput.test(s.name) && s.value != null
    && (s.type === "temperature" ? coolantTemp(s.value) : /\bflow\b/i.test(s.name) && s.value > 0));
  if (coolant) return { liquid: true, because: `the board reads a water sensor (${coolant.name})` };

  const pump = board.find((s) => s.type === "fan" && pumpInput.test(s.name) && (s.value ?? 0) >= TURNING_RPM);
  if (pump) return { liquid: true, pump: pump.name, because: `something is plugged into the board's pump header (${pump.name})` };

  // The history keeps only the board's fastest fan, so it can vouch for that one: held near its speed now over 10° of heat.
  const curve = e.history?.length ? fanCurve(e.history) : undefined;
  const fans = board.filter((s) => s.type === "fan" && s.value != null);
  const fastest = fans.reduce<typeof fans[number] | undefined>((a, s) => (!a || s.value! > a.value! ? s : a), undefined);
  const held = (s: typeof fans[number]) => s === fastest && !!curve?.flat && curve.to.temp - curve.from.temp >= 10
    && curve.steps.every((x) => Math.abs(x.rpm - s.value!) <= s.value! * STEADY);
  const steady = fans.find((s) => {
    if (cpuInput.test(s.name.replace(/_/g, " "))) return false;
    const control = controlOf({ id: s.id ?? "", name: s.name }, board.filter((c) => c.type === "control" && c.hwName === s.hwName).map((c) => ({ ...c, id: c.id ?? "" })));
    return runsLikePump({ rpm: s.value!, min: s.min, max: s.max, duty: control?.value == null ? undefined : Math.round(control.value), dutyMin: control?.min, held: held(s) });
  });
  if (steady) return { liquid: true, pump: steady.name, because: `a fan input runs fast and steady like a pump (${steady.name})` };

  for (const a of e.apps ?? []) {
    const app = liquidApps.find(([re]) => re.test(a.name) || re.test(a.command ?? ""));
    if (app) return { liquid: true, because: `${app[1]}, which only runs liquid coolers, starts with Windows` };
  }

  // A controller that says nothing of the kind (a fan hub) is still worth keeping by name, as coolerSeen did.
  return own;
}
